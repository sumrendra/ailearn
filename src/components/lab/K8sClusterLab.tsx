"use client";

import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { CHALLENGES, IMAGES, K8sCluster, NODE_SIZES, SCENARIOS } from "@/engines/k8s/cluster";
import { runCommand } from "@/engines/k8s/commands";
import { applyK8sOp, defaultHpa, defaultPdb, diagnoseK8s, type K8sFix, type K8sFocus } from "@/engines/k8s/lab-diagnosis";
import type {
  ClusterSnapshot,
  DeploymentView,
  NodeSize,
  NodeView,
  PodView,
  ScenarioId,
  ServiceType,
  ServiceView,
} from "@/engines/k8s/types";
import { ActiveChallengeCard, ChallengeList, ChallengesButton, EventLog, LabFrame, LabSidebar, SegControl, type SideTab } from "./shell/LabChrome";
import { Spot } from "./shell/Controls";
import { BoardWithHead, DiagnosisBox, HowToUse } from "./shell/Diagnosis";
import { useLabMetrics, type AnchorMap, type LabEvent, type LabFlow, type LabModel, type LogEntry, type MetricsStore } from "./shell/store";
import { useChallengeHash } from "./shell/labKeys";
import { useLabDriver } from "./shell/useLabDriver";
import shell from "./shell/lab.module.css";
import styles from "./K8sClusterLab.module.css";

type Store = MetricsStore<ClusterSnapshot>;

/* ------------------------------------------------------------------ model adapter */
/** Fits K8sCluster to the shared lab shell (dots go from a Service to the pod that served the request). */
class K8sLabModel implements LabModel<ClusterSnapshot> {
  readonly cluster = new K8sCluster();
  update(dt: number): void {
    this.cluster.update(dt);
  }
  snapshot(): ClusterSnapshot {
    return this.cluster.snapshot();
  }
  structureKey(): string {
    return this.cluster.structureKey();
  }
  drainEvents(): LabEvent[] {
    return this.cluster.drainEvents().map(({ t, msg, level }) => ({ t, msg, level }));
  }
  drainFlows(): LabFlow[] {
    const out: LabFlow[] = [];
    for (const f of this.cluster.drainFlows()) {
      if (f.pod) out.push({ from: `svc:${f.service}`, to: `pod:${f.pod}`, color: f.ok ? "var(--accent)" : "var(--bad)" });
    }
    return out;
  }
}

type Selection =
  | { kind: "node"; name: string }
  | { kind: "pod"; name: string }
  | { kind: "deploy"; name: string }
  | { kind: "svc"; name: string }
  | { kind: "new-deploy"; seq: number }
  | { kind: "new-svc"; seq: number }
  | null;

const selKey = (s: Selection) => (s ? `${s.kind}:${"name" in s ? s.name : s.seq}` : "");

/* ------------------------------------------------------------------ helpers */
const cpu = (m: number) => (m % 1000 === 0 ? `${m / 1000}` : `${m}m`);
const mem = (mi: number) => (mi >= 1024 && mi % 1024 === 0 ? `${mi / 1024}Gi` : `${mi}Mi`);
const pctOf = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);
const suffix = (pod: string) => pod.slice(pod.lastIndexOf("-") + 1);
const BAD_STATUS = new Set(["CrashLoopBackOff", "Error", "OOMKilled", "ImagePullBackOff", "ErrImagePull"]);

function podClass(p: PodView): string {
  if (p.terminating || p.status === "Terminating") return styles.podTerm;
  if (BAD_STATUS.has(p.status)) return styles.podBad;
  if (p.status === "Pending") return styles.podPending;
  if (p.status === "Running" && p.ready) return styles.podOk;
  return styles.podStarting;
}

/** Revision of each ReplicaSet, so old and new pods look different during a rollout. */
function revisionsOf(snap: ClusterSnapshot): Map<string, { rev: number; latest: boolean }> {
  const m = new Map<string, { rev: number; latest: boolean }>();
  for (const d of snap.deployments) for (const rs of d.replicaSets) m.set(rs.name, { rev: rs.revision, latest: rs.revision === d.revision });
  return m;
}

/* ------------------------------------------------------------------ board */
function measure(board: HTMLDivElement, dotsSvg: SVGSVGElement | null): AnchorMap {
  if (dotsSvg) {
    dotsSvg.setAttribute("width", "0");
    dotsSvg.setAttribute("height", "0");
  }
  const br = board.getBoundingClientRect();
  const sx = board.scrollLeft;
  const sy = board.scrollTop;
  const anchors: AnchorMap = {};
  board.querySelectorAll<HTMLElement>("[data-anchor]").forEach((el) => {
    const key = el.dataset.anchor;
    if (!key) return;
    const r = el.getBoundingClientRect();
    anchors[key] = {
      l: r.left - br.left + sx,
      r: r.right - br.left + sx,
      y: r.top - br.top + sy + r.height / 2,
      t: r.top - br.top + sy,
      b: r.bottom - br.top + sy,
      vertical: true,
    };
  });
  if (dotsSvg) {
    dotsSvg.setAttribute("width", String(board.scrollWidth));
    dotsSvg.setAttribute("height", String(board.scrollHeight));
  }
  return anchors;
}

