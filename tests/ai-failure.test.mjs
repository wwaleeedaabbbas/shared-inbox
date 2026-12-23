// When every AI provider fails, the page must get a 502 with reason codes, not a crashed function.
import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/ai.js';

test('a failed AI call answers 502 with reason codes', async (t) => {
  const keep = { ...process.env }; const realFetch = globalThis.fetch; const realWarn = console.warn;
  t.after(() => { process.env = keep; globalThis.fetch = realFetch; console.warn = realWarn; });
  for (const k of ['AI_MOCK', 'AWS_BEARER_TOKEN_BEDROCK', 'BEDROCK_AWS_ACCESS_KEY_ID', 'OPENROUTER_API_KEY']) delete process.env[k];
  process.env.GEMINI_API_KEY = 'test-only';
  globalThis.fetch = async () => new Response('{}', { status: 500 });
  console.warn = () => {};
  const res = { setHeader() {}, end(body) { this.body = JSON.parse(body); } };
  await handler({ method: 'POST', headers: {}, socket: {}, body: {"task": "triage", "email": {"from": "Sam", "subject": "Leak", "messages": [{"dir": "in", "from": "Sam", "text": "There is a leak."}]}, "categories": [{"id": "maintenance", "label": "Maintenance", "keywords": ["leak"]}], "agent": "Aisha"} }, res);
  assert.equal(res.statusCode, 502);
  assert.deepEqual(res.body.why, ['bedrock:no_bedrock_key', 'openrouter:no_openrouter_key', 'gemini:gemini_500']);
});
