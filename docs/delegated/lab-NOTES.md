# ClusterLab Port Notes

## Changes from `docs/delegated/kafka-lab-sample.js`

- **Headless engine extraction**: Removed all DOM queries, HTML template strings, SVG link/dot rendering, pointer/click/input handlers, `sel`, `sideTab`, `form`, `paused`, `performance.now()`, and `innerWidth`. Replaced UI reads with `snapshot(): LabSnapshot` returning fresh deep-copied plain objects on every call, and replaced DOM mutations with `drainEvents(): LogEvent[]` and `drainFlows(): FlowEvent[]`.
- **Injected PRNG (`LabOptions.random`)**: Replaced `Math.random()` with `this.random()`, defaulting to a deterministic Mulberry32 seeded PRNG (`makePrng`). Preserved the exact short-circuit call order in key selection (`pr.keys === "hot" && this.random() < 0.5 ? 0 : Math.floor(this.random() * NKEYS)`).
- **Queue semantics for events and flows**: `drainEvents()` and `drainFlows()` return every entry emitted since the previous drain in chronological order (oldest first) rather than applying the UI's 120-row log cap or 90-circle active dot cap; those display caps belong in the UI layer. Calling `load()`, `startChallenge()`, or `restartChallenge()` clears any undrained queues before logging the `"Loaded: ..."` / `"Challenge: ..."` info event, matching `this.logEl.innerHTML = ""` and `this.dots = []` in the sample's `load()`.
- **Refusal return values (`string | null`)**:
  - `addBroker()` and `addPartition()` both log the warning event (matching the sample's log output) and return the refusal message string, or `null` on success.
  - `createTopic()`, `createProducer()`, and `createGroup()` return the sample's exact refusal strings on invalid/duplicate input without logging.
  - `removeBroker()` returns a refusal string if the broker does not exist or still hosts any replicas.
- **Encapsulation and defensive guards**: All internal state and challenge evaluation helpers are `private` on `ClusterLab`; `CHALLENGES` exposes only `ChallengeDef` metadata. Action methods guard against unknown IDs/names and invalid numeric inputs (`setMinIsr` clamps to `1..rf`, producer/group rates clamp to `>= 0`).
- **Frame-by-frame verification**: Verified against the JS sample in a sandboxed VM with identical PRNG sequences across starter/empty scenarios, all key modes (`spread`, `hot`, `none`), all `acks` modes (`0`, `1`, `all`), leader kills/elections/restarts, slow brokers/ISR churn, offline recovery, consumer rebalances/crashes, pending queue overflow (>300), and all 5 challenges; snapshots, log events, and flow events matched on every frame.

## Sample bugs found and fixed

1. **Restarting a killed leader before election finishes zeroed out lost/retried write counts** (`src/engines/kafka/cluster-lab.test.ts`: `"preserves lost/retried write accounting if a killed leader restarts before election finishes"`):
   - In the sample, `kill(id)` stored `p.oldLeader = id` and scheduled `elect()` for `t + 1.0`. If `restart(id)` was called before `t + 1.0`, `restart()` truncated `p.leo[id]` to `p.hw`, causing `elect()` (`oldLeo = p.leo[old]`) to observe `oldLeo === newLeo` and miss the `acks="1"` lost / `acks="all"` retried writes.
   - Fixed by capturing `p.oldLeo = p.leo[id]` at `killBroker()` time and reading `p.oldLeo` in `elect()`.

2. **`structure()` omitted `t.rf`, `t.minIsr`, and `g.topic`** (`src/engines/kafka/cluster-lab.test.ts`: `"updates structureKey when minIsr changes"`):
   - The sample's `renderBoard()` rendered `RF${t.rf} · min.isr ${t.minIsr}` statically without `data-v`, relying on `act()` forcing `this.sig = null`. Without `t.minIsr` in `structureKey()`, calling `setMinIsr()` would not change `structureKey()`.
   - Added `t.rf`, `t.minIsr`, and `g.topic` to `structureKey()`.

3. **`rm-broker` relied on UI hiding instead of checking for replicas** (`src/engines/kafka/cluster-lab.test.ts`: `"refuses removeBroker when hosting replicas and allows removing an empty broker"`):
   - In the sample, `act("rm-broker:...")` unconditionally deleted the broker because the side panel hid the button when replicas existed. `removeBroker(id)` now refuses when the broker hosts any partition replica or does not exist.

4. **`createTopic` did not validate `partitions` or `rf` lower/upper bounds** (`src/engines/kafka/cluster-lab.test.ts`: `"validates partition and rf bounds in createTopic"`):
   - In the sample, `partitions <= 0` would trigger `rr % 0` (`NaN`) in producer partition selection (`t.parts[NaN]`), and `rf < 1` would create replica-less partitions. Added bounds checks (`1 <= partitions <= 12`, `rf >= 1`, `minIsr` clamped to `1..rf`).

## Notes on edge cases and retained sample behaviour

- **Dead leader's `leo` while down and after high-watermark growth**: Matching line 200 of the sample (`if (b !== old && p.leo[b] > newLeo) p.leo[b] = newLeo`), `elect()` leaves `p.leo[old]` intact while the old leader is down, and `restartBroker()` sets `p.leo[id] = Math.min(p.leo[id], p.hw)`. If `p.hw` grows past the old leader's pre-crash `leo` before it restarts, `p.leo[old]` is not truncated back to `newLeo`. Kept verbatim for frame-by-frame parity.
- **Initial group assignment timing**: Matching the sample, `createGroup()` leaves `g.sig = null` so the first `update(dt)` runs the initial quiet assignment without a rebalance delay. Inspecting `snapshot()` immediately after `load()` / `createGroup()` before any `update()` shows `assigned: []` until the first frame runs.
- **Offline partition recovery accounting**: Matching the sample's `restart()` branch when `p.offline && p.lastIsr.includes(id)`, bringing a partition back from offline restores `p.leader = id` with `p.leo[id] = Math.min(p.leo[id], p.t.length)` without retroactively recounting lost/retried writes from a different dead leader.
- **`restartChallenge()` outside an active challenge**: Implemented as a no-op when no challenge is active (the sample's `reset` button is only rendered while a challenge is active).
