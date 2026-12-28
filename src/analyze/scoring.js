// Works out how a ranked list was ordered, using only what the page received.
//
// Three questions, in order:
//   1. Did the server send its own score? If so, can the other fields rebuild it?
//   2. Is the list simply sorted by one field?
//   3. If neither, which mix of fields best rebuilds the order?
//
// Every fitted answer is checked on items it was not fitted on, then against
// shuffled copies of the same list. A model that only does well by luck is dropped.

import {
  deviation, mean, pairAgreement, positionTargets, predict, ridge, round,
  rSquared, seededRandom, shuffle,
} from '../stats.js';

const MIN_ITEMS = 10;
const MAX_ITEMS = 120;
const MAX_FEATURES = 8;
const SHUFFLES = 200;

const SCORE_NAME = /(^|[._])(_?score|relevance|relevancy|rankscore|ranking_?score|propensity|affinity|quality_?score|match_?score|predicted\w*|probability|likelihood)$/i;
const POSITION_NAME = /(^|[._])(position|pos|rank|index|idx|order|ordinal|slot|sort_?order)$/i;
const ID_NAME = /(^|[._])(id|ids|uuid|guid|sku|gtin|upc|ean|code|zip|phone|lat|lng|latitude|longitude|width|height|color|hash|version)$|(_id|Id|ID)$/;
const DATE_NAME = /(date|time|_at$|At$|created|updated|published|posted|timestamp|modified)/i;
const AGE_NAME = /(^|[._])(age|age_hours|hours_old|age_days)$/i;
const POPULAR_NAME = /(point|vote|like|view|click|sale|sold|order|purchase|review|comment|reaction|share|play|download|star|follower|count|popular|trend|install)/i;

const short = (name) => name.replace(/^.*\./, '');

function toNumber(name, value, now) {
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    if (DATE_NAME.test(name)) {
      if (value > 1e12 && value < 3e12) return Math.max(0, (now - value) / 36e5);
      if (value > 1e9 && value < 3e9) return Math.max(0, (now / 1000 - value) / 3600);
    }
    return value;
  }
  if (typeof value !== 'string') return null;
  if (/^-?\d+(\.\d+)?$/.test(value)) return toNumber(name, Number(value), now);
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) {
    const t = Date.parse(value);
    return Number.isNaN(t) ? null : Math.max(0, (now - t) / 36e5);
  }
  return null;
}

const isDate = (name, value) =>
  (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) ||
  (DATE_NAME.test(name) && Number(value) > 1e9);

/** Flatten one item to { 'path.to.field': value }, a few levels deep. */
export function flatten(item, prefix = '', depth = 0, out = {}) {
  for (const [key, value] of Object.entries(item || {})) {
    const name = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object') {
      if (Array.isArray(value)) out[`${name}.length`] = value.length;
      else if (depth < 2) flatten(value, name, depth + 1, out);
    } else out[name] = value;
  }
  return out;
}

function sameShape(a, b) {
  const ma = mean(a), mb = mean(b);
  const r = mean(a.map((x, i) => (x - ma) * (b[i] - mb))) / (deviation(a) * deviation(b));
  return Math.abs(r) > 0.9995;
}

/** Numeric columns that exist on at least 90% of items and actually vary. */
export function columnsOf(items, now = Date.now()) {
  const flat = items.map((i) => flatten(i));
  const columns = [];
  for (const name of new Set(flat.flatMap((f) => Object.keys(f)))) {
    if (ID_NAME.test(name)) continue;
    const raw = flat.map((f) => f[name]);
    const nums = raw.map((v) => toNumber(name, v, now));
    const known = nums.filter((v) => v !== null);
    if (known.length < items.length * 0.9) continue;
    const fill = mean(known);
    const values = nums.map((v) => (v === null ? fill : v));
    if (deviation(values) < 1e-9) continue;
    const date = raw.some((v) => v != null && isDate(name, v));
    // Skip a column that repeats an earlier one, such as price and price_cents.
    if (columns.some((c) => sameShape(c.values, values))) continue;
    columns.push({
      name,
      label: date ? `age in hours (from ${short(name)})` : short(name),
      values,
      age: date || AGE_NAME.test(name),
      popular: POPULAR_NAME.test(name),
    });
  }
  return columns;
}

