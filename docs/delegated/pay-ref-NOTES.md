# Notes: Payments Reference & Quiz (`src/topics/payments/reference.tsx`)

## What was built

- Created [`src/topics/payments/reference.tsx`](../../src/topics/payments/reference.tsx) as a server module (no `"use client"`), exporting:
  - `reference: RefSection[]` — 10 sections in the exact requested order, each wrapped in `<Prose>` with a single-sentence search `description` (`<= 155` chars):
    1. `flow` — `"A card payment, end to end"` (`322` words; description `148` chars; 6 actors, authorise/capture/settle/payout, 7-state table `created → processing → requires_action → succeeded / failed → refunded / disputed`, sync reply vs webhook source-of-truth callout; links to `/payments/lab`)
    2. `idempotency` — `"Idempotency keys"` (`315` words; description `150` chars; client key generation, scope, DB storage before PSP call with `UNIQUE`, in-flight lock, canonical `req_hash` mismatch check, response replay, expiry, and 15-line handler pseudocode; links to `/payments/lab`)
    3. `unknown-outcomes` — `"Timeouts and unknown outcomes"` (`312` words; description `151` chars; why timeout != failed, three resolution answers, exponential backoff + jitter + retry budgets, 5-row retryability table with `.yes`/`.no` cells, and resolving `processing`; links to `/payments/lab`)
    4. `webhooks` — `"Webhooks"` (`240` words; description `151` chars; HMAC signature + replay timestamp check, `event_id` unique deduplication, monotonic state machine for out-of-order events, fast `200 OK` + async processing, and outage recovery; links to `/payments/lab`)
    5. `outbox` — `"The dual-write problem and the outbox"` (`272` words; description `152` chars; commit-then-publish vs publish-then-commit, transactional outbox + relay, polling vs CDC table, per-aggregate ordering, inbox/`processed_messages`, and why 2PC/XA is rarely used; links to `/payments/lab`)
    6. `sagas` — `"Sagas and compensation"` (`232` words; description `151` chars; checkout saga table reserve/charge/ship -> release/refund/cancel, orchestration vs choreography table, idempotent compensations, semantic locks, and honest pending UX states; links to `/payments/lab`)
    7. `ledger` — `"Ledgers and money"` (`280` words; description `153` chars; zero-sum double-entry, append-only reversing entries, derived balances, integer minor units vs IEEE-754 float drift, ISO-4217 exponents + half-to-even rounding + split remainder allocation, and a worked `$100.00` charge / `$2.90` fee table; links to `/payments/lab`)
    8. `concurrency` — `"Balances under concurrency"` (`285` words; description `147` chars; 4-step overdraft race timeline, atomic `UPDATE` snippet + 4-row fixes table covering conditional update, `SELECT … FOR UPDATE`, optimistic versioning, and serializable isolation, plus hot-account sharding/batching callout; links to `/payments/lab`)
    9. `reconciliation` — `"Reconciliation"` (`245` words; description `154` chars; three-way ledger vs PSP settlement file vs bank statement comparison, 4-row breaks table, T+1 timing, auto-resolution vs manual queue, and the composite “exactly once” equation; links to `/payments/lab`)
    10. `glossary` — `"Glossary"` (`730` words; description `149` chars; all 41 requested `<dt>`/`<dd>` terms)
  - `quiz: QuizQuestion[]` — 8 production-scenario questions (`Idempotency`, `Webhooks`, `Transactional outbox`, `Idempotent consumers`, `Sagas`, `Concurrency`, `Ledgers & money`, `Reconciliation`), 3 options each (`24` total), every option with a `why` explanation and exactly one `right: true` (correct indices distributed across `1, 2, 0, 0, 1, 1, 0, 2`).

## Decisions

