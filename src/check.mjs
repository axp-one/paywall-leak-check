// Goes through the site and looks for the rows. The likely places come first.
// One rule above all: whatever it knew of and did not read is said. Nothing is dropped without a word, except pictures, sound, films, fonts and styles.
import { addressesIn, codeOf, locationsIn, readPage, readXml, unescaped } from './page.mjs';
import { csvRows, searcher, wordy } from './rows.mjs';

const MEDIA = /\.(png|jpe?g|gif|webp|avif|ico|bmp|css|woff2?|ttf|otf|eot|mp3|mp4|m4a|webm|mov|ogg|wav)$/i, MEDIA_TYPES = /^(image(?!\/svg)|audio|video|font)\/|^text\/css|font-woff/;
const FILES = /\.(pdf|xlsx?|xlsm|xlsb|ods|docx?|odt|rtf|pptx?|zip|gz|tgz|tar|7z|rar|parquet|sqlite3?|db|epub)$/i, FILE_TYPES = /pdf|rtf|officedocument|opendocument|ms-?excel|msword|powerpoint|zip|x-tar|x-7z|x-rar|parquet|sqlite/;
const DATA = /\.(json|jsonl|ndjson|geojson|csv|tsv|txt|xml|rss|atom|md|ya?ml)$/i;
const SCRIPT = /\.m?js$/i;
const AT_ONCE = 6;

/** Many people's sites under one name. */
const PLATFORMS = new Set('github.io gitlab.io pages.dev workers.dev vercel.app netlify.app myshopify.com wordpress.com blogspot.com herokuapp.com web.app firebaseapp.com azurewebsites.net cloudfront.net amazonaws.com onrender.com fly.dev substack.com webflow.io wixsite.com squarespace.com notion.site tumblr.com weebly.com ghost.io'.split(' '));
/** co.uk, com.au and the like: no name of anybody. */
const ENDING = /^(?:co|com|net|org|gov|gob|gouv|edu|ac|or|ne|go|ltd|plc|nom|in|asso)\.[a-z]{2}$/;
/** Whether a host looks like another part of the same site: www, a sub-domain, the domain above, or another port. */
export function sister(host, start) {
  const bare = (h) => h.replace(/:\d+$/, '').replace(/^www\./, ''), [a, b] = [bare(host), bare(start)], up = b.split('.').slice(1).join('.');
  const anybodys = (h) => PLATFORMS.has(h) || ENDING.test(h) || !h.includes('.');
  if (a === b || a.endsWith(`.${b}`) || (b.endsWith(`.${a}`) && !anybodys(a))) return true;
  // blog.example.com and data.example.com, but not a.co.uk and b.co.uk
  return !anybodys(up) && !/^[\d.]+$/.test(b) && a.endsWith(`.${up}`);
}
/** A page whose name says that opening it does something. A badly built site would do it for us too. */
const ACTS = /^(?:log-?out|sign-?out|delete|remove|clear|reset|unsubscribe|cancel|destroy|purge|re-?index|empty|flush|revoke|disable|deactivate)(?:\.\w{2,4})?$/i;
const acts = (u) => u.pathname.split('/').some((x) => ACTS.test(x)) || [...u.searchParams].some(([k, x]) => /^(?:action|do|cmd|op)$/i.test(k) && ACTS.test(x));

/**
 * `items`: what to look for. `get`: asks one address. `hosts`: which hosts belong to the site. `most`: how many addresses to ask, everything counted.
 * `skip`: pieces of addresses that the owner says don't matter.
 * `search`: whether to type names of rows into the site's own search.
 */
