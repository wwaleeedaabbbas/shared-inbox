// Shared inbox copilot demo: pure logic, no DOM, no network.
// Routing, summaries and drafts come from fixed rules and templates. A person reviews every reply before it goes.

export const FIRM = 'Larkspur Property Services';
export const AT_RISK_MIN = 180;
export const MAX_BODY = 1200;

export const USERS = {
  aisha: { id: 'aisha', name: 'Aisha Rahman', short: 'Aisha', title: 'Support agent', type: 'agent' },
  ben: { id: 'ben', name: 'Ben Ortiz', short: 'Ben', title: 'Support agent', type: 'agent' },
  carla: { id: 'carla', name: 'Carla Jensen', short: 'Carla', title: 'Team lead', type: 'lead' },
};

// time is minutes since Mon 30 Nov 00:00; "now" starts on Tue 1 Dec at 10:00
const DAY = 1440;
export const NOW0 = DAY + 600;
const DAYS = ['Mon 30 Nov', 'Tue 1 Dec', 'Wed 2 Dec', 'Thu 3 Dec', 'Fri 4 Dec', 'Sat 5 Dec', 'Sun 6 Dec', 'Mon 7 Dec', 'Tue 8 Dec'];
const hhmm = (m) => `${String(Math.floor((m % DAY) / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const fmtT = (m) => { const d = Math.floor(m / DAY); return `${d === 1 ? 'Today' : d === 0 ? 'Yesterday' : d === 2 ? 'Tomorrow' : DAYS[d] || `Day ${d}`} ${hhmm(m)}`; };
export const fmtDur = (min) => { const a = Math.abs(min); const h = Math.floor(a / 60), m = a % 60; return h ? `${h}h ${m ? m + 'm' : ''}`.trim() : `${m}m`; };

export const CATEGORIES = {
  complaint: { label: 'Complaint', owner: 'carla', sla: 240, approval: true, keywords: ['complaint', 'unacceptable', 'furious', 'solicitor', 'ombudsman', 'disgusted', 'ridiculous'] },
  maintenance: { label: 'Maintenance', owner: 'aisha', sla: 480, urgentSla: 240, keywords: ['leak', 'repair', 'broken', 'boiler', 'heating', 'damp', 'lock', 'flood', 'mould'] },
  billing: { label: 'Billing', owner: 'ben', sla: 1440, keywords: ['invoice', 'payment', 'charged', 'charge', 'refund', 'receipt', 'bill', 'rent'] },
  leasing: { label: 'Leasing', owner: 'ben', sla: 1440, keywords: ['viewing', 'tenancy', 'lease', 'availability', 'move in', 'apply'] },
  automated: { label: 'Automated', owner: null, sla: 0, keywords: ['out of office', 'unsubscribe', 'newsletter', 'no-reply', 'automatic reply'] },
  triage: { label: 'Needs triage', owner: null, sla: 1440, keywords: [] },
};
const ORDER = ['automated', 'complaint', 'maintenance', 'billing', 'leasing'];
export const STATUS = { open: 'Open', waiting: 'Waiting on customer', approval: 'Waiting for approval', resolved: 'Resolved', filtered: 'Filtered out' };

// ---- reading an email
const sentences = (t) => t.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+/).filter(Boolean);
const URGENT = /today|asap|urgent|emergency|immediately|flood|water coming|no heating|no hot water/i;
const UPSET = /unacceptable|furious|disgust|angry|terrible|worst|ridiculous|solicitor|ombudsman|fed up/i;
const WD = { monday: 7, tuesday: 1, wednesday: 2, thursday: 3, friday: 4, saturday: 5, sunday: 6 };
export function route(S, subject, body) {
  const text = `${subject} ${body}`.toLowerCase(); let best = null;
  for (const cat of ORDER) {
    const hits = [...(S ? S.rules[cat] : CATEGORIES[cat].keywords)].filter((k) => text.includes(k));
    if (hits.length && (!best || hits.length > best.hits.length)) best = { cat, hits };
  }
  if (!best) return { category: 'triage', owner: null, matched: [], reason: 'No routing rule matched, so it waits for a person to triage it.' };
  const c = CATEGORIES[best.cat];
  return { category: best.cat, owner: c.owner, matched: best.hits, reason: best.cat === 'automated' ? `Looks automated ("${best.hits[0]}"), so it is filtered out of the queue, not deleted.` : `Matched ${c.label.toLowerCase()} rule: ${best.hits.map((h) => `"${h}"`).join(', ')}.${c.owner ? ` Default owner: ${USERS[c.owner].short}.` : ''}` };
}
export function customerDeadline(body, received) {
  const t = body.toLowerCase(); const day = Math.floor(received / DAY);
  let m;
  if ((m = t.match(/within (\d+) (hour|day)s?/))) return { at: received + Number(m[1]) * (m[2] === 'hour' ? 60 : DAY), text: `within ${m[1]} ${m[2]}${m[1] === '1' ? '' : 's'}` };
  if ((m = t.match(/by (monday|tuesday|wednesday|thursday|friday|saturday|sunday)/))) { const d = WD[m[1]]; return { at: d * DAY + 1020, text: DAYS[d] }; }
  if (/tomorrow/.test(t)) return { at: (day + 1) * DAY + 1020, text: DAYS[day + 1] || 'tomorrow' };
  if (/\btoday\b|asap/.test(t)) return { at: received > day * DAY + 1020 ? received + 120 : day * DAY + 1020, text: 'today' };
  return null;
}
export function summarise(subject, body, received) {
  const ss = sentences(body); const ask = ss.find((s) => /\?|please|need|can you|could you|would like|want/i.test(s)) || ss[0] || subject;
  const refs = [...new Set([...(body + ' ' + subject).matchAll(/\b(INV-\d+|SHP-\d+|#\d+)\b/gi)].map((x) => x[0].toUpperCase()))];
  const unit = (body + ' ' + subject).match(/\bflat \w+/i)?.[0] || null; const amounts = [...new Set(body.match(/\$[\d,]+(?:\.\d{2})?/g) || [])];
  return { ask: ask.length > 170 ? ask.slice(0, 167) + '…' : ask, refs, unit, amounts, urgent: URGENT.test(`${subject} ${body}`), upset: UPSET.test(`${subject} ${body}`), deadline: customerDeadline(body, received) };
}
export function slaMinutes(cat, sum) { const c = CATEGORIES[cat]; return cat === 'maintenance' && sum.urgent ? c.urgentSla : c.sla; }
export function dueAt(t) { if (t.status === 'resolved' || t.status === 'filtered' || t.status === 'waiting') return null; const sla = t.clockStart + slaMinutes(t.category, t.summary); return t.summary.deadline ? Math.min(sla, t.summary.deadline.at) : sla; }
export function deadlineState(S, t) {
  const due = dueAt(t); if (due == null) return null; const left = due - S.now;
  return { due, left, state: left < 0 ? 'overdue' : left <= AT_RISK_MIN ? 'atrisk' : 'ok' };
}

// ---- drafts
const first = (n) => String(n).split(/\s+/)[0];
export function draftFor(t, owner) {
  const s = t.summary; const dl = s.deadline; const sign = owner ? USERS[owner].short : 'The Larkspur team'; const hi = `Hi ${first(t.fromName)},\n\n`;
  const tail = `\n\nKind regards,\n${sign}`;
  switch (t.category) {
    case 'billing': return `${hi}Thanks for getting in touch${s.refs[0] ? ` about ${s.refs[0]}` : ''}. I'm checking the ${s.amounts[0] ? `${s.amounts[0]} charge` : '[confirm amount] charge'} and will confirm what happened ${dl && dl.text !== 'today' ? `by ${dl.text}` : '[add date]'}.${tail}`;
    case 'maintenance': return `${hi}I'm sorry about the problem${s.unit ? ` at ${s.unit}` : ''}. ${s.urgent ? 'An engineer will call you within 2 hours to arrange access.' : 'We will arrange a visit and confirm a time by [add date].'}${tail}`;
    case 'complaint': return `${hi}I'm sorry we have not met the standard you expect. A team lead will review your message personally and reply by [add date].${tail}`;
    case 'leasing': return `${hi}Thanks for your interest. Viewings run on weekdays from 10:00 to 16:00. Which day suits you?${tail}`;
    default: return `${hi}Thanks for your message. I'm passing it to the right person and you will hear back by [add date].${tail}`;
  }
}
const RISKY = /guarantee|compensation|refund|liab(le|ility)|legal action|admit|our fault/gi;
export function checkDraft(text) {
  return { placeholders: [...new Set(text.match(/\[[^\]]{2,30}\]/g) || [])], risky: [...new Set((text.match(RISKY) || []).map((x) => x.toLowerCase()))] };
}

