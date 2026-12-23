"use client";

/** The Consumer Lab board: one consumer group and 20 minutes of a bank's payments. Engine: src/engines/consumer. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { WHO_LABEL } from "@/engines/consumer/cases";
import { DOING_LABEL } from "@/engines/consumer/group-scene";
import { CHALLENGES, PipeLab, type PipeSnapshot } from "@/engines/consumer/lab";
import { BINS, BIN_S, DURATION_S, KEY_STAGE, PARTITIONS, clock, fmtS, type Diagnosis, type Doing, type Faults, type IncidentType, type Payment, type PipeConfig, type StageId } from "@/engines/consumer/sim";
import { EventLog, LabFrame, LabSidebar, SegControl } from "./shell/LabChrome";
import { Field, Range, Toggle } from "./shell/Controls";
import { IncidentPicker } from "./shell/IncidentPicker";
import { ByHandCard } from "./shell/ByHand";
import { useChallengeHash } from "./shell/labKeys";
import { useLabMetrics, type AnchorMap, type LabEvent, type LabFlow, type LabModel, type LogEntry, type MetricsStore } from "./shell/store";
import { useLabDriver } from "./shell/useLabDriver";
import shell from "./shell/lab.module.css";
import styles from "./shell/pipeline-lab.module.css";
import trace from "./shell/trace-lab.module.css";
import own from "./shell/services-lab.module.css";

type Store = MetricsStore<PipeSnapshot>;
type Pick = number | "next" | "clean";

class Adapter implements LabModel<PipeSnapshot> {
  readonly lab = new PipeLab();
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

/* ------------------------------------------------------------------ the pipeline */
const ROWS: ReadonlyArray<{ title: string; stages: StageId[]; arrows: boolean }> = [
  { title: "The way of one payment", stages: ["producer", "topic", "group", "loop"], arrows: true },
  { title: "Where it can end up", stages: ["ledger", "fees", "errors"], arrows: false },
];

const STAGE_TITLE: Record<StageId, string> = {
  producer: "Producer and schema",
  topic: "payments topic",
  group: "Consumer group",
  loop: "Poll loop",
  errors: "When it fails",
  ledger: "Ledger database",
  fees: "fees topic",
};

const TYPE_LABEL: Record<IncidentType, string> = {
  lost: "Lost",
  twice: "Counted twice",
  order: "Wrong order",
  late: "Late",
  waiting: "Still waiting",
  parked: "In the dead letters",
};

const num = (n: number) => n.toLocaleString("en-US");

