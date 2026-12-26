---
thread: "60c768763252"
on: "at least once"
started_in: 1
position: "208-221"
status: "open"
---

# On “at least once”

### Omar · 2026-12-14 09:50 UTC · `e74723626a8c`

So a job can run twice. Do all handlers cope with that?

### Maya · 2026-12-14 10:04 UTC · `dd9a65a334ed`

Email and exports do. Billing doesn't, it would charge twice.

→ Side thread `dd9a65a334ed`, 2 comments, open.

### Ana · 2026-12-14 10:41 UTC · `1a6edb96ca93`

↳ Reply to `dd9a65a334ed`

Then handlers must be safe to run twice, and we list the ones that aren't yet.

## Side thread `dd9a65a334ed` · open

Under Maya's comment “Email and exports do. Billing doesn't, it would charge twice.”

### Omar · 2026-12-14 10:15 UTC · `18ed37fe620c`

It has an idempotency key since May, no?

### Maya · 2026-12-14 10:28 UTC · `d1f4c18fad08`

Only for cards, not for invoices.
