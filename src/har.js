// Reads a HAR file: a recording of page traffic saved from browser dev tools.
// This is how Genie looks at pages behind a login without ever seeing the login.

import { chromium } from 'playwright';
import { analyze } from './analyze/index.js';
import { buildRequest, inlineJson, siteOf } from './capture.js';
import { UserError } from './netguard.js';
import { readPage } from './page-script.js';
import { redactText, redactUrl } from './redact.js';

const bodyOf = (entry) => {
  const c = entry.response?.content;
  if (!c?.text) return '';
  return c.encoding === 'base64' ? Buffer.from(c.text, 'base64').toString('utf8') : c.text;
};

export function harToVisit(har) {
  const entries = har?.log?.entries;
  if (!Array.isArray(entries) || !entries.length) throw new UserError('That file is not a HAR recording, or it is empty.');
  const web = entries.filter((e) => /^https?:/.test(e.request?.url || ''));
  const doc = web.find((e) => /html/i.test(e.response?.content?.mimeType || '') && bodyOf(e)) || web[0];
  if (!doc) throw new UserError('That recording has no web traffic in it.');
  const site = siteOf(new URL(doc.request.url).hostname);
  const html = /html/i.test(doc.response?.content?.mimeType || '') ? bodyOf(doc) : '';
  const inline = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter((m) => !/\bsrc\s*=/i.test(m[1]) && m[2].length > 40)
    .map((m) => ({ id: m[1].match(/\bid=["']?([\w-]+)/)?.[1] || '', type: m[1].match(/\btype=["']?([\w/+.-]+)/)?.[1] || '', text: m[2] }));

  const requests = [];
  const scripts = [];
  for (const e of web) {
    const type = e._resourceType || (/json/i.test(e.response?.content?.mimeType || '') ? 'fetch' : /javascript/i.test(e.response?.content?.mimeType || '') ? 'script' : 'other');
    const body = type === 'script' ? '' : bodyOf(e);
    if (type === 'script') scripts.push({ url: redactUrl(e.request.url), host: new URL(e.request.url).hostname, text: bodyOf(e).slice(0, 3_000_000) });
    requests.push({ ...buildRequest({ url: e.request.url, method: e.request.method, type, status: e.response?.status, sent: e.request.postData?.text, body, site }), phase: 'load' });
  }
  const visit = {
    visitor: 'new', url: redactUrl(doc.request.url), site, status: 200, blocked: false,
    title: redactText(html.match(/<title[^>]*>([^<]*)/i)?.[1]?.trim() || site), text: '',
    popups: [], timers: [], grew: { from: 1, to: 1 }, playing: 0, seen: {}, lists: [],
    inline: inlineJson(inline), inlineCode: inline.filter((s) => !/json/i.test(s.type)).map((s) => s.text),
    storage: [], cookies: [], requests, scripts,
  };
  return { visit, html };
}

/** Draw the recorded page with scripts and network off, to read its lists and words. */
async function draw(html) {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ javaScriptEnabled: false });
    await context.route('**/*', (route) => route.abort());
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: 'domcontentloaded', timeout: 20_000 });
    return await page.evaluate(readPage);
  } finally {
    await browser.close();
  }
}

export async function analyzeHar(text) {
  let har;
  try { har = JSON.parse(text); } catch { throw new UserError('That file is not a HAR recording. It should be JSON.'); }
  const { visit, html } = harToVisit(har);
  if (html) {
    const page = await draw(html);
    visit.text = redactText(page.text);
    visit.lists = page.lists.map((l) => ({ ...l, items: l.items.map((i) => ({ ...i, text: redactText(i.text) })) }));
  }
  const started = Date.parse(har.log.entries[0]?.startedDateTime);
  return analyze({
    url: visit.url, mode: 'recording', visits: [visit], now: Number.isNaN(started) ? Date.now() : started,
    notes: ['This came from a recording, so Genie could not scroll the page, watch it change, or read words added after it loaded.'],
  });
}
