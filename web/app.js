import { toMarkdown } from './markdown.js';

const $ = (s) => document.querySelector(s);
const LEVELS = {
  tested: ['Tested', 'Genie ran a check and the result held up'],
  seen: ['Seen', 'It was in what the site sent'],
  hint: ['Hint', 'A tool or code that usually does this is present'],
  unknown: ['Not explained', 'Genie tried and could not work it out'],
};
const TABS = [
  ['segments', 'Who gets what', 'Genie found no sign of visitor groups on this page.'],
  ['hooks', 'What brings people back', 'Genie found no habit-forming patterns on this page.'],
  ['scoring', 'How things are scored', 'No ranked list here was big enough to test. Try a page with a feed, search results or a product list.'],
];
const STORE = 'genie.reports';
const KEEP = 20;
const UPLOAD_LIMIT = 4_300_000; // Vercel refuses requests over 4.5 MB.
let tab = 'segments';
let job = null;
let needsCode = false; // Ask for the code only when someone tries to scan.

/** Build an element. Text always goes in as text, never as HTML. */
function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k in node && k !== 'list') node[k] = v;
    else node.setAttribute(k, v);
  }
  node.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
  return node;
}

const saved = () => { try { return JSON.parse(localStorage.getItem(STORE)) || []; } catch { return []; } };

function save(reports) {
  // Browsers cap this storage, so drop the oldest reports until the rest fit.
  for (let list = reports.slice(0, KEEP); ; list = list.slice(0, -1)) {
    try { return localStorage.setItem(STORE, JSON.stringify(list)); } catch (err) { if (list.length <= 1) throw err; }
  }
}

function fail(message) {
  $('#error').hidden = !message;
  $('#error').textContent = message || '';
}

const nameOf = (url) => { try { const u = new URL(url); return u.host + (u.pathname === '/' ? '' : u.pathname); } catch { return url; } };
const when = (iso) => new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function drawScans() {
  const open = location.hash.slice(1);
  const row = (id, name, note) => el('li', {}, el('a', { href: `#${id}`, 'aria-current': id === open ? 'page' : 'false' }, el('strong', {}, name), el('span', {}, note)));
  const rows = saved().map((r) => row(r.id, nameOf(r.url), when(r.finished)));
  if (job) rows.unshift(row('now', nameOf(job.name), 'Scanning now'));
  const example = row('example', 'Example report', 'A pretend shop');
  example.className = 'example';
  $('#scans').replaceChildren(...(rows.length ? rows : [el('li', { className: 'none' }, 'Nothing yet.')]), example);
}

function bars(weights) {
  return el('div', { className: 'bars' }, weights.filter((w) => w.share >= 0.03).map((w) => el('div', { className: 'bar' },
    el('span', {}, w.label), el('meter', { min: 0, max: 1, value: w.share }), el('b', {}, `${Math.round(w.share * 100)}%`), el('small', {}, w.direction))));
}

function finding(f) {
  const [label, meaning] = LEVELS[f.level];
  // The bars already show the weights, so leave those lines out of the list.
  const lines = f.weights ? f.evidence.filter((e) => !/of the weight/.test(e)) : f.evidence;
  return el('article', {},
    el('h3', {}, f.title), el('span', { className: `level ${f.level}`, title: meaning }, label),
    f.what && el('p', {}, f.what), f.weights && bars(f.weights),
    f.why && el('p', { className: 'why' }, f.why),
    lines.length > 0 && el('ul', { className: f.code ? 'evidence code' : 'evidence' }, lines.map((e) => el('li', {}, e)), f.more > 0 && el('li', {}, `and ${f.more} more`)));
}

function drawReport(id, r) {
  const panel = el('div', { id: 'panel', role: 'tabpanel' });
  const show = (key) => {
    tab = key;
    const [, , empty] = TABS.find((t) => t[0] === key);
    panel.replaceChildren(...(r[key].length ? r[key].map(finding) : [el('p', { className: 'empty' }, empty)]));
    for (const b of tabs.children) { b.setAttribute('aria-selected', b.dataset.key === key); b.tabIndex = b.dataset.key === key ? 0 : -1; }
  };
  const tabs = el('div', { className: 'tabs', role: 'tablist' }, TABS.map(([key, name]) => {
    const b = el('button', { type: 'button', role: 'tab', 'aria-controls': 'panel', onclick: () => show(key) }, name, el('span', {}, String(r[key].length)));
    b.dataset.key = key;
    return b;
  }));
  tabs.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const next = [...tabs.children].at((TABS.findIndex((t) => t[0] === tab) + step) % TABS.length);
    show(next.dataset.key);
    next.focus();
  });
  const isExample = id === 'example';
  const download = () => {
    const link = el('a', { href: URL.createObjectURL(new Blob([toMarkdown(r)], { type: 'text/markdown' })), download: 'genie-report.md' });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  const remove = () => {
    if (!confirm('Delete this report?')) return;
    save(saved().filter((x) => x.id !== id));
    location.hash = '';
  };
  $('#report').replaceChildren(
    el('div', { className: 'head' },
      el('div', {}, el('h2', {}, r.title || r.url), el('p', {}, isExample ? 'A pretend shop with known rules, so you can see what a report looks like' : `${r.url}, ${r.visits} ${r.visits === 1 ? 'visit' : 'visits'}`)),
      el('div', { className: 'actions' }, el('button', { type: 'button', className: 'plain', onclick: download }, 'Download report'),
        !isExample && el('button', { type: 'button', className: 'plain danger', onclick: remove }, 'Delete'))),
    tabs, panel,
    el('section', { className: 'limits' }, el('h3', {}, 'What Genie cannot see'), el('ul', {}, r.limits.map((l) => el('li', {}, l)))));
  show(tab);
}