export async function check({ page, items, get, hosts, most = 200, search = true, skip = [] }) {
  const start = new URL(page), find = searcher(items);
  const seen = new Set(), waiting = [[], [], [], [], [], []], alone = new Set(), loaded = new Set(), skipped = new Set(), files = new Set(), notRead = new Map(), closed = new Set(), elsewhere = new Set(), typed = new Map(), hits = new Map(), scripts = new Map();
  const names = new Set(items.map((i) => wordy(i.name)).filter((w) => w.length >= 4)), longest = Math.min(8, Math.max(0, ...[...names].map((n) => n.split(' ').length)));
  let read = 0, asked = 0, searches = 0;

  const ask = (url) => { asked++; return get(url); };
  const named = (href) => { const w = wordy(decoded(href)).split(' '); for (let i = 0; i < w.length; i++) for (let n = 1; n <= longest; n++) if (names.has(w.slice(i, i + n).join(' '))) return true; return false; };
  const left = (href) => { const is = skip.some((x) => href.replace(/^https?:\/\//, '').includes(x)); if (is) skipped.add(href); return is; };
  /** `rank`: 0 first. An address with a row's name in it comes before others. `data`: the page loads it, so it matters even on another host: `file` if its name says that it is data, `any` whatever its name. */
  const add = (address, base, rank, data) => {
    if (!URL.canParse(address, base)) return undefined;
    const u = new URL(address, base);
    u.hash = '';
    if (!/^https?:$/.test(u.protocol) || left(u.href)) return undefined;
    if (!hosts.has(u.host)) {
      if (data && (data === 'any' || DATA.test(u.pathname)) && !SCRIPT.test(u.pathname) && !MEDIA.test(u.pathname) && !seen.has(u.href)) { seen.add(u.href); notRead.set(u.href, 'the site loads it from another host'); }
      else if (sister(u.host, start.host)) elsewhere.add(u.host);
      return undefined;
    }
    if (MEDIA.test(u.pathname) || seen.has(u.href)) return undefined;
    seen.add(u.href);
    if (acts(u)) return void alone.add(u.href);
    if (data) loaded.add(u.href);
    if (FILES.test(u.pathname)) return void files.add(u.href);
    waiting[rank > 1 && named(u.href) ? 1 : DATA.test(u.pathname) ? Math.min(rank, 1) : rank].push(u.href);
    return u.href;
  };
  const look = (url, status, pieces) => {
    for (const [item, hit] of find(pieces)) {
      // The page that answers our own search repeats the name we typed, and counts its results.
      if (typed.has(url) && (hit.level === 'apart' || item.says < 3)) continue;
      const list = hits.get(item) ?? [];
      list.push({ url, status, ...hit });
      hits.set(item, list);
    }
  };
  /** What stands in a script or in the code of a page. Addresses of a script count from each page that runs it. */
  const follow = (a, base, own = true) => {
    for (const l of a.data) add(l, base, 1, 'file');
    if (own) for (const l of a.own) add(l, base, 1, 'file');
    for (const l of a.loads) add(l, base, 1, 'any');
    // A script that another one puts into the page runs in that page.
    for (const l of a.paths) { add(l, base, 5); if (URL.canParse(l, base) && SCRIPT.test(new URL(l, base).pathname)) runs(new URL(l, base).href, base); }
    for (const l of a.sends) if (URL.canParse(l, base) && hosts.has(new URL(l, base).host) && !seen.has(new URL(l, base).href) && !left(new URL(l, base).href)) alone.add(new URL(l, base).href);
  };
  const script = (url) => { let x = scripts.get(url); if (!x) { x = { pages: new Map() }; scripts.set(url, x); } return x; };
  const runs = (url, base) => {
    const x = script(url), folder = new URL('.', base).href;
    if (x.pages.has(folder)) return;
    if (x.pages.size === 20) { if (x.says && relative(x.says)) notRead.set(url, 'it runs in more than 20 folders, and its addresses were tried in 20'); return; }
    x.pages.set(folder, base);
    if (x.says) { follow(x.says, base, false); imports(url, x); }
  };
  /** What a script imports by an address of its own still runs in the pages of the script. */
  const imports = (url, x) => { for (const l of x.says.own) if (URL.canParse(l, url)) for (const base of x.pages.values()) runs(new URL(l, url).href, base); };
  const relative = (a) => [...a.data, ...a.loads].some((l) => !/^(?:\/|https?:)/i.test(l));
  const code = (s, where = 'code') => codeOf(s).map((text) => ({ text, code: true, where }));
  /** Reads one answer, whatever its number: a page that asks for money or a login can still show the rows. */
  const open = (r, first, asked) => {
    const path = new URL(r.url).pathname, html = /html/.test(r.type) || (!r.type && /^\s*</.test(r.body.slice(0, 500)));
    if (html) {
      const p = readPage(r.body), base = p.base && URL.canParse(p.base, r.url) ? new URL(p.base, r.url).href : r.url;
      look(r.url, r.status, [...p.texts.map((text) => ({ text })), ...p.code.map((text) => ({ text, code: true, where: 'code' }))]);
      follow(p, base);
      for (const l of p.own) if (URL.canParse(l, base)) runs(new URL(l, base).href, base);
      for (const l of p.links) add(l, base, first ? 2 : 4);
      for (const l of p.scripts) if (URL.canParse(l, base)) { add(l, base, first ? 1 : 4); runs(new URL(l, base).href, base); }
      if (first && p.search && search) type(new URL(p.search.action || path, base), p.search.field);
      // Next to nothing to read, and scripts that would write the rest.
      if (r.status === 200 && p.written && p.size < 100) notRead.set(r.url, 'almost empty before its scripts run');
    } else if (/xml|rss|atom/.test(r.type) || /^\s*<\?xml/.test(r.body.slice(0, 500))) {
      const feed = readXml(r.body);
      look(r.url, r.status, [...feed.texts.map((text) => ({ text })), ...feed.code.map((text) => ({ text, code: true, where: 'code' }))]);
      for (const l of [...feed.links, ...locationsIn(r.body)]) add(l, r.url, 3);
    } else {
      const isScript = /javascript|ecmascript/.test(r.type) || SCRIPT.test(path), a = addressesIn(unescaped(r.body), !isScript && (/markdown|text\/plain/.test(r.type) || /\.(md|txt)$/i.test(path)));
      let body = r.body;
      if (/csv/.test(r.type) || /\.(csv|tsv)$/i.test(path)) try { body = csvRows(r.body).map((x) => x.join(' \n ')).join('\n'); } catch { /* read as it stands */ }
      look(r.url, r.status, code(body, isScript ? 'code' : 'file'));
      // What a script imports counts from the script, and everything else from the pages.
      follow(a, r.url);
      if (isScript) for (const url of new Set([r.url, asked ?? r.url])) { const x = script(url); x.says = a; for (const base of [...x.pages.values()]) follow(a, base, false); imports(url, x); if (x.pages.size === 20 && relative(a)) notRead.set(url, 'it runs in 20 folders or more, and its addresses were tried in 20'); }
    }
  };
  /** Ten names at the most, whatever forms there are. Never a sentence, a number or an address of a person: it would stand in the site's logs. */
  const type = (to, field) => {
    if (!hosts.has(to.host) || searches) return;
    const fit = items.filter((i) => i.facts.length > 1 && !/[@\d]/.test(i.name) && i.name.length <= 40 && i.name.split(/\s+/).length <= 5 && i.facts.some((f) => f.kind === 'text' && f.shown === i.name));
    for (const i of fit.filter((_, n) => n % Math.max(1, Math.ceil(fit.length / 10)) === 0)) { to.searchParams.set(field, i.name); if (add(to.href, to.href, 1)) { typed.set(to.href, i.name); searches++; } }
  };
  const visit = async (url, first = false) => {
    let r;
    try { r = await ask(url); } catch (e) { notRead.set(url, reason(e)); return undefined; }
    if (r.status === 0) { if (sister(r.to, start.host)) elsewhere.add(r.to); else if (loaded.has(url)) notRead.set(url, `the site loads it from another host, ${r.to}`); return r; }
    seen.add(r.url);
    if (typed.has(url)) typed.set(r.url, typed.get(url));
    if (r.status === 200 && MEDIA_TYPES.test(r.type)) return r;
    if (r.status === 200 && (FILE_TYPES.test(r.type) || r.binary)) { files.add(r.url); return r; }
    try { if (!r.binary) open(r, first, url); } catch (e) { notRead.set(url, `cannot be read (${e.message.slice(0, 60)})`); return r; }
    if ([401, 402].includes(r.status)) closed.add(r.url);
    else if (![200, 404, 410].includes(r.status)) notRead.set(url, `status ${r.status}`);
    else if (r.status === 200) read++;
    return r;
  };

  seen.add(start.href);
  const first = await visit(start.href, true);
  if (!first) throw new Error(`${start.href} gave no answer: ${notRead.get(start.href)}`);
  if (first.status === 0) throw new Error(`${start.href} leads to ${first.to}. Use the address where it ends, or add --also ${first.to}`);
  if (![200, 401, 402].includes(first.status)) throw new Error(`${start.href} answered with status ${first.status}`);

  // Each host's own lists of its pages, and its home page.
  for (const host of hosts) {
    const top = `${start.protocol}//${host}/`, lists = new Set([`${top}sitemap.xml`]), done = new Set();
    if (asked >= most) { notRead.set(top, 'the limit was reached before its lists of pages were read'); continue; }
    if (!seen.has(top)) { seen.add(top); await visit(top, true); }
    if (asked < most) {
      const robots = left(`${top}robots.txt`) ? { status: 404 } : await ask(`${top}robots.txt`).catch((e) => ({ why: reason(e) }));
      if (robots.status === 200) for (const l of robots.body.split(/[\r\n]+/)) { const m = /^sitemap:(.{1,4000})$/i.exec(l.trim()); if (m && URL.canParse(m[1].trim(), top)) lists.add(new URL(m[1].trim(), top).href); }
      else if (![404, 410].includes(robots.status)) notRead.set(`${top}robots.txt`, robots.why ?? (robots.to ? `leads to ${robots.to}` : `status ${robots.status}`));
    }
    for (const l of lists) {
      if (done.size >= 50 || asked >= most) { notRead.set(l, done.size >= 50 ? 'more than 50 sitemaps' : 'the limit was reached before this list of pages was read'); break; }
      done.add(l);
      if (left(l)) continue;
      if (!hosts.has(new URL(l).host)) { notRead.set(l, 'a sitemap on another host'); continue; }
      const r = await ask(l).catch((e) => ({ why: reason(e) })), guess = l === `${top}sitemap.xml`;
      const isList = r.status === 200 && !r.binary && (/<(?:\w{1,20}:)?(?:urlset|sitemapindex)/i.test(r.body) || (!/^\s*[<{]/.test(r.body.slice(0, 500)) && /^\s*https?:/.test(r.body)));
      if (r.status === 200 && !isList) {
        // A feed can stand in for a sitemap, and many sites answer every address with some page of theirs. A page without links is more likely a wall.
        const feed = !r.binary && /<(?:rss|feed|rdf:RDF)[\s>]/i.test(r.body.slice(0, 5_000)), page = guess && !r.binary && /<a\s[^>]{0,500}href/i.test(r.body);
        if (feed || page) { seen.add(r.url); try { open(r, false, l); } catch (e) { notRead.set(l, `cannot be read (${e.message.slice(0, 60)})`); } } else notRead.set(l, 'this should be a list of pages, but it is something else');
      } else if (r.status === 200) {
        const inside = locationsIn(r.body), index = /<(?:\w{1,20}:)?sitemapindex/i.test(r.body);
        for (const a of inside.length || /<|\{/.test(r.body) ? inside : r.body.split(/\s+/)) if (!index) add(a, l, 3); else if (URL.canParse(a, l)) lists.add(new URL(a, l).href);
      } else if (![404, 410].includes(r.status) || !guess) notRead.set(l, `this list of pages: ${r.why ?? (r.to ? `leads to ${r.to}` : `status ${r.status}`)}`);
    }
  }

  while (asked < most) {
    const next = [];
    while (next.length < Math.min(AT_ONCE, most - asked)) { const line = waiting.find((l) => l.length); if (!line) break; next.push(line.shift()); }
    if (!next.length) break;
    await Promise.all(next.map((u) => visit(u)));
  }
  const later = waiting.flat(), order = { whole: 0, part: 1, apart: 2 }, rest = new Set(later);
  const found = [...hits].map(([i, h]) => { h.sort((a, b) => order[a.level] - order[b.level] || b.found - a.found); return { name: i.name, level: h[0].level, hits: h }; }).sort((a, b) => order[a.level] - order[b.level]);
  return { read, asked, alone: [...alone], closed: [...closed], typed: [...new Set([...typed].filter(([u]) => !rest.has(u)).map(([, n]) => n))], elsewhere: [...elsewhere].filter((h) => !hosts.has(h)), files: [...files], notRead: [...notRead].map(([url, why]) => ({ url, why })), left: later.length, skipped: [...skipped], found };
}
const reason = (e) => (e.name === 'TimeoutError' ? 'no answer in time' : (e.cause?.code ?? e.message));
const decoded = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
