// What is in the data, row by row, and whether a row stands on a page. No network and no files in here.
// Everything is compared as words and numbers, never as raw text: so quotes, dashes, bold marks and "1,234.50" or "1 234,5" make no difference.

/** Characters between a name and what belongs to it. */
const NEAR = 300;
/** A row without a name, or with a very short one, has to stand closer together. */
const CLOSE = 60;
/** From this length a line can be looked for by itself. */
const SENTENCE = 40;
/** Beside other cells a text counts by itself only when it is longer than a title: the public name of a thing says nothing about its locked price. */
const PROSE = 120;

export const tidy = (s) => s.replace(/\s+/g, ' ').trim();
/** The same letters in the same way: small, without accents and invisible signs, one kind of space and quote. A line break stays: it stands between two cells. */
const clean = (s) => s.replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/g, '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').replace(/ß/g, 'ss').toLowerCase().replace(/[‘’‛′`´]/g, "'").replace(/[^\S\n]/g, ' ').replace(/[\u0660-\u0669\u06f0-\u06f9\u0966-\u096f\u09e6-\u09ef]/g, (d) => String((d.charCodeAt(0) & 15) - (d.charCodeAt(0) < 0x900 ? 0 : 6)));

const WORD = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]|[\p{L}\p{M}]+|\p{Nd}+/gu;
const wordsOf = (s) => clean(s).match(WORD) ?? [];
/** A number with its marks: 1,234.50 or 1'234 or 1 234 567,5. */
const FIGURE = /\d+(?:[.,']\d+| \d{3}(?!\d))*/g;

/** One way to write a number: no zeros in front, none at the end behind the point. */
const plain = (n) => { const [whole, part = ''] = n.split('.'), w = whole.replace(/^0+(?=\d)/, ''), p = part.replace(/0+$/, ''); return p ? `${w}.${p}` : w; };
/** What a figure may mean, each with its place in it. 1.250 is 1250 for some and 1.25 for others, so it gives both. `apart`: a comma may also stand between two numbers, as in CSV and code. */
function meaningsOf(figure, apart = false) {
  const out = [];
  const thousands = (g) => g.length > 1 && g[0] !== '0' && g[0].length <= 3 && g.at(-1).length === 3 && g.slice(1, -1).every((x) => x.length === 2 || x.length === 3);
  const cut = (s, mark, at, go) => { for (const x of s.split(mark)) { go(x, at); at += x.length + 1; } };
  const one = (s, at) => {
    if (s.length > 40) { if (s.includes(',')) cut(s, ',', at, (x, i) => { if (x.length <= 40) one(x, i); }); return; }
    const marks = s.match(/[.,']/g) ?? [], groups = s.split(/[.,']/), before = out.length, same = (m) => m.every((x) => x === m[0]);
    if (!marks.length) return void out.push([plain(s), at]);
    if (same(marks) && thousands(groups)) out.push([plain(groups.join('')), at]);
    const head = groups.slice(0, -1), inner = marks.slice(0, -1);
    if (marks.at(-1) !== "'" && (head.length === 1 || (same(inner) && inner[0] !== marks.at(-1) && thousands(head)))) out.push([plain(`${head.join('')}.${groups.at(-1)}`), at]);
    if (s.includes(',') && (apart || out.length === before)) cut(s, ',', at, (x, i) => { if (x !== s) one(x, i); });
  };
  // 42 100 may be one number or two, and 5 379 475 323 802 is two in neighbouring columns: every run of up to five groups.
  const parts = [];
  cut(figure, ' ', 0, (x, i) => parts.push([x, i]));
  for (let i = 0; i < parts.length; i++) {
    one(...parts[i]);
    let run = parts[i][0];
    if (run.length > 3 || /\D/.test(run)) continue;
    for (let j = i + 1; j < parts.length && j < i + 5; j++) { run += parts[j][0]; one(run, parts[i][1]); if (/\D/.test(parts[j][0])) break; }
  }
  return out;
}

const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' '), MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DAY = new RegExp(`(?<![\\d.,/-])(?:(\\d{4})([-/.])(\\d{1,2})\\2(\\d{1,2})|(\\d{1,2})([-/.])(\\d{1,2})\\6(\\d{4})|(\\d{1,2})(?:st|nd|rd|th)?\\.? (?:of )?${MONTH}\\.?,? (\\d{4})|${MONTH}\\.? (\\d{1,2})(?:st|nd|rd|th)?,? (\\d{4}))(?!\\d)`, 'g');
/** The days in a text: 2026-02-01, 01.02.2026, 1 February 2026 and Feb 1, 2026 are one. 02/01/2026 may be two, so it gives both. */
function* daysIn(hay) {
  for (const m of hay.matchAll(DAY)) {
    const [, y1, , m1, d1, a, , b, y2, d3, n3, y3, n4, d4, y4] = m, month = (n) => MONTHS.indexOf(n.slice(0, 3)) + 1, days = y1 ? [[y1, m1, d1]] : y2 ? [[y2, b, a], [y2, a, b]] : y3 ? [[y3, month(n3), d3]] : [[y4, month(n4), d4]];
    yield { index: m.index, all: m[0], keys: days.map((x) => x.map(Number)).filter(([, mm, dd]) => mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31).map((x) => `day ${x.join('-')}`) };
  }
}

/** CSV as it is written in the wild: quoted cells, also with line breaks in them; `,` `;` `|` or a tab between, whichever cuts the first lines most evenly. */
export function csvRows(text) {
  const body = text.replace(/^\s*sep=.\r?\n/i, ''), lines = body.replace(/"[^"]*"/g, '').split(/\r?\n/).filter((l) => l.trim()).slice(0, 30);
  const score = (c) => { const counts = lines.map((l) => l.split(c).length), most = Math.max(...counts, 1); return Math.max(0, ...[...new Set(counts)].filter((n) => n > 1).map((n) => counts.filter((x) => x === n).length * 100 + (100 * n) / most)); };
  const between = [';', '\t', '|', ','].reduce((best, c) => (score(c) > score(best) ? c : best));
  const rows = [];
  let row = [], cell = [], quoted = false;
  const put = () => { row.push(tidy(cell.join(''))); cell = []; }, end = () => { put(); if (row.some(Boolean)) rows.push(row); row = []; };
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (quoted) { if (c !== '"') cell.push(c); else if (body[i + 1] === '"') { cell.push('"'); i++; } else quoted = false; }
    else if (c === '"' && cell.every((x) => x === ' ')) { quoted = true; cell = []; }
    else if (c === between) put();
    else if (c === '\n' || c === '\r') { if (cell.length || row.length) end(); }
    else cell.push(c);
  }
  if (quoted) throw new Error('a quote (") in the file is opened and never closed, so its rows can’t be told apart');
  end();
  return rows;
}

/** JSON with every number as it is written: a long id would lose its last digits. */
export const parseJson = (s) => JSON.parse(s, (_, v, c) => (typeof v === 'number' ? c.source : v));
const isPlain = (x) => x !== null && typeof x !== 'object', worded = (x) => typeof x === 'string' && /\p{L}{2}/u.test(x);
/** A key that is a name and not the name of a field: "Acme Corp", "Köln", but not "seen" or "sharePrice". */
const namely = (k) => /^\p{Lu}|\s|[^\x00-\x7f]|\w\.\p{L}{2,}$/u.test(k);
/** A second way to read the same values. */
const second = (rows) => rows.map((r) => Object.assign(r, { second: true }));
/** Every row in a JSON value: each object or list that holds plain values. `name`: what the rows inside belong to, if they name nobody themselves. */
function jsonRows(v, name, listed) {
  if (!v || typeof v !== 'object') return [];
  const rows = [], put = (cells) => { const c = cells.filter((x) => typeof x === 'string').map(tidy).filter(Boolean); if (c.length) rows.push(name && !c.some(worded) ? [name, ...c] : c); };
  if (Array.isArray(v)) {
    if (v.some(isPlain)) put(v.filter(isPlain));
    return [...rows, ...v.flatMap((x) => (isPlain(x) ? [] : jsonRows(x, name, true)))];
  }
  const entries = Object.entries(v), own = entries.every(([, x]) => isPlain(x) && factOf(String(x))?.kind === 'number') ? undefined : entries.find(([, x]) => worded(x))?.[1];
  // {"name": ["Acme", "Orbit"], "seen": [412, 377]} and {"labels": […], "datasets": [{"data": […]}]}: the columns of a table, with nothing but a title beside them.
  const sets = (x) => Array.isArray(x) && x.length > 0 && x.every((y) => y && typeof y === 'object' && !Array.isArray(y) && Object.values(y).some((z) => Array.isArray(z)));
  const column = (x) => Array.isArray(x) && x.length > 1 && x.every(isPlain);
  const lists = entries.flatMap(([, x]) => (sets(x) ? x.flatMap((y) => Object.values(y)) : [x])).filter(column);
  if (lists.length > 1 && entries.every(([, x]) => column(x) || sets(x) || worded(x)) && lists.some((l) => l.every((x) => typeof x === 'string' && /\p{L}/u.test(x))) && lists.every((l) => l.length === lists[0].length)) {
    for (let i = 0; i < lists[0].length; i++) rows.push(lists.map((l) => (typeof l[i] === 'string' ? tidy(l[i]) : '')).filter(Boolean));
    if (!own) return rows;
  }
  // {"Acme": 42, "Orbit": 37} and {"Acme": {…}, "Orbit": {…}}: the keys are the names. {"name": "Acme", "price": 42} is one row.
  if (!own) {
    const named = entries.length > 1 && entries.every(([, x]) => x && typeof x === 'object' && !Array.isArray(x));
    const figures = entries.filter(([, x]) => typeof x === 'string'), keys = figures.length > 0 && figures.every(([k]) => namely(k));
    // "Seen" may be a field and "Acme" a name: nobody can tell, so both ways.
    if (figures.length) {
      // Numbers alone say little if each stands beside its name anyway.
      if (name || listed || !keys || (figures.length > 1 && !figures.every(([, x]) => factOf(x)?.kind === 'number'))) { put(figures.map(([, x]) => x)); if (!name && !listed) second(rows); }
      if (!name || keys) { const each = figures.map(([k, x]) => [k, x]); rows.push(...(name || listed ? second(each) : each)); }
    }
    return [...rows, ...entries.flatMap(([k, x]) => (isPlain(x) ? [] : Array.isArray(x) && x.every(isPlain) ? [[name && !namely(k) ? name : k, ...x.filter((y) => typeof y === 'string')]] : jsonRows(x, named || namely(k) ? k : name)))];
  }
  // What hangs on it, such as {"stats": {"seen": 412}} or {"years": [2024, 2025]}, belongs to the same row. A list of names below it doesn't.
  const cells = [], plainly = (x) => Object.values(x).filter(isPlain).length;
  const hang = (o, top) => {
    for (const [k, x] of Object.entries(o)) {
      if (isPlain(x)) { cells.push(x); continue; }
      if (Array.isArray(x) ? !x.every(isPlain) : !plainly(x)) { rows.push(...jsonRows(x, own)); continue; }
      // In a list of many, small letters are fields. Under the one title of a file they may be names.
      if (!Array.isArray(x)) { if (Object.keys(x).every(namely)) rows.push(...second(jsonRows(x, own))); else if (top && !listed && plainly(x) > 1) rows.push(...second(jsonRows(x).filter((r) => r.some(worded)))); }
      // {"source": "Census", "Acme Corp": {"seen": 412}}: may be a name or a field, so both.
      if (top && namely(k)) rows.push(...second(jsonRows(x, k)));
      hang(x, false);
    }
  };
  hang(v, true);
  put(cells);
  // A list can be given away without its name beside it.
  for (const x of Object.values(v)) if (Array.isArray(x) && x.some((y) => typeof y === 'string' && y.length >= SENTENCE)) for (const y of x) if (typeof y === 'string' && y.length >= SENTENCE) rows.push([y]);
  return rows;
}

/** Text and Markdown: a table row, a line such as "Acme: 412" or "Acme, 412, 37", or the sentences of a paragraph. */
const proseRows = (body) => body.split(/\r?\n/).map((l) => tidy(l.replace(/\[([^\]]{0,500})\]\([^)\s]{0,500}\)/g, '$1').replace(/\*\*|__|`/g, '')).replace(/^(?:(?:[-*+•>#]+|\d+[.)]) )+/, '')).filter((l) => /[\p{L}\d]/u.test(l)).flatMap((l) => {
  if (/[|\t]/.test(l)) return [l.split(/[|\t]/).map(tidy)];
  if (l.length < 2 * SENTENCE) {
    const cells = l.split(/; |: |, | [-–—] /).map(tidy).filter(Boolean);
    if (cells.length > 1 && cells.some((c) => factOf(c)?.kind === 'number')) return [cells];
    if (cells.length > 1 && l.includes(': ')) return [cells];
  }
  return l.split(/(?<=[.!?]) |(?<=[。！？])/).map((s) => [s]);
});

/** The rows of a file. `html` reads a web page: its table rows, and its text beside them. */
export function rowsOf(body, kind, { html, heading = true }) {
  if (kind === 'json') return jsonRows(parseJson(body));
  if (kind === 'jsonl') return body.split(/\r?\n/).filter((l) => l.trim()).flatMap((l, _, all) => jsonRows(parseJson(l), undefined, all.length > 1));
  if (kind === 'csv') return csvRows(body).slice(heading ? 1 : 0);
  if (kind === 'html') { const page = html(body, { rows: true }); return [...page.rows, ...proseRows(page.beside)]; }
  return proseRows(body);
}

const MONEY = new Set('eur euro usd us gbp chf inr rs jpy cny rmb sek nok dkk kr pln czk huf aud cad nzd sgd hkd brl mxn zar aed sar krw try no nr ca'.split(' '));
/** A cell as something that can be looked for: a number, or words. */
function factOf(cell, name = false) {
  const c = tidy(clean(cell)), shown = tidy(cell), m = /^[^\d\p{L}]*(?:(\p{L}{1,4})[^\d\p{L}]*)?(\d[\d.,' ]*)(.*)$/u.exec(c);
  if (m && (!m[1] || MONEY.has(m[1])) && !/^-\p{L}/u.test(m[3]) && !(name && /\p{L}{3}/u.test(m[3]) && !MONEY.has(/\p{L}+/u.exec(m[3])[0]))) {
    const figure = m[2].replace(/[.,' ]+$/, ''), unit = /^[^\p{L}\d]*(\p{L}{0,12})[^\p{L}\d]*$/u.exec(m[3]), digits = figure.replace(/\D/g, '').length;
    // "412 customers", "412 km" and "412km" are numbers. "99designs" and "3M" are names.
    const glued = m[2] === figure && /^\p{L}/u.test(m[3]);
    if (unit && !(glued && (unit[1].length > 3 || digits < 2))) {
      const parts = figure.split(' '), keys = [...new Set((parts.length === 1 ? meaningsOf(figure) : /^\d{1,3}( \d{3})+([.,]\d+)?$/.test(figure) ? meaningsOf(figure.replaceAll(' ', '')) : []).map(([k]) => k))];
      // How much it says when it stands somewhere else on the page: 1000 says less than 1377.
      if (keys.length) return { kind: digits < 2 ? 'tiny' : 'number', shown, key: `#${keys[0]}`, keys, digits, telling: Math.max(...keys.map((k) => { const says = k.replace('.', '').replace(/^0+|0+$/g, '').length; return says > 1 ? k.replace('.', '').length : says; })) };
    }
  }
  const [day] = daysIn(c);
  if (day?.keys.length && day.all.length >= c.length - 1) return { kind: 'figure', shown, key: day.keys[0], keys: day.keys };
  const words = wordsOf(cell), letters = /\p{L}/u.test(c), length = words.join('').length;
  if (!words.length || length < (letters ? 2 : 4)) return undefined;
  return { kind: letters ? 'text' : 'figure', shown, key: words.join(' '), words, ways: waysOf(words), length: c.length, brief: length <= 2 && /^[\p{Script=Latin}\d]+$/u.test(words.join('')) };
}

const sum = (facts, what) => [...facts].reduce((n, f) => n + (f.kind === 'number' ? f[what] : 0), 0);
/** The words of a text, and the same with its numbers written the other way: 1,377 for 1377, and 1377 for 1,377. */
function waysOf(words) {
  const joined = [], cut = [];
  for (const w of words) {
    if (/^\d{3}$/.test(w) && /^\d+$/.test(joined.at(-1) ?? '')) joined.push(joined.pop() + w); else joined.push(w);
    if (/^\d{4,15}$/.test(w)) cut.push(...w.replace(/\B(?=(\d{3})+$)/g, ' ').split(' ')); else cut.push(w);
  }
  return [...new Map([words, joined, cut].map((w) => [w.join(' '), w])).values()];
}
/** What to look for. `short`: rows with too little in them; a person has to look for those. */
export function itemsOf(rows) {
  const items = new Map(), short = [], often = [new Map(), new Map()], sizes = [0, 0];
  // "5 Guys" and "50 Cent" look like "5 pieces". In a column where most of the different cells are words, they are names. In the first column a capital letter is enough.
  const wordy = [];
  for (const r of rows) r.forEach((c, i) => { if (c) { wordy[i] ??= [new Set(), new Set()]; wordy[i][0].add(c); if (!/\d/.test(c)) wordy[i][1].add(c); } });
  const names = wordy.map((w) => Boolean(w) && w[1].size > w[0].size / 2);
  // "1250 euros" may stand in such a column too. So a row with a cell that could be either is read again, with the number. The first words of a row are its name and stay it, unless they look like "1250 euros".
  const plain = (r, a) => { const first = a.findIndex((f) => f?.kind === 'text' && !/\d\s?\p{Ll}/u.test(f.shown)); return r.map((c, i) => (i === first ? a[i] : c && factOf(c))); }, named = (r) => r.map((c, i) => c && factOf(c, names[i] || (!i && /\d\s\p{Lu}\p{Ll}/u.test(c))));
  const read = rows.flatMap((r) => { const a = named(r), b = plain(r, a), cells = r.filter(Boolean); return [[Object.assign(cells, { second: r.second }), a], ...(b.some((f, i) => f?.kind !== a[i]?.kind) ? [[Object.assign([...cells], { second: true, again: true, words: a.every((f) => !f || f.kind === 'text') }), b]] : [])]; }).filter(([r]) => r.length).map(([r, found]) => ({ r, facts: [...new Map(found.filter(Boolean).map((f) => [f.key, f])).values()] }));
  for (const { r, facts } of read) { const n = r.second ? 1 : 0; sizes[n]++; for (const f of facts) often[n].set(f.key, (often[n].get(f.key) ?? 0) + 1); }
  // A year that most rows have, or a country, says nothing about one of them.
  for (const { r, facts: all } of read) {
    const n = r.second ? 1 : 0, common = (f) => sizes[n] >= 4 && often[n].get(f.key) > sizes[n] / 2;
    // "50 Cent" looks like a number. If nothing else names the row, it is the name.
    if (!all.some((f) => f.kind === 'text')) { const i = all.findIndex((f) => f.kind === 'number' && /\d.*\p{L}{3}/u.test(f.shown)); if (i >= 0) { const words = wordsOf(all[i].shown); all[i] = { kind: 'text', guess: true, shown: all[i].shown, key: words.join(' '), words, ways: waysOf(words), length: all[i].shown.length }; } }
    const tiny = all.filter((f) => f.kind === 'tiny'), full = all.filter((f) => f.kind !== 'tiny');
    // One digit stands everywhere, so it counts only where there is little else.
    // What most rows have as their name, such as the one company of a time series, may stand elsewhere.
    const own = full.filter((f) => f.kind !== 'text' || !common(f)), facts = own.length > 1 && !own.some((f) => f.kind === 'text') ? own : full.length > 1 ? full : all;
    const texts = all.filter((f) => f.kind === 'text'), name = (texts.find((f) => !common(f)) ?? texts[0] ?? facts[0])?.shown ?? r.join(', ');
    let anchors = texts.filter((f) => !common(f)).slice(0, 6), near = NEAR, onlyWhole = false;
    if (!anchors.length) {
      onlyWhole = true;
      if (texts.some((f) => facts.includes(f))) anchors = texts.slice(0, 1); else { anchors = facts.filter((f) => f.kind !== 'tiny').sort((a, b) => Number(common(a)) - Number(common(b))).slice(0, 1); near = CLOSE; }
    }
    if (full.length === 1 && tiny.length >= 2) { onlyWhole = true; near = CLOSE; }
    const one = facts.length === 1 ? facts[0] : undefined, alone = Boolean(one && one.kind === 'text' && (one.length >= SENTENCE || (one.length >= 12 && /\d{2}/.test(one.key))));
    if (!alone && (!anchors.length || (full.length < 2 && tiny.length < 2))) { if (!r.again || r.words) short.push(r.join(', ')); continue; }
    const strong = new Set(facts.filter((f) => !common(f)));
    const key = facts.map((f) => f.key).join('\n');
    if (r.second && items.has(key)) continue;
    items.set(key, { name, second: r.second, again: r.again, facts, anchors, near, onlyWhole, alone, strong, says: sum(strong, 'digits'), tells: sum(strong, 'telling') + 3 * Math.max(0, facts.filter((f) => f.kind === 'text' && !common(f) && f.length >= 8).length - 1) + (facts.filter((f) => f.kind === 'text' && !common(f)).length > 2 ? 3 : 0) });
  }
  return { items: [...items.values()], short: [...new Set(short)] };
}

/** First place in a sorted list that isn't before `at`. */
const from = (list, at) => { let [a, b] = [0, list.length]; while (a < b) { const m = (a + b) >> 1; if (list[m] < at) a = m + 1; else b = m; } return a; };

/**
 * Gives a function that looks for all items at once in the pieces of one page: [{ text, code, where }].
 * Every page is read once, word by word, however many rows there are.
 */
export function searcher(items) {
  const ids = new Map(), numbers = new Set();
  for (const { facts } of items) for (const f of facts) {
    if (f.words) f.ids = (f.ways ?? [f.words]).map((way) => way.map((w) => { if (!ids.has(w)) ids.set(w, ids.size); return ids.get(w); }));
    else for (const k of f.keys) numbers.add(k);
  }
  const read = ({ text, code = false, where = 'text' }) => {
    const hay = clean(text), words = [], starts = [], ends = [], places = new Map(), figures = new Map();
    for (const m of hay.matchAll(WORD)) {
      const id = ids.get(m[0]) ?? -1;
      if (id >= 0) { const p = places.get(id); if (p) p.push(words.length); else places.set(id, [words.length]); }
      words.push(id); starts.push(m.index); ends.push(m.index + m[0].length);
    }
    const mark = (n, at) => { if (numbers.has(n)) { const p = figures.get(n); if (p) p.push(at); else figures.set(n, [at]); } };
    for (const m of hay.matchAll(FIGURE)) for (const [n, at] of meaningsOf(m[0], code || /[,;"]/.test(hay[m.index - 1] ?? ''))) mark(n, m.index + at);
    // .125
    for (const m of hay.matchAll(/(?<![\d\p{L}.])\.(\d{1,40})(?!\d)/gu)) mark(plain(`0.${m[1]}`), m.index);
    for (const { index, keys } of daysIn(hay)) for (const k of keys) mark(k, index);
    return { hay, words, starts, ends, places, figures, where };
  };
  /** Where a fact stands in a piece: [start, end] of each place, in order. */
  const placesOf = (f, piece) => {
    if (f.keys) return f.keys.flatMap((k) => piece.figures.get(k) ?? []).sort((a, b) => a - b).map((at) => [at, at + 1]);
    const out = [];
    for (const ids of f.ids) {
      let rare = 0, list;
      for (let i = 0; i < ids.length; i++) { const p = piece.places.get(ids[i]) ?? []; if (!list || p.length < list.length) { list = p; rare = i; } }
      for (const p of list) { const first = p - rare; if (first >= 0 && ids.every((id, i) => piece.words[first + i] === id)) out.push([piece.starts[first], piece.ends[first + ids.length - 1]]); }
    }
    return f.ids.length > 1 ? out.sort((a, b) => a[0] - b[0]) : out;
  };
  const startsOf = (spots) => { let s = starts.get(spots); if (!s) { s = spots.map(([a]) => a); starts.set(spots, s); } return s; }, starts = new WeakMap();
  const spotOf = (piece, [a, b]) => piece.hay.slice(Math.max(0, a - 60), b + 100);

  return (texts) => {
    const pieces = texts.filter((t) => t.text).map(read), hits = new Map();
    // Many rows share a city: its places are looked up once.
    const shared = pieces.map(() => new Map());
    for (const item of items) {
      let best;
      const take = (h) => { if (!best || Number(h.level === 'whole') > Number(best.level === 'whole') || (h.level === best.level && h.found > best.found)) best = h; };
      const everywhere = new Set();
      let first;
      for (const [n, piece] of pieces.entries()) {
        const at = (f) => { let p = shared[n].get(f.key); if (!p) { p = placesOf(f, piece); if (p.length > 200) shared[n].set(f.key, p); } if (p.length) everywhere.add(f); return p; };
        if (item.alone) { const [p] = at(item.facts[0]); if (p) take({ level: 'whole', found: 1, of: 1, where: piece.where, spot: spotOf(piece, p) }); continue; }
        for (const anchor of item.anchors) {
          const spots = at(anchor), others = item.facts.filter((f) => f !== anchor);
          if (!spots.length) continue;
          first ??= [piece, spots[0]];
          const base = anchor.brief ? CLOSE : item.near, reach = base + Math.min(2_000, item.facts.reduce((n, f) => n + (f.length ?? 0), 0));
          const lists = others.map((f) => [f, at(f).map(([a]) => a)]);
          // A name that stands there a thousand times: then only the places near something else of its row.
          let places = spots;
          if (spots.length > 200 && lists.reduce((n, [, l]) => n + l.length, 0) < spots.length / 20) {
            const starts = startsOf(spots), close = new Set();
            for (const [, l] of lists) for (const p of l) for (let n = 0, i = from(starts, p); n < 150; n++) { if (i + n < starts.length) close.add(i + n); if (i - 1 - n >= 0) close.add(i - 1 - n); }
            places = [...close].map((i) => spots[i]);
          }
          for (const [a, b] of places) {
            const near = lists.filter(([, l]) => { for (let i = from(l, a - reach); i < l.length && l[i] < b + reach; i++) if (l[i] < a || l[i] >= b) return true; return false; }).map(([f]) => f), all = near.length === others.length;
            if (all || (!item.onlyWhole && near.some((f) => (f.kind === 'number' || f.kind === 'figure') && item.strong.has(f)))) {
              // One number of two digits beside a name can be chance.
              const sure = all && (item.says >= 3 || others.some((f) => f.kind !== 'number' && f.kind !== 'tiny'));
              take({ level: sure && !item.second ? 'whole' : 'part', found: near.length + 1, of: item.facts.length, where: piece.where, spot: spotOf(piece, [a, b]) });
            }
            if (best?.level === 'whole') break;
          }
          if (best?.level === 'whole') break;
        }
        for (const f of item.facts) if (!best && f.kind === 'text' && f.length >= PROSE && item.strong.has(f)) { const [p] = at(f); if (p) take({ level: 'part', found: 1, of: item.facts.length, where: piece.where, spot: spotOf(piece, p) }); }
        // For what stands far apart: whatever of this row is anywhere on the page.
        if (best?.level === 'whole') break;
      }
      if (!best && first && item.tells >= 3) {
        for (const piece of pieces) for (const f of item.facts) if (!everywhere.has(f) && placesOf(f, piece).length) everywhere.add(f);
        if (item.facts.every((f) => everywhere.has(f))) best = { level: 'apart', found: item.facts.length, of: item.facts.length, where: first[0].where, spot: spotOf(...first) };
      }
      if (best) hits.set(item, best);
    }
    return hits;
  };
}
/** The words of a name or an address, to see whether one stands in the other. */
export const wordy = (s) => wordsOf(s).join(' ');
