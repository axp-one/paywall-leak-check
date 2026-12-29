// A website for the tests, on this computer only. `pages`: path → a page's HTML, or { status, type, body, headers, wait }.
import { createServer } from 'node:http';

export async function site(pages, { plain = false } = {}) {
  const asked = [];
  const server = createServer(async (q, r) => {
    asked.push(q.url);
    const url = new URL(q.url, 'http://x');
    let p = pages[q.url] ?? pages[url.pathname];
    if (typeof p === 'function') p = p(url, asked.filter((a) => a === q.url).length);
    if (p === undefined) p = { status: 404, body: 'Not here' };
    if (typeof p === 'string') p = { body: p };
    if (p.wait) await new Promise((ok) => setTimeout(ok, p.wait));
    const body = p.type || plain || typeof p.body !== 'string' ? p.body : `<!doctype html><title>t</title>${FILLER}${p.body}`;
    r.writeHead(p.status ?? 200, { 'content-type': p.type ?? 'text/html; charset=utf-8', ...p.headers }).end(body);
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const { port } = server.address();
  return { asked, at: `http://127.0.0.1:${port}`, other: `http://localhost:${port}`, close: () => { server.closeAllConnections(); server.close(); } };
}
const FILLER = `<p>${'Background about hosting markets and general trends in the sector. '.repeat(6)}</p>`;