const Board = memo(function Board({
  snapshot,
  store,
  selection,
  dotsSvgRef,
  onSelect,
  onAnchorsMeasured,
}: {
  snapshot: ClusterSnapshot;
  store: Store;
  selection: Selection;
  dotsSvgRef: RefObject<SVGSVGElement | null>;
  onSelect: (s: Selection) => void;
  onAnchorsMeasured: (a: AnchorMap) => void;
}) {
  const boardRef = useRef<HTMLDivElement>(null);
  const cb = useRef(onAnchorsMeasured);
  useLayoutEffect(() => {
    cb.current = onAnchorsMeasured;
    if (boardRef.current) onAnchorsMeasured(measure(boardRef.current, dotsSvgRef.current));
  }, [snapshot, dotsSvgRef, onAnchorsMeasured]);
  useEffect(() => {
    const board = boardRef.current;
    if (!board) return;
    const ro = new ResizeObserver(() => cb.current(measure(board, dotsSvgRef.current)));
    ro.observe(board);
    return () => ro.disconnect();
  }, [dotsSvgRef]);

  const key = selKey(selection);
  const revs = revisionsOf(snapshot);
  return (
    <div className={`${shell.labBoard} ${styles.board}`} ref={boardRef}>
      <svg className={shell.labDots} ref={dotsSvgRef} aria-hidden="true" />
      <div className={styles.desired}>
        <div className="eyebrow">Desired state · what you declared</div>
        <div className={styles.objRow}>
          {snapshot.deployments.map((d) => (
            <DeployCard key={d.name} name={d.name} store={store} selected={key === `deploy:${d.name}`} onSelect={onSelect} />
          ))}
          {snapshot.services.map((s) => (
            <ServicePill key={s.name} name={s.name} store={store} selected={key === `svc:${s.name}`} onSelect={onSelect} />
          ))}
          {snapshot.deployments.length === 0 ? (
            <button type="button" className={shell.empty} onClick={() => onSelect({ kind: "new-deploy", seq: Date.now() })}>
              + Create a deployment
            </button>
          ) : null}
        </div>
      </div>

      {snapshot.unscheduledPods.length ? (
        <div className={styles.pending}>
          <div className="eyebrow">Pending · waiting for a node</div>
          <div className={styles.pods}>
            {snapshot.unscheduledPods.map((p) => (
              <PodChip key={p.name} pod={p} rev={revs.get(p.replicaSet)} selected={key === `pod:${p.name}`} onSelect={onSelect} />
            ))}
          </div>
          <p className={styles.reason}>{snapshot.unscheduledPods[0]?.reason}</p>
        </div>
      ) : null}

      <div className="eyebrow">Actual state · nodes and the pods running on them</div>
      <div className={styles.nodes}>
        {snapshot.nodes.map((n) => (
          <NodeColumn key={n.name} node={n} store={store} revs={revs} selKey={key} onSelect={onSelect} />
        ))}
      </div>
    </div>
  );
});

function DeployCard({ name, store, selected, onSelect }: { name: string; store: Store; selected: boolean; onSelect: (s: Selection) => void }) {
  const snap = useLabMetrics(store);
  const d = snap.deployments.find((x) => x.name === name);
  if (!d) return null;
  const hpa = snap.hpas.find((h) => h.deployment === name);
  const pdb = snap.pdbs.find((p) => p.deployment === name);
  const off = d.readyReplicas !== d.replicas || !d.rolloutComplete;
  return (
    <button type="button" className={`${shell.lcard}${selected ? ` ${shell.sel}` : ""} ${styles.deploy}`} onClick={() => onSelect({ kind: "deploy", name })}>
      <span className={shell.lcardH}>
        <b>{d.name}</b>
        <span>Deployment</span>
      </span>
      <span className={shell.kv}>
        <span>
          <b>{d.image}</b>
        </span>
        <span>
          want <b>{d.replicas}</b>
        </span>
        <span>
          ready <b className={off ? shell.warn : ""}>{d.readyReplicas}</b>
        </span>
      </span>
      {!d.rolloutComplete ? <span className={styles.rollout}>{d.rolloutStatus}</span> : null}
      {hpa || pdb ? (
        <span className={styles.badges}>
          {hpa ? <em>HPA {hpa.min}–{hpa.max} · {hpa.currentUtil == null ? "–" : `${Math.round(hpa.currentUtil)}%`} cpu</em> : null}
          {pdb ? <em>PDB min {pdb.minAvailable}</em> : null}
        </span>
      ) : null}
    </button>
  );
}

function ServicePill({ name, store, selected, onSelect }: { name: string; store: Store; selected: boolean; onSelect: (s: Selection) => void }) {
  const snap = useLabMetrics(store);
  const s = snap.services.find((x) => x.name === name);
  if (!s) return null;
  const ok = s.successRate;
  return (
    <button
      type="button"
      data-anchor={`svc:${name}`}
      className={`${shell.lcard}${selected ? ` ${shell.sel}` : ""} ${styles.svc}`}
      onClick={() => onSelect({ kind: "svc", name })}
    >
      <span className={shell.lcardH}>
        <b>Service {s.name}</b>
        <span>{s.type}</span>
      </span>
      <span className={shell.kv}>
        <span>
          <b>{s.rps}</b> req/s
        </span>
        <span>
          → <b>{s.endpoints.length}</b> ready pod{s.endpoints.length === 1 ? "" : "s"}
        </span>
        <span>
          ok <b className={ok < 0.95 ? shell.bad : ok < 0.99 ? shell.warn : ""}>{(ok * 100).toFixed(ok >= 0.999 ? 0 : 1)}%</b>
        </span>
      </span>
    </button>
  );
}

function NodeColumn({
  node: n,
  store,
  revs,
  selKey: key,
  onSelect,
}: {
  node: NodeView;
  store: Store;
  revs: Map<string, { rev: number; latest: boolean }>;
  selKey: string;
  onSelect: (s: Selection) => void;
}) {
  const live = useLabMetrics(store).nodes.find((x) => x.name === n.name) ?? n;
  const status = live.status === "NotReady" ? "NotReady" : live.cordoned ? (live.draining ? "Draining" : "SchedulingDisabled") : "Ready";
  return (
    <div className={`${styles.node}${live.status === "NotReady" ? ` ${styles.nodeDown}` : ""}${key === `node:${n.name}` ? ` ${styles.nodeSel}` : ""}`}>
      <button type="button" className={styles.nodeHead} onClick={() => onSelect({ kind: "node", name: n.name })}>
        <b>{n.name}</b>
        <span className={status === "Ready" ? styles.okTxt : status === "NotReady" ? styles.badTxt : styles.warnTxt}>{status}</span>
      </button>
      <div className={styles.nodeMeta}>
        {n.size} · {cpu(n.allocatable.cpu)} CPU · {mem(n.allocatable.memory)}
      </div>
      <Meter label="cpu requested" a={live.requested.cpu} b={live.allocatable.cpu} fmt={cpu} />
      <Meter label="memory requested" a={live.requested.memory} b={live.allocatable.memory} fmt={mem} />
      <div className={styles.pods}>
        {n.pods.map((p) => (
          <PodChip key={p.name} pod={p} rev={revs.get(p.replicaSet)} selected={key === `pod:${p.name}`} onSelect={onSelect} />
        ))}
        {n.pods.length === 0 ? <span className={styles.noPods}>no pods</span> : null}
      </div>
    </div>
  );
}

