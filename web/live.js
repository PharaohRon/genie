// The live sandbox: shows the site or app, sends what you do to it and keeps the
// panel next to it up to date.

import { $, el, fail, post, saveFile } from './common.js';
import { clearPanel, drawPanel } from './panel.js';
import { clearScreen, showPicture, showVideo } from './screen.js';

const STORE = 'genie.live';
const TRIES = 5;
let socket = null;
let now = null; // { id, kind, phone, name, seconds, since, ended }
let tries = 0;

/** Whether this copy of Genie has the live sandbox. The one on Vercel does not. */
export const available = fetch('api/live').then((r) => (r.ok ? r.json() : null)).then((info) => {
  $('#no-live').hidden = Boolean(info);
  $('#pick').hidden = !info;
  if (!info) return false;
  $('#no-app').textContent = info.app || '';
  $('#no-app').hidden = !info.app;
  $('#with-app').hidden = Boolean(info.app);
  const id = sessionStorage.getItem(STORE);
  if (id) { show('Getting your session back'); talk({ t: 'join', id }); }
  return true;
}).catch(() => { $('#no-live').hidden = false; $('#pick').hidden = true; return false; });

const send = (m) => { if (socket?.readyState === 1 && now?.id && !now.ended) socket.send(JSON.stringify(m)); };
const mb = (n) => `${Math.max(1, Math.round(n / 1e6))} MB`;
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

function say(text) {
  $('#saying').textContent = text;
  $('#stage-note').hidden = !text;
}

/** Swap the start form for an empty session. */
function show(text) {
  now = { seconds: 0 };
  tries = 0;
  $('#pick').hidden = true;
  $('#session').hidden = false;
  $('#session').className = 'starting';
  $('#stage').className = 'blank';
  $('#clock').textContent = '';
  $('#stop').textContent = 'Cancel';
  $('#pdf').disabled = true;
  clearScreen();
  clearPanel();
  say(text);
}

function leave() {
  sessionStorage.removeItem(STORE);
  const s = socket;
  socket = null;
  now = null;
  s?.close();
  clearScreen();
  $('#session').hidden = true;
  $('#pick').hidden = false;
}

