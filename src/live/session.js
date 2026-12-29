// One person driving one website or app. The page talks to it over a WebSocket:
// pictures and the live panel go out, clicks and keys come in.

import { randomUUID } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { json, refuse } from '../access.js';
import { publicResolver, UserError } from '../netguard.js';
import { appName, fetchApp, saveApp, searchApps } from './apps.js';
import { reportPdf } from './pdf.js';
import { openApp, phoneProblem } from './phone.js';
import { Picture } from './picture.js';
import { FRAME, openWebsite } from './web.js';

const MAX_SITES = 3;
const AWAY = 30_000; // How long a session waits for its page to come back.
const IDLE = 15 * 60_000;
const KEEP = 8; // Finished sessions kept in memory, so the PDF still works.
const JAM = 2_000_000;

const sessions = new Map();
const tickets = new Map();
const uploads = new Map();
const running = (kind) => [...sessions.values()].filter((s) => s.kind === kind && !s.gone);

class Session {
  constructor(kind, about) {
    Object.assign(this, { id: randomUUID(), kind, about, name: about, place: about, ended: false, gone: false, dirty: false, touched: Date.now() });
    this.picture = new Picture();
    this.beat = setInterval(() => this.#tick(), 400);
  }

  tell(message) { if (this.socket?.readyState === 1) this.socket.send(JSON.stringify(message)); }

  frame(type, data) {
    if (type === FRAME.config) this.config = data;
    const s = this.socket;
    if (s?.readyState !== 1) return undefined;
    // On a slow line, skip pictures instead of falling behind. Video can only
    // resume at a full picture, so ask for one.
    if (s.bufferedAmount > JAM) { this.jammed = type !== FRAME.jpeg; return undefined; }
    if (this.jammed && type === FRAME.delta) {
      if (Date.now() - (this.asked || 0) > 1500) { this.asked = Date.now(); this.device?.input({ t: 'frame' }); }
      return undefined;
    }
    if (type === FRAME.key) this.jammed = false;
    return new Promise((ok) => s.send(Buffer.concat([Buffer.from([type]), data]), () => ok()));
  }

  attach(socket) {
    this.socket?.close(4000, 'opened somewhere else');
    this.socket = socket;
    clearTimeout(this.leaving);
    this.dirty = true;
    if (!this.device) return;
    this.hello();
    if (this.config) this.frame(FRAME.config, this.config);
    this.device.input({ t: 'frame' });
  }

  detach(socket) {
    if (this.socket !== socket) return;
    this.socket = null;
    if (!this.ended) this.leaving = setTimeout(() => this.end('You left the page.'), AWAY);
  }

  hello() {
    this.tell({ t: 'started', id: this.id, kind: this.kind, phone: this.phone, name: this.name, place: this.place, width: this.device.width, height: this.device.height });
  }

  #tick() {
    if (this.dirty && this.socket) { this.dirty = false; this.tell({ t: 'view', view: this.picture.view() }); }
    if (this.device && Date.now() - this.touched > IDLE) this.end('Nothing happened for 15 minutes, so Genie ended the session.');
  }

  async start({ address, phone, app, resolve }) {
    this.phone = phone;
    const say = (text) => this.tell({ t: 'say', text });
    const changed = (f) => (x) => { if (!this.ended) { f(x); this.dirty = true; } };
    const hooks = {
      onFrame: (type, data) => this.frame(type, data),
      onRequest: changed((r) => this.picture.add(r)),
      onLocked: changed((host) => this.picture.lock(host)),
      onScreen: changed((page) => this.picture.screen(page)),
      onPlace: ({ url }) => { this.place = url; this.tell({ t: 'place', url }); },
      onEnd: (why) => this.end(why),
    };
    let got;
    if (this.kind === 'site') {
      say('Opening the page');
      this.device = await openWebsite({ address, phone, resolve, ...hooks });
      this.name = (await this.device.title()) || this.about;
    } else {
      try {
        got = app.upload ? takeUpload(app.upload) : await fetchApp(app, { resolve, say });
        this.name = got.name;
        this.device = await openApp({ file: got.file, name: got.name, say, ...hooks });
      } finally { await got?.remove(); }
    }
    this.touched = Date.now();
    // The person may have left while the phone was starting.
    if (this.ended) { await this.device.close(); this.gone = true; return; }
    this.hello();
  }

  input(m) {
    if (!this.device || this.ended) return;
    this.touched = Date.now();
    this.device.input(m);
  }

  /** Take one last picture of the screen, stop the device and keep the findings. */
  async end(why) {
    if (this.ended) return;
    this.ended = true;
    clearInterval(this.beat);
    clearTimeout(this.leaving);
    this.view = this.picture.view({ feed: 400 });
    this.tell({ t: 'view', view: this.view });
    this.tell({ t: 'ended', why, id: this.id });
    if (this.device) {
      this.shot = await this.device.picture().catch(() => this.shot);
      await this.device.close().catch(() => {});
      this.gone = true;
    }
    const old = [...sessions.values()].filter((s) => s.gone);
    for (const s of old.slice(0, Math.max(0, old.length - KEEP))) sessions.delete(s.id);
  }

