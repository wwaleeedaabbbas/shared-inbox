# Shared inbox copilot demo

Interactive workflow demo for the **Shared Inbox Copilot** service by [Pixel AI Solutions](https://pixelaisolutions.com).
It is linked from the Services page next to the overview video.

## What it shows

- **The AI reads every thread**: a summary, what the customer wants, references, amounts, dates and deadlines, tone, urgency, and what to check before replying.
- **Routing stays rules-first**: when no rule matches, a confident AI reading routes the email (and says why); when the AI disagrees with a rule, it only suggests, and a person accepts with one click.
- **Policy-aware drafts and one-click rewrites** (friendlier, more formal, shorter). The guardrails still apply: a refund promise still goes to a team lead, and gaps like [add date] still block sending.
- **Paste a whole email** and the sender and subject are filled in automatically.

A shared support inbox for a fictional property company, **Larkspur Property Services**, with two agents and a team lead.
The sample time is fixed at Tuesday 1 Dec, 10:00, and a demo control can skip ahead an hour at a time.

- **Routing with a reason**: each email is matched to a category by keyword rules and given a default owner. The thread says which words matched. Anything unmatched waits for triage instead of being guessed
- **Filtered, not deleted**: automatic replies and similar mail are moved out of the queue, and can be restored
- **Summaries**: the ask, references (invoice, shipment and order numbers), amounts, the flat or unit, tone and any deadline the customer gave, plus earlier contact from the same sender
- **Deadlines flagged before they slip**: each category has a response target (urgent maintenance is shorter), combined with any date the customer asked for. Threads at risk or overdue are listed first, and skipping ahead shows them slip
- **Drafts for review**: every thread has a prepared reply. A reply with a gap such as `[add date]` cannot be sent. A reply with risky wording (refund, guarantee, liability) goes to a team lead, as do all complaints from agents
- **One owner per thread**: only the owner or a team lead can edit, send or resolve. Opening a thread a teammate has open shows a warning
- **Corrections on record**: changing a category, reassigning a thread, sending a reply back and every blocked attempt are recorded
- **Customer replies** reopen a thread, summarise it again and restart its clock
- **Routing rules** a team lead can edit; changes apply to new email only
- **Brand colour** switcher

Five guided walk-throughs play real actions through the same rules as a click.

## What it is not

Invented sample data, and a public demo: please do not paste confidential material. The AI only sees what each feature sends it (described above), and a person stays in control of every action.

## AI setup (Gemini, with OpenRouter as fallback)

The page calls `/api/ai`, a small Vercel function in `api/ai.js` (shared provider code in `api/_llm.js`). Keys are set in Vercel, never in the code:

| Variable | Where to get it | Notes |
| --- | --- | --- |
| `GEMINI_API_KEY` | Google AI Studio | Primary. Model: `GEMINI_MODEL` (optional, default `gemini-flash-latest`) |
| `OPENROUTER_API_KEY` | openrouter.ai | Used when Gemini fails or is rate limited. Model: `OPENROUTER_MODEL` (optional, default `openrouter/free`) |

Vercel: Project → Settings → Environment Variables → add the keys for Production → redeploy. With no keys the demo still works: it shows "AI off" and uses its built-in engine.

Safeguards: prompts are fixed on the server and user content is treated as data; inputs are size-capped; only same-site requests are accepted; a best-effort rate limit applies per visitor; nothing is logged.

Local preview with the AI: put the keys in `.env.local` (git-ignored) and run `npm start`. To test the screens without keys, run with `AI_MOCK=1`, which returns canned answers (never set this on Vercel).

## Run it

```sh
npm test        # engine and AI-integration tests (Node 20+)
npm start       # http://127.0.0.1:5180  (set PORT to change)
```

No dependencies and no build step. The site is the `public/` folder; `vercel.json` tells Vercel to serve it as plain static files.

## Files

| File | Purpose |
| --- | --- |
| `public/engine.js` | Routing, summaries, deadlines, drafts and their checks, ownership, approvals, rules, record, walk-throughs |
| `api/ai.js`, `api/_llm.js` | The AI endpoint: fixed prompts, validation, Gemini then OpenRouter, rate limit |
| `public/ai-client.js` | Browser side of the AI calls |
| `public/app.js` | Builds the page with safe DOM calls (typed text is never inserted as HTML) |
| `public/index.html`, `public/styles.css` | The page, in the Pixel AI Solutions style |
| `tests/engine.test.mjs` | Checks routing, filtering, summaries, deadlines, drafts, approvals, ownership, presence warnings, rules and every walk-through |
| `scripts/dev-server.mjs` | Local preview server only |
