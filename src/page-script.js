// Functions that run inside the visited page. They must not use anything from
// this module's scope, because Playwright sends them over as text.

/** Runs before the site's own code and notes requests that leave no visible trace. */
export function watchPage() {
  const seen = { pushAsked: false, exitWatch: false, pushSubscribed: false };
  Object.defineProperty(window, '__genieSeen', { value: seen });
  try {
    const ask = Notification.requestPermission;
    Notification.requestPermission = function (...args) {
      seen.pushAsked = true;
      return ask.apply(this, args);
    };
  } catch { /* not available on this page */ }
  try {
    const subscribe = PushManager.prototype.subscribe;
    PushManager.prototype.subscribe = function (...args) {
      seen.pushSubscribed = true;
      return subscribe.apply(this, args);
    };
  } catch { /* not available on this page */ }
  const add = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function (type, ...rest) {
    const whole = this === document || this === document.documentElement || this === document.body;
    if (whole && type === 'mouseleave') seen.exitWatch = true;
    return add.call(this, type, ...rest);
  };
}

/** Small texts that look like a clock, with a stable path so they can be compared. */
export function readTimers() {
  const out = {};
  const clock = /\b\d{1,3}\s*:\s*\d{2}(\s*:\s*\d{2})?\b|\b\d+\s*(h|hrs?|hours?)\s*:?\s*\d+\s*(m|mins?|minutes?)|\b\d+\s*(m|mins?|minutes?)\s*:?\s*\d+\s*(s|secs?|seconds?)\b/i;
  for (const el of document.querySelectorAll('body *')) {
    if (el.children.length > 8 || el.closest('video, audio, [class*=player i]')) continue;
    const text = (el.innerText || '').replace(/\s+/g, ' ').trim();
    if (!text || text.length > 60 || !clock.test(text)) continue;
    const path = [];
    for (let n = el; n && n !== document.body; n = n.parentElement) path.unshift(`${n.tagName}:${[...n.parentElement.children].indexOf(n)}`);
    out[path.join('>')] = text;
  }
  return out;
}

/** Everything Genie needs from the rendered page. */
export function readPage() {
  const shown = (el) => {
    const box = el.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && box.right > 0 && box.left < innerWidth && box.bottom > 0 && box.top < innerHeight &&
      el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  };
  // Closed drawers often stay on the page behind everything else.
  const onTop = (el) => {
    const box = el.getBoundingClientRect();
    const x = (Math.max(box.left, 0) + Math.min(box.right, innerWidth)) / 2;
    const y = (Math.max(box.top, 0) + Math.min(box.bottom, innerHeight)) / 2;
    return el.contains(document.elementFromPoint(x, y));
  };
  const clean = (text) => (text || '').replace(/[ \t]+/g, ' ').trim();

  const popups = [...document.querySelectorAll('[role=dialog], [role=alertdialog], [aria-modal=true], dialog[open]')]
    .filter((el) => shown(el) && onTop(el))
    .map((el) => ({ text: clean(el.innerText).slice(0, 300), asksEmail: !!el.querySelector('input[type=email], input[name*=email i]') }))
    .filter((d) => d.text && !/cookie|consent|gdpr/i.test(d.text));

  let storage = {};
  try { storage = { ...localStorage }; } catch { /* blocked on this page */ }

  // Repeated blocks such as product cards or story rows, in page order.
  const lists = [];
  for (const parent of document.querySelectorAll('ul, ol, tbody, section, main, div')) {
    const kids = [...parent.children].filter((c) => !/^(SCRIPT|STYLE|TEMPLATE|LINK)$/.test(c.tagName));
    if (kids.length < 10 || kids.length > 800 || parent.closest('nav, footer, header, select, svg')) continue;
    const sign = kids.map((c) => `${c.tagName}.${[...c.classList].slice(0, 2).join('.')}`);
    const steady = (keys, k) => keys.slice(k).filter((s, i) => s === keys[i]).length / (keys.length - k);
    let step = [1, 2, 3, 4].find((k) => kids.length / k >= 8 && steady(sign, k) >= 0.8);
    if (!step && steady(kids.map((c) => c.tagName), 1) === 1) step = 1;
    if (!step) continue;
    const items = [];
    for (let i = 0; i + step <= kids.length && items.length < 120; i += step) {
      const group = kids.slice(i, i + step);
      const text = clean(group.map((g) => g.innerText || '').join('\n'));
      if (text.length < 12) continue;
      const labels = group.flatMap((g) => [...g.querySelectorAll('[aria-label]')]).map((e) => e.getAttribute('aria-label')).filter((t) => /\d/.test(t)).slice(0, 6);
      const stamp = group.map((g) => g.querySelector('time[datetime], [title^="20"]')).find(Boolean);
      items.push({ text: text.slice(0, 600), labels, stamp: stamp ? stamp.getAttribute('datetime') || stamp.getAttribute('title') : null });
    }
    if (items.length >= 10) lists.push({ where: `${parent.tagName.toLowerCase()}${parent.id ? `#${parent.id}` : ''}${parent.classList[0] ? `.${parent.classList[0]}` : ''}`, items });
  }

  return {
    title: document.title,
    text: clean(document.body?.innerText).slice(0, 80_000),
    height: document.documentElement.scrollHeight,
    popups,
    playing: [...document.querySelectorAll('video')].filter((v) => !v.paused && shown(v)).length,
    lists: lists.sort((a, b) => b.items.length - a.items.length).slice(0, 12),
    inline: [...document.scripts].filter((s) => !s.src && s.textContent.length > 40)
      .map((s) => ({ id: s.id || '', type: s.type || '', text: s.textContent.slice(0, 1_500_000) })).slice(0, 60),
    storage: Object.keys(storage).slice(0, 80).map((key) => ({ key, value: (storage[key] || '').slice(0, 2000) })),
    seen: { ...window.__genieSeen },
  };
}
