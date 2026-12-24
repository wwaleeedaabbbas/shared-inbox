// The shared stage around every Pixel demo. It knows nothing about a demo's data; it adds four things:
//   1. a field of pixels behind the product that answers the pointer, a colour change and each finished action
//   2. motion between renders: the demos rebuild their screen on every change, this carries things from old place to new
//   3. the walk-through player: a cursor that moves, types and presses, with pause, next and close
//   4. a small pill that says which AI model is working and for how long
// Everything reads the live DOM and animates transform/opacity only. With reduced motion on, nothing travels.
(() => {
  if (window.PXT) return;
  const doc = document, root = doc.documentElement, reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const still = () => reduced.matches;
  const EASE = 'cubic-bezier(.22,1,.36,1)';
  const el = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const win = () => doc.querySelector('[data-url]');
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const go = (e, frames, opts) => { try { return e.animate(frames, { easing: EASE, ...opts }); } catch { return null; } };

  // ---------------------------------------------------------------- 1. pixels
  const field = (() => {
    const c = el('canvas', 'pxt-field'); c.setAttribute('aria-hidden', 'true');
    const x = c.getContext('2d'); const CELL = 26; let cols = 0, rows = 0, heat = new Float32Array(0), hue = new Uint8Array(0), raf = 0, rings = [], busy = false, accent = '#c62828';
    const size = () => {
      const d = Math.min(2, devicePixelRatio || 1); c.width = innerWidth * d; c.height = innerHeight * d; x.setTransform(d, 0, 0, d, 0, 0);
      cols = Math.ceil(innerWidth / CELL) + 1; rows = Math.ceil(innerHeight / CELL) + 1; heat = new Float32Array(cols * rows); hue = new Uint8Array(cols * rows); wake();
    };
    const lit = (i, h, gold) => { if (h > heat[i]) { heat[i] = h; hue[i] = gold ? 1 : 0; } };
    const near = (px, py) => {
      const R = 4, cx = Math.floor(px / CELL), cy = Math.floor(py / CELL);
      for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
        const a = cx + i, b = cy + j; if (a < 0 || b < 0 || a >= cols || b >= rows) continue;
        const d = Math.hypot((a + .5) * CELL - px, (b + .5) * CELL - py) / (R * CELL); if (d < 1) lit(b * cols + a, (1 - d) * .8, (a * 7 + b * 13) % 5 === 0);
      }
      wake();
    };
    function frame(t) {
      raf = 0; x.clearRect(0, 0, innerWidth, innerHeight);
      rings = rings.filter((r) => t - r.t < r.life);
      for (const r of rings) {
        const rad = (t - r.t) / r.life * r.reach, fade = 1 - (t - r.t) / r.life;
        for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
          const d = Math.abs(Math.hypot((i + .5) * CELL - r.x, (j + .5) * CELL - r.y) - rad); if (d < 34) lit(j * cols + i, (1 - d / 34) * fade, r.gold || (i + j) % 4 === 0);
        }
      }
      if (busy) for (let k = 0; k < 3; k++) lit(Math.floor(Math.random() * heat.length), .9, Math.random() < .4);
      let alive = busy || rings.length > 0;
      for (let k = 0; k < heat.length; k++) {
        const h = heat[k]; if (h < .02) { heat[k] = 0; continue; }
        alive = true; const s = 3 + h * 8, a = k % cols, b = (k - a) / cols;
        x.globalAlpha = Math.min(1, h * 1.1); x.fillStyle = hue[k] ? '#f3b63f' : accent; x.fillRect((a + .5) * CELL - s / 2, (b + .5) * CELL - s / 2, s, s); heat[k] = h * .93;
      }
      x.globalAlpha = 1; if (alive) raf = requestAnimationFrame(frame);
    }
    function wake() { if (!raf && !still() && !doc.hidden) raf = requestAnimationFrame(frame); }
    addEventListener('resize', size); doc.addEventListener('visibilitychange', wake);
    addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && !still()) near(e.clientX, e.clientY); }, { passive: true });
    return {
      mount() { doc.body.prepend(c); size(); },
      ring(px, py, gold = false, reach = 620) { if (still()) return; rings.push({ x: px, y: py, t: performance.now(), life: reach * 1.5, reach, gold }); wake(); },
      busy(on) { busy = on; wake(); }, colour(v) { accent = v; wake(); },
    };
  })();
  const ringFrom = (e, gold, reach) => { const r = e.getBoundingClientRect(); field.ring(r.left + r.width / 2, clamp(r.top + r.height / 2, 0, innerHeight), gold, reach); };

  // the stage takes the brand colour the visitor picks
  let accentNow = '', press = null;
  const lighter = (hex) => /^#[0-9a-f]{6}$/i.test(hex) ? '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * .66 + 255 * .34).toString(16).padStart(2, '0')).join('') : hex;
  function takeAccent() {
    const w = win(); if (!w) return; const a = getComputedStyle(w).getPropertyValue('--accent').trim(); if (!a || a === accentNow) return;
    const first = !accentNow; accentNow = a; root.style.setProperty('--pxa', a); field.colour(lighter(a));
    if (!first && press) field.ring(press.x, press.y, false, 1500);
  }

  // ---------------------------------------------------------------- 2. motion between renders
  // Things worth following from one render to the next, whatever the demo calls them (.pt-row, .oc-it, .cr-card ...).
  const ITEM = 'li,tbody tr,' + ['row', 'it', 'rec', 'req', 'exp', 'msg', 'item', 'card', 'slot', 'lane', 'src', 'q', 'a', 'psg', 'file', 'plan', 'brief', 'tl'].flatMap((k) => ['pt', 'ka', 'si', 'oc', 'ra', 'cr', 'cp'].map((p) => `.${p}-${k}`)).join(',');
  const CHIP = ['chip', 'pill', 'badge', 'tag'].flatMap((k) => ['pt', 'ka', 'si', 'oc', 'ra', 'cr', 'cp'].map((p) => `.${p}-${k}`)).join(',');
  const zones = () => [win(), doc.getElementById('roles'), doc.getElementById('setups')].filter(Boolean);
  const describe = (e) => { const lead = e.querySelector('strong,h3,h4,time') || e; return `${e.tagName}.${String(e.className).split(' ')[0]}|${(lead.textContent || '').trim().slice(0, 48)}`; };
  let snap = null, quiet = true, lastTab = -1, aiAt = 0, toast = { text: '', at: 0 };

  function capture() {
    const w = win(); if (!w) return null;
    const items = new Map(), count = {};
    for (const e of w.querySelectorAll(ITEM)) {
      if (!seen(e)) continue; const d = describe(e), k = d + '#' + (count[d] = (count[d] || 0) + 1);
      items.set(k, { r: e.getBoundingClientRect(), text: e.textContent, chips: [...e.querySelectorAll(CHIP)].map((c) => c.textContent).join('|') });
    }
    const picks = {}; for (const id of ['roles', 'setups']) { const p = doc.querySelector(`#${id} [aria-pressed=true]`); if (p) picks[id] = p.getBoundingClientRect(); }
    const tab = w.querySelector('[role=tab][aria-selected=true]'), tabs = [...w.querySelectorAll('[role=tab]')];
    const scrolled = [...w.querySelectorAll('*')].filter((e) => e.scrollLeft || e.scrollTop).map((e) => [String(e.className), e.scrollLeft, e.scrollTop]);
    const a = doc.activeElement; let focus = null;
    if (a && a !== doc.body && zones().some((z) => z.contains(a))) focus = identify(a);
    const stages = [...w.querySelectorAll('.pt-st')].map((e) => e.className);
    const fields = new Map([...w.querySelectorAll('textarea')].map((t) => [t.getAttribute('data-key') || t.placeholder, t.value]));
    return { items, picks, tab: tab && tab.getBoundingClientRect(), tabIndex: tabs.indexOf(tab), tabs: tabs.map((t) => t.textContent.replace(/\d+$/, '')).join('|'), scrolled, focus, fields, stages, y: scrollY };
  }
  const identify = (a) => {
    const zone = zones().find((z) => z.contains(a)), tag = a.tagName, name = a.getAttribute('data-key') || a.getAttribute('aria-label') || a.textContent.trim().slice(0, 60);
    const same = [...zone.querySelectorAll(tag)]; return { zone: zone.id, tag, name, index: same.indexOf(a) };
  };
  function refocus(f) {
    if (!f || (doc.activeElement && doc.activeElement !== doc.body)) return;
    const zone = doc.getElementById(f.zone); if (!zone) return; const same = [...zone.querySelectorAll(f.tag)];
    const hit = same.find((e) => (e.getAttribute('data-key') || e.getAttribute('aria-label') || e.textContent.trim().slice(0, 60)) === f.name) || same[f.index];
    if (hit && !hit.disabled) hit.focus({ preventScroll: true });
  }

  function settle() {
    const w = win(); if (!w) return; const old = snap; takeAccent();
    // scroll positions and keyboard focus survive the rebuild
    if (old) {
      for (const [cls, l, t] of old.scrolled) { const e = [...w.querySelectorAll('*')].find((n) => String(n.className) === cls); if (e) { e.scrollLeft = l; e.scrollTop = t; } }
      refocus(old.focus);
    }
    const tab = w.querySelector('[role=tab][aria-selected=true]');
    if (tab) { const bar = tab.parentElement; if (tab.offsetLeft < bar.scrollLeft || tab.offsetLeft + tab.offsetWidth > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = tab.offsetLeft - 24; }
    nurseToast(w);
    const now = capture(); if (!now) return;
    if (old && !quiet && !still()) play(old, now, w);
    snap = now; lastTab = now.tabIndex;
  }

  function play(old, now, w) {
    // positions were measured in the window: allow for any scrolling since
    const dy = now.y - old.y, before = (r) => r && { left: r.left, top: r.top - dy, width: r.width };
    for (const id of ['roles', 'setups']) { const a = before(old.picks[id]), b = now.picks[id]; if (a && b && Math.abs(a.left - b.left) + Math.abs(a.top - b.top) > 3) slide(doc.querySelector(`#${id} [aria-pressed=true]`), a, b, '::before'); }
    const tabEl = w.querySelector('[role=tab][aria-selected=true]'), sameTabs = old.tabs === now.tabs;
    if (tabEl && sameTabs && old.tab && old.tabIndex !== now.tabIndex) {
      slide(tabEl, before(old.tab), now.tab, '::after');
      const body = w.querySelector('[role=tabpanel]') || w.querySelector('[class*="-body"]'); const dir = now.tabIndex > old.tabIndex ? 1 : -1;
      if (body) go(body, [{ opacity: 0, transform: `translateX(${22 * dir}px)` }, { opacity: 1, transform: 'none' }], { duration: 420 });
      return;
    }
    if (tabEl && !sameTabs) { const body = w.querySelector('[role=tabpanel]') || w.querySelector('[class*="-body"]'); if (body) go(body, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 460 }); return; }
    w.querySelectorAll('.pt-st').forEach((e, i) => { if (old.stages[i] !== undefined && old.stages[i] !== e.className) { go(e.firstChild, [{ transform: 'scale(.6)' }, { transform: 'scale(1.18)', offset: .5 }, { transform: 'none' }], { duration: 620, delay: 80 }); go(e, [{ transform: 'scaleX(0)', transformOrigin: '0 0' }, { transform: 'none', transformOrigin: '0 0' }], { duration: 520, pseudoElement: '::before' }); } });
    const byAi = performance.now() - aiAt < 700; const count = {}; let fresh = 0; const moved = new Set();
    for (const e of w.querySelectorAll(ITEM)) {
      if (!seen(e)) continue; const d = describe(e), k = d + '#' + (count[d] = (count[d] || 0) + 1), was = old.items.get(k), is = now.items.get(k); if (!is) continue;
      let up = e.parentElement, inside = false; while (up && up !== w) { if (moved.has(up)) { inside = true; break; } up = up.parentElement; }
      if (was) {
        const x = was.r.left - is.r.left, y = was.r.top - dy - is.r.top;
        if (!inside && Math.abs(x) + Math.abs(y) > 3 && Math.abs(y) < 900) { go(e, [{ transform: `translate(${x}px,${y}px)` }, { transform: 'none' }], { duration: 460 }); moved.add(e); }
        if (was.chips !== is.chips) for (const c of e.querySelectorAll(CHIP)) if (!was.chips.includes(c.textContent)) go(c, [{ transform: 'scale(.7)', opacity: .2 }, { transform: 'scale(1.12)', opacity: 1, offset: .55 }, { transform: 'none' }], { duration: 520 });
      } else if (!inside && fresh < 14) {
        if (byAi) go(e, [{ opacity: .2, clipPath: 'inset(0 0 100% 0)' }, { opacity: 1, clipPath: 'inset(0 0 -12px 0)' }], { duration: 820, easing: 'cubic-bezier(.3,.6,.3,1)' });
        else go(e, [{ opacity: 0, transform: 'translateY(12px) scale(.985)' }, { opacity: 1, transform: 'none' }], { duration: 440, delay: fresh * 34, fill: 'backwards' });
        moved.add(e); fresh++;
      }
    }
    for (const t of w.querySelectorAll('textarea')) { const v = old.fields.get(t.getAttribute('data-key') || t.placeholder); if (v !== undefined && v !== t.value && t !== doc.activeElement && t.value) go(t, [{ clipPath: 'inset(0 0 100% 0)', opacity: .3 }, { clipPath: 'inset(0 0 0 0)', opacity: 1 }], { duration: 760 }); }
  }
  function slide(e, a, b, pseudoElement) { go(e, [{ transform: `translate(${a.left - b.left}px,${a.top - b.top}px) scaleX(${a.width / b.width})`, transformOrigin: '0 0' }, { transform: 'none', transformOrigin: '0 0' }], { duration: 420, pseudoElement }); }

  // A message appears once over the page, then leaves by itself, however often the screen is rebuilt meanwhile.
  function nurseToast(w) {
    const t = [...w.querySelectorAll('[class*="-toast"]')].pop(); if (!t) { toast = { text: '', at: 0 }; return; }
    const text = t.textContent, now = performance.now(); const good = t.classList.contains('ok');
    if (text !== toast.text) { toast = { text, at: now }; if (!quiet) (good ? ringFrom(press?.el?.isConnected ? press.el : t, true, 560) : null); }
    t.style.animationDelay = `-${Math.round(now - toast.at)}ms`;
  }

  // ---------------------------------------------------------------- 3. walk-throughs
  const T = { on: false, paused: false, skip: false, run: 0, bar: null, steps: 0, step: 0, title: '' };
  const cursor = el('div', 'pxt-cursor'); cursor.setAttribute('aria-hidden', 'true');
  cursor.innerHTML = '<svg viewBox="0 0 26 30" width="26" height="30"><path d="M3 2v20.5l5.4-4.6 3.5 8.6 4.2-1.8-3.5-8.3 7.2-.5z" fill="#15131a" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>';
  let at = { x: innerWidth / 2, y: innerHeight * .8 };
  const sleep = (ms) => new Promise((done) => { let left = ms, last = performance.now(); const tick = () => { const n = performance.now(); if (!T.paused) left -= n - last; last = n; if (left <= 0 || T.skip) return done(); setTimeout(tick, Math.min(50, Math.max(4, left))); }; tick(); });
  const reading = (text) => 1500 + (text || '').length * 38;

  async function glide(target, my) {
    let r = target.getBoundingClientRect();
    if (r.top < 90 || r.bottom > innerHeight - 170) { scrollTo({ top: scrollY + r.top - innerHeight * .38, behavior: still() ? 'auto' : 'smooth' }); await sleep(still() ? 0 : 420); r = target.getBoundingClientRect(); }
    if (my !== T.run || still()) return;
    const to = { x: r.left + Math.min(r.width * .5, 160), y: r.top + r.height * .55 }, from = at; at = to; cursor.classList.add('on');
    const d = clamp(Math.hypot(to.x - from.x, to.y - from.y) * .9, 320, 760);
    go(cursor, [{ transform: `translate(${from.x}px,${from.y}px)` }, { transform: `translate(${to.x}px,${to.y}px)` }], { duration: d, fill: 'forwards', easing: 'cubic-bezier(.4,0,.1,1)' });
    await sleep(d);
  }
  async function tap(target, my) {
    if (my !== T.run || !target.isConnected) return; const r = target.getBoundingClientRect(); press = { x: at.x, y: at.y, el: target };
    if (still()) return; go(cursor.firstChild, [{ transform: 'none' }, { transform: 'scale(.82)' }, { transform: 'none' }], { duration: 260 });
    go(target, [{ transform: 'none' }, { transform: 'scale(.965)' }, { transform: 'none' }], { duration: 260 }); field.ring(r.left + r.width / 2, r.top + r.height / 2, false, 240); await sleep(170);
  }
  async function type(input, text, my, set) {
    await glide(input, my); await tap(input, my); const step = Math.max(1, Math.ceil(text.length / 46)); set(input, '');
    for (let i = step; i < text.length + step; i += step) { if (my !== T.run || !input.isConnected) return; set(input, text.slice(0, i)); if (input.tagName === 'TEXTAREA') input.scrollTop = 1e6; if (!still()) await sleep(18); if (T.skip) break; }
    if (input.isConnected && my === T.run) set(input, text);
  }

  // Which control does this scripted step press? Matched on what the button says, so the cursor lands where a person would click.
  const SAYS = {
    approve: /^approve/i, advance: /^(move to|skip|\+?\d* ?hour|ahead)|hour/i, requestChanges: /request changes|^send$/i, sendForApproval: /send (a )?revised|send for approval/i, pay: /^pay/i, upload: /^(upload|share file)/i, message: /^send$/i,
    note: /save note/i, claim: /claim|take|assign to me/i, complete: /complete|done|close/i, requestApproval: /approval/i, shortlist: /shortlist/i, offerSlots: /offer|slots/i, book: /^book|\d{1,2}:\d{2}/i, feedback: /feedback|save/i, offer: /offer/i, erase: /erase|delete/i, withdraw: /withdraw/i, apply: /apply|send application|submit/i,
    receive: /email|receive|add/i, assign: /assign/i, reroute: /move|route|categor/i, send: /^send/i, editDraft: null, open: /open|source|view|try opening/i, request: /request access/i, review: /accept|review/i, answerGap: /publish|answer|save/i, ask: /^(ask|thinking)/i, source: /connect|sync|source/i,
    bulkApply: /^(apply|cancel|send) \d/i, batchDecide: /^approve/i, undo: /undo|restore/i, move: /^move/i, edit: /^save/i, signature: /sign|agreement|send/i, extract: /read|extract/i, applyExtraction: /apply/i, summarise: /summar|write/i, remind: /remind/i, purge: /purge|delete/i, hold: /hold/i, rules: /save|add|change/i, customerReply: /customer|simulate|receive/i,
  };
  function aim(st) {
    const w = win(); if (!w) return {}; const p = st.payload || {};
    const mark = p.itemId || p.source, own = mark && w.querySelector(`[data-item="${mark}"]`), body = own || w.querySelector('[role=tabpanel]') || w;
    if (p.step === 'sign') return { button: [...w.querySelectorAll('button')].find((b) => /^mark signed/i.test(b.textContent)), words: '' };
    const said = st.action === 'decide' || st.action === 'review' ? (/reject/.test(p.decision) ? /reject|send back/i : /approve|accept/i) : st.action ? SAYS[st.action] : st.open ? SAYS.open : st.import ? /^import/i : null;
    const all = [...body.querySelectorAll('button:not([role=tab])'), ...(own ? [] : w.querySelectorAll('button:not([role=tab])'))].filter((b) => seen(b) && !/-(it|rec|req|card|exp|lane)\b/.test(b.className));
    let button = null;
    if (said) { const hits = all.filter((b) => said.test(b.textContent.trim())); const hints = [p.name, p.title, p.text].filter(Boolean); button = (own && hits.filter((b) => !b.disabled).pop()) || hits.find((b) => !b.disabled && hints.some((h) => b.closest(ITEM)?.textContent.includes(h))) || hits.find((b) => !b.disabled) || hits[0] || null; }
    const words = st.search || p.q || p.text || p.note || (st.action === 'upload' ? p.name : '') || (st.action === 'edit' ? p.value : '') || (st.action === 'reject' ? '' : p.reason) || '';
    let input = null;
    if (words) {
      const free = (n) => [...n.querySelectorAll('textarea,input:not([type]),input[type=text],input[type=search]')].filter((i) => seen(i) && !i.disabled);
      if (p.key) input = w.querySelector(`[data-key="ed-${p.id}:${p.key}"]`);
      else if (st.search) input = w.querySelector('input[type=search],[class*="-search"] input'); else if (st.action === 'editDraft') input = free(body).find((i) => i.tagName === 'TEXTAREA') || null;
      else { let n = button?.parentElement; while (n && w.contains(n)) { const f = free(n); if (f.length) { input = own ? f[0] : f[f.length - 1]; break; } n = n.parentElement; } }
    }
    return { button, input, words: String(words) };
  }

  // caption bar: the demo writes its caption into #caption, the player shows where the tour is
  function mountPlayer() {
    const cap = doc.getElementById('caption'); if (!cap) return;
    const bar = T.bar = el('section', 'pxt-player'); bar.setAttribute('aria-label', 'Walk-through'); bar.hidden = true;
    const segs = el('div', 'pxt-segs'), row = el('div', 'pxt-row'), act = el('div', 'pxt-acts');
    const b = (cls, label, icon, fn) => { const e = el('button', cls); e.type = 'button'; e.setAttribute('aria-label', label); e.title = label; e.innerHTML = icon; e.addEventListener('click', fn); act.append(e); return e; };
    const I = (d) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="${d}"/></svg>`;
    const PAUSE = I('M7 5h3.5v14H7zM13.5 5H17v14h-3.5z'), PLAY = I('M8 5l11 7-11 7z');
    const toggle = b('pxt-ic', 'Pause', PAUSE, () => { T.paused = !T.paused; toggle.innerHTML = T.paused ? PLAY : PAUSE; toggle.title = T.paused ? 'Play' : 'Pause'; toggle.setAttribute('aria-label', toggle.title); T.fill?.[T.paused ? 'pause' : 'play'](); });
    const next = b('pxt-ic', 'Next step', I('M6 5l9 7-9 7zM16 5h2.5v14H16z'), () => { T.skip = true; T.fill?.finish(); if (T.paused) toggle.click(); });
    const more = b('pxt-more', 'Watch the next walk-through', '', () => { const list = [...doc.querySelectorAll('#scenarios button')]; list[(list.findIndex((x) => x.textContent.startsWith(T.title)) + 1) % list.length]?.click(); }); more.hidden = true;
    b('pxt-ic', 'Close', I('M6.4 5L12 10.6 17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4L12 13.4 6.4 19 5 17.6 10.6 12 5 6.4z'), () => stop());
    cap.hidden = true; row.append(cap, act); bar.append(segs, row); doc.body.append(bar);
    const read = () => {
      const small = cap.querySelector('small')?.textContent || '', m = small.match(/^(.*) · step (\d+) of (\d+)/), done = /finished/i.test(small);
      if (cap.hidden) { end(); return; }
      if (m) {
        const fresh = !T.on || T.title !== m[1] || +m[2] === 1;
        if (fresh) { T.paused = false; toggle.innerHTML = PAUSE; const w = win(); if (w) { const y = w.getBoundingClientRect().top; if (y < 60 || y > 150) scrollTo({ top: scrollY + y - 78, behavior: still() ? 'auto' : 'smooth' }); } }
        Object.assign(T, { on: true, title: m[1], step: +m[2], steps: +m[3] }); root.classList.add('pxt-touring'); bar.hidden = false;
        segs.replaceChildren(...Array.from({ length: T.steps }, (_, i) => { const s = el('i', i < T.step - 1 ? 'done' : ''); s.append(el('b')); return s; }));
        const fill = segs.children[T.step - 1]?.firstChild; if (fill) T.fill = fill.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: reading(cap.textContent) + 900, fill: 'forwards' });
      } else if (done) { [...segs.children].forEach((s) => { s.className = 'done'; }); cursor.classList.remove('on'); T.on = false; root.classList.remove('pxt-touring'); if (!quiet) field.ring(innerWidth / 2, innerHeight - 60, true, 900); }
      toggle.hidden = next.hidden = !T.on; more.hidden = T.on || doc.querySelectorAll('#scenarios button').length < 2; more.textContent = 'Watch the next one';
    };
    new MutationObserver(read).observe(cap, { childList: true, attributes: true, attributeFilter: ['hidden'] });
    // touching the product takes over from the tour
    addEventListener('pointerdown', (e) => { if (T.on && e.isTrusted && win()?.contains(e.target)) stop(); }, true);
    addEventListener('keydown', (e) => { if (e.key === 'Escape' && !bar.hidden && !doc.querySelector('dialog[open]')) stop(); });
  }
  function end() { T.on = false; T.run++; T.skip = true; T.bar.hidden = true; cursor.classList.remove('on'); root.classList.remove('pxt-touring'); }
  function stop() { const cap = doc.getElementById('caption'); dispatchEvent(new Event('pxt:stop')); cap.hidden = true; end(); }

  async function lead(st) {
    const my = ++T.run; T.skip = false; const t0 = performance.now(), cap = doc.getElementById('caption')?.textContent;
    await sleep(520); if (my !== T.run) return;
    const { button, input, words } = aim(st || {}); T.mark = st?.payload?.itemId || st?.payload?.source || '';
    if (input && words) await type(input, words, my, (i, v) => { i.value = v; });
    const target = button || (!(input && words) && st?.tab && win()?.querySelector('[role=tab][aria-selected=true]')); if (my !== T.run) return;
    if (target) { await glide(target, my); if (button) await tap(button, my); }
    await sleep(Math.max(0, reading(cap) * .5 - (performance.now() - t0)));
    if (my === T.run && snap) snap = capture();
  }
  async function hold() {
    const my = T.run, cap = doc.getElementById('caption')?.textContent;
    // the step may have closed a form or moved things: keep what changed on screen
    const w = win(), item = T.mark && w?.querySelector(`[data-item="${T.mark}"]`), r = (item || w)?.getBoundingClientRect();
    if (r && ((item && (r.top < 70 || r.bottom > innerHeight - 150)) || (!item && r.bottom < innerHeight * .55))) scrollTo({ top: Math.max(0, scrollY + (item ? r.top - innerHeight * .28 : r.bottom - innerHeight * .8)), behavior: still() ? 'auto' : 'smooth' });
    await sleep(reading(cap) * .5 + 700); if (my === T.run) { T.skip = false; if (snap) snap = capture(); }
  }

  // the same player for demos without scripted data: each step is a real click or real typing on the page
  async function script(title, steps, finish) {
    const cap = doc.getElementById('caption'); let live = true; const off = () => { live = false; }; addEventListener('pxt:stop', off, { once: true });
    const put = (small, text) => { const s = el('small', '', small); cap.hidden = false; cap.replaceChildren(s, text); };
    const find = (q) => { if (typeof q === 'function') return q(); return [...win().querySelectorAll('button,summary,label')].find((b) => seen(b) && !b.disabled && q.test(b.textContent.trim())) || null; };
    const set = (i, v) => { const proto = i.tagName === 'TEXTAREA' ? HTMLTextAreaElement : i.tagName === 'SELECT' ? HTMLSelectElement : HTMLInputElement; Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(i, v); i.dispatchEvent(new Event(i.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); };
    for (let k = 0; k < steps.length; k++) {
      const s = steps[k]; put(`${title} · step ${k + 1} of ${steps.length}`, s.say); const my = ++T.run; T.skip = false; const t0 = performance.now();
      await sleep(560); if (!live || my !== T.run) return;
      if (s.into) { const i = s.into(); if (i) { if (i.tagName === 'SELECT' || i.type === 'date') { await glide(i, my); await tap(i, my); if (my === T.run) set(i, s.text); } else await type(i, s.text, my, set); } }
      if (!live || my !== T.run) return;
      if (s.click) { const b = find(s.click); if (b) { await glide(b, my); await tap(b, my); if (!live || my !== T.run) return; b.click(); await new Promise((r) => setTimeout(r, 200)); if (!live) return; } }
      if (s.until) { const limit = performance.now() + 30000; while (!s.until() && performance.now() < limit) { await new Promise((r) => setTimeout(r, 120)); if (!live) return; } }
      const result = s.show?.(); if (result) { await new Promise((r) => setTimeout(r, 60)); const r = result.getBoundingClientRect(); if (r.top < 60 || r.top > innerHeight - 260 || (r.bottom > innerHeight - 170 && r.top > innerHeight * .4)) scrollTo({ top: scrollY + r.top - 90, behavior: still() ? 'auto' : 'smooth' }); }
      T.skip = false; await sleep(Math.max(1500, reading(s.say) - (performance.now() - t0) * .5)); if (!live || my !== T.run) return;
    }
    removeEventListener('pxt:stop', off); put('Walk-through finished', finish);
  }

  // ---------------------------------------------------------------- 4. AI activity
  const real = window.fetch.bind(window);
  const NAMES = [[/sonnet-4-6/, 'Claude Sonnet 4.6 · AWS Bedrock'], [/claude-opus-5-6/, 'Claude Opus 5.6 · AWS Bedrock'], [/claude/i, 'Claude · AWS Bedrock'], [/gemini/i, 'Google Gemini'], [/^mock$/, 'Test mode']];
  let pill, timer, hide;
  const show = (title, sub, busy) => {
    if (doc.body.dataset.pill === 'off') return;
    if (!pill) { pill = el('div', 'pxt-ai'); pill.setAttribute('role', 'status'); pill.append(el('i'), el('span')); doc.body.append(pill); }
    pill.lastChild.replaceChildren(title, el('small', '', sub)); pill.classList.add('on'); pill.classList.toggle('busy', busy);
  };
  window.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input?.url || '';
    if (!/(^|\/)api\/(ai|demo-ai)\b/.test(url) || init?.method !== 'POST') return real(input, init);
    const t0 = performance.now(), secs = () => ((performance.now() - t0) / 1000).toFixed(1) + 's';
    clearTimeout(hide); clearInterval(timer); field.busy(true);
    show('AI is working', '', true); timer = setInterval(() => { if (pill) pill.querySelector('small').textContent = secs(); }, 100);
    const done = (title, sub, ok) => { clearInterval(timer); field.busy(false); aiAt = performance.now(); if (ok && win()) ringFrom(win(), true, 900); show(title, sub, false); hide = setTimeout(() => pill?.classList.remove('on'), 4200); };
    try {
      const res = await real(input, init);
      let j = {}; try { j = await res.clone().json(); } catch { /* not JSON */ }
      if (res.ok && j.ok) done(NAMES.find(([re]) => re.test(j.model || ''))?.[1] || (j.provider === 'OpenRouter' ? 'OpenRouter' : j.provider || 'AI'), `Answered in ${secs()}`, true);
      else done('AI unavailable', j.reason === 'rate_limited' ? 'Too many requests. Try again shortly.' : 'Using the built-in rules instead.');
      return res;
    } catch (e) { done('AI unavailable', 'Using the built-in rules instead.'); throw e; }
  };

  // ---------------------------------------------------------------- start
  function menus() {
    const about = doc.getElementById('about');
    doc.addEventListener('click', (e) => {
      if (e.target.closest?.('[data-about]')) about?.showModal();
      if (about?.open && (e.target === about || e.target.closest?.('[data-close]'))) about.close();
    });
    // on the way down: the demo rebuilds this list on click, so the button is gone by the time the click bubbles
    doc.addEventListener('click', (e) => { const p = doc.getElementById('tours'); if (p?.matches?.(':popover-open') && e.target.closest?.('#scenarios button')) p.hidePopover(); }, true);
    const pop = doc.getElementById('tours'), btn = doc.querySelector('[popovertarget=tours]'); if (!pop || !btn) return;
    pop.addEventListener('beforetoggle', (e) => {
      btn.setAttribute('aria-expanded', String(e.newState === 'open')); if (e.newState !== 'open' || innerWidth <= 700) { pop.style.cssText = ''; return; }
      const r = btn.getBoundingClientRect(), wide = Math.min(420, innerWidth - 32); pop.style.cssText = `width:${wide}px;left:${clamp(r.right - wide, 16, innerWidth - wide - 16)}px;top:${r.bottom + 10}px;max-height:${innerHeight - r.bottom - 26}px`;
    });
  }
  function start() {
    field.mount(); doc.body.append(cursor); menus(); mountPlayer(); takeAccent();
    addEventListener('pointerdown', (e) => { const b = e.target.closest?.('button,a,label,select'); press = { x: e.clientX, y: e.clientY, el: b }; if (snap) snap = capture(); }, true);
    addEventListener('keydown', (e) => { if (snap && (e.key === 'Enter' || e.key === ' ')) { const r = doc.activeElement?.getBoundingClientRect(); if (r) press = { x: r.left + r.width / 2, y: r.top + r.height / 2, el: doc.activeElement }; snap = capture(); } }, true);
    // keyboard and screen reader presses arrive as clicks without a pointer
    addEventListener('click', (e) => { if (snap && e.detail === 0) snap = capture(); }, true);
    const w = win(); if (w && doc.getElementById('scenarios') && !w.hasAttribute('data-static')) new MutationObserver(settle).observe(w, { childList: true });
    settle(); setTimeout(() => { quiet = false; snap = capture(); }, 700); root.classList.add('pxt-ready');
  }
  window.PXT = { lead, hold, script, ring: field.ring, ringFrom, busy: field.busy, still };
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start); else start();
})();
