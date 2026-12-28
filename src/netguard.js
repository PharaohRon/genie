// Keeps Genie on the public web. Inside a workspace the browser could otherwise
// reach internal services and cloud metadata addresses.

import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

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

/** Returns an async check(hostname) that is true for public hosts. Results are cached. */
export function publicHostCheck({ allowPrivate = false } = {}) {
  const cache = new Map();
  return (hostname) => {
    if (allowPrivate) return Promise.resolve(true);
    const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (!cache.has(host)) {
      cache.set(host, (async () => {
        if (isIP(host)) return !isPrivateAddress(host);
        const found = await lookup(host, { all: true });
        return found.length > 0 && found.every((a) => !isPrivateAddress(a.address));
      })().catch(() => false));
    }
    return cache.get(host);
  };
}