async function talk(first) {
  let mine;
  try {
    const { ticket } = await (await post('live/ticket')).json();
    if (!now) return; // Cancelled while waiting.
    mine = new WebSocket(new URL('api/live', location.href).href.replace(/^http/, 'ws').replace(/#.*/, ''));
    mine.binaryType = 'arraybuffer';
    socket = mine;
    mine.onopen = () => mine.send(JSON.stringify({ ...first, ticket }));
    mine.onmessage = ({ data }) => { if (mine === socket) hear(data); };
    mine.onclose = ({ code }) => { if (mine === socket) lost(code); };
  } catch (err) {
    if (!now) return;
    if (now.id && !now.ended) return lost();
    fail(err.message);
    leave();
  }
}

function lost(code) {
  socket = null;
  if (!now || now.ended) return;
  if (code === 4000) { finish('This session moved to another tab.'); return; }
  if (!now.id) { fail('Genie stopped answering. Try again.'); leave(); return; }
  if (tries++ >= TRIES) { finish('Genie lost the connection.'); return; }
  say('Connecting again');
  setTimeout(() => { if (now?.id && !now.ended) talk({ t: 'join', id: now.id }); }, 1000 * tries);
}

function finish(why) {
  now.ended = true;
  sessionStorage.removeItem(STORE);
  $('#session').classList.add('over');
  $('#stop').textContent = 'Start another';
  $('#clock').textContent = `Lasted ${clock(now.seconds)}`;
  say(why);
}

function started(m) {
  tries = 0;
  Object.assign(now, m, { since: Date.now() - now.seconds * 1000 });
  sessionStorage.setItem(STORE, m.id);
  const app = m.kind === 'app';
  $('#session').className = m.phone ? 'tall' : '';
  $('#stop').textContent = 'End session';
  $('#pdf').disabled = false;
  $('#home').hidden = !app;
  $('#go').hidden = app;
  $('#app-name').hidden = !app;
  $('#app-name').textContent = m.name;
  $('#reload').textContent = app ? 'Restart app' : 'Reload';
  $('#place').value = m.place;
  if (app && !('VideoDecoder' in window)) say('This browser cannot show the phone. Use a current Chrome, Edge, Safari or Firefox.');
  else say($('#stage').className === 'blank' ? 'Waiting for the first picture' : '');
}

function hear(data) {
  if (typeof data !== 'string') {
    const bytes = new Uint8Array(data);
    const drawn = () => {
      if ($('#stage').className !== 'blank') return;
      $('#stage').className = '';
      if (!now?.ended) say('');
    };
    if (bytes[0] === 1) showPicture(bytes.subarray(1), drawn);
    else showVideo(bytes[0], bytes.subarray(1), drawn, () => send({ t: 'frame' }));
    return;
  }
  const m = JSON.parse(data);
  if (m.t === 'say') say(m.text);
  else if (m.t === 'started') started(m);
  else if (m.t === 'place') { now.place = m.url; if (document.activeElement !== $('#place')) $('#place').value = m.url; }
  else if (m.t === 'view') { now.seconds = m.view.seconds; now.since = Date.now() - m.view.seconds * 1000; drawPanel(m.view); }
  else if (m.t === 'ended') finish(m.why);
  else if (m.t === 'error') { fail(m.error); leave(); }
}

function start(what, text) {
  if (now) return;
  fail();
  show(text);
  talk({ t: 'start', ...what });
}

setInterval(() => {
  if (now?.since && !now.ended) { now.seconds = Math.round((Date.now() - now.since) / 1000); $('#clock').textContent = clock(now.seconds); }
}, 1000);

// Choosing what to open.
for (const r of document.querySelectorAll('[name=kind]')) {
  r.addEventListener('change', () => {
    fail();
    $('#pick-site').hidden = r.value !== 'site';
    $('#pick-app').hidden = r.value !== 'app';
  });
  if (r.checked) r.dispatchEvent(new Event('change')); // Browsers restore this after a reload.
}

$('#pick-site').addEventListener('submit', (e) => {
  e.preventDefault();
  const form = new FormData(e.target);
  start({ kind: 'site', address: form.get('address'), phone: form.get('screen') === 'phone' }, 'Opening the browser');
});

$('#find').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('#find-text').value.trim();
  if (/^https?:\/\//i.test(text)) return start({ kind: 'app', app: { link: text } }, 'Getting the app');
  fail();
  const button = $('#find button');
  button.disabled = true;
  try {
    const { apps } = await (await post('live/search', JSON.stringify({ text }))).json();
    $('#found').replaceChildren(...(apps.length ? apps.map((a) => el('li', {},
      el('div', {}, el('strong', {}, a.name), el('span', {}, a.summary)),
      el('button', { type: 'button', className: 'quiet', 'aria-label': `Open ${a.name}`, onclick: () => start({ kind: 'app', app: { id: a.id, name: a.name } }, `Getting ${a.name}`) }, 'Open')))
      : [el('li', { className: 'none' }, `No open source app matches "${text}". Upload the app file instead.`)]));
  } catch (err) { fail(err.message); } finally { button.disabled = false; }
  return undefined;
});

$('#apk').addEventListener('change', async (e) => {
  const [file] = e.target.files;
  e.target.value = '';
  if (!file) return;
  fail();
  $('#apk').disabled = true;
  $('#apk-note').textContent = `Uploading ${file.name}, ${mb(file.size)}`;
  try {
    const { upload } = await (await post('live/upload', file, { headers: { 'content-type': 'application/octet-stream', 'x-genie-name': encodeURIComponent(file.name) } })).json();
    start({ kind: 'app', app: { upload, name: file.name } }, `Getting ${file.name} ready`);
  } catch (err) { fail(err.message); } finally { $('#apk').disabled = false; $('#apk-note').textContent = ''; }
});

// Buttons around the screen.
for (const id of ['back', 'home', 'reload']) $(`#${id}`).addEventListener('click', () => send({ t: id }));
$('#go').addEventListener('submit', (e) => { e.preventDefault(); send({ t: 'go', url: $('#place').value }); $('#place').blur(); });
$('#stop').addEventListener('click', () => {
  if (!now?.id || now.ended) leave();
  else send({ t: 'end' });
});
$('#pdf').addEventListener('click', async () => {
  const button = $('#pdf');
  const { id, name } = now;
  button.disabled = true;
  button.textContent = 'Making the PDF';
  fail();
  try {
    const res = await post('live/pdf', JSON.stringify({ id, zone: Intl.DateTimeFormat().resolvedOptions().timeZone }));
    saveFile(await res.blob(), `genie-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'report'}.pdf`);
  } catch (err) { fail(err.message); }
  button.textContent = 'Download PDF report';
  button.disabled = false;
});

// Mouse, touch and keyboard.
const screen = $('#screen');
const typing = $('#typing');
let pressed = false, hover = null, turn = null;
const spot = (e) => {
  const box = screen.getBoundingClientRect();
  return { x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height, w: screen.width, h: screen.height };
};
const flush = () => {
  if (hover) send({ t: 'move', ...hover });
  if (turn) send({ t: 'wheel', ...turn });
  hover = null;
  turn = null;
};
const later = () => { if (!hover && !turn) requestAnimationFrame(flush); };

screen.addEventListener('pointerdown', (e) => {
  if (e.button) return;
  e.preventDefault();
  screen.setPointerCapture(e.pointerId);
  pressed = true;
  flush();
  send({ t: 'down', ...spot(e) });
  // On a touch screen this would open the keyboard on every tap.
  if (e.pointerType !== 'touch') typing.focus({ preventScroll: true });
});
screen.addEventListener('pointermove', (e) => { if (pressed || !now?.phone) { later(); hover = spot(e); } });
for (const type of ['pointerup', 'pointercancel']) {
  screen.addEventListener(type, (e) => { if (!pressed) return; pressed = false; flush(); send({ t: 'up', ...spot(e) }); });
}
screen.addEventListener('wheel', (e) => {
  e.preventDefault();
  later();
  const step = e.deltaMode === 1 ? 24 : 1;
  turn = { ...spot(e), dx: (turn?.dx || 0) + e.deltaX * step, dy: (turn?.dy || 0) + e.deltaY * step };
}, { passive: false });
screen.addEventListener('contextmenu', (e) => e.preventDefault());
$('#keys').addEventListener('click', () => typing.focus());

const KEYS = ['Enter', 'Backspace', 'Delete', 'Tab', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'];
typing.addEventListener('keydown', (e) => {
  // Shift+Tab stays with this page, so keyboard users can get out again.
  if (e.isComposing || (e.key === 'Tab' && e.shiftKey)) return;
  const all = (e.ctrlKey || e.metaKey) && e.key === 'a';
  if (!all && (e.ctrlKey || e.metaKey || !KEYS.includes(e.key))) return;
  e.preventDefault();
  send({ t: 'key', key: all ? 'Control+a' : e.key });
});
const typed = () => { if (typing.value) send({ t: 'text', text: typing.value }); typing.value = ''; };
typing.addEventListener('input', (e) => { if (!e.isComposing) typed(); });
typing.addEventListener('compositionend', typed);
