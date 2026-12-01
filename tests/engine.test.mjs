import test from 'node:test';
import assert from 'node:assert/strict';
import { newState, act, route, summarise, customerDeadline, deadlineState, checkDraft, flagged, inbox, filterCounts, viewers, history, auditFor, USERS, SCENARIOS, runStep, NOW0 } from '../public/engine.js';

const ok = (r) => { assert.ok(r.ok, r.reason); return r; };
const no = (r, re) => { assert.equal(r.ok, false); if (re) assert.match(r.reason, re); return r; };
const get = (S, id) => S.threads.find((t) => t.id === id);
const mail = (S, over = {}, as = 'aisha') => act(S, as, 'receive', { from: 'Sara Whitfield', subject: 'No heating, flat 2C', body: 'The boiler in flat 2C stopped working last night and there is no heating. Please send someone as soon as you can.', ...over });

test('routing picks the best rule and says why', () => {
  const S = newState();
  const r = route(S, 'Leak in kitchen', 'Water is leaking and the boiler is broken');
  assert.equal(r.category, 'maintenance'); assert.equal(r.owner, 'aisha'); assert.match(r.reason, /"leak"/);
  assert.equal(route(S, 'Charged twice', 'My invoice shows a payment taken twice').category, 'billing');
  assert.equal(route(S, 'Unacceptable', 'I will call a solicitor about the broken lock').category, 'complaint');
  const t = route(S, 'Hello', 'Is there a bike shed?'); assert.equal(t.category, 'triage'); assert.equal(t.owner, null); assert.match(t.reason, /No routing rule/);
});

test('automated mail is filtered, not deleted, and can be restored', () => {
  const S = newState(); const t = get(S, 'T-206');
  assert.equal(t.status, 'filtered'); assert.equal(t.owner, null);
  assert.equal(inbox(S, USERS.aisha, 'filtered').length, 1); assert.ok(!inbox(S, USERS.aisha, 'open').includes(t));
  ok(act(S, 'aisha', 'restore', { id: 'T-206' })); assert.equal(t.status, 'open'); assert.equal(t.category, 'triage');
  no(act(S, 'aisha', 'restore', { id: 'T-206' }), /not filtered/);
});

test('summaries pull out the ask, references, amounts, unit and tone', () => {
  const s = summarise('Charged twice', 'Hi, I was charged $1,250 twice for rent (INV-4471) in flat 4B. Please fix this by Friday. This is unacceptable.', NOW0);
  assert.deepEqual(s.refs, ['INV-4471']); assert.deepEqual(s.amounts, ['$1,250']); assert.equal(s.unit, 'flat 4B'); assert.equal(s.upset, true);
  assert.equal(s.deadline.text, 'Fri 4 Dec');
  assert.equal(summarise('Hi', 'Just saying thanks for the help.', NOW0).urgent, false);
});

test('customer deadlines in plain words', () => {
  assert.equal(customerDeadline('please reply within 3 days', NOW0).at, NOW0 + 3 * 1440);
  assert.equal(customerDeadline('I need it within 2 hours', NOW0).at, NOW0 + 120);
  assert.equal(customerDeadline('can you do this by Thursday', NOW0).text, 'Thu 3 Dec');
  assert.match(customerDeadline('need it tomorrow', NOW0).text, /Wed/);
  assert.equal(customerDeadline('no rush at all', NOW0), null);
});

test('response clocks: overdue, at risk, and fine, from the category target', () => {
  const S = newState();
  assert.equal(deadlineState(S, get(S, 'T-207')).state, 'overdue');
  assert.equal(deadlineState(S, get(S, 'T-203')).state, 'atrisk'); assert.equal(deadlineState(S, get(S, 'T-203')).left, 30);
  assert.equal(deadlineState(S, get(S, 'T-202')).state, 'atrisk');
  assert.equal(deadlineState(S, get(S, 'T-201')).state, 'ok');
  assert.equal(deadlineState(S, get(S, 'T-204')), null);
  assert.deepEqual(flagged(S).map((x) => x.t.id), ['T-207', 'T-203', 'T-202']);
  assert.equal(inbox(S, USERS.carla, 'open')[0].id, 'T-207');
});

test('skipping ahead moves threads from at risk to overdue', () => {
  const S = newState(); no(act(S, 'carla', 'advance', { hours: 0 }), /1 to 24/);
  ok(act(S, 'carla', 'advance', { hours: 1 }));
  assert.equal(deadlineState(S, get(S, 'T-203')).state, 'overdue');
  assert.equal(S.audit[0].kind, 'clock');
});

test('a new email is routed, summarised, given a deadline and a draft', () => {
  const S = newState(); const r = ok(mail(S)); const t = get(S, r.id);
  assert.equal(r.id, 'T-208');
  assert.equal(t.category, 'maintenance'); assert.equal(t.owner, 'aisha'); assert.equal(t.summary.urgent, true);
  assert.equal(deadlineState(S, t).left, 240); assert.match(t.draft.text, /^Hi Sara,/); assert.match(t.draft.text, /within 2 hours/);
  assert.equal(S.threads[0].id, r.id);
  no(mail(S, { from: 'x' }), /name/); no(mail(S, { subject: 'a' }), /subject/); no(mail(S, { body: 'short' }), /Write the email/);
});