// ---- state
let seq0 = 207;
function mk(S, id, from, email, subject, body, received, o = {}) {
  const r = route(S, subject, body); const summary = summarise(subject, body, received);
  const t = { id, fromName: from, email, subject, messages: [{ dir: 'in', from, at: received, text: body }], category: o.category || r.category, owner: o.owner !== undefined ? o.owner : r.owner, reason: r.reason, summary, status: o.status || 'open', clockStart: received, received, draft: null, sentBy: null, note: null, corrected: false };
  if (t.category === 'automated') { t.status = 'filtered'; t.owner = null; }
  t.draft = { text: draftFor(t, t.owner), edited: false };
  return t;
}
export function newState() {
  const S = { now: NOW0, rules: Object.fromEntries(Object.entries(CATEGORIES).map(([k, v]) => [k, [...v.keywords]])), threads: [], audit: [], viewing: [], seq: seq0 };
  const T = (...a) => S.threads.push(mk(S, ...a));
  T('T-201', 'Priya Menon', 'priya.menon@example.test', 'Charged twice for November rent', 'Hi, I was charged $1,250 twice for November rent (INV-4471). Please fix this by Friday and let me know what happened.', DAY - 400);
  T('T-202', 'Tom Alvarez', 'tom.alvarez@example.test', 'Leak in kitchen, flat 4B', 'Water is coming through the kitchen ceiling in flat 4B and dripping onto the cooker. I need someone to come today.', DAY + 525);
  T('T-203', 'Grace Okafor', 'grace.okafor@example.test', 'Unacceptable response times', 'This is the third time I have written about the broken lock and nobody has replied. It is unacceptable and I will speak to a solicitor if I do not hear back.', DAY + 390);
  T('T-204', 'Jon Weiss', 'jon.weiss@example.test', 'Viewing availability for 2-bed on Elm Road', 'Hello, is the 2-bed on Elm Road available for a viewing this week?', DAY - 600, { status: 'waiting' });
  T('T-205', 'Lucia Perez', 'lucia.perez@example.test', 'Question about a permit', 'Hi, do new tenants need a permit to park outside the building? Thanks.', DAY + 560);
  T('T-206', 'Out of office', 'noreply@example.test', 'Automatic reply: Re: your enquiry', 'I am out of office until Monday. This is an automatic reply.', DAY + 300);
  T('T-207', 'Dev Anand', 'dev.anand@example.test', 'Missing receipt for the deposit', 'Could you send me a receipt for my deposit payment (#8812)? I need it for my records.', DAY - 900);
  S.threads.find((x) => x.id === 'T-204').messages.push({ dir: 'out', from: 'Ben Ortiz', at: DAY - 540, text: 'Hi Jon, thanks for your interest. Viewings run on weekdays from 10:00 to 16:00. Which day suits you?' });
  S.threads.find((x) => x.id === 'T-204').sentBy = 'ben';
  S.viewing = [{ id: 'T-202', userId: 'ben', at: S.now - 4 }];
  S.audit.push({ t: DAY - 540, userId: 'ben', who: 'Ben Ortiz', kind: 'send', text: 'Sent a reply on T-204.' });
  return S;
}
const log = (S, u, kind, text, ref) => S.audit.unshift({ t: S.now, userId: u.id, who: u.name, kind, text, ref });
const blocked = (S, u, text) => { log(S, u, 'blocked', text); return { ok: false, reason: text }; };
const find = (S, id) => S.threads.find((t) => t.id === id);
const owns = (u, t) => u.type === 'lead' || t.owner === u.id;
export const history = (S, t) => S.threads.filter((x) => x.email === t.email && x.id !== t.id);
export const viewers = (S, id, except) => S.viewing.filter((v) => v.id === id && v.userId !== except && S.now - v.at < 15).map((v) => USERS[v.userId].short);

