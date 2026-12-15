# Payments Explain Scene — Implementation Notes

## What was built

- **`src/engines/payments/scene.ts`**: `PaymentsScene implements Engine<PaymentsSceneState>` (`viewBox = "0 0 720 420"`), exporting `PaymentsSceneState`, `PaymentsSceneMetrics`, `PaymentsSceneView`, `PaymentsBannerView`, and `LANE_ORDER`.
  - `setState` merges `config` onto `DEFAULT_CONFIG` and `faults` onto `NO_FAULTS`, auto-injects `pick.fault` (`= 1`) when `pick.fault` is set and its merged fault probability is `<= 0`, runs `simulate()`, selects the target attempt (`pick.id`, `pick.fault`, or `pick.clean`, defaulting to the first clean `"card"` attempt), collects active lanes in canonical order, and resets the playback clock.
  - `update(dt)` steps through the attempt's `steps` at `stepS` (default `0.9 s`) per step, holds for `holdS` (default `3 s`), and loops modulo `totalSteps * stepS + holdS`. Under `EngineOptions.reducedMotion`, all steps and the outcome card render immediately on frame `0`.
  - `metrics()` returns `{ outcome, incidents, charges, latencyMs, stepIndex, totalSteps }`, with `charges` counting steps whose `label.startsWith("charged")` and `stepIndex` tracking progress from `0` up to `totalSteps` once all steps are revealed.
  - `describe()` returns two plain sentences summarizing the checkout method, amount, injected faults, outcome, latency, and first incident's `detail` (or `"No incidents."`).
- **`src/engines/payments/scene-render.ts`**: Pure `renderPayments(view, theme)` SVG renderer inside `0 0 720 420` with `& < > "` escaping on all text and theme colours and no DOM, browser, Node, or randomness dependencies:
  - **Top strip (`y 2–15`)**: checkout method and amount caption on the left (`+N earlier` indicator when `> 26` steps are revealed), plus a top-right fault banner pill (`"No faults"` or plain-English fault label).
  - **Swimlanes (`x 20–700`, headers `y 17–39`, dashed lifelines to `y 360`)**: renders only the lanes used by the selected attempt in canonical order (`Customer`, `Checkout API`, `Payments DB`, `PSP`, `Webhooks`, `Kafka`, `Fulfilment`, `Email`, `Wallet`, `Ledger`, `Reconciler`).
  - **Sequence rows (`y 52–354`)**: evenly spaced horizontal arrows (shrinking down to fit 26 rows; showing the latest 26 rows when an attempt exceeds 26 steps), styled by kind (`call` solid `ink`, `reply` dashed `muted` with open chevron, `event` solid `accent` with open arrowhead, `fail` `bad` with `✕`, `fix` `ok` with `✓`, `note` muted note box on self-steps or dashed muted arrow). Self-loops (`from === to`) flip left on rightmost lanes (`lx > 440`) so labels stay inside the viewBox. The newest step during its `stepS` window is drawn bolder with a travelling dot.
  - **Outcome card (`y 368–414`)**: shows a muted `"…"` until all steps are revealed, then renders the outcome pill (`Paid` = `ok`, `Refunded` = `muted`, `Failed` = `warn`, `Money in limbo` = `bad`), card-charge count, and latency on the left, and the wrapped first incident's `detail` in `theme.bad` (or `"No incidents: every step was safe to repeat."` in `theme.ok`) on the right.
- **`src/engines/payments/scene.test.ts`**: 8 tests covering all 7 requirements from `docs/delegated/BRIEF.md` plus `>26`-step / 11-lane stress bounds, all 9 fault keys, text/theme escaping, and static checks forbidding `Math.random` and DOM/Node globals in `scene.ts` and `scene-render.ts`.
- **`scripts/payments-scene-preview.mjs` & `docs/delegated/payments-scene-preview.html`**: Standalone light-theme HTML gallery (no scripts) rendering the 6 preview states: clean card payment, double click without idempotency, lost response with `unknown: "fail"`, crash after commit with dual-write, duplicate webhook without dedupe, and wallet overdraft race.

## Design decisions

1. **Auto-injecting `pick.fault` when `faults` is omitted**: Because `faults` defaults to `NO_FAULTS`, specifying `{ pick: { fault: "lostResponse" } }` without an explicit `faults` rate would otherwise match zero attempts. When `pick.fault` is set and its merged rate is `<= 0`, `setState` sets that single fault probability to `1` so `simulate()` produces a deterministic matching attempt (`id = 1` for card faults, `id = 0` for wallet-eligible faults) without unrelated float-rounding noise; any positive rate passed in `state.faults` is preserved untouched.
2. **`metrics().charges` vs displayed card charges**: `metrics().charges` strictly counts `step.label.startsWith("charged")` per the brief, while the outcome card displays `cardCharges` counting both `label.startsWith("charged")` and `label === "card charged"` so `lostResponse` accurately displays `2 card charges` when double-charged and `1 card charge` when resolved via `query-psp`.
3. **Label fit on narrow adjacent lanes**: With 8–11 lanes, adjacent-lane spacing is `62–85 px`, which would chop key educational labels (like `INSERT payment (idempotency key UNIQUE)` or `relay publishes OrderPaid (after restart)`) down to ~12 characters if strictly bounded by lane span. Because each message occupies its own vertical row and uses `paint-order="stroke"` with `theme.surface` to break vertical lifelines behind text, labels allow up to `min(680, max(span - 14, 260))` px centered on the arrow and clamped within `[16, 704]`, producing zero truncation across all 6 preview cards while staying strictly inside the viewBox.

## Verification & unverified items

- Verified with:
  - `node --test "src/engines/**/*.test.ts"` — 241/241 passing across 6 suites (including all 37 tests in `src/engines/payments/*.test.ts`).
  - `npx tsc -p tsconfig.engines.json` — exited 0.
  - `npx eslint src/engines/payments` — exited 0.
  - `node scripts/payments-scene-preview.mjs` — generated `docs/delegated/payments-scene-preview.html` (6 SVG cards, audited for zero `NaN`/`Infinity`/`undefined`, zero out-of-bounds attributes, zero `<script>` tags, and zero truncated labels).
- **Not verified visually in a browser**: No browser screenshot inspection was performed on `docs/delegated/payments-scene-preview.html`; visual spacing and typography should be checked by opening the file in a browser.
