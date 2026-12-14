# FlowEngine Port Notes

Ported `FlowScene` (and supporting constants `KEYS`, `COLOR`, `hash`, `CONSUME`, `REBALANCE`, `MONO`) from `docs/delegated/kafka-sample.js` into `src/engines/kafka/flow.ts`, with tests in `src/engines/kafka/flow.test.ts`.

## Changes from the sample

- **Pure headless engine (no DOM / browser globals):** Removed `root.querySelector`, `this.svg.innerHTML`, `this.cap.textContent`, `E.css`, `E.esc`, `E.reduced`, `E.loop`, pause-button event wiring, legend rendering, `paused`, `onTick`, and `performance.now()` 250 ms throttling.
- **Theme-based rendering:** `render(theme)` takes `Theme` directly and maps `--ink` → `ink`, `--muted` → `muted`, `--line` → `line`, `--lane` → `lane`, `--surface` → `surface`, `--warn` → `warn`, `--accent` → `accent`, `--accent-2` → `accent2`.
- **Seeded PRNG instead of global randomness:** Added `FlowOptions.random?: () => number` defaulting to `mulberry32(1)`, and called `this.random()` in the exact same places and order (`produce` and `update`) as the sample.
- **Reduced motion & unique `clipPath` IDs:** `reducedMotion` is read from `FlowOptions` (default `false`), and `clipPath` IDs (`clip-${this.uid}-${i}`) use a static `FlowEngine.nextUid` counter so multiple mounted instances never collide.
- **Public API & encapsulation:** Exposed only `viewBox`, `setState`, `update`, `render`, `describe`, `metrics`, `diagnose`, and `lag`; kept all internal state and helpers `private`; froze `KEYS`; defensively copied `state.dead` on input; and returned fresh objects from `metrics()` and `diagnose()`.
- **Shared lag/trend helper:** Extracted `lagAndTrend()` from the sample's `updateText()` logic so `metrics()` and `describe()` share the exact same lag and 2.5 s trend window calculation.

## Sample bugs found and fixed

1. **`lag(group)` when `group2 === 0` or `group` is out of range:**
   In `kafka-sample.js`, `lag(gi = 0)` accessed `p.committed[gi]` without checking whether group `gi` existed. With `group2: 0`, `committed[1]` stayed frozen at the initial topic offset, so `lag(1)` returned total events produced since topic reset, and `lag(2)` or `lag(-1)` returned `NaN`. Fixed `FlowEngine.lag()` to return `0` when `group !== 0 && group !== 1` or `group >= this.groups.length`.
   - Test: `"sample fix: lag() returns 0 when group2 is inactive or group index is out of range"` in `src/engines/kafka/flow.test.ts`.

2. **Graceful consumer scale-down with `commitEvery > 0` dropped uncommitted offsets:**
   In `kafka-sample.js`, `syncGroups()` truncated `g.members.length = sp.n` before `membershipChanged()` ran. When scaling down live consumers (e.g., `3` → `1`) with `commitEvery > 0`, removed non-dead consumers never committed the processed offsets of their assigned partitions (contradicting the sample's rule that non-crashed members commit before giving up partitions). Fixed `FlowEngine.syncGroups()` to commit `assigned` partitions for departing `!m.dead` members before truncating `g.members`.
   - Test: `"sample fix: graceful scale-down with commitEvery > 0 commits departing consumers' offsets"` in `src/engines/kafka/flow.test.ts`.

3. **Invalid numeric bounds and unknown `highlight` key:**
   In `kafka-sample.js`, `partitions <= 0` caused modulo-by-zero (`NaN`) and a crash in `produce()`, negative `consumers` or `group2` threw `RangeError` when setting `g.members.length`, and an unknown `highlight` string caused `describe()` to report `"lands in P-1"`. Fixed by clamping `partitions >= 1`, `consumers >= 0`, and `group2 >= 0` in `normState()`, and checking `keyIndex >= 0` before appending the highlight sentence in `describe()`.
   - Test: `"sample fix: invalid partition/consumer bounds and unknown highlight key do not break simulation"` in `src/engines/kafka/flow.test.ts`.

## Uncertainties / edge observations

- **Seed sensitivity in backlog-drain and crash-redelivery timing:** Because `FlowScene` advances processing with `done = t + 1 / CONSUME` (`0.5 s`), at `dt = 1/60` (`30 * (1/60) = 0.49999999999999994 < 0.5`) each event takes 31 frames (~`1.935/s` max per consumer). Under `mulberry32(1)`, scenario 3 (`{partitions:3, consumers:3, rate:5}` after 10 s at 1 consumer) drains `P0` to 0 early so `C1` briefly idles while `P1`/`P2` carry backlog, leaving total lag at `30` (down from its post-rebalance peak of `37`, equal to `lagBefore = 30`) after 15 s; other seeds (e.g. `2`, `3`, `7`, `13`, `42`) finish strictly below `lagBefore` with `trend: "down"`. Similarly, `pendingCrash` fires via `t - lastCommit >= commitEvery * 0.75` rather than checking per-consumer uncommitted work; on seeds where `P1` receives no events before `t = 1.0 s`, `C2` crashes without uncommitted events on `P1` (`redelivered === 0`). Both behaviours come directly from `kafka-sample.js` and were kept intact for frame-by-frame fidelity.
- **Unique `clipPath` IDs vs cross-instance `render()` comparison:** Because `uid` increments per `FlowEngine` instance, two separate instances in the same process emit distinct `clipPath` IDs (`clip-0-...` vs `clip-1-...`). Test 9 verifies exact string equality for repeated `render()` calls on one instance and deterministic SVG output modulo the `clip-<uid>-` prefix across two instances.