function drawJob() {
  if (location.hash !== '#now') return;
  const p = job.progress;
  $('#report').replaceChildren(el('div', { className: 'waiting' }, el('h2', {}, nameOf(job.name)),
    el('progress', p ? { max: p.total, value: p.done } : {}), el('p', {}, p?.text || 'Opening the browser'),
    el('p', { className: 'why' }, 'A full scan takes a few minutes. Keep this page open.'),
    el('button', { type: 'button', className: 'plain danger', onclick: () => job?.stop.abort() }, 'Stop')));
}

async function open() {
  const id = location.hash.slice(1);
  drawScans();
  if (id === 'now' && job) return drawJob();
  if (id === 'example') {
    const report = await (await fetch('example.json')).json();
    return location.hash === '#example' && drawReport(id, report);
  }
  const report = saved().find((r) => r.id === id);
  if (report) return drawReport(id, report);
  return $('#report').replaceChildren(el('div', { className: 'empty' },
    el('p', {}, 'Scan a page with a list on it: a shop category, a news feed or search results. Lists are where scoring shows.'),
    el('p', {}, el('a', { href: '#example' }, 'See an example report'))));
}

/** Read the answer line by line. The last line is the report or an error. */
async function follow(res) {
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) throw new Error('The connection ended before the scan finished. Try a quick look instead.');
    const lines = (rest + value).split('\n');
    rest = lines.pop();
    for (const line of lines.map((l) => JSON.parse(l))) {
      if (line.type === 'report') return line.report;
      if (line.type === 'error') throw new Error(line.error);
      if (line.type === 'progress') { job.progress = line; drawJob(); }
    }
  }
}

async function begin(name, path, body) {
  if (job) return;
  fail();
  job = { name, progress: null, stop: new AbortController() };
  $('#start button').disabled = true;
  let next = '';
  try {
    const code = $('#code').value.trim();
    if (needsCode && !code) { $('#lock').hidden = false; $('#code').focus(); throw new Error('Enter your Genie access code to scan. The example report is open to everyone.'); }
    const res = await fetch(`api/${path}`, { method: 'POST', body, signal: job.stop.signal, headers: { 'x-genie': '1', 'x-genie-code': encodeURIComponent(code) } });
    if (res.status === 401) { $('#lock').hidden = false; localStorage.removeItem('genie.code'); }
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Genie did not answer. Try again in a minute.');
    if (code) localStorage.setItem('genie.code', code);
    location.hash = 'now';
    const report = { id: crypto.randomUUID?.() || String(Date.now()), ...(await follow(res)) };
    save([report, ...saved()]);
    tab = 'segments';
    next = report.id;
  } catch (err) {
    if (err.name !== 'AbortError') fail(err.message);
  }
  // Do not pull someone away from another report they opened while waiting.
  const watching = location.hash === '#now' || !location.hash;
  job = null;
  $('#start button').disabled = false;
  if (watching && location.hash.slice(1) !== next) location.hash = next;
  else open();
}

/** Keep only what Genie reads. Cookies and headers never leave this computer. */
async function trimRecording(file) {
  let har;
  try { har = JSON.parse(await file.text()); } catch { throw new Error('That file is not a HAR recording. It should be JSON.'); }
  if (!har?.log?.entries?.length) throw new Error('That file is not a HAR recording, or it is empty.');
  const entries = har.log.entries.map((e) => {
    const c = e.response?.content || {};
    const useful = /html|json|javascript/i.test(c.mimeType || '');
    return {
      startedDateTime: e.startedDateTime, _resourceType: e._resourceType,
      request: { url: e.request?.url, method: e.request?.method, postData: e.request?.postData && { text: e.request.postData.text } },
      response: { status: e.response?.status, content: { mimeType: c.mimeType, ...(useful && { text: c.text, encoding: c.encoding }) } },
    };
  });
  const packed = await new Response(new Blob([JSON.stringify({ log: { entries } })]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
  if (packed.size > UPLOAD_LIMIT) throw new Error('That recording is too big, even compressed. Record one page only, then try again.');
  return packed;
}

$('#start').addEventListener('submit', (e) => {
  e.preventDefault();
  const form = new FormData(e.target);
  begin(form.get('url'), 'scan', JSON.stringify({ url: form.get('url'), depth: form.get('depth') }));
});
$('#har').addEventListener('change', async (e) => {
  const [file] = e.target.files;
  e.target.value = '';
  if (!file) return;
  try { await begin(file.name, 'recording', await trimRecording(file)); } catch (err) { fail(err.message); }
});
addEventListener('hashchange', open);
$('#code').value = localStorage.getItem('genie.code') || '';
fetch('api/status').then((r) => r.json()).then((s) => {
  needsCode = s.locked;
  if (!s.ready) fail('Scanning is off until the owner sets an access code. You can still open the example report.');
}).catch(() => {});
open();
