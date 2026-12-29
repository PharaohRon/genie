import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findFormulas } from '../src/analyze/code.js';
import { compareVisits } from '../src/analyze/compare.js';
import { jsonLists, readCard } from '../src/analyze/lists.js';
import { analyzeList } from '../src/analyze/scoring.js';
import { status } from '../src/access.js';
import { scanRequest } from '../src/api.js';
import { trackingCalls, vendorsUsed } from '../src/analyze/tracking.js';
import { buildRequest, inlineJson, siteOf } from '../src/capture.js';
import { vendorFor } from '../src/catalog/vendors.js';
import { summary } from '../src/live/pdf.js';
import { Picture } from '../src/live/picture.js';
import * as scrcpy from '../src/live/scrcpy.js';
import { isPrivateAddress, parseTarget, publicResolver } from '../src/netguard.js';
import { redactText, redactUrl, redactValue } from '../src/redact.js';
import { readRobots } from '../src/robots.js';
import { normalQuantile, pairAgreement, ridge, seededRandom } from '../src/stats.js';

const NOW = Date.parse('2026-12-28T12:00:00Z');
const visit = (over = {}) => ({ visitor: 'new', url: 'https://shop.test/', site: 'shop.test', blocked: false, requests: [], inline: [], cookies: [], storage: [], popups: [], lists: [], ...over });
const reply = (url, json, over = {}) => ({ url, method: 'GET', type: 'fetch', status: 200, own: true, sent: null, json, ...over });

test('statistics match known answers', () => {
  assert.equal(pairAgreement([3, 2, 1]), 1);
  assert.equal(pairAgreement([1, 2, 3]), 0);
  assert.equal(pairAgreement([1, 1]), 0.5);
  assert.ok(Math.abs(normalQuantile(0.975) - 1.959964) < 1e-5);
  assert.ok(Math.abs(normalQuantile(0.01) + 2.326348) < 1e-5);
  const rows = [[1, 2], [2, 1], [3, 5], [4, 3], [5, 9]];
  const m = ridge(rows, rows.map(([a, b]) => 2 * a - 3 * b + 1), 1e-12);
  assert.ok(Math.abs(m.weights[0] - 2) < 1e-6 && Math.abs(m.weights[1] + 3) < 1e-6 && Math.abs(m.intercept - 1) < 1e-6);
});

function stories(n, seed = 5) {
  const random = seededRandom(seed);
  return Array.from({ length: n }, (_, i) => ({ id: i, votes: 2 + Math.round(Math.exp(random() * 6)), comments: Math.round(random() * 200), age_hours: 0.5 + random() * 30, length: random() }));
}

test('finds a plain sort', () => {
  const r = analyzeList(stories(30).sort((a, b) => b.votes - a.votes), { now: NOW });
  assert.equal(r.sortedBy.field, 'votes');
  assert.equal(r.sortedBy.direction, 'highest first');
});

test('recovers the gravity of a hot list', () => {
  const hot = (s) => (s.votes - 1) / (s.age_hours + 2) ** 1.8;
  const r = analyzeList(stories(60).sort((a, b) => hot(b) - hot(a)), { now: NOW });
  assert.equal(r.model.decay.crowd, 'votes');
  const [low, high] = r.model.decay.gravityRange;
  assert.ok(low <= 1.8 && high >= 1.8 && high - low < 1, `${low} to ${high}`);
});

test('rebuilds a score the server sends', () => {
  const list = stories(50).map((s) => ({ ...s, score: 4 * Math.log1p(s.votes) - 0.1 * s.age_hours + 3 })).sort((a, b) => b.score - a.score);
  const r = analyzeList(list, { now: NOW });
  assert.equal(r.serverScore.field, 'score');
  assert.ok(r.serverScore.rebuilt.fit > 0.9);
  assert.equal(r.serverScore.rebuilt.weights[0].field, 'votes');
});

test('does not invent a formula for random orders', () => {
  let fooled = 0;
  for (let s = 0; s < 40; s++) {
    const m = analyzeList(stories(30, 100 + s), { now: NOW }).model;
    if (m?.convincing || m?.decay) fooled++;
  }
  assert.ok(fooled <= 3, `${fooled} of 40 random lists looked explained`);
});

