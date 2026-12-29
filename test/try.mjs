// The rules, each against a small website on this computer.
//   node test/try.mjs            all
//   node test/try.mjs places     only these
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { check, sister } from '../src/check.mjs';
import { getter } from '../src/get.mjs';
import { addressesIn, readPage } from '../src/page.mjs';
import { csvRows, itemsOf, rowsOf, searcher } from '../src/rows.mjs';
import { site } from './site.mjs';

const folder = mkdtempSync(join(tmpdir(), 'leak-check-'));
const items = (body, kind = 'csv') => itemsOf(rowsOf(body, kind, { html: readPage })).items;
/** With `silent`, only that address has the short limit `ms`. The others keep the usual one, so a busy computer spoils nothing. */
const patient = (o, hosts) => { const short = getter({ hosts, ms: o.ms, pause: o.pause }), usual = getter({ hosts, pause: o.pause }); return (address) => (!o.silent || new URL(address).pathname === o.silent ? short : usual)(address); };
/** Checks `pages` for the rows and gives the report, with the names found: `Acme` for a whole row, `Acme?` for a part. */
async function run(data, pages, o = {}) {
  const s = await site(pages, o), hosts = new Set([new URL(s.at).host, ...(o.also ? [new URL(s.other).host] : [])]);
  try {
    const r = await check({ page: s.at + (o.page ?? '/data'), items: typeof data === 'string' ? items(data) : data, hosts, most: o.most, search: o.search, get: patient(o, hosts) });
    return { ...r, asked: s.asked, names: r.found.map((f) => f.name + { whole: '', part: '?', apart: '~' }[f.level]).sort().join(' '), at: s.at };
  } finally { s.close(); }
}
/** The command itself. */
async function cli(data, pages, ...args) {
  const s = await site(pages), file = join(folder, `${Math.random()}${data.ext ?? '.csv'}`);
  writeFileSync(file, data.body ?? data);
  try { return await new Promise((ok) => { let out = ''; const p = spawn(process.execPath, [new URL('../src/cli.mjs', import.meta.url).pathname, file, '--page', `${s.at}/data`, ...args.map((a) => a.replace('OTHER', new URL(s.other).host))]); p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; }); p.on('close', (code) => ok({ code, out })); }); } finally { s.close(); }
}
const row = (...c) => `<table><tr>${c.map((x) => `<td>${x}</td>`).join('')}</tr></table>`;
const A = 'name,value\nAcme,412\n', none = { '/data': 'for sale', '/': 'home' };
const letters = (i) => String.fromCharCode(65 + (i % 26), 65 + Math.floor(i / 26));
const links = (...l) => l.map((x) => `<a href="${x}">x</a>`).join('');

