# Notes on `ReplicationEngine` Port

## Changes from `docs/pilot/kafka-sample.js`

- **Removed browser/DOM coupling:** Replaced `E.css(...)` lookups with `Theme` properties (`ink`, `muted`, `line`, `lane`, `surface`, `accent`, `warn`, `bad`, `ok`), returned SVG inner markup from `render(theme)` instead of writing `this.svg.innerHTML`, and removed `this.root`, `this.svg`, `this.cap`, `this.q`, `paused`, pause button listener, `onTick`, `E.loop`, and `performance.now()` throttling.
- **Reduced motion:** `options?.reducedMotion` drives `reduced` (snapping `disp` to `L.log.length` when `true`).
- **Caption (`describe()`):** Extracted only the caption string from `updateText()` without scene-bar updates or throttling.
- **SVG escaping (`esc`):** Added an XML/HTML-escaping helper (`&`, `<`, `>`, `"`, `'`) and applied it to all text values rendered into SVG, including status panel keys (so `"acked & lost"` becomes `"acked &amp; lost"` for valid SVG/XML).
- **Defensive state & read-only views:** `setState` clones `down` and uses explicit defaults (`normState`); `configure` updates only defined keys so `slow: null` still clears a slow broker; `kill`/`restart` ignore out-of-range broker indexes; `isr`, `stats`, and `brokers` return snapshots so callers cannot mutate internal state.

## Bugs Found & Fixed in the Sample

1. **`render()` side effect on `highWatermark` (`_hw`):** In the sample, `_hw` was initialized to `0` in `setState` and only updated inside `hw()`—which was only called by `update()` when `acks === "all"` and by `render()`. In a headless engine (or under `acks: "1"` / `acks: "0"`, or when `down: [0, 1, 2]` starts all brokers down), `highWatermark` stayed `0` instead of `9` and `restart()` truncated committed entries down to `0`. Fixed by setting `_hw = 9` right after seeding the initial 9 entries, updating `_hw` in `update()` regardless of `acks` and in `killBroker()` when a follower dies, and keeping `render()` and `computeHw()` completely pure (no state mutation).
2. **Stranded `pending` writes after offline recovery:** In the sample, writes queued in `pending` while `offline === true` were never flushed when `restart(broker)` brought the first broker back as leader, leaving Producer displaying `"retrying N"` until a later failover. Fixed by draining `pending` through `send()` inside `restart()` when recovering from `offline`.

## Uncertainties / Notes

- **`clipPath` ID (`uid`):** `EngineOptions` has no `uid` parameter, so `ReplicationEngine` assigns each instance a sequential numeric `uid` (`private static nextUid = 0`) for `rc-${uid}-${i}` `<clipPath>` IDs. This avoids SVG `id` collisions when multiple diagrams render on the same page while remaining deterministic (no randomness), though two separate instances produce different `clipPath` IDs in `render()`.
- **Unused `lostView` field:** The sample set `b.lostView = false` / `old.lostView = true` without ever reading it; omitted from internal broker state.
- **Test runner invocation on Node v25.9.0:** `node --test src/engines/kafka/` fails on Node v25.9.0 with `MODULE_NOT_FOUND` because `node --test` does not expand bare directory paths as globs here; running `node --test "src/engines/kafka/*.test.ts"` (or `node --test src/engines/kafka/replication.test.ts`) executes all tests in the directory.
