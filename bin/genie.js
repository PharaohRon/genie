#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { analyzeHar } from '../src/har.js';
import { toMarkdown } from '../src/markdown.js';
import { UserError } from '../src/netguard.js';

const HELP = `Genie shows how a website groups, hooks and ranks people.

  genie serve                 open the web app (default port 4600)
  genie scan <address>        scan a page and print a report
  genie read <file.har>       read a recording from your own browser
  genie demo                  start a pretend shop with known secrets

Options
  --quick                     one visit, no visitor tests
  --json                      print JSON instead of Markdown
  --out <file>                save the report to a file
  --port <number>             port for serve or demo
  --allow-private             let Genie open private and local addresses
`;

async function main() {
  const { values: o, positionals: [command, target] } = parseArgs({
    allowPositionals: true,
    options: {
      quick: { type: 'boolean' }, json: { type: 'boolean' }, out: { type: 'string' }, port: { type: 'string' },
      'allow-private': { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
    },
  });
  if (o.help || !command) return console.log(HELP);

  if (command === 'serve') {
    const { serve } = await import('../src/server.js');
    return serve({ port: Number(o.port || process.env.PORT || 4600), allowPrivate: o['allow-private'] || process.env.GENIE_ALLOW_PRIVATE === '1' });
  }
  if (command === 'demo') {
    const { createDemo } = await import('../demo/server.js');
    const port = Number(o.port || 4700);
    return createDemo().listen(port, '127.0.0.1', () => console.log(`Lantern Lane is open at http://localhost:${port}`));
  }

  let report;
  if (command === 'scan' && target) {
    const { scan } = await import('../src/scan.js');
    report = await scan(target, {
      depth: o.quick ? 'quick' : 'full', allowPrivate: o['allow-private'],
      onProgress: (p) => console.error(p.text),
    });
  } else if (command === 'read' && target) {
    report = await analyzeHar(await readFile(target, 'utf8'));
  } else {
    console.log(HELP);
    process.exitCode = 1;
    return;
  }
  const text = o.json ? JSON.stringify(report, null, 2) : toMarkdown(report);
  if (o.out) { await writeFile(o.out, text); console.error(`Saved ${o.out}`); } else console.log(text);
}

main().catch((err) => {
  console.error(err instanceof UserError || err.code?.startsWith('ERR_PARSE_ARGS') || err.code === 'ENOENT' ? err.message : err);
  process.exitCode = 1;
});
