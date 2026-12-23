// Shows what the AI is doing: which model is working, for how long, and which one answered.
(() => {
  const real = window.fetch.bind(window);
  const NAMES = [[/claude-opus-5-6/, 'Claude Opus 5.6 · AWS Bedrock'], [/claude-opus-5-5/, 'Claude Opus 5.5 · AWS Bedrock'], [/claude/i, 'Claude · AWS Bedrock'], [/gemini/i, 'Google Gemini'], [/^mock$/, 'Test mode']];
  let pill, timer, hide;
  const show = (title, sub, busy) => {
    if (!pill) { pill = document.createElement('div'); pill.className = 'pxt-ai'; pill.setAttribute('role', 'status'); pill.append(document.createElement('i'), document.createElement('span')); document.body.append(pill); }
    const small = document.createElement('small'); small.textContent = sub;
    pill.lastChild.replaceChildren(title, small); pill.classList.add('on'); pill.classList.toggle('busy', busy);
  };
  window.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input?.url || '';
    if (!/(^|\/)api\/(ai|demo-ai)\b/.test(url) || init?.method !== 'POST') return real(input, init);
    const t0 = performance.now(); const secs = () => ((performance.now() - t0) / 1000).toFixed(1) + 's';
    clearTimeout(hide); clearInterval(timer);
    show('AI is working…', secs(), true); timer = setInterval(() => show('AI is working…', secs(), true), 100);
    const done = (title, sub) => { clearInterval(timer); show(title, sub, false); hide = setTimeout(() => pill.classList.remove('on'), 4200); };
    try {
      const res = await real(input, init);
      let j = {}; try { j = await res.clone().json(); } catch { /* not JSON */ }
      if (res.ok && j.ok) { const name = NAMES.find(([re]) => re.test(j.model || ''))?.[1] || (j.provider === 'OpenRouter' ? `OpenRouter · ${j.model || ''}` : j.provider || 'AI'); done(name, `Answered in ${secs()}`); }
      else done('AI unavailable', j.reason === 'rate_limited' ? 'Too many requests. Try again shortly.' : 'Using the built-in rules instead.');
      return res;
    } catch (e) { done('AI unavailable', 'Using the built-in rules instead.'); throw e; }
  };
})();
