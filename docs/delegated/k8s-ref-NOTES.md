# Notes: Kubernetes Reference & Quiz (`src/topics/kubernetes/reference.tsx`)

## What was built

- Created [`src/topics/kubernetes/reference.tsx`](../../src/topics/kubernetes/reference.tsx) as a server module (no `"use client"`), exporting:
  - `reference: RefSection[]` — 9 sections in exact requested order, each wrapped in `<Prose>` with a one-sentence `description` (`<= 155` chars):
    1. `objects` — `"Objects cheat sheet"` (`398` words; description `135` chars; 14 objects table)
    2. `scheduling` — `"Scheduling and resources"` (`344` words; description `134` chars; links to `/kubernetes/lab`)
    3. `rollouts` — `"Rollouts and probes"` (`293` words; description `133` chars; links to `/kubernetes/lab`)
    4. `networking` — `"Services and networking"` (`232` words; description `136` chars; links to `/kubernetes/lab`)
    5. `scaling` — `"Scaling and disruptions"` (`246` words; description `129` chars; links to `/kubernetes/lab`)
    6. `troubleshooting` — `"Troubleshooting"` (`223` words; description `141` chars; 8 pod statuses + 4-step debugging order; links to `/kubernetes/lab`)
    7. `kubectl` — `"kubectl and Helm"` (`325` words; description `147` chars; 15 commands table + Helm basics)
    8. `try-it` — `"Try it on a real cluster"` (`345` words; description `142` chars; 27-line manifest, minikube + `kind`)
    9. `glossary` — `"Glossary"` (`572` words; description `150` chars; all 39 requested `<dt>`/`<dd>` terms)
  - `quiz: QuizQuestion[]` — 6 scenario questions (`Reconciliation`, `Scheduling`, `Rollouts`, `Probes`, `Node failure`, `Disruptions`), 3 options each (`18` total), every option with a `why` explanation and exactly one `right: true`.

## Decisions

- **Format and tone:** Followed [`src/topics/system-design/reference.tsx`](../../src/topics/system-design/reference.tsx) and [`src/topics/kafka/content.tsx`](../../src/topics/kafka/content.tsx), preferring concise tables and bulleted takeaways over prose paragraphs, keeping sections 1–8 under `400` words (`223–398`), and linking sections that correspond to interactive cluster behaviour to `/kubernetes/lab` (`Cluster Lab`).
- **JSX whitespace and typography:** Used typographic apostrophes (`’`) instead of `&apos;` and placed explicit `{" "}` spaces around inline elements (`<strong>`, `<code>`, `<Link>`). Verified via `react-dom/server` `renderToStaticMarkup` that no words collide across tag boundaries.
- **Spelling consistency:** Used British prose spelling (`stabilisation`, `utilisation`, `honouring`) consistent with existing topics and `BRIEF.md`, while preserving exact upstream Kubernetes identifiers (`averageUtilization`, `LoadBalancer`, `RollingUpdate`).
- **Fixing `ImagePullBackOff` vs `CrashLoopBackOff` in `try-it`:** [`docs/delegated/old-kubernetes-lessons.ts`](./old-kubernetes-lessons.ts) paired `nginx:does-not-exist-tag` with `CrashLoopBackOff`, whereas upstream Kubernetes stalls missing image tags in `ErrImagePull` / `ImagePullBackOff`. In `try-it`, Option A uses the simple `kubectl set image ... nginx:does-not-exist-tag` (`ImagePullBackOff`) and Option B shows a strategic merge `kubectl patch` forcing `exit 1` (`CrashLoopBackOff`), then walks through `kubectl describe pod` and `kubectl rollout undo deployment/web`.
- **Aligned with `K8sCluster` engine (`src/engines/k8s/cluster.ts`):** Noted where the Cluster Lab compresses real upstream timings (`15 s` → `3 s` HPA sync, `5 min` → `12 s` HPA scale-down stabilisation, `~40 s` + `~5 min` node eviction → `4 s` + `5 s`, `5 min` → `16 s` CrashLoopBackOff cap) so readers don’t confuse lab timings with production cluster defaults.