function Meter({ label, a, b, fmt }: { label: string; a: number; b: number; fmt: (n: number) => string }) {
  const p = pctOf(a, b);
  return (
    <div className={styles.meter} title={`${label}: ${fmt(a)} of ${fmt(b)}`}>
      <span>
        <i className={p >= 90 ? styles.barBad : p >= 70 ? styles.barWarn : styles.barOk} style={{ width: `${Math.min(100, p)}%` }} />
      </span>
      <em>
        {label.split(" ")[0]} {p}%
      </em>
    </div>
  );
}

function PodChip({ pod: p, rev, selected, onSelect }: { pod: PodView; rev?: { rev: number; latest: boolean }; selected: boolean; onSelect: (s: Selection) => void }) {
  const status = p.terminating ? "Terminating" : p.status === "Running" && !p.ready ? "Running · not ready" : p.status;
  return (
    <button
      type="button"
      data-anchor={`pod:${p.name}`}
      className={`${styles.pod} ${podClass(p)}${rev && !rev.latest ? ` ${styles.podOld}` : ""}${selected ? ` ${styles.podSel}` : ""}`}
      onClick={() => onSelect({ kind: "pod", name: p.name })}
      title={`${p.name} · ${status}${p.restarts ? ` · ${p.restarts} restarts` : ""}`}
      aria-label={`Pod ${p.name}, ${status}`}
    >
      <b>{p.deployment}</b>
      <span>{suffix(p.name)}</span>
      {BAD_STATUS.has(p.status) || p.status === "ContainerCreating" ? <small>{p.status}</small> : null}
    </button>
  );
}

/* ------------------------------------------------------------------ controls */
function Stepper({ label, value, min, max, onChange, hl }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void; hl?: boolean }) {
  return (
    <Spot on={hl}>
      <div className={styles.stepper}>
        <span>{label}</span>
        <button type="button" className={shell.iconBtn} disabled={value <= min} onClick={() => onChange(value - 1)} aria-label={`Fewer: ${label}`}>
          −
        </button>
        <b aria-live="polite">{value}</b>
        <button type="button" className={shell.iconBtn} disabled={value >= max} onClick={() => onChange(value + 1)} aria-label={`More: ${label}`}>
          +
        </button>
      </div>
    </Spot>
  );
}

function Toggle({ label, on, onChange, note, hl }: { label: string; on: boolean; onChange: (v: boolean) => void; note?: ReactNode; hl?: boolean }) {
  return (
    <Spot on={hl}>
      <button type="button" className={styles.toggle} aria-pressed={on} onClick={() => onChange(!on)}>
        <i aria-hidden="true" />
        {label}
      </button>
      {note ? <p className="note" style={{ marginTop: 6 }}>{note}</p> : null}
    </Spot>
  );
}

function Yaml({ text }: { text: string }) {
  return (
    <details className={styles.yaml}>
      <summary>YAML</summary>
      <pre>{text}</pre>
    </details>
  );
}

const CPU_OPTIONS = [100, 250, 500, 1000, 1500, 2500] as const;
const MEM_OPTIONS = [128, 256, 512, 1024] as const;
const IMAGE_TAGS = Object.keys(IMAGES);

interface Actions {
  run: (fn: (c: K8sCluster) => string | null) => string | null;
  select: (s: Selection) => void;
  cluster: () => K8sCluster | null;
}

