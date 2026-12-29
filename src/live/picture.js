// Turns traffic into the live panel: how you are grouped, who is watching and what
// leaves your device. It is updated after every request, so it only keeps summaries.

import { groupFields } from '../analyze/segments.js';
import { hookFindings } from '../analyze/hooks.js';
import { trackingCalls } from '../analyze/tracking.js';
import { vendorFor } from '../catalog/vendors.js';
import { HIDDEN } from '../redact.js';

const FEED = 400;
const SCORE_FIELD = /(^|_)(score|scores|rank|ranking|propensity|affinity|likelihood|probability|ltv|lifetime_?value|risk|relevance|engagement_?rate|quality_?score)$|(Score|Rank|Affinity|Propensity|Likelihood)$/;

const FACTS = [
  ['Your IDs', /^(gaid|ad_?id|advertising_?id|idfa|idfv|android_?id|(unique_?)?device_?id|install(ation)?_?id|instance_?id|app_?instance_?id|anonymous_?id|client_?id|cid|distinct_?id|user_?id|uid|uuid|guid|visitor_?id|fbp|fid|appsflyer_?id)$/i],
  ['Your device', /^(device(_?(model|name|brand|type|manufacturer|category))?|model|brand|manufacturer|os(_?(name|version))?|platform|user_?agent|ua|screen(_?(width|height|size|resolution|density|dpi))?|resolution|sr|vp|viewport|density|battery(_?level)?|carrier|network(_?type)?|connection(_?type)?|cpu(_?\w+)?|abi|memory|ram|locale|(app_?)?lang(uage)?|ul|time_?zone|tz|build_?id|app_?version(_?name)?|sdk_?version)$/i],
  ['Where you are', /^(country(_?code)?|region(_?code)?|city|state|lat(itude)?|l(on|ng|ongitude)|geo\w*|location|ip(_?address)?|zip(_?code)?|postal(_?code)?)$/i],
  ['Who you are', /^(e_?mail(_?(address|hash))?|em|phone(_?number)?|first_?name|last_?name|full_?name|gender|age|birth\w*|dob|address(_?line_?\d)?)$/i],
  ['What you look at', /^(dl|dt|dr|page(_?(url|title|path|location|referrer))?|screen_?name|current_?url|\$current_url|referrer|referer|path(name)?|search_?(term|query)|query|product_?(id|name)|item_?(id|name))$/i],
];

// Trackers shorten their field names. These are the common ones.
const PLAIN = { dl: 'Page address', dt: 'Page title', dr: 'Page you came from', sr: 'Screen size', vp: 'Window size', ul: 'Language', cid: 'Browser ID', em: 'Email', ua: 'Browser', fbp: 'Meta browser ID', gaid: 'Advertising ID', tz: 'Time zone', uid: 'User ID', lang: 'Language', app_version: 'App version', app_version_name: 'App version name' };
const nameOf = (key) => (PLAIN[key.toLowerCase()] ? `${PLAIN[key.toLowerCase()]} (${key})` : key);
// Values that only look like a fact, such as an empty email slot in Google tags.
const noise = (kind, text) => /^\d{4}-\d\d-\d\dT\d\d:/.test(text) || (kind === 'Your IDs' && text.length < 6) || /^tv\.\d$/.test(text) || (kind === 'What you look at' && /[{}\n]/.test(text)) || (kind === 'Your device' && text.length < 2);
const FILES = /\.(png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf|css|m?js|mp4|webm|m3u8|ts|mp3|wasm|map)$/i;

// What each kind of company does with the data, in words anyone can follow.
export const JOBS = {
  experiments: 'Runs A/B tests and switches features on or off for you',
  personalisation: 'Changes content or offers for you',
  'customer profiles': 'Joins your activity into one profile',
  analytics: 'Records what you do',
  'session recording': 'Records your visit so staff can replay it',
  'come-back messages': 'Sends messages to bring you back',
  'ad audiences': 'Puts you in audiences for ads',
  'install tracking': 'Works out which ad led you to the app',
  ads: 'Shows ads and picks them for you',
  'crash reports': 'Reports errors and details of your device',
  ranking: 'Decides what you see first',
  'install IDs': 'Gives this install its own ID',
  own: 'Records what you do. Not on the list of services Genie knows',
};

