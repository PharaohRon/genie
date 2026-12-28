// Opens a page as one visitor and records what the site sent to the browser.

import { redactText, redactUrl, redactValue, isSensitiveKey, HIDDEN } from './redact.js';
import { readPage, readTimers, watchPage } from './page-script.js';

const MAX_JSON = 3_000_000;
const MAX_SCRIPT = 3_000_000;
const MAX_SCRIPTS = 60;
const BLOCK_WORDS = /captcha|are you a robot|unusual traffic|access denied|verify you are human|checking your browser|request blocked|enable javascript and cookies to continue/i;

/** Rough "same company" test: the last two labels, or three for names like co.uk. */
export function siteOf(hostname) {
  const parts = hostname.split('.');
  if (/^[\d.]+$/.test(hostname) || parts.length < 3) return hostname;
  const take = /^(co|com|org|net|gov|ac|edu)$/.test(parts.at(-2)) && parts.at(-1).length === 2 ? 3 : 2;
  return parts.slice(-take).join('.');
}

export function parseJson(text) {
  if (!text || text.length > MAX_JSON) return undefined;
  // Some APIs put a guard such as )]}' in front of their JSON.
  const body = text.replace(/^\)\]\}'?,?\s*/, '').replace(/^for\s*\(;;\);/, '').trim();
  if (!/^[[{]/.test(body)) return undefined;
  try { return JSON.parse(body); } catch { return undefined; }
}

/** JSON the server placed inside the page, such as __NEXT_DATA__ or window.STATE = {...}. */
export function inlineJson(inline) {
  const out = [];
  for (const { id, type, text } of inline) {
    if (/json/i.test(type)) {
      const json = parseJson(text);
      if (json && !/ld\+json|importmap|speculationrules/i.test(type)) out.push({ name: id || 'page data', json });
      continue;
    }
    const m = text.match(/^\s*(?:var |let |const )?(?:window|self|globalThis)?\.?([\w$]+)\s*=\s*([[{][\s\S]*[\]}])\s*;?\s*$/);
    const json = m && parseJson(m[2]);
    if (json) out.push({ name: m[1], json });
  }
  return out;
}

export function readBody(text) {
  if (!text) return null;
  const json = parseJson(text);
  if (json !== undefined) return redactValue(json);
  if (/^[\w.%-]+=/.test(text) && text.length < 100_000) return redactValue(Object.fromEntries(new URLSearchParams(text)));
  return null;
}

export function buildRequest({ url, method, type, status, sent, body, site }) {
  const json = parseJson(body);
  return {
    url: redactUrl(url), method, type, status,
    own: siteOf(new URL(url).hostname) === site,
    sent: readBody(sent),
    json: json === undefined ? null : redactValue(json),
  };
}

export async function captureVisit(browser, target, visitor, { isPublic, wait = 2500, gap = 0 }) {
  const context = await browser.newContext({ ...visitor.context, serviceWorkers: 'allow' });
  try {
    context.setDefaultTimeout(15_000);
    await context.addInitScript(watchPage);
    await context.route('**/*', async (route) => {
      const u = new URL(route.request().url());
      if (/^https?:$/.test(u.protocol) && !(await isPublic(u.hostname))) return route.abort('blockedbyclient');
      return route.continue();
    });
    const url = new URL(target);
    for (const [k, v] of Object.entries(visitor.query || {})) url.searchParams.set(k, v);

    for (let n = 1; n < (visitor.visits || 1); n++) {
      const first = await context.newPage();
      await first.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await first.waitForTimeout(Math.max(wait, gap));
      await first.close();
    }
    return await record(context, url, visitor, wait);
  } finally {
    await context.close().catch(() => {});
  }
}

async function record(context, url, visitor, wait) {
  const page = await context.newPage();
  const pending = [];
  const requests = [];
  const scripts = [];
  let site = siteOf(url.hostname);
  let phase = 'load';

  page.on('dialog', (d) => d.dismiss().catch(() => {}));
  page.on('response', (res) => {
    const req = res.request();
    const type = req.resourceType();
    if (!/^https?:/.test(res.url())) return;
    const at = { phase, order: requests.length };
    if (type === 'script' && scripts.length < MAX_SCRIPTS) {
      const slot = { url: redactUrl(res.url()), host: new URL(res.url()).hostname, text: '' };
      scripts.push(slot);
      pending.push(res.text().then((t) => { if (t.length <= MAX_SCRIPT) slot.text = t; }).catch(() => {}));
    }
    const slot = { url: redactUrl(res.url()), method: req.method(), type, status: res.status(), ...at };
    requests.push(slot);
    const kind = res.headers()['content-type'] || '';
    const readable = /^(xhr|fetch)$/.test(type) || /json/i.test(kind);
    let sent = null;
    try { sent = req.postData(); } catch { /* binary body */ }
    pending.push((readable ? res.text() : Promise.resolve('')).catch(() => '').then((body) => {
      Object.assign(slot, buildRequest({ url: res.url(), method: req.method(), type, status: res.status(), sent, body, site }));
    }));
  });

  const opened = await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 30_000, referer: visitor.referer });
  site = siteOf(new URL(page.url()).hostname);
  await page.waitForLoadState('load', { timeout: 10_000 }).catch(() => {});
  await page.waitForTimeout(wait);

  const timersBefore = await page.evaluate(readTimers).catch(() => ({}));
  await page.waitForTimeout(2200);
  const timersAfter = await page.evaluate(readTimers).catch(() => ({}));
  const before = await page.evaluate(readPage);

  // Scroll like a reader to see whether the page keeps feeding itself.
  phase = 'scroll';
  for (let i = 0; i < 6; i++) {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)).catch(() => {});
    await page.waitForTimeout(700);
  }
  const after = await page.evaluate(readPage).catch(() => before);
  await Promise.race([Promise.all(pending), page.waitForTimeout(8000)]);

  const cookies = await context.cookies().catch(() => []);
  const status = opened?.status() ?? 0;
  const blocked = [401, 403, 429, 503].includes(status) || (before.text.length < 1500 && BLOCK_WORDS.test(before.text));

  return {
    visitor: visitor.id,
    url: redactUrl(page.url()), site, status, blocked,
    title: redactText(before.title),
    text: redactText(before.text),
    popups: [...before.popups, ...after.popups].filter((p, i, all) => all.findIndex((q) => q.text === p.text) === i)
      .map((p) => ({ ...p, text: redactText(p.text) })),
    timers: Object.entries(timersBefore).filter(([k, v]) => timersAfter[k] && timersAfter[k] !== v)
      .map(([k, v]) => ({ from: v, to: timersAfter[k] })),
    grew: { from: before.height, to: after.height },
    playing: before.playing,
    seen: after.seen,
    lists: before.lists.map((l) => ({ ...l, items: l.items.map((i) => ({ ...i, text: redactText(i.text) })) })),
    inline: inlineJson(before.inline).map((x) => ({ name: x.name, json: redactValue(x.json) })),
    inlineCode: before.inline.filter((s) => !/json/i.test(s.type)).map((s) => s.text),
    storage: before.storage.map(({ key, value }) => cleanPair(key, value)),
    cookies: cookies.map((c) => ({
      ...cleanPair(c.name, c.value), domain: c.domain,
      days: c.expires > 0 ? Math.round((c.expires - Date.now() / 1000) / 86400) : 0,
    })),
    requests, scripts,
  };
}

function cleanPair(name, value) {
  let text = String(value);
  try { text = decodeURIComponent(text); } catch { /* keep as sent */ }
  const json = parseJson(text);
  return {
    name: redactText(name),
    value: isSensitiveKey(name) ? HIDDEN : json !== undefined ? JSON.stringify(redactValue(json)).slice(0, 2000) : redactText(text).slice(0, 200),
  };
}
