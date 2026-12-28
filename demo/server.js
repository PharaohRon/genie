// Lantern Lane: a small pretend shop with secrets for Genie to find.
// Its rules are written here so you can check Genie's answers against the truth.

import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { deviation, mean, seededRandom } from '../src/stats.js';

export const TRUTH = {
  // Product order. The shop never sends this score to the browser.
  weights: { clicks_week: 0.55, rating: 0.3, listed_at: -0.15 },
  segments: { returning: 'loyal', ad: 'deal_seeker', everyoneElse: 'new_shopper' },
  adDiscount: 0.1,
  experiment: 'checkout_button',
};

const ADJECTIVES = ['Brass', 'Copper', 'Amber', 'Cobalt', 'Smoky', 'Etched', 'Tall', 'Tiny', 'Folding', 'Desert'];
const THINGS = ['Lantern', 'Oil Lamp', 'Tea Glass', 'Rug', 'Incense Burner', 'Serving Tray'];

function makeProducts(now) {
  const random = seededRandom(20);
  const items = ADJECTIVES.flatMap((a) => THINGS.map((t) => `${a} ${t}`)).map((title, i) => ({
    id: 1000 + ((i * 37) % 60), title,
    price: Math.round(1200 + random() * 9000) / 100,
    rating: Math.round((3 + random() * 2) * 10) / 10,
    clicks_week: Math.round(Math.exp(2 + random() * 5)),
    stock: 1 + Math.floor(random() * 90),
    listed_at: new Date(now - (6 + random() ** 2 * 2000) * 36e5).toISOString(),
  }));
  const z = (values) => { const m = mean(values), s = deviation(values); return values.map((v) => (v - m) / s); };
  const clicks = z(items.map((i) => Math.log1p(i.clicks_week)));
  const rating = z(items.map((i) => i.rating));
  const age = z(items.map((i) => Math.log1p((now - Date.parse(i.listed_at)) / 36e5)));
  const w = TRUTH.weights;
  const score = items.map((_, i) => w.clicks_week * clicks[i] + w.rating * rating[i] + w.listed_at * age[i]);
  return items.map((item, i) => ({ item, s: score[i] })).sort((a, b) => b.s - a.s).map((x) => x.item);
}

export function createDemo() {
  const products = makeProducts(Date.now());
  let newcomers = 0;

  return createServer(async (req, res) => {
    const url = new URL(req.url, 'http://demo');
    const cookies = Object.fromEntries((req.headers.cookie || '').split(/;\s*/).filter(Boolean).map((c) => c.split('=')));
    const ad = url.searchParams.get('utm_medium') === 'cpc';
    const json = (body, headers = {}) => {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
      res.end(JSON.stringify(body));
    };
    try {
      if (url.pathname === '/api/session') {
        const visits = Number(cookies.visits || 0) + 1;
        // Newcomers take turns between the two button colours.
        const button = cookies.exp_button || (newcomers++ % 2 ? 'orange' : 'green');
        return json({
          segment: visits > 1 ? TRUTH.segments.returning : ad ? TRUTH.segments.ad : TRUTH.segments.everyoneElse,
          device: /Mobile/.test(req.headers['user-agent'] || '') ? 'phone' : 'desktop',
          experiments: { checkout_button: button },
          streak_days: visits,
        }, { 'set-cookie': [`visits=${visits}; Path=/; Max-Age=2592000`, `exp_button=${button}; Path=/; Max-Age=2592000`] });
      }
      if (url.pathname === '/api/feed') {
        const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
        const items = products.slice((page - 1) * 20, page * 20)
          .map((p) => (ad ? { ...p, price: Math.round(p.price * (1 - TRUTH.adDiscount) * 100) / 100 } : p));
        return json({ items, next: page * 20 < products.length ? page + 1 : null });
      }
      if (url.pathname === '/collect') { req.resume(); res.writeHead(204); return res.end(); }
      if (url.pathname === '/robots.txt') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('User-agent: *\nDisallow: /private\n'); }
      const file = { '/': ['index.html', 'text/html'], '/shop.js': ['shop.js', 'text/javascript'] }[url.pathname];
      if (!file) { res.writeHead(404); return res.end('Not found'); }
      res.writeHead(200, { 'content-type': `${file[1]}; charset=utf-8` });
      return res.end(await readFile(new URL(file[0], import.meta.url)));
    } catch (err) {
      res.writeHead(500);
      return res.end(String(err.message));
    }
  });
}
