# Shared inbox copilot demo

Interactive workflow demo for the **Shared Inbox Copilot** service by [Pixel AI Solutions](https://pixelaisolutions.com).
It is linked from the Services page next to the overview video.

## What it shows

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

Fixed rules and templates on invented data. Summaries, routing and drafts are simple pattern matching, not a language model. Nothing is ever sent, there is no real inbox, server or login, and nothing leaves the browser.
A live copilot connects the client's own inbox and systems, uses their categories, routing rules, response targets and tone of voice, and can use a language model with the same review steps.

## Run it

```sh
npm test        # engine tests (Node 20+)
npm start       # http://127.0.0.1:5180  (set PORT to change)
```

No dependencies and no build step. The site is the `public/` folder; `vercel.json` tells Vercel to serve it as plain static files.

## Files

| File | Purpose |
| --- | --- |
| `public/engine.js` | Routing, summaries, deadlines, drafts and their checks, ownership, approvals, rules, record, walk-throughs |
| `public/app.js` | Builds the page with safe DOM calls (typed text is never inserted as HTML) |
| `public/index.html`, `public/styles.css` | The page, in the Pixel AI Solutions style |
| `tests/engine.test.mjs` | Checks routing, filtering, summaries, deadlines, drafts, approvals, ownership, presence warnings, rules and every walk-through |
| `scripts/dev-server.mjs` | Local preview server only |