test('drafts: gaps must be filled, and risky wording needs a team lead', () => {
  assert.deepEqual(checkDraft('Hi [add date] and [confirm amount]').placeholders, ['[add date]', '[confirm amount]']);
  assert.deepEqual(checkDraft('We guarantee a Refund').risky, ['guarantee', 'refund']);
  const S = newState();
  ok(act(S, 'ben', 'claim', { id: 'T-205' }));
  no(act(S, 'ben', 'send', { id: 'T-205' }), /Fill in \[add date\]/);
  ok(act(S, 'ben', 'editDraft', { id: 'T-205', text: 'Hi Lucia, permits are issued at move-in. I will confirm by Thursday.' }));
  ok(act(S, 'ben', 'send', { id: 'T-205' })); assert.equal(get(S, 'T-205').status, 'waiting'); assert.equal(get(S, 'T-205').messages.at(-1).dir, 'out');
});

test('a refund promise goes to a team lead for approval; a lead can approve or send back with a reason', () => {
  const S = newState();
  ok(act(S, 'ben', 'editDraft', { id: 'T-201', text: 'Hi Priya, we will refund the $1,250 by Friday.' }));
  const r = ok(act(S, 'ben', 'send', { id: 'T-201' })); assert.match(r.message, /approval/); assert.equal(get(S, 'T-201').status, 'approval');
  no(act(S, 'ben', 'approve', { id: 'T-201', decision: 'approve' }), /Only a team lead/);
  no(act(S, 'carla', 'approve', { id: 'T-201', decision: 'reject', reason: 'no' }), /reason/);
  ok(act(S, 'carla', 'approve', { id: 'T-201', decision: 'reject', reason: 'Check the ledger first.' }));
  assert.equal(get(S, 'T-201').status, 'open'); assert.match(get(S, 'T-201').note, /Carla: Check/);
  ok(act(S, 'ben', 'send', { id: 'T-201' })); ok(act(S, 'carla', 'approve', { id: 'T-201', decision: 'approve' }));
  assert.equal(get(S, 'T-201').status, 'waiting'); assert.equal(get(S, 'T-201').messages.at(-1).from, 'Carla Jensen');
});

test('complaints always need a lead for agents; a lead can send directly', () => {
  const S = newState(); ok(act(S, 'carla', 'assign', { id: 'T-203', to: 'aisha' }));
  ok(act(S, 'aisha', 'editDraft', { id: 'T-203', text: 'Hi Grace, I am sorry. A team lead will reply tomorrow.' }));
  assert.match(ok(act(S, 'aisha', 'send', { id: 'T-203' })).message, /Complaints always/);
  const T = newState();
  ok(act(T, 'carla', 'editDraft', { id: 'T-203', text: 'Hi Grace, I am sorry. I will reply with a plan tomorrow.' }));
  ok(act(T, 'carla', 'send', { id: 'T-203' })); assert.equal(get(T, 'T-203').status, 'waiting'); assert.equal(deadlineState(T, get(T, 'T-203')), null);
});

test('one owner per thread: others cannot take, edit, send or resolve; leads can', () => {
  const S = newState();
  no(act(S, 'aisha', 'send', { id: 'T-201' }), /belongs to Ben/);
  no(act(S, 'aisha', 'editDraft', { id: 'T-201', text: 'Hi Priya, thanks for writing in.' }), /belongs to Ben/);
  no(act(S, 'aisha', 'claim', { id: 'T-201' }), /belongs to Ben/);
  no(act(S, 'aisha', 'resolve', { id: 'T-201' }), /belongs to Ben/);
  assert.equal(S.audit[0].kind, 'blocked');
  no(act(S, 'aisha', 'assign', { id: 'T-205', to: 'aisha' }), /Only a team lead/);
  ok(act(S, 'carla', 'assign', { id: 'T-201', to: 'aisha' })); assert.equal(get(S, 'T-201').owner, 'aisha');
  ok(act(S, 'ben', 'claim', { id: 'T-205' })); no(act(S, 'ben', 'claim', { id: 'T-205' }), /already yours/);
});

test('opening a thread warns when a teammate has it open', () => {
  const S = newState();
  assert.deepEqual(viewers(S, 'T-202', 'aisha'), ['Ben']);
  assert.match(ok(act(S, 'aisha', 'open', { id: 'T-202' })).warning, /Ben has this thread open/);
  assert.match(ok(act(S, 'ben', 'open', { id: 'T-202' })).warning, /Aisha has this thread open/);
  ok(act(S, 'carla', 'advance', { hours: 1 })); assert.deepEqual(viewers(S, 'T-202', 'carla'), []);
});

