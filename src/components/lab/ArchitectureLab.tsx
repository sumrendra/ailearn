"use client";

import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import {
  ArchitectureLab as ArchModel,
  CHALLENGES,
  KINDS,
  SPEC,
  TEMPLATES,
  decodeDesign,
  encodeDesign,
  type ArchSnapshot,
  type NodeKind,
  type NodeSettings,
  type NodeView,
  type RequestClass,
  type TemplateId,
} from "@/engines/system/architecture";
import type { DiagnosisFix } from "@/engines/system/architecture-diagnosis";
import { ActiveChallengeCard, ChallengeList, ChallengesButton, LabFrame, LabSidebar, SegControl, type SideTab } from "./shell/LabChrome";
import { Field, Range, Toggle } from "./shell/Controls";
import { curve, useLabMetrics, type AnchorMap, type MetricsStore } from "./shell/store";
import { useLabDriver } from "./shell/useLabDriver";
import shell from "./shell/lab.module.css";
import pipe from "./shell/pipeline-lab.module.css";
import styles from "./ArchitectureLab.module.css";

type Store = MetricsStore<ArchSnapshot>;

/* ------------------------------------------------------------------ layout */
const COLUMNS: ReadonlyArray<{ id: string; title: string; kinds: readonly NodeKind[] }> = [
  { id: "edge", title: "Users & edge", kinds: ["client", "cdn", "gateway"] },
  { id: "lb", title: "Load balancing", kinds: ["lb"] },
  { id: "services", title: "Services", kinds: ["service"] },
  { id: "data", title: "Data", kinds: ["cache", "db", "storage"] },
  { id: "async", title: "Async", kinds: ["queue", "workers"] },
];

const ADDABLE: readonly NodeKind[] = ["cdn", "gateway", "lb", "service", "cache", "db", "storage", "queue", "workers"];

const pct = (x: number) => `${Math.round(x * 100)}%`;
const utilClass = (u: number) => (u >= 1 ? styles.bad : u >= 0.7 ? styles.warn : styles.ok);
const money = (n: number) => `$${n.toLocaleString("en-US")}`;
const num = (n: number) => Math.round(n).toLocaleString("en-US");

/* ------------------------------------------------------------------ board */
function measureAndDraw(board: HTMLDivElement, linksSvg: SVGSVGElement, dotsSvg: SVGSVGElement | null, snap: ArchSnapshot): AnchorMap {
  // shrink the overlays first: otherwise they keep the board as wide as it ever was
  for (const svg of [linksSvg, dotsSvg]) {
    svg?.setAttribute("width", "0");
    svg?.setAttribute("height", "0");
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
      y: r.top - br.top + sy + Math.min(r.height / 2, 26),
      t: r.top - br.top + sy,
      b: r.bottom - br.top + sy,
    };
  });
  const w = String(board.scrollWidth);
  const h = String(board.scrollHeight);
  for (const svg of [linksSvg, dotsSvg]) {
    if (!svg) continue;
    svg.setAttribute("width", w);
    svg.setAttribute("height", h);
  }
  const paths: SVGPathElement[] = [];
  for (const e of snap.edges) {
    const a = anchors[e.from];
    const b = anchors[e.to];
    if (!a || !b) continue;
    const [x0, y0, x1, y1, x2, y2, x3, y3] = curve(a, b);
    const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p.setAttribute("d", `M${x0} ${y0} C ${x1} ${y1}, ${x2} ${y2}, ${x3} ${y3}`);
    p.setAttribute("fill", "none");
    p.setAttribute("stroke", "var(--muted)");
    p.setAttribute("stroke-opacity", "0.35");
    p.setAttribute("stroke-width", "1.4");
    paths.push(p);
  }
  linksSvg.replaceChildren(...paths);
  return anchors;
}

