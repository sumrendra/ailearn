"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { CHALLENGES, ServicesLab as ServicesModel, type MicroSnapshot } from "@/engines/micro/lab";
import { BULKHEAD, DEP_NAME, KEY_STAGE, ORDERS_PER_S, THREADS, fmtMs, type Diagnosis, type Faults, type IncidentType, type Lane, type MicroConfig, type Order, type StageId } from "@/engines/micro/sim";
import { ActiveChallengeCard, ChallengeList, ChallengesButton, EventLog, LabFrame, LabSidebar, SegControl, type SideTab } from "./shell/LabChrome";
import { Field, Range, Toggle } from "./shell/Controls";
import { useLabMetrics, type AnchorMap, type LabEvent, type LabFlow, type LabModel, type LogEntry, type MetricsStore } from "./shell/store";
import { useLabDriver } from "./shell/useLabDriver";
import shell from "./shell/lab.module.css";
import styles from "./shell/pipeline-lab.module.css";
import trace from "./shell/trace-lab.module.css";
import own from "./shell/services-lab.module.css";

type Store = MetricsStore<MicroSnapshot>;
type Pick = number | "next" | "clean";

class Adapter implements LabModel<MicroSnapshot> {
  readonly lab = new ServicesModel();
  update(dt: number) {
    this.lab.update(dt);
  }
  snapshot() {
    return this.lab.snapshot();
  }
  structureKey() {
    return this.lab.structureKey();
  }
  drainEvents(): LabEvent[] {
    return this.lab.drainEvents();
  }
  drainFlows(): LabFlow[] {
    return this.lab.drainFlows();
  }
}

/* ------------------------------------------------------------------ the system map */
const ROWS: ReadonlyArray<{ title: string; stages: StageId[]; arrows: boolean }> = [
  { title: "Every request", stages: ["gateway", "order"], arrows: true },
  { title: "The services an order needs · each with its own database", stages: ["loyalty", "inventory", "payment", "shipping", "email"], arrows: false },
  { title: "Holding it together", stages: ["saga", "kafka", "tracing"], arrows: false },
];

const STAGE_TITLE: Record<StageId, string> = {
  gateway: "API gateway",
  order: "Order service",
  loyalty: "Loyalty",
  inventory: "Inventory",
  payment: "Payment",
  shipping: "Shipping",
  email: "Email",
  saga: "Checkout saga",
  kafka: "Messages (Kafka)",
  tracing: "Tracing",
};

const TYPE_LABEL: Record<IncidentType, string> = {
  failed: "Checkout failed",
  slow: "Slow checkout",
  "told-failed": "Told “failed”, but charged",
  charged: "Charged, no parcel",
  stuck: "Stuck in PENDING",
  duplicate: "Charged or shipped twice",
  "cancelled-shipped": "Cancelled, then shipped",
};

const timeoutLabel = (ms: number) => (ms === 0 ? "None" : ms === 300 ? "0.3 s" : `${ms / 1000} s`);

function stageSummary(id: StageId, c: MicroConfig): string {
  switch (id) {
    case "gateway":
      return c.gatewayRetry ? "retries checkout ×3" : "no retries · gives up after 5 s";
    case "order":
      return [c.timeout ? `${timeoutLabel(c.timeout)} timeout` : "no timeout", c.retry === "off" ? "no retries" : c.retry === "immediate" ? "retries ×3 at once" : "retries ×3, backoff", c.breaker === "off" ? "no breaker" : "breaker", c.bulkhead ? "bulkhead" : "no bulkhead"].join(" · ");
    case "loyalty":
      return c.fallback ? "optional: has a fallback" : "required for checkout";
    case "inventory":
      return "reserves stock";
    case "payment":
      return "charges the card · 25 calls/s";
    case "shipping":
      return "books the parcel";
    case "email":
      return c.email === "event" || c.saga !== "none" ? "by event, later" : "called before we answer";
    case "saga":
      return c.saga === "none" ? "off: calls in a row, no undo" : `${c.saga}${c.idempotent ? " · idempotent" : ""}${c.compRetry ? " · undo retried" : ""}`;
    case "kafka":
      return `${c.outbox ? "outbox" : "save, then publish"} · ${c.schema === "expand" ? "add, then remove" : "rename in place"}`;
    case "tracing":
      return c.tracing ? "one trace per checkout" : "off: separate logs";
  }
}

const isOff = (id: StageId, c: MicroConfig): boolean => (id === "saga" && c.saga === "none") || (id === "tracing" && !c.tracing);

