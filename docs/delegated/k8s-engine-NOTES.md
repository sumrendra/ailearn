# Kubernetes Cluster Simulation Engine Notes

## What was built

- [`src/engines/k8s/types.ts`](../../src/engines/k8s/types.ts): Shared TypeScript interfaces and union types for nodes, deployments, ReplicaSets, pods, services, HPAs, PDBs, cluster autoscaler, snapshots, log/flow events, challenges, and mutator inputs.
- [`src/engines/k8s/cluster.ts`](../../src/engines/k8s/cluster.ts): Pure, deterministic headless simulation engine exporting `K8sCluster`, `TIMING`, `NODE_SIZES`, `IMAGES`, `SCENARIOS`, `CHALLENGES`, and `podTemplateHash` (zero DOM, React, browser, or Node APIs; no `Math.random()`).
  - Mirrors `ClusterLab` (`src/engines/kafka/cluster-lab.ts`) conventions: injected `random`, `load(scenario)`, `update(dt)`, `snapshot()`, `structureKey()`, `drainEvents()`, `drainFlows()`, `string | null` mutators, `SCENARIOS`, and `CHALLENGES` with `startChallenge` / `restartChallenge` / `stopChallenge`.
  - Runs controllers in the exact brief order each tick: Node lifecycle -> Deployment -> ReplicaSet -> Scheduler -> Kubelet -> HPA & Cluster Autoscaler -> Traffic & Challenge checks.
- [`src/engines/k8s/kubectl.ts`](../../src/engines/k8s/kubectl.ts): Real-style `kubectl` formatter (`formatKubectl`) supporting `get pods [-o wide]`, `get nodes`, `get deploy`, `get rs`, `get svc`, `get hpa`, `get pdb`, `get events`, `describe pod <name>`, `top pods`, `top nodes`, and `rollout status deployment/<name>`, padded with 3-space columns and `12s`/`3m` age formatting.
- [`src/engines/k8s/yaml.ts`](../../src/engines/k8s/yaml.ts): 2-space Kubernetes manifest generator (`formatYaml`) for `Deployment`, `Service`, `HorizontalPodAutoscaler` (`autoscaling/v2`), `PodDisruptionBudget` (`policy/v1`), and `Pod` (`v1`).
- [`src/engines/k8s/cluster.test.ts`](../../src/engines/k8s/cluster.test.ts): Deterministic `node:test` + `node:assert/strict` suite (27 tests) covering starter boot timing, self-healing, `FailedScheduling`, rolling update bounds on every tick, readiness probes during rollouts, `CrashLoopBackOff` backoff growth and rollback recovery, `OOMKilled` and un-limited node memory eviction, `ErrImagePull` -> `ImagePullBackOff`, `killNode` -> `NotReady` -> eviction -> reschedule, PDB-aware `drain` and `removeNode`, HPA scale-up and 12 s stabilization scale-down, cluster autoscaler, `kubectl` headers, YAML paths, determinism/snapshot isolation, ReplicaSet deletion priority, CPU throttling, and all 6 challenges (both idle non-win and scripted solutions).
- [`scripts/k8s-demo.mjs`](../../scripts/k8s-demo.mjs): CLI demo running `starter`, rolling out `web:1.1`, killing `node-1`, and printing `describe()`, `kubectl get pods -o wide`, `kubectl get deploy`, and events.

## Design decisions & upstream Kubernetes alignment

- **Rolling update defaults & strict bounds (`reconcileDeployments`)**:
  - When `createDeployment` omits `strategy`, defaults follow Kubernetes' 25% / 25% rule: `maxSurge = Math.max(1, Math.ceil(replicas * 0.25))` (rounds up, clamped >= 1) and `maxUnavailable = Math.floor(replicas * 0.25)` (rounds down). For `replicas = 3`, this yields `{ maxSurge: 1, maxUnavailable: 0 }`.
  - Both active and `Terminating` pods count toward `replicas + maxSurge`, and availability counts only `Ready` non-terminating pods (`>= replicas - maxUnavailable`). Thus `maxSurge` and `maxUnavailable` bounds hold on every single tick, and a broken rollout (`web:2.0-bad`) stalls without evicting healthy old pods beyond `maxUnavailable`.