function meaning(key) {
  if (/experiment|variant|variation|ab_?test|treatment|bucket/i.test(key)) return 'A/B test you were put in';
  if (/flag|gate|config/i.test(key)) return 'Feature switched for you';
  if (/tier|membership|loyalty/i.test(key)) return 'Customer level';
  if (/lifecycle|returning|is_?new/i.test(key)) return 'New or returning';
  if (/price/i.test(key)) return 'Price group';
  return 'Group you were put in';
}

// What matters most goes first: labels you got, then tests you may get, then plain switches.
const GIVEN = 3, OFFERED = 2, SWITCH = 1;

/** GrowthBook sends its whole rulebook, and the app picks your group from it. */
function growthBook(feature) {
  // Rules with a condition are for named accounts or countries. The first one without is yours.
  const rule = (feature?.rules || []).find((r) => !r.condition && (r.variations || 'force' in r));
  if (rule?.variations) return [rule.variations.map((x, i) => `${rule.meta?.[i]?.name || JSON.stringify(x)} ${Math.round((rule.weights?.[i] ?? 1 / rule.variations.length) * 100)}%`).join(' or '), 'A/B test. The app picks your side', OFFERED];
  return [String(JSON.stringify(rule ? rule.force : feature?.defaultValue)).slice(0, 80)];
}

const TEST_ID = /^(experiment|feature|flag|test|gate)_?(id|name|key)?$/i;
const TEST_RESULT = /^(feature_?result(_?value)?|(variation|variant|treatment)(_?(id|name|key))?|bucket|group_?name)$/i;
/** Apps report which side of a test you are on: [[test, side, whether it is surely a test]]. */
function exposures(value, found = [], depth = 0) {
  if (!value || typeof value !== 'object' || depth > 8 || found.length > 60) return found;
  const own = Object.entries(value).filter(([, v]) => v !== null && typeof v !== 'object');
  const id = own.find(([k, v]) => TEST_ID.test(k) && typeof v === 'string');
  const side = own.find(([k]) => TEST_RESULT.test(k));
  if (id && side) found.push([id[1].slice(0, 80), String(side[1]).slice(0, 80), /experiment|test/i.test(id[0])]);
  for (const v of Object.values(value)) exposures(v, found, depth + 1);
  return found;
}

/** Flag services answer in their own shapes, so the generic field search misses them. */
export function flagAnswers(r) {
  const v = vendorFor(r.url)?.name;
  const j = r.json;
  if (!j || typeof j !== 'object') return [];
  const plain = (x) => (x === null || typeof x !== 'object' ? String(x) : JSON.stringify(x)).slice(0, 80);
  const pairs = (o, pick = (x) => x) => (o && typeof o === 'object' ? Object.entries(o).map(([k, x]) => [k, plain(pick(x))]) : []);
  if (v === 'Firebase Remote Config') return pairs(j.entries);
  if (v === 'LaunchDarkly') return pairs(j, (x) => x?.value ?? x);
  if (v === 'PostHog') return pairs(j.featureFlags || j.flags, (x) => x?.variant ?? x?.enabled ?? x);
  if (v === 'Statsig') return [...pairs(j.feature_gates, (x) => x?.value ?? x), ...pairs(j.dynamic_configs, (x) => x?.group_name ?? x?.group ?? x?.rule_id ?? x)];
  if (v === 'GrowthBook') return Object.entries(j.features || {}).map(([k, x]) => [k, ...growthBook(x)]);
  if (v === 'Amplitude Experiment') return pairs(j, (x) => x?.key ?? x?.value ?? x);
  return [];
}