  async report(zone) {
    if (!this.ended && this.device) this.shot = await this.device.picture().catch(() => this.shot);
    return reportPdf({ name: this.name, place: this.place, kind: this.kind, phone: this.phone, started: this.picture.started, zone, view: this.view || this.picture.view({ feed: 400 }), shot: this.shot });
  }
}

function takeUpload(id) {
  const got = uploads.get(id);
  if (!got) throw new UserError('That upload is gone. Choose the file again.');
  uploads.delete(id);
  return got;
}

async function begin(socket, m, resolve) {
  const kind = m.kind === 'app' ? 'app' : 'site';
  if (kind === 'app') {
    const problem = await phoneProblem();
    if (problem) throw new UserError(problem);
    if (running('app').length) throw new UserError('The phone is in use. End that session first, or try again in a minute.');
  } else if (running('site').length >= MAX_SITES) throw new UserError('Genie is busy with other sessions. Try again in a few minutes.');
  const session = new Session(kind, String(m.address || m.app?.name || m.app?.id || 'app').slice(0, 200));
  sessions.set(session.id, session);
  session.attach(socket);
  socket.session = session;
  try {
    await session.start({ address: m.address, phone: kind === 'app' || Boolean(m.phone), app: m.app || {}, resolve });
  } catch (err) {
    session.ended = true;
    clearInterval(session.beat);
    clearTimeout(session.leaving);
    sessions.delete(session.id);
    if (socket.session === session) socket.session = null;
    throw err;
  }
}

/** Adds the live sandbox to a Node server. */
export function attachLive(server, { allowPrivate = false } = {}) {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 100_000 });
  const talk = (socket) => {
    const fail = (err) => {
      if (!(err instanceof UserError)) console.error(err);
      if (socket.readyState === 1) socket.send(JSON.stringify({ t: 'error', error: err instanceof UserError ? err.message : 'Something went wrong. The server log has the details.' }));
    };
    const shy = setTimeout(() => socket.close(), 10_000);
    let known = false;
    socket.on('error', () => {});
    socket.on('close', () => { clearTimeout(shy); socket.session?.detach(socket); });
    socket.on('message', (raw) => {
      let m;
      try { m = JSON.parse(raw); } catch { return; }
      if (!known) {
        // Only the Genie page can get a ticket, so other sites cannot connect.
        if (!tickets.delete(m.ticket)) { socket.close(4001, 'no ticket'); return; }
        known = true;
        clearTimeout(shy);
      }
      if (m.t === 'start') {
        if (!socket.session) begin(socket, m, allowPrivate ? null : publicResolver()).catch(fail);
      } else if (m.t === 'join') {
        const s = sessions.get(m.id);
        if (!s || s.ended) fail(new UserError('That session has ended.'));
        else { socket.session = s; s.attach(socket); }
      } else if (m.t === 'end') socket.session?.end('You ended the session.');
      else socket.session?.input(m);
    });
  };
  server.on('upgrade', (req, raw, head) => {
    if (new URL(req.url, 'http://genie').pathname !== '/api/live') raw.destroy();
    else sockets.handleUpgrade(req, raw, head, talk);
  });
  return () => Promise.all([...sessions.values()].map((s) => s.end('Genie was turned off.')));
}

const guarded = (work) => async (request) => {
  const no = await refuse(request);
  if (no) return no;
  try { return await work(request); } catch (err) {
    if (err instanceof UserError) return json(400, { error: err.message });
    throw err;
  }
};

export const liveRoutes = {
  'GET /api/live': async () => json(200, { app: await phoneProblem() }),
  'POST /api/live/ticket': guarded(async () => {
    const ticket = randomUUID();
    for (const [t, made] of tickets) if (Date.now() - made > 60_000) tickets.delete(t);
    tickets.set(ticket, Date.now());
    return json(200, { ticket });
  }),
  'POST /api/live/search': guarded(async (r) => json(200, { apps: await searchApps((await r.json()).text) })),
  'POST /api/live/upload': guarded(async (r) => {
    const got = await saveApp(r.body);
    let name = 'Your app';
    try { name = decodeURIComponent(r.headers.get('x-genie-name') || name); } catch { /* keep the plain name */ }
    const id = randomUUID();
    uploads.set(id, { ...got, name: appName(name) });
    setTimeout(() => { if (uploads.delete(id)) got.remove(); }, 15 * 60_000).unref();
    return json(200, { upload: id });
  }),
  'POST /api/live/pdf': guarded(async (r) => {
    const { id, zone } = await r.json();
    const s = sessions.get(id);
    if (!s) return json(404, { error: 'That session is gone. Genie only keeps the last few.' });
    return new Response(await s.report(zone), { headers: { 'content-type': 'application/pdf', 'cache-control': 'no-store' } });
  }),
};