// ---- queries
export const FILTERS = [['mine', 'Mine'], ['unassigned', 'Unassigned'], ['open', 'All open'], ['waiting', 'Waiting on customer'], ['approval', 'Waiting for approval'], ['filtered', 'Filtered out'], ['resolved', 'Resolved']];
const isOpen = (t) => ['open', 'approval', 'waiting'].includes(t.status);
export function inbox(S, user, filter) {
  const f = { mine: (t) => t.owner === user.id && ['open', 'approval'].includes(t.status), unassigned: (t) => !t.owner && ['open', 'approval'].includes(t.status), open: (t) => ['open', 'approval'].includes(t.status), waiting: (t) => t.status === 'waiting', approval: (t) => t.status === 'approval', filtered: (t) => t.status === 'filtered', resolved: (t) => t.status === 'resolved' }[filter] || isOpen;
  const rank = (t) => { const d = deadlineState(S, t); return d ? (d.state === 'overdue' ? 0 : d.state === 'atrisk' ? 1 : 2) * 1e7 + d.due : 9e7 + t.received; };
  return S.threads.filter(f).sort((a, b) => rank(a) - rank(b));
}
export const filterCounts = (S, user) => Object.fromEntries(FILTERS.map(([k]) => [k, inbox(S, user, k).length]));
export function flagged(S) { return S.threads.map((t) => ({ t, d: deadlineState(S, t) })).filter((x) => x.d && x.d.state !== 'ok').sort((a, b) => a.d.left - b.d.left); }
export const auditFor = (S, user) => (user.type === 'lead' ? S.audit : S.audit.filter((e) => e.userId === user.id));

