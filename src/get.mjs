// Asks the site, as anybody could: no login, no cookies. Never asks a host that isn't on the list.
import { gunzipSync } from 'node:zlib';

const MOST = 20_000_000;
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** `hosts`: where we may ask. Gives { status, type, body, url }. Status 0: it leads to another host, named in `to`. */
export const getter = ({ hosts, ms = 20_000, pause = wait }) => async function get(address, again = true) {
  const signal = AbortSignal.timeout(ms);
  for (let url = address, hops = 0; hops < 6; hops++) {
    if (!hosts.has(new URL(url).host)) return { status: 0, type: '', body: '', url, to: new URL(url).host };
    const r = await fetch(url, { redirect: 'manual', signal, headers: { 'user-agent': 'leak-check/1 (run by the owner of this site)', accept: 'text/html,*/*' } });
    const to = r.headers.get('location');
    if (r.status >= 300 && r.status < 400 && to && URL.canParse(to, url)) { await r.body?.cancel(); url = new URL(to, url).href; continue; }
    if (r.status === 429 && again) {
      await r.body?.cancel();
      const asked = Number(r.headers.get('retry-after'));
      await pause(1000 * Math.min(30, asked > 0 ? asked : 5));
      return get(address, false);
    }
    const type = (r.headers.get('content-type') ?? '').toLowerCase();
    // A wall against programs can come with any number. Behind it nobody has looked.
    if (r.headers.get('cf-mitigated')) { await r.body?.cancel(); return { status: 403, type, body: '', url }; }
    const parts = [];
    let size = 0;
    for await (const part of r.body ?? []) {
      size += part.length;
      if (size > MOST) throw new Error(`larger than ${MOST / 1_000_000} MB`);
      parts.push(part);
    }
    let bytes = Buffer.concat(parts);
    if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = gunzipSync(bytes, { maxOutputLength: MOST });
    const body = decode(bytes, type);
    return { status: r.status, type, body, url, binary: isBinary(body) };
  }
  throw new Error('it sends us round in circles');
};

/** Whether this is no text at all, whatever its type says. */
const isBinary = (s) => { const head = s.slice(0, 4_000), odd = head.match(/[\0-\x08\x0e-\x1a\ufffd]/g)?.length ?? 0; return head.includes('\0') || odd > head.length / 20; };

/** Text from bytes: what a mark at the start says, then the header, then the page itself, then UTF-8. */
export function decode(bytes, type = '') {
  const mark = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 'utf-8' : undefined;
  const name = mark ?? /charset\s*=\s*["']?([\w-]+)/i.exec(type)?.[1] ?? /<meta[^>]+charset\s*=\s*["']?([\w-]+)|^<\?xml[^>]+encoding=["']([\w-]+)/i.exec(bytes.subarray(0, 2048).toString('latin1'))?.slice(1).find(Boolean);
  let as;
  try { as = new TextDecoder(name ?? 'utf-8'); } catch { as = new TextDecoder(); }
  return as.decode(bytes);
}