// Counts and ages usually act through their logarithm: 10 to 100 clicks matters
// more than 1,010 to 1,100. Use the log when a column is lopsided and positive.
function shape(column) {
  const min = Math.min(...column.values);
  const max = Math.max(...column.values);
  const log = min >= 0 && max > 20 && max / (mean(column.values) || 1) > 1.6;
  const v = log ? column.values.map((x) => Math.log1p(x)) : column.values;
  const m = mean(v);
  const s = deviation(v) || 1;
  return { ...column, log, z: v.map((x) => (x - m) / s) };
}

const rowsOf = (features) => features[0].z.map((_, i) => features.map((f) => f.z[i]));

/** Score each item with a model that never saw it. */
function heldOut(rows, y, order, lambda, folds = 5) {
  const guess = new Array(y.length);
  for (let f = 0; f < folds; f++) {
    const train = order.filter((_, k) => k % folds !== f);
    const model = ridge(train.map((i) => rows[i]), train.map((i) => y[i]), lambda);
    if (!model) return null;
    order.forEach((i, k) => { if (k % folds === f) guess[i] = predict(model, rows[i]); });
  }
  return guess;
}

/** Keep the columns most related to the target when there are too many to fit. */
function pickFeatures(shaped, target, cap) {
  const mt = mean(target);
  return shaped
    .map((c) => ({ c, r: Math.abs(mean(c.z.map((x, i) => x * (target[i] - mt)))) }))
    .sort((a, b) => b.r - a.r)
    .slice(0, Math.max(1, cap))
    .map((x) => x.c);
}

function describeWeights(features, weights) {
  const total = weights.reduce((s, w) => s + Math.abs(w), 0) || 1;
  return features
    .map((f, j) => ({
      field: f.name,
      label: f.label,
      share: round(Math.abs(weights[j]) / total, 3),
      direction: weights[j] >= 0 ? 'more is better' : 'less is better',
      log: f.log,
    }))
    .sort((a, b) => b.share - a.share);
}

function explainScore(score, columns) {
  const others = columns.filter((c) => !SCORE_NAME.test(c.name)).map(shape);
  if (!others.length) return null;
  const features = pickFeatures(others, score.values, Math.min(MAX_FEATURES, Math.floor(score.values.length / 4)));
  const rows = rowsOf(features);
  const guess = heldOut(rows, score.values, shuffle(rows.map((_, i) => i), seededRandom(7)), 1e-4);
  const model = ridge(rows, score.values, 1e-4);
  if (!guess || !model) return null;
  const fit = round(rSquared(score.values, guess));
  return { fit, weights: fit >= 0.5 ? describeWeights(features, model.weights) : null };
}

const GRAVITIES = Array.from({ length: 40 }, (_, i) => round((i + 1) / 10, 1));
const crowdLog = (v) => Math.log(Math.max(v - 1, 0.5));

/** (votes - 1) / (age + 2)^gravity, the shape behind many "hot" lists. */
function bestDecay(columns, order) {
  const ages = columns.filter((c) => c.age).slice(0, 2);
  const crowds = columns.filter((c) => c.popular && !c.age && Math.min(...c.values) >= 0).slice(0, 5);
  let best = null;
  for (const age of ages) {
    const old = order.map((i) => Math.log(age.values[i] + 2));
    for (const crowd of crowds) {
      const votes = order.map((i) => crowdLog(crowd.values[i]));
      const curve = GRAVITIES.map((g) => pairAgreement(votes.map((x, i) => x - g * old[i])));
      const agreement = Math.max(...curve);
      if (best && agreement <= best.agreement) continue;
      const near = GRAVITIES.filter((_, k) => curve[k] >= agreement - 0.01);
      best = { crowd, age, agreement, gravity: GRAVITIES[curve.indexOf(agreement)], range: [near[0], near.at(-1)] };
    }
  }
  return best;
}

