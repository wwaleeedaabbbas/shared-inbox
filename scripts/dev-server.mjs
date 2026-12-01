// Tiny static server for local preview. Vercel serves the same files without it.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../public/', import.meta.url));
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const allowed = new Set(['/index.html', '/app.js', '/engine.js', '/styles.css', '/pixel-p.svg', '/pixel-sora.woff2']);
const port = Number(process.env.PORT) || 5180;

createServer(async (req, res) => {
  let path = normalize(new URL(req.url, 'http://x').pathname);
  if (path === '/' || path === '\\') path = '/index.html';
  path = path.replace(/\\/g, '/');
  if (!allowed.has(path)) { res.writeHead(404); return res.end('Not found'); }
  try {
    const body = await readFile(join(root, path));
    res.writeHead(200, { 'content-type': types[extname(path)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  } catch { res.writeHead(404); res.end('Not found'); }
}).listen(port, '127.0.0.1', () => console.log(`Shared inbox copilot demo: http://127.0.0.1:${port}`));
