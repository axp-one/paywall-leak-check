#!/usr/bin/env node
// leak-check <file> --page <address>
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { parseArgs } from 'node:util';
import { check } from './check.mjs';
import { decode, getter } from './get.mjs';
import { readPage } from './page.mjs';
import { itemsOf, rowsOf } from './rows.mjs';

const HELP = `Before you sell data: does it already stand on another public page of your own site?

  node src/cli.mjs <file> --page <address>

  <file>              the data you want to sell: .csv .tsv .json .jsonl .md .txt .html
  --page <address>    the page it belongs to. The check begins there
  --most <number>     how many addresses to ask at the most, everything counted (200)
  --also <host>       another host of yours to look at, such as data.example.com. Can be repeated
  --skip <text>       leave out addresses with this text in them, such as /logout. Can be repeated. You say that your data isn't there
  --no-search         don't type names of your rows (ten at the most) into the site's own search
  --no-heading        the first line of the CSV file is data
  --json              the result for programs

Ends with 0: nothing found, and everything it knew of was read. 1: found. 2: nothing found, but it could not look everywhere. 3: it could not begin.
Use it on your own site only: it asks for many pages.`;

const KINDS = { '.csv': 'csv', '.tsv': 'csv', '.json': 'json', '.jsonl': 'jsonl', '.ndjson': 'jsonl', '.md': 'text', '.txt': 'text', '.html': 'html', '.htm': 'html' };
/** Text from a website or a file goes into a terminal: nothing in it may steer the terminal. */
const safe = (s) => String(s).replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ' ');
const say = (s = '') => console.log(s.split('\n').map(safe).join('\n'));
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

class Stop extends Error {}