- **Format, tone, and length:** Matched [`src/topics/rag/reference.tsx`](../../src/topics/rag/reference.tsx) and [`src/topics/kubernetes/reference.tsx`](../../src/topics/kubernetes/reference.tsx), favouring compact tables, bullet lists, and short `<pre><code>` blocks so sections 1–9 stay between `232` and `322` words (`<= 400`).
- **Narrow-table CSS constraint:** [`src/components/content/content.module.css`](../../src/components/content/content.module.css) sets `white-space: nowrap` on `td code`. To keep tables from overflowing horizontally, the full conditional `UPDATE` SQL statement in `concurrency` sits in a scrollable `<pre><code>` block while table `<code>` spans stay at `<= 20` characters.
- **Idempotency handler edge case:** In the 15-line pseudocode, the in-flight lock carries a `lease` so a handler crash mid-PSP-call does not strand retries behind a permanent `409 Conflict`; expired locks and `processing` rows fall through to `resolveViaPspLookup(key)` instead of deleting the key.
- **Double-entry sign convention:** Used debit-positive / credit-negative (`+9,710`, `+290`, `−10,000`, summing to `0`) in the worked fee example and noted that splitting gross capture and fee deduction into two linked zero-sum transactions is an equivalent alternative.
- **JSX whitespace and entities:** Used typographic apostrophes (`’`) and quotes (`“...”`) in prose, plain code strings inside `<code>` / `<pre>`, and explicit `{" "}` around inline JSX elements (`0` `&apos;`/`&quot;` entities and `0` tag spacing collisions).
- **Spelling consistency:** Used British prose spelling (`authorise`, `authorisation`, `fulfilment`, `cancelled`, `finalise`, `serialised`, `synchronised`, `randomising`) matching existing topics and [`docs/PAYMENTS-TOPIC.md`](../PAYMENTS-TOPIC.md), while keeping standard API/SQL identifiers (`requires_action`, `processing`, `succeeded`, `serializable`).

## Numbers and claims that are illustrative or less certain

- **Actor grouping and PSP/acquirer overlap:** Treating "PSP / acquirer" as one combined actor simplifies real-world payment setups where a gateway/PSP routes to a separate acquiring bank, or where 3DS access-control servers (ACS) sit alongside the issuer; noted inline that PSPs often pair with or act as an acquiring bank.
- **Example lease, timeout, and retry timings:** The `35s` idempotency lock lease in `idempotency`, `1 s, 2 s, 4 s` backoff examples and `~10–20%` retry budget rule of thumb in `unknown-outcomes`, `~5 minutes` webhook replay tolerance and `24–72 hours` webhook/idempotency retention windows, and `"3–5 business days"` customer refund notice in `sagas` are illustrative industry conventions/ballparks rather than fixed standards—actual thresholds depend on each PSP’s API contract and SLA.
- **Retryability HTTP status table:** Mapping `429/502/503/504` as retryable and `400/401/402/403/409/422` as non-retryable reflects common REST payment conventions; specific PSPs occasionally use other 4xx codes for card declines or idempotency conflicts, and `408`/`500` retryability depends on idempotency guarantees.
- **Settlement cadence (`T+1`):** Card settlement files commonly arrive next business day (`T+1`), though weekends, bank holidays, alternative payment methods, and cross-border corridors regularly extend settlement to `T+2` or longer.
- **Worked ledger fee (`$100.00` charge, `$2.90` fee):** Labelled as a worked example (`2.9%` example fee); whether a PSP refunds its processing fee when a merchant issues a full refund depends on contract terms and was intentionally not assumed.
- **SQL error code (`40001`) and sharding count (`fee_0…fee_15`):** `40001` is the SQL-standard / PostgreSQL serialization-failure code (other engines use different error codes/classes); `16` buckets for a hot account is an arbitrary illustrative shard count.
- **Payment state enum (`created`, `processing`, `requires_action`, `succeeded`, `failed`, `refunded`, `disputed`):** Follows the brief’s required lifecycle; real PSPs may introduce extra states (e.g. `requires_capture`, `canceled`, `partially_refunded`) or disallow direct transitions depending on capture mode.
- **Live Next.js route rendering:** Because `src/topics/payments/content.tsx`, `src/topics/registry.ts`, and `src/topics/index.ts` are outside this brief’s scope and untouched, `/payments/reference/*` and `/payments/quiz` could not be rendered live in a browser.

## Checks

Ran after the final edit to [`src/topics/payments/reference.tsx`](../../src/topics/payments/reference.tsx):

- `npx next typegen && npx tsc --noEmit` — passed (`exit code 0`, `✓ Types generated successfully`, `0` TypeScript errors).
- `npx eslint src/topics/payments` — passed (`exit code 0`, `0` errors, `0` warnings).
- Node markup & content check (`typescript.transpileModule` + `react-dom/server` `renderToStaticMarkup`) — verified all 10 sections in order wrapped in `<Prose>`, `147–154` char descriptions (`<= 155`), `232–322` words in sections 1–9 (`<= 400`), `730` words and all `41` `<dt>` terms in `glossary`, max `<td><code>` length `20`, `0` `&apos;`/`&quot;` entities, `0` inline tag spacing collisions, and all `8` quiz questions (`3` options each, `1` `right: true`, `0` empty `why`).
- Removed generated `.next` and `next-env.d.ts` afterwards so only [`src/topics/payments/reference.tsx`](../../src/topics/payments/reference.tsx) and `docs/delegated/NOTES.md` remain created.
