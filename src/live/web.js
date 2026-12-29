// A real browser that a person drives. Frames of its screen go out as JPEG,
// clicks and keys come in, and every request is passed on as it finishes.

import { launch } from '../browser.js';
import { buildRequest, cleanPair, inlineJson, siteOf } from '../capture.js';
import { parseTarget, startGuard, UserError } from '../netguard.js';
import { readPage, readTimers, watchPage } from '../page-script.js';
import { redactText, redactUrl, redactValue } from '../redact.js';
import { NEW_VISITOR, TEST_VISITORS } from '../visitors.js';

const BODY_LIMIT = 3_000_000;
const KEYS = /^(Enter|Backspace|Delete|Tab|Escape|Arrow(Up|Down|Left|Right)|Home|End|Page(Up|Down)|Control\+a)$/;
const LOOK_EVERY = 3000;
export const FRAME = { jpeg: 1, config: 2, key: 3, delta: 4 };

export async function openWebsite({ address, phone, resolve, onFrame, onRequest, onScreen, onPlace, onEnd }) {
  const target = parseTarget(address);
  if (resolve && !(await resolve(target.hostname))) throw new UserError('Genie only opens addresses on the public web.');
  const guard = resolve ? await startGuard(resolve) : null;
  const profile = phone ? TEST_VISITORS.find((v) => v.id === 'mobile').context : { ...NEW_VISITOR.context, viewport: { width: 1280, height: 800 } };
  const browser = await launch(guard ? { proxy: { server: guard.server } } : {});
  let page, cast, closed = false, looking, last = {};

  const close = async () => {
    if (closed) return;
    closed = true;
    clearInterval(looking);
    await browser.close().catch(() => {});
    guard?.close();
  };

  try {
    // Two device pixels per point makes a phone page readable without huge frames.
    const context = await browser.newContext({ ...profile, deviceScaleFactor: phone ? 2 : 1, acceptDownloads: false });
    await context.addInitScript(watchPage);

    context.on('response', async (res) => {
      const req = res.request();
      if (!/^https?:/.test(res.url())) return;
      const type = req.resourceType();
      let sent = null, body = '', size = 0;
      try { sent = req.postData(); } catch { /* binary body */ }
      const kind = res.headers()['content-type'] || '';
      if (/^(xhr|fetch)$/.test(type) || /json/i.test(kind)) body = await res.text().catch(() => '');
      try { const s = await req.sizes(); size = Math.max(0, s.requestBodySize) + Math.max(0, s.requestHeadersSize); } catch { /* page went away */ }
      let site = '';
      try { site = siteOf(new URL(page.url()).hostname); } catch { /* blank page */ }
      onRequest({ ...buildRequest({ url: res.url(), method: req.method(), type, status: res.status(), sent, body: body.length > BODY_LIMIT ? '' : body, site }), size });
    });

    const show = async (next) => {
      page = next;
      await cast?.detach().catch(() => {});
      cast = await context.newCDPSession(next);
      const session = cast;
      cast.on('Page.screencastFrame', async ({ data, sessionId }) => {
        if (session === cast) await onFrame(FRAME.jpeg, Buffer.from(data, 'base64'));
        session.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
      });
      const { width, height } = profile.viewport;
      const scale = phone ? 2 : 1;
      await cast.send('Page.startScreencast', { format: 'jpeg', quality: 72, maxWidth: width * scale, maxHeight: height * scale });
      place();
    };
    const place = () => { if (!closed && page) onPlace({ url: page.url() }); };

    const watch = (p) => {
      p.on('dialog', (d) => d.dismiss().catch(() => {}));
      p.on('framenavigated', (f) => { if (p === page && f === p.mainFrame()) place(); });
      p.on('close', () => {
        const left = context.pages().filter((x) => x !== p);
        if (!closed && p === page && left.length) show(left.at(-1)).catch(() => {});
      });
      p.on('crash', () => onEnd('The page crashed.'));
    };
    context.on('page', (p) => { watch(p); if (page) show(p).catch(() => {}); });
    await show(await context.newPage());
    browser.on('disconnected', () => { if (!closed) onEnd('The browser stopped.'); });

    const look = async () => {
      const from = await page.evaluate(readTimers).catch(() => ({}));
      const now = await page.evaluate(readPage).catch(() => null);
      if (!now || closed) return;
      const cookies = await context.cookies(page.url()).catch(() => []);
      const same = last.url === page.url();
      onScreen({
        text: redactText(now.text), popups: now.popups.map((p) => ({ ...p, text: redactText(p.text) })), playing: now.playing, seen: now.seen,
        timers: same ? Object.entries(last.timers).filter(([k, v]) => from[k] && from[k] !== v).map(([k, v]) => ({ from: v, to: from[k] })) : [],
        inline: inlineJson(now.inline).map((x) => ({ name: x.name, json: redactValue(x.json) })),
        storage: now.storage.map(({ key, value }) => cleanPair(key, value)), cookies: cookies.map((c) => cleanPair(c.name, c.value)),
      });
      last = { url: page.url(), timers: from };
    };
    let busy = false;
    looking = setInterval(() => { if (!busy) { busy = true; look().catch(() => {}).finally(() => { busy = false; }); } }, LOOK_EVERY);

    const go = (url) => page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await go(target.href).catch((err) => {
      throw new UserError(/ERR_(NAME|CONNECTION|TUNNEL|ADDRESS|SSL|CERT)/.test(err.message) ? 'Genie could not reach that address. Check the spelling.' : 'That page did not open. Try again, or try another address.');
    });

    const at = (m) => ({ x: clamp(m.x) * profile.viewport.width, y: clamp(m.y) * profile.viewport.height });
    const touch = (type, m) => cast.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [at(m)] });
    let queue = Promise.resolve();
    const act = async (m) => {
      const mouse = page.mouse;
      const p = at(m);
      switch (m.t) {
        case 'down': if (phone) return touch('touchStart', m); await mouse.move(p.x, p.y); return mouse.down();
        case 'move': return phone ? touch('touchMove', m) : mouse.move(p.x, p.y);
        case 'up': if (phone) return touch('touchEnd', m); await mouse.move(p.x, p.y); return mouse.up();
        case 'wheel': await mouse.move(p.x, p.y); return mouse.wheel(limit(m.dx), limit(m.dy));
        case 'key': return KEYS.test(m.key) ? page.keyboard.press(m.key) : undefined;
        case 'text': return page.keyboard.insertText(String(m.text).slice(0, 2000));
        case 'back': return page.goBack({ waitUntil: 'commit', timeout: 10_000 });
        case 'reload': return page.reload({ waitUntil: 'commit', timeout: 15_000 });
        case 'go': return go(parseTarget(m.url).href);
        default: return undefined;
      }
    };
    return {
      width: profile.viewport.width, height: profile.viewport.height,
      input: (m) => { queue = queue.then(() => act(m)).catch(() => {}); },
      picture: () => page.screenshot({ type: 'jpeg', quality: 70, timeout: 8000 }),
      place: () => redactUrl(page.url()), title: () => page.title().catch(() => ''),
      close,
    };
  } catch (err) {
    await close();
    throw err;
  }
}

const clamp = (n) => Math.min(1, Math.max(0, Number(n) || 0));
const limit = (n) => Math.min(2000, Math.max(-2000, Number(n) || 0));