export async function main(argv) {
  let v, files;
  try {
    ({ values: v, positionals: files } = parseArgs({ args: argv, allowPositionals: true, options: { page: { type: 'string' }, most: { type: 'string' }, also: { type: 'string', multiple: true }, skip: { type: 'string', multiple: true }, 'no-search': { type: 'boolean' }, 'no-heading': { type: 'boolean' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } }));
  } catch (e) { throw new Stop(e.message); }
  if (v.help) { console.log(HELP); return 0; }
  if (files.length !== 1 || !v.page) throw new Stop(`${HELP}`);
  if (!URL.canParse(v.page) || !/^https?:$/.test(new URL(v.page).protocol)) throw new Stop('--page needs a whole address, such as https://example.com/data');
  const most = v.most === undefined ? 200 : Number(v.most);
  if (!Number.isSafeInteger(most) || most < 1) throw new Stop('--most needs a whole number');
  const kind = KINDS[extname(files[0]).toLowerCase()];
  if (!kind) throw new Stop(`${files[0]}: not a kind of file this can read. Save it as .csv or .json`);
  const page = new URL(v.page), hosts = new Set([page.host]);
  for (const x of v.skip ?? []) if (x.length < 3) throw new Stop('--skip needs a piece of an address, three letters or more');
  for (const h of v.also ?? []) { if (!URL.canParse(`https://${h}`) || new URL(`https://${h}`).pathname !== '/') throw new Stop(`--also needs a host, such as data.example.com, not "${h}"`); hosts.add(new URL(`https://${h}`).host); }

  let body, rows;
  try { body = decode(readFileSync(files[0])); } catch (e) { throw new Stop(`${files[0]} can't be read: ${e.code ?? e.message}`); }
  if (body.includes('\ufffd')) throw new Stop(`${files[0]} isn't written in UTF-8, so its names could be misread. Save it as UTF-8`);
  try { rows = rowsOf(body, kind, { html: readPage, heading: !v['no-heading'] }); } catch (e) { throw new Stop(`${files[0]} can't be read: ${e.message}`); }
  const { items, short } = itemsOf(rows);
  if (!items.length) throw new Stop(short.length ? `None of the ${many(short.length, 'row')} in ${files[0]} has enough in it to be looked for: a name and a number of two digits, or a whole sentence` : `There is no row in ${files[0]}`);
  // A row that was read in two ways is still one row.
  const count = items.filter((i) => !i.again).length;

  const r = await check({ page: page.href, items, hosts, most, skip: v.skip, // A line of a text can be the news itself, so nothing of a text is typed.
    search: !v['no-search'] && !['text', 'html'].includes(kind), get: getter({ hosts }) });
  const everywhere = !r.left && !r.alone.length && !r.notRead.length && !r.files.length && !r.elsewhere.length && !short.length;
  const heading = kind === 'csv' && !v['no-heading'] ? body.split(/\r?\n/).find((l) => l.trim())?.slice(0, 100) : undefined;
  const code = r.found.length ? 1 : everywhere ? 0 : 2;
  if (v.json) { console.log(JSON.stringify({ result: ['nothing found', 'found', 'could not look everywhere'][code], everywhere, rows: count, heading, tooShort: short, ...r }, null, 2).replace(/[\u007f-\u009f\p{Cf}\u2028\u2029]/gu, (c) => [...c].flatMap((x) => x.split('')).map((x) => `\\u${x.charCodeAt(0).toString(16).padStart(4, '0')}`).join(''))); return code; }

  if (heading !== undefined) say(`The first line was taken as the heading: ${heading}. If it is data, add --no-heading`);
  say(`Looked for ${many(count, 'row')} on ${many(r.read, 'page')} of ${[...hosts].join(', ')}.`);
  if (r.typed.length) say(`Typed ${many(r.typed.length, 'name')} into the site's search, so they stand in its logs now: ${r.typed.join(', ')}`);
  const list = (all, most, line) => { for (const x of all.slice(0, most)) say(line(x)); if (all.length > most) say(`  and ${all.length - most} more (--json shows all)`); };
  const show = (f) => [`  ${f.name}`, ...f.hits.slice(0, 3).map((h) => `    ${h.found === h.of ? 'all' : h.found} of ${h.of} values, ${h.where === 'code' ? 'in the code of' : 'on'} ${h.url}${h.status === 200 ? '' : ` (it answers ${h.status}, and shows them all the same)`}\n      "… ${h.spot.replace(/\s+/g, ' ').trim()} …"`), ...(f.hits.length > 3 ? [`    and on ${f.hits.length - 3} more`] : [])].join('\n');
  const [whole, part, apart] = ['whole', 'part', 'apart'].map((l) => r.found.filter((f) => f.level === l));
  if (whole.length) { say(`\nWHOLE ROWS THAT ARE PUBLIC: ${whole.length} of ${count}`); list(whole, 20, show); }
  if (part.length) { say(`\nPARTS OF ROWS THAT ARE PUBLIC: ${part.length} of ${count}. A name close to a number of its row, or a long text. Look whether that is your data or chance`); list(part, 20, show); }
  if (apart.length) { say(`\nALL VALUES ON ONE PAGE, BUT NOT SIDE BY SIDE: ${apart.length} of ${count}. A chart, a long card, or chance. Look at the page`); list(apart, 20, show); }
  if (r.closed.length) say(`\nClosed, as it should be (401 or 402): ${many(r.closed.length, 'address', 'addresses')}`);
  if (r.skipped.length) { say(`\nLeft out with --skip, so nobody looked there: ${many(r.skipped.length, 'address', 'addresses')}`); list(r.skipped, 20, (u) => `  ${u}`); }
  if (!everywhere) {
    say('\nNOT LOOKED AT');
    if (r.left) say(`  ${many(r.left, 'more address', 'more addresses')}: the limit of ${most} was reached. Raise it with --most`);
    if (r.notRead.length) { say(`  ${many(r.notRead.length, 'address', 'addresses')} that could not be read:`); list(r.notRead, 10, (n) => `    ${n.url}: ${n.why}`); }
    if (r.files.length) { say(`  ${many(r.files.length, 'file')} this can't look into:`); list(r.files, 10, (f) => `    ${f}`); }
    if (r.elsewhere.length) say(`  Hosts that look like yours: ${r.elsewhere.slice(0, 10).join(', ')}${r.elsewhere.length > 10 ? ` and ${r.elsewhere.length - 10} more` : ''}. Add them with --also`);
    if (r.alone.length) { say(`  ${many(r.alone.length, 'address', 'addresses')} not opened, because the name or a script says that it changes something:`); list(r.alone, 5, (u) => `    ${u}`); }
    if (r.left || r.alone.length || r.notRead.length || r.files.length) say('  If you know that your data isn’t in one of these, leave it out with --skip and a piece of its address');
    if (short.length) { say(`  ${many(short.length, 'row')} with too little in them to be looked for:`); list(short, 10, (s) => `    ${s.slice(0, 100)}`); }
  }
  say(`\n${[r.skipped.length ? `Nothing found, and everything it knew of was read, except ${r.skipped.length} left out with --skip.` : 'Nothing found, and everything it knew of was read.', whole.length ? 'Found. Look at these places before you sell.' : 'Found something that may be your data. Look at it before you sell.', 'Nothing found, but it could not look everywhere. That is not a yes.'][code]}`);
  return code;
}
if (import.meta.main) main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => { console.error(e instanceof Stop ? safe(e.message) : `It could not begin: ${safe(e.message)}`); process.exitCode = 3; });