test('reads the numbers on a card', () => {
  const shop = readCard({ text: 'Brass Lantern\n$40.00 $50.00\n4.6 out of 5 stars (1,204)\nSponsored' }, NOW);
  assert.deepEqual({ ...shop, discount: Math.round(shop.discount * 100) }, { title: 'Brass Lantern', rating: 4.6, price: 40, discount: 20, reviews: 1204, sponsored: true });
  const news = readCard({ text: '3. A story (site.test)\n1.2k points by ann 3 hours ago | 45 comments' }, NOW);
  assert.equal(news.title, 'A story (site.test)');
  assert.equal(news.points, 1200);
  assert.equal(news.comments, 45);
  assert.equal(news.age_hours, 3);
  assert.equal(readCard({ text: 'Story with a stamp', stamp: '2026-12-28T10:00:00' }, NOW).age_hours, 2);
});

test('joins pages of one request and keeps different requests apart', () => {
  const page = (from) => Array.from({ length: 8 }, (_, i) => ({ id: from + i, price: i }));
  const lists = jsonLists(visit({ requests: [
    reply('https://shop.test/api/feed?page=1', { items: page(0) }),
    reply('https://shop.test/api/feed?page=2', { items: page(8) }),
    reply('https://shop.test/api/feed?slot=side&page=1', { items: page(100) }),
  ] }));
  assert.equal(lists.length, 1);
  assert.equal(lists[0].items.length, 16);
});

test('only counts differences that hold in every repeat', () => {
  const person = (visitor, body) => visit({ visitor, requests: [reply('https://shop.test/api/me', body)] });
  const visits = [
    ...['a', 'b', 'a', 'b'].map((v) => person('new', { segment: 'newbie', flags: { button_variant: v } })),
    ...[1, 2, 3].map(() => person('returning', { segment: 'loyal', flags: { button_variant: 'a' } })),
    ...['x', 'newbie', 'x'].map((s) => person('mobile', { segment: s, flags: { button_variant: 'b' } })),
  ];
  const r = compareVisits(visits, [{ id: 'returning' }, { id: 'mobile' }]);
  assert.deepEqual(r.differences.map((d) => [d.visitor, d.usual, d.got]), [['returning', 'newbie', 'loyal']]);
  assert.equal(r.differences[0].luck, 1 / 64);
  assert.deepEqual(r.random.map((x) => x.values.sort()), [['a', 'b']]);
});

test('reads scoring math, and skips look-alikes', () => {
  const code = 'const fontWeights={thin:100,bold:700};const e={leadScore:(t)=>2*t.visits+.5*t.minutes},n={rankWeights:{clicks:.5,rating:.3}};const scrollScore=1;';
  assert.deepEqual(findFormulas(code, 'app.js').map((f) => f.name), ['leadScore', 'rankWeights']);
  assert.deepEqual(findFormulas('not ( valid', 'x.js'), []);
});

test('names tools by address, not by look-alike', () => {
  assert.equal(vendorFor('https://cdn.segment.com/analytics.js').name, 'Segment');
  assert.equal(vendorFor('https://notsegment.com/x'), null);
  assert.equal(vendorFor('https://x.test/?u=https://cdn.segment.com/'), null);
});

test('lists the events and facts a page reports', () => {
  const v = visit({ requests: [
    reply('https://api.segment.io/v1/i', null, { method: 'POST', own: false, sent: { type: 'identify', traits: { plan: 'free' } } }),
    reply('https://www.google-analytics.com/g/collect?en=page_view&up.member=yes', null, { own: false }),
  ] });
  assert.deepEqual(trackingCalls([v]).map((t) => [t.to, t.events, t.facts]), [['Segment', [], { plan: 'free' }], ['Google Analytics', ['page_view'], { member: 'yes' }]]);
  assert.deepEqual(vendorsUsed([v]).map((x) => x.job), ['customer profiles', 'analytics']);
});

test('strips secrets and personal details', () => {
  assert.deepEqual(redactValue({ email: 'a@b.co', token: 'x', note: 'write a@b.co', price: 5, deep: [{ password: 1 }] }),
    { email: '[hidden]', token: '[hidden]', note: 'write [hidden]', price: 5, deep: [{ password: '[hidden]' }] });
  const flags = { IsVeryLongFeatureFlagNameEnabled2: true, IsVeryLongFeatureFlagNameEnabled3: false };
  assert.deepEqual(redactValue(flags), flags);
  assert.ok(!redactUrl('https://u:p@x.test/a?access_token=abc&q=lamp').match(/abc|u:p/));
  assert.ok(!redactText('eyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0.sig').includes('eyJ'));
});