/* ------------------------------------------------------------------ inspectors */
function DeployInspector({ d, snap, actions, focus }: { d: DeploymentView; snap: ClusterSnapshot; actions: Actions; focus: K8sFocus | null }) {
  const [err, setErr] = useState<string | null>(null);
  const imageId = useId();
  const run = (fn: (c: K8sCluster) => string | null) => setErr(actions.run(fn));
  const hpa = snap.hpas.find((h) => h.deployment === d.name);
  const pdb = snap.pdbs.find((p) => p.deployment === d.name);
  const yaml = actions.cluster()?.toYaml("Deployment", d.name) ?? "";
  return (
    <>
      <h3>Deployment {d.name}</h3>
      <p className="note" style={{ marginTop: 0 }}>
        {d.rolloutStatus}
      </p>
      <div className={shell.stat}>
        <div>
          desired<b>{d.replicas}</b>
        </div>
        <div className={d.readyReplicas < d.replicas ? shell.warn : ""}>
          ready<b>{d.readyReplicas}</b>
        </div>
        <div>
          up to date<b>{d.updatedReplicas}</b>
        </div>
        <div>
          revision<b>{d.revision}</b>
        </div>
      </div>

      <Spot on={focus === "image"}>
        <label htmlFor={imageId}>Image (changing it starts a rolling update)</label>
        <select id={imageId} className={styles.select} value={d.image} onChange={(e) => run((c) => c.setImage(d.name, e.target.value))}>
          {IMAGE_TAGS.map((t) => (
            <option key={t} value={t}>
              {t} · {IMAGES[t].description}
            </option>
          ))}
        </select>
      </Spot>
      <Spot on={focus === "rollback"}>
        <div className="btn-row">
          <button type="button" className="btn" disabled={d.history.length < 1} onClick={() => run((c) => c.rollback(d.name))}>
            Roll back (rollout undo)
          </button>
        </div>
        {d.history.length ? <p className="note" style={{ marginTop: 6 }}>Goes back to {d.history[d.history.length - 1].template.image}.</p> : null}
      </Spot>
      <Stepper label="Replicas" value={d.replicas} min={0} max={20} onChange={(n) => run((c) => c.scale(d.name, n))} hl={focus === "replicas"} />
      <div className={shell.ctl}>
        <div className={shell.lbl}>CPU request per pod</div>
        <SegControl label="CPU request" options={CPU_OPTIONS} value={d.requests.cpu as (typeof CPU_OPTIONS)[number]} format={cpu} onChange={(v) => run((c) => c.setResources(d.name, { ...d.requests, cpu: v }, d.limits ? { cpu: Math.max(d.limits.cpu, v), memory: d.limits.memory } : null))} />
      </div>
      <Spot on={focus === "memory"}>
        <div className={shell.lbl}>Memory request per pod</div>
        <SegControl label="Memory request" options={MEM_OPTIONS} value={d.requests.memory as (typeof MEM_OPTIONS)[number]} format={mem} onChange={(v) => run((c) => c.setResources(d.name, { ...d.requests, memory: v }, d.limits ? { cpu: d.limits.cpu, memory: Math.max(d.limits.memory, v) } : null))} />
        <p className="note" style={{ marginTop: 6 }}>Raising it also raises the limit to match. Pods use {mem(Math.round(Math.max(0, ...podsUsing(snap, d.name))))} now.</p>
      </Spot>
      <Toggle
        label={d.limits ? `Limits on: ${cpu(d.limits.cpu)} CPU, ${mem(d.limits.memory)}` : "Limits off"}
        on={Boolean(d.limits)}
        onChange={(on) => run((c) => c.setResources(d.name, d.requests, on ? { cpu: d.requests.cpu * 2, memory: d.requests.memory * 2 } : null))}
        note="Above its CPU limit a pod is throttled; above its memory limit it's OOMKilled."
      />
      <Toggle
        label="Readiness probe"
        on={d.readinessProbe}
        onChange={(on) => run((c) => c.setProbe(d.name, on))}
        hl={focus === "readiness"}
        note="Without it, a pod gets traffic the moment it starts, before it can serve."
      />
      <Toggle
        label="Liveness probe"
        on={d.livenessProbe}
        onChange={(on) => run((c) => c.setLiveness(d.name, on))}
        note="Restarts the container when it stops answering. It starts checking 4 s after the container starts (sim)."
      />
      <Toggle
        label="Startup probe"
        on={d.startupProbe}
        onChange={(on) => run((c) => c.setStartupProbe(d.name, on))}
        hl={focus === "startup"}
        note="Holds liveness off until the app has started once, for slow starters."
      />
      <Toggle
        label={d.preStopS > 0 ? `preStop hook: sleep ${d.preStopS} s` : "preStop hook: none"}
        on={d.preStopS > 0}
        onChange={(on) => run((c) => c.setPreStop(d.name, on ? 2 : 0))}
        hl={focus === "prestop"}
        note="Keeps a stopping pod serving while the endpoint change reaches kube-proxy (1.5 s here), before SIGTERM."
      />
      <div className={shell.ctl}>
        <div className={shell.lbl}>Rolling update: extra pods allowed (maxSurge)</div>
        <SegControl label="maxSurge" options={[0, 1, 2] as const} value={Math.min(2, d.strategy.maxSurge) as 0 | 1 | 2} onChange={(v) => run((c) => c.setStrategy(d.name, { ...d.strategy, maxSurge: v }))} />
      </div>
      <Spot on={focus === "maxUnavailable"}>
        <div className={shell.lbl}>Pods allowed to be down (maxUnavailable)</div>
        <SegControl label="maxUnavailable" options={[0, 1, 2] as const} value={Math.min(2, d.strategy.maxUnavailable) as 0 | 1 | 2} onChange={(v) => run((c) => c.setStrategy(d.name, { ...d.strategy, maxSurge: v === 0 ? Math.max(1, d.strategy.maxSurge) : d.strategy.maxSurge, maxUnavailable: v }))} />
      </Spot>

      <h4>Autoscaling (HPA)</h4>
      <Spot on={focus === "hpa"}>
      {hpa ? (
        <>
          <p className="note">
            {hpa.min}–{hpa.max} replicas, target {hpa.targetCpu}% CPU of requests. Now: {hpa.currentUtil == null ? "measuring" : `${Math.round(hpa.currentUtil)}%`}, wants {hpa.desiredReplicas}.
          </p>
          <div className="btn-row">
            <button type="button" className={`btn ${shell.danger}`} onClick={() => run((c) => c.deleteHpa(hpa.name))}>
              Remove HPA
            </button>
          </div>
        </>
      ) : (
        <div className="btn-row">
          <button type="button" className="btn" onClick={() => run((c) => c.createHpa({ deployment: d.name, ...defaultHpa(d.replicas) }))}>
            Add HPA ({defaultHpa(d.replicas).min}–{defaultHpa(d.replicas).max} pods, 70% CPU)
          </button>
        </div>
      )}
      </Spot>

      <h4>Disruption budget (PDB)</h4>
      <Spot on={focus === "pdb"}>
      {pdb ? (
        <>
          <p className="note">
            Keep at least {pdb.minAvailable} pods during drains. Healthy now: {pdb.currentHealthy}, evictions allowed: {pdb.disruptionsAllowed}.
          </p>
          <div className="btn-row">
            <button type="button" className={`btn ${shell.danger}`} onClick={() => run((c) => c.deletePdb(pdb.name))}>
              Remove PDB
            </button>
          </div>
        </>
      ) : (
        <div className="btn-row">
          <button type="button" className="btn" onClick={() => run((c) => c.createPdb({ deployment: d.name, ...defaultPdb(d.replicas) }))}>
            Add PDB (min {defaultPdb(d.replicas).minAvailable} available)
          </button>
        </div>
      )}
      </Spot>

      <Yaml text={yaml} />
      <div className="btn-row">
        <button
          type="button"
          className={`btn ${shell.danger}`}
          onClick={() => {
            const e = actions.run((c) => c.deleteDeployment(d.name));
            if (!e) actions.select(null);
            setErr(e);
          }}
        >
          Delete deployment
        </button>
      </div>
      {err ? <p className={shell.errMsg}>{err}</p> : null}
    </>
  );
}

