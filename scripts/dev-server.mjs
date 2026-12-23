// Local preview: serves public/ and runs api/ai.js like Vercel does. Optional keys in .env.local (git-ignored):
//   AWS_BEARER_TOKEN_BEDROCK=...   OPENROUTER_API_KEY=...   GEMINI_API_KEY=...   OPENROUTER_API_KEY=...
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = new URL('../', import.meta.url);
const envFile = fileURLToPath(new URL('.env.local', here));
if (existsSync(envFile)) for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) { const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ''); }
const { default: ai } = await import(new URL('api/ai.js', here));

const root = fileURLToPath(new URL('public/', here));
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const allowed = new Set(['/theme.css', '/shell.js', '/index.html', '/app.js', '/engine.js', '/ai-client.js', '/styles.css', '/pixel-p.svg', '/pixel-sora.woff2']);
const port = Number(process.env.PORT) || 5180;

createServer(async (req, res) => {
  let path = normalize(new URL(req.url, 'http://x').pathname).replace(/\\/g, '/');
  if (path === '/api/ai') return ai(req, res);
  if (path === '/') path = '/index.html';
  if (!allowed.has(path)) { res.writeHead(404); return res.end('Not found'); }
  try {
    const body = await readFile(join(root, path));
    res.writeHead(200, { 'content-type': types[extname(path)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  } catch { res.writeHead(404); res.end('Not found'); }
}).listen(port, '127.0.0.1', () => console.log(`Shared inbox copilot demo: http://127.0.0.1:${port}`));
