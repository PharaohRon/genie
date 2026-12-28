// Compares what different visitors were given.
//
// The rule is strict on purpose. A difference only counts when every plain new
// visitor got the same value, every repeat of the test visitor got the same
// value, and those two values differ.

import { vendorFor } from '../catalog/vendors.js';
import { HIDDEN } from '../redact.js';
import { itemKey, jsonLists, pageLists } from './lists.js';

const NOISE = /(time|date|stamp|token|nonce|uuid|guid|hash|csrf|trace|request|session|version|build|expires?|ttl|elapsed|duration|latency|took|random|cache|seed|page_?url|href|visitor|anonymous|device_?id|user_?id|client_?id)/i;
const NOISE_KEY = /(^|[._-])(id|ts|t|_ga\w*|_gid|_fbp|_gcl\w*)$|_at$|(?<=[a-z])(Id|At|Ts)$/;
const ORIGIN_KEY = /(utm_|utm[A-Z]|referr?er|traffic_?source|landing_?page)/i;
// Things the browser says about itself. A site that stores them has not treated anyone differently yet.
const SELF_KEY = /(browser|engine|vendor|platform|screen|viewport|(^|[ ._-])(os|device|ua)(name|type|model|version)?$)/i;
const TEST_NAME = /(variant|variation|experiment|bucket|treatment|cohort|feature_?flag|flag|ab_?test|split_?test|holdout)/i;
export const GROUP_NAME = /(segment|tier|cohort|variant|audience|persona|loyal|customer|member|experiment|device)/i;
export const ABSENT = '(not sent)';

function leaves(value, prefix, put, depth = 0) {
  if (depth > 6) return;
  if (Array.isArray(value)) {
    if (value.length <= 12 && value.every((v) => typeof v === 'string' && v.length < 60)) put(prefix, value.join(', ') || '(empty)');
    return;
  }
  for (const [k, v] of Object.entries(value || {})) {
    if (NOISE.test(k) || NOISE_KEY.test(k)) continue;
    const name = prefix.endsWith('› ') ? `${prefix}${k}` : `${prefix}.${k}`;
    if (v !== null && typeof v === 'object') leaves(v, name, put, depth + 1);
    else if (v !== null && v !== HIDDEN && String(v).length <= 80 && !/^\d{10,}$/.test(String(v))) put(name, String(v));
  }
}

/**
 * Everything about one visit that could differ between visitors.
 * `values` maps a readable name to its value. `sources` maps the same name to
 * where it came from, and `have` lists the sources this visit received.
 */
export function visitSignals(visit) {
  const values = new Map();
  const sources = new Map();
  const have = new Set(['cookies', 'browser storage', 'page']);
  const from = (source) => {
    have.add(source);
    return (key, value) => { if (values.size < 8000) { values.set(key, value); sources.set(key, source); } };
  };

  for (const r of visit.requests) {
    if (!r.json || !r.own || Array.isArray(r.json)) continue;
    const path = new URL(r.url).pathname;
    leaves(r.json, `${path} › `, from(path));
  }
  for (const { name, json } of visit.inline) if (!Array.isArray(json)) leaves(json, `page data (${name}) › `, from(`page data (${name})`));
  for (const [source, kind, pairs] of [['cookies', 'cookie', visit.cookies], ['browser storage', 'browser storage', visit.storage]]) {
    const put = from(source);
    for (const { name, value } of pairs) {
      if (NOISE.test(name) || NOISE_KEY.test(name) || value === HIDDEN) continue;
      if (value.startsWith('{')) { try { leaves(JSON.parse(value), `${kind} ${name} › `, put); } catch { /* cut short */ } }
      else if (value && value.length <= 40 && !/\d{8,}/.test(value)) put(`${kind} › ${name}`, value);
    }
  }
  const data = jsonLists(visit).filter((l) => l.own || vendorFor(l.url || '')?.job === 'ranking');
  for (const l of data.length ? data : pageLists(visit)) {
    const put = from(`list ${l.name}`);
    put(`order of ${l.name}`, l.items.slice(0, 12).map((i) => String(i.title ?? i.name ?? itemKey(i)).slice(0, 40)).join(' | '));
    for (const item of l.items.slice(0, 40)) {
      const price = item.price ?? item.sale_price ?? item.salePrice;
      if (typeof price === 'number' || /^[\d.]+$/.test(price)) put(`price of ${String(item.title ?? item.name ?? itemKey(item)).slice(0, 60)}`, String(price));
    }
  }
  from('page')('page › pop-up', visit.popups[0]?.text.replace(/\s+/g, ' ').slice(0, 80) || 'none');
  return { values, sources, have };
}

export function compareVisits(visits, tests) {
  const table = visits.filter((v) => !v.blocked).map((v) => ({ visitor: v.visitor, ...visitSignals(v) }));
  const base = table.filter((t) => t.visitor === 'new');
  if (base.length < 3) return { ran: false, differences: [], random: [] };

  const sourceOf = new Map(table.flatMap((t) => [...t.sources]));
  const get = (t, k) => t.values.get(k) ?? ABSENT;
  const differences = [];
  const random = [];

  for (const [key, source] of sourceOf) {
    const normal = new Set(base.map((t) => get(t, key)));
    if (normal.size > 1) {
      const values = [...new Set(table.map((t) => get(t, key)))].filter((v) => v !== ABSENT);
      if (TEST_NAME.test(key) && values.length >= 2 && values.length <= 5 && !/^(order|price) of/.test(key)) random.push({ key, values });
      continue;
    }
    const [usual] = normal;
    for (const test of tests) {
      const runs = table.filter((t) => t.visitor === test.id);
      if (runs.length < 2) continue;
      const got = new Set(runs.map((t) => get(t, key)));
      if (got.size !== 1 || got.has(usual)) continue;
      // If the whole reply is missing, the browser may have kept an older copy.
      // That says nothing about how the visitor was treated.
      if (![...base, ...runs].every((t) => t.have.has(source))) continue;
      const [value] = got;
      const stored = source === 'cookies' || source === 'browser storage';
      const echo = ORIGIN_KEY.test(key) || (stored && SELF_KEY.test(key)) || Object.values(test.query || {}).includes(value);
      differences.push({
        visitor: test.id, key, usual, got: value, echo,
        // Odds of this pattern if the value were a 50/50 coin flip per visit.
        luck: 2 ** -(base.length + runs.length - 1),
      });
    }
  }
  return { ran: true, compared: sourceOf.size, differences, random };
}
