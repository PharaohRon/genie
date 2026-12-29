// The report you can download: one session, laid out for paper.

import { launch } from '../browser.js';

const MAX_ROWS = 60;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const count = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const round = (n) => Number(n.toPrecision(4));
const span = (s) => (s < 60 ? count(s, 'second') : count(Math.round(s / 60), 'minute'));

function list(names, max = 5) {
  if (names.length > max) return `${names.slice(0, max).join(', ')} and ${names.length - max} more`;
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] || '';
}

/** `shares` are column widths in percent. Without them all columns are equal. */
function table(heads, rows, shares = []) {
  const line = (cells, tag) => `<tr>${cells.map((c) => `<${tag}>${esc(c)}</${tag}>`).join('')}</tr>`;
  const more = rows.length - MAX_ROWS;
  return `<table>${shares.map((s) => `<col style="width:${s}%">`).join('')}<thead>${line(heads, 'th')}</thead><tbody>${rows.slice(0, MAX_ROWS).map((r) => line(r, 'td')).join('')}</tbody></table>${more > 0 ? none(`${more} more not shown.`) : ''}`;
}
const section = (title, intro, body) => `<section><h2>${title}</h2>${intro ? `<p>${intro}</p>` : ''}${body}</section>`;
const none = (text) => `<p class="soft">${text}</p>`;

export function summary({ kind, view }) {
  const { trackers, groups, facts, locked } = view;
  const out = [];
  out.push(trackers.length ? `${count(trackers.length, 'service')} recorded or received data about you: ${list(trackers.map((t) => t.name))}.` : 'Genie saw no tracking services.');
  out.push(groups.length ? `You were given ${count(groups.length, 'label')}, such as ${list(groups.slice(0, 3).map((g) => `${g.key} = ${g.values.at(-1)}`), 3)}.` : 'Genie saw no labels that put you in a group.');
  if (facts.length) out.push(`${count(facts.length, 'fact')} about you or your device went out: ${list(facts.map((f) => f.name), 6)}.`);
  if (locked.length) out.push(`Genie could not read traffic to ${count(locked.length, 'server')}. The report names them, without what was sent.`);
  if (kind === 'app' && !view.requests && !locked.length) out.push('This app sent nothing over the web while you used it.');
  return out;
}

function dateOf(time, timeZone) {
  const say = (zone) => new Date(time).toLocaleString('en-US', { year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: zone, timeZoneName: 'short' });
  try { return say(timeZone || 'UTC'); } catch { return say('UTC'); }
}

