# Notes on `src/topics/agents/reference.tsx`

## What was written

Created `src/topics/agents/reference.tsx` (server module, no `"use client"`) exporting:

- `reference: RefSection[]` — 11 sections in the exact requested order, each wrapped in `<Prose>`, with one-sentence `description` values between 139 and 150 characters (`<= 155`):
  1. `loop` — **The agent loop** (~290 words): harness vs model split, four message roles, turns/steps, stop conditions, 13-line budget-capped loop pseudocode, and agent vs fixed workflow trade-offs.
  2. `tools-mcp` — **Function calling and MCP** (~272 words): function calling vs MCP JSON-RPC discovery/execution, host/client/server roles, `stdio` and `Streamable HTTP` transports, direct functions vs MCP table, and why exposing 50–60 tools hurts selection accuracy and turn cost.
  3. `tool-design` — **Designing tools** (~303 words): narrow scope, clear usage descriptions, strict JSON schemas (`enum`, `format`, `pattern`, numeric bounds, `additionalProperties: false`), harness validation returning corrective errors as tool observations, concise/paginated outputs, read/write split, idempotency keys, dry runs, and a bad vs good `issue_refund` snippet.
  4. `budgets` — **Budgets and stop conditions** (~310 words): step, token, time, and cost caps; sizing to the longest valid workflow; `(tool_name, canonical_args)` loop detection; stop/handoff behaviour at caps; and an explicitly labelled worked cost example (`prefix + avg_history × turns × rate`).
  5. `errors` — **Tool errors and retries** (~298 words): transient vs permanent error table (`429`/`5xx`, read timeouts, keyed write timeouts, `400`/`422`, `404`, `401`/`403`), harness backoff + jitter vs model-facing errors, write timeouts requiring persisted idempotency keys, and step checkpointing / durable execution.
  6. `context` — **Context management** (~248 words): the four prompt consumers, lost in the middle, big-output trade-off table (narrower queries, pagination, summarisation, hard truncation), history compaction, and short-term vs long-term memory.
  7. `injection` — **Prompt injection** (~245 words): direct vs indirect injection, single-channel limitation of prompt-only defences, spotlighting trade-offs, Simon Willison’s "lethal trifecta" callout, and structural defences (dual-LLM quarantined reader, plan-then-execute / CaMeL-style capability designs, taint tracking, least privilege & egress allowlists).
  8. `guardrails` — **Guardrails and permissions** (~252 words): why the system prompt is not a security boundary, policy enforced in tool code, least-privilege / read-only DB roles for text-to-SQL, egress allowlists, execution sandboxes, input/output checks, audit logs, and a Risk → Control → Where-it-lives table.
  9. `humans` — **Humans in the loop** (~204 words): risk calibration (reversibility, blast radius, value/provenance), approval fatigue callout, async checkpoint/resume approvals, structured handoffs, and reviewer UI requirements.
  10. `evals` — **Evals, traces and cost** (~242 words): outcome vs trajectory evals, turning production traces into regression tests, LLM-as-judge caveats and CI gates, core metrics table (success, harmful actions, broken runs, tool error rate, cost/task, p95 excluding human wait, review rate), and small/large model routing.
  11. `glossary` — **Glossary** (~727 words): `<dl>` entries for all 41 topic terms listed in `BRIEF.md`.
- `quiz: QuizQuestion[]` — 8 production judgement scenarios (3 options each, each with a `why` explanation and one `right: true`): loop control, idempotency on write timeout, MCP tool scoping, PDF indirect prompt injection, text-to-SQL `DELETE` / least privilege, prompt-only refund policy bypass, approval fatigue, and model routing.

## Decisions made

- **Component parity with existing reference files:** Imported `{ Callout, Prose }` from `@/components/content` (plus `Link` from `next/link`), matching `payments/reference.tsx`, `rag/reference.tsx`, and `kubernetes/reference.tsx`, and kept term definitions in `glossary` rather than adding inline `<Term>` tooltips inside dense reference prose.
- **Lab and cross-topic links:** Included `<Link href="/agents/lab">Agents Lab</Link>` in sections 1–10 because each maps directly to Agents Lab cards and challenges in `docs/AGENTS-TOPIC.md`. Added two existing-route cross-links where directly relevant: `/payments/reference/idempotency` (verified `id: "idempotency"` in `src/topics/payments/reference.tsx`) and `/llm-internals` (verified `slug: "llm-internals"` in `src/topics/registry.ts`).
- **Tool naming alignment:** Used the Juniper Travel tool names from `docs/AGENTS-TOPIC.md` (`search_flights`, `issue_refund`, `get_order`, `run_sql`, `send_email`) in examples and quiz scenarios so Explain, Lab, Reference, and Quiz read as one coherent system.
- **JSX formatting:** Followed typographic apostrophes/quotes (`’`, `“…”`) and explicit `{" "}` spacing around every inline tag (`<strong>`, `<code>`, `<Link>`).

## Claims and numbers to review (less than certain)

- **Worked cost example and cap heuristics (`budgets`):** `1,000` system tokens, `1,500` schema tokens (9 tools), `1,500` average history tokens/turn, `150` output tokens/turn, and `$2.50 / 1M` input + `$10.00 / 1M` output (`$0.069/ticket`) are synthetic illustrative numbers, not measurements from a specific provider or model. Likewise, capping a 6-turn workflow at `~10` turns and breaking after `2–3` identical calls are engineering heuristics rather than fixed standards.
- **MCP transport wording (`tools-mcp`, `glossary`):** Named `stdio` and `Streamable HTTP` per the current public MCP specification and `BRIEF.md`; older MCP implementations that still use the legacy HTTP+SSE transport are not discussed to keep the reference concise.
- **Spotlighting and CaMeL summaries (`injection`, `glossary`):** Summarised "spotlighting" (delimiters/encoding of untrusted text) qualitatively as lowering hijack rates without eliminating them, without asserting a paper-specific benchmark figure. Summarised CaMeL-style designs at a conceptual level ("fixed control plan before reading untrusted data, or capability tags so untrusted strings cannot alter which tools run") without delving into interpreter internals.
- **Prompt caching note (`budgets`):** Stated only that prompt caching can discount repeated static prefixes "when supported", without quoting vendor-specific cache discounts or minimum prefix token thresholds.
- **Scenario figures (`tools-mcp`, `humans`, `quiz`):** Numbers such as `50 or 60 tools`, `400` daily approvals, `$3` loop bill, `$120`/`$240`/`$450`/`$1,800` refunds, `30-day / $200` policy, `6-turn` rebooking, and `5 s` to `30 s` timeouts are illustrative scenario parameters drawn from `BRIEF.md` and `docs/AGENTS-TOPIC.md`.