// [name, what must be true, how to find out → [as expected, what was seen]]
const TESTS = [
  // Which rows, and how much of them
  ['whole-or-part', 'a whole row is told apart from a part of it, and a name alone or a number alone is nothing', async () => {
    const r = await run('name,a,b\nAcme,412,377\nBorealis,1377,55\nCobalt,351,99\nDelta,298,71\nEmber,265,72', { ...none, '/data': links('/1', '/2', '/3', '/4'), '/1': row('Acme', 412, 377), '/2': '<p>Borealis was seen 1,377 times.</p>', '/3': '<p>We spoke to Cobalt.</p>', '/4': '<p>Checks this week: 298.</p>' });
    return [r.names === 'Acme Borealis?' && r.found[1].hits[0].found === 2 && r.found[1].hits[0].of === 3, r.names];
  }],
  ['common-year', 'a number that most rows have, such as the year, is no part of one row', async () => {
    const r = await run('name,year,v\nAcme,2026,412\nBorealis,2026,377\nCobalt,2026,351\nDelta,2026,298', { ...none, '/data': '<p>Acme, founded in 2026. Borealis, 2026, has 377.</p>' });
    return [r.names === 'Borealis' , r.names];
  }],
  ['far-away', 'a number far from the name is told apart from one beside it, and a number that says little is nothing', async () => {
    const r = await run(A, { ...none, '/data': `<p>Acme is a vendor.</p><p>${'Some words in between. '.repeat(20)}</p><p>412 people answered.</p>` });
    const small = await run('name,value\nAcme,40', { ...none, '/data': `<p>Acme is a vendor.</p><p>${'Some words in between. '.repeat(20)}</p><p>40 people answered.</p>` });
    return [r.names === 'Acme~' && small.names === '', `${r.names} ${small.names}`];
  }],
  ['other-number', '1412, 412.5 and 4120 are not 412', async () => { const r = await run(A, { ...none, '/data': '<p>Acme: 1412, 412.5, 4120, 4,121 and 0.412</p>' }); return [r.names === '', r.names]; }],
  ['number-forms', 'the same number in the ways of many countries', async () => {
    const seen = [];
    for (const [own, there] of [['1234567', '1,234,567'], ['1234567', '1.234.567'], ['1234567', '12,34,567'], ['1234567', '1 234 567'], ['1234567', '1&nbsp;234&nbsp;567'], ['1234567', '1\u202f234\u202f567'], ['1234567', '1’234’567'], ['"1,234,567"', '1234567'], ['"€ 1.234.567"', '1 234 567'], ['"89,50"', '89.5'], ['89.50', '89,5 %'], ['$1234.50', '1,234.50'], ['42100', '42 100'], ['412.0', '412'], ['EUR 412', '412']]) {
      const r = await run(`name,value\nAcme,${own}`, { ...none, '/data': row('Acme', there) });
      if (r.names !== 'Acme') seen.push(`${own} against ${there}`);
    }
    return [!seen.length, seen.join(' | ')];
  }],
  ['name-forms', 'the same name with other quotes, dashes, accents, capitals and invisible signs', async () => {
    const seen = [];
    for (const [own, there] of [["O'Neil Ltd", 'O’Neil Ltd'], ['Smith-Jones', 'Smith–Jones'], ['Café Noir', 'Cafe\u0301 Noir'], ['Café Noir', 'CAF&Eacute; NOIR'], ['Hostwerk', 'Host\u00adwerk'], ['Acme Cloud', 'Acme&nbsp;Cloud'], ['Acme Cloud', '<b>Ac</b>me <i>Cloud</i>'], ['丰田', '丰田']]) {
      const r = await run(`name,value\n${own},412`, { ...none, '/data': `<p>${there}: 412</p>` });
      if (r.names !== own) seen.push(own);
    }
    return [!seen.length, seen.join(' | ')];
  }],
  ['cells-apart', 'numbers in neighbouring cells do not run together', async () => { const r = await run('name,value\nAcme,412\nOrbit,41237', { ...none, '/data': `<table><tr><td>Acme</td><td>412</td><td>37</td></tr></table>${'<p>words between</p>'.repeat(40)}Orbit<table><tr><td>412</td><td>37</td></tr></table>` }); return [r.names === 'Acme', r.names]; }],
  ['other-name-first', 'the row is found by any of its names, not only by its first cell', async () => {
    const r = await run('id,country,name,value\na8f3-77,Germany,Acme,412\nb9e1-12,Germany,Orbit,377\nc7d2-10,Germany,Nobody,512\nc7d2-11,Germany,Nothing,612', { ...none, '/data': row('Acme', 412) });
    return [r.names === 'a8f3-77?', r.names];
  }],
  ['words-only', 'a row of words without numbers is found only as a whole', async () => { const r = await run('name,city,mail\nAcme,Bonn,ann@acme.example\nOrbit,Cologne,bob@orbit.example', { ...none, '/data': '<p>Acme of Bonn and Orbit of Cologne. Write to ann@acme.example</p>' }); return [r.names === 'Acme', r.names]; }],
  ['dates', 'rows without a name, such as a date and a value, are found when both stand together', async () => {
    const r = await run('day,v\n2026-02-01,1234.5\n2026-02-02,1250', { ...none, '/data': '<script>x=[["2026-02-01",1234.5],["2026-02-02",99]]</script>' });
    return [r.names === '2026-02-01', r.names];
  }],
  ['prose', 'sentences of a text are found one by one', async () => {
    const text = 'Acme lost a third of its customers in the spring of 2026. Orbit will close its office in Berlin before the summer comes.';
    const r = await run(items(text, 'text'), { ...none, '/data': '<p>As we wrote: Orbit will close its office in <b>Berlin</b> before the summer comes.</p>' });
    return [r.found.length === 1 && r.found[0].name.startsWith('Orbit'), r.names];
  }],
  ['long-cell', 'a long text of a row is found without its name', async () => {
    const long = 'The company sells mostly to hospitals in the north and has lost two of its three largest customers since the merger last spring was announced';
    const r = await run(`name,value,note\nAcme,412,"${long}"`, { ...none, '/data': `<p>${long}</p>` });
    return [r.names === 'Acme?', r.names];
  }],
  ['title-is-free', 'the public name of a thing is no leak of its price', async () => { const r = await run('name,price\nSamsung Galaxy S26 Ultra 512 GB Titanium Black Dual SIM,1249', { ...none, '/data': '<p>Samsung Galaxy S26 Ultra 512 GB Titanium Black Dual SIM. Price on request.</p>' }); return [r.names === '', r.names]; }],
  ['file-kinds', 'rows come out of every kind of file', async () => {
    const seen = [];
    for (const [kind, body] of Object.entries({ json: '{"list":[{"id":7,"name":"Acme","value":412}]}', jsonl: '{"name":"Acme","value":412}\n{"name":"Orbit","value":99}', csv: 'n;v\n"Acme";412', text: '# Top\n\n| name | v |\n|---|---|\n| Acme | 412 |', html: '<h1>x</h1><table><tr><td>Acme</td><td>412</td></tr></table>' })) {
      const r = await run(items(body, kind), { ...none, '/data': row('Acme', 412) }); if (r.names !== 'Acme') seen.push(kind);
    }
    for (const [what, body, kind] of [['keys', '{"Acme":412}', 'json'], ['lists', '[["Acme",412]]', 'json'], ['bullet', '- Acme: 412', 'text'], ['numbered', '1. Acme has 412 customers', 'text']]) { const r = await run(items(body, kind), { ...none, '/data': '<p>Acme: 412. Acme has 412 customers</p>' }); if (r.found.length !== 1) seen.push(what); }
    return [!seen.length, seen.join(' ')];
  }],
  ['csv-quotes', 'a CSV file with line breaks, quotes and commas inside a cell', () => {
    const r = csvRows('n,v\r\n"Acme, ""Inc""\r\nBerlin",412\r\n\r\n5" pipe,7\r\n');
    let broken = ''; try { csvRows('n,v\n"Acme,412\nOrbit,1'); } catch (e) { broken = e.message; }
    return [JSON.stringify(r) === JSON.stringify([['n', 'v'], ['Acme, "Inc" Berlin', '412'], ['5" pipe', '7']]) && broken.includes('never closed'), JSON.stringify(r)];
  }],
  ['too-short', 'rows with too little in them are named, not passed over', () => { const r = itemsOf([['Acme', '7'], ['3', '5'], ['Orbit', '412']]); return [r.short.join('|') === 'Acme, 7|3, 5' && r.items.length === 1, r.short.join('|')]; }],

  // Where it can stand
  ['places', 'text, scripts, attributes, comments, templates, noscript, a feed, an AMP page, a frame, data files, script files', async () => {
    const names = ['Text', 'Script', 'Attribute', 'Comment', 'Template', 'Noscript', 'Feed', 'Escapedfeed', 'Amp', 'Frame', 'Jsonfile', 'Csvfile', 'Scriptfile', 'Fromscript', 'Escaped', 'Tilde'];
    const r = await run(`n,v\n${names.map((n, i) => `${n}corp,${400 + i}`).join('\n')}`, {
      '/': 'home', '/data': `<p>Textcorp 400</p><script>x={"n":"Scriptcorp","v":401};fetch("/api/list.json?a=1");y="{\\"n\\":\\"Escaped\\u0063orp\\",\\"v\\":414}"</script><div data-props='{"n":"Attributecorp","v":402}'></div><!-- Commentcorp 403 --><template><p>Templatecorp 404</p></template><noscript>Noscriptcorp 405</noscript>
        <link rel="alternate" type="application/rss+xml" href="/feed"><link rel="amphtml" href="/amp"><iframe src="/frame"></iframe><a href="/all.csv">x</a><script src="/app.js"></script>`,
      '/feed': { type: 'application/rss+xml', body: '<?xml version="1.0"?><rss><item><link>http://x.example/</link><content><![CDATA[<p>Feedcorp <b>406</b></p>]]></content><description>&lt;p&gt;&lt;b&gt;Escaped&lt;/b&gt;feedcorp &lt;i&gt;407&lt;/i&gt;&lt;/p&gt;</description></item></rss>' },
      '/amp': 'Ampcorp 408', '/frame': 'Framecorp 409', '/api/list.json': { type: 'application/json', body: '[{"n":"Jsonfilecorp","v":410}]' }, '/all.csv': { type: 'application/octet-stream', body: 'n,v\nCsvfilecorp,411' },
      '/app.js': { type: 'text/javascript', body: 'const d=[["Scriptfilecorp",412,9]];fetch(`/d/more.json`)' }, '/d/more.json': { type: 'application/json', body: '{"Fromscriptcorp":413}' },
    });
    const missing = names.filter((n) => !r.names.split(' ').includes(`${n}corp`)).join(' ');
    return [missing === 'Tilde', `missing: ${missing}`];
  }],
  ['ways', 'robots.txt, sitemaps in sitemaps, a packed one, a list in plain text, the home page, links of links, and its own search', async () => {
    const names = ['Robots', 'Inner', 'Packed', 'Plain', 'Home', 'Deep', 'Search'], xml = (tag, ...l) => ({ type: 'application/xml', body: `<${tag}>${l.map((x) => `<x><loc> ${x} </loc></x>`).join('')}</${tag}>` });
    let at; const pages = { '/': links('/h'), '/h': 'Homecorp 404', '/data': `${links('/d1')}<form action="/find"><input type="hidden" name="a"><input name="q"></form>`, '/d1': links('/d2'), '/d2': links('/d3'), '/d3': 'Deepcorp 405', '/find': (u) => (u.searchParams.get('q') === 'Searchcorp' ? 'Searchcorp: 406' : 'Nothing'),
      '/robots.txt': () => ({ type: 'text/plain', body: 'User-agent: *\nDisallow: /r\nSitemap: /one.xml\nSitemap: /list.txt' }), '/one.xml': () => xml('sitemapindex', `${at}/two.xml`, `${at}/three.xml.gz`), '/two.xml': () => xml('urlset', `${at}/r`, `${at}/i?a=1&amp;b=2`), '/three.xml.gz': () => ({ type: 'application/gzip', body: gzipSync(`<urlset><loc>${at}/p</loc></urlset>`) }), '/list.txt': () => ({ type: 'text/plain', body: `${at}/l\n` }),
      '/r': 'Robotscorp 400', '/i?a=1&b=2': 'Innercorp 401', '/p': 'Packedcorp 402', '/l': 'Plaincorp 403' };
    const s = await site(pages); at = s.at; const hosts = new Set([new URL(at).host]);
    const r = await check({ page: `${at}/data`, items: items(`n,v\n${names.map((n, i) => `${n}corp,${400 + i}`).join('\n')}`), hosts, get: getter({ hosts }) }); s.close();
    const missing = names.filter((n) => !r.found.some((f) => f.name === `${n}corp`)).join(' ');
    return [!missing && !r.notRead.length, `missing: ${missing || 'none'} ${JSON.stringify(r.notRead)}`];
  }],
  ['behind-the-price', 'a page that asks for money or a login, or says "not found", and shows the rows all the same', async () => {
    const seen = [];
    for (const status of [401, 402, 403, 404, 500]) { const r = await run(A, { ...none, '/data': links('/x'), '/x': { status, body: row('Acme', 412) } }); if (r.names !== 'Acme' || r.found[0].hits[0].status !== status) seen.push(status); }
    const own = await run(A, { ...none, '/data': { status: 402, body: row('Acme', 412) } });
    return [!seen.length && own.names === 'Acme', seen.join(' ')];
  }],
  ['old-letters', 'a page in an old character set', async () => { const r = await run('n,v\nMüller,412', { ...none, '/data': links('/a', '/b'), '/a': { type: 'text/html; charset=iso-8859-1', body: Buffer.from('<p>M\u00fcller 412</p>', 'latin1') }, '/b': { type: 'text/html', body: Buffer.from('<meta charset="windows-1252"><p>M\u00fcller 412</p>', 'latin1') } }); return [r.found[0]?.hits.length === 2, JSON.stringify(r.found[0]?.hits.length)]; }],
  ['likely-first', 'with a small limit, addresses with a row’s name in them come before others', async () => {
    const r = await run('n,v\nEmber Labs,412', { ...none, '/data': links(...Array.from({ length: 30 }, (_, i) => `/x${i}`), '/ember-labs'), '/ember-labs': 'Ember Labs 412' }, { most: 5 });
    return [r.names === 'Ember Labs', r.names];
  }],
  ['evidence', 'the report shows the place, so that a person can judge', async () => { const r = await cli(A, { ...none, '/data': '<p>In the spring Acme had 412 customers.</p>' }); return [r.code === 1 && /in the spring acme had 412 customers/.test(r.out) && r.out.includes('WHOLE ROWS'), r.out.slice(0, 300)]; }],

  // What an outside reader found on 29 December 2026
  ['tables', 'numbers with spaces in neighbouring cells, CSV pasted into a page, a table turned sideways', async () => {
    const seen = [], want = async (what, own, page, names) => { const r = await run(own, { ...none, '/data': page }); if (r.names !== names) seen.push(`${what}: ${r.names}`); };
    await want('spaces', 'n,a,b\nNorland,5379475,323802', row('Norland', '5 379 475', '323 802'), 'Norland');
    await want('nbsp', 'n,a,b\nNorland,5379475,323802', row('Norland', '5&nbsp;379&nbsp;475', '323&nbsp;802'), 'Norland');
    await want('pre', 'n,a,b\nAcme,412,37', '<pre>n,a,b\nAcme,412,37\nOrbit,55,60</pre>', 'Acme');
    await want('two cells are not one number', 'n,a\nAcme,37412', row('Acme', 37, 412), '');
    await want('list', 'n,a\nAcme,412', '<dl><dt>Acme</dt><dd>412</dd></dl>', 'Acme');
    const many = Array.from({ length: 60 }, (_, i) => [`Company${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26))}`, 1301 + 7 * i]);
    const r = await run(`n,v\n${many.map((m) => m.join()).join('\n')}`, { ...none, '/data': `<table><tr>${many.map((m) => `<th>${m[0]}</th>`).join('')}</tr><tr>${many.map((m) => `<td>${m[1]}</td>`).join('')}</tr></table>` });
    if (r.found.length !== 60) seen.push(`sideways ${r.found.length}`);
    const chart = await run(`n,v\n${many.map((m) => m.join()).join('\n')}`, { ...none, '/data': `<script>c({labels:${JSON.stringify(many.map((m) => m[0]))},data:${JSON.stringify(many.map((m) => m[1]))}})</script>` });
    if (chart.found.length !== 60) seen.push(`chart ${chart.found.length}`);
    return [!seen.length, seen.join(' | ')];
  }],
  ['split', 'the name in the text and the number in the code, or far below it', async () => {
    const seen = [];
    for (const page of [`<table><tr><td>Acme</td><td data-value="412"></td></tr></table>`, '<h1>Acme</h1><script>draw([412,377])</script>', '<label>Acme</label><meter value="412"></meter>', `<h1>Acme</h1><p>${'Words. '.repeat(200)}</p><b>412</b>`]) { const r = await run(A, { ...none, '/data': page }); if (r.names !== 'Acme~') seen.push(page.slice(0, 40) + r.names); }
    return [!seen.length, seen.join(' | ')];
  }],
  ['hard-names', 'names that look like numbers, and very short ones', async () => {
    const seen = [];
    for (const [own, page] of [['BMW 320,41250,512', 'BMW 320: 41,250 of 512'], ['Audi 100,41250', 'Audi 100 for 41.250 €'], ['HP,53718,58000', 'HP sold 53718 of 58000'], ['3M,41250', '3M: 41250'], ['99designs,412', '99designs has 412'], ['1Password,412', '1Password has 412'], ['Firm1,101', 'Firm1 has 101'], ['Acme 365,412', 'Acme 365 has 412'], ['50 Cent,412', '50 Cent has 412']]) { const r = await run(`n,v,w\n${own}`, { ...none, '/data': `<p>${page}</p>` }); if (r.names !== own.split(',')[0]) seen.push(`${own}: ${r.names}`); }
    const cent = await run('n,v\n50 cent,412', { ...none, '/data': '<p>50 people, 412 votes</p>' }); if (cent.names) seen.push('50 people');
    return [!seen.length, seen.join(' | ')];
  }],
  ['own-data', 'the seller’s file is read as it is meant: nested JSON, other separators, marks of Markdown, lines of text', async () => {
    const seen = [], page = `${row('Acme Analytics', 412, '37.5')}<p>Orbit lost 55 of its largest customers in the spring of this year; more soon</p>`;
    for (const [what, body, kind, names = 'Acme Analytics'] of [
      ['keyed', '{"Acme Analytics":{"seen":412,"share":37.5},"Orbit Cloud":{"seen":1,"share":2}}', 'json'], ['nested', '{"name":"Acme Analytics","stats":{"seen":412,"share":37.5}}', 'json'], ['inside', '[{"name":"Acme Analytics","years":[{"seen":412,"share":37.5}]}]', 'json'],
      ['pipe', 'n|a|b\nAcme Analytics|412|37.5', 'csv'], ['empty-line', '\nname, long, very long, indeed;seen;share\nAcme Analytics;412;37,5\nX;1;2', 'csv'], ['bold', '| n | v |\n|---|---|\n| **Acme Analytics** | 412 |', 'text'], ['linked', '- [Acme Analytics](https://x.example/a): 412', 'text'],
      ['commas', 'Acme Analytics, 412, 37.5', 'text'], ['dash', 'Acme Analytics - 412', 'text'], ['stop', 'Orbit lost **55** of its largest customers in the spring of this year.', 'text', 'Orbit lost 55 of its largest customers in the spring of this year.'], ['beside', '<table><tr><td>Zed</td><td>99</td></tr></table><p>Orbit lost 55 of its largest customers in the spring of this year.</p>', 'html', 'Orbit lost 55 of its largest customers in the spring of this year.'],
    ]) { const r = await run(items(body, kind), { ...none, '/data': page }); if (r.names !== names) seen.push(`${what}: ${r.names}`); }
    const one = items('{"name":"Acme Analytics","seen":412,"stats":{"share":37.5}}', 'json'); if (one.length !== 1 || one[0].facts.length !== 3) seen.push('not one row');
    const long = itemsOf(rowsOf('{"name":"Acme","id":12345678901234567891}', 'json', {})).items[0].facts[1].shown; if (long !== '12345678901234567891') seen.push(long);
    return [!seen.length, seen.join(' | ')];
  }],
  ['days', 'a day is found however it is written, and a series without the name of its one company', async () => {
    const seen = [], own = 'n,d,v\n' + Array.from({ length: 6 }, (_, i) => `Acme,2026-02-0${i + 1},${1301 + i}`).join('\n');
    for (const there of ['2026-02-01', '2026/2/1', '01.02.2026', '02/01/2026', '1 February 2026', '1st of Feb, 2026', 'Feb 1, 2026', 'February 1st, 2026']) { const r = await run(own, { ...none, '/data': `<p>${there}: 1301</p>` }); if (r.found.length !== 1 || r.found[0].hits[0].level !== 'whole') seen.push(there); }
    const other = await run(own, { ...none, '/data': '<p>1 March 2026: 1301</p>' }); if (other.found.length) seen.push('another day');
    return [!seen.length, seen.join()];
  }],
  ['columns', 'JSON that gives a table column by column', async () => {
    const seen = []; for (const body of ['{"name":["Acme","Orbit"],"seen":[412,377]}', '{"labels":["Acme","Orbit"],"datasets":[{"label":"seen","data":[412,377]}]}']) { const r = await run(items(body, 'json'), { ...none, '/data': row('Orbit', 377) }); if (r.names !== 'Orbit') seen.push(`${body.slice(0, 12)} ${r.names}`); }
    return [!seen.length, seen.join()];
  }],
  ['other-digits', 'Arabic and Indian digits, a number without its zero, and words of one row spread over a page', async () => {
    const seen = []; for (const [own, there] of [['412', '٤١٢'], ['٤١٢', '412'], ['412', '४१२'], ['0.125', '.125']]) { const r = await run(`n,v\nAcme,${own}`, { ...none, '/data': row('Acme', there) }); if (r.names !== 'Acme') seen.push(there); }
    const mail = await run('n,m\nAcme Analytics,ann@acme.example', { ...none, '/data': `<h1>Acme Analytics</h1><p>${'Words. '.repeat(200)}</p>ann@acme.example` }); if (mail.names !== 'Acme Analytics~') seen.push('mail');
    return [!seen.length, seen.join()];
  }],
  ['decimals', 'three digits behind the point may be thousands or not: both are looked for', async () => {
    const seen = []; for (const [own, there] of [['1.250', '1.25'], ['12.500', '12.5'], ['0.375', '0.3750'], ['12.3450', '12.345'], ['1250', '1.250']]) { const r = await run(`n,v\nAcme,${own}`, { ...none, '/data': row('Acme', there) }); if (!r.names.startsWith('Acme')) seen.push(own); }
    return [!seen.length, seen.join()];
  }],
  ['false-alarms', 'names inside other words, the end of a page with its beginning, one small number, and the answer of the own search are no whole rows', async () => {
    const seen = [], none2 = { '/': 'home' };
    const a = await run('n,v\nEmber,2024\nIon,120\nArc,300\nAda,150', { ...none2, '/data': '<p>In December 2024 we did a search among 120 million people, 300 in Canada, 150 abroad.</p>' }); if (a.names) seen.push(`inside ${a.names}`);
    const b = await run('n,v\nAcme,12', { ...none2, '/data': { type: 'text/html', body: `<p>Acme</p><p>${'Words in between. '.repeat(400)}</p><p>12</p>` } }); if (b.names) seen.push(`ends ${b.names}`);
    const c = await run('n,v\nRunner,89', { ...none2, '/data': '<p>Runner</p><p>89 reviews</p>' }); if (c.names !== 'Runner?') seen.push(`small ${c.names}`);
    const d = await run('n,v\nAcme,10\nOrbit,25', { ...none2, '/data': '<form action="/find"><input name="q"></form>', '/find': (u) => `<p>You looked for ${u.searchParams.get('q')}. 0 of 10 results. Show 25 per page</p>` }); if (d.names || d.typed.length !== 2) seen.push(`search ${d.names}`);
    return [!seen.length, seen.join(' | ')];
  }],
  ['every-address', 'addresses in a base, data attributes, preloads, calls, imports, refreshes, objects, late frames, frames in the page, JSON, and data inside a link', async () => {
    const names = ['Based', 'Attribute', 'Preload', 'Call', 'Import', 'Refresh', 'Object', 'Embed', 'Late', 'Written', 'Next', 'Inlink', 'Map', 'Runs', 'Drawn', 'Relative', 'Area', 'Nextpage', 'Titled'], r = await run(`n,v\n${names.map((n, i) => `${n}corp,${500 + i}`).join('\n')}`, {
      '/': 'home', '/blog/post': `<base href="/deep/"><a href="based">x</a><div data-url="/attribute.json"></div><link rel="preload" href="/preload.json" as="fetch"><script>fetch("/api/call");fetch("rel/data");import d from "/import.js"</script><meta http-equiv="refresh" content="900; url=/refresh"><map><area href="/area"></map><link rel="next" href="/nextpage"><a href="/titled">x</a><object data="/object"></object><embed src="/embed"><iframe data-src="/late"></iframe><iframe srcdoc="&lt;a href='/written'&gt;x&lt;/a&gt;"></iframe><a href="/p1.json">x</a><a href="data:text/csv,Inlinkcorp,511">x</a><a href="/c.svg">x</a><script>x()\n//# sourceMappingURL=/app.js.map</script><script src="/lib/run.js"></script>`,
      '/deep/based': 'Basedcorp 500', '/attribute.json': { type: 'application/json', body: '{"Attributecorp":501}' }, '/preload.json': { type: 'application/json', body: '{"Preloadcorp":502}' }, '/api/call': { type: 'application/json', body: '{"Callcorp":503}' }, '/import.js': { type: 'text/javascript', body: 'x={"Importcorp":504}' }, '/refresh': 'Refreshcorp 505', '/object': 'Objectcorp 506', '/embed': 'Embedcorp 507', '/late': 'Latecorp 508', '/written': 'Writtencorp 509',
      '/p1.json': { type: 'application/json', body: '{"next":"/p2"}' }, '/p2': { type: 'application/json', body: '{"Nextcorp":510}' }, '/app.js.map': { type: 'application/octet-stream', body: '{"sourcesContent":["Mapcorp 512"]}' }, '/deep/rel/data': 'Relativecorp 515', '/area': 'Areacorp 516', '/nextpage': 'Nextpagecorp 517', '/titled': { type: 'text/html', body: '<title>Titledcorp 518</title>x' }, '/c.svg': { type: 'image/svg+xml', body: '<svg><text>Drawncorp</text><text>514</text></svg>' }, '/lib/run.js': { type: 'text/javascript', body: 'fetch("chart.json")' }, '/deep/chart.json': { type: 'application/json', body: '{"Runscorp":513}' },
    }, { page: '/blog/post' });
    const missing = names.filter((n) => !r.names.split(' ').includes(`${n}corp`)); return [!missing.length, `missing ${missing} ${r.names}`];
  }],
  ['kinds-of-answers', 'text of any kind is read, and what can’t be read is named, never dropped', async () => {
    const seen = [];
    for (const type of ['application/yaml', 'application/sql', 'application/toml', 'application/octet-stream', 'application/force-download', 'application/x-unknown', '']) { const r = await run(A, { ...none, '/data': links('/x'), '/x': { type: type || 'x', body: 'name: Acme\nvalue: 412' } }); if (!r.names.startsWith('Acme')) seen.push(type); }
    for (const type of ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.oasis.opendocument.text', 'application/rtf', 'application/x-7z-compressed', 'application/x-download']) { const r = await run(A, { ...none, '/data': links('/x?id=1'), '/x': { type, body: Buffer.from([80, 75, 3, 4, 0, 0, 0, 1, 2, 3]) } }); if (r.files.length !== 1) seen.push(type); }
    const picture = await run(A, { ...none, '/data': links('/x'), '/x': { type: 'image/png', body: Buffer.from([1, 0, 2]) } }); if (picture.files.length) seen.push('picture');
    return [!seen.length, seen.join()];
  }],
  ['also-hosts', 'a host named with --also is looked at by itself: its home page and its own lists', async () => {
    const other = await site({ '/': links('/a'), '/a': 'Homecorp 412', '/robots.txt': { type: 'text/plain', body: '\n\nSitemap: /s.xml' }, '/s.xml': { type: 'application/xml', body: '<sm:urlset xmlns:sm="x"><sm:url><sm:loc>/b</sm:loc></sm:url></sm:urlset>' }, '/b': 'Listcorp 377' }), s = await site(none), hosts = new Set([new URL(s.at).host, new URL(other.at).host]);
    const r = await check({ page: `${s.at}/data`, items: items('n,v\nHomecorp,412\nListcorp,377'), hosts, get: getter({ hosts }) }); s.close(); other.close();
    return [r.found.length === 2, JSON.stringify(r.found.map((f) => f.name))];
  }],
  ['sisters', 'another host that looks like yours, or data loaded from another host, is said and never a clean end', async () => {
    const told = await cli(A, { ...none, '/data': '<a href="http://127.0.0.1:1/x">x</a>' }), cdn = await cli(A, { ...none, '/data': '<script>fetch("https://cdn.example/all.json")</script>' }), stranger = await cli(A, { ...none, '/data': '<a href="https://example.org/">x</a>' });
    const s = [['blog.example.com', 'www.example.com', true], ['blog.example.com', 'data.example.com', true], ['example.com', 'data.example.com', true], ['a.co.uk', 'b.co.uk', false], ['example.org', 'example.com', false], ['blog.ibm.com', 'data.ibm.com', true], ['b.com.au', 'a.com.au', false], ['b.github.io', 'a.github.io', false], ['github.io', 'a.github.io', false], ['notexample.com', 'example.com', false]].filter(([a, b, is]) => sister(a, b) !== is);
    return [told.code === 2 && told.out.includes('look like yours: 127.0.0.1:1') && cdn.code === 2 && cdn.out.includes('from another host') && stranger.code === 0 && !s.length, `${told.code} ${cdn.code} ${stranger.code} ${s}`];
  }],
  ['lists-fail', 'a list of pages that is silent, too large, elsewhere or broken is said', async () => {
    const seen = [];
    for (const [what, pages] of [['silent', { '/sitemap.xml': { wait: 2_000, body: '' } }], ['large', { '/sitemap.xml': { type: 'text/xml', body: Buffer.alloc(20_100_000, 97) } }], ['away', { '/sitemap.xml': { status: 302, headers: { location: 'http://elsewhere.invalid/' }, body: '' } }], ['robots', { '/robots.txt': { status: 500, body: '' } }], ['child', { '/sitemap.xml': { type: 'text/xml', body: '<sitemapindex><loc>http://elsewhere.invalid/s.xml</loc></sitemapindex>' } }]]) { const r = await run(A, { ...none, ...pages }, { ms: 500, silent: '/sitemap.xml' }); if (r.notRead.length !== 1) seen.push(`${what} ${JSON.stringify(r.notRead)}`); }
    const near = await run(A, { ...none, '/sitemap.xml': { type: 'text/xml', body: '<sitemapindex><loc>/more.xml</loc></sitemapindex>' }, '/more.xml': { type: 'text/xml', body: '<urlset><loc>/x</loc></urlset>' }, '/x': 'Acme 412' }); if (near.names !== 'Acme') seen.push('near');
    return [!seen.length, seen.join(' | ')];
  }],
  ['paid-text', 'no sentence and no number of the data goes into the search, and one form is enough', async () => {
    const pages = { '/data': '<form action="/find"><input name="q"></form>', '/': '<form action="/look"><input name="q"></form>', '/find': 'x', '/look': 'x' }, text = await run(items('Orbit will shut its Berlin office in March, two people said. EUR 41250', 'text'), pages), money = await run('v,d\nEUR 41250,2026-02-01', pages), names = await run(`n,v\n${Array.from({ length: 30 }, (_, i) => `Firm ${letters(i)},${200 + i}`).join('\n')}`, pages);
    const count = (r) => r.asked.filter((a) => /^\/(find|look)\?/.test(a)).length;
    return [!count(text) && !count(money) && count(names) === 10 && names.typed.length === 10, `${count(text)} ${count(money)} ${count(names)} ${names.typed.length}`];
  }],
  ['most', '--most counts every question, and a name that was not typed is not called typed', async () => {
    const pages = { '/data': `<form action="/find"><input name="q"></form>${links('/a', '/b')}`, '/': 'x', '/robots.txt': { type: 'text/plain', body: Array.from({ length: 60 }, (_, i) => `Sitemap: /s${i}.xml`).join('\n') } }, seen = [];
    for (const most of [1, 3, 20]) { const r = await run(A, pages, { most }); if (r.asked.length !== most || !r.notRead.length || r.typed.length) seen.push(`${most}: ${r.asked.length} ${r.typed}`); }
    return [!seen.length, seen.join()];
  }],
  ['strange-pages', 'pages made to keep it busy: each is done within seconds', async () => {
    const big = 400_000, seen = [];
    for (const [what, type, body] of [['zeros', 'text/html', `1.${'0'.repeat(big)}1`], ['loc', 'text/xml', `<loc>${' '.repeat(big)}`], ['links', 'text/xml', '<link '.repeat(big / 4)], ['questions', 'text/xml', '<?'.repeat(big / 2)], ['slashes', 'text/javascript', '\\'.repeat(big)], ['quotes', 'text/javascript', '"a'.repeat(big / 2)], ['groups', 'text/html', '1 234'.repeat(big / 5)], ['dots', 'text/html', '1.2'.repeat(big / 3)], ['names', 'text/html', 'Acme '.repeat(big / 5)], ['amps', 'text/html', '&'.repeat(big)]]) { const from = performance.now(); await run(A, { ...none, '/data': links('/x'), '/x': { type, body } }); const s = (performance.now() - from) / 1000; if (s > 5) seen.push(`${what} ${s.toFixed(1)}`); }
    const from = performance.now(); await run(A, { ...none, '/robots.txt': { type: 'text/plain', body: '\n'.repeat(big) } }); itemsOf([[`1 ${'. '.repeat(20_000)}x y`, 'Acme', '412']]); addressesIn('k:"/a",'.repeat(700_000)); csvRows(`a;b\n${';'.repeat(big)}`); readPage(`${'<table><tr><td>'.repeat(300)}${'word '.repeat(400_000)}`); searcher(itemsOf(Array.from({ length: 5_000 }, (_, i) => ['Berlin', 'Rome', 'Oslo', 'Bonn', 'Kiel'].map((c) => c).concat(`No ${i}`, String(10_000 + i))).slice()).items)([{ text: 'berlin rome '.repeat(200_000) }]); if (performance.now() - from > 5_000) seen.push('robots or own file');
    return [!seen.length, seen.join()];
  }],
  ['much-data', '20,000 rows and large pages: other pages are not called silent because we were busy', async () => {
    const rows = Array.from({ length: 20_000 }, (_, i) => `Company ${i.toString(36)} Holding,${1000 + i},City ${i % 300}`), r = await run(`n,v,c\n${rows.join('\n')}`, { ...none, '/data': links('/big', '/a', '/b', '/c'), '/big': { type: 'text/html', body: `<p>${'Company text with 1234 words, holding on. '.repeat(50_000)}</p>` }, '/a': 'x', '/b': 'x', '/c': 'Company 2s Holding 1100 City 100' }, { ms: 4_000 });
    return [!r.notRead.length && r.names.split(' ').length < 40 && r.found.some((f) => f.name === 'Company 2s Holding' && f.level === 'whole'), `${JSON.stringify(r.notRead)} ${r.names.slice(0, 200)}`];
  }],
  ['reach', 'without a name the values must stand close; a long text between them stretches the reach', async () => {
    const apart = await run('d,v\n2026-02-01,1377\n2026-02-02,1412', { ...none, '/data': `<p>2026-02-01</p><p>${'word '.repeat(30)}</p><p>9 and 1377</p>` }), long = `This long remark was written about the tool by one of the people who used it for a year. ${'It went on and on. '.repeat(20)}`;
    const wide = await run(`n,t,u,v\nAcme,${long},Another ${long},412`, { ...none, '/data': row('Acme', long, `Another ${long}`, 412) }), near = apart.found.every((f) => f.level === 'apart');
    return [near && wide.names === 'Acme', `${apart.names} ${wide.names}`];
  }],
  ['manners', 'six addresses at a time at the most, 50 lists of pages, and a form that sends elsewhere is left alone', async () => {
    let now = 0, top = 0; const s = await site({ '/data': links(...Array.from({ length: 40 }, (_, i) => `/p${i}`)) + '<form action="http://elsewhere.invalid/"><input name="q"></form>' }), hosts = new Set([new URL(s.at).host]), get = getter({ hosts });
    const r = await check({ page: `${s.at}/data`, items: items(A), hosts, get: async (u) => { top = Math.max(top, ++now); try { return await get(u); } finally { now--; } } }); s.close();
    const lists = await run(A, { ...none, '/robots.txt': { type: 'text/plain', body: Array.from({ length: 70 }, (_, i) => `Sitemap: /s${i}.xml`).join('\n') } });
    return [top === 6 && !r.typed.length && !r.notRead.length && lists.asked.filter((a) => /^\/s\d/.test(a)).length === 49 && lists.notRead.some((n) => n.why.includes('50')), `${top} ${r.typed} ${JSON.stringify(r.notRead)} ${lists.asked.length}`];
  }],
  ['numbers-of-answers', '401 and 410 are no missing page, a packed bomb is, and the result for programs says so', async () => {
    const fine = await run(A, { ...none, '/data': links('/a', '/b'), '/a': { status: 401, body: 'x' }, '/b': { status: 410, body: 'x' } }), bomb = await run(A, { ...none, '/data': links('/z'), '/z': { type: 'text/html', body: gzipSync(Buffer.alloc(60_000_000, 97)) } }), j = await cli(A, { ...none, '/data': links('/x'), '/x': { status: 500, body: 'x' } }, '--json');
    return [fine.closed.length === 1 && !fine.notRead.length && bomb.notRead.length === 1 && JSON.parse(j.out).everywhere === false && j.code === 2, `${JSON.stringify(fine.notRead)} ${bomb.notRead.length} ${j.code}`];
  }],
  ['odd-input', 'a file in UTF-16 is read, a host with a path is refused, and an error can’t steer the terminal', async () => {
    const wide = await cli({ body: Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(A, 'utf16le')]) }, { ...none, '/data': 'Acme 412' }), path = await cli(A, none, '--also', 'example.com/data'), sign = await cli(A, none, '--also', 'a b\u001b[31m');
    return [wide.code === 1 && path.code === 3 && sign.code === 3 && !sign.out.includes('\u001b'), `${wide.code} ${path.code} ${sign.code}`];
  }],
  ['json-safe', 'the result for programs holds no signs that steer a terminal, and names the heading', async () => { const r = await cli('n,v\nAcme \u009b1m\u202e,412', { ...none, '/data': 'Acme \u009b1m\u202e 412' }, '--json'), j = JSON.parse(r.out); return [!/[\u009b\u202e]/.test(r.out) && j.heading === 'n,v' && j.rows === 1, r.out.slice(0, 200)]; }],

  // The second look of the same day
  ['json-shapes', 'JSON with a title above, names as keys further in, or lists beside the values', async () => {
    const seen = [], page = `${row('Acme Corp', 412)}${row('Orbit Labs', 377)}`, all = 'Acme Corp Orbit Labs';
    for (const [body, names = all, there = page] of [
      ['{"title":"Tools","tools":{"Acme Corp":{"seen":412},"Orbit Labs":{"seen":377}}}'], ['{"title":"Tools","seen":{"Acme Corp":412,"Orbit Labs":377}}', 'Acme Corp? Orbit Labs?'], ['{"source":"Census","Acme Corp":{"seen":412},"Orbit Labs":{"seen":377}}', 'Acme Corp? Orbit Labs?'], ['{"cloud":{"Acme Corp":412,"Orbit Labs":377},"db":{"Zed Base":9999,"Yak Base":8888}}', 'Acme Corp? Orbit Labs?'],
      ['{"columns":["name","seen"],"types":["text","number"],"rows":[["Acme Corp",412],["Orbit Labs",377]]}'], ['{"title":"Chart","labels":["Acme Corp","Orbit Labs"],"datasets":[{"data":[412,377]}]}'],
      ['{"Acme Corp":{"Seen":412,"Share":37.5},"Orbit Labs":{"Seen":377,"Share":9}}', 'Acme Corp? Orbit Labs'], ['[{"Name":"Acme Corp","City":"Berlin","Stats":{"Seen":412,"Share":37.5}}]', 'Acme Corp?'], ['{"Acme Corp":"412 seen","Orbit Labs":"377 seen"}'],
      ['[{"title":"Tools","seen":{"Acme Corp":412,"Orbit Labs":377}},{"title":"Rest","seen":{"Zed Base":9999,"Yak Base":8888}}]', 'Acme Corp? Orbit Labs?'], ['{"title":"Domains","domains":{"acme.com":412,"orbit.io":377}}', 'acme.com? orbit.io?', row('acme.com', 412) + row('orbit.io', 377)], ['{"title":"Engines","seen":{"postgres":412,"mariadb":377}}', 'mariadb? postgres?', row('postgres', 412) + row('mariadb', 377)], ['[{"name":"Zed","stats":{"seen":412,"share":37}},{"name":"Yak","stats":{"seen":377,"share":9}}]', '', '<p>seen 412</p>'], ['[{"Date":"2026-02-01","Visits":1234,"Level":7}]', 'Date?', '<p>Date: 2026-02-01</p>'],
      ['{"name":"Acme Corp","price":412,"tags":["cloud","host"],"years":[2024,2025]}', 'Acme Corp?'],
    ]) { const r = await run(items(body, 'json'), { ...none, '/data': there }); if (r.names !== names) seen.push(`${body.slice(0, 40)}: ${r.names}`); }
    const small = itemsOf(rowsOf('{"title":"Tools","scores":{"Acme Corp":7,"Orbit Labs":9}}', 'json', { html: readPage })).short; const points = itemsOf(rowsOf('n,v\nAcme Corp,7 points\nOrbit,none\nZed,unknown\nYak,later', 'csv', { html: readPage })).short; if (!points.includes('Acme Corp, 7 points')) seen.push(`points ${points}`); if (!small.includes('Acme Corp, 7') || !small.includes('Orbit Labs, 9')) seen.push(`short ${small}`)
    const days = await run(items('[{"Date":"2026-02-01","Visits":1234},{"Date":"2026-02-02","Visits":1255}]', 'json'), { ...none, '/data': row('2026-02-01', 1234) }); if (days.found.length !== 1) seen.push(`days ${days.names}`);
    return [!seen.length, seen.join(' | ')];
  }],
  ['numbers-in-names', 'names that begin with a number, numbers inside sentences, numbers side by side without a cell, and round ones far away', async () => {
    const seen = [], far = `<p>${'Words. '.repeat(100)}</p>`;
    for (const [own, page, names] of [
      ['n,v,w\n7-Eleven,41250,999\nAcme,1,2', '<p>7-Eleven earned 41250</p>', '7-Eleven?'], ['k,n,v,w\n77123,5 guys,41250,999\n77124,acme,111,222\n77125,orbit,333,444', '<p>5 guys earned 41250</p>', '5 guys?'], [`month,chain,sales\n${Array.from({ length: 12 }, (_, i) => ['5 Guys', 'Subway', 'Wendys'].map((c, j) => `2026-${String(i + 1).padStart(2, 0)}-01,${c},${41250 + i * 131 + j * 1777}`).join('\n')).join('\n')}`, '<p>5 Guys sold 41250</p>', '5 Guys?'], ['n,land,v\n20 Minuten,Schweiz,41250', '<p>20 Minuten: 41250</p>', '20 Minuten?'], ['n,v\nAcme,412 customers\nOrbit,377 customers', '<p>Acme has 412 buyers</p>', 'Acme'],
      ['n,a,b\nNorland,5379475,323802', 'Norland <span>5 379 475</span> <span>323 802</span>', 'Norland'], [`n,v\n${['1250 euros', '1250 euros', '1250 euros', '1250 euros', '2350 euros', '2350 euros', '2350 euros', 'on request', 'sold out', 'tba'].map((v, i) => `${['Acme Corp', 'Orbit', 'Zed', 'Yak', 'Xen', 'Wim', 'Vic', 'Una', 'Tom', 'Sam'][i]},${v}`).join('\n')}`, '<p>Acme Corp: €1,250</p>', 'Acme Corp?'], ['v,n\n1250 euros,Acme Corp\non request,Orbit\nsold out,Zed\ntba,Yak', '<p>Acme Corp: €1,250</p>', 'Acme Corp?'], ['n,land,sold\n50 Cent,Canada,41250\n30 Seconds,Norway,42627\n10 Years,Japan,44004\nAcme,Cuba,45381\nOrbit,Chad,46758\nZed,Oman,48135\nYak,Peru,49512', '<p>Canada: free over 50 euros. Norway: 30 days return. Japan: 10 days.</p>', ''], ['n,v\nAcme,1250 EUR\nOrbit,on request\nZed,on request\nYak,on request', '<p>Acme €1,250</p>', 'Acme'], ['n,v,w\nAda,41250,77777', `${'Ada '.repeat(1_000)} 41250`, 'Ada?'], ['n,v\nAcme,1500', `<b>Acme</b>${far}<b>1,500 EUR</b>`, 'Acme~'],
    ]) { const r = await run(own, { ...none, '/data': page }); if (r.names !== names) seen.push(`${own.slice(4, 30)}: ${r.names}`); }
    for (const [own, there] of [['1377', '1,377'], ['1,377', '1377'], ['1 377', '1.377']]) { const text = (n) => `Orbit lost ${n} of its largest customers in the spring of this year.`, r = await run(items(text(own), 'text'), { ...none, '/data': `<p>${text(there)}</p>` }); if (r.found.length !== 1) seen.push(own); }
    return [!seen.length, seen.join(' | ')];
  }],
  ['own-place', 'each number of a long list has its own place', async () => {
    const list = Array.from({ length: 4_000 }, (_, i) => 100_000 + i * 7).join(','), r = await run('n,v\nAcme Corp,4870', { ...none, '/data': `<script>x=["Acme Corp",${list},4870]</script>` });
    return [r.names === 'Acme Corp~', r.names];
  }],
  ['more-addresses', 'addresses in the site’s own elements, clicks, options, forms, escaped in scripts, in Markdown, very long, or with other letters', async () => {
    const names = ['Element', 'Attribute', 'Click', 'Option', 'Form', 'Module', 'Escaped', 'Coded', 'Getjson', 'Markdown', 'Long', 'Letters', 'Many'], long = `/long?sig=${'a'.repeat(900)}`;
    const js = (n, v) => ({ type: 'application/json', body: `{"${n}corp":${v}}` });
    const r = await run(`n,v\n${names.map((n, i) => `${n}corp,${500 + i}`).join('\n')}`, {
      ...none, '/data': `<my-chart src="/element"></my-chart><div url="/attribute.json"></div><button onclick="location.href='/click'">x</button><select><option value="/o"></select><form action="/form"><input name="a"></form><link rel="modulepreload" href="/module.js"><script src="/s.js"></script><a href="/read.md">x</a>`,
      '/element': js('Element', 500), '/attribute.json': js('Attribute', 501), '/click': 'Clickcorp 502', '/o': 'Optioncorp 503', '/form': 'Formcorp 504', '/module.js': { type: 'text/javascript', body: 'x={"Modulecorp":505}' },
      '/s.js': { type: 'text/javascript', body: `a="{\\"u\\":\\"/escaped.json\\"}";b="\\u002Fcoded.json";$.getJSON("x/getjson");c="${long}";d="/köln/a";${Array.from({ length: 330 }, (_, i) => `e="/none${i}";`).join('')}f="/many"` },
      '/escaped.json': js('Escaped', 506), '/coded.json': js('Coded', 507), '/x/getjson': js('Getjson', 508), '/read.md': { type: 'text/markdown', body: '[x](/markdown)' }, '/markdown': 'Markdowncorp 509', '/long': 'Longcorp 510', '/k%C3%B6ln/a': 'Letterscorp 511', '/many': 'Manycorp 512',
    }, { most: 400 });
    const missing = names.filter((n) => !r.names.split(' ').includes(`${n}corp`)); return [!missing.length, `missing ${missing} ${r.names}`];
  }],
  ['same-script', 'a script that runs on pages in several folders fetches from each of them, also through a module', async () => {
    const js = (body) => ({ type: 'text/javascript', body }), data = (n, v) => ({ type: 'application/json', body: `{"${n}corp":${v}}` });
    const r = await run('n,v\nFirstcorp,500\nSecondcorp,501\nThirdcorp,502', { ...none, '/data': links('/de/a', '/en/a', '/fr/a'), '/de/a': '<script src="/s.js"></script>', '/en/a': '<script src="/s.js"></script>', '/fr/a': '<script type="module">import "/lib/a.js"</script>', '/lib/a.js': js('import "./m.js"'), '/s.js': js('fetch("data.json")'), '/lib/m.js': js('fetch("mod.json")'), '/de/data.json': data('First', 500), '/en/data.json': data('Second', 501), '/fr/mod.json': data('Third', 502) });
    return [r.found.length === 3, r.names];
  }],
  ['loaded-elsewhere', 'data that leads to another host, a call to another host, and a list of pages that is something else, are said', async () => {
    const seen = [], one = async (what, pages, n = 1) => { const r = await run(A, { ...none, ...pages }); if (r.notRead.length !== n) seen.push(`${what} ${JSON.stringify(r.notRead)}`); };
    await one('leads', { '/data': '<script>fetch("/c.json")</script>', '/c.json': { status: 302, headers: { location: 'http://storage.invalid/c' }, body: '' } });
    await one('call', { '/data': '<script>fetch("http://cdn.invalid/api/list")</script>' });
    await one('library', { '/data': '<script>import "https://cdn.invalid/x.js"</script><a href="/go">x</a>', '/go': { status: 302, headers: { location: 'http://storage.invalid/c' }, body: '' } }, 0);
    await one('wall', { '/sitemap.xml': { type: 'text/html', body: '<p>Checking your browser</p>' } }); await one('rubbish', { '/sitemap.xml': { type: 'text/xml', body: Buffer.from([0, 1, 2, 3, 0, 0]) } }); await one('any page', { '/sitemap.xml': `<p>Not found</p>${links('/')}` }, 0);
    const feed = await run(A, { ...none, '/robots.txt': { type: 'text/plain', body: 'Sitemap: /f' }, '/f': { type: 'text/xml', body: '<rss><item><link>/x</link></item></rss>' }, '/x': 'Acme 412' }); if (feed.names !== 'Acme') seen.push('feed');
    const near = await cli(A, { ...none, '/data': links('/x'), '/x': { status: 302, headers: { location: 'http://127.0.0.1:1/' }, body: '' } }); if (near.code !== 2) seen.push('near');
    return [!seen.length, seen.join(' | ')];
  }],
  ['changes-nothing', 'addresses that say they change something are not opened, which is no clean end, and patterns of a router are no addresses', async () => {
    const pages = { ...none, '/data': `${links('/logout', '/cart/clear', '/x?action=delete', '/how-to-delete-files')}<script>fetch("/api/save",{method:"POST"});api.delete("/api/items/3");fetch("/api/list",{method:"GET"});fetch("/api/chart").then(x),s("/log",{method:"POST"});fetch("api/list?ids=1,2");fetch("./t.php?c=(a)");fetch("/wipe",{headers:h(),body:JSON.stringify(q),method:"POST"});$.ajax({type:"POST",data:f(1),url:"/wipe2"});r=["/users/:id","/blog/[slug]","/static/*"]</script>` }, r = await run(A, pages), said = await cli(A, pages);
    const bad = r.asked.filter((a) => /logout|clear|action|save|items|log|wipe|users|slug|static/.test(a)); return [!bad.length && r.asked.includes('/how-to-delete-files') && r.asked.includes('/api/list') && r.asked.includes('/api/chart') && r.asked.includes('/api/list?ids=1,2') && r.asked.includes('/t.php?c=(a)') && r.alone.length === 8 && said.code === 2 && said.out.includes('8 addresses not opened'), `${bad} ${r.alone} ${said.out}`];
  }],
  ['skip', 'what the owner leaves out is not asked, is said, and gives a clean end again', async () => {
    const pages = { ...none, '/data': `${links('/logout', '/x.pdf', '/blocked', 'http://127.0.0.1:1/')}<script>fetch("http://stats.invalid/api/hit")</script>`, '/blocked': { status: 405, body: '' }, '/sitemap.xml': 'Not found' }, before = await cli(A, pages), skip = ['/logout', '.pdf', '/blocked', '127.0.0.1:1/', 'stats.invalid', '/sitemap.xml', '/robots.txt'].flatMap((x) => ['--skip', x]);
    const after = await cli(A, pages, ...skip), all = await cli(A, pages, '--skip', '/'), few = await cli(A, pages, '--skip', '.pdf', '--skip', 'http');
    return [before.code === 2 && before.out.includes('--skip') && after.code === 0 && after.out.includes('except 7 left out') && after.out.includes('/x.pdf') && few.code === 2 && few.out.includes('nobody looked there: 1 address') && all.code === 3, `${before.code} ${after.out} ${all.code}`];
  }],
  ['late-script', 'a script that another one puts into the page fetches from the page’s folder', async () => {
    const r = await run(A, { ...none, '/data': links('/blog/post'), '/blog/post': '<script>s.src="/as/late.js"</script>', '/as/late.js': { type: 'text/javascript', body: 'fetch("data.json")' }, '/blog/data.json': { type: 'application/json', body: '{"Acme":412}' } }); return [r.names === 'Acme', r.names];
  }],
  ['bundles', 'the code of shortened scripts is no address, and what a script imports counts from the script only', async () => {
    const js = (body) => ({ type: 'text/javascript', body }), pages = { ...none, '/data': links(...Array.from({ length: 25 }, (_, i) => `/p${i}/a`)), '/s/app.js': js(`${Array.from({ length: 60 }, (_, i) => `e[t](n${i})`).join(';')};import "./lib.js";\n//# sourceMappingURL=app.js.map`), '/s/lib.js': js('x=1'), '/s/app.js.map': { type: 'application/json', body: '{}' } };
    for (let i = 0; i < 25; i++) pages[`/p${i}/a`] = '<script src="/s/app.js"></script>';
    const r = await run(A, pages); return [!r.notRead.length && r.asked.length === 32 && r.asked.includes('/s/app.js.map') && r.asked.includes('/s/lib.js'), `${r.asked.length} ${JSON.stringify(r.notRead)}`];
  }],
  ['links-first', 'addresses in scripts wait until the links are read', async () => { const r = await run(A, { ...none, '/data': `<script>r=[${Array.from({ length: 100 }, (_, i) => `"/r${i}"`)}]</script>${links('/a')}`, '/a': links('/b'), '/b': 'Acme 412' }, { most: 20 }); return [r.names === 'Acme', r.names]; }],
  ['small-rules', 'what lies on the border of a rule', async () => {
    const seen = [], one = async (what, own, page, names) => { const r = await run(own, { ...none, '/data': page }); if (r.names !== names) seen.push(`${what}: ${r.names}`); };
    await one('two letters', 'n,v\nHP,53', `<p>HP ${'word '.repeat(20)} 53</p>`, ''); await one('half', 'n,y\nAcme,2026\nOrbit,2026\nZed,2025\nYak,2024', '<p>Acme 2026</p>', 'Acme'); await one('one digit', 'n,a,b\nAcme,412,7', '<p>Acme 412</p>', 'Acme');
    await one('title', `n,v\n${'A title of a report that has about ninety characters and stands on many pages'},412`, '<p>A title of a report that has about ninety characters and stands on many pages</p>', '');
    const empty = await run(A, { ...none, '/data': { type: 'text/html', body: `<script>x()</script><p>${'word '.repeat(40)}</p>` } }); if (empty.notRead.length) seen.push('not empty');
    const zero = await run(A, { ...none, '/data': links('/z'), '/z': { type: 'application/x-odd', body: Buffer.from(`${'text '.repeat(40)}\0`) } }); if (zero.files.length !== 1) seen.push('zero');
    const typed = await run(`n,v\n${'Extraordinarily '.repeat(3)}long,412\nOne two three four five six,377\nSAVE-XY-77Q,55\nAcme,66`, { ...none, '/data': '<form action="/find"><input name="q"></form>', '/find': 'x' }); if (typed.typed.join() !== 'Acme') seen.push(`typed ${typed.typed}`);
    const text = await cli({ ext: '.txt', body: 'Acme buys Cobalt in May: 120 million.' }, { ...none, '/data': '<form action="/find"><input name="q"></form>', '/find': 'x' }); if (text.out.includes('Typed')) seen.push('text typed');
    return [!seen.length, seen.join(' | ')];
  }],

  // The endings
  ['nothing-found', 'everything read and nothing found: ends with 0', async () => { const r = await cli(A, { ...none, '/data': links('/a', '/gone', '/shut'), '/a': 'words', '/shut': { status: 402, body: 'pay' } }); return [r.code === 0 && r.out.includes('Nothing found, and everything') && r.out.includes('401 or 402): 1 address'), `${r.code} ${r.out.slice(-160)}`]; }],
  ['not-everywhere', 'nothing found, but something was not read: ends with 2 and says what', async () => {
    const seen = [];
    for (const [what, pages, says, ...args] of [
      ['403', { '/data': links('/x'), '/x': { status: 403, body: 'no' } }, 'status 403'], ['500', { '/data': links('/x'), '/x': { status: 500, body: 'no' } }, 'status 500'],
      ['wall', { '/data': links('/x'), '/x': { headers: { 'cf-mitigated': 'challenge' }, body: 'Just a moment' } }, 'status 403'], ['empty', { '/data': links('/x'), '/x': { type: 'text/html', body: '<div id="root"></div><script src="/nothing.js"></script>' } }, 'before its scripts run'],
      ['circle', { '/data': links('/x'), '/x': { status: 302, headers: { location: '/x' } } }, 'round in circles'], ['pdf', { '/data': links('/all.pdf') }, 'all.pdf'], ['sheet', { '/data': links('/get?id=1'), '/get': { type: 'application/vnd.ms-excel', body: 'x' } }, 'get?id=1'],
      ['limit', { '/data': links('/1', '/2', '/3') }, '1 more address:', '--most', '6'], ['sitemap', { '/data': 'x', '/robots.txt': { type: 'text/plain', body: 'Sitemap: /s.xml' }, '/s.xml': { status: 500, body: '' } }, 'this list of pages: status 500'], ['guess', { '/data': 'x', '/sitemap.xml': { status: 500, body: '' } }, 'this list of pages: status 500'],
    ]) { const r = await cli(A, { ...none, ...pages }, ...args); if (r.code !== 2 || !r.out.includes(says) || r.out.includes('Nothing found, and')) seen.push(`${what} ${r.code}`); }
    const short = await cli('n,v\nAcme,412\nOrbit,7', none); if (short.code !== 2 || !short.out.includes('Orbit, 7')) seen.push('short');
    return [!seen.length, seen.join(', ')];
  }],
  ['found-and-missing', 'found, and something was not read: both are said, and it ends with 1', async () => { const r = await cli(A, { ...none, '/data': `Acme 412 ${links('/x')}`, '/x': { status: 403, body: '' } }); return [r.code === 1 && r.out.includes('NOT LOOKED AT'), `${r.code}`]; }],
  ['silent', 'an address that never answers is not counted as read, and the check ends', async () => { const r = await run(A, { ...none, '/data': links('/x'), '/x': { wait: 3_000, body: 'Acme 412' } }, { ms: 300, silent: '/x' }); return [r.names === '' && r.notRead[0]?.why === 'no answer in time', JSON.stringify(r.notRead)]; }],
  ['slow-down', 'a site that says "too many" is given time and asked once more', async () => { const paused = [], r = await run(A, { ...none, '/data': links('/x', '/y'), '/x': (_, n) => (n === 1 ? { status: 429, headers: { 'retry-after': '2' }, body: '' } : 'Acme 412'), '/y': { status: 429, headers: { 'retry-after': '9999' }, body: '' } }, { pause: async (ms) => void paused.push(ms) }); return [r.names === 'Acme' && paused.sort().join() === '2000,30000' && r.notRead[0]?.why === 'status 429', `${paused} ${JSON.stringify(r.notRead)}`]; }],
  ['cannot-begin', 'a wrong file, a wrong address, a page that is not there: ends with 3', async () => {
    const seen = []; for (const [what, data, pages, says] of [['gone', A, { '/': 'x' }, 'status 404'], ['away', A, { '/data': { status: 302, headers: { location: 'http://elsewhere.invalid/' } } }, 'leads to elsewhere.invalid'], ['kind', { ext: '.xlsx', body: 'x' }, none, 'Save it as .csv'], ['json', { ext: '.json', body: '{' }, none, "can't be read"], ['letters', Buffer.from('n,v\nM\u00fcller,412', 'latin1'), none, 'UTF-8'], ['little', 'n,v\nAcme,7', none, 'enough in it']]) { const r = await cli(data.ext ? data : { body: data }, pages); if (r.code !== 3 || !r.out.includes(says)) seen.push(`${what} ${r.code} ${r.out.slice(0, 80)}`); }
    return [!seen.length, seen.join(' | ')];
  }],
  ['heading', 'the first line of a CSV file is not lost without a word', async () => { const a = await cli('Acme,412\nOrbit,55', { ...none, '/data': 'Acme 412' }), b = await cli('Acme,412\nOrbit,55', { ...none, '/data': 'Acme 412' }, '--no-heading'); return [a.code === 0 && a.out.includes('taken as the heading: Acme,412') && b.code === 1, `${a.code} ${b.code}`]; }],
  ['for-programs', 'the result as JSON', async () => { const r = await cli(A, { ...none, '/data': 'Acme 412' }, '--json'), j = JSON.parse(r.out); return [r.code === 1 && j.result === 'found' && j.found[0].hits[0].level === 'whole' && j.everywhere === true, r.out.slice(0, 100)]; }],

  // What it must not do
  ['own-site', 'never asks another host, also not when it is sent there; with --also it does', async () => {
    const pages = (o) => ({ ...none, '/data': `${links('/away')}<a href="${o}/b">x</a>`, '/away': { status: 302, headers: { location: `${o}/b` } }, '/b': 'Acme 412' });
    const foreign = await site({ '/b': 'Acme 412' }), r = await run(A, pages(foreign.at)); const asked = foreign.asked.length; foreign.close();
    let port; const both = await site({ ...none, '/data': () => `<a href="http://localhost:${port}/b">x</a>`, '/b': 'Acme 412' }); port = new URL(both.at).port;
    const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]), also = await check({ page: `${both.at}/data`, items: items(A), hosts, get: getter({ hosts }) }); both.close();
    return [asked === 0 && r.names === '' && r.elsewhere.length === 1 && also.found.length === 1, `${asked} asked, ${r.elsewhere}, ${also.found.length}`];
  }],
  ['search-names', 'at most ten names go into the search, spread over the file, no mail addresses, and none with --no-search', async () => {
    const data = `n,v\nann@acme.example,411\n${Array.from({ length: 40 }, (_, i) => `Company ${letters(i)},${100 + i}`).join('\n')}`, pages = { ...none, '/data': '<form action="/find"><input type="search" name="q"></form>', '/find': 'Nothing' };
    const r = await run(data, pages), off = await run(data, pages, { search: false }), told = await cli(data, pages);
    const count = (x) => x.asked.filter((a) => a.startsWith('/find?')).length;
    return [count(r) === 10 && r.typed.length === 10 && !r.typed.some((n) => n.includes('@')) && r.typed.at(-1) === 'Company KB' && count(off) === 0 && told.out.includes("Typed 10 names into the site's search"), `${count(r)} ${r.typed} ${count(off)}`];
  }],
  ['steers-terminal', 'what a page writes can’t steer the terminal', async () => { const r = await cli(A, { ...none, '/data': '<p>Acme \u001b[2J\u009b31m 412 \u202e</p>' }); return [r.code === 1 && !/[\u001b\u009b\u202e]/.test(r.out), JSON.stringify(r.out.slice(0, 200))]; }],
  ['odd-pages', 'broken, huge and deeply nested pages are said or read, and never stop the check', async () => {
    const r = await run(A, { ...none, '/data': links('/deep', '/big', '/broken', '/zip', 'http://[', 'javascript:x()', 'mailto:a@b.c', '/last'), '/deep': { type: 'text/html', body: '<div>'.repeat(60_000) }, '/big': { type: 'text/plain', body: Buffer.alloc(20_100_000, 97) }, '/broken': '<table><tr><td>Orbit<td><script>', '/zip': { type: 'text/plain', body: Buffer.from([0x1f, 0x8b, 1, 2]) }, '/last': 'Acme 412' });
    return [r.names === 'Acme' && r.notRead.length >= 2 && r.notRead.some((n) => n.why.includes('20 MB')), JSON.stringify(r.notRead).slice(0, 300)];
  }],
];

const only = process.argv.slice(2), list = TESTS.filter(([n]) => !only.length || only.includes(n));
const results = await Promise.all(list.map(async ([name, what, go]) => { try { return [name, what, ...(await go())]; } catch (e) { return [name, what, false, `stopped: ${e.stack.split('\n').slice(0, 2).join(' ')}`]; } }));
rmSync(folder, { recursive: true });
let wrong = 0;
for (const [name, what, ok, saw] of results) { if (!ok) wrong++; console.log(`${ok ? 'ok   ' : 'WRONG'} ${name}: ${what}${ok ? '' : `\n        ${saw}`}`); }
console.log(list.length ? `\n${list.length - wrong} of ${list.length} as expected` : 'no such test');
process.exitCode = wrong || !list.length ? 1 : 0;
