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
let timer;
let tab = 'segments';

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

async function api(path, options = {}) {
  const res = await fetch(`api/${path}`, { ...options, headers: { 'x-genie': '1', ...options.headers } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || 'Genie did not answer. Is it still running?');
  return body;
}

function fail(message) {
  $('#error').hidden = !message;
  $('#error').textContent = message || '';
}

const nameOf = (s) => { try { const u = new URL(s.name); return u.host + (u.pathname === '/' ? '' : u.pathname); } catch { return s.name; } };
const when = (iso) => new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

async function drawScans() {
  const scans = await api('scans');
  const open = location.hash.slice(1);
  $('#scans').replaceChildren(...(scans.length ? scans.map((s) => el('li', {},
    el('a', { href: `#${s.id}`, 'aria-current': s.id === open ? 'page' : 'false' },
      el('strong', {}, nameOf(s)), el('span', {}, { done: when(s.started), failed: 'Did not finish', running: 'Scanning now', waiting: 'Waiting' }[s.state])))) : [el('li', { className: 'none' }, 'Nothing yet.')]));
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
  $('#report').replaceChildren(
    el('div', { className: 'head' },
      el('div', {}, el('h2', {}, r.title || r.url), el('p', {}, `${r.url}, ${r.visits} ${r.visits === 1 ? 'visit' : 'visits'}`)),
      el('div', { className: 'actions' }, el('a', { href: `api/scans/${id}/report.md`, download: 'genie-report.md' }, 'Download report'),
        el('button', { type: 'button', className: 'plain', onclick: async () => { if (!confirm('Delete this scan?')) return; await api(`scans/${id}`, { method: 'DELETE' }); location.hash = ''; } }, 'Delete'))),
    tabs, panel,
    el('section', { className: 'limits' }, el('h3', {}, 'What Genie cannot see'), el('ul', {}, r.limits.map((l) => el('li', {}, l)))));
  show(tab);
}

function drawWaiting(job) {
  const p = job.progress;
  $('#report').replaceChildren(el('div', { className: 'waiting' }, el('h2', {}, nameOf(job)),
    el('progress', p ? { max: p.total, value: p.done } : {}), el('p', {}, p?.text || (job.state === 'waiting' ? 'Waiting for its turn' : 'Opening the browser'))));
}

async function open() {
  clearTimeout(timer);
  const id = location.hash.slice(1);
  try {
    await drawScans();
    if (!id) return $('#report').replaceChildren(el('p', { className: 'empty' }, 'Scan a page with a list on it: a shop category, a news feed or search results. Lists are where scoring shows.'));
    const job = await api(`scans/${id}`);
    if (id !== location.hash.slice(1)) return;
    if (job.state === 'done') return drawReport(id, job.report);
    if (job.state === 'failed') return $('#report').replaceChildren(el('div', { className: 'waiting' }, el('h2', {}, nameOf(job)), el('p', { className: 'error' }, job.error)));
    drawWaiting(job);
    timer = setTimeout(open, 1500);
  } catch (err) {
    $('#report').replaceChildren(el('p', { className: 'error' }, err.message));
  }
}

async function begin(path, options) {
  fail();
  const button = $('#start button');
  button.disabled = true;
  try {
    const { id } = await api(path, { method: 'POST', ...options });
    tab = 'segments';
    location.hash = id;
  } catch (err) { fail(err.message); } finally { button.disabled = false; }
}

$('#start').addEventListener('submit', (e) => {
  e.preventDefault();
  const form = new FormData(e.target);
  begin('scans', { body: JSON.stringify({ url: form.get('url'), depth: form.get('depth') }) });
});
$('#har').addEventListener('change', async (e) => {
  const [file] = e.target.files;
  if (file) await begin('recordings', { body: file });
  e.target.value = '';
});
addEventListener('hashchange', open);
open();
