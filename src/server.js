// The web app: a small local server, one scan at a time.

import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeHar } from './har.js';
import { toMarkdown } from './markdown.js';
import { parseTarget, UserError } from './netguard.js';
import { scan } from './scan.js';

const WEB = fileURLToPath(new URL('../web/', import.meta.url));
const FILES = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'] };
const MAX_UPLOAD = 200 * 1024 * 1024;
const MAX_QUEUE = 5;
const ID = /^[\da-f-]{36}$/;

async function readUpload(req, limit) {
  const parts = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > limit) throw new UserError('That file is too big. The limit is 200 MB.');
    parts.push(part);
  }
  return Buffer.concat(parts).toString('utf8');
}

export function createApp({ dataDir = process.env.GENIE_DATA || join(homedir(), '.genie'), allowPrivate = false, wait } = {}) {
  const jobs = new Map();
  const queue = [];
  let running = false;
  const ready = mkdir(dataDir, { recursive: true });
  const fileFor = (id) => join(dataDir, `${id}.json`);

  async function save(id, report) {
    await writeFile(`${fileFor(id)}.part`, JSON.stringify({ id, ...report }));
    await rename(`${fileFor(id)}.part`, fileFor(id));
  }

  async function pump() {
    if (running) return;
    running = true;
    for (let job = queue.shift(); job; job = queue.shift()) {
      job.state = 'running';
      try {
        await save(job.id, await job.work((p) => { job.progress = p; }));
        jobs.delete(job.id);
      } catch (err) {
        if (!(err instanceof UserError)) console.error(err);
        job.state = 'failed';
        job.error = err instanceof UserError ? err.message : 'Something went wrong during this scan. The server log has the details.';
      }
      job.work = null;
    }
    running = false;
  }

  function add(name, work) {
    if (queue.length >= MAX_QUEUE) throw new UserError('Five scans are already waiting. Try again when one finishes.');
    const job = { id: randomUUID(), name, state: 'waiting', progress: null, error: null, started: new Date().toISOString(), work };
    jobs.set(job.id, job);
    queue.push(job);
    pump();
    return { id: job.id };
  }

  const load = async (id) => {
    try { return JSON.parse(await readFile(fileFor(id), 'utf8')); } catch { return null; }
  };

  async function list() {
    const files = (await readdir(dataDir)).filter((f) => ID.test(f.replace('.json', '')) && f.endsWith('.json'));
    const done = (await Promise.all(files.map((f) => load(f.slice(0, -5))))).filter(Boolean)
      .map((r) => ({ id: r.id, name: r.url, state: 'done', mode: r.mode, started: r.finished }));
    const open = [...jobs.values()].map(({ work, ...j }) => j);
    return [...open, ...done].sort((a, b) => b.started.localeCompare(a.started));
  }

  return createServer(async (req, res) => {
    const send = (status, body, type = 'application/json', extra = {}) => {
      res.writeHead(status, {
        'content-type': `${type}; charset=utf-8`, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer',
        'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; form-action 'none'; base-uri 'none'",
        ...extra,
      });
      res.end(type === 'application/json' ? JSON.stringify(body) : body);
    };
    try {
      await ready;
      const { pathname } = new URL(req.url, 'http://genie');
      if (req.method === 'GET' && pathname === '/healthz') return send(200, { ok: true });
      if (req.method === 'GET' && FILES[pathname]) return send(200, await readFile(join(WEB, FILES[pathname][0])), FILES[pathname][1]);
      if (!pathname.startsWith('/api/')) return send(404, { error: 'Not found.' });

      // Other sites cannot add this header, so they cannot start or delete scans.
      if (req.method !== 'GET' && req.headers['x-genie'] !== '1') return send(403, { error: 'Use the Genie page to do this.' });
      if (pathname === '/api/scans' && req.method === 'GET') return send(200, await list());
      if (pathname === '/api/scans' && req.method === 'POST') {
        let body;
        try { body = JSON.parse(await readUpload(req, 10_000)); } catch { throw new UserError('Send a website address.'); }
        const url = parseTarget(body.url).href;
        const depth = body.depth === 'quick' ? 'quick' : 'full';
        return send(202, add(url, (onProgress) => scan(url, { depth, allowPrivate, wait, onProgress })));
      }
      if (pathname === '/api/recordings' && req.method === 'POST') {
        const text = await readUpload(req, MAX_UPLOAD);
        return send(202, add('Recording', () => analyzeHar(text)));
      }
      const [, id, file] = pathname.match(/^\/api\/scans\/([\da-f-]{36})(\/report\.md)?$/) || [];
      if (!id) return send(404, { error: 'Not found.' });
      if (req.method === 'DELETE') {
        if (['waiting', 'running'].includes(jobs.get(id)?.state)) return send(409, { error: 'Wait for this scan to finish first.' });
        jobs.delete(id);
        await rm(fileFor(id), { force: true });
        return send(200, { ok: true });
      }
      const report = await load(id);
      if (file) return report ? send(200, toMarkdown(report), 'text/markdown', { 'content-disposition': 'attachment; filename="genie-report.md"' }) : send(404, { error: 'Not found.' });
      if (report) return send(200, { state: 'done', report });
      const job = jobs.get(id);
      if (!job) return send(404, { error: 'That scan is gone.' });
      const { work, ...open } = job;
      return send(200, open);
    } catch (err) {
      if (err instanceof UserError) return send(400, { error: err.message });
      console.error(err);
      return send(500, { error: 'Genie hit a problem. The server log has the details.' });
    }
  });
}

export function serve({ port, allowPrivate }) {
  const host = process.env.HOST || '127.0.0.1';
  createApp({ allowPrivate }).listen(port, host, () => console.log(`Genie is ready at http://localhost:${port}`));
}
