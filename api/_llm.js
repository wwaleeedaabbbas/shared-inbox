// Shared AI caller for the demo: Claude on AWS Bedrock first, then OpenRouter, then Gemini.
// Keys live only in Vercel environment variables:
//   AWS_BEARER_TOKEN_BEDROCK   a Bedrock API key, or BEDROCK_AWS_ACCESS_KEY_ID + BEDROCK_AWS_SECRET_ACCESS_KEY
//                              (Vercel reserves the plain AWS_ACCESS_KEY_ID names)
//   BEDROCK_REGION             optional, default: us-east-1
//   BEDROCK_MODEL_ID           optional, default: global.anthropic.claude-opus-5-6
//   BEDROCK_EFFORT             optional, default: low (these are short interactive tasks)
//   OPENROUTER_API_KEY         optional OPENROUTER_MODEL, default: openrouter/free
//   GEMINI_API_KEY             optional GEMINI_MODEL, default: gemini-flash-latest
// Nothing here logs prompts or answers.

const GEMINI_URL = (m) => `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`;
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const TIMEOUT_MS = 14000;            // each fallback
const BEDROCK_TIMEOUT_MS = 28000;    // the three together stay inside the 60s function limit

const bedrockReady = () => Boolean(process.env.AWS_BEARER_TOKEN_BEDROCK || (process.env.BEDROCK_AWS_ACCESS_KEY_ID && process.env.BEDROCK_AWS_SECRET_ACCESS_KEY));
export const providers = () => process.env.AI_MOCK === '1'
  ? { bedrock: true, openrouter: false, gemini: false, mock: true }
  : { bedrock: bedrockReady(), openrouter: Boolean(process.env.OPENROUTER_API_KEY), gemini: Boolean(process.env.GEMINI_API_KEY) };
export const hasProvider = () => { const p = providers(); return p.bedrock || p.openrouter || p.gemini; };

async function timed(url, init) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try { return await fetch(url, { ...init, signal: ctl.signal }); } finally { clearTimeout(t); }
}

// AWS answers 429 when the account's per-minute quota is used up. It is quick to say so and quick to recover,
// so wait briefly and ask again: once when another provider can take over, twice when none can.
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
export async function retryBusy(run, waits, budget = BEDROCK_TIMEOUT_MS) {
  const start = Date.now();
  for (let i = 0; ; i++) {
    try { return await run(Math.max(1000, budget - (Date.now() - start))); } catch (e) {
      if (e?.status !== 429 || i >= waits.length) throw e;
      await pause(waits[i] * (0.75 + Math.random() / 2));      // spread out, so visitors do not all retry together
    }
  }
}

