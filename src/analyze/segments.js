// How the site sorts its visitors into groups.

import { ABSENT, GROUP_NAME } from './compare.js';

const GROUP_FIELD = /^(segments?|user_?segments?|customer_?segment|cohorts?|audiences?|persona|tier|loyalty_?tier|customer_?(type|tier|group)|user_?(type|tier|group|cohort)|visitor_?(type|group)|membership(_?(type|level|tier))?|lifecycle(_?stage)?|is_?(new|returning)_?(user|visitor|customer)?|variants?|variation|experiments?|ab_?tests?|treatment|bucket|feature_?flags?|flags|price_?group)$/i;

export function groupFields(visits) {
  const found = new Map();
  const note = (key, value, source) => {
    const f = found.get(`${source}|${key}`) || { key, source, values: new Set() };
    f.values.add(String(value).slice(0, 80));
    found.set(`${source}|${key}`, f);
  };
  const walk = (value, source, depth = 0) => {
    if (!value || typeof value !== 'object' || depth > 8) return;
    if (Array.isArray(value)) return value.slice(0, 5).forEach((v) => walk(v, source, depth + 1));
    for (const [k, v] of Object.entries(value)) {
      if (GROUP_FIELD.test(k)) {
        if (v === null || v === '') continue;
        if (typeof v !== 'object') note(k, v, source);
        else if (Array.isArray(v) && v.length && v.every((x) => typeof x !== 'object')) note(k, v.slice(0, 8).join(', '), source);
        else if (!Array.isArray(v)) {
          for (const [n, x] of Object.entries(v).slice(0, 40)) {
            if (x !== null && typeof x !== 'object') note(`${k}.${n}`, x, source);
          }
        }
      }
      walk(v, source, depth + 1);
    }
  };
  for (const v of visits) {
    for (const r of v.requests) if (r.json && r.own) walk(r.json, new URL(r.url).pathname);
    for (const { name, json } of v.inline) walk(json, `page data (${name})`);
  }
  return [...found.values()].map((f) => ({ ...f, values: [...f.values].slice(0, 6) })).slice(0, 60);
}

const odds = (p) => `1 in ${Math.round(1 / p).toLocaleString('en-US')}`;
const clip = (s, n = 160) => (s.length > n ? `${s.slice(0, n)}…` : s);

function describe({ key, usual, got }) {
  if (key.startsWith('order of ')) return `${key.slice(9)}: a different order. New visitors: ${clip(usual)}. This visitor: ${clip(got)}.`;
  if (key.startsWith('price of ')) return `${key.slice(9)}: ${usual} for new visitors, ${got} for this one.`;
  if (got === ABSENT) return `${key}: "${usual}" for new visitors, not sent to this one.`;
  if (usual === ABSENT) return `${key}: "${got}", which new visitors never get.`;
  return `${key}: "${usual}" for new visitors, "${got}" for this one.`;
}

export function segmentFindings(visits, comparison, tests, vendors, tracking) {
  const out = [];
  for (const test of tests) {
    const all = comparison.differences.filter((d) => d.visitor === test.id);
    const mine = all.filter((d) => !d.echo);
    const echoes = all.filter((d) => d.echo);
    if (!mine.length) {
      if (echoes.length) {
        out.push({
          level: 'seen', title: `${test.label}: the site takes note of them`,
          what: `This visitor ${test.change}, and the site stored that.`,
          why: 'Storing a fact about someone is the first step to treating them differently. Genie saw no different treatment on this page.',
          evidence: echoes.slice(0, 6).map((d) => `${d.key} = "${clip(d.got, 60)}"`), more: Math.max(0, echoes.length - 6),
        });
      }
      continue;
    }
    // Show the kinds that matter most to a reader first.
    const weight = (d) => (GROUP_NAME.test(d.key) ? 0 : d.key.startsWith('price of') ? 1 : d.key.startsWith('order of') ? 2 : 3);
    mine.sort((a, b) => weight(a) - weight(b));
    const solid = mine.length > 1 || weight(mine[0]) < 3;
    out.push({
      level: solid ? 'tested' : 'hint', title: `${test.label} ${solid ? 'gets' : 'may get'} something different`,
      what: `Genie changed one thing: this visitor ${test.change}. ${mine.length} ${mine.length === 1 ? 'value' : 'values'} changed every time, and never changed for plain new visitors.`,
      why: `If one of these were a 50/50 coin flip, this pattern would show up ${odds(mine[0].luck)} times. Genie compared ${comparison.compared.toLocaleString('en-US')} values, so ${solid ? 'treat a lone odd one with care' : 'this single one could be luck'}.`,
      evidence: [...mine.slice(0, 12).map(describe), ...(echoes.length ? [`It also stored: ${echoes.slice(0, 5).map((d) => d.key).join(', ')}`] : [])],
      more: Math.max(0, mine.length - 12),
    });
  }
  if (comparison.random.length) {
    out.push({
      level: 'tested', title: 'Visitors are split at random',
      what: 'Identical new visitors got different values for these, which is how A/B tests work.',
      why: 'The site shows each group a different version and keeps the one that performs better.',
      evidence: comparison.random.slice(0, 15).map((r) => `${r.key}: ${r.values.map((v) => `"${clip(v, 60)}"`).join(' or ')}`),
      more: Math.max(0, comparison.random.length - 15),
    });
  }
  const fields = groupFields(visits);
  if (fields.length) {
    out.push({
      level: 'seen', title: 'The server names your group',
      what: 'These fields came back from the site and put a visitor or a feature into a named group.',
      why: 'The names show how the company thinks about its customers. The rule that picks the group stays on the server.',
      evidence: fields.slice(0, 15).map((f) => `${f.key} = ${f.values.map((v) => `"${v}"`).join(' or ')} (${f.source})`),
      more: Math.max(0, fields.length - 15),
    });
  }
  const facts = tracking.filter((t) => Object.keys(t.facts).length);
  if (facts.length) {
    out.push({
      level: 'seen', title: 'Facts it records about you',
      what: 'The page sent these profile facts out. They are the raw material for segments.',
      why: 'Any of them can become a rule, such as "on mobile and visited twice this week".',
      evidence: facts.map((t) => `${t.to}: ${Object.entries(t.facts).slice(0, 14).map(([k, v]) => `${k} = ${v}`).join(', ')}`), more: 0,
    });
  }
  const jobs = {
    experiments: 'runs A/B tests and feature flags', personalisation: 'changes content or offers per visitor',
    'customer profiles': 'joins your activity into one profile and builds audiences', 'ad audiences': 'builds audiences for ads on other sites',
  };
  const tools = vendors.filter((v) => jobs[v.job]);
  if (tools.length) {
    out.push({
      level: 'hint', title: 'Segmentation tools on the page',
      what: 'These tools loaded. Each one is built to group visitors.',
      why: 'The tool being there does not show which groups the site made with it.',
      evidence: tools.map((t) => `${t.name}: ${jobs[t.job]} (${t.host})`), more: 0,
    });
  }
  return out;
}