function ServiceInspector({ s, actions, focus }: { s: ServiceView; actions: Actions; focus: K8sFocus | null }) {
  const [err, setErr] = useState<string | null>(null);
  const rpsId = useId();
  const selId = useId();
  const labels = (actions.cluster()?.snapshot().deployments ?? []).map((d) => d.name);
  const selOptions = labels.includes(s.selector) ? labels : [s.selector, ...labels];
  return (
    <>
      <h3>Service {s.name}</h3>
      <p className="note" style={{ marginTop: 0 }}>
        Sends traffic to Ready pods labelled <code>app={s.selector}</code>. {s.type} · {s.clusterIp}
        {s.externalIp ? ` · ${s.externalIp}` : ""}:{s.port}
      </p>
      <div className={shell.stat}>
        <div>
          endpoints<b>{s.endpoints.length}</b>
        </div>
        <div className={s.successRate < 0.99 ? shell.bad : ""}>
          success<b>{(s.successRate * 100).toFixed(1)}%</b>
        </div>
        <div>
          p50<b>{Math.round(s.p50Ms)} ms</b>
        </div>
      </div>
      <div className={shell.ctl}>
        <label htmlFor={rpsId}>
          Traffic <b>{s.rps} req/s</b>
        </label>
        <input id={rpsId} type="range" min={0} max={400} step={10} value={s.rps} onChange={(e) => setErr(actions.run((c) => c.setTraffic(s.name, Number(e.target.value))))} />
      </div>
      <Spot on={focus === "selector"}>
        <label htmlFor={selId}>Selector (which pod label it sends traffic to)</label>
        <select id={selId} className={styles.select} value={s.selector} onChange={(e) => setErr(actions.run((c) => c.setSelector(s.name, e.target.value)))}>
          {selOptions.map((l) => (
            <option key={l} value={l}>
              app={l}
            </option>
          ))}
        </select>
      </Spot>
      <Yaml text={actions.cluster()?.toYaml("Service", s.name) ?? ""} />
      <div className="btn-row">
        <button
          type="button"
          className={`btn ${shell.danger}`}
          onClick={() => {
            const e = actions.run((c) => c.deleteService(s.name));
            if (!e) actions.select(null);
            setErr(e);
          }}
        >
          Delete service
        </button>
      </div>
      {err ? <p className={shell.errMsg}>{err}</p> : null}
    </>
  );
}

function NodeInspector({ n, actions }: { n: NodeView; actions: Actions }) {
  const [err, setErr] = useState<string | null>(null);
  const run = (fn: (c: K8sCluster) => string | null) => setErr(actions.run(fn));
  return (
    <>
      <h3>{n.name}</h3>
      <p className="note" style={{ marginTop: 0 }}>
        {n.size} node · {cpu(n.allocatable.cpu)} CPU · {mem(n.allocatable.memory)} · ${n.cost}/month · {n.status}
        {n.cordoned ? " · unschedulable" : ""}
      </p>
      <div className={shell.stat}>
        <div>
          cpu requested<b>{pctOf(n.requested.cpu, n.allocatable.cpu)}%</b>
        </div>
        <div>
          cpu used<b>{pctOf(n.used.cpu, n.allocatable.cpu)}%</b>
        </div>
        <div>
          memory requested<b>{pctOf(n.requested.memory, n.allocatable.memory)}%</b>
        </div>
        <div>
          pods<b>{n.pods.length}</b>
        </div>
      </div>
      <p className="note">The scheduler places pods by what they request, not by what they use.</p>
      <div className="btn-row">
        {n.status === "Ready" ? (
          <button type="button" className={`btn ${shell.danger}`} onClick={() => run((c) => c.killNode(n.name))}>
            Kill node
          </button>
        ) : (
          <button type="button" className="btn" onClick={() => run((c) => c.restartNode(n.name))}>
            Restart node
          </button>
        )}
        {n.cordoned ? (
          <button type="button" className="btn" onClick={() => run((c) => c.uncordon(n.name))}>
            Uncordon
          </button>
        ) : (
          <button type="button" className="btn" onClick={() => run((c) => c.cordon(n.name))}>
            Cordon
          </button>
        )}
        <button type="button" className="btn" onClick={() => run((c) => c.drain(n.name))}>
          Drain
        </button>
        <button
          type="button"
          className={`btn ${shell.danger}`}
          onClick={() => {
            const e = actions.run((c) => c.removeNode(n.name));
            if (!e) actions.select(null);
            setErr(e);
          }}
        >
          Remove node
        </button>
      </div>
      {err ? <p className={shell.errMsg}>{err}</p> : null}
    </>
  );
}

function PodInspector({ p, actions }: { p: PodView; actions: Actions }) {
  const [err, setErr] = useState<string | null>(null);
  const describe = actions.cluster()?.kubectl(`describe pod ${p.name}`) ?? "";
  return (
    <>
      <h3 className={styles.podTitle}>{p.name}</h3>
      <div className={shell.stat}>
        <div className={BAD_STATUS.has(p.status) ? shell.bad : ""}>
          status<b>{p.terminating ? "Terminating" : p.status}</b>
        </div>
        <div>
          ready<b>{p.ready ? "yes" : "no"}</b>
        </div>
        <div className={p.restarts ? shell.warn : ""}>
          restarts<b>{p.restarts}</b>
        </div>
        <div>
          node<b>{p.node ?? "none"}</b>
        </div>
      </div>
      {p.reason ? <p className={shell.errMsg}>{p.reason}</p> : null}
      <div className="btn-row">
        <button
          type="button"
          className={`btn ${shell.danger}`}
          onClick={() => {
            const e = actions.run((c) => c.deletePod(p.name));
            if (!e) actions.select({ kind: "deploy", name: p.deployment });
            setErr(e);
          }}
        >
          Delete pod
        </button>
      </div>
      <p className="note">Deleting a pod by hand doesn&apos;t shrink the deployment: its ReplicaSet creates a replacement.</p>
      <h4>kubectl describe pod</h4>
      <pre className={styles.pre}>{describe}</pre>
      {err ? <p className={shell.errMsg}>{err}</p> : null}
    </>
  );
}

