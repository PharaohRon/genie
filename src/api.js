// The two things the web page can ask for. Used by both the local server and Vercel.
// Answers are sent line by line, so the page can show progress. Nothing is saved here.

import { gunzipSync } from 'node:zlib';
import { json, onVercel, refuse } from './access.js';
import { analyzeHar } from './har.js';
import { UserError } from './netguard.js';
import { scan } from './scan.js';

const MAX_RECORDING = 200 * 1024 * 1024;
const MAX_RUNNING = 2;
let running = 0;

function stream(work) {
  if (running >= MAX_RUNNING) return json(429, { error: 'Genie is busy with other scans. Try again in a few minutes.' });
  running++;
  const stop = new AbortController();
  let beat;
  const body = new ReadableStream({
    async start(out) {
      const send = (line) => { if (!stop.signal.aborted) out.enqueue(new TextEncoder().encode(`${JSON.stringify(line)}\n`)); };
      beat = setInterval(() => send({ type: 'wait' }), 10_000);
      try {
        send({ type: 'report', report: await work((p) => send({ type: 'progress', ...p }), stop.signal) });
      } catch (err) {
        if (!(err instanceof UserError)) console.error(err);
        send({ type: 'error', error: err instanceof UserError ? err.message : 'Something went wrong during this scan. The server log has the details.' });
      } finally {
        running--;
        clearInterval(beat);
        if (!stop.signal.aborted) out.close();
      }
    },
    cancel() { stop.abort(); clearInterval(beat); },
  });
  return new Response(body, { headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
}

export async function scanRequest(request, { allowPrivate = false, wait } = {}) {
  const no = await refuse(request);
  if (no) return no;
  let body;
  try { body = await request.json(); } catch { return json(400, { error: 'Send a website address.' }); }
  // Vercel stops a request after 300 seconds. Leave room to finish the last visits.
  const limits = onVercel() ? { lanes: 2, budget: 200_000 } : {};
  return stream((onProgress, signal) => scan(body?.url, { depth: body?.depth === 'quick' ? 'quick' : 'full', allowPrivate, wait, signal, onProgress, ...limits }));
}

/** The page trims and compresses a recording before it sends it. */
export async function recordingRequest(request) {
  const no = await refuse(request);
  if (no) return no;
  const bytes = Buffer.from(await request.arrayBuffer());
  return stream(async () => {
    let text;
    try { text = gunzipSync(bytes, { maxOutputLength: MAX_RECORDING }).toString('utf8'); }
    catch { throw new UserError('That recording could not be read, or it is bigger than 200 MB.'); }
    return analyzeHar(text);
  });
}
