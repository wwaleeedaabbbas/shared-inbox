import { FIRM, USERS, CATEGORIES, STATUS, FILTERS, SAMPLE_EMAILS, SCENARIOS, MAX_BODY, newState, act, inbox, filterCounts, flagged, deadlineState, checkDraft, history, auditFor, fmtT, fmtDur, resolveId, runStep, aiApply, aiSetDraft, AI_MIN_CONFIDENCE } from './engine.js';
import { aiStatus, aiTriage, aiDraft, parseEmail } from './ai-client.js';

const $ = (id) => document.getElementById(id);
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = (ms) => new Promise((r) => setTimeout(r, reduce ? 0 : ms));

// tiny DOM builder: text always goes in as text, never as HTML
const h = (tag, props, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, ''); else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const k of kids.flat(Infinity)) { if (k == null || k === false) continue; e.append(k.nodeType ? k : document.createTextNode(String(k))); }
  return e;
};

const COLOURS = [['#1f5fbf', '#e8f0fc', 'Blue'], ['#0f766e', '#e2f4f1', 'Teal'], ['#b45309', '#fdf1e1', 'Amber']];
let S = newState(), who = 'aisha', tab = 'inbox', toast = null, accent = 0, filter = 'open', sel = 'T-202', warn = null, composing = false;
let drafts = {}, token = 0, focusKey = null;
let AI = { live: false, label: null, checked: false }, aiBusy = {};
const user = () => USERS[who];

function renderControls() {
  $('roles').replaceChildren(...Object.values(USERS).map((u) => h('button', { type: 'button', class: 'pxd-role', 'aria-pressed': String(who === u.id), onclick: () => { stopWalk(); who = u.id; toast = null; warn = null; render(); } },
    h('strong', null, `${u.short} · ${u.title}`), h('span', null, u.type === 'lead' ? 'Assigns, approves, edits the rules' : 'Works their own threads'))));
  $('role-note').textContent = user().type === 'lead' ? 'A team lead can act on any thread, reassign work, approve replies that need a second pair of eyes and change the routing rules.' : 'An agent sees the whole shared inbox but can only reply on threads they own. Risky replies go to a team lead before they are sent.';
  $('swatches').replaceChildren(...COLOURS.map(([c, , name], i) => h('button', { type: 'button', class: 'pxd-sw', style: `background:${c}`, 'aria-label': name + ' brand colour', 'aria-pressed': String(accent === i), onclick: () => { accent = i; render(); } })));
  $('scenarios').replaceChildren(...SCENARIOS.map((sc) => h('button', { type: 'button', class: 'pxd-record', onclick: () => walk(sc) }, h('strong', null, sc.title), h('span', null, sc.blurb))));
}

