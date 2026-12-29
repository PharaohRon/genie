// Keeps Genie on the public web. Inside a workspace the browser could otherwise
// reach internal services and cloud metadata addresses.

import { lookup } from 'node:dns/promises';
import { createServer, request } from 'node:http';
import { BlockList, connect, isIP } from 'node:net';

const blocked = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) blocked.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) {
  blocked.addSubnet(net, bits, 'ipv6');
}

export function isPrivateAddress(ip) {
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped) return blocked.check(mapped[1], 'ipv4');
  if (/^::ffff:/i.test(ip)) return true;
  return blocked.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4');
}

export class UserError extends Error {}

export function parseTarget(raw) {
  const text = String(raw || '').trim();
  if (!text) throw new UserError('Enter a website address.');
  let url;
  try {
    url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    throw new UserError(`"${text.slice(0, 80)}" is not a website address.`);
  }
  if (!/^https?:$/.test(url.protocol)) throw new UserError('Genie only opens http and https addresses.');
  if (url.username || url.password) throw new UserError('Remove the username and password from the address.');
  return url;
}

/**
 * Returns an async resolve(hostname) that gives a public address, or null when the
 * host is unknown or any of its addresses is private.
 */
export function publicResolver() {
  const cache = new Map();
  return (hostname) => {
    const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (!cache.has(host)) {
      cache.set(host, (async () => {
        if (isIP(host)) return isPrivateAddress(host) ? null : host;
        const found = await lookup(host, { all: true });
        if (!found.length || found.some((a) => isPrivateAddress(a.address))) return null;
        return (found.find((a) => a.family === 4) || found[0]).address;
      })().catch(() => null));
    }
    return cache.get(host);
  };
}

/**
 * A proxy on this machine that every browser request goes through. It connects to
 * the exact address it checked, so redirects and changing DNS answers cannot lead
 * the browser to an internal service.
 */
export async function startGuard(resolve) {
  const sockets = new Set();
  const track = (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); s.on('error', () => s.destroy()); };
  const server = createServer(async (req, res) => {
    const refuse = (status) => { if (!res.headersSent) res.writeHead(status); res.end(); };
    try {
      const url = new URL(req.url);
      const address = url.protocol === 'http:' && (await resolve(url.hostname));
      if (!address) return refuse(403);
      const { 'proxy-connection': _, ...headers } = req.headers;
      const up = request({ host: address, port: url.port || 80, path: url.pathname + url.search, method: req.method, headers }, (reply) => {
        res.writeHead(reply.statusCode, reply.rawHeaders);
        reply.pipe(res);
      });
      up.on('error', () => refuse(502));
      res.on('close', () => up.destroy());
      return req.pipe(up);
    } catch {
      return refuse(400);
    }
  });
  server.on('connection', track);
  server.on('connect', async (req, client, head) => {
    client.on('error', () => client.destroy());
    const m = req.url.match(/^(.+):(\d+)$/);
    const address = m && (await resolve(m[1]));
    if (!address) return client.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    const up = connect(Number(m[2]), address, () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) up.write(head);
      up.pipe(client).pipe(up);
    });
    track(up);
    client.on('close', () => up.destroy());
    up.on('close', () => client.destroy());
    return undefined;
  });
  await new Promise((ok, no) => { server.once('error', no); server.listen(0, '127.0.0.1', ok); });
  return {
    server: `http://127.0.0.1:${server.address().port}`,
    close: () => { for (const s of sockets) s.destroy(); server.close(); },
  };
}
