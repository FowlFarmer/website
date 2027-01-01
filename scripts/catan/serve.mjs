// Local server for /catan with online play: node scripts/catan/serve.mjs [port]
// Needs MONGODB_URI, MONGODB_DB, PRIVATE_PASSPHRASE and CATAN_PLAYER_PASSWORD in the environment.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { POST } from '../../api/catan.mjs';

const root = new URL('../../public', import.meta.url).pathname;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript' };
createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  if (path === '/api/catan' && req.method === 'POST') {
    const chunks = []; for await (const c of req) chunks.push(c);
    const r = await POST(new Request('http://x/api/catan', { method: 'POST', body: Buffer.concat(chunks), headers: { 'x-real-ip': req.headers['x-real-ip'] || 'local' } }));
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(await r.text()); return;
  }
  const file = join(root, normalize(path === '/catan' || path === '/catan/' ? '/catan/index.html' : path));
  try { const body = await readFile(file); res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(body); } catch { res.writeHead(404); res.end(); }
}).listen(+process.argv[2] || 5300);