function NewDeployForm({ snap, actions }: { snap: ClusterSnapshot; actions: Actions }) {
  const [name, setName] = useState(() => (snap.deployments.some((d) => d.name === "web") ? (snap.deployments.some((d) => d.name === "api") ? "worker" : "api") : "web"));
  const [image, setImage] = useState(name === "api" ? "api:1.0" : name === "worker" ? "worker:1.0" : "web:1.0");
  const [replicas, setReplicas] = useState(2);
  const [cpuReq, setCpuReq] = useState<(typeof CPU_OPTIONS)[number]>(250);
  const [withSvc, setWithSvc] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const nameId = useId();
  const imageId = useId();
  return (
    <>
      <h3>New deployment</h3>
      <div className={shell.ctl}>
        <label htmlFor={nameId}>Name</label>
        <input id={nameId} type="text" value={name} maxLength={20} onChange={(e) => setName(e.target.value.toLowerCase())} />
      </div>
      <div className={shell.ctl}>
        <label htmlFor={imageId}>Image</label>
        <select id={imageId} className={styles.select} value={image} onChange={(e) => setImage(e.target.value)}>
          {IMAGE_TAGS.map((t) => (
            <option key={t} value={t}>
              {t} · {IMAGES[t].description}
            </option>
          ))}
        </select>
      </div>
      <Stepper label="Replicas" value={replicas} min={1} max={10} onChange={setReplicas} />
      <div className={shell.ctl}>
        <div className={shell.lbl}>CPU request per pod</div>
        <SegControl label="CPU request" options={CPU_OPTIONS} value={cpuReq} format={cpu} onChange={setCpuReq} />
      </div>
      <Toggle label="Also create a Service (60 req/s)" on={withSvc} onChange={setWithSvc} />
      <div className="btn-row">
        <button
          type="button"
          className="btn primary"
          onClick={() => {
            let e = actions.run((c) => c.createDeployment({ name, image, replicas, requests: { cpu: cpuReq, memory: 256 }, limits: { cpu: cpuReq * 2, memory: 512 }, readinessProbe: true }));
            if (!e && withSvc) e = actions.run((c) => c.createService({ name, selector: name, type: "LoadBalancer", port: 80, rps: 60 }));
            setErr(e);
            if (!e) actions.select({ kind: "deploy", name });
          }}
        >
          Create
        </button>
      </div>
      <p className="note">Same as <code>kubectl create deployment {name} --image={image} --replicas={replicas}</code>.</p>
      {err ? <p className={shell.errMsg}>{err}</p> : null}
    </>
  );
}

function NewServiceForm({ snap, actions }: { snap: ClusterSnapshot; actions: Actions }) {
  const free = snap.deployments.filter((d) => !snap.services.some((s) => s.selector === d.name));
  const [selector, setSelector] = useState(free[0]?.name ?? snap.deployments[0]?.name ?? "");
  const [type, setType] = useState<ServiceType>("LoadBalancer");
  const [err, setErr] = useState<string | null>(null);
  const selId = useId();
  if (!snap.deployments.length) return <p className="note">Create a deployment first: a Service needs pods to send traffic to.</p>;
  return (
    <>
      <h3>New service</h3>
      <div className={shell.ctl}>
        <label htmlFor={selId}>Send traffic to pods of</label>
        <select id={selId} className={styles.select} value={selector} onChange={(e) => setSelector(e.target.value)}>
          {snap.deployments.map((d) => (
            <option key={d.name} value={d.name}>
              {d.name}
            </option>
          ))}
        </select>
      </div>
      <div className={shell.ctl}>
        <div className={shell.lbl}>Type</div>
        <SegControl label="Service type" options={["ClusterIP", "NodePort", "LoadBalancer"] as const} value={type} onChange={setType} />
      </div>
      <div className="btn-row">
        <button
          type="button"
          className="btn primary"
          onClick={() => {
            const e = actions.run((c) => c.createService({ name: selector, selector, type, port: 80, rps: 60 }));
            setErr(e);
            if (!e) actions.select({ kind: "svc", name: selector });
          }}
        >
          Create
        </button>
      </div>
      {err ? <p className={shell.errMsg}>{err}</p> : null}
    </>
  );
}

function Overview({ snap, actions, onLoad, onStartFirst, focus }: { snap: ClusterSnapshot; actions: Actions; onLoad: (id: ScenarioId) => void; onStartFirst: () => void; focus: K8sFocus | null }) {
  const pods = snap.nodes.flatMap((n) => n.pods);
  const running = pods.filter((p) => p.status === "Running" && p.ready).length;
  const a = snap.autoscaler;
  return (
    <>
      {snap.challenge ? (
        <>
          <h3>Your cluster</h3>
          <p className="note" style={{ marginTop: 0 }}>
            Click a deployment, service, node or pod to change it or break it. The kubectl tab under the board runs real commands against this cluster.
          </p>
        </>
      ) : (
        <HowToUse
          steps={[
            <>
              <b>Read the box above the cluster.</b> It names what is wrong and why, in plain words.
            </>,
            <>
              <b>Press its button.</b> It kills or drains a node for you, or opens the deployment or Service with the one setting lit up.
            </>,
            <>
              <b>Check with kubectl.</b> The tab under the board runs real commands: <code>get pods</code>, <code>describe pod</code>, <code>get events</code>.
            </>,
          ]}
          onStart={onStartFirst}
        />
      )}
      <div className={shell.stat}>
        <div>
          nodes ready<b>
            {snap.nodes.filter((n) => n.status === "Ready").length}/{snap.nodes.length}
          </b>
        </div>
        <div>
          pods ready<b>
            {running}/{pods.length + snap.unscheduledPods.length}
          </b>
        </div>
        <div className={snap.unscheduledPods.length ? shell.warn : ""}>
          pending<b>{snap.unscheduledPods.length}</b>
        </div>
        <div>
          cost<b>${snap.totalCost}/mo</b>
        </div>
      </div>

      <h4>Cluster autoscaler</h4>
      <Toggle
        label={a.enabled ? `On: up to ${a.maxNodes} ${a.nodeSize} nodes${a.provisioning ? " · adding a node…" : ""}` : "Off"}
        on={a.enabled}
        onChange={(enabled) => actions.run((c) => c.setAutoscaler({ enabled }))}
        note="Adds a node when pods are Pending for lack of room."
        hl={focus === "autoscaler"}
      />
      {a.enabled ? <Stepper label="Max nodes" value={a.maxNodes} min={snap.nodes.length} max={8} onChange={(maxNodes) => actions.run((c) => c.setAutoscaler({ maxNodes }))} /> : null}

      <h4>Start from</h4>
      <div className={styles.scenarios}>
        {SCENARIOS.map((s) => (
          <button key={s.id} type="button" className="btn" onClick={() => onLoad(s.id)}>
            {s.title}
          </button>
        ))}
      </div>

    </>
  );
}

