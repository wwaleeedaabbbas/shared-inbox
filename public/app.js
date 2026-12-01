import { FIRM, USERS, CATEGORIES, STATUS, FILTERS, SAMPLE_EMAILS, SCENARIOS, MAX_BODY, newState, act, inbox, filterCounts, flagged, deadlineState, checkDraft, history, auditFor, fmtT, fmtDur, resolveId, runStep } from './engine.js';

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
const pick = (id) => { sel = id; toast = null; const r = act(S, who, 'open', { id }); warn = r.ok && r.warning ? { id, text: r.warning } : null; render(); };

function render() {
  const tabs = [['inbox', 'Inbox'], ['rules', 'Routing rules'], ['activity', 'Activity']];
  const portal = $('portal'); portal.style.setProperty('--accent', COLOURS[accent][0]); portal.style.setProperty('--accent-soft', COLOURS[accent][1]);
  portal.replaceChildren(...[
    h('div', { class: 'si-top' }, h('div', { class: 'si-logo', 'aria-hidden': 'true' }, 'L'), h('div', { class: 'si-brand' }, h('strong', null, FIRM), h('span', null, 'Shared inbox: support@')), h('div', { class: 'si-user' }, `${user().name} · ${user().title}`, h('br'), `Sample time: ${fmtT(S.now)}`)),
    h('div', { class: 'si-tabs', role: 'tablist' }, tabs.map(([k, label]) => h('button', { type: 'button', class: 'si-tab', role: 'tab', 'aria-selected': String(tab === k), onclick: () => { tab = k; toast = null; render(); } }, label))),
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
  return h('div', { class: 'si-card' }, h('h3', null, 'Add a sample email'), h('p', { class: 'si-sub' }, 'Pretend a customer just wrote in. It is routed using the rules on the next tab.'),
    h('div', { class: 'si-actions', style: 'margin:0 0 10px' }, SAMPLE_EMAILS.map((s, i) => h('button', { type: 'button', class: 'si-btn ghost small', onclick: () => { drafts['c:from'] = s.from; drafts['c:subject'] = s.subject; drafts['c:body'] = s.body; render(); } }, `Sample ${i + 1}`))),
    f('from', 'From (name)', { maxlength: 40 }), f('subject', 'Subject', { maxlength: 100 }), f('body', 'Message', { maxlength: MAX_BODY, style: 'min-height:90px' }, 'textarea'),
    h('div', { class: 'si-actions' }, h('button', { type: 'button', class: 'si-btn', onclick: () => run('receive', { from: drafts['c:from'], subject: drafts['c:subject'], body: drafts['c:body'] }, (r) => { drafts['c:from'] = drafts['c:subject'] = drafts['c:body'] = ''; composing = false; filter = 'open'; sel = r.id; }) }, 'Receive email')));
}
function detail(t, u) {
  const d = deadlineState(S, t); const s = t.summary; const mine = u.type === 'lead' || t.owner === u.id; const dk = 'd:' + t.id;
  const text = drafts[dk] ?? t.draft.text; const c = checkDraft(text); const hist = history(S, t);
  return h('div', { class: 'si-detail' }, h('h2', null, t.subject),
    h('div', { class: 'si-actions', style: 'margin:8px 0 0' }, chip('info', CATEGORIES[t.category].label), chip('plain', STATUS[t.status]), dchip(d), s.upset ? chip('warn', 'Upset tone') : null, t.corrected ? chip('plain', 'Category corrected') : null),
    h('p', { class: 'si-sub', style: 'margin:8px 0 0' }, `From ${t.fromName} · ${t.owner ? 'Owner ' + USERS[t.owner].name : 'No owner yet'} · ${t.reason}`),
    warn && warn.id === t.id ? h('div', { class: 'si-warn' }, warn.text) : null,
    h('div', { class: 'si-next' }, h('small', null, 'Summary (a draft: check it against the thread)'), s.ask,
      h('div', { class: 'si-sub', style: 'margin:6px 0 0' }, [s.refs.length ? `References: ${s.refs.join(', ')}. ` : null, s.unit ? `${s.unit}. ` : null, s.amounts.length ? `Amounts: ${s.amounts.join(', ')}. ` : null, s.deadline ? `Customer asked for it ${s.deadline.text}. ` : null, `Request type: ${CATEGORIES[t.category].label.toLowerCase()}.`])),
    hist.length ? h('p', { class: 'si-sub' }, `Earlier contact from this sender: ${hist.map((x) => `${x.id} (${x.subject})`).join('; ')}.`) : null,
    t.messages.map((m) => h('div', { class: 'si-msg ' + m.dir }, h('small', null, `${m.dir === 'in' ? m.from : m.from + ' (sent reply)'} · ${fmtT(m.at)}`), m.text)),
    t.note ? h('div', { class: 'si-reject' }, `Sent back: ${t.note}`) : null,
    t.status === 'approval' ? h('div', { class: 'si-warn' }, `Waiting for a team lead. ${t.approvalWhy}`) : null,
    ['open', 'approval'].includes(t.status) ? [h('p', { class: 'si-sub', style: 'margin:12px 0 4px' }, 'Draft reply (review and edit before sending)'),
      field(dk, { class: 'si-draft', default: t.draft.text, maxlength: 1500, 'aria-label': 'Draft reply', disabled: !mine }, 'textarea'),
      c.placeholders.length || c.risky.length ? h('div', { class: 'si-actions', style: 'margin:6px 0 0' }, c.placeholders.map((p) => chip('warn', `Fill in ${p}`)), c.risky.map((r) => chip('bad', `Needs approval: "${r}"`))) : null] : null,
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
    t.status !== 'filtered' ? h('div', { class: 'si-actions' }, field('cr:' + t.id, { type: 'text', class: 'si-input grow', placeholder: 'Simulate the customer replying…', maxlength: 600, 'aria-label': 'Customer reply' }), h('button', { type: 'button', class: 'si-btn ghost small', onclick: () => run('customerReply', { id: t.id, text: drafts['cr:' + t.id] }, () => { delete drafts['cr:' + t.id]; delete drafts[dk]; }) }, 'Customer replies')) : null);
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
    render(); await wait(1700); if (my !== token) return;
    const res = runStep(S, st); if (res.ok && st.action === 'receive') sel = res.id;
    if (st.action) toast = { ok: res.ok, text: res.ok ? res.message || res.warning || 'Done.' : res.reason }; if (res.warning) warn = { id: resolveId(S, st.payload.id), text: res.warning };
    render(); await wait(2500); if (my !== token) return;
  }
  const cap = $('caption'); cap.replaceChildren(h('small', null, 'Walk-through finished'), 'Now try it yourself: add a sample email, skip ahead an hour, or switch roles on the left.'); render();
}

$('reset').addEventListener('click', () => { stopWalk(); S = newState(); who = 'aisha'; tab = 'inbox'; toast = null; drafts = {}; warn = null; filter = 'open'; sel = 'T-202'; composing = false; render(); });
render();
