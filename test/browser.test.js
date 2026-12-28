// Opens a real browser against the pretend shop and checks Genie's answers
// against the rules written in demo/server.js.

import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { createDemo, TRUTH } from '../demo/server.js';
import { analyzeHar } from '../src/har.js';
import { scan } from '../src/scan.js';
import { createApp } from '../src/server.js';

let shop, shopUrl, app, appUrl, dir, browser;
const listen = (server) => new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(`http://127.0.0.1:${server.address().port}/`)));

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'genie-'));
  shop = createDemo();
  shopUrl = await listen(shop);
  app = createApp({ dataDir: dir, allowPrivate: true, wait: 1500 });
  appUrl = await listen(app);
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  shop?.close();
  app?.close();
  await rm(dir, { recursive: true, force: true });
});

const titles = (list) => list.map((f) => f.title);
const proof = (list, title) => list.find((f) => f.title === title)?.evidence.join('\n') || '';

function checkWeights(report) {
  const mix = report.scoring.find((f) => f.weights);
  assert.ok(mix, `no weighted mix in: ${titles(report.scoring).join(', ')}`);
  const total = Object.values(TRUTH.weights).reduce((s, w) => s + Math.abs(w), 0);
  for (const [field, weight] of Object.entries(TRUTH.weights)) {
    const found = mix.weights.find((w) => w.field === field);
    assert.ok(found, `${field} is missing`);
    assert.ok(Math.abs(found.share - Math.abs(weight) / total) < 0.06, `${field}: found ${found.share}, truth ${weight}`);
  }
  // Price and stock play no part in the real order.
  for (const w of mix.weights.filter((x) => !(x.field in TRUTH.weights))) assert.ok(w.share < 0.06, `${w.field}: ${w.share}`);
}

test('a full scan finds the secrets of the pretend shop', { timeout: 300_000 }, async () => {
  const r = await scan(shopUrl, { allowPrivate: true, wait: 1500 });
  assert.equal(r.visits, 16);

  assert.match(proof(r.segments, 'Returning visitor gets something different'), /segment: "new_shopper" for new visitors, "loyal"/);
  const ad = r.segments.find((f) => f.title === 'Visitor from an ad gets something different');
  assert.match(ad.evidence.join('\n'), /"deal_seeker"/);
  assert.match(ad.evidence.join('\n'), /for new visitors, [\d.]+ for this one/);
  assert.match(proof(r.segments, 'Phone visitor gets something different'), /"phone"/);
  assert.ok(!titles(r.segments).includes('UK visitor gets something different'), 'the shop treats UK visitors the same');
  assert.match(proof(r.segments, 'Visitors are split at random'), /checkout_button/);

  for (const t of ['A clock that counts down', 'Endless feed', 'Pop-up in your way', 'Streaks', 'Watches for you leaving']) assert.ok(titles(r.hooks).includes(t), `${t} is missing`);

  checkWeights(r);
  assert.match(proof(r.scoring, 'Scoring math in the page code'), /leadScore/);
});

test('a recording from a normal browser gives the same scoring answer', { timeout: 60_000 }, async () => {
  const path = join(dir, 'shop.har');
  const context = await browser.newContext({ recordHar: { path } });
  const page = await context.newPage();
  await page.goto(shopUrl);
  for (let i = 0; i < 5; i++) { await page.waitForTimeout(400); await page.evaluate(() => scrollTo(0, document.body.scrollHeight)); }
  await page.waitForTimeout(500);
  await context.close();
  const r = await analyzeHar(await readFile(path, 'utf8'));
  checkWeights(r);
  await assert.rejects(analyzeHar('{"log":{}}'), /not a HAR/);
});

test('a private address is refused unless allowed', async () => {
  await assert.rejects(scan(shopUrl), /public web/);
});

test('the web app scans, reports and deletes', { timeout: 90_000 }, async () => {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(appUrl);
  await page.getByLabel('Website address').fill('file:///etc/passwd');
  await page.getByRole('button', { name: 'Scan', exact: true }).click();
  await page.getByText('Genie only opens http and https').waitFor();

  await page.getByLabel('Website address').fill(shopUrl);
  await page.getByLabel(/Quick look/).check();
  await page.getByRole('button', { name: 'Scan', exact: true }).click();
  await page.getByRole('tab', { name: /How things are scored/ }).click({ timeout: 60_000 });
  await page.getByRole('heading', { name: /weighted mix|fades with age/ }).waitFor();
  await page.getByRole('tab', { name: /brings people back/ }).click();
  await page.getByRole('heading', { name: 'Streaks' }).waitFor();
  const id = page.url().split('#')[1];
  assert.match(await (await fetch(`${appUrl}api/scans/${id}/report.md`)).text(), /^# Genie report: Lantern Lane/);

  page.on('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByText('Nothing yet.').waitFor();
  assert.deepEqual(errors, []);
});

test('another site cannot start a scan', async () => {
  const res = await fetch(`${appUrl}api/scans`, { method: 'POST', body: '{"url":"example.com"}' });
  assert.equal(res.status, 403);
});
