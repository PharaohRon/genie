// The same report as a Markdown file.

export const LEVELS = {
  tested: 'Tested', seen: 'Seen', hint: 'Hint', unknown: 'Not explained',
};

const line = (text) => text.replace(/\s+/g, ' ').replace(/([\\`*_{}[\]<>|])/g, '\\$1');

function section(title, findings, empty) {
  const out = [`## ${title}`, ''];
  if (!findings.length) return [...out, empty, ''];
  for (const f of findings) {
    out.push(`### ${line(f.title)}`, '', `**${LEVELS[f.level]}.** ${line([f.what, f.why].filter(Boolean).join(' '))}`, '');
    for (const e of f.evidence) out.push(f.code ? `- \`${e.replace(/`/g, "'")}\`` : `- ${line(e)}`);
    if (f.more) out.push(`- and ${f.more} more`);
    out.push('');
  }
  return out;
}

export function toMarkdown(r) {
  return [
    `# Genie report: ${line(r.title || r.url)}`, '',
    `${r.url}`, '', `${r.visits} ${r.visits === 1 ? 'visit' : 'visits'}, finished ${r.finished}.`, '',
    '- **Tested:** Genie ran a check and the result held up.',
    '- **Seen:** it was in what the site sent.',
    '- **Hint:** a tool or code that usually does this is present. Its use here is not confirmed.', '',
    ...section('Who gets what', r.segments, 'Genie found no sign of visitor groups.'),
    ...section('What brings people back', r.hooks, 'Genie found no habit-forming patterns.'),
    ...section('How things are scored', r.scoring, 'Genie found no ranked list big enough to test. Try a page with a feed, search results or a product list.'),
    '## What Genie cannot see', '', ...r.limits.map((l) => `- ${line(l)}`), '',
  ].join('\n');
}
