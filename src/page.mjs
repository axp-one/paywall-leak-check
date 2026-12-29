// Reads a web page: what stands in its text, what stands only in its code, and where it leads.
// Nothing in here may take longer than the page is long: a site must not be able to stop the check with a strange page.
import { parse } from 'parse5';
import { tidy } from './rows.mjs';

const CODE = new Set(['script', 'style', 'template', 'noscript', 'head']);
const INLINE = new Set(['a', 'abbr', 'b', 'bdi', 'bdo', 'cite', 'code', 'em', 'font', 'i', 'mark', 'q', 's', 'small', 'span', 'strong', 'sub', 'sup', 'time', 'u', 'wbr']);
const QUIET = new Set(['href', 'src', 'srcset', 'action', 'class', 'style', 'id', 'd', 'srcdoc']);
const DATA = /^[^\s<>\\{}]{1,4000}\.(?:json|jsonl|ndjson|geojson|csv|tsv|xml|txt|ya?ml)(?:\?[^\s<>\\]*)?$/i;
const PATH = /^(?:https?:\/)?\/[^\s"'<>\\{}|^`]{1,4000}$/;
/** The pattern of a router, such as /users/:id, /blog/[slug] or /static/*: no address. */
const PATTERN = /\/:|[[\]*]|\(\?|\$$/;
const LOADS = /(?:\bfetch|\bget\w{0,10}|\bload|\bajax|\baxios(?:\.\w{1,8})?)\s{0,3}[(:]\s{0,3}$/i, CALL = /(?:\bopen|\burl)\s{0,3}[(:]?\s{0,3}$/i, IMPORTS = /(?:\bimport|\bfrom)\s{0,3}\(?\s{0,3}$/;
/** Something is sent there. A question alone could change it. */
const SENDS = /\.(?:delete|post|put|patch)\s{0,3}\(\s{0,3}$/i, METHOD = /\bmethod["']?\s{0,3}:\s{0,3}["'`](?!get)|\btype["']?\s{0,3}:\s{0,3}["'`](?:delete|post|put|patch)/gi;
/** The rest of the call around a place in a script, on both sides, so that the method of another call doesn't count. */
function callAround(code, from, to) {
  let a = from, b = to;
  for (let deep = 0; a > 0 && from - a < 500; a--) { const c = code[a - 1]; if (')]}'.includes(c)) deep++; else if ('([{'.includes(c) && --deep < 0) break; else if (c === ';' && !deep) break; }
  for (let deep = 0; b < code.length && b - to < 2_000; b++) { const c = code[b]; if ('([{'.includes(c)) deep++; else if (')]}'.includes(c) && --deep < 0) break; else if (c === ';' && !deep) break; }
  return `${code.slice(a, from)} ${code.slice(to, b)}`;
}

/** Addresses written inside a script or a data file. `data`: data files. `loads`: what is fetched. `paths`: whatever else looks like an address of this site. `sends`: what something is sent to. `own`: what a script imports, which counts from the script. `markdown`: also its links. */
export function addressesIn(code, markdown = false) {
  const data = new Set(), loads = new Set(), paths = new Set(), sends = new Set(), own = new Set();
  const methods = [...code.matchAll(METHOD)].map((m) => m.index);
  // Whatever stands between two quotes, whichever of them belong together.
  let at = 0, m = 0;
  for (const a of code.split(/["'`]/)) {
    const before = at - 1;
    at += a.length + 1;
    while (methods[m] < before - 500) m++;
    if (a.length < 2 || a.length > 4_000 || /[\s<>\\]|\$\{/.test(a)) continue;
    const path = PATH.test(a) && a !== '//', said = /[/.]/.test(a) ? code.slice(Math.max(0, before - 24), Math.max(0, before)) : '';
    if (PATTERN.test(a.split('?')[0])) continue;
    // Between two quotes there may also be code, so something has to be done with it.
    if (said && (SENDS.test(said) || (methods[m] < at + 2_000 && /[(:]\s{0,3}$/.test(said) && callAround(code, before, at).search(METHOD) >= 0))) sends.add(a);
    else if (said && LOADS.test(said)) loads.add(a);
    else if (said && IMPORTS.test(said)) own.add(a);
    else if (DATA.test(a) || (said && CALL.test(said))) data.add(a);
    else if (path) paths.add(a);
  }
  if (markdown) for (const m of code.matchAll(/\]\(([^()\s]{1,1000})\)/g)) paths.add(m[1]);
  const map = /[#@] sourceMappingURL=([^\s'"*]{1,400})/.exec(code.slice(-1_000));
  if (map && !map[1].startsWith('data:')) own.add(map[1]);
  return { data: [...data], loads: [...loads], paths: [...paths], sends: [...sends], own: [...own] };
}
/** What a script writes as \u00e9, \/ or \" is the letter itself. */
export const unescaped = (s) => s.replace(/\\(?:u\{([0-9a-f]{1,6})\}|u([0-9a-f]{4})|x([0-9a-f]{2})|([^]))/gi, (_, a, b, c, one) => { if (one) return 'nrt'.includes(one) ? ' ' : one; const n = Number.parseInt(a ?? b ?? c, 16); return n <= 0x10ffff ? String.fromCodePoint(n) : ' '; });
const entities = (s) => s.replace(/&(amp|quot|lt|gt|nbsp|#39);/g, (_, e) => ({ amp: '&', quot: '"', lt: '<', gt: '>', nbsp: ' ', '#39': "'" })[e]);
/** A script as it is, and as it is meant. Twice, because JSON often stands inside a string. */
export const codeOf = (s) => { const once = entities(unescaped(s)); return s.includes('\\') || s.includes('&') ? [s, once, unescaped(once)] : [s]; };

const attr = (e, name) => e.attrs?.find((a) => a.name === name)?.value;
const all = (n, name) => (n.childNodes ?? []).flatMap((c) => [...(c.nodeName === name ? [c] : []), ...all(c, name)]);
/** The text under a node. `gap` stands between two pieces that touch: a word may be cut by tags. Cells and blocks are always apart, with a line break. */
const textOf = (n, gap, skip) => {
  if (n.nodeName === '#text') return n.value.replace(/\s+/g, ' ');
  if (n.nodeName === skip) return '\n';
  if (!n.childNodes || CODE.has(n.nodeName)) return n.nodeName === 'br' ? '\n' : '';
  const s = n.nodeName === 'pre' || n.nodeName === 'textarea' ? n.childNodes.map((c) => (c.nodeName === '#text' ? c.value : textOf(c, gap, skip))).join(gap) : n.childNodes.map((c) => textOf(c, gap, skip)).join(gap);
  return INLINE.has(n.nodeName) || n.nodeName === '#document' ? s : `\n${s}\n`;
};
const lines = (s) => s.replace(/[^\S\n]+/g, ' ').replace(/ ?\n[ \n]*/g, '\n');

/** `rows`: also cut its tables into rows, for the seller's own file. */
export function readPage(html, { rows = false, depth = 0 } = {}) {
  const page = { texts: [], beside: '', code: [], links: [], scripts: [], data: [], loads: [], paths: [], sends: [], own: [], rows: [], search: undefined, written: false, base: undefined, size: 0 };
  const said = [], addresses = (code) => { const a = addressesIn(code); for (const k of ['data', 'loads', 'paths', 'sends', 'own']) for (const x of a[k]) page[k].push(x); };
  const walk = (n, hidden) => {
    if (n.nodeName === '#comment') said.push(n.data);
    if (n.nodeName === '#text' && hidden) said.push(n.value);
    if (n.tagName) {
      const tag = n.tagName, href = attr(n, 'href'), src = attr(n, 'src'), rel = (attr(n, 'rel') ?? '').toLowerCase();
      for (const a of n.attrs) if (!QUIET.has(a.name)) {
        said.push(a.value);
        if (DATA.test(a.value)) page.data.push(a.value);
        else if (PATH.test(a.value)) page.paths.push(a.value);
        else if (a.value.length > 2 && /["'`]/.test(a.value)) addresses(a.value);
      }
      if (tag === 'base' && href) page.base ??= href;
      if ((tag === 'a' || tag === 'area') && href) { if (/^\s*data:/i.test(href)) said.push(dataUrl(href)); else page.links.push(href); }
      if (tag === 'link' && href) { if (/\b(modulepreload|preload|prefetch)\b/.test(rel) || DATA.test(href)) page.data.push(href); else if (/\b(alternate|amphtml|next|prev|canonical)\b/.test(rel)) page.links.push(href); }
      // An element of the site's own, such as <my-chart src="…">.
      if (src && tag.includes('-')) page.data.push(src);
      if (['iframe', 'frame', 'embed'].includes(tag)) for (const a of [src, attr(n, 'data-src')]) if (a) page.links.push(a);
      if (tag === 'object' && attr(n, 'data')) page.links.push(attr(n, 'data'));
      if (tag === 'meta' && /^refresh$/i.test(attr(n, 'http-equiv') ?? '')) { const to = /url=\s?["']?([^"'\s]+)/i.exec((attr(n, 'content') ?? '').slice(0, 2_000)); if (to) page.links.push(to[1]); }
      if (attr(n, 'srcdoc') && depth < 2) { const p = readPage(attr(n, 'srcdoc'), { depth: depth + 1 }); for (const k of ['texts', 'code', 'links', 'data', 'loads', 'paths', 'sends', 'own', 'scripts']) page[k].push(...p[k]); }
      if (tag === 'script') {
        page.written = true;
        if (src) page.scripts.push(src);
        const s = n.childNodes.map((c) => c.value ?? '').join('');
        if (s) { page.code.push(...codeOf(s)); addresses(unescaped(s)); }
        return;
      }
      if (tag === 'template') walk(n.content, true);
      if (tag === 'tr' && rows) page.rows.push(n.childNodes.filter((c) => c.nodeName === 'td' || c.nodeName === 'th').map((c) => tidy(textOf(c, ''))));
      if (tag === 'form' && (attr(n, 'method') ?? 'get').toLowerCase() === 'get') {
        if (attr(n, 'action')) page.paths.push(attr(n, 'action'));
        const field = all(n, 'input').find((i) => attr(i, 'name') && (attr(i, 'type') === 'search' || /^(q|s|query|search)$/.test(attr(i, 'name'))));
        if (field) page.search ??= { action: attr(n, 'action') ?? '', field: attr(field, 'name') };
      }
      if (tag === 'noscript' || tag === 'title') hidden = true;
    }
    for (const c of n.childNodes ?? []) walk(c, hidden);
  };
  const root = parse(html, { scriptingEnabled: false });
  walk(root, false);
  const close = lines(textOf(root, '')), open = lines(textOf(root, ' '));
  page.size = close.replace(/\s/g, '').length;
  page.texts.push(close, ...(open === close ? [] : [open]));
  if (rows) page.beside = lines(textOf(root, '', 'table'));
  // A noscript, a title, a comment or a data attribute: written for programs, but as open as the text.
  page.code.push(...codeOf(said.join('\n')));
  return page;
}
const dataUrl = (href) => { const [head, ...rest] = href.split(','), body = rest.join(','); try { return /;base64\s*$/i.test(head) ? Buffer.from(body, 'base64').toString() : decodeURIComponent(body); } catch { return body; } };

/** What stands in <loc> or <link>, also with a prefix as in <sm:loc>. */
const inTag = (xml, name) => xml.replaceAll('<![CDATA[', '').replaceAll(']]>', '').split('<').flatMap((s) => { const end = s.indexOf('>'); if (end < 0) return []; const tag = s.slice(0, Math.min(end, 80)).split(/\s/, 1)[0].toLowerCase(), said = s.slice(end + 1).trim(); return (tag === name || tag.endsWith(`:${name}`)) && !tag.startsWith('/') && said && said.length < 4_000 ? [entities(said)] : []; });
export const locationsIn = (xml) => inTag(xml, 'loc');
/** Feeds: the text, also where a feed carries a page inside CDATA or with &lt;, and the addresses. */
export function readXml(xml) {
  const open = readPage(xml.replaceAll('<![CDATA[', ' ').replaceAll(']]>', ' ')), inside = /<[a-z]/i.test(open.texts[0]) ? readPage(open.texts[0]) : undefined;
  const hrefs = (n) => (n.childNodes ?? []).flatMap((c) => [...(c.tagName?.endsWith('link') && attr(c, 'href') ? [attr(c, 'href')] : []), ...hrefs(c)]);
  return { texts: [...open.texts, ...(inside?.texts ?? [])], code: open.code, links: [...open.links, ...(inside?.links ?? []), ...inTag(xml, 'link'), ...hrefs(parse(xml))] };
}