function fitMix(columns, n) {
  if (!columns.length) return null;
  const random = seededRandom(42);
  const shaped = columns.map(shape);
  const y = positionTargets(n);
  const cap = Math.min(MAX_FEATURES, Math.floor(n / 5));
  const natural = y.map((_, i) => i);
  const folds = shuffle(natural, random);
  const orderBy = (target) => natural.slice().sort((a, b) => target[b] - target[a]);

  // One full search: choose fields, fit, score held-out items. The shuffle test
  // repeats all of it, so luck in choosing fields is counted too.
  const search = (target, order) => {
    const features = pickFeatures(shaped, target, cap);
    const rows = rowsOf(features);
    const guess = heldOut(rows, target, folds, 0.02);
    return guess && { features, rows, agreement: pairAgreement(order.map((i) => guess[i])) };
  };

  const mix = search(y, natural);
  if (!mix) return null;
  const decay = bestDecay(columns, natural);
  let mixLuck = 1;
  let decayLuck = 1;
  for (let s = 0; s < SHUFFLES; s++) {
    const target = shuffle(y, random);
    const order = orderBy(target);
    if ((search(target, order)?.agreement ?? 0) >= mix.agreement) mixLuck++;
    if (decay && bestDecay(columns, order).agreement >= decay.agreement) decayLuck++;
  }
  const chance = round(mixLuck / (SHUFFLES + 1), 3);
  const decayChance = round(decayLuck / (SHUFFLES + 1), 3);

  const [bestSingle] = columns.map((c) => {
    const up = pairAgreement(c.values);
    return { field: c.name, label: c.label, agreement: round(Math.max(up, 1 - up)), direction: up >= 0.5 ? 'more is better' : 'less is better' };
  }).sort((a, b) => b.agreement - a.agreement);

  const full = ridge(mix.rows, y, 0.02);
  return {
    agreement: round(mix.agreement),
    chance,
    convincing: chance <= 0.02 && mix.agreement >= 0.65,
    weights: full ? describeWeights(mix.features, full.weights) : [],
    bestSingle,
    decay: decay && decayChance <= 0.02 && decay.agreement >= 0.65 ? {
      crowd: decay.crowd.label, age: decay.age.label, gravity: decay.gravity,
      gravityRange: decay.range, agreement: round(decay.agreement), chance: decayChance,
    } : null,
  };
}

/**
 * Analyse one ranked list. `items` are in page order, best first.
 * Returns null when the list is too small to say anything.
 */
export function analyzeList(items, { now = Date.now() } = {}) {
  const list = items.slice(0, MAX_ITEMS);
  if (list.length < MIN_ITEMS) return null;
  const usable = columnsOf(list, now).filter((c) => !POSITION_NAME.test(c.name));
  const result = { items: list.length, fields: usable.map((c) => c.name), serverScore: null, sortedBy: null, model: null };
  if (!usable.length) return result;

  const score = usable.find((c) => SCORE_NAME.test(c.name));
  if (score) {
    result.serverScore = {
      field: score.name,
      ordersPage: round(pairAgreement(score.values)),
      rebuilt: explainScore(score, usable),
    };
  }

  // A sorted column agrees with nearly every pair. It also needs enough distinct
  // values: a yes/no flag cannot order a whole list by itself.
  for (const c of usable) {
    if (new Set(c.values).size < Math.min(8, list.length / 2)) continue;
    const up = pairAgreement(c.values);
    const strength = round(Math.max(up, 1 - up));
    if (strength >= 0.97 && strength > (result.sortedBy?.strength ?? 0)) {
      result.sortedBy = { field: c.name, label: c.label, direction: up > 0.5 ? 'highest first' : 'lowest first', strength };
    }
  }
  if (!result.sortedBy) result.model = fitMix(usable.filter((c) => !SCORE_NAME.test(c.name)), list.length);
  return result;
}
