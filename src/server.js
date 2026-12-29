// The same web app without Vercel: serves the page, hands requests to api.js and
// runs the live sandbox, which needs a server that stays on.

import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { status } from './access.js';
import { recordingRequest, scanRequest } from './api.js';
import { stopPhone } from './live/phone.js';
import { attachLive, liveRoutes } from './live/session.js';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };
const FILES = ['/index.html', '/app.js', '/live.js', '/screen.js', '/panel.js', '/common.js', '/markdown.js', '/style.css', '/icon.svg', '/example.json'];

export function createApp(options = {}) {
  const routes = { 'GET /api/status': status, 'POST /api/scan': (r) => scanRequest(r, options), 'POST /api/recording': recordingRequest, ...liveRoutes };
  const headers = readFile(new URL('../vercel.json', import.meta.url), 'utf8')
    .then((t) => Object.fromEntries(JSON.parse(t).headers[0].headers.map((h) => [h.key.toLowerCase(), h.value])));

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://genie');
      const path = url.pathname === '/' ? '/index.html' : url.pathname;
      if (path === '/healthz') return res.end('ok');
      if (req.method === 'GET' && FILES.includes(path)) {
        res.writeHead(200, { ...(await headers), 'content-type': `${TYPES[extname(path)]}; charset=utf-8`, 'cache-control': 'no-cache' });
        return res.end(await readFile(new URL(`../web${path}`, import.meta.url)));
      }
      const route = routes[`${req.method} ${path}`];
      if (!route) { res.writeHead(404); return res.end('Not found'); }
      const hasBody = req.method === 'POST';
      const reply = await route(new Request(url, { method: req.method, headers: req.headers, ...(hasBody && { body: Readable.toWeb(req), duplex: 'half' }) }));
      res.writeHead(reply.status, Object.fromEntries(reply.headers));
      // Closing the page ends this pipe, which stops the scan.
      return await pipeline(Readable.fromWeb(reply.body), res);
    } catch (err) {
      if (err.code === 'ERR_STREAM_PREMATURE_CLOSE') return undefined;
      console.error(err);
      if (!res.headersSent) res.writeHead(500);
      return res.end();
    }
  });
  // Uploading a big app can take longer than the five minutes Node allows.
  server.requestTimeout = 30 * 60_000;
  server.endSessions = attachLive(server, options);
  return server;
}

export function serve({ port, allowPrivate }) {
  const app = createApp({ allowPrivate });
  app.listen(port, process.env.HOST || '127.0.0.1', () => console.log(`Genie is ready at http://localhost:${port}`));
  let stopping = false;
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, async () => {
      if (stopping) return;
      stopping = true;
      await app.endSessions().catch(() => {});
      await stopPhone();
      process.exit(0);
    });
  }
}
