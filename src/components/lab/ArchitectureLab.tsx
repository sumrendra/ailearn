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
  type TemplateId,
} from "@/engines/system/architecture";
import { ActiveChallengeCard, ChallengeList, LabFrame, LabSidebar, SegControl, type SideTab } from "./shell/LabChrome";
import { curve, useLabMetrics, type AnchorMap, type MetricsStore } from "./shell/store";
import { useLabDriver } from "./shell/useLabDriver";
import shell from "./shell/lab.module.css";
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
}: {
  snapshot: ArchSnapshot;
  store: Store;
  selection: string | null;
  dotsSvgRef: RefObject<SVGSVGElement | null>;
  onSelect: (id: string) => void;
  onAnchorsMeasured: (a: AnchorMap) => void;
  onOpenAdd: () => void;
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
  const problems = s.warnings.filter((w) => w.level === "bad").length;
  return (
    <div className={styles.stats} aria-live="off">
      <span>
        traffic <b>{num(m.rps)}/s</b>
      </span>
      <span>
        p50 <b>{m.p50} ms</b>
      </span>
      <span>
        p99 <b className={m.p99 >= 500 ? styles.badTxt : m.p99 >= 250 ? styles.warnTxt : ""}>{m.p99} ms</b>
      </span>
      <span>
        errors <b className={m.errorRate >= 0.01 ? styles.badTxt : ""}>{(m.errorRate * 100).toFixed(m.errorRate > 0 && m.errorRate < 0.1 ? 1 : 0)}%</b>
      </span>
      <span>
        cost <b>{money(m.costPerMonth)}/mo</b>
      </span>
      {b ? (
        <button type="button" className={styles.statBtn} onClick={() => onSelect(b.id)}>
          busiest <b className={m.bottleneckUtil >= 1 ? styles.badTxt : styles.warnTxt}>{b.name} {pct(m.bottleneckUtil)}</b>
        </button>
      ) : null}
      {problems ? (
        <span className={styles.warnTxt}>
          ⚠ {problems} single point{problems === 1 ? "" : "s"} of failure
        </span>
      ) : null}
      {s.banner ? <span className={styles.banner}>{s.banner}</span> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ controls */
function RangeCtl({ label, value, min, max, step, format, onChange }: { label: string; value: number; min: number; max: number; step: number; format: (v: number) => string; onChange: (v: number) => void }) {
  const id = useId();
  return (
    <div className={shell.ctl}>
      <label htmlFor={id}>
        {label} <b>{format(value)}</b>
      </label>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

function StepperCtl({ label, value, min, max, onChange, note }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void; note?: ReactNode }) {
  return (
    <div className={shell.ctl}>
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
    </div>
  );
}

function ToggleCtl({ label, on, onChange, note }: { label: string; on: boolean; onChange: (v: boolean) => void; note?: ReactNode }) {
  return (
    <div className={shell.ctl}>
      <button type="button" className={`${styles.toggle}`} aria-pressed={on} onClick={() => onChange(!on)}>
        <i aria-hidden="true" />
        {label}
      </button>
      {note ? <p className="note" style={{ marginTop: 6 }}>{note}</p> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ inspector */
interface Actions {
  configure: (id: string, patch: Partial<NodeSettings>) => void;
  kill: (id: string, instance?: number) => void;
  restart: (id: string, instance?: number) => void;
  failPrimary: (id: string, shard: number) => void;
  toggleSlow: (id: string) => void;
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

function NodeInspector({ node: n, snap, actions }: { node: NodeView; snap: ArchSnapshot; actions: Actions }) {
  const [err, setErr] = useState<string | null>(null);
  const nameId = useId();
  const s = n.settings;
  const info = KINDS[n.kind];
  const set = (patch: Partial<NodeSettings>) => actions.configure(n.id, patch);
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
          <RangeCtl label="Requests a second" value={s.rps} min={0} max={5000} step={50} format={num} onChange={(rps) => set({ rps })} />
          <RangeCtl label="Writes" value={s.writeRatio} min={0} max={0.6} step={0.05} format={pct} onChange={(writeRatio) => set({ writeRatio })} />
          <RangeCtl label="Files and images" value={s.staticRatio} min={0} max={0.9} step={0.05} format={pct} onChange={(staticRatio) => set({ staticRatio })} />
          <div className="btn-row">
            <button type="button" className="btn" onClick={actions.spike}>
              Spike ×3 for 15 s
            </button>
          </div>
        </>
      ) : null}

      {n.kind === "service" ? (
        <>
          <StepperCtl label="Servers" value={s.instances} min={1} max={8} onChange={(instances) => set({ instances })} />
          <div className={shell.ctl}>
            <div className={shell.lbl}>Server size</div>
            <SegControl
              label="Server size"
              options={["small", "large"] as const}
              value={s.size}
              format={(v) => (v === "small" ? `Small · ${SPEC.service.small.capacity}/s · $${SPEC.service.small.cost}` : `Large · ${SPEC.service.large.capacity}/s · $${SPEC.service.large.cost}`)}
              onChange={(size) => set({ size })}
            />
          </div>
          <ToggleCtl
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
                  <small>{u.up ? pct(u.util) : "down"}</small>
                </button>
              ))}
            </div>
          </div>
        </>
      ) : null}

      {n.kind === "lb" || n.kind === "gateway" || n.kind === "cache" || n.kind === "queue" ? (
        <div className={shell.ctl}>
          <div className={shell.lbl}>Machines</div>
          <SegControl label="Machines" options={[1, 2] as const} value={s.instances} format={(v) => (v === 1 ? "Single" : "Standby pair")} onChange={(instances) => set({ instances })} />
          <p className="note" style={{ marginTop: 6 }}>
            A standby pair costs double but takes over when one machine fails.
          </p>
        </div>
      ) : null}

      {n.kind === "gateway" ? (
        <RangeCtl label="Rate limit" value={s.rateLimit} min={0} max={5000} step={50} format={(v) => (v ? `${num(v)}/s` : "off")} onChange={(rateLimit) => set({ rateLimit })} />
      ) : null}

      {n.kind === "cache" || n.kind === "cdn" ? (
        <>
          <RangeCtl label={n.kind === "cdn" ? "Hit ratio for files" : "Hit ratio for reads"} value={s.hitRatio} min={0} max={0.99} step={0.01} format={pct} onChange={(hitRatio) => set({ hitRatio })} />
          <div className="btn-row">
            <button type="button" className="btn" onClick={() => actions.flush(n.id)}>
              Flush (start cold)
            </button>
          </div>
        </>
      ) : null}

      {n.kind === "db" ? (
        <>
          <StepperCtl label="Read replicas per shard" value={s.replicas} min={0} max={3} onChange={(replicas) => set({ replicas })} note="Replicas serve reads and stand by to replace a failed primary." />
          <StepperCtl label="Shards" value={s.shards} min={1} max={4} onChange={(shards) => set({ shards })} note="Each shard's primary owns part of the data, so writes split too." />
          {s.shards > 1 ? <ToggleCtl label="One shard holds a hot key range" on={s.hotShard} onChange={(hotShard) => set({ hotShard })} /> : null}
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
        <StepperCtl label="Workers" value={s.instances} min={1} max={8} onChange={(instances) => set({ instances })} note={`Each worker sends about ${SPEC.workers.rate} emails a second.`} />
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
      <h3>Your system</h3>
      <p className="note" style={{ marginTop: 0 }}>
        Click any component to change it, link it or break it. Add components from the toolbar.
      </p>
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

      <h4>Review</h4>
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
      </ul>
      <div className="btn-row">
        <button type="button" className="btn" onClick={actions.openChallenges}>
          Open challenges →
        </button>
      </div>
    </>
  );
}

function Inspector({ store, selection, actions, shareMsg }: { store: Store; selection: string | null; actions: Actions; shareMsg: string | null }) {
  const snap = useLabMetrics(store);
  const n = selection ? snap.nodes.find((x) => x.id === selection) : undefined;
  if (n) return <NodeInspector key={n.id} node={n} snap={snap} actions={actions} />;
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
  const [sideTab, setSideTab] = useState<SideTab>("inspect");
  const [showHint, setShowHint] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [shareMsg, setShareMsg] = useState<string | null>(null);
  const [toolbarErr, setToolbarErr] = useState<string | null>(null);
  const live = useLabMetrics(metricsStore);

  const resetBoard = useCallback(() => {
    resetVisuals();
    setSelection(null);
    setShareMsg(null);
    setToolbarErr(null);
  }, [resetVisuals]);

  const openAdd = useCallback(() => setAddOpen(true), []);

  const select = useCallback((id: string) => {
    setSelection(id);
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

  return (
    <LabFrame
      rootRef={rootRef}
      title="Architecture Lab"
      addButtons={
        <>
          <AddMenu store={metricsStore} open={addOpen} setOpen={setAddOpen} onAdd={add} />
          {toolbarErr ? <span className={shell.errMsg}>{toolbarErr}</span> : null}
        </>
      }
      extraTools={
        <button type="button" className="btn" onClick={actions.spike}>
          Spike ×3
        </button>
      }
      paused={paused}
      onTogglePause={() => setPaused((p) => !p)}
      onReset={handleReset}
      board={
        <ArchBoard
          snapshot={structSnap}
          store={metricsStore}
          selection={selection}
          dotsSvgRef={dotsSvgRef}
          onSelect={select}
          onAnchorsMeasured={onAnchorsMeasured}
          onOpenAdd={openAdd}
        />
      }
      logs={logs}
      sidebar={
        <LabSidebar
          activeChallenge={
            <ActiveChallengeCard
              challenge={live.challenge}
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
              <Inspector store={metricsStore} selection={selection} actions={actions} shareMsg={shareMsg} />
            </>
          }
          challenges={
            <ChallengeList
              challenges={CHALLENGES}
              completed={live.completed}
              currentId={live.challenge?.id ?? null}
              onStart={(id) => {
                modelRef.current?.startChallenge(id);
                setShowHint(false);
                setSideTab("inspect");
                resetBoard();
              }}
            />
          }
        />
      }
    />
  );
}