test('stays on the public web', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '169.254.169.254', '172.20.0.1', '192.168.1.1', '::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:7f00:1']) assert.ok(isPrivateAddress(ip), ip);
  for (const ip of ['8.8.8.8', '2606:4700::1111']) assert.ok(!isPrivateAddress(ip), ip);
  assert.equal(await publicResolver()('localhost'), null);
  assert.equal(parseTarget('example.com').href, 'https://example.com/');
  assert.throws(() => parseTarget('file:///etc/passwd'), /http/);
  assert.throws(() => parseTarget(''), /Enter/);
});

test('follows robots.txt', () => {
  const text = 'User-agent: *\nDisallow: /private\nAllow: /private/open\nDisallow: /*.pdf$\n\nUser-agent: Genie\nUser-agent: other\nDisallow: /secret\nCrawl-delay: 30';
  assert.equal(readRobots(text, '/private', 'someone').allowed, false);
  assert.equal(readRobots(text, '/private/open/1', 'someone').allowed, true);
  assert.equal(readRobots(text, '/a/b.pdf', 'someone').allowed, false);
  assert.equal(readRobots(text, '/private').allowed, true);
  assert.equal(readRobots(text, '/secret/x').allowed, false);
  assert.equal(readRobots(text, '/').delay, 30);
  assert.equal(readRobots(text, '/', 'someone').delay, 0);
});

test('finds data placed inside the page', () => {
  const found = inlineJson([
    { id: '__NEXT_DATA__', type: 'application/json', text: '{"props":{"tier":"gold"}}' },
    { id: '', type: '', text: 'window.__STATE__ = {"a":[1]};' },
    { id: '', type: '', text: 'console.log(1); x = {y:2}' },
  ]);
  assert.deepEqual(found, [{ name: '__NEXT_DATA__', json: { props: { tier: 'gold' } } }, { name: '__STATE__', json: { a: [1] } }]);
  assert.equal(siteOf('www.shop.co.uk'), 'shop.co.uk');
});

test('ignores cached replies and echoes of the ad link', () => {
  const me = reply('https://shop.test/api/me', { plan: 'basic' });
  const config = reply('https://shop.test/api/config', { chat: true });
  const visits = [
    ...[1, 2, 3, 4].map(() => visit({ requests: [me, config] })),
    ...[1, 2, 3].map(() => visit({ visitor: 'returning', requests: [me] })),
    ...[1, 2, 3].map(() => visit({ visitor: 'ad', requests: [me, config], cookies: [{ name: 'campaign', value: 'spring_sale' }], storage: [{ name: 'uas', value: '{"deviceType":"mobile"}' }] })),
  ];
  const r = compareVisits(visits, [{ id: 'returning' }, { id: 'ad', query: { utm_campaign: 'spring_sale' } }]);
  assert.deepEqual(r.differences.map((d) => [d.visitor, d.echo]), [['ad', true], ['ad', true]]);
});

test('a shared copy stays closed without the right access code', async () => {
  const ask = (headers = {}) => scanRequest(new Request('http://genie/api/scan', { method: 'POST', body: '{', headers }));
  const before = { ...process.env };
  try {
    process.env.VERCEL = '1';
    delete process.env.GENIE_ACCESS_CODE;
    assert.equal((await ask()).status, 403);
    assert.equal((await ask({ 'x-genie': '1' })).status, 503);
    assert.deepEqual(await status().json(), { locked: false, ready: false });
    process.env.GENIE_ACCESS_CODE = 'open sesame';
    assert.equal((await ask({ 'x-genie': '1', 'x-genie-code': 'wrong' })).status, 401);
    assert.equal((await ask({ 'x-genie': '1', 'x-genie-code': 'open%20sesame' })).status, 400);
  } finally { process.env = before; }
});

const sent = (over) => ({ ...buildRequest({ method: 'POST', type: 'fetch', status: 200, sent: null, body: '', site: '', ...over }), size: 100 });