- **Pod template hashing & ReplicaSet reuse**:
  - `podTemplateHash()` computes a deterministic 10-character FNV-1a hash in the Kubernetes `bcdfghjklmnpqrstvwxz2456789` alphabet over `{ image, requests, limits, readinessProbe }`.
  - Switching templates (`setImage`, `setResources`, `setProbe`, `rollback`) reuses an existing ReplicaSet if its template hash matches (such as rolling back to revision 1), rather than creating duplicate ReplicaSets.
- **Scheduler scoring & spreading**:
  - Filters out `NotReady` nodes, `cordoned` nodes, and nodes lacking `requests.cpu` or `requests.memory` (summing requests of all pods currently bound to the node, including `Terminating`).
  - Scores survivors with `-sameDeployCount * 10 - sameRsCount * 2 + leastAllocated`, breaking exact ties by lowest node name (`node-1`, `node-2`, ...). This balances pods of a deployment across nodes during both initial placement and rolling updates.
- **Traffic, throttling & HPA**:
  - Each service splits `rps` evenly across `Ready` endpoints. Pods in the 3 s warmup window (when `readinessProbe` is off), `web:2.0-bad`, or on a killed node before `NotReady` fail their share of requests.
  - CPU demand is `20 + 10 * podRps` millicores. Exceeding `limits.cpu` throttles effective `cpu` to `limits.cpu` and raises `p50Ms` linearly from 20 ms; exceeding `1.5 * limits.cpu` fails excess requests proportionally `(1.5 * limit) / demand`.
  - HPA runs every `3 s`, uses `ceil(readyReplicas * currentUtil / targetCpu)` outside the `±10%` tolerance band, clamps to `[min, max]`, and retains peak recommendations across the `12 s` scale-down stabilization window.
- **Event retention vs `drainEvents()`**:
  - `drainEvents()` returns and clears the live event stream for the UI log, while an internal ring buffer (`MAX_EVENT_HISTORY = 200`) preserves recent events so `kubectl get events` and `kubectl describe pod <name>` remain populated even when the UI drains every frame.
- **Challenge setups**:
  - Challenge scenarios pre-settle their initial workloads silently (`settleQuietly`) and reset `t = 0`, traffic counters, and events before activating `this.challenge`. That way challenges start in steady state (or stalled mid-rollout in `bad-deploy` / Pending in `fit-it`) rather than failing requests during initial pod boot.
  - `fit-it` adds `analytics` (`2500m / 2048Mi` requests) to `busy` (`3 × small` @ `$120/mo`) with a `$160/mo` cost budget: because `small` nodes only have `2000m` CPU, simply adding a 4th small node (`$160`) leaves `analytics` Pending, requiring either swapping node sizes (`1 large` or `2 small + 1 medium` = `$160`) or right-sizing resource requests.
  - `spike` starts with `2 small` nodes (`worker` 3 × `1000m` + `web` 3 × `250m`, limits `400m`), leaving headroom for only 1 extra `web` pod before hitting `> 1.5 × 400m` throttling failures during the 4× (`240 req/s`) spike from `t = 5 s` to `t = 45 s`; winning requires both an HPA on `web` and enabling the cluster autoscaler (or adding headroom) within `<= 5` nodes.

## Simplifications vs upstream Kubernetes

- **Single-container Pods & implicit `default` namespace**: Pods model one container named after the deployment (`1/1` or `0/1`) in `default`, without multi-namespace, DaemonSet, StatefulSet, or ConfigMap/Secret volumes.
- **Node memory exhaustion (`web:1.2-leak` without limits)**: When a pod has `limits: null` and leaks memory past `node.allocatable.memory`, kubelet immediately evicts the highest-memory pod (`Evicted` event) and deletes it so its ReplicaSet replaces it, rather than leaving `Failed`/`Evicted` tombstones around.
- **Cluster autoscaler scale-down omitted**: Autoscaler provisions nodes (after `8 s`) up to `maxNodes` when Pending pods report `Insufficient cpu`, `Insufficient memory`, or `no nodes available`, and does not scale nodes back down when idle.
- **Non-running pod termination**: `Running` and `ContainerCreating` pods respect the `2 s` graceful termination period (`Terminating`), whereas `Pending`, `CrashLoopBackOff`, `ErrImagePull`, `ImagePullBackOff`, `Error`, and `OOMKilled` pods terminate immediately (`0 s`) on deletion/scale-down.
- **Strategy integers**: `Deployment.strategy` stores resolved integer `maxSurge` / `maxUnavailable` values directly (computing 25%/25% defaults at `createDeployment` time) rather than storing percentage strings and recomputing on every `scale()`.

