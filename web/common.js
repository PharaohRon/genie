// Small helpers both halves of the page use.

export const $ = (s) => document.querySelector(s);

/** Build an element. Text always stays text, never HTML. */
export function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (k in e) e[k] = v; else e.setAttribute(k, v); }
  e.append(...kids.flat().filter((k) => k || k === 0));
  return e;
}

export function fail(message = '') {
  $('#error').textContent = message;
  $('#error').hidden = !message;
}

export const status = fetch('api/status').then((r) => r.json()).catch(() => ({ locked: false, ready: true }));
const STORE = 'genie.code';
$('#code').value = localStorage.getItem(STORE) || '';

function askCode() {
  $('#lock').hidden = false;
  $('#code').focus();
}

/** Send something to Genie. Asks for the access code only when this copy needs one. */
export async function post(path, body, { headers = {}, signal } = {}) {
  const code = $('#code').value.trim();
  if ((await status).locked && !code) {
    askCode();
    throw new Error('Enter your Genie access code first. The example report is open to everyone.');
  }
  const res = await fetch(`api/${path}`, { method: 'POST', body, signal, headers: { 'x-genie': '1', 'x-genie-code': encodeURIComponent(code), ...headers } });
  if (res.status === 401) { localStorage.removeItem(STORE); askCode(); }
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Genie did not answer. Try again in a minute.');
  if (code) localStorage.setItem(STORE, code);
  return res;
}

export function saveFile(blob, name) {
  const link = el('a', { href: URL.createObjectURL(blob), download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
