import { compareVisits } from './compare.js';
import { findFormulas } from './code.js';
import { hookFindings } from './hooks.js';
import { jsonLists, pageLists } from './lists.js';
import { analyzeList } from './scoring.js';
import { segmentFindings } from './segments.js';
import { trackingCalls, vendorsUsed } from './tracking.js';
import { siteOf } from '../capture.js';

const percent = (x) => `${Math.round(x * 100)}%`;
const weightLine = (w) => `${w.label}: ${percent(w.share)} of the weight, ${w.direction}${w.log ? ', on a log scale' : ''}`;

function scoreFinding(list, r) {
  const where = `${list.name}, ${r.items} items`;
  const out = [];
  if (r.serverScore) {
    const s = r.serverScore;
    const w = s.rebuilt?.weights;
    out.push({
      level: w ? 'tested' : 'seen', title: `The server sends its score: ${s.field}`,
      what: w
        ? `The other fields rebuild this score. They explain ${percent(s.rebuilt.fit)} of it on items Genie held back.`
        : 'The score is visible, but the other fields the page receives do not explain it. Its inputs stay on the server.',
      why: `The score puts ${percent(s.ordersPage)} of item pairs in the order shown. 50% would be a coin flip.`,
      evidence: [`List: ${where}`, ...(w || []).filter((x) => x.share >= 0.02).map(weightLine)], more: 0,
      weights: w, list: list.name,
    });
  }
  if (r.sortedBy) {
    if (!(r.serverScore && r.sortedBy.field === r.serverScore.field)) {
      out.push({
        level: 'tested', title: `Sorted by ${r.sortedBy.label}`,
        what: `This list is in ${r.sortedBy.label} order, ${r.sortedBy.direction}. No hidden mix is needed to explain it.`,
        why: `${percent(r.sortedBy.strength)} of item pairs follow this rule.`,
        evidence: [`List: ${where}`], more: 0, list: list.name,
      });
    }
    return out;
  }
  const m = r.model;
  if (!m) return out;
  // A power near zero means age barely counts, so the list is not really fading.
  const fades = m.decay && m.decay.gravity >= 0.4 ? m.decay : null;
  const useDecay = fades && fades.agreement >= m.agreement - 0.03;
  if (m.convincing || useDecay) {
    const lines = [`List: ${where}`];
    if (fades) {
      const d = fades;
      lines.push(`Hot-list formula: (${d.crowd} - 1) / (${d.age} + 2)^${d.gravity} puts ${percent(d.agreement)} of pairs in order. Any power from ${d.gravityRange[0]} to ${d.gravityRange[1]} fits about as well.`);
    }
    if (m.convincing) lines.push(`Weighted mix gets ${percent(m.agreement)} of pairs right on items it had not seen:`, ...m.weights.filter((w) => w.share >= 0.03).map(weightLine));
    if (m.bestSingle) lines.push(`Best single field: ${m.bestSingle.label}, ${percent(m.bestSingle.agreement)} of pairs`);
    out.push({
      level: 'tested', title: useDecay ? 'Popular but fades with age' : 'A weighted mix of fields',
      what: 'Genie built a stand-in formula that puts these items in nearly the same order. The real one may use other inputs that move together with these.',
      why: `Shuffled copies of this list almost never score this well (chance ${m.convincing ? m.chance : fades.chance}).`,
      evidence: lines, more: 0, weights: m.convincing ? m.weights : null, decay: fades, list: list.name,
    });
  } else {
    out.push({
      level: 'unknown', title: 'Order not explained',
      what: `The best stand-in formula gets ${percent(m.agreement)} of pairs right, too close to a coin flip to trust.`,
      why: 'The ranking probably uses data that never reaches the browser, or people placed the items by hand.',
      evidence: [`List: ${where}`, `Fields Genie tried: ${r.fields.slice(0, 12).join(', ')}`], more: 0, list: list.name, tried: r.fields.length * r.items,
    });
  }
  return out;
}