function Inspector({ store, selection, actions, onLoad, onStartFirst, focus }: { store: Store; selection: Selection; actions: Actions; onLoad: (id: ScenarioId) => void; onStartFirst: () => void; focus: K8sFocus | null }) {
  const snap = useLabMetrics(store);
  if (selection?.kind === "deploy") {
    const d = snap.deployments.find((x) => x.name === selection.name);
    if (d) return <DeployInspector key={d.name} d={d} snap={snap} actions={actions} focus={focus} />;
  }
  if (selection?.kind === "svc") {
    const s = snap.services.find((x) => x.name === selection.name);
    if (s) return <ServiceInspector key={s.name} s={s} actions={actions} focus={focus} />;
  }
  if (selection?.kind === "node") {
    const n = snap.nodes.find((x) => x.name === selection.name);
    if (n) return <NodeInspector key={n.name} n={n} actions={actions} />;
  }
  if (selection?.kind === "pod") {
    const p = [...snap.nodes.flatMap((n) => n.pods), ...snap.unscheduledPods].find((x) => x.name === selection.name);
    if (p) return <PodInspector key={p.name} p={p} actions={actions} />;
    return <p className="note">That pod is gone: something replaced or removed it. Pick another one on the board.</p>;
  }
  if (selection?.kind === "new-deploy") return <NewDeployForm key={selection.seq} snap={snap} actions={actions} />;
  if (selection?.kind === "new-svc") return <NewServiceForm key={selection.seq} snap={snap} actions={actions} />;
  return <Overview snap={snap} actions={actions} onLoad={onLoad} onStartFirst={onStartFirst} focus={focus} />;
}

/* ------------------------------------------------------------------ bottom panel: events + kubectl */
const QUICK = ["get pods -o wide", "get deploy", "get rs", "get nodes", "get svc", "get events", "top nodes"];

function Terminal({ store, actions, onChanged }: { store: Store; actions: Actions; onChanged: () => void }) {
  useLabMetrics(store); // re-render with every snapshot so "live" output stays current
  const [input, setInput] = useState("");
  const [frozen, setFrozen] = useState<string | null>(null);
  const [last, setLast] = useState("get pods -o wide");
  const [lastWasWrite, setLastWasWrite] = useState<string | null>(null);
  const [live, setLive] = useState(true);
  const [history, setHistory] = useState<string[]>([]);
  const [hIdx, setHIdx] = useState(-1);
  const inputId = useId();
  // a read command re-runs on every snapshot (~5 Hz) while "live" is on, like `watch kubectl …`
  const c = actions.cluster();
  const output = live ? (c?.kubectl(last) ?? "") : (frozen ?? "");

  const exec = (cmd: string) => {
    const cl = actions.cluster();
    const line = cmd.trim().replace(/^kubectl\s+/, "");
    if (!cl || !line) return;
    setHistory((h) => [line, ...h.filter((x) => x !== line)].slice(0, 30));
    setHIdx(-1);
    const r = runCommand(cl, line);
    if (r.changed) {
      onChanged();
      setLastWasWrite(`$ kubectl ${line}\n${r.output}`);
    } else if (r.output.startsWith("error:") || line === "help") {
      setLastWasWrite(`$ kubectl ${line}\n${r.output}`);
    } else {
      setLast(line);
      setLastWasWrite(null);
      setFrozen(cl.kubectl(line));
    }
    setInput("");
  };

  const onKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") exec(input);
    else if (e.key === "ArrowUp" && history.length) {
      e.preventDefault();
      const i = Math.min(history.length - 1, hIdx + 1);
      setHIdx(i);
      setInput(history[i]);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      const i = hIdx - 1;
      setHIdx(Math.max(-1, i));
      setInput(i >= 0 ? history[i] : "");
    }
  };

  return (
    <div className={styles.term}>
      <div className={styles.termBar}>
        {QUICK.map((q) => (
          <button key={q} type="button" className={`${shell.iconBtn}${q === last && !lastWasWrite ? ` ${styles.quickOn}` : ""}`} onClick={() => exec(q)}>
            {q}
          </button>
        ))}
        <label className={styles.live}>
          <input
            type="checkbox"
            checked={live}
            onChange={(e) => {
              setLive(e.target.checked);
              setFrozen(actions.cluster()?.kubectl(last) ?? null);
            }}
          />{" "}
          live
        </label>
      </div>
      <pre className={styles.termOut} aria-live="off">
        {lastWasWrite ?? `$ kubectl ${last}${live ? "   (live)" : ""}\n${output}`}
      </pre>
      <div className={styles.termIn}>
        <label htmlFor={inputId}>$ kubectl</label>
        <input
          id={inputId}
          type="text"
          value={input}
          spellCheck={false}
          autoComplete="off"
          placeholder="scale deployment/web --replicas=5   (type help)"
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKey}
        />
      </div>
    </div>
  );
}

