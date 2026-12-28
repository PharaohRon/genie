// Reads robots.txt the way crawlers are expected to (RFC 9309).

function parse(text) {
  const groups = [];
  let group = null;
  let lastWasAgent = false;
  for (const line of text.split(/\r?\n/)) {
    const m = line.replace(/#.*/, '').match(/^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i);
    if (!m) continue;
    const key = m[1].toLowerCase();
    if (key === 'user-agent') {
      if (!lastWasAgent) groups.push((group = { agents: [], rules: [] }));
      group.agents.push(m[2].toLowerCase());
      lastWasAgent = true;
    } else {
      lastWasAgent = false;
      if (group && key === 'crawl-delay' && Number(m[2]) > 0) group.delay = Number(m[2]);
      if (group && (key === 'allow' || key === 'disallow') && m[2]) group.rules.push({ allow: key === 'allow', path: m[2] });
    }
  }
  return groups;
}

function matches(pattern, path) {
  const end = pattern.endsWith('$');
  const body = (end ? pattern.slice(0, -1) : pattern)
    .split(/\*+/).map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp(`^${body}${end ? '$' : ''}`).test(path);
}

/** What robots.txt says about one path: may we open it, and how many seconds to wait between visits. */
export function readRobots(text, path, agent = 'genie') {
  const groups = parse(text);
  const mine = groups.filter((g) => g.agents.includes(agent));
  const chosen = mine.length ? mine : groups.filter((g) => g.agents.includes('*'));
  const rules = chosen.flatMap((g) => g.rules);
  const hit = rules
    .filter((r) => matches(r.path, path))
    .sort((a, b) => b.path.length - a.path.length || Number(b.allow) - Number(a.allow))[0];
  return { allowed: !hit || hit.allow, delay: Math.max(0, ...chosen.map((g) => g.delay || 0)) };
}

export async function fetchRobots(url) {
  try {
    const res = await fetch(new URL('/robots.txt', url), { signal: AbortSignal.timeout(8000), headers: { 'user-agent': 'Genie' } });
    if (!res.ok || /html/i.test(res.headers.get('content-type') || '')) return { allowed: true, delay: 0 };
    return readRobots((await res.text()).slice(0, 500_000), url.pathname + url.search);
  } catch {
    return { allowed: true, delay: 0 };
  }
}
