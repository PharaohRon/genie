// Runs a full scan: checks the address, visits as each visitor, analyses.

import { chromium } from 'playwright';
import { analyze } from './analyze/index.js';
import { captureVisit } from './capture.js';
import { parseTarget, publicHostCheck, UserError } from './netguard.js';
import { fetchRobots } from './robots.js';
import { TEST_VISITORS, visitPlan } from './visitors.js';

export async function scan(address, { depth = 'full', allowPrivate = false, wait, onProgress = () => {} } = {}) {
  const url = parseTarget(address);
  const isPublic = publicHostCheck({ allowPrivate });
  if (!(await isPublic(url.hostname))) throw new UserError(`${url.hostname} could not be found on the public web.`);
  const robots = await fetchRobots(url);
  if (!robots.allowed) throw new UserError(`${url.hostname} asks automated tools not to open this page (robots.txt). Record it in your own browser and upload the HAR file instead.`);

  const plan = visitPlan(depth);
  // Leave the gap the site asks for between visits, up to a minute.
  const gap = Math.min(robots.delay, 60) * 1000;
  const visits = [];
  let failed = 0;
  let lastError;
  const browser = await chromium.launch();
  try {
    for (const [i, { visitor }] of plan.entries()) {
      if (i && gap) {
        onProgress({ done: i, total: plan.length, text: `Waiting ${gap / 1000} seconds, as this site asks` });
        await new Promise((ok) => setTimeout(ok, gap));
      }
      onProgress({ done: i, total: plan.length, text: `Visit ${i + 1} of ${plan.length}: ${visitor.label.toLowerCase()}` });
      try {
        visits.push(await captureVisit(browser, url.href, visitor, { isPublic, wait, gap }));
      } catch (err) {
        failed++;
        lastError = err;
        if (!visits.length && failed >= 2) break;
      }
      // Stop knocking once the site has clearly said no.
      if (visits.length >= 2 && visits.slice(-2).every((v) => v.blocked)) break;
    }
  } finally {
    await browser.close();
  }
  onProgress({ done: plan.length, total: plan.length, text: 'Working out the patterns' });

  if (!visits.length) throw new UserError(`Genie could not open ${url.hostname}. ${String(lastError?.message || '').split('\n')[0]}`);
  if (visits.every((v) => v.blocked)) throw new UserError(`${url.hostname} blocked the automated browser. Record the page in your own browser and upload the HAR file instead.`);
  const notes = failed ? [`${failed} of ${plan.length} visits failed to load.`] : [];
  return analyze({ url: url.href, mode: depth, visits, tests: depth === 'full' ? TEST_VISITORS : [], notes });
}
