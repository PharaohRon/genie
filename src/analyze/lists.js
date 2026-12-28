// Finds ranked lists: in the JSON a site sends, and in the rendered page.

const PAGE_PARAMS = /^(page|p|offset|start|from|skip|cursor|after|limit|size|per_?page|first|_|t|ts|timestamp)$/i;

const countNames = {
  point: 'points', vote: 'votes', upvote: 'votes', view: 'views', like: 'likes', comment: 'comments', reply: 'comments', replies: 'comments',
  review: 'reviews', rating: 'reviews', sold: 'sold', bought: 'sold', download: 'downloads', star: 'stars', follower: 'followers',
  share: 'shares', reaction: 'reactions', install: 'installs', answer: 'answers', watching: 'watching',
};
const COUNT = new RegExp(`(\\d[\\d,.]*)\\s?([kKmM])?\\+?\\s+(${Object.keys(countNames).join('|')})s?\\b`, 'gi');
const HOURS = { minute: 1 / 60, min: 1 / 60, hour: 1, hr: 1, day: 24, week: 168, month: 730, year: 8760 };

const number = (digits, unit) => Number(digits.replace(/,/g, '').replace(/\.$/, '')) * ({ k: 1e3, m: 1e6 }[unit?.toLowerCase()] || 1);

function stampHours(stamp, now) {
  if (!stamp) return null;
  const epoch = stamp.match(/\b(1\d{9})\b/);
  let t = epoch ? Number(epoch[1]) * 1000 : NaN;
  if (Number.isNaN(t)) {
    const iso = stamp.trim().split(' ')[0];
    t = Date.parse(/T/.test(iso) && !/(Z|[+-]\d\d:?\d\d)$/i.test(iso) ? `${iso}Z` : iso);
  }
  return Number.isNaN(t) ? null : Math.max(0, (now - t) / 36e5);
}

const titleLines = (text) => text.split('\n').map((l) => l.replace(/^\d+\.\s*/, '').trim()).filter((l) => /[a-z]{3}/i.test(l));

/** Badges such as "New" repeat across cards. The line that repeats least is the name. */
function nameCards(cards, items) {
  const lines = items.map((i) => titleLines(i.text));
  const uses = new Map();
  for (const l of lines.flatMap((x) => [...new Set(x)])) uses.set(l, (uses.get(l) || 0) + 1);
  cards.forEach((card, i) => {
    const [best] = lines[i].slice().sort((a, b) => uses.get(a) - uses.get(b));
    if (best) card.title = best.slice(0, 90);
  });
  return cards;
}

/** Read numbers a person would read off a card: price, rating, votes, age. */
export function readCard({ text, labels = [], stamp = null }, now = Date.now()) {
  let rest = `${text}\n${labels.join('\n')}`;
  const card = { title: (titleLines(text)[0] || text).slice(0, 90) };

  rest = rest.replace(/(\d(?:\.\d+)?)\s*(?:out of|\/)\s*5(\s*stars?)?/i, (_, n) => { card.rating = Number(n); return ' '; });
  const prices = [...rest.matchAll(/[$£€]\s?(\d[\d,]*(?:\.\d{1,2})?)/g)].map((m) => number(m[1]));
  if (prices.length) {
    card.price = Math.min(...prices.slice(0, 2));
    if (prices.length > 1 && prices[0] !== prices[1]) card.discount = 1 - card.price / Math.max(prices[0], prices[1]);
  }
  if (card.rating !== undefined) {
    const m = rest.match(/\((\d[\d,.]*)([kKmM])?\)/);
    if (m) card.reviews = number(m[1], m[2]);
  }
  for (const m of rest.matchAll(COUNT)) {
    const name = countNames[m[3].toLowerCase()];
    if (card[name] === undefined) card[name] = number(m[1], m[2]);
  }
  const ago = rest.match(/\b(\d+|an?|one)\s*(minute|min|hour|hr|day|week|month|year)s?\s+ago\b/i);
  const age = stampHours(stamp, now) ?? (ago ? (Number(ago[1]) || 1) * HOURS[ago[2].toLowerCase()] : null);
  if (age !== null) card.age_hours = age;
  card.sponsored = /\b(sponsored|promoted)\b/i.test(rest);
  return card;
}

