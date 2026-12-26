---
marginalia: 1
document: "Durable job queue"
---

# Durable job queue

Version 3 · 3 open, 3 resolved · [Current text](document.md)

A discussion exported from [Marginalia](https://github.com/gefersonhess/marginalia). Read a thread's summary first, and its file for the reasons. An id such as `5d0e97a4c1b2` never changes, and is the same in every file.

## Open

- [at least once](<threads/at-least-once-60c768763252.md>)
  `60c768763252` · 5 comments · Omar, Maya, Ana
- [The diagram](<threads/diagram-dd0a086c4093.md>)
  `dd0a086c4093` · 1 comment · Omar
- [How long should a lease last?](<threads/how-long-should-a-lease-last-a0424fe88e5e.md>)
  `a0424fe88e5e` · 4 comments · Ana, Omar, Maya

## Resolved

- [operators re-run the missing jobs by hand](<threads/operators-re-run-the-missing-jobs-by-393f72db059c.md>)
  `393f72db059c` · 3 comments · Maya, Omar, Ana
  **It happened on eleven deploys last month. The number is in the text now.**
- [Ordering is not a goal](<threads/ordering-is-not-a-goal-23e013f8d2b9.md>)
  `23e013f8d2b9` · 3 comments · Maya, Ana
  **Agreed. Only email needs an order, and it can chain its own jobs.**
- [retry three times](<threads/retry-three-times-eab87a929d92.md>)
  `eab87a929d92` · 12 comments · Maya, Omar, Ana, Agent · text changed in version 2
  **Growing delay, five attempts over about three hours, then the dead letter table. Billing is the exception.**
