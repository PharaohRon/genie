// Who may start a scan. Kept apart from the scanner so the status check stays small.

import { createHash, timingSafeEqual } from 'node:crypto';

export const onVercel = () => Boolean(process.env.VERCEL);
const isOpenToOthers = () => onVercel() || !/^(127\.0\.0\.1|localhost|::1)?$/.test(process.env.HOST || '');
export const json = (status, body) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const digest = (text) => createHash('sha256').update(text).digest();

/** `locked`: an access code is needed. `ready`: the owner has set one if they must. */
export function status() {
  const locked = Boolean(process.env.GENIE_ACCESS_CODE);
  return json(200, { locked, ready: locked || !isOpenToOthers() });
}

/** Returns an error response, or null when the request may go ahead. */
export async function refuse(request) {
  // Other sites cannot add this header, so they cannot start scans from your browser.
  if (request.headers.get('x-genie') !== '1') return json(403, { error: 'Use the Genie page to do this.' });
  const code = process.env.GENIE_ACCESS_CODE;
  if (!code) return isOpenToOthers() ? json(503, { error: 'Scanning is off until the owner sets GENIE_ACCESS_CODE.' }) : null;
  let given = '';
  try { given = decodeURIComponent(request.headers.get('x-genie-code') || ''); } catch { /* counts as wrong */ }
  if (timingSafeEqual(digest(given), digest(code))) return null;
  await new Promise((ok) => setTimeout(ok, 1000));
  return json(401, { error: 'That access code is not right.' });
}
