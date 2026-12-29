// Starts Chromium. On Vercel there is no installed browser, so it unpacks one.

import { chromium } from 'playwright-core';

const SERVERLESS_FLAGS = ['--no-sandbox', '--disable-setuid-sandbox', '--no-zygote', '--in-process-gpu', '--disable-dev-shm-usage', '--disable-webgl', '--disk-cache-size=33554432'];
let unpacked;

export async function launch(options = {}) {
  if (!process.env.VERCEL) return chromium.launch(options);
  // Two scans can share one server, so unpack once and let both wait for it.
  unpacked ??= import('@sparticuz/chromium').then(({ default: pack }) => {
    pack.setGraphicsMode = false;
    return pack.executablePath();
  }).catch((err) => { unpacked = undefined; throw err; });
  return chromium.launch({ ...options, executablePath: await unpacked, args: SERVERLESS_FLAGS });
}
