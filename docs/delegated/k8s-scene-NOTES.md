# K8s Explain Scene — Implementation Notes

## What was built

- **`src/engines/k8s/scene.ts`**: `K8sScene implements Engine<K8sSceneState>` (`viewBox = "0 0 720 420"`), exposing `setState`, `update`, `render`, `describe`, `view`, `metrics`, and `cluster`, plus `SceneOp`, `K8sSceneState`, `K8sSceneView`, `K8sSceneMetrics`, `K8sDotView`, and `K8sTickerEvent`.
  - `setState` creates a fresh `K8sCluster` with a fixed PRNG seed (`0x51a7e123`), loads the scenario, applies `setup` ops, steps `settle` seconds in `0.05 s` ticks, discards settle events/flows, zeroes the visible clock, and fires any `at <= 0` script ops.
  - `update(dt)` steps in `<= 0.05 s` slices, fires `script` ops at their scheduled `at` times (once each), tracks the last 4 cluster events for the ticker, animates `drainFlows()` into capped (`<= 40`) `0.5 s` dots from service pills to target pod chips (or a short drop path in `theme.bad` when a service has no endpoints), and replays via `setState` when `loop` elapses.
- **`src/engines/k8s/scene-render.ts`**: Pure `renderK8s(view, theme)` building a single escaped SVG string inside `0 0 720 420`:
  - **Control plane (`y = 12–92`)**: Desired vs Actual boxes with aligned deployment/HPA rows, a central `"controllers reconcile"` dual-arc loop highlighted in `theme.accent` whenever desired ≠ actual, and mismatching counts in `theme.warn` / `theme.bad`.
  - **Services (`y = 104–134`)**: Service pills showing `Service <name> · <rps> req/s · <rate> ok` coloured `ok`/`warn`/`bad` at `≥99%` / `≥95%` / `<95%`.
  - **Nodes (`y = 146–366`)**: Dynamic columns (`1–5+` nodes) with node name, size, `Ready`/`NotReady`/`SchedulingDisabled` status, CPU requested bar, and an adaptive pod grid (fitting 12+ pods per node, ordered oldest-first / newest-last) styled by status (`ok` tint, `accentSoft`/`accent` stroke, `bad` tint with tiny status label, dashed faded `Terminating`, and muted vs `ok` stroke shades distinguishing old vs new ReplicaSets during rollouts). `NotReady` nodes are faded (`opacity="0.52"`) with dashed `bad` borders.
  - **Pending tray (`y = 372–398`)**: Shown when `unscheduledPods.length > 0`, displaying up to 10 pod chips (with `+N` overflow beyond 10) and truncated `FailedScheduling` reason in `theme.warn`.
  - **Event ticker (`y = 400–418`)**: Horizontal 3-slot strip showing the last 3 events newest-first in `10px` monospace (`reason · shortObject`, plus `→ node-N` for `Scheduled`).
  - **Banner & Focus**: Top-centre priority pill banner (`y = 2–21`) above box headers, plus `0.35` opacity dimming outside `focus`.
- **`src/engines/k8s/scene.test.ts`**: 11 tests covering all 9 brief scenarios plus crash-loop/HPA/drain/cordon/focus/escaping checks and no-`Math.random`/DOM/Node static checks.
- **`scripts/k8s-scene-preview.mjs` & `docs/delegated/k8s-scene-preview.html`**: Standalone HTML preview gallery rendering 6 real states (steady starter, mid-rollout, CrashLoopBackOff, Pending tray, NotReady node, extreme 5×12+10+3 fit case) in both Light and Dark themes.

## Workarounds for read-only `cluster.ts`

Because `cluster.ts` and `types.ts` were left untouched, `scene.ts` works around four private/internal behaviours of `K8sCluster`:

1. **Visible clock after `settle`**: `K8sCluster.resetClockAndLogs` is private, so `cluster.snapshot().t` retains the `settle` duration. `K8sScene` tracks its own `visibleT` (starting at `0` after `settle` and resetting on `loop`) and offsets ticker event timestamps by `clusterTimeOffset`.
2. **Service `successRate` across `settle`**: With the default `settle: 8`, `starter` pods take `6.5 s` to become Ready, leaving startup request failures in `K8sCluster`'s 5-second rolling `s.history` at `t = 0`. `K8sScene` tracks per-service `served` / `failed` deltas in its own 5-second rolling window starting after `settle`, so settled steady-state steps report `100% ok` at `t = 0` while post-`t = 0` failures drop `successRate` normally.
3. **`NotReady` eviction countdown**: `NodeRecord.notReadyAt` is private in `cluster.ts`, so `K8sScene` records timestamps from `NodeNotReady` / `NodeReady` events (including during `settle`) to compute the remaining seconds until `TIMING.podEvictionTimeoutS` (`5 s`) for the banner.
4. **HPA rescale transition & Pending scale-ups**: `reconcileHpa` updates `d.replicas` and spawns new pods on the same tick, so `HpaView.currentReplicas` immediately matches `desiredReplicas`. `K8sScene` pairs `prevDeployReplicas` with `SuccessfulRescale` events to hold the `"HPA scaling <deploy> <from> → <to>"` banner briefly. Separately, `DeploymentView.rolloutComplete` is `false` for pure Pending scale-ups (`updatedReplicas === replicas` with no old ReplicaSet pods), so `scene.ts` / `scene-render.ts` check `updatedReplicas < replicas` or active/populated old ReplicaSets before treating a deployment as rolling out, and preserve `"Rollout stuck: new pods never become Ready"` across CrashLoopBackOff restarts (`restarts > 0 && !ready`).

## Verification & unverified items

- Verified with `node --test "src/engines/**/*.test.ts"`, `npx tsc -p tsconfig.engines.json`, `npx eslint src/engines/k8s`, and programmatic SVG XML/attribute/bounds checks across all 12 light/dark preview SVGs in `docs/delegated/k8s-scene-preview.html`.
- **Not verified visually in a live browser**: No headless browser screenshot inspection was performed; visual spacing and typography in `docs/delegated/k8s-scene-preview.html` should be eyeballed by opening the file in a browser.