function fillGaps(cards) {
  const counts = new Set(Object.values(countNames));
  for (const name of new Set(cards.flatMap((c) => Object.keys(c)))) {
    const have = cards.filter((c) => c[name] !== undefined).length;
    // Sites leave out a count of zero, so a missing count on a list that mostly has one is a zero.
    if (counts.has(name) && have >= cards.length * 0.5) for (const c of cards) c[name] ??= 0;
  }
  return cards;
}

export function pageLists(visit, now = Date.now()) {
  const lists = visit.lists.map((l) => ({
    from: 'page', name: l.where, items: fillGaps(nameCards(l.items.map((i) => readCard(i, now)), l.items)),
  }));
  const facts = (l) => Object.keys(l.items[0] || {}).filter((k) => l.items.filter((i) => i[k] !== undefined).length >= l.items.length * 0.9).length;
  // Nested wrappers repeat the same cards. Keep the richest version of each.
  const kept = [];
  for (const l of lists.sort((a, b) => facts(b) - facts(a) || b.items.length - a.items.length)) {
    const titles = new Set(l.items.map((i) => i.title));
    const repeat = kept.some((k) => k.items.filter((i) => titles.has(i.title)).length > Math.min(k.items.length, l.items.length) / 2);
    if (!repeat && facts(l) >= 3) kept.push(l);
  }
  return kept.slice(0, 4);
}

function walk(value, path, found, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 9) return;
  if (Array.isArray(value)) {
    const objects = value.filter((v) => v && typeof v === 'object' && !Array.isArray(v));
    if (objects.length >= 5 && objects.length >= value.length * 0.9) found.push({ path, items: objects });
    else value.slice(0, 20).forEach((v, i) => walk(v, `${path}[${i}]`, found, depth + 1));
    return;
  }
  for (const [k, v] of Object.entries(value)) walk(v, path ? `${path}.${k}` : k, found, depth + 1);
}

// GraphQL and Algolia wrap each result in a "node" or "_source" object.
const unwrap = (item) => {
  const keys = Object.keys(item);
  const inner = item.node || item._source;
  return inner && typeof inner === 'object' && keys.length <= 6 ? { ...item, node: undefined, _source: undefined, ...inner } : item;
};

export const itemKey = (item) => {
  const id = item.id ?? item.objectID ?? item._id ?? item.slug ?? item.sku ?? item.uuid ?? item.title ?? item.name;
  return id === undefined || typeof id === 'object' ? JSON.stringify(item).slice(0, 60) : String(id);
};

export const endpoint = (raw) => {
  const u = new URL(raw);
  return `${u.hostname}${u.pathname}`;
};

/** Ranked lists in JSON. Pages of the same request are joined back together. */
export function jsonLists(visit) {
  const groups = new Map();
  const add = (key, name, found, more) => {
    for (const { path, items } of found) {
      const id = `${key}|${path}`;
      const group = groups.get(id) || { from: 'data', name: `${name}${path ? ` › ${path}` : ''}`, items: [], keys: new Set(), ...more };
      for (const raw of items) {
        const item = unwrap(raw);
        const k = itemKey(item);
        if (!group.keys.has(k)) { group.keys.add(k); group.items.push(item); }
      }
      groups.set(id, group);
    }
  };
  visit.requests.forEach((r, i) => {
    if (!r.json) return;
    const u = new URL(r.url);
    const rest = [...u.searchParams].filter(([k]) => !PAGE_PARAMS.test(k)).sort().map((p) => p.join('=')).join('&');
    const found = [];
    walk(r.json, '', found);
    add(r.method === 'GET' ? `${endpoint(r.url)}?${rest}` : `post${i}`, endpoint(r.url), found, { own: r.own, url: r.url });
  });
  for (const { name, json } of visit.inline) {
    const found = [];
    walk(json, '', found);
    add(name, `page data (${name})`, found, { own: true });
  }
  return [...groups.values()].filter((g) => g.items.length >= 10).map(({ keys, ...g }) => g);
}