const ArchBoard = memo(function ArchBoard({
  snapshot,
  store,
  selection,
  dotsSvgRef,
  onSelect,
  onAnchorsMeasured,
  onOpenAdd,
  onFix,
}: {
  snapshot: ArchSnapshot;
  store: Store;
  selection: string | null;
  dotsSvgRef: RefObject<SVGSVGElement | null>;
  onSelect: (id: string) => void;
  onAnchorsMeasured: (a: AnchorMap) => void;
  onOpenAdd: () => void;
  onFix: (f: DiagnosisFix) => void;
}) {
  const boardRef = useRef<HTMLDivElement>(null);
  const linksRef = useRef<SVGSVGElement>(null);
  const latest = useRef({ snapshot, onAnchorsMeasured });

  useLayoutEffect(() => {
    latest.current = { snapshot, onAnchorsMeasured };
    const board = boardRef.current;
    const links = linksRef.current;
    if (!board || !links) return;
    onAnchorsMeasured(measureAndDraw(board, links, dotsSvgRef.current, snapshot));
  }, [snapshot, dotsSvgRef, onAnchorsMeasured]);

  useEffect(() => {
    const board = boardRef.current;
    if (!board) return;
    const remeasure = () => {
      const links = linksRef.current;
      if (!links) return;
      latest.current.onAnchorsMeasured(measureAndDraw(board, links, dotsSvgRef.current, latest.current.snapshot));
    };
    const ro = new ResizeObserver(remeasure);
    ro.observe(board);
    for (const child of board.querySelectorAll("[data-col]")) ro.observe(child);
    return () => ro.disconnect();
  }, [dotsSvgRef, snapshot]);

  const cols = COLUMNS.map((c) => ({ ...c, nodes: snapshot.nodes.filter((n) => c.kinds.includes(n.kind)) })).filter((c) => c.nodes.length);

  return (
    <div className={styles.stageWrap}>
      <StatsBar store={store} onSelect={onSelect} />
      <div className={styles.read}>
        <DiagnosisCard store={store} onFix={onFix} />
        <RequestTrace store={store} onSelect={onSelect} />
      </div>
      <div
        className={`${shell.labBoard} ${styles.board}`}
        ref={boardRef}
        style={{ gridTemplateColumns: `repeat(${cols.length}, minmax(148px, 1fr))` }}
      >
        <svg className={shell.labLinks} ref={linksRef} aria-hidden="true" />
        <svg className={shell.labDots} ref={dotsSvgRef} aria-hidden="true" />
        {cols.map((c) => (
          <div key={c.id} className={shell.labCol} data-col={c.id}>
            <div className="eyebrow">{c.title}</div>
            {c.nodes.map((n) => (
              <NodeCard key={n.id} id={n.id} store={store} selected={selection === n.id} onSelect={onSelect} />
            ))}
            {snapshot.nodes.length === 1 && c.id === "edge" ? (
              <button type="button" className={shell.empty} onClick={onOpenAdd}>
                + Add your first component
              </button>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
});

function NodeCard({ id, store, selected, onSelect }: { id: string; store: Store; selected: boolean; onSelect: (id: string) => void }) {
  const snap = useLabMetrics(store);
  const n = snap.nodes.find((x) => x.id === id);
  if (!n) return null;
  const warn = snap.warnings.find((w) => w.node === id);
  const status = n.down ? (
    <span className={styles.badTxt}>down</span>
  ) : n.slow ? (
    <span className={styles.warnTxt}>slow</span>
  ) : n.bottleneck ? (
    <span className={n.util >= 1 ? styles.badTxt : styles.warnTxt}>{n.util >= 1 ? "overloaded" : "busiest"}</span>
  ) : null;
  const showBar = n.kind !== "client" && n.kind !== "queue" && Number.isFinite(n.util);
  return (
    <button
      type="button"
      data-anchor={id}
      className={`${shell.lcard}${selected ? ` ${shell.sel}` : ""}${n.down ? ` ${shell.down}` : ""} ${styles.node}`}
      onClick={() => onSelect(id)}
      aria-label={`${n.name}${n.name === KINDS[n.kind].label ? "" : `, ${KINDS[n.kind].label}`}${n.kind !== "client" ? `, ${pct(n.util)} busy` : ""}${warn ? `. Warning: ${warn.text}` : ""}`}
    >
      <span className={shell.lcardH}>
        <b>
          {warn ? (
            <span className={warn.level === "bad" ? styles.badTxt : styles.warnTxt} aria-hidden="true">
              ⚠{" "}
            </span>
          ) : null}
          {n.name}
        </b>
        {status ?? <span>{n.kind === "service" || n.name === KINDS[n.kind].label ? "" : KINDS[n.kind].label}</span>}
      </span>
      {showBar ? (
        <span className={styles.bar}>
          <i className={utilClass(n.util)} style={{ width: `${Math.min(100, n.util * 100)}%` }} />
          <em>{pct(n.util)}</em>
        </span>
      ) : null}
      {n.detail ? <span className={styles.detail}>{n.detail}</span> : null}
      {n.units.length > 1 || n.kind === "db" ? (
        <span className={styles.units}>
          {n.units.map((u) => (
            <span
              key={u.id}
              className={`${styles.unit} ${u.up ? utilClass(u.util) : styles.unitDown}`}
              title={`${u.label}: ${u.up ? pct(u.util) : u.role}`}
            >
              {n.kind === "db" ? (u.role === "primary" ? "P" : u.role === "replica" ? "R" : "✕") : u.up ? "" : "✕"}
            </span>
          ))}
        </span>
      ) : null}
    </button>
  );
}

function StatsBar({ store, onSelect }: { store: Store; onSelect: (id: string) => void }) {
  const s = useLabMetrics(store);
  const m = s.metrics;
  const b = m.bottleneck ? s.nodes.find((n) => n.id === m.bottleneck) : undefined;
  return (
    <div className={styles.stats} aria-live="off">
      <span title="Requests a second arriving now">
        traffic <b>{num(m.rps)}/s</b>
      </span>
      <span title="The slowest 1% take longer than this">
        p99 <b className={m.p99 >= 500 ? styles.badTxt : m.p99 >= 250 ? styles.warnTxt : ""}>{num(m.p99)} ms</b>
      </span>
      <span title="Customers' requests that failed, over the last 3 seconds">
        errors <b className={m.errorRate >= 0.01 ? styles.badTxt : ""}>{(m.errorRate * 100).toFixed(m.errorRate > 0 && m.errorRate < 0.1 ? 1 : 0)}%</b>
      </span>
      <span>
        cost <b>{money(m.costPerMonth)}/mo</b>
      </span>
      {m.staleRate > 0 ? (
        <span title="People who reload right after writing and don't see it">
          own write missing <b className={styles.warnTxt}>{pct(m.staleRate)}</b>
        </span>
      ) : null}
      {m.noisyRps > 0 ? (
        <span>
          noisy client blocked <b className={m.noisyShed > 0.5 ? "" : styles.warnTxt}>{pct(m.noisyShed)}</b>
        </span>
      ) : null}
      {b ? (
        <button type="button" className={styles.statBtn} onClick={() => onSelect(b.id)}>
          busiest <b className={m.bottleneckUtil >= 1 ? styles.badTxt : styles.warnTxt}>{b.name} {pct(m.bottleneckUtil)}</b>
        </button>
      ) : null}
      {s.banner ? <span className={styles.banner}>{s.banner}</span> : null}
    </div>
  );
}

/** What is wrong right now, why, and one thing to do about it. */
function DiagnosisCard({ store, onFix }: { store: Store; onFix: (f: DiagnosisFix) => void }) {
  const d = useLabMetrics(store).diagnosis;
  const f = d.fix;
  const direct = f ? f.add !== null || f.action !== null : false;
  const tone = d.level === "bad" ? pipe.diagBad : d.level === "ok" ? pipe.diagOk : pipe.diagNeutral;
  const pill = d.level === "bad" ? pipe.vBad : d.level === "ok" ? pipe.vOk : pipe.vWarn;
  return (
    <div className={`${pipe.diag} ${tone} ${styles.diag}`}>
      <span className={`${pipe.pill} ${pill}`}>{d.level === "bad" ? "Problem" : d.level === "ok" ? "✓ OK" : "Weak spot"}</span>
      <div className={pipe.diagMain}>
        <span>
          <b>{d.title}.</b> {d.why}
        </span>
        {f && !direct ? (
          <span className={pipe.diagFix}>
            <b>Try:</b> {f.label.charAt(0).toLowerCase() + f.label.slice(1)}.
          </span>
        ) : null}
      </div>
      {f ? (
        <button type="button" className="btn primary" data-lab-fix="" onClick={() => onFix(f)}>
          {direct ? `${f.label} ›` : "Fix it here ›"}
        </button>
      ) : null}
    </div>
  );
}

const CLASS_LABEL: Readonly<Record<RequestClass, string>> = { read: "Read", write: "Write", static: "File" };

/** One request, stage by stage, with what each stage adds. */
function RequestTrace({ store, onSelect }: { store: Store; onSelect: (id: string) => void }) {
  const s = useLabMetrics(store);
  const [picked, setPicked] = useState<RequestClass>("read");
  const classes = (["read", "write", "static"] as const).filter((c) => s.traces[c].length);
  const cls = classes.includes(picked) ? picked : classes[0];
  if (!cls) return null;
  const steps = s.traces[cls];
  const total = steps.reduce((a, x) => a + x.ms, 0);
  return (
    <div className={styles.trace}>
      <div className={shell.seg} role="group" aria-label="Kind of request">
        {classes.map((c) => (
          <button key={c} type="button" aria-pressed={c === cls} onClick={() => setPicked(c)}>
            {CLASS_LABEL[c]}
          </button>
        ))}
      </div>
      <ol className={styles.traceSteps}>
        {steps.map((x, i) => (
          <li key={`${x.node}-${i}`}>
            <button type="button" className={x.drop >= 0.01 ? styles.traceBad : ""} onClick={() => onSelect(x.node)} title={x.note || undefined}>
              <b>{x.name}</b> {x.drop >= 0.995 ? "down" : `${x.ms < 10 ? x.ms.toFixed(0) : num(x.ms)} ms`}
              {x.drop >= 0.01 && x.drop < 0.995 ? ` · ${pct(x.drop)} fail` : ""}
              {x.note ? <small>{x.note}</small> : null}
            </button>
          </li>
        ))}
      </ol>
      <span className={styles.traceTotal}>
        about <b>{num(total)} ms</b>
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------ controls */
function StepperCtl({ label, value, min, max, onChange, note, highlight }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void; note?: ReactNode; highlight?: boolean }) {
  return (
    <Field label={null} highlight={highlight}>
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
      {note ? <p className="note" style={{ marginTop: 6 }}>{note}</p> : null}
    </Field>
  );
}

/* ------------------------------------------------------------------ inspector */
interface Actions {
  configure: (id: string, patch: Partial<NodeSettings>) => void;
  kill: (id: string, instance?: number) => void;
  restart: (id: string, instance?: number) => void;
  failPrimary: (id: string, shard: number) => void;
  toggleSlow: (id: string) => void;
  toggleSlowServer: (id: string, i: number) => void;
  startFirst: () => void;
  flush: (id: string) => void;
  spike: () => void;
  remove: (id: string) => string | null;
  rename: (id: string, name: string) => void;
  connect: (from: string, to: string) => string | null;
  disconnect: (from: string, to: string) => void;
  options: (id: string) => Array<{ id: string; name: string; linked: boolean }>;
  loadTemplate: (id: TemplateId) => void;
  share: () => void;
  openChallenges: () => void;
}

function NodeInspector({ node: n, snap, actions, focus }: { node: NodeView; snap: ArchSnapshot; actions: Actions; focus: keyof NodeSettings | null }) {
  const [err, setErr] = useState<string | null>(null);
  const nameId = useId();
  const s = n.settings;
  const info = KINDS[n.kind];
  const set = (patch: Partial<NodeSettings>) => actions.configure(n.id, patch);
  const hl = (k: keyof NodeSettings) => focus === k;
  const locked = snap.challenge && !snap.challenge.won ? "The challenge sets the traffic" : undefined;
  const slowAt = n.units.findIndex((u) => u.slow);
  const inbound = snap.edges.filter((e) => e.to === n.id).map((e) => snap.nodes.find((x) => x.id === e.from)?.name ?? e.from);
  const opts = actions.options(n.id);

  return (
    <>
      <h3>{n.name}</h3>
      <p className="note" style={{ marginTop: 0 }}>
        {info.label}: {info.blurb}
      </p>
      <div className={shell.stat}>
        <div>
          {n.kind === "client" ? "sending" : n.kind === "db" || n.kind === "workers" ? "ops/s" : "req/s in"}
          <b>{num(n.kind === "client" ? snap.metrics.rps : n.load)}</b>
        </div>
        {n.kind !== "client" ? (
          <div className={n.util >= 1 ? shell.bad : n.util >= 0.7 ? shell.warn : ""}>
            busiest unit<b>{pct(n.util)}</b>
          </div>
        ) : null}
        <div>
          cost<b>{money(n.cost)}</b>
        </div>
      </div>

      {n.kind === "client" ? (
        <>
          {locked ? <p className="note">The challenge sets the traffic. Change the system instead.</p> : null}
          <Range label="Requests a second" value={s.rps} min={0} max={5000} step={50} format={num} locked={locked} onChange={(rps) => set({ rps })} />
          <Range label="Writes" value={s.writeRatio} min={0} max={0.6} step={0.01} format={pct} locked={locked} onChange={(writeRatio) => set({ writeRatio })} />
          <Range label="Files and images" value={s.staticRatio} min={0} max={0.9} step={0.05} format={pct} locked={locked} onChange={(staticRatio) => set({ staticRatio })} />
          <Range
            label="One noisy client sends"
            value={s.noisy}
            min={0}
            max={5000}
            step={50}
            format={(v) => (v ? `${num(v)}/s` : "nothing")}
            locked={locked}
            onChange={(noisy) => set({ noisy })}
            note="On top of the normal traffic. Errors count your other customers only."
          />
          <div className="btn-row">
            <button type="button" className="btn" onClick={actions.spike}>
              Spike ×3 for 15 s
            </button>
          </div>
        </>
      ) : null}

      {n.kind === "service" ? (
        <>
          <StepperCtl label={s.target ? "Servers (at least)" : "Servers"} value={s.instances} min={1} max={8} onChange={(instances) => set({ instances })} highlight={hl("instances")} />
          <Field label="Server size" highlight={hl("size")}>
            <SegControl
              label="Server size"
              options={["small", "large"] as const}
              value={s.size}
              format={(v) => (v === "small" ? `Small · ${SPEC.service.small.capacity}/s · $${SPEC.service.small.cost}` : `Large · ${SPEC.service.large.capacity}/s · $${SPEC.service.large.cost}`)}
              onChange={(size) => set({ size })}
            />
          </Field>
          <Field label="Spread over zones" highlight={hl("zones")} note={`Zone A holds ${Math.ceil(n.units.length / s.zones)} of the ${n.units.length}. The load balancer needs a standby pair to survive a zone too.`}>
            <SegControl label="Spread over zones" options={[1, 2, 3] as const} value={s.zones} format={(v) => (v === 1 ? "1 zone" : `${v} zones`)} onChange={(zones) => set({ zones })} />
          </Field>
          <Toggle
            label="Autoscaling"
            on={s.target > 0}
            onChange={(on) => set({ target: on ? 0.8 : 0 })}
            highlight={hl("target") && s.target === 0}
            note={`Adds servers when they get busy. A new one takes about ${SPEC.autoscale.noticeS + SPEC.autoscale.bootS} seconds to be noticed as missing and started.`}
          />
          {s.target > 0 ? <Range label="Keep servers at most" value={s.target} min={0.4} max={0.9} step={0.05} format={(v) => `${pct(v)} busy`} onChange={(target) => set({ target })} highlight={hl("target")} /> : null}
          <Toggle
            label="Each write sends an email (300 ms)"
            on={s.slowWork}
            onChange={(slowWork) => set({ slowWork })}
            note="Link this service to a queue to send emails in the background instead."
          />
          <div className={shell.ctl}>
            <div className={shell.lbl}>Servers: click one to crash or restart it</div>
            <div className={styles.instRow}>
              {n.units.map((u, i) => (
                <button
                  key={u.id}
                  type="button"
                  className={`${styles.inst} ${u.up ? utilClass(u.util) : styles.unitDown}`}
                  onClick={() => (u.up ? actions.kill(n.id, i) : actions.restart(n.id, i))}
                  aria-label={u.up ? `Crash server ${i + 1}` : `Restart server ${i + 1}`}
                >
                  {u.label}
                  <small>{u.up ? (u.slow ? `slow ${pct(u.util)}` : pct(u.util)) : "down"}</small>
                </button>
              ))}
            </div>
            <div className="btn-row" style={{ marginTop: 8 }}>
              <button type="button" className="btn" onClick={() => actions.toggleSlowServer(n.id, slowAt >= 0 ? slowAt : n.units.length > 1 ? 1 : 0)}>
                {slowAt >= 0 ? `Make #${slowAt + 1} fast again` : "Make one server slow"}
              </button>
            </div>
          </div>
        </>
      ) : null}

      {n.kind === "lb" || n.kind === "gateway" || n.kind === "cache" || n.kind === "queue" ? (
        <Field label="Machines" highlight={hl("instances")} note="A standby pair costs double. The second machine runs in another zone and takes over when the first one fails.">
          <SegControl label="Machines" options={[1, 2] as const} value={s.instances} format={(v) => (v === 1 ? "Single" : "Standby pair")} onChange={(instances) => set({ instances })} />
        </Field>
      ) : null}

      {n.kind === "lb" ? (
        <Field label="Who gets the next request?" highlight={hl("algo")} note={s.algo === "least" ? "Whoever has the fewest requests in flight. A slow server gets less by itself." : "Each server in turn. Simple, and fair only when all servers are equally fast."}>
          <SegControl label="Balancing method" options={["round-robin", "least"] as const} value={s.algo} format={(v) => (v === "least" ? "Least connections" : "Round robin")} onChange={(algo) => set({ algo })} />
        </Field>
      ) : null}

      {n.kind === "gateway" ? (
        <>
          <Range label="Limit per client" value={s.perClient} min={0} max={1000} step={10} format={(v) => (v ? `${num(v)}/s` : "off")} onChange={(perClient) => set({ perClient })} highlight={hl("perClient")} note="Stops one client from using up everything. The rest get a fast 429." />
          <Range label="Limit for the whole site" value={s.rateLimit} min={0} max={5000} step={50} format={(v) => (v ? `${num(v)}/s` : "off")} onChange={(rateLimit) => set({ rateLimit })} highlight={hl("rateLimit")} note="Protects the servers, but turns away customers as well." />
        </>
      ) : null}

      {n.kind === "cache" || n.kind === "cdn" ? (
        <>
          <Range label={n.kind === "cdn" ? "Hit ratio for files" : "Hit ratio for reads"} value={s.hitRatio} min={0} max={0.99} step={0.01} format={pct} onChange={(hitRatio) => set({ hitRatio })} highlight={hl("hitRatio")} />
          <div className="btn-row">
            <button type="button" className="btn" onClick={() => actions.flush(n.id)}>
              Flush (start cold)
            </button>
          </div>
        </>
      ) : null}

      {n.kind === "db" ? (
        <>
          <StepperCtl label="Read replicas per shard" value={s.replicas} min={0} max={3} onChange={(replicas) => set({ replicas })} highlight={hl("replicas")} note="Replicas serve reads and stand by to replace a failed primary." />
          {s.replicas > 0 ? (
            <>
              <Field label="Replicas run in" highlight={hl("zones")}>
                <SegControl label="Replicas run in" options={[1, 2] as const} value={s.zones} format={(v) => (v === 1 ? "The same zone" : "Another zone")} onChange={(zones) => set({ zones })} />
              </Field>
              <Toggle label="Read your own writes" on={s.readOwn} onChange={(readOwn) => set({ readOwn })} highlight={hl("readOwn")} note="For a few seconds after someone writes, their reads go to the primary." />
            </>
          ) : null}
          <StepperCtl label="Shards" value={s.shards} min={1} max={4} onChange={(shards) => set({ shards })} highlight={hl("shards")} note="Each shard's primary owns part of the data, so writes split too. A new shard means copying keys while users keep working." />
          <Field label="Which shard has a key?" highlight={hl("placement")} note={s.placement === "ring" ? "Consistent hashing: a new shard takes over only its own share." : "Simple, but a new shard changes almost every answer, so most keys have to move."}>
            <SegControl label="Key placement" options={["mod", "ring"] as const} value={s.placement} format={(v) => (v === "ring" ? "Hash ring" : "hash % N")} onChange={(placement) => set({ placement })} />
          </Field>
          {s.shards > 1 ? <Toggle label="One shard holds a hot key range" on={s.hotShard} onChange={(hotShard) => set({ hotShard })} highlight={hl("hotShard")} /> : null}
          <div className={shell.ctl}>
            <div className={shell.lbl}>Failures</div>
            <div className="btn-row">
              {Array.from({ length: s.shards }, (_, sh) => (
                <button key={sh} type="button" className={`btn ${shell.danger}`} onClick={() => actions.failPrimary(n.id, sh)}>
                  Fail primary{s.shards > 1 ? ` (shard ${sh + 1})` : ""}
                </button>
              ))}
              {n.units.some((u) => !u.up) ? (
                <button type="button" className="btn" onClick={() => actions.restart(n.id)}>
                  Restart primary
                </button>
              ) : null}
            </div>
          </div>
        </>
      ) : null}

      {n.kind === "workers" ? (
        <>
          <StepperCtl label="Workers" value={s.instances} min={1} max={8} onChange={(instances) => set({ instances })} highlight={hl("instances")} note={`Each worker does about ${SPEC.workers.rate} slow jobs a second.`} />
          <Field label="Spread over zones" highlight={hl("zones")}>
            <SegControl label="Spread over zones" options={[1, 2, 3] as const} value={s.zones} format={(v) => (v === 1 ? "1 zone" : `${v} zones`)} onChange={(zones) => set({ zones })} />
          </Field>
        </>
      ) : null}

      {n.kind !== "client" && n.kind !== "service" && n.kind !== "db" ? (
        <div className={shell.ctl}>
          <div className={shell.lbl}>Failures</div>
          <div className="btn-row">
            {n.down || (n.kind === "workers" && n.units.some((u) => !u.up)) ? (
              <button type="button" className="btn" onClick={() => actions.restart(n.id)}>
                Restart
              </button>
            ) : (
              <button type="button" className={`btn ${shell.danger}`} onClick={() => actions.kill(n.id)}>
                {n.kind === "workers" ? "Crash a worker" : s.instances > 1 ? "Fail one machine" : "Fail it"}
              </button>
            )}
            <button type="button" className="btn" onClick={() => actions.toggleSlow(n.id)} aria-pressed={n.slow}>
              {n.slow ? "Make healthy" : "Make slow"}
            </button>
          </div>
        </div>
      ) : null}
      {n.kind === "service" || n.kind === "db" ? (
        <div className="btn-row">
          <button type="button" className="btn" onClick={() => actions.toggleSlow(n.id)} aria-pressed={n.slow}>
            {n.slow ? "Make healthy" : "Make slow"}
          </button>
        </div>
      ) : null}

      {opts.length ? (
        <>
          <h4>Sends requests to</h4>
          <div className={styles.links}>
            {opts.map((o) => (
              <label key={o.id} className={styles.linkOpt}>
                <input
                  type="checkbox"
                  checked={o.linked}
                  onChange={(e) => {
                    if (e.target.checked) setErr(actions.connect(n.id, o.id));
                    else {
                      actions.disconnect(n.id, o.id);
                      setErr(null);
                    }
                  }}
                />
                {o.name}
              </label>
            ))}
          </div>
        </>
      ) : null}
      {inbound.length ? <p className="note">Receives from: {inbound.join(", ")}</p> : null}

      {n.kind !== "client" ? (
        <>
          <div className={shell.ctl}>
            <label htmlFor={nameId}>Name</label>
            <input id={nameId} type="text" defaultValue={n.name} maxLength={18} onBlur={(e) => actions.rename(n.id, e.target.value)} />
          </div>
          <div className="btn-row">
            <button type="button" className={`btn ${shell.danger}`} onClick={() => setErr(actions.remove(n.id))}>
              Remove {n.name}
            </button>
          </div>
        </>
      ) : null}
      {err ? <p className={shell.errMsg}>{err}</p> : null}
    </>
  );
}

function Overview({ snap, actions, shareMsg }: { snap: ArchSnapshot; actions: Actions; shareMsg: string | null }) {
  const m = snap.metrics;
  return (
    <>
      <h3>{snap.challenge ? "Your system" : "How to use this lab"}</h3>
      {snap.challenge ? (
        <p className="note" style={{ marginTop: 0 }}>
          Click any component to change it, link it or break it. Add components from the toolbar.
        </p>
      ) : (
        <>
          <ol>
            <li>
              <b>Read the box above the diagram.</b> It names the biggest problem and why it happens.
            </li>
            <li>
              <b>Press its button.</b> It adds the missing part, or opens the right component with the setting lit up.
            </li>
            <li>
              <b>Watch the numbers.</b> One fix often uncovers the next bottleneck.
            </li>
          </ol>
          <div className="btn-row">
            <button type="button" className="btn primary" onClick={actions.startFirst}>
              Start the first challenge
            </button>
          </div>
        </>
      )}
      <div className={shell.stat}>
        <div>
          p50<b>{m.p50} ms</b>
        </div>
        <div className={m.p99 >= 500 ? shell.bad : m.p99 >= 250 ? shell.warn : ""}>
          p99<b>{m.p99} ms</b>
        </div>
        <div className={m.errorRate >= 0.01 ? shell.bad : ""}>
          errors<b>{(m.errorRate * 100).toFixed(1)}%</b>
        </div>
        <div>
          cost<b>{money(m.costPerMonth)}</b>
        </div>
        {m.writeP50 ? (
          <div>
            write p50<b>{m.writeP50} ms</b>
          </div>
        ) : null}
        {m.queueBacklog ? (
          <div className={m.queueDelayS > 5 ? shell.warn : ""}>
            queue<b>{Number.isFinite(m.queueDelayS) ? `${m.queueDelayS.toFixed(1)} s` : "stuck"}</b>
          </div>
        ) : null}
      </div>

      <h4>All weak spots</h4>
      {snap.warnings.length ? (
        <ul className={styles.warnings}>
          {snap.warnings.map((w, i) => (
            <li key={i} className={w.level === "bad" ? styles.badTxt : styles.warnTxt}>
              <span aria-hidden="true">⚠ </span>
              {w.text}
            </li>
          ))}
        </ul>
      ) : (
        <p className="note">No single points of failure or wiring problems. Now try breaking something.</p>
      )}

      <h4>Start from</h4>
      <div className={styles.templates}>
        {TEMPLATES.map((t) => (
          <button key={t.id} type="button" className={`${styles.tpl}${snap.template === t.id && !snap.challenge ? ` ${styles.tplOn}` : ""}`} onClick={() => actions.loadTemplate(t.id)}>
            <b>{t.title}</b>
            <span>{t.blurb}</span>
          </button>
        ))}
      </div>

      <h4>Share</h4>
      <div className="btn-row">
        <button type="button" className="btn" onClick={actions.share}>
          Copy a link to this design
        </button>
      </div>
      {shareMsg ? <p className="note">{shareMsg}</p> : null}

      <h4>Things to try</h4>
      <ul>
        <li>Raise traffic on Users until something turns red, then fix that component.</li>
        <li>Crash one app server and watch the load balancer route around it.</li>
        <li>Fail the database primary with and without a replica.</li>
        <li>Flush the cache and watch the database take every read.</li>
        <li>Send 70% files, then add a CDN and object storage.</li>
        <li>Lose zone A before and after spreading everything over zones.</li>
        <li>Let one noisy client send 2,000 a second, then limit it.</li>
      </ul>
      <div className="btn-row">
        <button type="button" className="btn" onClick={actions.openChallenges}>
          Open challenges →
        </button>
      </div>
    </>
  );
}

function Inspector({ store, selection, focus, actions, shareMsg }: { store: Store; selection: string | null; focus: keyof NodeSettings | null; actions: Actions; shareMsg: string | null }) {
  const snap = useLabMetrics(store);
  const n = selection ? snap.nodes.find((x) => x.id === selection) : undefined;
  if (n) return <NodeInspector key={n.id} node={n} snap={snap} actions={actions} focus={focus} />;
  return <Overview snap={snap} actions={actions} shareMsg={shareMsg} />;
}

/* ------------------------------------------------------------------ add menu */
function AddMenu({ store, open, setOpen, onAdd }: { store: Store; open: boolean; setOpen: (v: boolean) => void; onAdd: (k: NodeKind) => void }) {
  const snap = useLabMetrics(store);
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
  }, [open, setOpen]);
  return (
    <div className={shell.addWrap} ref={ref}>
      <button type="button" className="btn primary" aria-expanded={open} aria-controls={menuId} onClick={() => setOpen(!open)}>
        + Add component
      </button>
      {open ? (
        <div className={shell.addMenu} id={menuId}>
          {ADDABLE.map((k) => {
            const info = KINDS[k];
            const count = snap.nodes.filter((n) => n.kind === k).length;
            const full = count >= info.max;
            return (
              <button key={k} type="button" disabled={full} onClick={() => onAdd(k)}>
                <b>{info.label}</b>
                <span>{full ? `Limit reached (${info.max})` : info.blurb}</span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ lab */
/** Opens a template, challenge or shared design from the URL hash: #t=media, #c=no-spof, #d=<design>. */
function openFromHash(lab: ArchModel): boolean {
  const params = new URLSearchParams(window.location.hash.slice(1));
  const t = params.get("t");
  const c = params.get("c");
  const d = params.get("d");
  if (d) {
    const design = decodeDesign(d);
    if (!design) return false;
    lab.loadDesign(design);
    return true;
  }
  if (c && CHALLENGES.some((x) => x.id === c)) {
    lab.startChallenge(c);
    return true;
  }
  const tpl = TEMPLATES.find((x) => x.id === t);
  if (tpl) {
    lab.loadTemplate(tpl.id);
    return true;
  }
  return false;
}

export function ArchitectureLab() {
  const { modelRef, rootRef, dotsSvgRef, structSnap, metricsStore, logs, paused, setPaused, sync, resetVisuals, onAnchorsMeasured } = useLabDriver<
    ArchSnapshot,
    ArchModel
  >(() => new ArchModel(), openFromHash);
  const [selection, setSelection] = useState<string | null>(null);
  const [focus, setFocus] = useState<keyof NodeSettings | null>(null);
  const [sideTab, setSideTab] = useState<SideTab>("inspect");
  const [showHint, setShowHint] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [shareMsg, setShareMsg] = useState<string | null>(null);
  const [toolbarErr, setToolbarErr] = useState<string | null>(null);
  const live = useLabMetrics(metricsStore);

  const resetBoard = useCallback(() => {
    resetVisuals();
    setSelection(null);
    setFocus(null);
    setShareMsg(null);
    setToolbarErr(null);
  }, [resetVisuals]);

  const openAdd = useCallback(() => setAddOpen(true), []);

  const select = useCallback((id: string) => {
    setSelection(id);
    setFocus(null);
    setSideTab("inspect");
  }, []);

  const add = useCallback(
    (k: NodeKind) => {
      const lab = modelRef.current;
      setAddOpen(false);
      if (!lab) return;
      const r = lab.addNode(k);
      sync();
      if (r.ok) {
        setToolbarErr(null);
        select(r.id);
      } else setToolbarErr(r.error);
    },
    [modelRef, sync, select],
  );

  const startChallenge = useCallback(
    (id: string) => {
      modelRef.current?.startChallenge(id);
      setShowHint(false);
      setSideTab("inspect");
      resetBoard();
    },
    [modelRef, resetBoard],
  );

  const toggleZone = useCallback(() => {
    const lab = modelRef.current;
    if (!lab) return;
    if (lab.snapshot().zoneDown) lab.restoreZone();
    else lab.loseZone();
    sync();
  }, [modelRef, sync]);

  /** "Fix it here": add the part, start the test, or open the component with the setting lit up. */
  const applyFix = useCallback(
    (f: DiagnosisFix) => {
      const lab = modelRef.current;
      if (!lab) return;
      if (f.add) {
        add(f.add);
        return;
      }
      if (f.action === null) {
        setSelection(f.node);
        setSideTab("inspect");
        // clear first, so pressing the button twice scrolls to the control again
        setFocus(null);
        requestAnimationFrame(() => setFocus(f.field));
        return;
      }
      if (f.action === "restart-challenge") {
        lab.restartChallenge();
        resetBoard();
        return;
      }
      if (f.action === "lose-zone") lab.loseZone();
      else if (f.action === "restore-zone") lab.restoreZone();
      else if (f.node) {
        if (f.action === "kill") lab.kill(f.node, 0);
        else if (f.action === "fail-primary") lab.failPrimary(f.node);
        else lab.restart(f.node);
      }
      sync();
    },
    [modelRef, add, resetBoard, sync],
  );

  // a link such as #c=lose-zone also works while the lab is already open
  useEffect(() => {
    const onHash = () => {
      const lab = modelRef.current;
      if (!lab || !openFromHash(lab)) return;
      setShowHint(false);
      setSideTab("inspect");
      resetBoard();
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [modelRef, resetBoard]);

  const handleReset = useCallback(() => {
    const lab = modelRef.current;
    if (!lab) return;
    const snap = lab.snapshot();
    if (snap.challenge) lab.restartChallenge();
    else lab.loadTemplate(snap.template);
    resetBoard();
  }, [modelRef, resetBoard]);

  const actions: Actions = {
    configure: (id, patch) => {
      modelRef.current?.configure(id, patch);
      sync();
    },
    kill: (id, i) => {
      modelRef.current?.kill(id, i);
      sync();
    },
    restart: (id, i) => {
      modelRef.current?.restart(id, i);
      sync();
    },
    failPrimary: (id, sh) => {
      modelRef.current?.failPrimary(id, sh);
      sync();
    },
    toggleSlow: (id) => {
      modelRef.current?.toggleSlow(id);
      sync();
    },
    toggleSlowServer: (id, i) => {
      modelRef.current?.toggleSlowInstance(id, i);
      sync();
    },
    startFirst: () => startChallenge(CHALLENGES[0].id),
    flush: (id) => {
      modelRef.current?.flushCache(id);
      sync();
    },
    spike: () => {
      modelRef.current?.startSpike();
      sync();
    },
    remove: (id) => {
      const err = modelRef.current?.removeNode(id) ?? null;
      sync();
      if (!err) setSelection(null);
      return err;
    },
    rename: (id, name) => {
      modelRef.current?.rename(id, name);
      sync();
    },
    connect: (a, b) => {
      const err = modelRef.current?.connect(a, b) ?? null;
      sync();
      return err;
    },
    disconnect: (a, b) => {
      modelRef.current?.disconnect(a, b);
      sync();
    },
    options: (id) => modelRef.current?.connectOptions(id) ?? [],
    loadTemplate: (id) => {
      modelRef.current?.loadTemplate(id);
      setShowHint(false);
      resetBoard();
    },
    share: () => {
      const lab = modelRef.current;
      if (!lab) return;
      const url = `${window.location.origin}${window.location.pathname}#d=${encodeDesign(lab.exportDesign())}`;
      window.history.replaceState(null, "", url);
      navigator.clipboard?.writeText(url).then(
        () => setShareMsg("Link copied. Anyone who opens it gets this design."),
        () => setShareMsg("Couldn't copy automatically: the link is now in the address bar."),
      );
    },
    openChallenges: () => setSideTab("challenges"),
  };

  const at = CHALLENGES.findIndex((c) => c.id === live.challenge?.id);
  const nextId = at >= 0 ? CHALLENGES[at + 1]?.id : undefined;

  return (
    <LabFrame
      rootRef={rootRef}
      title="Architecture Lab"
      addButtons={
        <>
          <ChallengesButton topic="system-design" completed={live.completed} total={CHALLENGES.length} onOpen={() => setSideTab("challenges")} />
          <AddMenu store={metricsStore} open={addOpen} setOpen={setAddOpen} onAdd={add} />
          {toolbarErr ? <span className={shell.errMsg}>{toolbarErr}</span> : null}
        </>
      }
      extraTools={
        <>
          <button type="button" className="btn" onClick={actions.spike}>
            Spike ×3
          </button>
          <button type="button" className={`btn${live.zoneDown ? "" : ` ${shell.danger}`}`} onClick={toggleZone} aria-pressed={live.zoneDown}>
            {live.zoneDown ? "Bring zone A back" : "Lose zone A"}
          </button>
        </>
      }
      paused={paused}
      onTogglePause={() => setPaused((p) => !p)}
      onReset={handleReset}
      onChallenges={() => setSideTab("challenges")}
      hasNext={false}
      board={
        <ArchBoard
          snapshot={structSnap}
          store={metricsStore}
          selection={selection}
          dotsSvgRef={dotsSvgRef}
          onSelect={select}
          onAnchorsMeasured={onAnchorsMeasured}
          onOpenAdd={openAdd}
          onFix={applyFix}
        />
      }
      logs={logs}
      sidebar={
        <LabSidebar
          activeChallenge={
            <ActiveChallengeCard
              challenge={live.challenge}
              checks={live.challenge?.goals}
              onNext={nextId ? () => startChallenge(nextId) : undefined}
              showHint={showHint}
              onToggleHint={() => setShowHint((h) => !h)}
              onRestart={() => {
                modelRef.current?.restartChallenge();
                resetBoard();
              }}
              onClose={() => {
                modelRef.current?.stopChallenge();
                setShowHint(false);
                sync();
              }}
            />
          }
          sideTab={sideTab}
          onChangeTab={setSideTab}
          inspector={
            <>
              {selection ? (
                <div className="btn-row" style={{ marginBottom: 8 }}>
                  <button type="button" className={shell.iconBtn} onClick={() => setSelection(null)}>
                    ← Overview
                  </button>
                </div>
              ) : null}
              <Inspector store={metricsStore} selection={selection} focus={focus} actions={actions} shareMsg={shareMsg} />
            </>
          }
          challenges={
            <ChallengeList
              topic="system-design"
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