test('the live panel shows groups, trackers, facts and scores', () => {
  const p = new Picture();
  p.add(sent({ url: 'https://app.shop.test/me', body: '{"user":{"customer_segment":"bargain_hunter","churn_risk":0.82}}' }));
  p.add(sent({ url: 'https://firebaseremoteconfig.googleapis.com/v1/projects/1/namespaces/firebase:fetch', body: '{"entries":{"new_checkout":"true"},"state":"UPDATE"}' }));
  p.add(sent({ url: 'https://api2.amplitude.com/2/httpapi', sent: '{"events":[{"event_type":"Viewed Shoes","device_model":"Pixel 7","country":"US","dt":"2026-12-29T19:42:22.539Z"}]}' }));
  p.add(sent({ url: 'https://events.social.test/gb/api/features/sdk-abc', body: JSON.stringify({ features: { dark_mode: { defaultValue: true }, big_photos: { defaultValue: false, rules: [{ condition: { id: 'staff' }, force: true }, { variations: [false, true], weights: [0.5, 0.5], meta: [{ name: 'Control' }, { name: 'Big' }] }] } } }) }));
  p.add(sent({ url: 'https://events.social.test/t', sent: '{"events":[{"event":"feature:viewed","payload":{"featureId":"new_home","featureResultValue":false}}]}' }));
  p.lock('api.bank.test');
  p.lock('api.bank.test');
  const v = p.view();
  const group = (key) => v.groups.find((g) => g.key.endsWith(key));
  assert.equal(group('customer_segment').values.at(-1), 'bargain_hunter');
  assert.equal(group('new_checkout').values.at(-1), 'true');
  assert.equal(group('dark_mode').values.at(-1), 'true');
  assert.equal(group('big_photos').values.at(-1), 'Control 50% or Big 50%');
  assert.equal(group('new_home').values.at(-1), 'false');
  assert.ok(!v.facts.some((f) => f.key === 'dt'), 'a date is not a page title');
  assert.deepEqual(v.trackers.map((t) => t.name).sort(), ['Amplitude', 'Firebase Remote Config', 'GrowthBook', 'events.social.test']);
  assert.deepEqual(v.trackers.find((t) => t.name === 'Amplitude').events, ['Viewed Shoes']);
  assert.deepEqual(v.facts.map((f) => [f.kind, f.key, f.value]), [['Your device', 'device_model', 'Pixel 7'], ['Where you are', 'country', 'US']]);
  assert.deepEqual(v.scores.map((s) => [s.key, s.last]), [['churn_risk', 0.82]]);
  assert.deepEqual(v.locked, [{ host: 'api.bank.test', name: 'api.bank.test', times: 2 }]);
  assert.equal(v.feed.length, 6);
  assert.match(summary({ kind: 'app', view: v }).join(' '), /4 services recorded or received data.*could not read traffic to 1 server/);
});

test('reads the phone screen from bytes in any sized pieces', () => {
  const head = Buffer.alloc(13);
  head.write('h264', 1);
  head.writeUInt32BE(720, 5);
  head.writeUInt32BE(1440, 9);
  const packet = (flags, data) => { const b = Buffer.alloc(12); b.writeBigUInt64BE(flags); b.writeUInt32BE(data.length, 8); return Buffer.concat([b, Buffer.from(data)]); };
  const stream = Buffer.concat([head, packet(1n << 63n, [1, 2]), packet((1n << 62n) | 5n, [3]), packet(9n, [4, 5, 6])]);
  for (const piece of [1, 7, stream.length]) {
    const seen = [];
    const read = scrcpy.videoReader({ onSize: (s) => seen.push(s), onPacket: ({ config, key, data }) => seen.push([config, key, ...data]) });
    for (let i = 0; i < stream.length; i += piece) read(stream.subarray(i, i + piece));
    assert.deepEqual(seen, [{ width: 720, height: 1440 }, [true, false, 1, 2], [false, true, 3], [false, false, 4, 5, 6]]);
  }
  const tap = scrcpy.touch('down', { x: 0.5, y: 0.25 }, { width: 720, height: 1440 });
  assert.deepEqual([tap.length, tap[0], tap[1], tap.readInt32BE(10), tap.readInt32BE(14), tap.readUInt16BE(18), tap.readUInt16BE(20)], [32, 2, 0, 360, 360, 720, 1440]);
});
