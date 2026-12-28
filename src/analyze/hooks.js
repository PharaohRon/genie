// How the site keeps people coming back.

import { HOOKS } from '../catalog/hooks.js';

const flat = (s) => s.replace(/\s+/g, ' ').trim();

function quote(text, pattern) {
  const m = text.match(pattern);
  if (!m) return null;
  const from = Math.max(0, m.index - 30);
  return flat(text.slice(from, m.index + m[0].length + 40));
}

function fieldHits(visits, pattern) {
  const hits = new Set();
  const walk = (value, source, depth = 0) => {
    if (!value || typeof value !== 'object' || depth > 8) return;
    if (Array.isArray(value)) return value.slice(0, 5).forEach((v) => walk(v, source, depth + 1));
    for (const [k, v] of Object.entries(value)) {
      if (pattern.test(k) && v !== null && v !== false && v !== '') hits.add(`${k}${typeof v === 'object' ? '' : ` = ${String(v).slice(0, 40)}`} (${source})`);
      walk(v, source, depth + 1);
    }
  };
  for (const v of visits) {
    for (const r of v.requests) if (r.json && r.own) walk(r.json, new URL(r.url).pathname);
    for (const { name, json } of v.inline) walk(json, `page data (${name})`);
  }
  return [...hits].slice(0, 6);
}

const seconds = (text) => {
  const n = (text.match(/\d+/g) || []).slice(0, 4).map(Number);
  return n.reduce((s, x) => s * 60 + x, 0);
};

export function hookFindings(visits, vendors) {
  const out = [];
  const add = (level, title, why, evidence, what = '') => { if (evidence.length) out.push({ level, title, what, why, evidence, more: 0 }); };
  const uniq = (list) => [...new Set(list.filter(Boolean))].slice(0, 6);

  add('seen', 'A clock that counts down', 'A ticking clock makes waiting feel costly, even when the deadline resets.',
    uniq(visits.flatMap((v) => v.timers.filter((t) => seconds(t.to) < seconds(t.from)).map((t) => `"${t.from}" became "${t.to}" about two seconds later`))),
    'Genie read the page twice and the number went down.');

  const feed = visits.filter((v) => v.grew.to > v.grew.from * 1.25 && v.requests.some((r) => r.phase === 'scroll' && (r.own || r.json) && /xhr|fetch|document/.test(r.type)));
  add('seen', 'Endless feed', 'With no last page there is no natural moment to stop.',
    feed.slice(0, 1).map((v) => {
      const r = v.requests.find((x) => x.phase === 'scroll' && x.json && x.own) || v.requests.find((x) => x.phase === 'scroll');
      return `Scrolling made the page grow from ${v.grew.from.toLocaleString('en-US')} to ${v.grew.to.toLocaleString('en-US')} pixels and called ${new URL(r.url).pathname}`;
    }), 'Genie scrolled to the bottom and more content loaded by itself.');

  add('seen', 'Video that plays by itself', 'Motion grabs attention, and starting costs you no decision.',
    uniq(visits.filter((v) => v.playing).map((v) => `${v.playing} video${v.playing > 1 ? 's' : ''} playing before any click`)));
  add('seen', 'Pop-up in your way', 'It interrupts at the point where you are paying the most attention.',
    uniq(visits.flatMap((v) => v.popups.map((p) => `${p.asksEmail ? 'Asks for your email: ' : ''}"${flat(p.text).slice(0, 140)}"`))));
  add('seen', 'Asks to send you notifications', 'A notification can pull you back at any hour, so the habit no longer needs you to remember.',
    uniq(visits.map((v) => (v.seen.pushAsked || v.seen.pushSubscribed) && 'The page asked the browser for notification permission during the visit')));

  for (const hook of HOOKS) {
    const words = uniq(visits.map((v) => quote(v.text, hook.text))).map((q) => `On the page: "${q}"`);
    const fields = hook.field ? fieldHits(visits, hook.field).map((f) => `In its data: ${f}`) : [];
    add('seen', hook.name, hook.why, [...words.slice(0, 3), ...fields]);
  }

  add('hint', 'Watches for you leaving', 'Sites use this to show a last offer as your mouse heads for the close button.',
    uniq(visits.map((v) => v.seen.exitWatch && 'The page listens for the mouse leaving the window')));
  add('hint', 'Tools that bring you back', 'Email, text and push tools send a message when you go quiet, often timed by a model.',
    vendors.filter((v) => v.job === 'come-back messages').map((v) => `${v.name} (${v.host})`), 'These tools loaded. Genie cannot see the messages or their timing.');
  add('hint', 'Records how you use the page', 'Teams replay visits to find where people drop off, then remove the friction.',
    vendors.filter((v) => v.job === 'session recording').map((v) => `${v.name} (${v.host})`));
  return out;
}