async function bedrock({ system, user, json, maxTokens }) {
  if (!bedrockReady()) throw new Error('no_bedrock_key');
  const { AnthropicBedrock } = await import('@anthropic-ai/bedrock-sdk');
  const e = process.env;
  // An IAM access key wins over a Bedrock API key: some AWS organisations block API keys outright.
  const auth = e.BEDROCK_AWS_ACCESS_KEY_ID && e.BEDROCK_AWS_SECRET_ACCESS_KEY
    ? { apiKey: null, awsAccessKey: e.BEDROCK_AWS_ACCESS_KEY_ID, awsSecretKey: e.BEDROCK_AWS_SECRET_ACCESS_KEY, awsSessionToken: e.BEDROCK_AWS_SESSION_TOKEN || null }
    : { apiKey: e.AWS_BEARER_TOKEN_BEDROCK };
  const client = new AnthropicBedrock({ awsRegion: e.BEDROCK_REGION || 'us-east-1', ...auth, timeout: BEDROCK_TIMEOUT_MS, maxRetries: 0 });
  const model = e.BEDROCK_MODEL_ID || 'global.anthropic.claude-opus-5-6';
  const thinks = /claude-(opus|sonnet|haiku|fable)-5/.test(model);
  const waits = e.OPENROUTER_API_KEY || e.GEMINI_API_KEY ? [1200] : [1200, 3000];
  const m = await retryBusy((timeout) => client.messages.create({
    model,
    max_tokens: maxTokens + (thinks ? 4000 : 600),     // AWS counts all of this against the quota up front; thinking needs the extra room
    system: system + (json ? '\nReturn only one JSON object, with no other text.' : ''),
    messages: [{ role: 'user', content: user }],
    ...(thinks ? { output_config: { effort: e.BEDROCK_EFFORT || 'low' } } : {}),
  }, { timeout }), waits);
  if (m.stop_reason === 'refusal' || m.stop_reason === 'max_tokens') throw new Error(`bedrock_${m.stop_reason}`);
  const text = m.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
  if (!text) throw new Error('bedrock_empty');
  return { text, provider: 'Claude', model };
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

// A short code for why a provider failed. Fixed words only: provider error messages can carry account details.
const WHY = [[/retention/i, 'data_retention'], [/use case/i, 'use_case_form'], [/model identifier|invalid model|model.{0,20}not found/i, 'model_id'], [/inference profile|on-demand/i, 'inference_profile'], [/marketplace|subscri/i, 'marketplace'], [/not authorized|access ?denied|have access/i, 'access_denied'], [/security token|signature|api ?key|authenticat|unrecognized/i, 'bad_credentials'], [/quota|throttl|too many/i, 'throttled'], [/cannot find|module/i, 'module_missing'], [/tim(ed )?out|abort/i, 'timeout']];
function failureCode(provider, e) {
  const m = String(e?.message || e);
  if (/^(no_|bedrock_|openrouter_|gemini_|http_)[a-z0-9_]+$/.test(m)) return `${provider}:${m}`;
  return `${provider}:${[e?.status, WHY.find(([re]) => re.test(m))?.[1] || 'error'].filter(Boolean).join('_')}`;
}

export async function callLLM(opts) {
  const o = { json: true, maxTokens: 900, temperature: 0.2, ...opts }; const errors = [];
  if (process.env.AI_MOCK === '1' && typeof o.mock === 'function') { await new Promise((r) => setTimeout(r, 900)); return { text: JSON.stringify(o.mock()), provider: 'Claude (mock)', model: 'mock' }; }   // local testing only
  for (const fn of [bedrock, openrouter, gemini]) {
    try {
      const out = await fn(o);
      if (errors.length) console.warn('ai fell back to', out.provider, errors.join(' '));
      return out;
    } catch (e) { errors.push(failureCode(fn.name, e)); }
  }
  console.warn('ai providers failed', errors.join(' '));
  const err = new Error('all_providers_failed'); err.details = errors; throw err;
}

export function parseJSON(text) {
  let t = String(text).trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const a = t.indexOf('{'), b = t.lastIndexOf('}'); if (a < 0 || b < a) throw new Error('no_json');
  return JSON.parse(t.slice(a, b + 1));
}

// ---- best-effort abuse limits (per server instance)
const hits = new Map(); let day = '', dayCount = 0;
const recent = (key, now) => (hits.get(key) || []).filter((t) => now - t < 600000);
// pixelaisolutions.com passes demo requests on from one address, with a daily code for each visitor. Count by that code,
// and also cap the address itself, because anyone can send the header.
export function allow(req, perTen = 30, perAddress = 200, perDay = 800) {
  const now = Date.now(), d = new Date().toISOString().slice(0, 10), ip = clientIp(req), code = req.headers['x-pixel-visitor'];
  if (d !== day) { day = d; dayCount = 0; }
  if (dayCount >= perDay) return false;
  const limits = /^[a-f0-9]{32}$/.test(code || '') ? [[`${ip} ${code}`, perTen], [`via ${ip}`, perAddress]] : [[ip, perTen]];
  if (limits.some(([key, max]) => recent(key, now).length >= max)) return false;
  if (hits.size > 5000) hits.clear();
  for (const [key] of limits) hits.set(key, [...recent(key, now), now]);
  dayCount++;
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
