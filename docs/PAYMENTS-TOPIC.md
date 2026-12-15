# Topic 6: "How payments stay correct" (idempotency, outbox, sagas, ledgers)

> Status: building, 2026-12-15. Ranked #2 in ROADMAP §5. Lab design follows the RAG-review rules (memory: feedback-lab-usability): entry point, one plain diagnosis with "fix it here", "next failing", nothing hidden.

**One-sentence model:** in a payment system every network call can fail *after* it succeeded, so every step must be safe to repeat (idempotency), every side effect must be recorded before it's announced (outbox), multi-step flows need an undo for each step (sagas), money moves only as balanced, append-only entries (ledger), and a reconciler checks everything against the bank.

## What interviews ask (research, 2026)

Interviews are failure-first:
- **Charging twice:** a timeout after the PSP already charged, then a retry.
  - Fix: an idempotency key stored *before* calling the PSP.
  - When the outcome is unknown, retry with the same key or query the PSP for status.
- **Webhooks are at-least-once and out of order.**
  - Dedupe by event ID.
  - Make the state machine refuse regressions (succeeded must never become failed).
- **The dual-write problem:** the order is committed, then the publish fails.
  - Fix: a transactional outbox plus a relay.
  - The relay is at-least-once, so consumers must be idempotent.
- **Sagas across services:** each step needs a compensating action (e.g. refund when stock runs out).
  - Orchestration vs choreography.
  - Why not two-phase commit.
- **The ledger:**
  - double-entry and append-only;
  - integer minor units, never floats;
  - correct mistakes with reversing entries.
- **Overdraft:**
  - the race: read balance, check, debit, run concurrently;
  - fix: a conditional update or `SELECT … FOR UPDATE`;
  - hot accounts.
- **Reconciliation** against the PSP's settlement file. "Exactly once" = at-least-once + idempotency + reconciliation.

Sources: techinterview.org ("never double-charge", wallet LLD), PracHub payment-systems concept, dev.to payment system design posts, systemdesign.academy, microservices interview guides on saga/outbox (2026).

## The simulation (honest about what it is)

The lab runs a seeded Monte Carlo simulation. For each config it plays **400 checkout attempts** at Fernhill Pay's shop (customer → checkout API → payments DB → PSP → webhooks → outbox/relay → Kafka → fulfilment and email consumers; plus a wallet/ledger service). Faults are injected at realistic rates:
- double-clicks;
- the PSP response lost after a successful charge;
- PSP brownouts;
- webhooks duplicated or arriving out of order;
- a crash between commit and publish;
- consumer redelivery;
- items going out of stock after the charge;
- concurrent wallet debits;
- float rounding.

Each attempt's path is computed step by step from the config (no hand-scripted outcomes), so the lessons come from the mechanics:
- a retry without a key *does* create a second charge;
- an outbox *does* survive the crash.

**Every attempt keeps a timeline**, so the lab can show any failing one as a sequence diagram.

## Lab: "Payments Lab"

**Board (modular):**
- **Request path:** Customer → Checkout API → Payments DB → PSP.
- **Async path:** Webhooks → Outbox relay → Kafka → Fulfilment and Email consumers.
- **Money path:** Wallet → Ledger → Reconciler.
- Stages are always visible and dimmed when off. Each card shows its incident count.

**Settings:**

| Area | Settings |
|---|---|
| Client | Retries on timeout (off / immediate / backoff with jitter) |
| API | Idempotency key: off / key checked / key stored before the PSP call with the response cached |
| Unknown outcomes | Treat as failed / retry with the same key / query the PSP |
| Webhook handler | Dedupe by event ID; monotonic state machine (no regressions) |
| Publishing | Dual write vs transactional outbox |
| Consumers | Naive vs idempotent (processed-message table) |
| Checkout saga | No compensation vs compensating refunds |
| Ledger | Single balance column vs double-entry append-only; float vs integer cents |
| Wallet concurrency | Read-check-write / `SELECT … FOR UPDATE` / conditional update |
| Reconciler | Off / nightly against the PSP settlement file |

**Faults panel:** sliders for each fault rate, so the reader can make each failure rarer or more frequent.

**Incidents (the scorecard, 5 headline numbers):**
- customers charged twice;
- payments in an unknown state (charged, order not paid);
- broken orders (paid, never shipped);
- duplicate side effects (two emails or shipments);
- money errors (overdrafts, ledger out of balance, cents lost).

**p95 latency** is shown alongside.

**Diagnosis box:**
- what broke, at which stage, what to try, and a **Fix it here** button that opens and highlights the setting;
- **Next incident ›** steps through failing attempts;
- the **"This attempt"** tab shows the sequence diagram of the selected attempt, with the failing step marked.

**Challenges (12):**

| # | Challenge | Pattern |
|---|---|---|
| 1 | The double click | Idempotency keys |
| 2 | Timeout after success | Unknown outcome: same key / query status |
| 3 | Webhook arrives twice | Dedupe by event ID |
| 4 | Succeeded, then failed | Out-of-order webhooks: monotonic state machine |
| 5 | Paid, never shipped | Dual write → transactional outbox |
| 6 | Two confirmation emails | Idempotent consumers |
| 7 | Charged, out of stock | Saga with compensation |
| 8 | The overdraft race | Conditional update / row lock |
| 9 | Where did the cent go? | Integer minor units, double-entry |
| 10 | Retry storm | Backoff + jitter, retry budget during a PSP brownout |
| 11 | Stuck in PROCESSING | Reconciliation |
| 12 | Ship it | Zero incidents under a p95 budget |

## Explain (about 14 steps, 3 parts)

The Explain tab uses one scene: a sequence diagram (swimlanes) of a single checkout, with the failure being taught injected.

1. **Why payments are hard:**
   - a network call can fail after it succeeded;
   - the double click;
   - idempotency keys;
   - unknown outcomes.
2. **Events you can trust:**
   - webhooks (duplicates, order);
   - the dual-write problem and the outbox;
   - idempotent consumers;
   - sagas and compensation.
3. **Money itself:**
   - double-entry ledgers;
   - integer cents;
   - the overdraft race;
   - reconciliation;
   - "exactly once" is a combination.

## Work split

- **Claude:** the engine (simulation, timelines, metrics, challenges, tests), the lab UI and the Explain text.
- **Gemini:** the scene renderer (sequence diagram on the engine's timelines) and the Reference + quiz.
