// Reads what the page reports about its visitor: event names and profile facts.

import { vendorFor } from '../catalog/vendors.js';
import { HIDDEN } from '../redact.js';

const EVENT_KEYS = ['event', 'event_name', 'eventName', 'event_type', 'eventType'];
const TRAIT_KEYS = ['traits', 'user_properties', 'userProperties', 'user_attributes', 'userAttributes', '$set', 'audience'];

function dig(value, visit, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 7) return;
  if (Array.isArray(value)) return value.slice(0, 60).forEach((v) => dig(v, visit, depth + 1));
  visit(value);
  for (const v of Object.values(value)) dig(v, visit, depth + 1);
}

/** Returns [{ to, events: [], facts: { name: example } }] grouped by receiver. */
export function trackingCalls(visits) {
  const by = new Map();
  for (const r of visits.flatMap((v) => v.requests)) {
    const vendor = vendorFor(r.url);
    const u = new URL(r.url);
    const collects = /\/(collect|track|events?|identify|batch|beacon|telemetry|analytics|log|pixel|v1\/[tpib]|2\/httpapi)\b/i.test(u.pathname);
    if (!collects && !Array.isArray(r.sent?.events) && !(vendor && /analytics|profiles|audiences|messages/.test(vendor.job))) continue;
    const to = vendor?.name || (r.own ? `${u.hostname} (its own server)` : u.hostname);
    const row = by.get(to) || { to, events: new Set(), facts: {} };
    const fact = (k, v) => { if (v !== null && typeof v !== 'object' && v !== '' && Object.keys(row.facts).length < 60) row.facts[k] ??= v === HIDDEN ? HIDDEN : String(v).slice(0, 60); };

    const event = u.searchParams.get('en') || u.searchParams.get('ev');
    if (event) row.events.add(event);
    for (const [k, v] of u.searchParams) if (/^upn?\./.test(k)) fact(k.replace(/^upn?\./, ''), v);
    dig(r.sent, (o) => {
      for (const k of EVENT_KEYS) if (typeof o[k] === 'string' && o[k].length < 80) row.events.add(o[k]);
      for (const k of TRAIT_KEYS) if (o[k] && typeof o[k] === 'object' && !Array.isArray(o[k])) for (const [n, v] of Object.entries(o[k])) fact(n, v);
    });
    if (row.events.size || Object.keys(row.facts).length) by.set(to, row);
  }
  return [...by.values()].map((r) => ({ ...r, events: [...r.events].slice(0, 40) }));
}

export function vendorsUsed(visits) {
  const found = new Map();
  for (const r of visits.flatMap((v) => v.requests)) {
    const v = vendorFor(r.url);
    if (v && !found.has(v.name)) found.set(v.name, { name: v.name, job: v.job, host: new URL(r.url).hostname });
  }
  return [...found.values()];
}
