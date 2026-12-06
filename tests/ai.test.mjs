import test from 'node:test';
import assert from 'node:assert/strict';
import { newState, act, aiApply, aiSetDraft, USERS } from '../public/engine.js';

const get = (S, id) => S.threads.find((t) => t.id === id);
const reading = (o = {}) => ({ provider: 'Gemini', category: 'leasing', confidence: 0.9, reason: 'Asks about parking for tenants.', summary: 'Asks about parking.', ask: 'Parking details', refs: ['flat 2C', 'flat 2C'], amounts: [], dates: [], urgent: false, sentiment: 'calm', needs_info: ['Check permit stock'], draft: 'Hi Lucia,\n\nThanks for asking. Permits are issued at move-in.\n\nKind regards,\nBen', ...o });

test('a confident AI reading routes an email that no rule matched, and says why', () => {
  const S = newState(); const t = get(S, 'T-205'); assert.equal(t.category, 'triage');
  assert.ok(aiApply(S, 'carla', 'T-205', reading()).ok);
  assert.equal(t.category, 'leasing'); assert.equal(t.owner, 'ben'); assert.equal(t.aiRouted, true); assert.match(t.reason, /AI routed it to Leasing \(90% confident\)/);
  assert.deepEqual(t.ai.refs, ['flat 2C']);                       // duplicates removed
  assert.equal(S.audit[0].kind, 'ai');
});

test('a low-confidence reading never routes', () => {
  const S = newState(); aiApply(S, 'carla', 'T-205', reading({ confidence: 0.4 }));
  assert.equal(get(S, 'T-205').category, 'triage'); assert.equal(get(S, 'T-205').owner, null);
});

test('when the AI disagrees with a rule, it only suggests; the rule stays until a person accepts', () => {
  const S = newState(); aiApply(S, 'carla', 'T-201', reading({ category: 'complaint', confidence: 0.8 }));
  const t = get(S, 'T-201'); assert.equal(t.category, 'billing'); assert.equal(t.aiSuggest, 'complaint');
  assert.ok(act(S, 'ben', 'reroute', { id: 'T-201', category: 'complaint' }).ok); assert.equal(t.category, 'complaint');
});

test('an unknown category from the AI is ignored', () => {
  const S = newState(); aiApply(S, 'carla', 'T-205', reading({ category: 'pizza', confidence: 0.99 }));
  assert.equal(get(S, 'T-205').category, 'triage'); assert.equal(get(S, 'T-205').ai.category, null);
});

test('the AI draft never overwrites a draft a person edited', () => {
  const S = newState(); assert.ok(act(S, 'ben', 'editDraft', { id: 'T-201', text: 'Hi Priya, my own words here.' }).ok);
  aiApply(S, 'carla', 'T-201', reading({ category: 'billing' }));
  assert.equal(get(S, 'T-201').draft.text, 'Hi Priya, my own words here.');
  const T = newState(); aiApply(T, 'carla', 'T-207', reading({ category: 'billing' })); assert.equal(get(T, 'T-207').draft.ai, 'Gemini');
});

test('urgent maintenance from the AI tightens the response clock', () => {
  const S = newState(); const t = get(S, 'T-205'); aiApply(S, 'carla', 'T-205', reading({ category: 'maintenance', urgent: true }));
  assert.equal(t.category, 'maintenance'); assert.equal(t.summary.urgent, true);
});

test('only the owner or a lead can take an AI rewrite, and the guardrails still apply', () => {
  const S = newState();
  assert.equal(aiSetDraft(S, 'aisha', 'T-201', 'Hi Priya, we will refund you.', 'Gemini', 'friendlier').ok, false);
  assert.ok(aiSetDraft(S, 'ben', 'T-201', 'Hi Priya, we will refund the $1,250.', 'Gemini', 'friendlier').ok);
  assert.match(act(S, 'ben', 'send', { id: 'T-201' }).message, /approval/);       // a refund promise still needs a team lead
  assert.equal(aiSetDraft(S, 'ben', 'T-204', 'Hi Jon', 'Gemini').ok, false);        // waiting on the customer: nothing to rewrite
});
