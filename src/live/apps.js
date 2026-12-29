// Where apps come from: the open F-Droid catalogue, a direct link, or an upload.

import { createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { request as http } from 'node:http';
import { request as https } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { parseTarget, UserError } from '../netguard.js';

export const MAX_APP = 1024 * 1024 * 1024;
/** "My-App_2.1.apk" becomes "My App 2.1". */
export const appName = (file) => file.replace(/\.(apk|xapk|apks|apkm)$/i, '').replace(/[-_ ]+/g, ' ').trim().slice(0, 80) || 'Your app';
const ID = /^[A-Za-z][\w]*(\.[A-Za-z_][\w]*)+$/;

export async function searchApps(text) {
  const q = String(text || '').trim().slice(0, 80);
  if (!q) return [];
  const res = await fetch(`https://search.f-droid.org/api/search_apps?q=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
  if (!res?.ok) throw new UserError('The app catalogue did not answer. Try again in a minute.');
  const { apps = [] } = await res.json();
  return apps.slice(0, 12).map((a) => ({ id: a.url.split('/').pop(), name: a.name, summary: a.summary })).filter((a) => ID.test(a.id));
}

/** Follow redirects by hand, so each step is checked and goes to the checked address. */
async function open(address, resolve, steps = 0) {
  const url = parseTarget(address);
  const ip = resolve ? await resolve(url.hostname) : null;
  if (resolve && !ip) throw new UserError('That link does not lead to the public web.');
  const res = await new Promise((ok, no) => {
    const lookup = ip && ((_, o, done) => (o.all ? done(null, [{ address: ip, family: ip.includes(':') ? 6 : 4 }]) : done(null, ip, ip.includes(':') ? 6 : 4)));
    const req = (url.protocol === 'https:' ? https : http)(url, { headers: { 'user-agent': 'Genie' }, timeout: 30_000, ...(lookup && { lookup }) }, ok);
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', no);
    req.end();
  }).catch(() => { throw new UserError('Genie could not reach that link.'); });
  if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
    res.resume();
    if (steps >= 8) throw new UserError('That link redirects too many times.');
    return open(new URL(res.headers.location, url).href, resolve, steps + 1);
  }
  if (res.statusCode !== 200) { res.resume(); throw new UserError(`That link answered with error ${res.statusCode}.`); }
  if (/text\/html/i.test(res.headers['content-type'] || '')) { res.resume(); throw new UserError('That link opens a web page, not an app file. Copy the link of the download itself.'); }
  return res;
}

/** Save a stream to a temporary file. Apps are zip files, so check that first. */
export async function saveApp(stream, { total = 0, onProgress = () => {} } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'genie-get-'));
  const file = join(dir, 'app');
  let size = 0, told = 0;
  const watch = new Transform({
    transform(chunk, _, next) {
      if (size === 0 && chunk.subarray(0, 2).toString() !== 'PK') return next(new UserError('That file is not an Android app. Genie takes .apk, .xapk, .apks and .apkm files.'));
      size += chunk.length;
      if (size > MAX_APP) return next(new UserError('That app is bigger than 1 GB.'));
      if (total && size - told > total / 20) { told = size; onProgress(size / total); }
      return next(null, chunk);
    },
  });
  const remove = () => rm(dir, { recursive: true, force: true });
  try {
    await pipeline(stream, watch, createWriteStream(file));
    if (!size) throw new UserError('That file is empty.');
    return { file, size, remove };
  } catch (err) {
    await remove();
    throw err instanceof UserError ? err : new UserError('The app did not finish downloading.');
  }
}

/** `source` is { id } for a catalogue app or { link }. */
export async function fetchApp(source, { resolve, say }) {
  let link = source.link, name = '';
  if (source.id) {
    if (!ID.test(source.id)) throw new UserError('That is not an app name Genie knows.');
    const res = await fetch(`https://f-droid.org/api/v1/packages/${source.id}`, { signal: AbortSignal.timeout(15_000) }).catch(() => null);
    if (!res?.ok) throw new UserError('That app is not in the catalogue.');
    const info = await res.json();
    link = `https://f-droid.org/repo/${source.id}_${info.suggestedVersionCode}.apk`;
    name = String(source.name || source.id).slice(0, 80);
  }
  const res = await open(link, resolve);
  name ||= appName(decodeURIComponent(parseTarget(link).pathname.split('/').pop()));
  const total = Number(res.headers['content-length']) || 0;
  say(`Downloading ${name}`);
  const saved = await saveApp(res, { total, onProgress: (share) => say(`Downloading ${name}: ${Math.round(share * 100)}%`) });
  return { ...saved, name };
}