function BottomPanel({ logs, store, actions, onChanged }: { logs: LogEntry[]; store: Store; actions: Actions; onChanged: () => void }) {
  const [tab, setTab] = useState<"kubectl" | "events">("kubectl");
  return (
    <div className={styles.bottom}>
      <div className={styles.bottomTabs} role="tablist" aria-label="Cluster output">
        {(["kubectl", "events"] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>
            {t === "kubectl" ? "kubectl" : "Events"}
          </button>
        ))}
      </div>
      <div className={styles.bottomBody} role="tabpanel">
        {tab === "kubectl" ? <Terminal store={store} actions={actions} onChanged={onChanged} /> : <EventLog logs={logs} title="Events · newest first" />}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ add menu */
function AddMenu({ onAddNode, onNew }: { onAddNode: (s: NodeSize) => void; onNew: (k: "new-deploy" | "new-svc") => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const menuId = useId();
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const pick = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  return (
    <div className={shell.addWrap} ref={ref}>
      <button type="button" className="btn primary" aria-expanded={open} aria-controls={menuId} onClick={() => setOpen(!open)}>
        + Add
      </button>
      {open ? (
        <div className={shell.addMenu} id={menuId}>
          <button type="button" onClick={pick(() => onNew("new-deploy"))}>
            <b>Deployment</b>
            <span>Run N copies of a container image and keep them running.</span>
          </button>
          <button type="button" onClick={pick(() => onNew("new-svc"))}>
            <b>Service</b>
            <span>A stable address that spreads traffic over a deployment&apos;s Ready pods.</span>
          </button>
          {(Object.keys(NODE_SIZES) as NodeSize[]).map((s) => (
            <button key={s} type="button" onClick={pick(() => onAddNode(s))}>
              <b>Node · {s}</b>
              <span>
                {cpu(NODE_SIZES[s].cpu)} CPU · {mem(NODE_SIZES[s].memory)} · ${NODE_SIZES[s].cost}/month
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ diagnosis */
function K8sDiagnosisBox({ store, onFix }: { store: Store; onFix: (f: K8sFix) => void }) {
  const d = diagnoseK8s(useLabMetrics(store));
  const f = d.fix;
  return <DiagnosisBox d={d} fixLabel={f?.label} direct={f?.direct} onFix={f ? () => onFix(f) : undefined} />;
}

/* ------------------------------------------------------------------ lab */
function openFromHash(m: K8sLabModel): boolean {
  const params = new URLSearchParams(window.location.hash.slice(1));
  const c = params.get("c");
  const s = params.get("s") as ScenarioId | null;
  if (c && CHALLENGES.some((x) => x.id === c)) {
    m.cluster.startChallenge(c);
    return true;
  }
  if (s && SCENARIOS.some((x) => x.id === s)) {
    m.cluster.load(s);
    return true;
  }
  return false;
}

export function K8sClusterLab() {
  const { modelRef, rootRef, dotsSvgRef, structSnap, metricsStore, logs, paused, setPaused, sync, resetVisuals, onAnchorsMeasured } = useLabDriver<
    ClusterSnapshot,
    K8sLabModel
  >(() => new K8sLabModel(), openFromHash);
  const [selection, setSelection] = useState<Selection>(null);
  const [sideTab, setSideTab] = useState<SideTab>("inspect");
  const [showHint, setShowHint] = useState(false);
  const [focus, setFocus] = useState<K8sFocus | null>(null);
  const scenarioRef = useRef<ScenarioId>("starter");
  const live = useLabMetrics(metricsStore);

  const select = useCallback((s: Selection) => {
    setSelection(s);
    setFocus(null);
    setSideTab("inspect");
  }, []);

  const reset = useCallback(() => {
    resetVisuals();
    setSelection(null);
    setFocus(null);
  }, [resetVisuals]);

  const actions: Actions = {
    run: (fn) => {
      const m = modelRef.current;
      if (!m) return null;
      const err = fn(m.cluster);
      sync();
      return err;
    },
    select,
    cluster: () => modelRef.current?.cluster ?? null,
  };

  const load = (id: ScenarioId) => {
    scenarioRef.current = id;
    modelRef.current?.cluster.load(id);
    setShowHint(false);
    reset();
  };

  const challenge = live.challenge ? { ...live.challenge, holdS: live.challenge.holdSeconds } : null;

  const startChallenge = (id: string) => {
    modelRef.current?.cluster.startChallenge(id);
    setShowHint(false);
    setSideTab("inspect");
    reset();
  };
  // openFromHash handles the first load; this handles a new #c= while the lab is open
  useChallengeHash(CHALLENGES, startChallenge, false);
  const at = CHALLENGES.findIndex((c) => c.id === live.challenge?.id);
  const next = at >= 0 ? CHALLENGES[at + 1] : undefined;

  /** "Fix it here": do it at once, or open the object with the one setting lit up. */
  const onFix = (f: K8sFix) => {
    const c = modelRef.current?.cluster;
    if (!c) return;
    if (f.direct) {
      applyK8sOp(c, f.op);
      if (f.op.kind === "restart-challenge") reset();
      else sync();
      return;
    }
    const t = f.target;
    setSideTab("inspect");
    setSelection(t && t.kind !== "overview" ? t : null);
    setFocus(f.focus ?? null);
  };

  return (
    <LabFrame
      rootRef={rootRef}
      title="Cluster Lab"
      addButtons={
        <>
        <ChallengesButton topic="kubernetes" completed={live.completed} total={CHALLENGES.length} onOpen={() => setSideTab("challenges")} />
        <AddMenu
          onAddNode={(size) => {
            actions.run((c) => c.addNode(size));
          }}
          onNew={(k) => select({ kind: k, seq: Date.now() })}
        />
        </>
      }
      paused={paused}
      onTogglePause={() => setPaused((p) => !p)}
      onReset={() => {
        const c = modelRef.current?.cluster;
        if (!c) return;
        if (c.snapshot().challenge) c.restartChallenge();
        else c.load(scenarioRef.current);
        reset();
      }}
      board={
        <BoardWithHead head={<K8sDiagnosisBox store={metricsStore} onFix={onFix} />}>
          <Board snapshot={structSnap} store={metricsStore} selection={selection} dotsSvgRef={dotsSvgRef} onSelect={select} onAnchorsMeasured={onAnchorsMeasured} />
        </BoardWithHead>
      }
      logs={logs}
      onChallenges={() => setSideTab("challenges")}
      hasNext={false}
      bottomName="kubectl"
      bottomHeight={250}
      bottom={<BottomPanel logs={logs} store={metricsStore} actions={actions} onChanged={sync} />}
      sidebar={
        <LabSidebar
          activeChallenge={
            <ActiveChallengeCard
              challenge={challenge}
              showHint={showHint}
              onToggleHint={() => setShowHint((h) => !h)}
              onRestart={() => {
                modelRef.current?.cluster.restartChallenge();
                reset();
              }}
              onClose={() => {
                modelRef.current?.cluster.stopChallenge();
                setShowHint(false);
                sync();
              }}
              onNext={next ? () => startChallenge(next.id) : undefined}
            />
          }
          sideTab={sideTab}
          onChangeTab={setSideTab}
          inspector={
            <>
              {selection ? (
                <div className="btn-row" style={{ marginBottom: 8 }}>
                  <button type="button" className={shell.iconBtn} onClick={() => setSelection(null)}>
                    ← Cluster
                  </button>
                </div>
              ) : null}
              <Inspector store={metricsStore} selection={selection} actions={actions} onLoad={load} onStartFirst={() => startChallenge(CHALLENGES[0].id)} focus={focus} />
            </>
          }
          challenges={
            <ChallengeList
              topic="kubernetes"
              challenges={CHALLENGES}
              completed={live.completed}
              currentId={live.challenge?.id ?? null}
              onStart={startChallenge}
            />
          }
        />
      }
    />
  );
}

/** Memory each live pod of a deployment uses now, in Mi. */
function podsUsing(snap: ClusterSnapshot, name: string): number[] {
  return snap.nodes.flatMap((n) => n.pods).filter((p) => p.deployment === name && !p.terminating).map((p) => p.memory);
}