test('correcting a category is recorded and re-drafts', () => {
  const S = newState(); ok(act(S, 'ben', 'claim', { id: 'T-205' }));
  no(act(S, 'aisha', 'reroute', { id: 'T-205', category: 'leasing' }), /belongs to Ben/);
  no(act(S, 'ben', 'reroute', { id: 'T-205', category: 'triage' }), /different category/);
  ok(act(S, 'ben', 'reroute', { id: 'T-205', category: 'leasing' })); assert.equal(get(S, 'T-205').corrected, true);
  assert.match(get(S, 'T-205').draft.text, /Viewings run/);
  ok(act(S, 'ben', 'reroute', { id: 'T-205', category: 'automated' })); assert.equal(get(S, 'T-205').status, 'filtered');
});

test('a customer reply reopens the thread and restarts its clock', () => {
  const S = newState(); ok(act(S, 'carla', 'advance', { hours: 5 }));
  ok(act(S, 'ben', 'customerReply', { id: 'T-204', text: 'Thursday morning works, thanks. Please confirm the address by tomorrow.' }));
  const t = get(S, 'T-204'); assert.equal(t.status, 'open'); assert.equal(t.messages.length, 3); assert.equal(deadlineState(S, t).state, 'ok');
  no(act(S, 'ben', 'customerReply', { id: 'T-204', text: 'x' }), /5 to 600/); no(act(S, 'ben', 'customerReply', { id: 'T-206', text: 'Hello again!' }), /Restore/);
});

test('resolving needs a sent reply', () => {
  const S = newState(); no(act(S, 'ben', 'resolve', { id: 'T-207' }), /Send a reply/);
  ok(act(S, 'ben', 'resolve', { id: 'T-204' })); assert.equal(get(S, 'T-204').status, 'resolved');
});

test('only a team lead edits routing rules; they apply to new email only', () => {
  const S = newState();
  no(act(S, 'aisha', 'rules', { category: 'leasing', keyword: 'parking' }), /Only a team lead/);
  no(act(S, 'carla', 'rules', { category: 'leasing', keyword: 'x' }), /3 to 20/);
  no(act(S, 'carla', 'rules', { category: 'leasing', keyword: 'leak' }), /already in the Maintenance rule/);
  no(act(S, 'carla', 'rules', { category: 'triage', keyword: 'parking' }), /Choose a category/);
  ok(act(S, 'carla', 'rules', { category: 'leasing', keyword: 'parking' }));
  assert.equal(route(S, 'Parking', 'Do tenants get parking?').category, 'leasing'); assert.equal(get(S, 'T-205').category, 'triage');
  ok(act(S, 'carla', 'rules', { category: 'leasing', keyword: 'parking', op: 'remove' })); assert.equal(route(S, 'Parking', 'Do tenants get parking?').category, 'triage');
  no(act(S, 'carla', 'rules', { category: 'leasing', keyword: 'parking', op: 'remove' }), /not in the rule/);
});

test('views and counts; history shows earlier contacts; audit is role-scoped', () => {
  const S = newState();
  assert.equal(filterCounts(S, USERS.ben).unassigned, 1); assert.equal(filterCounts(S, USERS.ben).mine, 2);
  ok(mail(S, { from: 'Priya Menon', email: 'priya.menon@example.test' }));
  assert.equal(history(S, S.threads[0]).length, 1);
  ok(act(S, 'ben', 'claim', { id: 'T-205' }));
  assert.ok(auditFor(S, USERS.carla).length > auditFor(S, USERS.aisha).length);
  assert.ok(auditFor(S, USERS.aisha).every((e) => e.userId === 'aisha'));
});

test('typed markup stays text', () => {
  const S = newState(); const r = ok(mail(S, { from: '<b>Sara</b>', subject: '<img src=x> heating', body: 'No heating, the <script>x</script> boiler is broken in flat 2C.' }));
  assert.equal(get(S, r.id).fromName, '<b>Sara</b>');
});

test('every guided walk-through runs and ends as described', () => {
  const want = { route: [1, 1, 1, 1], review: [1, 0, 1, 1, 1, 1, 1], deadline: [1, 1, 1, 1], owners: [1, 0, 0, 1, 1], rules: [0, 1, 1, 1] };
  for (const sc of SCENARIOS) {
    const S = newState(); const res = sc.steps.map((st) => (st.action ? runStep(S, st).ok : true));
    assert.deepEqual(res, want[sc.id].map(Boolean), sc.id);
    if (sc.id === 'route') { assert.equal(S.threads.find((t) => t.fromName === 'Sara Whitfield').owner, 'aisha'); const h = S.threads.find((t) => t.fromName === 'Hannah Lee'); assert.equal(h.category, 'triage'); assert.equal(h.owner, 'ben'); }
    if (sc.id === 'review') { assert.equal(get(S, 'T-205').status, 'waiting'); assert.equal(get(S, 'T-201').status, 'waiting'); }
    if (sc.id === 'deadline') assert.equal(get(S, 'T-203').status, 'waiting');
    if (sc.id === 'owners') { assert.equal(get(S, 'T-205').category, 'leasing'); assert.equal(get(S, 'T-205').owner, 'ben'); }
    if (sc.id === 'rules') { assert.equal(S.threads.find((t) => t.fromName === 'Hannah Lee').category, 'leasing'); assert.equal(get(S, 'T-204').status, 'open'); }
  }
});
