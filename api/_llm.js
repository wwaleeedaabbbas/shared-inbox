// Shared AI caller for the demo: Gemini first, OpenRouter as the fallback. Keys live only in Vercel environment variables:
//   GEMINI_API_KEY      (Google AI Studio key)          GEMINI_MODEL      optional, default: gemini-flash-latest
//   OPENROUTER_API_KEY  (openrouter.ai key)             OPENROUTER_MODEL  optional, default: openrouter/free
// Nothing here logs prompts or answers.

const GEMINI_URL = (m) => `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`;
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const TIMEOUT_MS = 22000;

export const providers = () => process.env.AI_MOCK === '1' ? { gemini: true, openrouter: false, mock: true } : ({ gemini: Boolean(process.env.GEMINI_API_KEY), openrouter: Boolean(process.env.OPENROUTER_API_KEY) });

async function timed(url, init) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try { return await fetch(url, { ...init, signal: ctl.signal }); } finally { clearTimeout(t); }
}

async function gemini({ system, user, json, maxTokens, temperature }) {
  const key = process.env.GEMINI_API_KEY; if (!key) throw new Error('no_gemini_key');
  const models = [process.env.GEMINI_MODEL, 'gemini-flash-latest', 'gemini-2.5-flash'].filter(Boolean);
  let last = 'gemini_failed';
  for (const model of [...new Set(models)]) {
    const r = await timed(GEMINI_URL(model), {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { temperature, maxOutputTokens: maxTokens, ...(json ? { responseMimeType: 'application/json' } : {}) },
      }),
    });
    if (r.status === 404 || r.status === 400) { last = `gemini_${r.status}`; continue; }       // model name not available: try the next one
    if (!r.ok) throw new Error(`gemini_${r.status}`);
    const data = await r.json(); const parts = data?.candidates?.[0]?.content?.parts || [];
    const text = parts.map((p) => p.text || '').join('').trim();
    if (!text) throw new Error('gemini_empty');
    return { text, provider: 'Gemini', model };
  }
  throw new Error(last);
}

async function openrouter({ system, user, json, maxTokens, temperature, referer }) {
  const key = process.env.OPENROUTER_API_KEY; if (!key) throw new Error('no_openrouter_key');
  const model = process.env.OPENROUTER_MODEL || 'openrouter/free';
  const r = await timed(OPENROUTER_URL, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}`, 'HTTP-Referer': referer || 'https://pixelaisolutions.com', 'X-Title': 'Pixel AI Solutions demo' },
    body: JSON.stringify({ model, temperature, max_tokens: maxTokens, messages: [{ role: 'system', content: system + (json ? '\nReturn only one JSON object, with no other text.' : '') }, { role: 'user', content: user }] }),
  });
  if (!r.ok) throw new Error(`openrouter_${r.status}`);
  const data = await r.json(); const text = String(data?.choices?.[0]?.message?.content || '').trim();
  if (!text) throw new Error('openrouter_empty');
  return { text, provider: 'OpenRouter', model: data?.model || model };
}

export async function callLLM(opts) {
  const o = { json: true, maxTokens: 900, temperature: 0.2, ...opts }; const errors = [];
  if (process.env.AI_MOCK === '1' && typeof o.mock === 'function') { await new Promise((r) => setTimeout(r, 900)); return { text: JSON.stringify(o.mock()), provider: 'Gemini (mock)', model: 'mock' }; }   // local testing only
  for (const fn of [gemini, openrouter]) {
    try { return await fn(o); } catch (e) { errors.push(String(e.message || e)); }
  }
  const err = new Error('all_providers_failed'); err.details = errors; throw err;
}

export function parseJSON(text) {
  let t = String(text).trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const a = t.indexOf('{'), b = t.lastIndexOf('}'); if (a < 0 || b < a) throw new Error('no_json');
  return JSON.parse(t.slice(a, b + 1));
}

// ---- best-effort abuse limits (per server instance)
const hits = new Map(); let day = '', dayCount = 0;
export function allow(ip, perTen = 30, perDay = 800) {
  const now = Date.now(), d = new Date().toISOString().slice(0, 10);
  if (d !== day) { day = d; dayCount = 0; }
  if (dayCount >= perDay) return false;
  const list = (hits.get(ip) || []).filter((t) => now - t < 600000);
  if (list.length >= perTen) { hits.set(ip, list); return false; }
  list.push(now); hits.set(ip, list); dayCount++;
  if (hits.size > 5000) hits.clear();
  return true;
}

export async function readBody(req, limit = 70000) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  let raw = '';
  for await (const c of req) { raw += c; if (raw.length > limit) throw new Error('too_large'); }
  return JSON.parse(raw || '{}');
}

export function send(res, code, obj) {
  res.statusCode = code; res.setHeader('content-type', 'application/json; charset=utf-8'); res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(obj));
}

export const clip = (s, n) => String(s ?? '').replace(/\u0000/g, '').slice(0, n);
export const clientIp = (req) => String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'local').split(',')[0].trim();

export function sameOrigin(req) {
  const origin = req.headers.origin; if (!origin) return true;
  try { const o = new URL(origin); return o.host === req.headers.host || /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(o.host); } catch { return false; }
}