// ---- actions
function doSend(S, user, t, via) {
  t.messages.push({ dir: 'out', from: user.name, at: S.now, text: t.draft.text }); t.status = 'waiting'; t.sentBy = user.id;
  log(S, user, 'send', `Sent the reply on ${t.id}${via ? ` (${via})` : ''}.`, t.id); return { ok: true, message: `Reply sent on ${t.id} (sample: no email leaves).` };
}
export function act(S, userId, action, p = {}) {
  const user = typeof userId === 'string' ? USERS[userId] : userId; const t = p.id ? find(S, p.id) : null;
  if (!['receive', 'advance', 'rules'].includes(action) && !t) return { ok: false, reason: 'That thread does not exist.' };
  switch (action) {
    case 'receive': {
      const from = String(p.from ?? '').trim(), subject = String(p.subject ?? '').trim(), body = String(p.body ?? '').trim(), email = String(p.email ?? `${from.toLowerCase().replace(/[^a-z]+/g, '.')}@example.test`).trim();
      if (from.length < 2 || from.length > 40) return { ok: false, reason: 'Enter the sender’s name.' };
      if (subject.length < 3 || subject.length > 100) return { ok: false, reason: 'Enter a subject (3 to 100 characters).' };
      if (body.length < 10 || body.length > MAX_BODY) return { ok: false, reason: `Write the email (10 to ${MAX_BODY} characters).` };
      const x = mk(S, `T-${++S.seq}`, from, email, subject, body, S.now); S.threads.unshift(x);
      log(S, user, 'route', `${x.id} arrived from ${from}: ${subject}. ${x.reason}`, x.id);
      return { ok: true, id: x.id, message: `${x.id} arrived. ${x.reason}` };
    }
    case 'advance': { const h = Number(p.hours); if (!(h >= 1 && h <= 24) || !Number.isInteger(h)) return { ok: false, reason: 'Skip ahead 1 to 24 whole hours.' }; S.now += h * 60; log(S, user, 'clock', `Demo control: skipped ahead ${h} hour${h === 1 ? '' : 's'} to ${fmtT(S.now)}.`); return { ok: true, message: `It is now ${fmtT(S.now)}.` }; }
    case 'open': { const w = viewers(S, t.id, user.id); S.viewing = S.viewing.filter((v) => v.userId !== user.id); S.viewing.push({ id: t.id, userId: user.id, at: S.now }); return { ok: true, warning: w.length ? `${w.join(' and ')} ${w.length === 1 ? 'has' : 'have'} this thread open. Check before replying so you do not both answer.` : null }; }
    case 'claim': {
      if (t.status === 'filtered' || t.status === 'resolved') return { ok: false, reason: 'Restore or reopen the thread first.' };
      if (t.owner && t.owner !== user.id) return blocked(S, user, `${user.short} tried to take ${t.id}, which belongs to ${USERS[t.owner].short}. Ask a team lead to reassign it.`);
      if (t.owner === user.id) return { ok: false, reason: 'It is already yours.' };
      t.owner = user.id; t.draft = t.draft.edited ? t.draft : { text: draftFor(t, user.id), edited: false }; log(S, user, 'assign', `Took ${t.id}.`, t.id); return { ok: true, message: `${t.id} is yours.` };
    }
    case 'assign': {
      if (user.type !== 'lead') return blocked(S, user, `${user.short} tried to assign ${t.id}. Only a team lead can reassign threads.`);
      if (!USERS[p.to]) return { ok: false, reason: 'Choose someone to assign it to.' };
      t.owner = p.to; if (!t.draft.edited) t.draft = { text: draftFor(t, p.to), edited: false }; log(S, user, 'assign', `Assigned ${t.id} to ${USERS[p.to].short}.`, t.id); return { ok: true, message: `${t.id} assigned to ${USERS[p.to].short}.` };
    }
    case 'reroute': {
      if (!owns(user, t)) return blocked(S, user, `${user.short} tried to change the category of ${t.id}, which belongs to ${t.owner ? USERS[t.owner].short : 'nobody yet'}.`);
      if (!CATEGORIES[p.category] || p.category === t.category) return { ok: false, reason: 'Choose a different category.' };
      const was = CATEGORIES[t.category].label; t.category = p.category; t.corrected = true; t.clockStart = t.clockStart; const c = CATEGORIES[p.category];
      if (c.owner && !t.owner) t.owner = c.owner; if (p.category === 'automated') { t.status = 'filtered'; t.owner = null; } else if (t.status === 'filtered') t.status = 'open';
      if (!t.draft.edited) t.draft = { text: draftFor(t, t.owner), edited: false };
      log(S, user, 'route', `Corrected the category of ${t.id} from ${was} to ${c.label}.`, t.id); return { ok: true, message: `${t.id} is now ${c.label}. The correction is recorded.` };
    }
    case 'restore': { if (t.status !== 'filtered') return { ok: false, reason: 'That thread is not filtered out.' }; t.status = 'open'; t.category = 'triage'; t.owner = null; t.draft = { text: draftFor(t, null), edited: false }; log(S, user, 'route', `Restored ${t.id} from the filtered folder to triage.`, t.id); return { ok: true, message: `${t.id} restored to triage.` }; }
    case 'editDraft': {
      if (!owns(user, t)) return blocked(S, user, `${user.short} tried to edit the reply on ${t.id}, which belongs to ${t.owner ? USERS[t.owner].short : 'nobody yet'}.`);
      const text = String(p.text ?? ''); if (text.trim().length < 10 || text.length > 1500) return { ok: false, reason: 'The reply must be 10 to 1,500 characters.' };
      t.draft = { text, edited: true }; if (t.status === 'approval') t.status = 'open'; return { ok: true, message: 'Draft saved.' };
    }
    case 'regenerate': { if (!owns(user, t)) return blocked(S, user, `${user.short} tried to change the reply on ${t.id}, which belongs to ${t.owner ? USERS[t.owner].short : 'nobody yet'}.`); t.draft = { text: draftFor(t, t.owner), edited: false }; return { ok: true, message: 'Draft rebuilt from the thread.' }; }
    case 'send': {
      if (!owns(user, t)) return blocked(S, user, `${user.short} tried to send a reply on ${t.id}, which belongs to ${t.owner ? USERS[t.owner].short : 'nobody yet'}.`);
      if (t.status !== 'open') return { ok: false, reason: `${t.id} is ${STATUS[t.status].toLowerCase()}, so there is nothing to send.` };
      const c = checkDraft(t.draft.text); if (c.placeholders.length) return { ok: false, reason: `Fill in ${c.placeholders.join(', ')} before sending.` };
      if (user.type !== 'lead' && (c.risky.length || CATEGORIES[t.category].approval)) {
        t.status = 'approval'; t.approvalWhy = c.risky.length ? `The draft mentions "${c.risky.join('", "')}".` : 'Complaints always need a team lead.'; log(S, user, 'approval', `Asked for approval to send ${t.id}. ${t.approvalWhy}`, t.id);
        return { ok: true, message: `Sent to a team lead for approval. ${t.approvalWhy}` };
      }
      return doSend(S, user, t, null);
    }
    case 'approve': {
      if (user.type !== 'lead') return blocked(S, user, `${user.short} tried to approve a reply on ${t.id}. Only a team lead can.`);
      if (t.status !== 'approval') return { ok: false, reason: `${t.id} is not waiting for approval.` };
      if (p.decision === 'reject') { const r = String(p.reason ?? '').trim(); if (r.length < 5) return { ok: false, reason: 'Give a reason (at least 5 characters). The agent will see it.' }; t.status = 'open'; t.note = `${user.short}: ${r}`; log(S, user, 'approval', `Sent ${t.id} back for changes: ${r}`, t.id); return { ok: true, message: `${t.id} sent back with your reason.` }; }
      t.note = null; return doSend(S, user, t, `approved by ${user.short}`);
    }
    case 'customerReply': {
      const text = String(p.text ?? '').trim(); if (text.length < 5 || text.length > 600) return { ok: false, reason: 'Write the customer’s reply (5 to 600 characters).' };
      if (t.status === 'filtered') return { ok: false, reason: 'Restore the thread first.' };
      t.messages.push({ dir: 'in', from: t.fromName, at: S.now, text }); t.status = 'open'; t.clockStart = S.now; t.summary = summarise(t.subject, text, S.now); if (!t.draft.edited || t.sentBy) t.draft = { text: draftFor(t, t.owner), edited: false };
      log(S, user, 'route', `${t.fromName} replied on ${t.id}. The thread is open again and its clock restarts.`, t.id); return { ok: true, message: `${t.id} reopened: the customer replied.` };
    }
    case 'resolve': {
      if (!owns(user, t)) return blocked(S, user, `${user.short} tried to resolve ${t.id}, which belongs to ${t.owner ? USERS[t.owner].short : 'nobody yet'}.`);
      if (!t.messages.some((m) => m.dir === 'out')) return { ok: false, reason: 'Send a reply before resolving the thread.' };
      t.status = 'resolved'; log(S, user, 'resolve', `Resolved ${t.id}.`, t.id); return { ok: true, message: `${t.id} resolved.` };
    }
    case 'rules': {
      if (user.type !== 'lead') return blocked(S, user, `${user.short} tried to change the routing rules. Only a team lead can.`);
      const cat = CATEGORIES[p.category]; const kw = String(p.keyword ?? '').trim().toLowerCase();
      if (!cat || p.category === 'triage') return { ok: false, reason: 'Choose a category.' };
      if (!/^[a-z][a-z -]{2,19}$/.test(kw)) return { ok: false, reason: 'A keyword is 3 to 20 letters.' };
      const list = S.rules[p.category];
      if (p.op === 'remove') { if (!list.includes(kw)) return { ok: false, reason: 'That keyword is not in the rule.' }; list.splice(list.indexOf(kw), 1); log(S, user, 'rules', `Removed "${kw}" from the ${cat.label} rule.`); return { ok: true, message: `Removed "${kw}".` }; }
      const dup = Object.entries(S.rules).find(([, l]) => l.includes(kw)); if (dup) return { ok: false, reason: `"${kw}" is already in the ${CATEGORIES[dup[0]].label} rule.` };
      list.push(kw); log(S, user, 'rules', `Added "${kw}" to the ${cat.label} rule. It applies to new emails.`); return { ok: true, message: `Added "${kw}" to ${cat.label}. It applies to new emails.` };
    }
    default: return { ok: false, reason: 'Unknown action.' };
  }
}

