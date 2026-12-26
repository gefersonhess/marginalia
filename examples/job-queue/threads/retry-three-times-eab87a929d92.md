---
thread: "eab87a929d92"
on: "retry three times"
started_in: 1
position: "595-612"
changed_in: 2
status: "resolved"
---

# On “retry three times”

> **Summary:** Growing delay, five attempts over about three hours, then the dead letter table. Billing is the exception.

### Maya · 2026-12-14 11:31 UTC · `159dd3869947`

Three is very few when a provider is down for an hour.

→ Side thread `159dd3869947`, 4 comments, resolved: Billing stops after two attempts and alerts someone.

### Omar · 2026-12-14 12:23 UTC · `61bb4fd57ae8`

↳ Reply to `159dd3869947`

A growing delay would cover that:

```mermaid
flowchart LR
  A["1 min"] --> B["5 min"] --> C["30 min"] --> D["2 h"]
```

### Ana · 2026-12-14 12:35 UTC · `1d17ccd1d546`

How long would that be in total?

### Agent · 2026-12-14 12:50 UTC · `233960ebdbba`

↳ Reply to `1d17ccd1d546`

Five attempts with those delays span about two hours and forty minutes. An outage longer than that sends the job to the dead letter table, where someone can run it again.

### Maya · 2026-12-14 13:05 UTC · `017d9c42feed`

Our longest outage this year was 95 minutes, so that's enough.

### Omar · 2026-12-14 13:14 UTC · `a676fc3417df`

Do we add jitter? Otherwise everything retries at the same second when the provider is back.

→ Side thread `a676fc3417df`, 1 comment, resolved: Yes, up to 20% at random.

### Ana · 2026-12-14 13:40 UTC · `a6d429dcd1a8`

↳ On “a growing delay”

Good. I'll write five attempts and the delays into the text.

## Side thread `159dd3869947` · resolved

Under Maya's comment “Three is very few when a provider is down for an hour.”

> **Summary:** Billing stops after two attempts and alerts someone.

### Omar · 2026-12-14 11:43 UTC · `3f4b914a75fd`

Billing can't retry freely, it could charge twice.

→ Side thread `3f4b914a75fd`, 2 comments, open.

### Maya · 2026-12-14 11:50 UTC · `2879106962b5`

Then two attempts, and someone gets an alert.

## Side thread `3f4b914a75fd` · open

Under Omar's comment “Billing can't retry freely, it could charge twice.”

### Ana · 2026-12-14 12:01 UTC · `2d343bddfa45`

Doesn't the idempotency key already prevent that?

### Omar · 2026-12-14 12:14 UTC · `7e7069389045`

Not for invoices. That's still open in the thread on “at least once”.

## Side thread `a676fc3417df` · resolved

Under Omar's comment “Do we add jitter? Otherwise everything retries at the same second when the provi…”

> **Summary:** Yes, up to 20% at random.

### Ana · 2026-12-14 13:27 UTC · `668625679a72`

Yes. 20% is what the HTTP client uses too.