/* ------------------------------------------------------------------ board */
function measure(board: HTMLDivElement, dots: SVGSVGElement | null): AnchorMap {
  if (dots) {
    dots.setAttribute("width", "0");
    dots.setAttribute("height", "0");
  }
  const br = board.getBoundingClientRect();
  const anchors: AnchorMap = {};
  board.querySelectorAll<HTMLElement>("[data-anchor]").forEach((el) => {
    const r = el.getBoundingClientRect();
    const key = el.dataset.anchor;
    if (!key) return;
    anchors[key] = { l: r.left - br.left + board.scrollLeft, r: r.right - br.left + board.scrollLeft, y: r.top - br.top + board.scrollTop + r.height / 2, t: r.top - br.top + board.scrollTop, b: r.bottom - br.top + board.scrollTop };
  });
  if (dots) {
    dots.setAttribute("width", String(board.scrollWidth));
    dots.setAttribute("height", String(board.scrollHeight));
  }
  return anchors;
}

function Board({ store, selected, onSelect, onFix, onPick, dotsSvgRef, onAnchorsMeasured, layoutKey }: { store: Store; selected: StageId | null; onSelect: (s: StageId) => void; onFix: (d: Diagnosis) => void; onPick: (id: Pick) => void; dotsSvgRef: RefObject<SVGSVGElement | null>; onAnchorsMeasured: (a: AnchorMap) => void; layoutKey: unknown }) {
  const snap = useLabMetrics(store);
  const ref = useRef<HTMLDivElement>(null);
  const cb = useRef(onAnchorsMeasured);
  useLayoutEffect(() => {
    cb.current = onAnchorsMeasured;
    if (ref.current) onAnchorsMeasured(measure(ref.current, dotsSvgRef.current));
  }, [layoutKey, dotsSvgRef, onAnchorsMeasured]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => cb.current(measure(el, dotsSvgRef.current)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [dotsSvgRef]);

  return (
    <div className={`${shell.labBoard} ${styles.board}`} ref={ref}>
      <svg className={shell.labDots} ref={dotsSvgRef} aria-hidden="true" />
      <OrderBar snap={snap} onPick={onPick} />
      <DiagnosisCard snap={snap} onFix={onFix} onPick={onPick} />
      <TrafficChart snap={snap} onPick={onPick} />
      <div className={styles.pipe}>
        {ROWS.map((row) => (
          <div key={row.title}>
            <div className={styles.rowLabel}>
              <span className="eyebrow">{row.title}</span>
              {row.arrows ? (
                <span className={styles.rowMeta}>
                  busiest moment: {snap.metrics.maxThreads} of {THREADS} threads
                </span>
              ) : null}
            </div>
            <div className={styles.row} style={row.arrows ? undefined : { gap: 10 }}>
              {row.stages.map((s, i) => (
                <StageCard key={s} id={s} snap={snap} count={snap.stageCounts[s] ?? 0} selected={selected === s} blamed={snap.diagnosis?.stage === s} onSelect={onSelect} arrow={row.arrows && i < row.stages.length - 1} />
              ))}
            </div>
          </div>
        ))}
      </div>
      <Scorecard snap={snap} onPick={onPick} />
    </div>
  );
}

function OrderBar({ snap, onPick }: { snap: MicroSnapshot; onPick: (id: Pick) => void }) {
  const o = snap.order;
  return (
    <div className={styles.ask}>
      <span className={styles.askLabel}>Order</span>
      <select className={styles.select} aria-label="Order" value={o.id} onChange={(e) => onPick(Number(e.target.value))}>
        {!o.incidents.length ? (
          <option value={o.id}>
            #{o.id + 1} · at {(o.at / 1000).toFixed(1)} s · went well
          </option>
        ) : null}
        {snap.incidents.map((i) => (
          <option key={i.id} value={i.id}>
            #{i.id + 1} · {TYPE_LABEL[i.types[0]]}
          </option>
        ))}
      </select>
      <button type="button" className="btn primary" data-lab-next="" disabled={!snap.incidents.length} onClick={() => onPick("next")}>
        Next incident ›
      </button>
      <button type="button" className={shell.iconBtn} onClick={() => onPick("clean")}>
        One that went well
      </button>
    </div>
  );
}

function DiagnosisCard({ snap, onFix, onPick }: { snap: MicroSnapshot; onFix: (d: Diagnosis) => void; onPick: (id: Pick) => void }) {
  const o = snap.order;
  const d = snap.diagnosis;
  const n = snap.incidents.length;
  if (!d) {
    return (
      <div className={`${styles.diag} ${styles.diagOk}`}>
        <span className={`${styles.pill} ${styles.vOk}`}>✓ {o.manual ? "Waiting for a person" : o.status === "CANCELLED" ? "Cancelled cleanly" : "Delivered"}</span>
        <div className={styles.diagMain}>
          <b>
            Order #{o.id + 1}: ${o.amount}, answered in {fmtMs(o.latencyMs)}.
          </b>
          <span className={styles.diagWhy}>{n ? `${n} of ${snap.metrics.orders} orders had an incident.` : `All ${snap.metrics.orders} orders ended the way they should.`}</span>
        </div>
        {n ? (
          <button type="button" className="btn" onClick={() => onPick("next")}>
            Show an incident ›
          </button>
        ) : null}
      </div>
    );
  }
  return (
    <div className={`${styles.diag} ${styles.diagBad}`}>
      <span className={`${styles.pill} ${styles.vBad}`}>{TYPE_LABEL[o.incidents[0].type]}</span>
      <div className={styles.diagMain}>
        <span className={styles.diagLine}>
          <b>Broke at: {STAGE_TITLE[d.stage]}.</b> {d.problem}
        </span>
        <span className={styles.diagFix}>
          {d.key ? <b>Try: </b> : null}
          {d.fix}
        </span>
      </div>
      {d.key ? (
        <button type="button" className="btn primary" data-lab-fix="" onClick={() => onFix(d)}>
          Fix it here ›
        </button>
      ) : null}
    </div>
  );
}

/** 60 bars, one per second of arriving checkouts, with history pages underneath. */
function TrafficChart({ snap, onPick }: { snap: MicroSnapshot; onPick: (id: Pick) => void }) {
  const W = 720;
  const X0 = 62;
  const bw = (W - X0 - 6) / snap.seconds.length;
  const H = 46;
  const top = 14;
  const unit = H / 14;
  const win = snap.window;
  const firstAt = (sec: number) => snap.incidents.find((i) => i.id >= sec * ORDERS_PER_S && i.id < (sec + 1) * ORDERS_PER_S)?.id;
  return (
    <div className={own.chart}>
      <div className={own.chartHead}>
        <b>60 seconds of traffic</b>
        <span className={own.key}>
          <i style={{ background: "var(--ok)" }} /> worked
        </span>
        <span className={own.key}>
          <i style={{ background: "var(--bad)" }} /> failed
        </span>
        {win ? (
          <span className={own.key}>
            <i style={{ background: "color-mix(in srgb, var(--warn) 22%, transparent)" }} /> the incident
          </span>
        ) : null}
        {snap.config.breaker !== "off" ? (
          <span className={own.key}>
            <i style={{ background: "var(--accent)" }} /> a breaker is open
          </span>
        ) : null}
        <span>click a second to open one of its orders</span>
      </div>
      <svg viewBox={`0 0 ${W} 104`} role="img" aria-label={`Checkouts per second: ${Math.round(snap.metrics.checkoutOk * 100)}% worked. History pages: ${Math.round(snap.metrics.viewsOk * 100)}% worked.`}>
        {win ? <rect x={X0 + win.start * bw} y={6} width={(win.end - win.start) * bw} height={82} fill="var(--warn)" opacity={0.13} /> : null}
        <text x={0} y={top + H - 4} fontSize={10.5} fill="var(--muted)">
          checkouts
        </text>
        <text x={0} y={84} fontSize={10.5} fill="var(--muted)">
          history
        </text>
        {snap.seconds.map((s, i) => {
          const x = X0 + i * bw;
          const id = firstAt(i) ?? Math.min(snap.metrics.orders - 1, i * ORDERS_PER_S);
          const views = s.viewsOk + s.viewsFailed;
          return (
            <g key={i} className={own.sec} onClick={() => onPick(id)}>
              <rect x={x} y={4} width={bw} height={86} fill="transparent" />
              <rect x={x + 0.8} y={top + H - s.ok * unit} width={bw - 1.6} height={s.ok * unit} fill="var(--ok)" />
              <rect x={x + 0.8} y={top + H - (s.ok + s.failed) * unit} width={bw - 1.6} height={s.failed * unit} fill="var(--bad)" />
              {s.open ? <rect x={x} y={top + H + 2.5} width={bw} height={3} fill="var(--accent)" /> : null}
              <rect x={x + 0.8} y={72} width={bw - 1.6} height={14} rx={1} fill={s.viewsFailed > views / 2 ? "var(--bad)" : s.viewsFailed ? "var(--warn)" : "var(--ok)"} opacity={s.viewsFailed ? 1 : 0.55} />
              <title>{`${i}–${i + 1} s: ${s.ok} checkouts worked, ${s.failed} failed; ${s.viewsFailed} of ${views} history pages failed; up to ${s.threads} of ${THREADS} threads busy${s.open ? "; a breaker was open" : ""}`}</title>
            </g>
          );
        })}
        {[0, 15, 30, 45, 60].map((t) => (
          <text key={t} x={X0 + t * bw} y={101} fontSize={9.5} textAnchor={t === 0 ? "start" : t === 60 ? "end" : "middle"} fill="var(--muted)">
            {t} s
          </text>
        ))}
      </svg>
    </div>
  );
}

function StageCard({ id, snap, count, selected, blamed, onSelect, arrow }: { id: StageId; snap: MicroSnapshot; count: number; selected: boolean; blamed: boolean; onSelect: (s: StageId) => void; arrow: boolean }) {
  return (
    <div className={styles.cell}>
      <button
        type="button"
        data-anchor={id}
        className={`${styles.stage}${selected ? ` ${styles.stageSel}` : ""}${blamed ? ` ${styles.stageBad}` : ""}${isOff(id, snap.config) ? ` ${styles.stageOff}` : ""}`}
        onClick={() => onSelect(id)}
        aria-label={`${STAGE_TITLE[id]}${count ? `, ${count} incidents` : ""}${blamed ? ", where this order went wrong" : ""}`}
      >
        <b>
          {STAGE_TITLE[id]}
          {blamed ? <span className={styles.blame}> ⚠</span> : null}
        </b>
        <span className={styles.line}>{stageSummary(id, snap.config)}</span>
        <em className={styles.stat}>{count ? <span className={styles.badTxt}>{count} incident{count > 1 ? "s" : ""}</span> : <span className={styles.okTxt}>no incidents</span>}</em>
      </button>
      {arrow ? (
        <span className={styles.arrow} aria-hidden="true">
          ›
        </span>
      ) : null}
    </div>
  );
}

const pct = (v: number) => `${v === 1 ? "100" : (Math.floor(v * 1000) / 10).toFixed(1)}%`;

function Scorecard({ snap, onPick }: { snap: MicroSnapshot; onPick: (id: Pick) => void }) {
  const m = snap.metrics;
  const counts: Array<[IncidentType, number]> = [
    ["failed", m.failed],
    ["slow", m.slow],
    ["told-failed", m.toldFailed],
    ["charged", m.charged],
    ["stuck", m.stuck],
    ["cancelled-shipped", m.cancelledShipped],
    ["duplicate", m.duplicates],
  ];
  const kpi = (label: string, value: string, good: boolean, sub?: string) => (
    <div className={styles.kpi}>
      <span>{label}</span>
      <b className={good ? styles.okTxt : styles.badTxt}>{value}</b>
      {sub ? <span>{sub}</span> : null}
    </div>
  );
  return (
    <div className={styles.score}>
      <div className={styles.kpis}>
        {kpi("Checkouts that worked", pct(m.checkoutOk), m.checkoutOk >= 0.99)}
        {kpi("History pages in 2 s", pct(m.viewsOk), m.viewsOk >= 0.99)}
        {kpi("p99 checkout", fmtMs(m.p99), m.p99 < 2000)}
        {kpi("Orders left half-done", String(m.halfDone), m.halfDone === 0, m.manual ? `+${m.manual} with a person` : undefined)}
        {kpi("Charged or shipped twice", String(m.duplicates), m.duplicates === 0)}
      </div>
      <div className={styles.catsHead}>Out of {m.orders} orders. By incident: click one to see it happen</div>
      <div className={styles.cats}>
        {counts.map(([t, n]) => {
          const id = snap.incidents.find((i) => i.types.includes(t))?.id;
          return (
            <button key={t} type="button" className={`${styles.cat} ${n ? styles.catBad : styles.catOk}`} disabled={id == null} onClick={() => id != null && onPick(id)}>
              {n ? "" : "✓ "}
              {TYPE_LABEL[t]} <b>{n}</b>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ bottom panel */
const LANE_LABEL: Record<Lane, string> = { customer: "Customer", gateway: "Gateway", order: "Order", kafka: "Kafka", ...DEP_NAME };

function Waterfall({ order }: { order: Order }) {
  const end = Math.max(order.latencyMs, ...order.spans.map((s) => s.end), 1);
  return (
    <div className={own.trace}>
      {order.spans.map((s, i) => (
        <div key={i} className={own.spanRow}>
          <span className={own.spanName} style={{ paddingLeft: s.depth * 12 }} title={`${LANE_LABEL[s.svc]}: ${s.name}`}>
            {LANE_LABEL[s.svc]} <em>{s.name}</em>
          </span>
          <span className={own.track}>
            <span className={`${own.bar}${s.status === "ok" ? "" : ` ${own.barBad}`}`} style={{ left: `${Math.min(99, (s.start / end) * 100)}%`, width: `${((s.end - s.start) / end) * 100}%` }} />
          </span>
          <span className={own.spanMs}>{s.status === "timeout" ? "timeout" : fmtMs(s.end - s.start)}</span>
        </div>
      ))}
    </div>
  );
}

function ThisOrder({ snap }: { snap: MicroSnapshot }) {
  const o = snap.order;
  const head = (
    <div className={styles.traceHead}>
      <span className={styles.traceQ}>
        Order #{o.id + 1} · ${o.amount} · {o.status} · answered in {fmtMs(o.latencyMs)}
      </span>
    </div>
  );
  if (!snap.config.tracing) {
    const bySvc = [...o.spans].sort((a, b) => a.svc.localeCompare(b.svc));
    return (
      <div className={styles.trace}>
        {head}
        <p className={styles.legend}>Tracing is off, so this is all you have: one log per service, with nothing to link the lines or show their order. Turn on tracing (last card on the board) to see the whole checkout.</p>
        <ul className={own.logs}>
          {bySvc.map((s, i) => (
            <li key={i}>
              [{LANE_LABEL[s.svc].toLowerCase()}] {s.name} {s.status}
            </li>
          ))}
        </ul>
      </div>
    );
  }
  return (
    <div className={styles.trace}>
      {head}
      <p className={own.subHead}>Trace · where the time went</p>
      <Waterfall order={o} />
      <p className={own.subHead}>Step by step · red went wrong, green is a protection at work</p>
      <ol className={trace.timeline}>
        {o.steps.map((s, i) => (
          <li key={i} className={s.kind === "fail" ? trace.tFail : s.kind === "fix" ? trace.tFix : s.kind === "event" ? trace.tEvent : s.kind === "note" ? trace.tNote : ""}>
            <span className={trace.tWho}>
              {LANE_LABEL[s.from]}
              {s.to !== s.from ? ` → ${LANE_LABEL[s.to]}` : ""}
            </span>
            <span className={trace.tWhat}>
              {s.kind === "fail" ? "✕ " : s.kind === "fix" ? "✓ " : ""}
              {s.label}
            </span>
            <span className={trace.tWhen}>{(s.t / 1000).toFixed(2)} s</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function AllIncidents({ snap, onPick }: { snap: MicroSnapshot; onPick: (id: number) => void }) {
  return (
    <div className={styles.evalWrap}>
      <div className={styles.evalBar}>
        <span>
          {snap.incidents.length} of {snap.metrics.orders} orders had an incident · click one to open it
        </span>
      </div>
      <table className={styles.evalTable}>
        <thead>
          <tr>
            <th>Order</th>
            <th>Incident</th>
            <th>What happened</th>
          </tr>
        </thead>
        <tbody>
          {snap.incidents.map((i) => (
            <tr key={i.id} onClick={() => onPick(i.id)} className={snap.order.id === i.id ? styles.rowSel : ""}>
              <td>#{i.id + 1}</td>
              <td>
                {i.types.map((t) => (
                  <span key={t} className={`${styles.pill} ${styles.vBad}`} style={{ marginRight: 4 }}>
                    {TYPE_LABEL[t]}
                  </span>
                ))}
              </td>
              <td>{i.detail}</td>
            </tr>
          ))}
          {!snap.incidents.length ? (
            <tr>
              <td colSpan={3} className={styles.empty}>
                No incidents.
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}

type NumFault = { [K in keyof Faults]: Faults[K] extends number ? K : never }[keyof Faults];
const asPct = (v: number) => `${Math.round(v * 100)}%`;
const TIMED: ReadonlyArray<{ k: NumFault; label: string; max: number; step: number; fmt: (v: number) => string }> = [
  { k: "bankSlowMs", label: "Payment’s bank: extra wait", max: 10000, step: 200, fmt: (v) => (v >= 5000 ? `${fmtMs(v)}, then it gives up` : fmtMs(v)) },
  { k: "paymentBrownout", label: "Payment loses capacity", max: 0.95, step: 0.05, fmt: asPct },
  { k: "loyaltySlowMs", label: "Loyalty: extra wait", max: 5000, step: 100, fmt: fmtMs },
  { k: "declineWave", label: "Declined cards (fraud wave)", max: 0.9, step: 0.05, fmt: asPct },
];
const ANYTIME: ReadonlyArray<{ k: NumFault; label: string; max: number }> = [
  { k: "declines", label: "Card declined", max: 0.2 },
  { k: "shipRejects", label: "Shipping can’t deliver", max: 0.2 },
  { k: "crash", label: "Crash right after the charge", max: 0.2 },
  { k: "duplicate", label: "Message delivered twice", max: 0.3 },
  { k: "refundFails", label: "Refund call fails", max: 1 },
  { k: "cancel", label: "Customer cancels midway", max: 0.2 },
];

function FaultsPanel({ snap, onFaults }: { snap: MicroSnapshot; onFaults: (f: Partial<Faults>) => void }) {
  const f = snap.faults;
  return (
    <div className={trace.faults}>
      <p className={styles.legend}>Challenges set these for you. In free play, break things and see what holds.</p>
      <p className={own.subHead}>During the incident · 15 s to 35 s</p>
      <div className={trace.faultGrid}>
        {TIMED.map((x) => (
          <Range key={x.k} label={x.label} value={f[x.k]} min={0} max={x.max} step={x.step} format={x.fmt} onChange={(v) => onFaults({ [x.k]: v })} />
        ))}
        <Toggle label="Email is down" on={f.emailDown} onChange={(v) => onFaults({ emailDown: v })} />
        <Toggle label="Payment renames a field (from 15 s on)" on={f.schemaDeploy} onChange={(v) => onFaults({ schemaDeploy: v })} />
      </div>
      <p className={own.subHead}>At any time · share of orders</p>
      <div className={trace.faultGrid}>
        {ANYTIME.map((x) => (
          <Range key={x.k} label={x.label} value={f[x.k]} min={0} max={x.max} step={0.01} format={asPct} onChange={(v) => onFaults({ [x.k]: v })} />
        ))}
      </div>
    </div>
  );
}

function BottomPanel({ store, logs, onPick, onFaults }: { store: Store; logs: LogEntry[]; onPick: (id: number) => void; onFaults: (f: Partial<Faults>) => void }) {
  const snap = useLabMetrics(store);
  const [tab, setTab] = useState<"order" | "all" | "faults" | "log">("order");
  return (
    <div className={styles.bottom}>
      <div className={styles.tabs} role="tablist" aria-label="Lab output">
        {(["order", "all", "faults", "log"] as const).map((x) => (
          <button key={x} type="button" role="tab" aria-selected={tab === x} onClick={() => setTab(x)}>
            {x === "order" ? "This order" : x === "all" ? `All incidents (${snap.incidents.length})` : x === "faults" ? "Faults" : "Log"}
          </button>
        ))}
      </div>
      <div className={styles.tabBody} role="tabpanel">
        {tab === "order" ? <ThisOrder snap={snap} /> : null}
        {tab === "all" ? (
          <AllIncidents
            snap={snap}
            onPick={(id) => {
              onPick(id);
              setTab("order");
            }}
          />
        ) : null}
        {tab === "faults" ? <FaultsPanel snap={snap} onFaults={onFaults} /> : null}
        {tab === "log" ? <EventLog logs={logs} title="Log · newest first" /> : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ inspector */
interface Actions {
  set: (patch: Partial<MicroConfig>) => void;
  preset: (p: "naive" | "safe") => void;
  openChallenges: () => void;
  startFirst: () => void;
}

const TIMEOUTS = [0, 300, 1000, 3000] as const;

function Inspector({ stage, focusKey, store, actions, error }: { stage: StageId | null; focusKey: keyof MicroConfig | null; store: Store; actions: Actions; error: string | null }) {
  const snap = useLabMetrics(store);
  const c = snap.config;
  const lock = (k: keyof MicroConfig) => (snap.locked.includes(k) ? "Fixed in this challenge" : undefined);
  const hl = (k: keyof MicroConfig) => focusKey === k;
  const tog = (k: keyof MicroConfig, label: string, note?: ReactNode) => <Toggle label={label} on={Boolean(c[k])} onChange={(v) => actions.set({ [k]: v } as Partial<MicroConfig>)} locked={lock(k)} note={note} highlight={hl(k)} />;
  const head = (title: string, note: ReactNode) => (
    <>
      <h3>{title}</h3>
      <p className="note" style={{ marginTop: 0 }}>
        {note}
      </p>
    </>
  );
  const body = (() => {
    switch (stage) {
      case "gateway":
        return (
          <>
            {head("API gateway", "The one address customers see. It routes each request, checks the login, and gives up after 5 s. Here: 12 checkouts and 8 history pages a second.")}
            {tog("gatewayRetry", "Retry failed checkouts (3 tries)", "These multiply with the Order service’s own retries.")}
          </>
        );
      case "order":
        return (
          <>
            {head("Order service", `Runs checkout and the order-history page on ${THREADS} worker threads. A thread that waits for another service can’t do anything else. These settings apply to every call it makes.`)}
            <Field label="Timeout per call" locked={lock("timeout")} highlight={hl("timeout")} note="Normal answers take 0.05 to 0.5 s. “None” really means 30 s or more.">
              <SegControl label="Timeout per call" options={TIMEOUTS} value={c.timeout} format={timeoutLabel} onChange={(v) => actions.set({ timeout: v })} />
            </Field>
            <Field label="Retry a failed call" locked={lock("retry")} highlight={hl("retry")} note="Up to 3 tries. Declined cards are never retried.">
              <SegControl label="Retry a failed call" options={["off", "immediate", "backoff"] as const} value={c.retry} format={(v) => (v === "off" ? "No" : v === "immediate" ? "At once" : "Backoff + jitter")} onChange={(v) => actions.set({ retry: v })} />
            </Field>
            <Field label="Circuit breaker" locked={lock("breaker")} highlight={hl("breaker")} note="Opens when half of the last 20 calls failed. Open for 5 s, then 3 test calls decide.">
              <SegControl label="Circuit breaker" options={["off", "all", "infra"] as const} value={c.breaker} format={(v) => (v === "off" ? "Off" : v === "all" ? "Counts every “no”" : "Timeouts and 5xx")} onChange={(v) => actions.set({ breaker: v })} />
            </Field>
            {tog("bulkhead", `Bulkhead: at most ${BULKHEAD} threads wait for one service`, "The rest stay free for everything else.")}
          </>
        );
      case "loyalty":
        return (
          <>
            {head("Loyalty", "Looks up the customer’s points. Nice to have, but checkout asks for it on every order.")}
            {tog("fallback", "Fallback: carry on without points", "Only works once the call gives up, so it needs a timeout.")}
          </>
        );
      case "email":
        return (
          <>
            {head("Email", "Sends the order confirmation.")}
            <Field label="When" locked={lock("email")} highlight={hl("email")} note={c.saga !== "none" ? "With a saga, the email always goes by event." : "By event: Kafka keeps the message until Email has handled it."}>
              <SegControl label="When" options={["sync", "event"] as const} value={c.email} format={(v) => (v === "sync" ? "Before we answer" : "By event, later")} onChange={(v) => actions.set({ email: v })} />
            </Field>
          </>
        );
      case "inventory":
      case "payment":
      case "shipping":
        return (
          <>
            {head(STAGE_TITLE[stage], stage === "payment" ? "Charges the card through a bank. It can work on 25 calls a second and keeps 60 waiting. You can’t change it here, only call it carefully." : stage === "inventory" ? "Reserves the items. A reservation that isn’t used expires by itself." : "Books the parcel with a carrier. It can refuse an address, and it only finds out after the charge.")}
            <p className="note">
              How the Order service calls it is set on the <b>Order service</b> card. What happens when a step fails is on the <b>Checkout saga</b> card. Break it in the <b>Faults</b> tab.
            </p>
          </>
        );
      case "saga":
        return (
          <>
            {head("Checkout saga", "One order changes data in several services, and there’s no shared transaction to roll back.")}
            <Field
              label="How checkout runs"
              locked={lock("saga")}
              highlight={hl("saga")}
              note={c.saga === "none" ? "Calls each service in turn while the customer waits. If one fails, nothing is undone." : c.saga === "choreography" ? "Each service reacts to the previous one’s event. Nobody sees the whole order." : "The Order service sends each command, saves its progress, and asks again when there’s no reply."}
            >
              <SegControl label="How checkout runs" options={["none", "choreography", "orchestration"] as const} value={c.saga} format={(v) => (v === "none" ? "No saga" : v === "choreography" ? "Choreography" : "Orchestration")} onChange={(v) => actions.set({ saga: v })} />
            </Field>
            {tog("idempotent", "Steps are idempotent (keyed by order ID)", "A repeated call or message returns the first result.")}
            {tog("compRetry", "Retry failed undo steps, then alert a person", c.saga === "none" ? "Needs a saga." : "4 tries with backoff, then a dead-letter queue.")}
            {tog("pendingLock", "A PENDING order can’t be cancelled yet", c.saga === "none" ? "Needs a saga." : "The cancel waits until the saga has finished.")}
          </>
        );
      case "kafka":
        return (
          <>
            {head("Messages", "Kafka delivers each message at least once, so it can arrive twice.")}
            {tog("outbox", "Outbox: save the event with the data", "Both are written in one database transaction; a relay publishes the event afterwards.")}
            <Field label="Renaming a field" locked={lock("schema")} highlight={hl("schema")} note="What the Payment team does when “amount” becomes “amountCents”.">
              <SegControl label="Renaming a field" options={["rename", "expand"] as const} value={c.schema} format={(v) => (v === "rename" ? "Rename in place" : "Add, then remove")} onChange={(v) => actions.set({ schema: v })} />
            </Field>
          </>
        );
      case "tracing":
        return (
          <>
            {head("Tracing", "Gives each checkout one trace ID and passes it along with every call and message.")}
            {tog("tracing", "Trace every checkout", "Then “This order”, below, shows where the time went.")}
          </>
        );
      default:
        return (
          <>
            <h3>How to use this lab</h3>
            <p className="note" style={{ marginTop: 0 }}>
              A shop runs on six services. You replay the same 60 seconds again and again, with the same customers and the same bad luck, until your design survives it.
            </p>
            <ol className={styles.steps}>
              <li>
                <b>Pick an incident.</b> Press <em>Next incident</em>, or click a red second in the chart.
              </li>
              <li>
                <b>Read the red box:</b> which service it broke at, and why.
              </li>
              <li>
                <b>Press “Fix it here”.</b> The right setting lights up. Change it, and the 60 seconds replay at once.
              </li>
              <li>
                <b>Check the scorecard.</b> One fix often uncovers the next problem.
              </li>
            </ol>
            <div className="btn-row">
              <button type="button" className="btn primary" onClick={actions.startFirst}>
                Start the first challenge
              </button>
              <button type="button" className="btn" onClick={actions.openChallenges}>
                All {CHALLENGES.length} challenges
              </button>
            </div>
            <h4>Shortcuts</h4>
            <div className="btn-row">
              <button type="button" className="btn" onClick={() => actions.preset("naive")}>
                Reset to naive
              </button>
              <button type="button" className="btn" onClick={() => actions.preset("safe")}>
                Load a well-built system
              </button>
            </div>
          </>
        );
    }
  })();
  return (
    <>
      {body}
      {error ? <p className={shell.errMsg}>{error}</p> : null}
    </>
  );
}

/* ------------------------------------------------------------------ lab */
export function ServicesLab() {
  const { modelRef, rootRef, dotsSvgRef, structSnap, metricsStore, logs, paused, setPaused, sync, resetVisuals, onAnchorsMeasured } = useLabDriver<MicroSnapshot, Adapter>(() => new Adapter());
  const [stage, setStage] = useState<StageId | null>(null);
  const [focusKey, setFocusKey] = useState<keyof MicroConfig | null>(null);
  const [sideTab, setSideTab] = useState<SideTab>("inspect");
  const [showHint, setShowHint] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = useLabMetrics(metricsStore);
  const lab = () => modelRef.current?.lab ?? null;

  const pick = useCallback(
    (id: Pick) => {
      const l = modelRef.current?.lab;
      if (!l) return;
      const n = id === "next" ? l.nextIncident() : id === "clean" ? l.nextClean() : id;
      if (n != null) l.select(n);
      setFocusKey(null);
      sync();
    },
    [modelRef, sync],
  );
  const open = useCallback((s: StageId | null, key: keyof MicroConfig | null = null) => {
    setStage(s);
    setFocusKey(key);
    setSideTab("inspect");
    setError(null);
  }, []);
  const select = useCallback((s: StageId) => open(s), [open]);
  const fix = useCallback((d: Diagnosis) => open(d.key ? KEY_STAGE[d.key] : d.stage, d.key ?? null), [open]);
  const startChallenge = useCallback(
    (id: string) => {
      modelRef.current?.lab.startChallenge(id);
      setShowHint(false);
      open(null);
      resetVisuals();
    },
    [modelRef, open, resetVisuals],
  );
  const actions: Actions = {
    set: (patch) => {
      setError(lab()?.configure(patch) ?? null);
      sync();
    },
    preset: (p) => {
      lab()?.loadPreset(p);
      setFocusKey(null);
      sync();
    },
    openChallenges: () => setSideTab("challenges"),
    startFirst: () => startChallenge(CHALLENGES[0].id),
  };

  // Deep links from the explainer and the reference: /microservices/lab#c=cascade
  useEffect(() => {
    const fromHash = () => {
      const id = new URLSearchParams(window.location.hash.slice(1)).get("c");
      if (id && CHALLENGES.some((c) => c.id === id)) startChallenge(id);
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, [startChallenge]);

  const ch = live.challenge;
  return (
    <LabFrame
      rootRef={rootRef}
      title="Services Lab"
      addButtons={
        <ChallengesButton topic="microservices" completed={live.completed} total={CHALLENGES.length} onOpen={() => setSideTab("challenges")} />
      }
      paused={paused}
      onTogglePause={() => setPaused((p) => !p)}
      onReset={() => {
        const l = lab();
        if (!l) return;
        if (l.snapshot().challenge) l.restartChallenge();
        else l.loadPreset("naive");
        resetVisuals();
        open(null);
      }}
      board={<Board store={metricsStore} selected={stage} onSelect={select} onFix={fix} onPick={pick} dotsSvgRef={dotsSvgRef} onAnchorsMeasured={onAnchorsMeasured} layoutKey={structSnap} />}
      logs={logs}
      onChallenges={() => setSideTab("challenges")}
      bottomName="trace"
      bottomHeight={225}
      bottom={
        <BottomPanel
          store={metricsStore}
          logs={logs}
          onPick={pick}
          onFaults={(f) => {
            lab()?.setFaults(f);
            sync();
          }}
        />
      }
      sidebar={
        <LabSidebar
          activeChallenge={
            <ActiveChallengeCard
              challenge={ch}
              checks={ch?.checks}
              showHint={showHint}
              onToggleHint={() => setShowHint((h) => !h)}
              onRestart={() => startChallenge(ch?.id ?? CHALLENGES[0].id)}
              onClose={() => {
                lab()?.stopChallenge();
                setShowHint(false);
                sync();
              }}
            />
          }
          sideTab={sideTab}
          onChangeTab={setSideTab}
          inspector={
            <>
              {stage ? (
                <div className="btn-row" style={{ marginBottom: 8 }}>
                  <button type="button" className={shell.iconBtn} onClick={() => open(null)}>
                    ← How to use
                  </button>
                </div>
              ) : null}
              <Inspector stage={stage} focusKey={focusKey} store={metricsStore} actions={actions} error={error} />
            </>
          }
          challenges={<ChallengeList topic="microservices" challenges={CHALLENGES.map((c) => ({ ...c, goal: `${c.pattern}. ${c.goal}` }))} completed={live.completed} currentId={ch?.id ?? null} onStart={startChallenge} />}
        />
      }
    />
  );
}

