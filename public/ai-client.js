// Browser side of the inbox AI: status check, reading a thread, and writing or rewriting a draft.
export async function aiStatus() {
  try {
    const r = await fetch('/api/ai', { cache: 'no-store' }); if (!r.ok) return { live: false };
    const j = await r.json(); const p = j.providers || {};
    return { live: Boolean(p.bedrock || p.openrouter || p.gemini), label: p.bedrock ? 'Claude' : p.openrouter ? 'OpenRouter' : p.gemini ? 'Gemini' : null };
  } catch { return { live: false }; }
}

async function post(body) {
  const r = await fetch('/api/ai', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  let j = {}; try { j = await r.json(); } catch { /* not JSON */ }
  if (!r.ok || !j.ok) { const e = new Error(j.reason || `http_${r.status}`); e.reason = j.reason || `http_${r.status}`; throw e; }
  return j;
}

export const emailOf = (t) => ({ from: t.fromName, subject: t.subject, messages: t.messages.slice(-5).map((m) => ({ dir: m.dir, from: m.from, text: m.text })) });
export const aiTriage = (t, categories, agent) => post({ task: 'triage', email: emailOf(t), categories, agent });
export const aiDraft = (t, tone, agent, current) => post({ task: 'draft', email: emailOf(t), category: t.category, tone, agent, current });

// "From: Name <a@b.com>\nSubject: ...\n\nbody" -> {from, email, subject, body}
export function parseEmail(raw) {
  const text = String(raw || '').replace(/\r/g, ''); const head = {}; const lines = text.split('\n'); let i = 0;
  for (; i < Math.min(lines.length, 12); i++) {
    const m = lines[i].match(/^(from|subject|to|date|sent|cc)\s*:\s*(.*)$/i); if (!m) { if (lines[i].trim() === '' && Object.keys(head).length) { i++; break; } if (Object.keys(head).length) break; continue; }
    head[m[1].toLowerCase()] = m[2].trim();
  }
  const body = (Object.keys(head).length ? lines.slice(i) : lines).join('\n').trim();
  const fm = (head.from || '').match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>/); const name = fm ? fm[1].trim() : (head.from || '').replace(/<.*>/, '').trim();
  return { from: name || (fm ? fm[2].split('@')[0] : ''), email: fm ? fm[2] : (/\S+@\S+/.test(head.from || '') ? head.from.match(/\S+@\S+/)[0] : undefined), subject: head.subject || '', body };
}
