// A small website with a leak in three places, and the check on it. Everything stays on this computer.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { site } from './site.mjs';

const folder = mkdtempSync(join(tmpdir(), 'leak-check-demo-')), file = join(folder, 'tools.csv');
writeFileSync(file, 'name,seen,share\nAcme Analytics,412,37.5\nBorealis Cloud,1377,12.25\nCobalt Systems,351,9.75\nDelta Metrics,298,8.5\n');
const s = await site({
  '/': '<h1>Example site with data</h1><a href="/data">Top tools</a>',
  '/data': '<h1>Top tools</h1><p>Four tools, how often they were seen, and their share. The table costs one cent.</p><a href="/blog">Blog</a><script>fetch("/chart.json")</script>',
  '/blog': '<h1>Our spring report</h1><p>Borealis Cloud was seen 1,377 times this spring, more than any other tool.</p>',
  '/chart.json': { type: 'application/json', body: '[{"tool":"Acme Analytics","seen":412,"share":37.5}]' },
});
console.log(`$ leak-check tools.csv --page ${s.at}/data\n`);
const code = await new Promise((ok) => spawn(process.execPath, [new URL('../src/cli.mjs', import.meta.url).pathname, file, '--page', `${s.at}/data`], { stdio: 'inherit' }).on('close', ok));
console.log(`\n(ends with ${code})`);
s.close();
rmSync(folder, { recursive: true });
process.exitCode = code === 1 ? 0 : 1;
