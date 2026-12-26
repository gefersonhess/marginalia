---
version: 3
by: "Ana"
date: "2026-12-14 14:44 UTC"
note: "How often jobs get lost"
---

# Durable job queue

## Motivation

Deploys currently lose queued jobs. The queue lives in memory, so every restart empties it. Eleven deploys lost at least one job last month, and operators re-run them by hand.

## Goals

- A job that was accepted must run **at least once**, even if every worker restarts.
- Operators can see what is waiting, running and failed.

Ordering is not a goal. Jobs may run in any order.

## Design

Workers lease jobs from a table instead of taking them from memory. A lease marks the job as taken and records when it expires.

```mermaid
flowchart LR
  A["Waiting"] --> B["Leased"]
  B --> C["Done"]
  B --> D["Dead letter"]
```

Failed jobs are retried with a growing delay. After five attempts a job moves to a dead letter table, where it stays until someone looks at it.

How long should a lease last? Too short, and two workers run the same job.
