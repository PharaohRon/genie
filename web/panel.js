// The live panel: what is being collected, by whom, and how you are grouped.

import { $, el } from './common.js';

const FEW = 5;
const time = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const times = (n, one) => `${n.toLocaleString()} ${n === 1 ? one : `${one}s`}`;
const some = (list, max = 3) => (list.length > max ? `${list.slice(0, max).join(', ')} and ${list.length - max} more` : list.join(', '));
const round = (n) => Number(n.toPrecision(4));
// Long names break after a colon, dot or underscore, not in the middle of a word.
const breaks = (name) => String(name).split(/(?<=[:._/])/).flatMap((part, i) => (i ? [el('wbr'), part] : [part]));

function what(f) {
  if (f.locked) return 'Encrypted for this app only, so Genie cannot read it';
  if (f.events.length) return `Sent ${some(f.events)}`;
  if (f.fields.length) return `Got ${some(f.fields, 5)}`;
  return f.job ? f.path : `${f.method} ${f.path}`;
}

// Each row is [key, name, value, note]. The key tells new rows from old ones.
const PARTS = [
  { id: 'groups', title: 'How you are grouped', empty: 'No labels yet. They show up here when a server puts you in a test, a customer level or an audience.',
    rows: (v) => v.groups.map((g) => [`${g.key}=${g.values.at(-1)}`, g.key, g.values.at(-1), `${g.why}. ${some(g.from).replace(/^told to/, 'Told to')}`]) },
  { id: 'feed', title: 'Happening now', empty: 'Nothing sent yet.', count: (v) => v.told,
    rows: (v) => v.feed.toReversed().map((f) => [String(f.n), f.to, time(f.at), what(f)]) },
  { id: 'trackers', title: 'Who is watching', empty: 'No tracking service that Genie knows, so far.',
    rows: (v) => v.trackers.map((t) => [t.name, t.name, times(t.requests, 'request'), t.does]) },
  { id: 'facts', title: 'What leaves your device', empty: 'Nothing about you or your device yet.',
    rows: (v) => v.facts.map((f) => [`${f.kind}${f.key}`, f.name, f.value, `${f.kind}. Sent to ${some(f.to)}`]) },
  { id: 'scores', title: 'Scores', empty: '',
    rows: (v) => v.scores.map((s) => [s.key, s.key, String(round(s.last)), s.min === s.max ? some(s.from) : `Between ${round(s.min)} and ${round(s.max)}. ${some(s.from)}`]) },
  { id: 'hooks', title: 'What brings you back', empty: '',
    rows: (v) => v.hooks.map((h) => [h.title, h.title, '', h.why]) },
  { id: 'locked', title: 'Could not read', empty: '',
    rows: (v) => v.locked.map((l) => [l.host, l.name, '', l.name === l.host ? 'Only accepts its own certificate' : l.host]) },
];

let last = null;
for (const p of PARTS) {
  p.list = el('ul');
  p.none = el('p', { className: 'none' }, p.empty);
  p.total = el('span');
  p.more = el('button', { type: 'button', className: 'plain', hidden: true, onclick: () => { p.open = !p.open; p.drawn = ''; if (last) draw(p, last); } });
  p.box = el('section', { id: `part-${p.id}` }, el('h2', {}, p.title, p.total), p.none, p.list, p.more);
}
$('#panel-parts').replaceChildren(...PARTS.map((p) => p.box));

function draw(p, view) {
  const rows = p.rows(view);
  const text = JSON.stringify(rows);
  if (text === p.drawn) return;
  p.drawn = text;
  p.none.hidden = rows.length > 0;
  p.box.hidden = !rows.length && !p.empty;
  p.total.textContent = rows.length ? (p.count?.(view) ?? rows.length).toLocaleString() : '';
  p.more.hidden = rows.length <= FEW;
  p.more.textContent = p.open ? 'Show fewer' : p.count ? 'Show more' : `Show all ${rows.length}`;
  p.list.replaceChildren(...rows.slice(0, p.open ? rows.length : FEW).map(([key, name, value, note]) => el('li', { className: p.known.has(key) ? '' : 'new' },
    el('strong', {}, ...breaks(name)), value && el('span', { className: 'value' }, value), el('small', {}, note))));
  for (const [key] of rows) p.known.add(key);
}

export function clearPanel() {
  last = null;
  for (const p of PARTS) {
    Object.assign(p, { known: new Set(), drawn: '', open: false });
    draw(p, { groups: [], feed: [], trackers: [], facts: [], scores: [], hooks: [], locked: [], told: 0 });
  }
}

export function drawPanel(view) {
  last = view;
  for (const p of PARTS) draw(p, view);
}
clearPanel();