function field(key, props, tag = 'input', kids = []) {
  const el = h(tag, { ...props, 'data-key': key, oninput: (e) => { drafts[key] = e.target.value; focusKey = key; }, onfocus: () => { focusKey = key; }, onblur: () => { if (focusKey === key) focusKey = null; } }, kids);
  el.value = drafts[key] ?? props.default ?? ''; return el;
}
const chip = (cls, text) => h('span', { class: 'si-chip ' + cls }, text);
const run = (action, payload, after) => { const r = act(S, who, action, payload); toast = { ok: r.ok, text: r.ok ? r.message : r.reason }; if (r.ok) after?.(r); render(); return r; };
const dchip = (d) => d ? chip(d.state === 'overdue' ? 'bad' : d.state === 'atrisk' ? 'warn' : 'plain', d.state === 'overdue' ? `Overdue by ${fmtDur(d.left)}` : d.state === 'atrisk' ? `Due in ${fmtDur(d.left)}` : `Due ${fmtT(d.due)}`) : null;
const pick = (id) => { sel = id; toast = null; const r = act(S, who, 'open', { id }); warn = r.ok && r.warning ? { id, text: r.warning } : null; render(); const t = S.threads.find((x) => x.id === id); if (t && !t.ai) analyse(t); };
const agentName = (t) => (t.owner ? USERS[t.owner].short : user().short);
const catList = () => Object.entries(CATEGORIES).filter(([k]) => k !== 'triage').map(([id, c]) => ({ id, label: c.label, keywords: S.rules[id] }));
async function analyse(t) {
  if (!AI.live || aiBusy[t.id] || t.status === 'filtered') return;
  aiBusy[t.id] = 'reading'; t.aiError = null; render();
  try { const out = await aiTriage(t, catList(), agentName(t)); aiApply(S, who, t.id, { ...out.result, provider: out.provider }); }
  catch (e) { t.aiError = e.reason === 'rate_limited' ? 'The AI is busy right now (rate limit). Try again in a minute.' : 'The AI did not respond. The rules-based summary is shown instead.'; }
  delete aiBusy[t.id]; render();
}
const TONES = [['friendly', 'Friendlier'], ['formal', 'More formal'], ['brief', 'Shorter']];
async function rewrite(t, tone, dk) {
  if (!AI.live || aiBusy[t.id]) return; aiBusy[t.id] = 'drafting'; render();
  const current = tone ? (drafts[dk] ?? t.draft.text) : null;
  try { const out = await aiDraft(t, tone, agentName(t), current); const r = aiSetDraft(S, who, t.id, out.draft, out.provider, tone ? TONES.find((x) => x[0] === tone)[1].toLowerCase() : null); toast = { ok: r.ok, text: r.ok ? r.message : r.reason }; if (r.ok) delete drafts[dk]; }
  catch (e) { toast = { ok: false, text: e.reason === 'rate_limited' ? 'The AI is busy right now (rate limit). Try again in a minute.' : 'The AI did not respond. Your draft is unchanged.' }; }
  delete aiBusy[t.id]; render();
}
const aiBadge = () => (!AI.checked ? chip('plain', 'Checking AI…') : AI.live ? chip('ok', `AI on · ${AI.label}`) : chip('plain', 'AI off · rules only'));

function render() {
  const tabs = [['inbox', 'Inbox'], ['rules', 'Routing rules'], ['activity', 'Activity']];
  const portal = $('portal'); portal.style.setProperty('--accent', COLOURS[accent][0]); portal.style.setProperty('--accent-soft', COLOURS[accent][1]);
  portal.replaceChildren(...[
    h('div', { class: 'si-top' }, h('div', { class: 'si-logo', 'aria-hidden': 'true' }, 'L'), h('div', { class: 'si-brand' }, h('strong', null, FIRM), h('span', null, 'Shared inbox: support@')), h('div', { class: 'si-user' }, `${user().name} · ${user().title}`, h('br'), `Sample time: ${fmtT(S.now)}`)),
    h('div', { class: 'si-tabs', role: 'tablist' }, tabs.map(([k, label]) => h('button', { type: 'button', class: 'si-tab', role: 'tab', 'aria-selected': String(tab === k), onclick: () => { tab = k; toast = null; render(); } }, label)), h('span', { class: 'si-ai' }, aiBadge())),
    toast ? h('div', { class: 'si-toast ' + (toast.ok ? 'ok' : 'bad'), role: 'status' }, toast.text) : null,
    h('div', { class: 'si-body', role: 'tabpanel' }, tab === 'inbox' ? inboxPanel() : tab === 'rules' ? rulesPanel() : activityPanel()),
  ].filter(Boolean));
  renderControls();
  if (focusKey) { const el = document.querySelector(`[data-key="${CSS.escape(focusKey)}"]`); if (el) { el.focus(); const n = el.value?.length; if (el.setSelectionRange && el.type !== 'checkbox') try { el.setSelectionRange(n, n); } catch { /* not a text field */ } } }
}