function scoringFindings(visits, vendors, now) {
  const visit = visits.find((v) => v.visitor === 'new') || visits[0];
  const site = visit.site;
  const seen = new Set();
  const lists = [...jsonLists(visit), ...pageLists(visit, now)];
  const out = [];
  for (const list of lists.slice(0, 12)) {
    const result = analyzeList(list.items, { now });
    if (!result || !result.fields.length) continue;
    const mark = `${result.items}|${result.fields.join()}|${result.sortedBy?.field}`;
    if (seen.has(mark)) continue;
    seen.add(mark);
    out.push(...scoreFinding(list, result));
  }
  // One unexplained list is worth reporting, and only when nothing else was found.
  const known = out.filter((f) => f.level !== 'unknown');
  const [puzzle] = out.filter((f) => f.level === 'unknown').sort((a, b) => b.tried - a.tried);
  out.splice(0, out.length, ...(known.length || !puzzle ? known : [puzzle]));
  const rank = { tested: 0, seen: 1, hint: 2, unknown: 3 };
  out.sort((a, b) => rank[a.level] - rank[b.level]);

  const formulas = [];
  const sources = [...visit.inlineCode.map((text) => ({ text, name: 'inline script' })),
    ...visit.scripts.filter((s) => s.text && !vendors.some((v) => v.host === s.host))
      .map((s) => ({ text: s.text, name: new URL(s.url).pathname.split('/').pop(), own: siteOf(s.host) === site }))];
  for (const s of sources) if (formulas.length < 12) formulas.push(...findFormulas(s.text, s.name));
  if (formulas.length) {
    out.push({
      level: 'seen', title: 'Scoring math in the page code',
      what: 'This arithmetic ships to every browser. Some of it may come from a library the site uses, so read it before you trust the name.',
      why: 'Code in the browser is the one place a formula can be read directly instead of estimated.',
      evidence: formulas.slice(0, 8).map((f) => `${f.name} (${f.where}): ${f.code}`), code: true, more: Math.max(0, formulas.length - 8),
    });
  }
  const tools = vendors.filter((v) => v.job === 'ranking');
  if (tools.length) {
    out.push({
      level: 'hint', title: 'Ranking services on the page',
      what: 'These services order search results or recommendations.',
      why: 'Their public docs describe the general method. The site owner sets the weights.',
      evidence: tools.map((t) => `${t.name} (${t.host})`), more: 0,
    });
  }
  return out;
}

/** Turn raw visits into the report that gets saved and shown. */
export function analyze({ url, mode, visits, tests = [], notes = [], now = Date.now() }) {
  const usable = visits.filter((v) => !v.blocked);
  if (!usable.length) throw new Error('Nothing usable was captured.');
  const vendors = vendorsUsed(usable);
  const tracking = trackingCalls(usable);
  const comparison = compareVisits(usable, tests);
  const main = usable.find((v) => v.visitor === 'new') || usable[0];

  const limits = [...notes];
  if (visits.length > usable.length) limits.push(`${visits.length - usable.length} of ${visits.length} visits were blocked by the site, and Genie left them out.`);
  if (!comparison.ran) limits.push('Genie did not compare visitors on this scan, so segments come only from names and tools it saw.');
  limits.push('Server code, databases and model files never reach the browser. Anything marked "tested" about ranking is a stand-in that behaves like the real one, not a copy of it.');
  if (comparison.ran) limits.push('Every visit came from the same internet address, so groups based on location, income area or past purchases will not show up.');

  return {
    url, mode, title: main.title, finished: new Date(now).toISOString(), visits: usable.length,
    segments: segmentFindings(usable, comparison, tests, vendors, tracking),
    hooks: hookFindings(usable, vendors),
    scoring: scoringFindings(usable, vendors, now),
    vendors, tracking, limits,
  };
}
