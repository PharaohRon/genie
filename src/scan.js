// Runs a full scan: checks the address, visits as each visitor, analyses.

import { analyze } from './analyze/index.js';
import { launch } from './browser.js';
import { captureVisit } from './capture.js';
import { parseTarget, publicResolver, startGuard, UserError } from './netguard.js';
import { fetchRobots } from './robots.js';
import { TEST_VISITORS, visitPlan } from './visitors.js';

const BLOCKED = 'Record the page in your own browser and upload the HAR file instead.';

/**
 * `lanes` is how many visits run side by side. `budget` is how many milliseconds
 * may pass before Genie stops starting new visits and works with what it has.
 */
export async function scan(address, { depth = 'full', allowPrivate = false, wait, lanes = 1, budget = Infinity, signal, onProgress = () => {} } = {}) {
  const started = Date.now();
  const url = parseTarget(address);
  const resolve = allowPrivate ? async (host) => host : publicResolver();
  if (!(await resolve(url.hostname))) throw new UserError(`${url.hostname} could not be found on the public web.`);
  const robots = await fetchRobots(url, resolve);
  if (!robots.allowed) throw new UserError(`${url.hostname} asks automated tools not to open this page (robots.txt). ${BLOCKED}`);

  const plan = visitPlan(depth);
  // Leave the gap the site asks for between visits, up to a minute.
  const gap = Math.min(robots.delay, 60) * 1000;
  const visits = [];
  let next = 0;
  let done = 0;
  let failed = 0;
  let refused = false;
  let outOfTime = false;
  let lastError;

  const guard = allowPrivate ? null : await startGuard(resolve);
  let browser;
  try {
    browser = await launch(guard ? { proxy: { server: guard.server } } : {});
    const lane = async () => {
      while (next < plan.length && !refused && !signal?.aborted) {
        const { visitor } = plan[next];
        if (next && Date.now() - started + gap * (visitor.visits || 1) > budget) { outOfTime = true; return; }
        const first = next++ === 0;
        if (!first && gap) {
          onProgress({ done, total: plan.length, text: `Waiting ${gap / 1000} seconds, as this site asks` });
          await new Promise((ok) => setTimeout(ok, gap));
        }
        onProgress({ done, total: plan.length, text: `Visiting as: ${visitor.label.toLowerCase()}` });
        try {
          visits.push(await captureVisit(browser, url.href, visitor, { wait, gap }));
        } catch (err) {
          failed++;
          lastError = err;
        }
        done++;
        // Stop knocking once the site has clearly said no.
        if (visits.length ? visits.length >= 2 && visits.slice(-2).every((v) => v.blocked) : failed >= 2) refused = true;
      }
    };
    await Promise.all(Array.from({ length: gap ? 1 : lanes }, lane));
  } finally {
    await browser?.close();
    guard?.close();
  }
  if (signal?.aborted) throw new UserError('The scan was stopped.');
  onProgress({ done: plan.length, total: plan.length, text: 'Working out the patterns' });

  if (!visits.length) throw new UserError(`Genie could not open ${url.hostname}. ${String(lastError?.message || '').split('\n')[0]}`);
  if (visits.every((v) => v.blocked)) throw new UserError(`${url.hostname} blocked the automated browser. ${BLOCKED}`);
  const notes = [];
  if (failed) notes.push(`${failed} of ${done} visits failed to load.`);
  if (outOfTime) notes.push(`This copy of Genie has a time limit, so it made ${done} of the ${plan.length} planned visits.`);
  return analyze({ url: url.href, mode: depth, visits, tests: depth === 'full' ? TEST_VISITORS : [], notes });
}
