// The visitors Genie pretends to be. Each one changes a single thing compared
// with the plain new visitor, so a difference has one likely cause.

import { devices } from 'playwright-core';

const plain = { locale: 'en-US', timezoneId: 'America/New_York', viewport: { width: 1366, height: 850 } };

export const NEW_VISITOR = { id: 'new', label: 'New visitor', context: plain };

export const TEST_VISITORS = [
  { id: 'returning', label: 'Returning visitor', change: 'has been here once before', context: plain, visits: 2 },
  { id: 'mobile', label: 'Phone visitor', change: 'uses an Android phone', context: { ...devices['Pixel 7'], locale: plain.locale, timezoneId: plain.timezoneId } },
  {
    id: 'ad', label: 'Visitor from an ad', change: 'arrives from a tagged Google ad link', context: plain,
    referer: 'https://www.google.com/',
    query: { utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'spring_sale' },
  },
  { id: 'uk', label: 'UK visitor', change: 'has a British browser language and clock', context: { ...plain, locale: 'en-GB', timezoneId: 'Europe/London' } },
];

export const NEW_REPEATS = 4;
export const TEST_REPEATS = 3;

/** Mix the visits so a change on the site over time cannot look like a segment. */
export function visitPlan(depth = 'full') {
  if (depth === 'quick') return [{ visitor: NEW_VISITOR, run: 1 }];
  const plan = [];
  for (let run = 1; run <= NEW_REPEATS; run++) {
    plan.push({ visitor: NEW_VISITOR, run });
    if (run <= TEST_REPEATS) for (const visitor of TEST_VISITORS) plan.push({ visitor, run });
  }
  return plan;
}