## Numbers and claims that are context-dependent or less certain

- **`nginx:1.27` tag in `try-it`:** Chosen as a modern stable-era minor tag instead of `nginx:1.25` from `old-kubernetes-lessons.ts`; assumes Docker Hub availability of `nginx:1.27` when a reader runs the walkthrough.
- **Node failure timings (`~40 s` to `NotReady`, `~5 min` / `300 s` eviction timeout):** Reflect default upstream `kube-controller-manager` `--node-monitor-grace-period` (`40s`) and `DefaultTolerationSeconds` (`300s`); managed Kubernetes clusters or custom controller flags may tune them differently.
- **`CrashLoopBackOff` cap (`5 min`):** Upstream kubelet exponential backoff starts at `10 s` and caps at `5 min` (`300 s`).
- **HPA defaults (`15 s` sync period, `±10%` tolerance, `5 min` scale-down stabilisation):** Upstream `kube-controller-manager` defaults; per-HPA `behavior.scaleDown.stabilizationWindowSeconds` or controller flags can override them.
- **Worked rollout counts (`replicas: 4`, `25%`/`25%` → `3 + 2 = 5`):** Exact upstream `Deployment` controller behaviour scales old ReplicaSet down by `1` (keeping `3` Ready) and scales new ReplicaSet up to `2` (`3 + 2 = 5` total spec replicas) while `new` pods are unready; exact live pod counts also depend on `minReadySeconds` and how fast pods terminate/start.
- **NodePort range (`30000–32767`):** Upstream `kube-apiserver` default `--service-node-port-range`, configurable per cluster.
- **`kube-proxy` modes (`iptables` or `IPVS`):** Covers the standard modes across Kubernetes 1.30+ clusters; `nftables` mode reached beta in 1.31 and some clusters replace `kube-proxy` entirely with eBPF (such as Cilium).
- **ConfigMap env-var reload statement:** Accurately notes env vars in running containers do not reload without pod recreation; omits the nuance that mounted `ConfigMap` volumes also fail to hot-update if mounted using `subPath`.
- **`minikube` ~4 GB RAM guidance and `try-it` commands:** Based on [`docs/delegated/old-K8S-LAB.md`](./old-K8S-LAB.md) and standard `kubectl` / `helm` / `kind` CLI syntax; commands and the `web.yaml` manifest were not executed against a live `minikube` cluster in this session.
- **Live route rendering:** Because `src/topics/kubernetes/content.tsx`, `src/topics/registry.ts`, and `src/topics/index.ts` are outside this brief’s scope, rendered browser layout and table wrapping under `/kubernetes/reference/*` and `/kubernetes/quiz` could not be checked in a running app.

## Checks

Ran after the final edit to [`src/topics/kubernetes/reference.tsx`](../../src/topics/kubernetes/reference.tsx):

- `npx next typegen && npx tsc --noEmit` — passed (`exit code 0`, `✓ Types generated successfully`, 0 TypeScript errors).
- `npx eslint src/topics/kubernetes` — passed (`exit code 0`, 0 errors, 0 warnings).
- Node verification (`typescript.transpileModule` + `react-dom/server` `renderToStaticMarkup`) — verified all 9 reference sections (`129–150` char descriptions, `223–398` words in sections 1–8, `572` words / `39` terms in `glossary`, `14` objects rows, `8` troubleshooting statuses, `15` `kubectl` commands, `27`-line `web.yaml` manifest, `0` inline tag spacing collisions) and 6 quiz questions (`3` options each, `1` `right: true` and `3` `why` strings per question).
- Removed generated `.next` and `next-env.d.ts` afterwards so only `src/topics/kubernetes/reference.tsx` and `docs/delegated/NOTES.md` remain created.
