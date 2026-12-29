// When AWS is busy (429) the call is retried, then a backup provider answers. Visitors who come through the website are counted one by one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { callLLM, allow } from '../api/_llm.js';

const KEYS = ['AI_MOCK', 'AWS_BEARER_TOKEN_BEDROCK', 'BEDROCK_AWS_SESSION_TOKEN', 'BEDROCK_REGION', 'OPENROUTER_API_KEY', 'OPENROUTER_MODEL', 'GEMINI_API_KEY', 'GEMINI_MODEL'];
function fake(t, { busy, backup }) {
  const keep = { ...process.env }, realFetch = globalThis.fetch, realWarn = console.warn, seen = { bedrock: 0, backup: 0, body: null };
  t.after(() => { process.env = keep; globalThis.fetch = realFetch; console.warn = realWarn; });
  for (const k of KEYS) delete process.env[k];
  Object.assign(process.env, { BEDROCK_AWS_ACCESS_KEY_ID: 'test-only', BEDROCK_AWS_SECRET_ACCESS_KEY: 'test-only', BEDROCK_MODEL_ID: 'global.anthropic.claude-sonnet-4-6', ...(backup ? { OPENROUTER_API_KEY: 'test-only' } : {}) });
  console.warn = () => {};
  globalThis.fetch = async (url, init) => {
    if (String(url?.url || url).includes('openrouter.ai')) { seen.backup++; return Response.json({ choices: [{ message: { content: '{"from":"backup"}' } }] }); }
    seen.bedrock++; seen.body = JSON.parse(init.body);
    return seen.bedrock <= busy ? Response.json({ message: 'Too many tokens' }, { status: 429 })
      : Response.json({ id: 'm', type: 'message', role: 'assistant', model: 'x', stop_reason: 'end_turn', content: [{ type: 'text', text: '{"from":"claude"}' }], usage: { input_tokens: 1, output_tokens: 1 } });
  };
  return seen;
}
const ask = { system: 's', user: 'u', maxTokens: 900 };

test('a short busy spell is retried and Claude still answers', async (t) => {
  const seen = fake(t, { busy: 1, backup: true }); const out = await callLLM(ask);
  assert.equal(out.provider, 'Claude'); assert.equal(seen.bedrock, 2); assert.equal(seen.backup, 0);
  assert.equal(seen.body.max_tokens, 1500);
});
test('when AWS stays busy the backup answers', async (t) => {
  const seen = fake(t, { busy: 99, backup: true }); const out = await callLLM(ask);
  assert.equal(out.provider, 'OpenRouter'); assert.equal(seen.bedrock, 2); assert.equal(seen.backup, 1);
});
test('with no backup it tries three times, then says why', async (t) => {
  const seen = fake(t, { busy: 99, backup: false });
  await assert.rejects(callLLM(ask), (e) => e.details[0] === 'bedrock:429_throttled'); assert.equal(seen.bedrock, 3);
});
test('website visitors have their own limit, and one address is still capped', () => {
  const req = (code, ip = '203.0.113.9') => ({ headers: { 'x-forwarded-for': ip, ...(code ? { 'x-pixel-visitor': code } : {}) }, socket: {} });
  const code = (n) => n.toString(16).padStart(32, '0');
  for (let i = 0; i < 30; i++) assert.equal(allow(req(code(1))), true);
  assert.equal(allow(req(code(1))), false); assert.equal(allow(req(code(2))), true);
  let passed = 31; for (let n = 3; n < 400; n++) if (allow(req(code(n)))) passed++;
  assert.equal(passed, 200);
  for (let i = 0; i < 30; i++) assert.equal(allow(req('not-a-code', '203.0.113.10')), true);
  assert.equal(allow(req('another', '203.0.113.10')), false);
});