// ---- guided walk-throughs
const BOILER = { from: 'Sara Whitfield', subject: 'No heating, flat 2C', body: 'The boiler in flat 2C stopped working last night and there is no heating. Please send someone as soon as you can. INV-5520 is paid up.' };
export const SAMPLE_EMAILS = [BOILER,
  { from: 'Marek Nowak', subject: 'Question about my invoice', body: 'Hi, I was charged $480 on my last invoice (INV-6001) but my agreement says $450. Could you check this by Thursday?' },
  { from: 'Hannah Lee', subject: 'Parking for new tenants', body: 'Hello, do new tenants get a parking space? I am looking at a move in next month.' }];
export const SCENARIOS = [
  { id: 'route', title: 'Route and summarise', blurb: 'Owner, summary and deadline from one email.', steps: [
    { as: 'aisha', tab: 'inbox', action: 'receive', payload: BOILER, caption: 'An email arrives. It is matched to the maintenance rule and routed to Aisha, with the reason shown.' },
    { as: 'aisha', tab: 'inbox', select: '@last', caption: 'The thread has a summary, the references it found, a four-hour deadline (urgent) and a draft reply for her to review.' },
    { as: 'carla', tab: 'inbox', action: 'receive', payload: { from: 'Hannah Lee', subject: 'Question about storage', body: 'Hello, can I use a storage cupboard in the basement? Thanks, Hannah.' }, caption: 'This one matches no rule, so it waits for triage instead of being guessed.' },
    { as: 'carla', tab: 'inbox', select: '@last', action: 'assign', payload: { id: '@last', to: 'ben' }, caption: 'Carla, the team lead, assigns it to Ben.' },
  ] },
  { id: 'review', title: 'Replies for review', blurb: 'Drafts, checks, and approval where needed.', steps: [
    { as: 'ben', tab: 'inbox', select: 'T-205', action: 'claim', payload: { id: 'T-205' }, caption: 'Ben takes an unassigned thread. A draft is ready for him.' },
    { as: 'ben', tab: 'inbox', select: 'T-205', action: 'send', payload: { id: 'T-205' }, caption: 'He tries to send it as is. The draft still has a gap to fill, so the send is stopped.' },
    { as: 'ben', tab: 'inbox', select: 'T-205', action: 'editDraft', payload: { id: 'T-205', text: 'Hi Lucia,\n\nThanks for your message. Parking permits are issued at move-in. I will confirm the details by Thursday.\n\nKind regards,\nBen' }, caption: 'He fills it in himself.' },
    { as: 'ben', tab: 'inbox', select: 'T-205', action: 'send', payload: { id: 'T-205' }, caption: 'Now it can be sent.' },
    { as: 'ben', tab: 'inbox', select: 'T-201', action: 'editDraft', payload: { id: 'T-201', text: 'Hi Priya,\n\nSorry about the double charge. We will refund the $1,250 by Friday.\n\nKind regards,\nBen' }, caption: 'On a billing thread, Ben promises a refund in his draft.' },
    { as: 'ben', tab: 'inbox', select: 'T-201', action: 'send', payload: { id: 'T-201' }, caption: 'A refund promise needs a team lead, so it goes for approval instead of being sent.' },
    { as: 'carla', tab: 'inbox', select: 'T-201', action: 'approve', payload: { id: 'T-201', decision: 'approve' }, caption: 'Carla reads it and approves. It is sent.' },
  ] },
  { id: 'deadline', title: 'Deadlines before they slip', blurb: 'At-risk and overdue threads, flagged early.', steps: [
    { as: 'carla', tab: 'inbox', select: 'T-203', caption: 'Carla’s board flags two threads at risk: a leak, and a complaint with 30 minutes left on its four-hour limit.' },
    { as: 'carla', tab: 'inbox', select: 'T-203', action: 'advance', payload: { hours: 1 }, caption: 'Demo control: skip ahead one hour. The complaint slips past its limit and is now overdue.' },
    { as: 'carla', tab: 'inbox', select: 'T-203', action: 'editDraft', payload: { id: 'T-203', text: 'Hi Grace,\n\nI am sorry we have not met the standard you expect. I will review your message personally and reply with a plan by tomorrow at 12:00.\n\nKind regards,\nCarla' }, caption: 'She fills in the complaint reply herself.' },
    { as: 'carla', tab: 'inbox', select: 'T-203', action: 'send', payload: { id: 'T-203' }, caption: 'As team lead she can send it directly. The flag clears, and the overdue time stays in the record.' },
  ] },
  { id: 'owners', title: 'Who handles what', blurb: 'One owner per thread, and a warning on overlap.', steps: [
    { as: 'aisha', tab: 'inbox', select: 'T-202', action: 'open', payload: { id: 'T-202' }, caption: 'Aisha opens the leak thread. It is hers, but Ben opened it two minutes ago, so she gets a warning.' },
    { as: 'aisha', tab: 'inbox', select: 'T-201', action: 'send', payload: { id: 'T-201' }, caption: 'She tries to reply on a billing thread that belongs to Ben. Only the owner can.' },
    { as: 'aisha', tab: 'inbox', select: 'T-205', action: 'assign', payload: { id: 'T-205', to: 'aisha' }, caption: 'Agents cannot reassign threads either.' },
    { as: 'carla', tab: 'inbox', select: 'T-205', action: 'assign', payload: { id: 'T-205', to: 'ben' }, caption: 'Carla can, so she hands the parking question to Ben.' },
    { as: 'ben', tab: 'inbox', select: 'T-205', action: 'reroute', payload: { id: 'T-205', category: 'leasing' }, caption: 'Ben corrects the category. The correction is recorded.' },
  ] },
  { id: 'rules', title: 'Rules and replies', blurb: 'Your routing rules. Customers write back.', steps: [
    { as: 'aisha', tab: 'rules', action: 'rules', payload: { category: 'leasing', keyword: 'parking' }, caption: 'Aisha tries to change a routing rule. Only a team lead can.' },
    { as: 'carla', tab: 'rules', action: 'rules', payload: { category: 'leasing', keyword: 'parking' }, caption: 'Carla adds "parking" to the leasing rule.' },
    { as: 'aisha', tab: 'inbox', action: 'receive', payload: { from: 'Hannah Lee', subject: 'Parking for new tenants', body: 'Hello, do new tenants get a parking space? I am looking at a move in next month.' }, caption: 'The next parking email is routed to leasing by the new rule.' },
    { as: 'ben', tab: 'inbox', select: 'T-204', action: 'customerReply', payload: { id: 'T-204', text: 'Thursday morning works for me, thanks. Can you confirm the address?' }, caption: 'Jon replies on an earlier thread. It reopens, is summarised again, and its clock restarts.' },
  ] },
];
export function resolveId(S, id) { return id === '@last' ? S.threads[0]?.id : id; }
export function runStep(S, st) {
  if (!st.action) return { ok: true };
  const p = { ...(st.payload || {}) }; if (p.id) p.id = resolveId(S, p.id);
  return act(S, st.as, st.action, p);
}