function eachField(value, visit, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 8) return;
  if (Array.isArray(value)) return value.slice(0, 40).forEach((v) => eachField(v, visit, depth + 1));
  for (const [k, v] of Object.entries(value)) {
    if (v === null || v === '') continue;
    if (typeof v === 'object') eachField(v, visit, depth + 1);
    else visit(k, v);
  }
}

const bump = (map, key, make) => { if (!map.has(key)) map.set(key, make()); return map.get(key); };

export class Picture {
  constructor({ started = Date.now() } = {}) {
    this.started = started;
    this.groups = new Map();
    this.scores = new Map();
    this.trackers = new Map();
    this.others = new Map();
    this.facts = new Map();
    this.locked = new Map();
    this.hooks = new Map();
    this.feed = [];
    this.count = 0;
    this.told = 0;
    this.bytes = 0;
  }

  #seconds() { return Math.max(0, Math.round((Date.now() - this.started) / 1000)); }

  /** One finished request. `r` is what buildRequest() returns, plus `size`. */
  add(r) {
    let u;
    try { u = new URL(r.url); } catch { return; }
    const vendor = vendorFor(r.url);
    const at = this.#seconds();
    this.count++;
    this.bytes += r.size || 0;
    const visit = { requests: [r], inline: [] };
    const [call] = trackingCalls([visit]);
    const names = new Set();

    const fact = (key, value) => {
      const kind = FACTS.find(([, test]) => test.test(key));
      if (!kind || typeof value === 'boolean' || noise(kind[0], String(value))) return;
      names.add(nameOf(key));
      const f = bump(this.facts, `${kind[0]}|${key.toLowerCase()}`, () => ({ kind: kind[0], key, name: nameOf(key), value: '', to: new Set(), at }));
      const text = String(value).slice(0, 120);
      if (!f.value || f.value === HIDDEN) f.value = text;
      f.to.add(vendor?.name || u.hostname);
    };
    for (const [k, v] of u.searchParams) if (v) fact(k, v);
    eachField(r.sent, fact);

    if (vendor) {
      const t = bump(this.trackers, vendor.name, () => ({ name: vendor.name, job: vendor.job, hosts: new Set(), requests: 0, events: new Set(), at }));
      t.hosts.add(u.hostname);
      t.requests++;
      for (const e of call?.events || []) if (t.events.size < 60) t.events.add(e);
    } else if (call?.events?.length) {
      const t = bump(this.trackers, u.hostname, () => ({ name: u.hostname, job: 'own', hosts: new Set([u.hostname]), requests: 0, events: new Set(), at }));
      t.requests++;
      for (const e of call.events) if (t.events.size < 60) t.events.add(e);
    } else {
      const o = bump(this.others, u.hostname, () => ({ host: u.hostname, requests: 0, own: r.own }));
      o.requests++;
    }

    this.#group(groupFields([{ requests: [{ ...r, own: true }], inline: [] }]).map((g) => [g.key, g.values.at(-1), vendor?.name || u.hostname]), at);
    this.#group(flagAnswers(r).map(([k, v, why = 'Feature switched for you', rank = SWITCH]) => [k, v, vendor.name, why, rank]), at);
    // Facts a tracker is told about you often include the group itself.
    if (r.sent) this.#group(groupFields([{ requests: [{ ...r, json: r.sent, own: true }], inline: [] }]).map((g) => [g.key, g.values.at(-1), `told to ${vendor?.name || u.hostname}`]), at);
    this.#group(exposures(r.sent).map(([k, v, test]) => {
      const given = test || this.groups.get(k)?.rank >= OFFERED;
      return [k, v, `told to ${vendor?.name || u.hostname}`, given ? 'A/B test you were put in' : 'Feature switched for you', given ? GIVEN : SWITCH];
    }), at);
    for (const [body, from] of [[r.json, u.hostname], [r.sent, `told to ${vendor?.name || u.hostname}`]]) this.#score(body, from, at);

    // Pictures, fonts and code say nothing about you, unless a tracker hides in them.
    if (!vendor && !names.size && !call?.events?.length && (FILES.test(u.pathname) || /^(image|font|stylesheet|script|media)$/.test(r.type || ''))) return;
    this.feed.push({
      n: ++this.told, at, to: vendor?.name || u.hostname, job: vendor?.job || '', path: u.pathname.slice(0, 120), method: r.method, status: r.status, size: r.size || 0,
      events: (call?.events || []).slice(0, 6), fields: [...names].slice(0, 12),
    });
    if (this.feed.length > FEED) this.feed.shift();
  }

  #group(list, at) {
    for (const [key, value, from, why, rank = GIVEN] of list) {
      if (value === undefined || value === '') continue;
      if (this.groups.size >= 200 && !this.groups.has(key)) return;
      const g = bump(this.groups, key, () => ({ key, values: [], from: new Set(), why: why || meaning(key), rank, at }));
      if (rank > g.rank) Object.assign(g, { rank, why: why || meaning(key) });
      if (g.values.at(-1) !== value) { g.values.push(value); g.at = at; if (g.values.length > 5) g.values.shift(); }
      g.from.add(from);
    }
  }

  #score(body, from, at) {
    eachField(body, (k, v) => {
      if (typeof v !== 'number' || !SCORE_FIELD.test(k) || /min|max|threshold|cutoff|weight/i.test(k)) return;
      if (this.scores.size >= 60 && !this.scores.has(k)) return;
      const s = bump(this.scores, k, () => ({ key: k, count: 0, min: v, max: v, last: v, from: new Set(), at }));
      Object.assign(s, { count: s.count + 1, min: Math.min(s.min, v), max: Math.max(s.max, v), last: v });
      s.from.add(from);
    });
  }

  /** A company whose traffic could not be opened. Genie only sees its name. */
  lock(host) {
    const l = bump(this.locked, host, () => ({ host, name: vendorFor(`https://${host}/`)?.name || host, times: 0 }));
    if (l.times++ === 0) this.feed.push({ n: ++this.told, at: this.#seconds(), to: l.name, job: '', path: '', method: '', status: 0, size: 0, events: [], fields: [], locked: true });
  }

  /** What is on the screen now. `page` may be partial, a phone only gives text. */
  screen(page) {
    const visit = { requests: [], inline: [], popups: [], timers: [], grew: { from: 0, to: 0 }, playing: 0, seen: {}, text: '', ...page };
    const at = this.#seconds();
    for (const h of hookFindings([visit], [])) {
      if (!this.hooks.has(h.title)) this.hooks.set(h.title, { title: h.title, why: h.why, evidence: h.evidence[0], at });
    }
    if (visit.inline.length) this.#group(groupFields([visit]).map((g) => [g.key, g.values.at(-1), 'the page itself']), at);
    for (const p of [...(page.storage || []), ...(page.cookies || [])]) {
      if (/^_?(segment|cohort|tier|variant|experiment|ab_?test|bucket)/i.test(p.name) || /(_|-)(segment|cohort|variant|experiment|bucket)$/i.test(p.name)) this.#group([[p.name, p.value.slice(0, 80), 'saved in your browser']], at);
    }
  }

  view({ feed = 80 } = {}) {
    const list = (map, f) => [...map.values()].map(f);
    return {
      seconds: this.#seconds(), requests: this.count, told: this.told, bytes: this.bytes,
      groups: list(this.groups, (g) => ({ ...g, from: [...g.from] })).sort((a, b) => b.rank - a.rank || b.at - a.at),
      scores: list(this.scores, (s) => ({ ...s, from: [...s.from] })),
      trackers: list(this.trackers, (t) => ({ ...t, does: JOBS[t.job] || t.job, hosts: [...t.hosts], events: [...t.events] })).sort((a, b) => b.requests - a.requests),
      others: list(this.others, (o) => o).sort((a, b) => b.requests - a.requests),
      facts: list(this.facts, (f) => ({ ...f, to: [...f.to] })),
      locked: list(this.locked, (l) => l),
      hooks: list(this.hooks, (h) => h),
      feed: this.feed.slice(-feed),
    };
  }
}