// ---- inbox
function inboxPanel() {
  const u = user(); const counts = filterCounts(S, u); const list = inbox(S, u, filter); const fl = flagged(S);
  const t = S.threads.find((x) => x.id === (resolveId(S, sel) || sel)); const cur = t && list.includes(t) ? t : (list[0] || t);
  return [
    h('div', { class: 'si-card' }, h('h3', null, 'Flagged before they slip'),
      fl.length ? h('div', { class: 'si-flags' }, fl.map(({ t: x, d }) => h('button', { type: 'button', class: 'si-flag ' + d.state, onclick: () => { filter = 'open'; pick(x.id); } }, h('strong', null, `${x.id} · ${x.subject}`), h('small', null, `${x.owner ? USERS[x.owner].short : 'Unassigned'} · ${d.state === 'overdue' ? `overdue by ${fmtDur(d.left)}` : `due in ${fmtDur(d.left)}`}`)))) : h('p', { class: 'si-empty' }, 'Nothing is close to missing its deadline.'),
      h('div', { class: 'si-actions' }, h('button', { type: 'button', class: 'si-btn ghost small', onclick: () => run('advance', { hours: 1 }) }, 'Skip ahead 1 hour (demo control)'), h('button', { type: 'button', class: 'si-btn ghost small', onclick: () => { composing = !composing; render(); } }, composing ? 'Close' : 'Add a sample email'), h('span', { class: 'si-now' }, `Now: ${fmtT(S.now)}`))),
    composing ? compose() : null,
    h('div', { class: 'si-lanes', role: 'group', 'aria-label': 'Inbox views' }, FILTERS.map(([k, l]) => h('button', { type: 'button', class: 'si-lane', 'aria-pressed': String(filter === k), onclick: () => { filter = k; render(); } }, l, h('b', null, counts[k])))),
    h('div', { class: 'si-split' },
      h('div', { class: 'si-list', role: 'list', 'aria-label': 'Threads' }, list.length ? list.map((x) => { const d = deadlineState(S, x); return h('button', { type: 'button', class: 'si-it', role: 'listitem', 'aria-pressed': String(cur && cur.id === x.id), onclick: () => pick(x.id) },
        h('strong', null, x.subject), h('small', null, `${x.fromName} · ${x.owner ? USERS[x.owner].short : 'unassigned'} · ${x.id}`), h('div', { class: 'tags' }, chip('info', CATEGORIES[x.category].label), x.status !== 'open' ? chip('plain', STATUS[x.status]) : null, dchip(d))); }) : h('p', { class: 'si-empty' }, 'No threads here.')),
      cur ? detail(cur, u) : h('p', { class: 'si-empty' }, 'Choose a thread.')),
    h('p', { class: 'si-hint' }, 'The copilot routes, summarises and drafts. A person reviews and sends every reply, and every step is recorded.')];
}
function compose() {
  const f = (k, label, props, tag) => h('div', { class: 'si-field' }, h('label', { for: 'c:' + k }, label), field('c:' + k, { id: 'c:' + k, class: 'si-input', ...props }, tag));
  return h('div', { class: 'si-card' }, h('h3', null, 'Add an email'), h('p', { class: 'si-sub' }, AI.live ? `Paste a real email or use a sample. The rules route it first, then ${AI.label} reads it, suggests a category, pulls out the details and drafts a reply.` : 'Paste a real email or use a sample. It is routed using the rules on the next tab.'),
    h('div', { class: 'si-field' }, h('label', { for: 'c:raw' }, 'Paste a whole email (optional)'), field('c:raw', { id: 'c:raw', class: 'si-input', placeholder: 'From: Jane Doe <jane@example.com>\nSubject: Leaking tap in flat 3A\n\nHi, the kitchen tap has been leaking since…', style: 'min-height:80px' }, 'textarea'),
      h('div', { class: 'si-actions', style: 'margin:6px 0 0' }, h('button', { type: 'button', class: 'si-btn ghost small', onclick: () => { const e = parseEmail(drafts['c:raw']); if (!e.body) { toast = { ok: false, text: 'Paste an email first.' }; render(); return; } drafts['c:from'] = e.from || drafts['c:from'] || ''; drafts['c:subject'] = e.subject || (e.body.split(/[.!?\n]/)[0] || '').slice(0, 80); drafts['c:body'] = e.body.slice(0, MAX_BODY); drafts['c:email'] = e.email; toast = { ok: true, text: 'Filled in from the pasted email. Check the fields, then receive it.' }; render(); } }, 'Fill in from pasted email'))),
    h('div', { class: 'si-actions', style: 'margin:0 0 10px' }, SAMPLE_EMAILS.map((s, i) => h('button', { type: 'button', class: 'si-btn ghost small', onclick: () => { drafts['c:from'] = s.from; drafts['c:subject'] = s.subject; drafts['c:body'] = s.body; render(); } }, `Sample ${i + 1}`))),
    f('from', 'From (name)', { maxlength: 40 }), f('subject', 'Subject', { maxlength: 100 }), f('body', 'Message', { maxlength: MAX_BODY, style: 'min-height:90px' }, 'textarea'),
    h('div', { class: 'si-actions' }, h('button', { type: 'button', class: 'si-btn', onclick: () => run('receive', { from: drafts['c:from'], subject: drafts['c:subject'], body: drafts['c:body'], email: drafts['c:email'] || undefined }, (r) => { drafts['c:from'] = drafts['c:subject'] = drafts['c:body'] = drafts['c:raw'] = ''; delete drafts['c:email']; composing = false; filter = 'open'; sel = r.id; setTimeout(() => { const t = S.threads.find((x) => x.id === r.id); if (t) analyse(t); }, 0); }) }, 'Receive email')));
}
function detail(t, u) {
  const d = deadlineState(S, t); const s = t.summary; const mine = u.type === 'lead' || t.owner === u.id; const dk = 'd:' + t.id;
  const text = drafts[dk] ?? t.draft.text; const c = checkDraft(text); const hist = history(S, t);
  return h('div', { class: 'si-detail' }, h('h2', null, t.subject),
    h('div', { class: 'si-actions', style: 'margin:8px 0 0' }, chip('info', CATEGORIES[t.category].label), chip('plain', STATUS[t.status]), dchip(d), s.upset ? chip('warn', 'Upset tone') : null, t.corrected ? chip('plain', 'Category corrected') : null),
    h('p', { class: 'si-sub', style: 'margin:8px 0 0' }, `From ${t.fromName} · ${t.owner ? 'Owner ' + USERS[t.owner].name : 'No owner yet'} · ${t.reason}`),
    warn && warn.id === t.id ? h('div', { class: 'si-warn' }, warn.text) : null,
    aiPanel(t, u, s),
    hist.length ? h('p', { class: 'si-sub' }, `Earlier contact from this sender: ${hist.map((x) => `${x.id} (${x.subject})`).join('; ')}.`) : null,
    t.messages.map((m) => h('div', { class: 'si-msg ' + m.dir }, h('small', null, `${m.dir === 'in' ? m.from : m.from + ' (sent reply)'} · ${fmtT(m.at)}`), m.text)),
    t.note ? h('div', { class: 'si-reject' }, `Sent back: ${t.note}`) : null,
    t.status === 'approval' ? h('div', { class: 'si-warn' }, `Waiting for a team lead. ${t.approvalWhy}`) : null,
    ['open', 'approval'].includes(t.status) ? [h('div', { class: 'si-draft-head' }, h('span', { class: 'si-sub', style: 'margin:0' }, 'Draft reply (review and edit before sending)'), t.draft.ai ? chip('info', `Drafted by ${t.draft.ai}${t.draft.tone ? ' · ' + t.draft.tone : ''}`) : chip('plain', 'Template draft')),
      field(dk, { class: 'si-draft', default: t.draft.text, maxlength: 1500, 'aria-label': 'Draft reply', disabled: !mine }, 'textarea'),
      c.placeholders.length || c.risky.length ? h('div', { class: 'si-actions', style: 'margin:6px 0 0' }, c.placeholders.map((p) => chip('warn', `Fill in ${p}`)), c.risky.map((r) => chip('bad', `Needs approval: "${r}"`))) : null,
      AI.live && mine && t.status === 'open' ? h('div', { class: 'si-actions si-tones' }, aiBusy[t.id] === 'drafting' ? [h('span', { class: 'si-dots', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), h('span', { class: 'si-sub', style: 'margin:0' }, `${AI.label} is writing…`)]
        : [h('button', { type: 'button', class: 'si-btn ghost small', onclick: () => rewrite(t, null, dk) }, t.draft.ai ? 'Write a fresh draft' : `Write with ${AI.label}`), ...TONES.map(([k, l]) => h('button', { type: 'button', class: 'si-btn ghost small', onclick: () => rewrite(t, k, dk) }, l))]) : null] : null,
    h('div', { class: 'si-actions' },
      !t.owner && ['open', 'approval'].includes(t.status) ? h('button', { type: 'button', class: 'si-btn', onclick: () => run('claim', { id: t.id }) }, 'Take it') : null,
      t.status === 'open' ? [h('button', { type: 'button', class: 'si-btn', onclick: () => sendFlow(t, dk) }, u.type !== 'lead' && (c.risky.length || CATEGORIES[t.category].approval) ? 'Send for approval' : 'Send reply'),
        h('button', { type: 'button', class: 'si-btn ghost', onclick: () => run('regenerate', { id: t.id }, () => { delete drafts[dk]; }) }, 'Rebuild draft')] : null,
      t.status === 'approval' && u.type === 'lead' ? [h('button', { type: 'button', class: 'si-btn', onclick: () => run('approve', { id: t.id, decision: 'approve' }) }, 'Approve and send'),
        field('rej:' + t.id, { type: 'text', class: 'si-input grow', placeholder: 'Reason, if sending back', maxlength: 120, 'aria-label': 'Reason for sending back' }), h('button', { type: 'button', class: 'si-btn ghost', onclick: () => run('approve', { id: t.id, decision: 'reject', reason: drafts['rej:' + t.id] }, () => { delete drafts['rej:' + t.id]; }) }, 'Send back')] : null,
      t.status === 'waiting' ? h('button', { type: 'button', class: 'si-btn', onclick: () => run('resolve', { id: t.id }) }, 'Resolve') : null,
      t.status === 'filtered' ? h('button', { type: 'button', class: 'si-btn', onclick: () => run('restore', { id: t.id }) }, 'Restore to triage') : null),
    t.status !== 'filtered' && t.status !== 'resolved' ? h('div', { class: 'si-actions' },
      field('cat:' + t.id, { class: 'si-select', default: t.category, 'aria-label': 'Category' }, 'select', Object.entries(CATEGORIES).map(([k, v]) => h('option', { value: k }, v.label))), h('button', { type: 'button', class: 'si-btn ghost small', onclick: () => run('reroute', { id: t.id, category: drafts['cat:' + t.id] || t.category }) }, 'Correct category'),
      field('as:' + t.id, { class: 'si-select', default: t.owner || 'ben', 'aria-label': 'Assign to' }, 'select', Object.values(USERS).map((x) => h('option', { value: x.id }, x.short))), h('button', { type: 'button', class: 'si-btn ghost small', onclick: () => run('assign', { id: t.id, to: drafts['as:' + t.id] || t.owner || 'ben' }) }, 'Assign')) : null,
    t.status !== 'filtered' ? h('div', { class: 'si-actions' }, field('cr:' + t.id, { type: 'text', class: 'si-input grow', placeholder: 'Simulate the customer replying…', maxlength: 600, 'aria-label': 'Customer reply' }), h('button', { type: 'button', class: 'si-btn ghost small', onclick: () => run('customerReply', { id: t.id, text: drafts['cr:' + t.id] }, () => { delete drafts['cr:' + t.id]; delete drafts[dk]; t.ai = null; t.aiSuggest = null; setTimeout(() => analyse(t), 0); }) }, 'Customer replies')) : null);
}
function aiPanel(t, u, s) {
  const mine = u.type === 'lead' || t.owner === u.id; const a = t.ai;
  const rules = h('div', { class: 'si-sub', style: 'margin:6px 0 0' }, [s.refs.length ? `References: ${s.refs.join(', ')}. ` : null, s.unit ? `${s.unit}. ` : null, s.amounts.length ? `Amounts: ${s.amounts.join(', ')}. ` : null, s.deadline ? `Customer asked for it ${s.deadline.text}. ` : null, `Request type: ${CATEGORIES[t.category].label.toLowerCase()}.`]);
  if (aiBusy[t.id] === 'reading') return h('div', { class: 'si-next si-ai-box' }, h('small', null, `${AI.label} is reading the thread`), h('div', { class: 'si-reading' }, h('span', { class: 'si-dots', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), 'Summarising, pulling out details, checking the category and drafting a reply…'));
  if (!a) return h('div', { class: 'si-next' }, h('small', null, 'Summary from the rules (check it against the thread)'), s.ask, rules,
    t.aiError ? h('p', { class: 'si-sub', style: 'margin:8px 0 0' }, t.aiError) : null,
    AI.live && t.status !== 'filtered' ? h('div', { class: 'si-actions', style: 'margin:8px 0 0' }, h('button', { type: 'button', class: 'si-btn ghost small', onclick: () => analyse(t) }, `Read with ${AI.label}`)) : null);
  const pct = Math.round(a.confidence * 100); const sugg = t.aiSuggest && CATEGORIES[t.aiSuggest];
  const facts = [...a.refs.map((x) => ['Ref', x]), ...a.amounts.map((x) => ['Amount', x]), ...a.dates.map((x) => ['Date', x]), ...(a.deadline ? [['Deadline', a.deadline]] : [])];
  return h('div', { class: 'si-next si-ai-box' },
    h('div', { class: 'si-ai-head' }, h('small', null, `AI reading · ${a.provider}`), a.urgent ? chip('bad', 'Urgent') : null, chip(a.sentiment === 'upset' ? 'bad' : a.sentiment === 'concerned' ? 'warn' : 'plain', a.sentiment === 'upset' ? 'Upset' : a.sentiment === 'concerned' ? 'Concerned' : 'Calm'),
      a.category ? chip('info', `${CATEGORIES[a.category].label} · ${pct}%`) : null),
    h('p', { class: 'si-ai-sum' }, a.summary),
    a.ask ? h('p', { class: 'si-sub', style: 'margin:4px 0 0' }, h('strong', null, 'They want: '), a.ask) : null,
    facts.length ? h('div', { class: 'si-facts' }, facts.map(([k, v]) => h('span', { class: 'si-fact' }, h('b', null, k), v))) : null,
    a.needs.length ? h('div', { class: 'si-needs' }, h('strong', null, 'Check before replying'), h('ul', null, a.needs.map((n) => h('li', null, n)))) : null,
    sugg ? h('div', { class: 'si-suggest' }, h('span', null, `The rules filed this as ${CATEGORIES[t.category].label}, but ${a.provider} thinks it is ${sugg.label} (${pct}%): ${a.reason}`), mine ? h('button', { type: 'button', class: 'si-btn small', onclick: () => { run('reroute', { id: t.id, category: t.aiSuggest }, () => { t.aiSuggest = null; }); } }, 'Use suggestion') : null)
      : t.aiRouted ? h('p', { class: 'si-sub', style: 'margin:8px 0 0' }, `No routing rule matched, so ${a.provider} chose the category (${pct}% confident).`) : null,
    h('details', { class: 'si-rules' }, h('summary', null, 'What the rules found'), rules));
}

function sendFlow(t, dk) {
  if (drafts[dk] != null && drafts[dk] !== t.draft.text) { const e = act(S, who, 'editDraft', { id: t.id, text: drafts[dk] }); if (!e.ok) { toast = { ok: false, text: e.reason }; render(); return; } }
  run('send', { id: t.id }, () => { delete drafts[dk]; });
}

// ---- rules
function rulesPanel() {
  const lead = user().type === 'lead';
  return [h('p', { class: 'si-sub' }, lead ? 'Your routing rules. Add or remove keywords; changes apply to new emails only.' : 'The routing rules. Only a team lead can change them.'),
    Object.entries(CATEGORIES).filter(([k]) => k !== 'triage').map(([k, c]) => h('div', { class: 'si-card' }, h('h3', null, c.label), h('p', { class: 'si-sub' }, `${c.owner ? 'Default owner: ' + USERS[c.owner].name : 'Filtered out of the queue'}${c.sla ? ` · response target ${c.sla / 60} hours${c.urgentSla ? ` (${c.urgentSla / 60} when urgent)` : ''}` : ''}${c.approval ? ' · replies need a team lead' : ''}`),
      S.rules[k].map((w) => h('span', { class: 'si-kw' }, w, lead ? h('button', { type: 'button', 'aria-label': `Remove ${w}`, onclick: () => run('rules', { category: k, keyword: w, op: 'remove' }) }, '×') : null)),
      h('div', { class: 'si-actions' }, field('kw:' + k, { type: 'text', class: 'si-input', placeholder: 'Add a keyword', maxlength: 20, 'aria-label': `New keyword for ${c.label}` }), h('button', { type: 'button', class: 'si-btn ghost small', onclick: () => run('rules', { category: k, keyword: drafts['kw:' + k] }, () => { delete drafts['kw:' + k]; }) }, 'Add'))))];
}
function activityPanel() {
  const list = auditFor(S, user());
  return [h('ul', { class: 'si-log' }, list.map((e) => h('li', null, h('time', null, fmtT(e.t)), h('span', { class: e.kind }, h('strong', null, e.who + ': '), e.text)))),
    h('p', { class: 'si-hint' }, user().type === 'lead' ? 'Every arrival, assignment, send, approval, blocked attempt and rule change is recorded.' : 'You see your own actions here. A team lead sees everything.')];
}

// ---- guided walk-throughs
function stopWalk() { token++; $('caption').hidden = true; }
async function walk(sc) {
  token++; const my = token; S = newState(); drafts = {}; toast = null; warn = null; composing = false; filter = 'open';
  for (let i = 0; i < sc.steps.length; i++) {
    const st = sc.steps[i]; who = st.as; tab = st.tab || tab; if (st.select) sel = st.select; toast = null; warn = null; if (st.action === 'receive') composing = false;
    const cap = $('caption'); cap.hidden = false; cap.replaceChildren(h('small', null, `${sc.title} · step ${i + 1} of ${sc.steps.length}`), st.caption);
    render(); await PXT.lead(st); if (my !== token) return;
    const res = runStep(S, st); if (res.ok && st.action === 'receive') sel = res.id;
    if (st.action) toast = { ok: res.ok, text: res.ok ? res.message || res.warning || 'Done.' : res.reason }; if (res.warning) warn = { id: resolveId(S, st.payload.id), text: res.warning };
    render(); await PXT.hold(); if (my !== token) return;
  }
  const cap = $('caption'); cap.replaceChildren(h('small', null, 'Walk-through finished'), 'Now try it yourself: add a sample email, skip ahead an hour, or switch roles.'); render();
}

$('reset').addEventListener('click', () => { stopWalk(); S = newState(); who = 'aisha'; tab = 'inbox'; toast = null; drafts = {}; warn = null; filter = 'open'; sel = 'T-202'; composing = false; render(); });
render();
aiStatus().then((st) => { AI = { ...st, checked: true }; render(); const t = S.threads.find((x) => x.id === sel); if (t && !t.ai) analyse(t); });
addEventListener('pxt:stop', stopWalk);