## Uncertainties / check notes

- **`npx tsc --noEmit` in a clean worktree**: Because `.next/types/` and `next-env.d.ts` are not present in a clean worktree, raw `npx tsc --noEmit` reports 7 pre-existing `Cannot find name 'PageProps'` / `'LayoutProps'` errors in `src/app/[topic]/**`. Running `npx next typegen` followed by `npx tsc --noEmit` passes with `0` errors across the entire project; `.next` and `next-env.d.ts` were removed afterward to avoid leaving untracked generated files.

## Demo output (`node scripts/k8s-demo.mjs`)

```text
=== t=7.0s | Starter steady state (3/3 Ready) ===
3 nodes, 3 of 3 web pods ready.

$ kubectl get pods -o wide
NAME                   READY   STATUS    RESTARTS   AGE   IP           NODE     NOMINATED NODE   READINESS GATES
web-5k7bx6zskx-d88j7   1/1     Running   0          6s    10.244.1.2   node-1   <none>           <none>
web-5k7bx6zskx-4kmhm   1/1     Running   0          6s    10.244.2.2   node-2   <none>           <none>
web-5k7bx6zskx-mwv5k   1/1     Running   0          6s    10.244.3.2   node-3   <none>           <none>

$ kubectl get deploy
NAME   READY   UP-TO-DATE   AVAILABLE   AGE
web    3/3     3            3           6s

=== t=10.0s | Rolling out web:1.1 (mid-rollout) ===
3 nodes, 3 of 3 web pods ready; rolling out web:1.1 (1 of 3 updated).

$ kubectl get pods -o wide
NAME                   READY   STATUS              RESTARTS   AGE   IP           NODE     NOMINATED NODE   READINESS GATES
web-5k7bx6zskx-d88j7   1/1     Running             0          9s    10.244.1.2   node-1   <none>           <none>
web-5k7bx6zskx-4kmhm   1/1     Running             0          9s    10.244.2.2   node-2   <none>           <none>
web-5k7bx6zskx-mwv5k   1/1     Running             0          9s    10.244.3.2   node-3   <none>           <none>
web-949lhgc4tx-xkvfq   0/1     ContainerCreating   0          2s    10.244.1.3   node-1   <none>           <none>

=== t=37.5s | After killing node-1 (NotReady detected) ===
3 nodes (1 NotReady), 2 of 3 web pods ready.

$ kubectl get pods -o wide
NAME                   READY   STATUS    RESTARTS   AGE   IP           NODE     NOMINATED NODE   READINESS GATES
web-949lhgc4tx-xkvfq   0/1     Running   0          30s   10.244.1.3   node-1   <none>           <none>
web-949lhgc4tx-5f56t   1/1     Running   0          22s   10.244.3.3   node-3   <none>           <none>
web-949lhgc4tx-dmj58   1/1     Running   0          13s   10.244.2.3   node-2   <none>           <none>

=== t=50.5s | Cluster healed back to 3/3 Ready ===
3 nodes (1 NotReady), 3 of 3 web pods ready.

$ kubectl get pods -o wide
NAME                   READY   STATUS    RESTARTS   AGE   IP           NODE     NOMINATED NODE   READINESS GATES
web-949lhgc4tx-5f56t   1/1     Running   0          35s   10.244.3.3   node-3   <none>           <none>
web-949lhgc4tx-dmj58   1/1     Running   0          26s   10.244.2.3   node-2   <none>           <none>
web-949lhgc4tx-gm6w8   1/1     Running   0          8s    10.244.2.4   node-2   <none>           <none>
```

## Verification runs

- `node --test "src/engines/**/*.test.ts"` — pass (110/110 tests across 6 suites; 27/27 in `K8sCluster`).
- `npx tsc -p tsconfig.engines.json` — pass (0 errors).
- `npx next typegen && npx tsc --noEmit` — pass (0 errors; generated `.next` and `next-env.d.ts` removed afterward).
- `npx eslint src/engines/k8s` — pass (0 errors, 0 warnings).
- `node scripts/k8s-demo.mjs` — pass (exit code 0).