function stageSummary(id: StageId, c: PipeConfig, f: Faults): string {
  switch (id) {
    case "producer":
      return `${f.rate} payments / s · rule: ${c.compat.toUpperCase()}${f.schema ? ` · new version ${c.change === "add" ? "adds a field" : "replaces a field"}` : ""}`;
    case "topic":
      return `${PARTITIONS} partitions · key: account`;
    case "group":
      return c.mode === "share" ? `share group · ${c.consumers} instances` : `${c.consumers} instances · ${c.assign === "eager" ? "all stop" : c.assign === "cooperative" ? "cooperative" : "new protocol"}${c.staticId ? " · fixed IDs" : ""}`;
    case "loop":
      return `${c.pollRecords} per poll · ${c.pollInterval} min allowed · commit ${c.commit} the work`;
    case "ledger":
      return f.job === "ledger" ? `${f.dbMs} ms per ${c.write === "each" ? "payment" : "poll"} · ${c.dedup ? "knows the IDs" : "books what it gets"}` : "not used by this job";
    case "fees":
      return f.job === "fees" ? `${c.output === "tx" ? "in a transaction" : "plain writes"} · read_${c.reader}` : "not used by this job";
    case "errors":
      return `${c.retry === "ten" ? "ten quick tries" : c.retry === "wait" ? "waits, then retries" : "retry topic"} · bad records: ${c.bad === "stuck" ? "again and again" : c.bad === "log" ? "skipped" : "dead letters"}`;
  }
}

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
      <RequestBar snap={snap} onPick={onPick} />
      <DiagnosisCard snap={snap} onFix={onFix} onPick={onPick} />
      <TimeChart snap={snap} onPick={onPick} />
      <div className={styles.pipe}>
        {ROWS.map((row) => (
          <div key={row.title}>
            <div className={styles.rowLabel}>
              <span className="eyebrow">{row.title}</span>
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

function RequestBar({ snap, onPick }: { snap: PipeSnapshot; onPick: (id: Pick) => void }) {
  const p = snap.payment;
  return <IncidentPicker noun="Payment" plural="payments" id={p.id} problems={snap.problems} typeLabel={TYPE_LABEL} stageTitle={STAGE_TITLE} fine={`account ${p.account + 1} · at ${clock(p.at)} · went well`} cleanLabel="One that went well" onPick={onPick} />;
}

const LIST_MAX = 200;
/** An outage can break thousands of payments: list the first ones, plus the selected one. */
function shortList(snap: PipeSnapshot): PipeSnapshot["incidents"] {
  const head = snap.incidents.slice(0, LIST_MAX);
  const sel = snap.incidents.find((i) => i.id === snap.payment.id);
  return sel && !head.includes(sel) ? [...head, sel] : head;
}

const DONE: Record<Faults["job"], string> = { ledger: "Booked", fees: "Fee written", mail: "Message sent" };
function outcome(p: Payment, job: Faults["job"]): string {
  const at = p.doneAt === null ? "" : ` after ${fmtS(p.doneAt - p.at)}`;
  return p.end === "booked" ? `${DONE[job]}${at}` : p.end === "parked" ? "Set aside" : p.end === "lost" ? "Never booked" : "Still waiting";
}

function DiagnosisCard({ snap, onFix, onPick }: { snap: PipeSnapshot; onFix: (d: Diagnosis) => void; onPick: (id: Pick) => void }) {
  const p = snap.payment;
  const d = snap.diagnosis;
  const n = snap.incidents.length;
  if (!d) {
    return (
      <div className={`${styles.diag} ${styles.diagOk}`}>
        <span className={`${styles.pill} ${styles.vOk}`}>✓ {p.end === "parked" ? "Set aside" : DONE[snap.faults.job]}</span>
        <div className={styles.diagMain}>
          <b>
            Payment #{num(p.id + 1)}, €{p.amount}: {outcome(p, snap.faults.job).toLowerCase()}.
          </b>
          <span className={styles.diagWhy}>{n ? `${num(n)} of ${num(snap.metrics.payments)} payments had an incident.` : `All ${num(snap.metrics.payments)} payments ended the way they should.`}</span>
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
      <span className={`${styles.pill} ${styles.vBad}`}>{TYPE_LABEL[p.incidents[0].type]}</span>
      <div className={styles.diagMain}>
        <span className={styles.diagLine}>
          <b>Look at: {STAGE_TITLE[d.stage]}.</b> {d.problem}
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

const DOING_COLOR: Record<Doing, string> = { work: "var(--ok)", idle: "var(--lane)", rebalance: "var(--bad)", load: "var(--accent)", retry: "var(--warn)", out: "var(--ink)", down: "var(--muted)" };
const DOING = Object.keys(DOING_LABEL) as Doing[];

/** 20 minutes: what each instance did, how the payments ended by when they arrived, and the lag. */
function TimeChart({ snap, onPick }: { snap: PipeSnapshot; onPick: (id: Pick) => void }) {
  const W = 720;
  const X0 = 62;
  const w = W - X0 - 6;
  const bw = w / BINS;
  const x = (t: number) => X0 + (t / DURATION_S) * w;
  const rows = snap.instances.length;
  const rh = rows <= 6 ? 9 : rows <= 12 ? 5.5 : 3.6;
  const top = 14;
  const pTop = top + rows * rh + 10;
  const P = 36;
  const lTop = pTop + P + 10;
  const L = 30;
  const end = lTop + L;
  const peak = Math.max(1, ...snap.bins.map((b) => b.ok + b.bad));
  const lagMax = Math.max(50, ...snap.bins.map((b) => b.lag));
  const lag = snap.bins.map((b, i) => `${(X0 + (i + 1) * bw).toFixed(1)} ${(end - (b.lag / lagMax) * L).toFixed(1)}`);
  const seen = DOING.filter((d) => snap.instances.some((r) => r.some((s) => s.doing === d)));
  // payment ids are in arrival order, so a click on a time becomes a payment by its share of the total
  const open = (i: number) => {
    const hit = snap.incidents.find((p) => p.at >= i * BIN_S && p.at < (i + 1) * BIN_S);
    const backlog = snap.metrics.payments - Math.round(snap.faults.rate * DURATION_S);
    onPick(hit?.id ?? Math.min(snap.metrics.payments - 1, Math.max(0, backlog) + Math.round(i * BIN_S * snap.faults.rate)));
  };
  return (
    <div className={own.chart}>
      <div className={own.chartHead}>
        <b>20 minutes</b>
        {seen.map((d) => (
          <span key={d} className={own.key}>
            <i style={{ background: DOING_COLOR[d], outline: d === "idle" ? "1px solid var(--line)" : undefined }} /> {DOING_LABEL[d]}
          </span>
        ))}
        <span>click to open a payment from that moment</span>
      </div>
      <svg viewBox={`0 0 ${W} ${end + 16}`} role="img" aria-label={`${Math.round(snap.metrics.ok * 100)}% of payments went well. ${snap.metrics.rebalances} rebalances, lag ${snap.metrics.lagEnd} at the end.`}>
        {snap.marks.map((m) => (
          <g key={`${m.label}${m.from}`} pointerEvents="none">
            <rect x={x(m.from)} y={top - 3} width={Math.max(1.2, x(m.to) - x(m.from))} height={end - top + 3} fill="var(--warn)" opacity={0.16} />
          </g>
        ))}
        <text x={0} y={top + 8} fontSize={10.5} fill="var(--muted)">
          instances
        </text>
        {snap.instances.map((r, i) => (
          <g key={i} pointerEvents="none">
            {r.map((s) => (
              <rect key={s.from} x={x(s.from)} y={top + i * rh} width={x(s.to) - x(s.from)} height={rh - (rh > 5 ? 1.4 : 0.7)} fill={DOING_COLOR[s.doing]} />
            ))}
          </g>
        ))}
        <text x={0} y={pTop + 14} fontSize={10.5} fill="var(--muted)">
          payments
        </text>
        <text x={0} y={lTop + 10} fontSize={10.5} fill="var(--muted)">
          lag
        </text>
        <text x={0} y={lTop + 22} fontSize={9.5} fill="var(--muted)">
          {num(lagMax)}
        </text>
        <path d={`M${X0} ${end} L${lag.join(" L")} V${end} Z`} fill="var(--accent-soft)" />
        <path d={`M${lag.join(" L")}`} fill="none" stroke="var(--accent)" strokeWidth={1.6} />
        <path d={`M${X0} ${end} H${W - 6}`} stroke="var(--line)" />
        {snap.bins.map((b, i) => {
          const okH = (b.ok / peak) * P;
          const badH = (b.bad / peak) * P;
          return (
            <g key={i} className={own.sec} onClick={() => open(i)}>
              <rect x={X0 + i * bw} y={top - 3} width={bw} height={end - top + 3} fill="transparent" style={{ fillOpacity: 0.35 }} />
              <rect x={X0 + i * bw + 0.4} y={pTop + P - okH} width={bw - 0.8} height={okH} fill="var(--ok)" />
              <rect x={X0 + i * bw + 0.4} y={pTop + P - okH - badH} width={bw - 0.8} height={badH} fill="var(--bad)" />
              <title>{`${clock(i * BIN_S)}: ${b.ok} went well, ${b.bad} didn’t; lag ${num(b.lag)}`}</title>
            </g>
          );
        })}
        {[0, 5, 10, 15, 20].map((t) => (
          <text key={t} x={x(t * 60)} y={end + 12} fontSize={9.5} textAnchor={t === 0 ? "start" : t === 20 ? "end" : "middle"} fill="var(--muted)">
            {t} min
          </text>
        ))}
      </svg>
      {snap.marks.length || snap.refused ? <p className={styles.legend}>{[...new Set(snap.marks.map((m) => `${clock(m.from)} ${m.label}`)), ...(snap.refused ? ["The registry refused the producer’s new version"] : [])].join(" · ")}</p> : null}
    </div>
  );
}

function StageCard({ id, snap, count, selected, blamed, onSelect, arrow }: { id: StageId; snap: PipeSnapshot; count: number; selected: boolean; blamed: boolean; onSelect: (s: StageId) => void; arrow: boolean }) {
  return (
    <div className={styles.cell}>
      <button
        type="button"
        data-anchor={id}
        className={`${styles.stage}${selected ? ` ${styles.stageSel}` : ""}${blamed ? ` ${styles.stageBad}` : ""}`}
        onClick={() => onSelect(id)}
        aria-label={`${STAGE_TITLE[id]}${count ? `, ${count} incidents` : ""}${blamed ? ", where this payment went wrong" : ""}`}
      >
        <b>
          {STAGE_TITLE[id]}
          {blamed ? <span className={styles.blame}> ⚠</span> : null}
        </b>
        <span className={styles.line}>{stageSummary(id, snap.config, snap.faults)}</span>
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

function Scorecard({ snap, onPick }: { snap: PipeSnapshot; onPick: (id: Pick) => void }) {
  const m = snap.metrics;
  const counts: Array<[IncidentType, number]> = [
    ["lost", m.lost],
    ["twice", m.twice],
    ["order", m.disorder],
    ["late", m.late],
    ["waiting", m.waiting],
    ["parked", m.parked],
  ];
  const kpi = (label: string, value: string, good: boolean, sub?: string) => (
    <div className={styles.kpi}>
      <span>{label}</span>
      <b className={good ? styles.okTxt : styles.badTxt}>{value}</b>
      {sub ? <span>{sub}</span> : null}
    </div>
  );
  const wrong = m.lost + m.twice + m.disorder;
  return (
    <div className={styles.score}>
      <div className={styles.kpis}>
        {kpi("Went well", pct(m.ok), m.ok >= 0.99)}
        {kpi("Lost, twice or in wrong order", num(wrong), wrong === 0)}
        {kpi("p99, arrival to booked", fmtS(m.p99), m.p99 < 60)}
        {kpi("Lag at the end", num(m.lagEnd), m.lagEnd < 100, m.lagMax > m.lagEnd ? `at most ${num(m.lagMax)}` : undefined)}
        {kpi("Whole group stopped", fmtS(m.stopped), m.stopped < 5, `${m.rebalances} rebalance${m.rebalances === 1 ? "" : "s"}${m.kicks ? `, ${m.kicks} thrown out` : ""}`)}
      </div>
      <div className={styles.catsHead}>Out of {num(m.payments)} payments. By incident: click one to see it happen</div>
      <div className={styles.cats}>
        {counts.map(([t, n]) => {
          const id = snap.incidents.find((i) => i.types.includes(t))?.id;
          return (
            <button key={t} type="button" className={`${styles.cat} ${n ? styles.catBad : styles.catOk}`} disabled={id == null} onClick={() => id != null && onPick(id)}>
              {n ? "" : "✓ "}
              {TYPE_LABEL[t]} <b>{num(n)}</b>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ bottom panel */
function ThisPayment({ snap }: { snap: PipeSnapshot }) {
  const p = snap.payment;
  return (
    <div className={styles.trace}>
      <div className={styles.traceHead}>
        <span className={styles.traceQ}>
          #{num(p.id + 1)} · €{p.amount} · account {p.account + 1} → partition {p.partition}, offset {num(p.offset)} · {outcome(p, snap.faults.job).toLowerCase()}
          {p.copies > 1 ? ` · ${p.copies} times` : ""}
        </span>
      </div>
      <ol className={trace.timeline}>
        <li>
          <span className={trace.tWho}>Producer</span>
          <span className={trace.tWhat}>{p.old ? "Waits since last night" : "Arrives in the topic"}</span>
          <span className={trace.tWhen}>{clock(p.at)}</span>
        </li>
        {p.steps.map((s, i) => (
          <li key={i} className={s.kind === "fail" ? trace.tFail : s.kind === "note" ? trace.tNote : ""}>
            <span className={trace.tWho}>{WHO_LABEL[s.who]}</span>
            <span className={trace.tWhat}>
              {s.kind === "fail" ? "✕ " : ""}
              {s.label}
            </span>
            <span className={trace.tWhen}>{clock(s.t)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function AllIncidents({ snap, onPick }: { snap: PipeSnapshot; onPick: (id: number) => void }) {
  const list = shortList(snap);
  return (
    <div className={styles.evalWrap}>
      <div className={styles.evalBar}>
        <span>
          {num(snap.incidents.length)} of {num(snap.metrics.payments)} payments had an incident{snap.incidents.length > LIST_MAX ? `; the first ${LIST_MAX} are listed` : ""} · click one to open it
        </span>
      </div>
      <table className={styles.evalTable}>
        <thead>
          <tr>
            <th>Payment</th>
            <th>Incident</th>
            <th>What happened</th>
          </tr>
        </thead>
        <tbody>
          {list.map((i) => (
            <tr key={i.id} onClick={() => onPick(i.id)} className={snap.payment.id === i.id ? styles.rowSel : ""}>
              <td>
                #{num(i.id + 1)} at {clock(i.at)}
              </td>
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
          {!list.length ? (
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
type OnFault = { [K in keyof Faults]: Faults[K] extends boolean ? K : never }[keyof Faults];
const LOAD: ReadonlyArray<{ k: NumFault; label: string; min: number; max: number; step: number; fmt: (v: number) => string }> = [
  { k: "rate", label: "Payments", min: 1, max: 20, step: 0.5, fmt: (v) => `${v} / s` },
  { k: "dbMs", label: "Database time per payment", min: 0, max: 1000, step: 50, fmt: (v) => `${v} ms` },
  { k: "partnerMs", label: "Call to a partner per payment", min: 0, max: 2000, step: 100, fmt: (v) => `${v} ms` },
  { k: "backlog", label: "Already waiting at the start", min: 0, max: 5000, step: 100, fmt: num },
];
const HAPPENS: ReadonlyArray<{ k: OnFault; label: string }> = [
  { k: "crash", label: "Instances die (4, 7, 10 and 13 min)" },
  { k: "release", label: "A release at 5 min" },
  { k: "outage", label: "The database is down, 5 to 8 min" },
  { k: "poison", label: "Two records nobody can read" },
  { k: "schema", label: "The producer changes a field at 5 min" },
];
const JOB: Record<Faults["job"], string> = { ledger: "Book it", fees: "Write a fee", mail: "Send a text" };

function FaultsPanel({ snap, onFaults }: { snap: PipeSnapshot; onFaults: (f: Partial<Faults>) => void }) {
  const f = snap.faults;
  return (
    <div className={trace.faults}>
      <p className={styles.legend}>Decide what happens in these 20 minutes.</p>
      <div className={trace.faultGrid}>
        {LOAD.map((x) => (
          <Range key={x.k} label={x.label} value={f[x.k]} min={x.min} max={x.max} step={x.step} format={x.fmt} onChange={(v) => onFaults({ [x.k]: v })} />
        ))}
        {HAPPENS.map((x) => (
          <Toggle key={x.k} label={x.label} on={f[x.k]} onChange={(v) => onFaults({ [x.k]: v })} />
        ))}
        <Field label="What the consumer does with a payment" note="Order matters for the first two.">
          <SegControl label="Job" options={["ledger", "fees", "mail"] as const} value={f.job} format={(v) => JOB[v]} onChange={(v) => onFaults({ job: v })} />
        </Field>
      </div>
    </div>
  );
}

function BottomPanel({ store, logs, onPick, onFaults }: { store: Store; logs: LogEntry[]; onPick: (id: number) => void; onFaults: (f: Partial<Faults>) => void }) {
  const snap = useLabMetrics(store);
  const [tab, setTab] = useState<"payment" | "all" | "faults" | "log">("payment");
  return (
    <div className={styles.bottom}>
      <div className={styles.tabs} role="tablist" aria-label="Lab output">
        {(["payment", "all", "faults", "log"] as const).map((x) => (
          <button key={x} type="button" role="tab" aria-selected={tab === x} onClick={() => setTab(x)}>
            {x === "payment" ? "This payment" : x === "all" ? `All incidents (${snap.incidents.length})` : x === "faults" ? "Faults" : "Log"}
          </button>
        ))}
      </div>
      <div className={styles.tabBody} role="tabpanel">
        {tab === "payment" ? <ThisPayment snap={snap} /> : null}
        {tab === "all" ? (
          <AllIncidents
            snap={snap}
            onPick={(id) => {
              onPick(id);
              setTab("payment");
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
  set: (patch: Partial<PipeConfig>) => void;
  preset: (p: "naive" | "safe") => void;
}

function Inspector({ stage, focusKey, store, actions, error }: { stage: StageId | null; focusKey: keyof PipeConfig | null; store: Store; actions: Actions; error: string | null }) {
  const snap = useLabMetrics(store);
  const c = snap.config;
  const lock = (k: keyof PipeConfig) => (snap.locked.includes(k) ? "Fixed in this challenge" : undefined);
  const seg = <K extends keyof PipeConfig>(k: K, label: string, options: ReadonlyArray<Extract<PipeConfig[K], string | number>>, format: (v: Extract<PipeConfig[K], string | number>) => string, note: ReactNode) => (
    <Field label={label} locked={lock(k)} highlight={focusKey === k} note={note}>
      <SegControl label={label} options={options} value={c[k] as Extract<PipeConfig[K], string | number>} format={format} onChange={(v) => actions.set({ [k]: v } as Partial<PipeConfig>)} />
    </Field>
  );
  const toggle = (k: "staticId" | "dedup", label: string, note: ReactNode) => <Toggle label={label} on={c[k]} onChange={(v) => actions.set({ [k]: v })} locked={lock(k)} highlight={focusKey === k} note={note} />;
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
      case "producer":
        return (
          <>
            {head("Producer and schema", "Another team writes the payments. The registry checks every new version of the format. All this matters only while the producer changes a field (Faults tab).")}
            {seg("compat", "The registry’s rule", ["backward", "forward", "full"], (v) => v.toUpperCase(), "BACKWARD: new readers can read old data. FORWARD: old readers can read new data. FULL: both.")}
            {seg("change", "The new version", ["replace", "add"], (v) => (v === "replace" ? "Replaces the field" : "Adds a field"), "Add: “amount_minor” is new, and “amount” is still there.")}
          </>
        );
      case "topic":
        return head("payments topic", `${PARTITIONS} partitions. The key is the account, so all payments of one account are in the same partition, in order. In the Cluster board you can add partitions and brokers.`);
      case "group":
        return (
          <>
            {head("Consumer group", "All instances of your service, with the same group.id. The group decides who reads which partition.")}
            {seg("consumers", "Instances", [3, 6, 12, 24], String, `${PARTITIONS} partitions have at most ${PARTITIONS} readers in a consumer group.`)}
            {seg("mode", "Kind of group", ["consumer", "share"], (v) => (v === "consumer" ? "Consumer group" : "Share group"), "A share group hands out single records, to any number of instances, without order.")}
            {seg("assign", "When someone leaves or joins", ["eager", "cooperative", "new"], (v) => (v === "eager" ? "All stop" : v === "cooperative" ? "Cooperative" : "New"), <>All stop: the classic default. New: <code>group.protocol=consumer</code>.</>)}
            {toggle("staticId", "Fixed group.instance.id", "An instance that’s back within 45 s keeps its partitions.")}
          </>
        );
      case "loop":
        return (
          <>
            {head("Poll loop", "Take records, do the work, commit the offset, start again.")}
            {seg("pollRecords", "max.poll.records", [500, 50], String, "500 is the default.")}
            {seg("pollInterval", "max.poll.interval.ms", [5, 15], (v) => `${v} min`, "Longer than this without a poll, and the group throws the instance out.")}
            {seg("commit", "Commit the offset", ["before", "after"], (v) => (v === "before" ? "Before the work" : "After the work"), "Before: what happens if you hand the records to other threads and return.")}
            {seg("write", "Database transaction", ["each", "batch"], (v) => (v === "each" ? "One per payment" : "One per poll"), "One per poll: many payments, one trip to the database.")}
          </>
        );
      case "ledger":
        return (
          <>
            {head("Ledger database", "Not part of Kafka. It can’t join a Kafka transaction.")}
            {toggle("dedup", "Store the payment’s ID", "In the same transaction, with a unique constraint. A payment that comes twice is skipped.")}
          </>
        );
      case "fees":
        return (
          <>
            {head("fees topic", "The job “Write a fee” (Faults tab) writes its results into another Kafka topic.")}
            {seg("output", "Writing", ["plain", "tx"], (v) => (v === "plain" ? "Plain" : "Transaction"), "Transaction: fees and offsets are committed together.")}
            {seg("reader", "isolation.level of the readers", ["uncommitted", "committed"], (v) => `read_${v}`, "read_uncommitted is the default. It also sees aborted records.")}
          </>
        );
      case "errors":
        return (
          <>
            {head("When it fails", "Two kinds of failure: a record that will never work, and a database that will work again later.")}
            {seg("bad", "A record nobody can read", ["stuck", "log", "dlt"], (v) => (v === "stuck" ? "Try again" : v === "log" ? "Skip it" : "Dead letters"), "Dead letters: it goes to its own topic, with the error.")}
            {seg("retry", "The database doesn’t answer", ["ten", "wait", "topic"], (v) => (v === "ten" ? "Ten quick tries" : v === "wait" ? "Wait, retry" : "Retry topic"), "Ten quick tries is Spring Kafka’s default. After that, the setting above applies.")}
          </>
        );
      default:
        return (
          <>
            <h3>How to use this lab</h3>
            <p className="note" style={{ marginTop: 0 }}>
              One consumer group that books a bank’s payments. You replay the same 20 minutes again and again, until every payment is booked once, in order and in time.
            </p>
            <ol className={styles.steps}>
              <li>
                <b>Pick an incident.</b> Press <em>Next incident</em>, or click a red spot in the chart.
              </li>
              <li>
                <b>Read the red box,</b> then look at the top of the chart: what were the instances doing at that time?
              </li>
              <li>
                <b>Press “Fix it here”.</b> The right setting lights up. Change it, and the 20 minutes replay at once.
              </li>
              <li>
                <b>Check the scorecard.</b> One fix often uncovers the next problem.
              </li>
            </ol>
            <h4>Shortcuts</h4>
            <div className="btn-row">
              <button type="button" className="btn" onClick={() => actions.preset("naive")}>
                Reset to the hurried version
              </button>
              <button type="button" className="btn" onClick={() => actions.preset("safe")}>
                Load a careful consumer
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
export function ConsumerLab({ tools }: { tools?: ReactNode }) {
  const { modelRef, rootRef, dotsSvgRef, structSnap, metricsStore, logs, paused, setPaused, sync, resetVisuals, onAnchorsMeasured } = useLabDriver<PipeSnapshot, Adapter>(() => new Adapter());
  const [stage, setStage] = useState<StageId | null>(null);
  const [focusKey, setFocusKey] = useState<keyof PipeConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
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
  const open = useCallback((s: StageId | null, key: keyof PipeConfig | null = null) => {
    setStage(s);
    setFocusKey(key);
    setError(null);
  }, []);
  const select = useCallback((s: StageId) => open(s), [open]);
  const fix = useCallback((d: Diagnosis) => open(d.key ? KEY_STAGE[d.key] : d.stage, d.key ?? null), [open]);
  const startChallenge = (id: string) => {
    lab()?.startChallenge(id);
    open(null);
    resetVisuals();
  };
  useChallengeHash(CHALLENGES, startChallenge);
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
  };

  return (
    <LabFrame
      rootRef={rootRef}
      title="Consumer Lab"
      extraTools={tools}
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
            <ByHandCard
              topic="kafka"
              store={metricsStore}
              challenges={CHALLENGES}
              onStart={startChallenge}
              onStop={() => {
                lab()?.stopChallenge();
                sync();
              }}
            />
          }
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
        />
      }
    />
  );
}
