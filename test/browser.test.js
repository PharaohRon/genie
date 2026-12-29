// Opens a real browser against the pretend shop and checks Genie's answers
// against the rules written in demo/server.js.

import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';
import { createDemo, TRUTH } from '../demo/server.js';
import { analyzeHar } from '../src/har.js';
import { startGuard } from '../src/netguard.js';
import { scan } from '../src/scan.js';
import { createApp } from '../src/server.js';

let shop, shopUrl, app, appUrl, dir, browser;
const listen = (server) => new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(`http://127.0.0.1:${server.address().port}/`)));

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'genie-'));
  shop = createDemo();
  shopUrl = await listen(shop);
  app = createApp({ allowPrivate: true, wait: 1500 });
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

test('a public page cannot redirect Genie to an internal one', async () => {
  const inside = createServer((req, res) => res.end('secret'));
  const secret = await listen(inside);
  const outside = createServer((req, res) => { res.writeHead(302, { location: secret }); res.end(); });
  const { port } = new URL(await listen(outside));
  // Pretend that public.test is a public host. Everything else is private.
  const guard = await startGuard(async (host) => (host === 'public.test' ? '127.0.0.1' : null));
  const guarded = await chromium.launch({ proxy: { server: guard.server } });
  try {
    const page = await guarded.newPage();
    const res = await page.goto(`http://public.test:${port}/`);
    assert.equal(res.status(), 403);
    assert.ok(!(await page.content()).includes('secret'));
  } finally {
    await guarded.close();
    guard.close();
    inside.close();
    outside.close();
  }
});

test('the web app scans, reports, reads recordings and deletes', { timeout: 120_000 }, async () => {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  await page.goto(`${appUrl}#compare`);
  const scanButton = page.getByRole('button', { name: 'Scan', exact: true });
  await page.locator('#compare').getByLabel('Website address').fill('file:///etc/passwd');
  await scanButton.click();
  await page.getByText('Genie only opens http and https').waitFor();

  await page.getByRole('link', { name: 'See an example report' }).click();
  await page.getByRole('heading', { name: 'Lantern Lane' }).waitFor();

  await page.locator('#compare').getByLabel('Website address').fill(shopUrl);
  await page.getByLabel(/Quick look/).check();
  await scanButton.click();
  await page.getByText('Keep this page open').waitFor();
  await page.getByRole('tab', { name: /How things are scored/ }).click({ timeout: 60_000 });
  await page.getByRole('heading', { name: /weighted mix|fades with age/ }).waitFor();
  await page.reload();
  await page.getByRole('tab', { name: /brings people back/ }).click();
  await page.getByRole('heading', { name: 'Streaks' }).waitFor();

  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download report' }).click()]);
  assert.match(await readFile(await file.path(), 'utf8'), /^# Genie report: Lantern Lane/);
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByText('Nothing yet.').waitFor();

  await page.getByText('Page behind a login?').click();
  await page.getByLabel('Choose HAR file').setInputFiles(join(dir, 'shop.har'));
  await page.getByRole('tab', { name: /How things are scored/ }).click({ timeout: 60_000 });
  await page.getByRole('heading', { name: 'A weighted mix of fields' }).waitFor();
  assert.deepEqual(errors, []);
});

test('the web app asks for the access code only when it is needed', { timeout: 30_000 }, async () => {
  process.env.GENIE_ACCESS_CODE = 'open sesame';
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(`${appUrl}#compare`, { waitUntil: 'networkidle' });
    const code = page.getByLabel('Genie access code');
    const scanButton = page.getByRole('button', { name: 'Scan', exact: true });
    assert.equal(await code.isVisible(), false);
    await page.locator('#compare').getByLabel('Website address').fill('file:///etc/passwd');
    await scanButton.click();
    await page.getByText('Enter your Genie access code').waitFor();
    await code.fill('wrong');
    await scanButton.click();
    await page.getByText('That access code is not right').waitFor();
    await code.fill('open sesame');
    await scanButton.click();
    await page.getByText('Genie only opens http and https').waitFor();
  } finally {
    delete process.env.GENIE_ACCESS_CODE;
    await context.close();
  }
});


test('the live sandbox shows the groups while you browse and makes a PDF', { timeout: 90_000 }, async () => {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const requests = async () => Number(await page.locator('#part-feed h2 span').textContent());
  await page.goto(appUrl);
  await page.locator('#live').getByLabel('Website address').fill(shopUrl);
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await page.locator('#part-groups').getByText('new_shopper').waitFor();
  await page.locator('#stage:not(.blank)').waitFor();

  // The shop loads more products as you scroll.
  const before = await requests();
  await page.locator('#screen').hover();
  for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, 900); await page.waitForTimeout(250); }
  await page.waitForFunction((n) => Number(document.querySelector('#part-feed h2 span').textContent) > n, before);

  // A reload brings the same session back.
  await page.reload();
  await page.locator('#part-groups').getByText('new_shopper').waitFor();
  assert.ok(await requests() > before);

  await page.getByRole('button', { name: 'End session' }).click();
  await page.getByText('You ended the session.').waitFor();
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download PDF report' }).click()]);
  assert.match(file.suggestedFilename(), /^genie-lantern-lane.*\.pdf$/);
  assert.equal((await readFile(await file.path())).subarray(0, 5).toString(), '%PDF-');
  await page.getByRole('button', { name: 'Start another' }).click();
  await page.getByRole('heading', { name: 'Use a site or app' }).waitFor();
  assert.deepEqual(errors, []);
});