export function reportHtml({ name, place, kind, phone, started, zone, view, shot }) {
  const { trackers, groups, facts, locked, scores, hooks, others } = view;
  const type = shot?.[0] === 0x89 ? 'png' : 'jpeg';
  const who = kind === 'app' ? 'a new Android 13 phone' : phone ? 'a new visitor on a phone' : 'a new visitor on a computer';
  const parts = [];

  parts.push(groups.length
    ? section('How you were grouped', 'Labels the servers gave you, or passed on about you.', table(['Label', 'Value', 'What it is', 'Seen in'], groups.map((g) => [g.key, g.values.join(', then '), g.why, g.from.join(', ')])))
    : section('How you were grouped', '', none('Genie saw no labels. The company may still group you on its own servers.')));
  if (scores.length) {
    parts.push(section('Scores that were sent', 'Numbers with names that suggest a score. They may rate you or the items on the screen.',
      table(['Name', 'Latest', 'Range', 'Seen in'], scores.map((s) => [s.key, round(s.last), s.min === s.max ? 'one value' : `${round(s.min)} to ${round(s.max)}`, s.from.join(', ')]))));
  }
  parts.push(section('Who was watching', '', trackers.length
    ? table(['Service', 'What it does', 'Requests', 'Events it was told about'], trackers.map((t) => [t.name, t.does, t.requests, t.events.slice(0, 12).join(', ')]), [22, 33, 12, 33])
    : none('Nothing from the list of services Genie knows.')));
  if (facts.length) {
    const kinds = [...new Set(facts.map((f) => f.kind))];
    parts.push(section('What left your device', '', kinds.map((k) => `<h3>${k}</h3>${table(['Field', 'Value', 'Sent to'], facts.filter((f) => f.kind === k).map((f) => [f.name, f.value, f.to.slice(0, 6).join(', ')]), [25, 40, 35])}`).join('')));
  }
  if (hooks.length) parts.push(section('What brings people back', '', table(['Pattern', 'Why it works', 'What Genie saw'], hooks.map((h) => [h.title, h.why, h.evidence]))));
  if (locked.length) {
    parts.push(section('Traffic Genie could not read', 'These servers refused a connection that Genie could read, so Genie let the traffic pass unread.',
      `<p>${locked.map((l) => esc(l.name === l.host ? l.host : `${l.name} (${l.host})`)).join(', ')}</p>`));
  }
  if (others.length) parts.push(section('Other servers contacted', '', table(['Server', 'Requests'], others.map((o) => [o.host, o.requests]), [85, 15])));
  parts.push(section('What this report cannot tell you', '', `<ul>
    <li>Rules and scores that stay on the company's servers. Genie only sees what crosses the network.</li>
    <li>Whether a label changed what you saw.</li>
    <li>Anything on screens you did not open.</li></ul>`));

  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Genie report: ${esc(name)}</title><style>
    body { margin: 0; font: 10.5pt/1.5 Arial, "Liberation Sans", "DejaVu Sans", sans-serif; color: #17252a; }
    header { display: flex; gap: 28px; justify-content: space-between; padding-bottom: 18px; border-bottom: 3px solid #0b5d5b; }
    header img { max-width: ${phone ? '130px' : '260px'}; max-height: 270px; border: 1px solid #d5dedd; border-radius: 6px; object-fit: contain; align-self: start; }
    h1 { margin: 0 0 4px; font-size: 22pt; line-height: 1.2; overflow-wrap: anywhere; }
    h2 { margin: 26px 0 6px; font-size: 14pt; break-after: avoid; }
    h3 { margin: 14px 0 4px; font-size: 11pt; break-after: avoid; }
    p { margin: 0 0 8px; } .soft { color: #52666b; } .place { overflow-wrap: anywhere; }
    ul { margin: 14px 0 0; padding-left: 18px; } li { margin: 4px 0; }
    table { width: 100%; border-collapse: collapse; font-size: 9.5pt; table-layout: fixed; }
    th { text-align: left; font-weight: 600; border-bottom: 1.5px solid #17252a; }
    th, td { padding: 5px 10px 5px 0; vertical-align: top; overflow-wrap: anywhere; }
    td { border-bottom: 1px solid #d5dedd; } tr { break-inside: avoid; }
  </style><body><header><div><h1>${esc(name)}</h1><p class="soft place">${esc(place)}</p>
  <p class="soft">${dateOf(started, zone)}. ${span(view.seconds)} as ${who}, ${count(view.requests, 'request')}.</p>
  <ul>${summary({ kind, view }).map((s) => `<li>${esc(s)}</li>`).join('')}</ul></div>${shot?.length ? `<img alt="" src="data:image/${type};base64,${shot.toString('base64')}">` : ''}</header>${parts.join('')}</body></html>`;
}

export async function reportPdf(data) {
  const browser = await launch();
  try {
    const page = await browser.newPage();
    await page.setContent(reportHtml(data), { waitUntil: 'load' });
    return await page.pdf({
      format: 'Letter', printBackground: true, displayHeaderFooter: true, headerTemplate: '<span></span>',
      footerTemplate: '<div style="width:100%;padding:0 0.7in;font:8px sans-serif;color:#52666b;display:flex;justify-content:space-between"><span>Made with Genie</span><span class="pageNumber"></span></div>',
      margin: { top: '0.6in', bottom: '0.7in', left: '0.7in', right: '0.7in' },
    });
  } finally {
    await browser.close();
  }
}