// ---- AI reading of a thread: summary, details, routing suggestion and a policy-aware draft (the rules above stay in charge)
export const AI_MIN_CONFIDENCE = 0.6;
const asList = (v, n = 6) => [...new Set((Array.isArray(v) ? v : []).map((x) => String(x).trim().slice(0, 60)).filter(Boolean))].slice(0, n);
export function aiApply(S, userId, id, ai) {
  const user = typeof userId === 'string' ? USERS[userId] : userId; const t = find(S, id);
  if (!t) return { ok: false, reason: 'That thread does not exist.' };
  const cat = CATEGORIES[ai.category] ? ai.category : null; const conf = Math.max(0, Math.min(1, Number(ai.confidence) || 0));
  t.ai = { provider: String(ai.provider || 'AI'), summary: String(ai.summary || '').slice(0, 400), ask: String(ai.ask || '').slice(0, 200), refs: asList(ai.refs), amounts: asList(ai.amounts), dates: asList(ai.dates),
    deadline: ai.deadline_text ? String(ai.deadline_text).slice(0, 60) : null, sentiment: ['calm', 'concerned', 'upset'].includes(ai.sentiment) ? ai.sentiment : 'calm', urgent: Boolean(ai.urgent),
    needs: asList(ai.needs_info, 4), category: cat, confidence: conf, reason: String(ai.reason || '').slice(0, 160) };
  let routed = '';
  if (cat && cat !== t.category && conf >= AI_MIN_CONFIDENCE) {
    if (t.category === 'triage' && t.status !== 'filtered') {
      t.category = cat; const c = CATEGORIES[cat];
      if (cat === 'automated') { t.status = 'filtered'; t.owner = null; } else if (!t.owner && c.owner) t.owner = c.owner;
      t.reason = `No rule matched. The AI routed it to ${c.label} (${Math.round(conf * 100)}% confident): ${t.ai.reason}`; t.aiRouted = true;
      routed = ` Routed to ${c.label}${t.owner ? `, owner ${USERS[t.owner].short}` : ''}.`;
    } else t.aiSuggest = cat;
  } else t.aiSuggest = null;
  if (t.ai.urgent && t.category === 'maintenance') t.summary.urgent = true;
  if (ai.draft && !t.draft.edited && t.status !== 'resolved') t.draft = { text: String(ai.draft).slice(0, 1500), edited: false, ai: t.ai.provider };
  log(S, user, 'ai', `${t.ai.provider} read ${t.id}: ${t.ai.summary || 'summary ready'}${routed}`, t.id);
  return { ok: true, message: `${t.ai.provider} read the thread.${routed}` };
}
export function aiSetDraft(S, userId, id, text, provider, tone) {
  const user = typeof userId === 'string' ? USERS[userId] : userId; const t = find(S, id);
  if (!t) return { ok: false, reason: 'That thread does not exist.' };
  if (!owns(user, t)) return blocked(S, user, `${user.short} tried to rewrite the reply on ${t.id}, which belongs to ${t.owner ? USERS[t.owner].short : 'nobody yet'}.`);
  if (!['open', 'approval'].includes(t.status)) return { ok: false, reason: 'There is no reply to rewrite on this thread.' };
  t.draft = { text: String(text).slice(0, 1500), edited: false, ai: provider, tone }; if (t.status === 'approval') t.status = 'open';
  return { ok: true, message: `New draft from ${provider}${tone ? ` (${tone})` : ''}. Review it before sending.` };
}
export const POLICIES = [
  'Refunds, compensation and anything about liability need a team lead to approve the reply. Never promise them in a draft.',
  'Emergency maintenance (leaks, flooding, no heating or hot water): an engineer calls within 2 hours to arrange access.',
  'Non-urgent maintenance: a visit is booked within 3 working days, and the tenant gets a time slot by email.',
  'Billing questions are answered within 1 working day. Deposit receipts are emailed within 2 working days.',
  'Viewings run on weekdays from 10:00 to 16:00.',
  'Complaints are reviewed personally by a team lead, who replies within 1 working day.',
];
