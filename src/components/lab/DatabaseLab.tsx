"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { KIND_LABEL } from "@/engines/db/cases";
import { CHALLENGES, DbLab, type DbSnapshot } from "@/engines/db/lab";
import { INDEX_SQL, big, fmtMs, type Plan } from "@/engines/db/plan";
import { CORES, EXTRA_INDEXES, IDLE_LIMIT_S, JOB_MS, KEY_STAGE, LOCK_TIMEOUT, STATEMENT_TIMEOUT, type DbConfig, type Diagnosis, type Doing, type Faults, type IncidentType, type Request, type StageId, type Who } from "@/engines/db/sim";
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
import strip from "./shell/spring-lab.module.css";
import db from "./shell/database-lab.module.css";

type Store = MetricsStore<DbSnapshot>;
type Pick = number | "next" | "clean";

class Adapter implements LabModel<DbSnapshot> {
  readonly lab = new DbLab();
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

/* ------------------------------------------------------------------ the parts */
const ROWS: ReadonlyArray<{ title: string; stages: StageId[]; arrows: boolean }> = [
  { title: "The way of one query", stages: ["app", "planner", "index", "table", "locks"], arrows: true },
  { title: "Beside it", stages: ["jobs", "vacuum", "release"], arrows: false },
];

const STAGE_TITLE: Record<StageId, string> = {
  app: "Your transactions",
  planner: "Planner",
  index: "Indexes",
  table: "Table and cores",
  locks: "Locks",
  jobs: "Job queue",
  vacuum: "Vacuum",
  release: "The release",
};

const TYPE_LABEL: Record<IncidentType, string> = {
  failed: "Request failed",
  slow: "Slow request",
  late: "Job too late",
  lost: "Change overwritten",
  broken: "Rule broken",
  report: "Report doesn’t add up",
};

const WRITE_LABEL: Record<DbConfig["write"], string> = { "read-write": "read, then write", atomic: "one UPDATE", "for-update": "FOR UPDATE" };

function stageSummary(id: StageId, snap: DbSnapshot): string {
  const c = snap.config;
  const f = snap.faults;
  switch (id) {
    case "app":
      return `${c.isolation} · ${WRITE_LABEL[c.write]} · ${c.retry ? "retries" : "no retry"}`;
    case "planner":
      return c.stats === "fresh" ? "statistics are up to date" : "doesn’t know about today’s import";
    case "index":
      return `payments: ${INDEX_SQL[c.main].replace(/ INCLUDE.*/, " + amount")} · email: ${c.email === "lower" ? "lower(email)" : "email"}${c.extra ? ` · ${EXTRA_INDEXES} unused` : ""}`;
    case "table":
      return `10 M payments · ${CORES} cores, ${Math.round(snap.metrics.cpu * 100)}% busy`;
    case "locks":
      return c.hotRow === "append" ? "no shared row" : `one row per shop, changed ${c.hotRow === "early" ? "first" : "last"}`;
    case "jobs":
      return f.jobs ? `${c.workers} workers · ${c.queue === "skip-locked" ? "SKIP LOCKED" : "FOR UPDATE"}` : "no jobs in this traffic";
    case "vacuum":
      return `every ${c.vacuumEvery} s · idle limit ${c.idleTimeout ? `${IDLE_LIMIT_S} s` : "off"} · ${big(snap.metrics.deadMax)} dead rows`;
    case "release":
      return f.release ? `lock_timeout ${c.lockTimeout ? `${LOCK_TIMEOUT} ms` : "off"} · ${c.concurrently ? "CONCURRENTLY" : "plain CREATE INDEX"}` : "none in this minute";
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
      <Moment snap={snap} />
      <TrafficChart snap={snap} onPick={onPick} />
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

function RequestBar({ snap, onPick }: { snap: DbSnapshot; onPick: (id: Pick) => void }) {
  const r = snap.request;
  return <IncidentPicker noun="Request" plural="requests" id={r.id} problems={snap.problems} typeLabel={TYPE_LABEL} stageTitle={STAGE_TITLE} fine={`${nameOf(r)} · at ${(r.at / 1000).toFixed(1)} s · went well`} cleanLabel="One that went well" onPick={onPick} />;
}

const LIST_MAX = 200;
/** An outage can break thousands of requests: list the first ones, plus the selected one. */
function shortList(snap: DbSnapshot): DbSnapshot["incidents"] {
  const head = snap.incidents.slice(0, LIST_MAX);
  const sel = snap.incidents.find((i) => i.id === snap.request.id);
  return sel && !head.includes(sel) ? [...head, sel] : head;
}

const outcome = (r: Request): string => (r.outcome === "declined" ? "Declined, correctly" : "Done");
const nameOf = (r: Request): string => `${KIND_LABEL[r.kind]}${r.page ? ` ${big(r.page)}` : r.shop ? `, ${r.shop} shop` : ""}`;

function DiagnosisCard({ snap, onFix, onPick }: { snap: DbSnapshot; onFix: (d: Diagnosis) => void; onPick: (id: Pick) => void }) {
  const r = snap.request;
  const d = snap.diagnosis;
  const n = snap.incidents.length;
  if (!d) {
    return (
      <div className={`${styles.diag} ${styles.diagOk}`}>
        <span className={`${styles.pill} ${styles.vOk}`}>✓ {outcome(r)}</span>
        <div className={styles.diagMain}>
          <b>
            {nameOf(r)} #{r.id + 1}: {fmtMs(r.latencyMs)}
            {r.plan ? `, ${big(r.plan.pages)} pages read` : ""}.
          </b>
          <span className={styles.diagWhy}>{n ? `${n} of ${snap.metrics.requests} requests had a problem.` : `All ${snap.metrics.requests} requests ended the way they should.`}</span>
        </div>
        {n ? (
          <button type="button" className="btn" onClick={() => onPick("next")}>
            Show a problem ›
          </button>
        ) : null}
      </div>
    );
  }
  return (
    <div className={`${styles.diag} ${styles.diagBad}`}>
      <span className={`${styles.pill} ${styles.vBad}`}>{TYPE_LABEL[r.incidents[0].type]}</span>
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

/* What the sessions in the database are doing. */
const DOING: ReadonlyArray<{ key: Doing; label: string; color: string }> = [
  { key: "needed", label: "useful work", color: "var(--ok)" },
  { key: "wasted", label: "work that could be saved", color: "var(--warn)" },
  { key: "core", label: "waits for a core", color: "var(--muted)" },
  { key: "lock", label: "waits for a lock", color: "var(--bad)" },
  { key: "app", label: "waits for the app", color: "var(--accent)" },
];

function Moment({ snap }: { snap: DbSnapshot }) {
  const m = snap.moment;
  const all = DOING.reduce((n, d) => n + m.doing[d.key], 0);
  const busy = m.doing.needed + m.doing.wasted;
  const rows = [
    { name: "Cores", keys: DOING.slice(0, 2), size: CORES, text: `${busy} of ${CORES}`, full: busy >= CORES },
    { name: "Sessions", keys: DOING, size: Math.max(40, all), text: `${all}${m.doing.lock + m.doing.core ? `, ${m.doing.lock + m.doing.core} wait` : ""}`, full: m.doing.lock + m.doing.core > 10 },
  ];
  return (
    <div className={strip.moment}>
      <div className={strip.head}>
        <b>During this request, at {(m.t / 1000).toFixed(1)} s</b>
        {DOING.map((g) => (
          <span key={g.key} className={strip.key}>
            <i style={{ background: g.color }} /> {g.label}
          </span>
        ))}
      </div>
      {rows.map((r) => (
        <div key={r.name} className={strip.poolRow}>
          <span>{r.name}</span>
          <span className={strip.meter} role="img" aria-label={`${r.text}: ${r.keys.map((g) => `${m.doing[g.key]} ${g.label}`).join(", ")}`}>
            {r.keys.map((g) => (m.doing[g.key] ? <span key={g.key} style={{ width: `${(m.doing[g.key] / r.size) * 100}%`, background: g.color }} title={`${m.doing[g.key]} ${g.label}`} /> : null))}
          </span>
          <span className={r.full ? strip.full : undefined}>{r.text}</span>
        </div>
      ))}
    </div>
  );
}

/** 60 seconds: requests that worked or failed, how busy the cores were, and the dead rows. */
function TrafficChart({ snap, onPick }: { snap: DbSnapshot; onPick: (id: Pick) => void }) {
  const W = 720;
  const X0 = 62;
  const bw = (W - X0 - 6) / snap.seconds.length;
  const H = 44;
  const top = 12;
  const M = 34;
  const mTop = 68;
  const peak = Math.max(1, ...snap.seconds.map((s) => s.ok + s.failed));
  const deadMax = Math.max(20_000, ...snap.seconds.map((s) => s.dead));
  const x = (sec: number) => X0 + sec * bw;
  const starts = snap.seconds.reduce<number[]>((a, s) => [...a, a[a.length - 1] + s.ok + s.failed], [0]);
  const firstAt = (sec: number) => snap.incidents.find((i) => i.id >= starts[sec] && i.id < starts[sec + 1])?.id;
  return (
    <div className={own.chart}>
      <div className={own.chartHead}>
        <b>60 seconds of traffic</b>
        <span className={own.key}>
          <i style={{ background: "var(--ok)" }} /> in time
        </span>
        <span className={own.key}>
          <i style={{ background: "var(--bad)" }} /> failed or late
        </span>
        <span className={own.key}>
          <i style={{ background: "var(--accent)" }} /> cores in use
        </span>
        {snap.metrics.deadMax ? (
          <span className={own.key}>
            <i style={{ background: "var(--warn)" }} /> dead rows
          </span>
        ) : null}
        <span>click a second to open one of its requests</span>
      </div>
      <svg viewBox={`0 0 ${W} 148`} role="img" aria-label={`${Math.round(snap.metrics.ok * 100)}% of requests done in time, cores ${Math.round(snap.metrics.cpu * 100)}% busy, at most ${snap.metrics.deadMax} dead rows.`}>
        <text x={0} y={top + H - 4} fontSize={10.5} fill="var(--muted)">
          requests
        </text>
        <text x={0} y={mTop + M - 4} fontSize={10.5} fill="var(--muted)">
          cores
        </text>
        <path d={`M${X0} ${mTop} H${W - 6}`} stroke="var(--line)" strokeDasharray="3 3" />
        {snap.seconds.map((s, i) => {
          const okH = (s.ok / peak) * H;
          const badH = (s.failed / peak) * H;
          return (
            <g key={i} className={own.sec} onClick={() => onPick(firstAt(i) ?? Math.min(snap.metrics.requests - 1, starts[i]))}>
              <rect x={x(i)} y={4} width={bw} height={100} fill="transparent" />
              <rect x={x(i) + 0.8} y={top + H - okH} width={bw - 1.6} height={okH} fill="var(--ok)" />
              <rect x={x(i) + 0.8} y={top + H - okH - badH} width={bw - 1.6} height={badH} fill="var(--bad)" />
              <rect x={x(i)} y={mTop + M - s.cpu * M} width={bw} height={s.cpu * M} fill="var(--accent)" opacity={0.55} />
              <title>{`${i}–${i + 1} s: ${s.ok} in time, ${s.failed} failed or late, ${s.slow} slow; cores ${Math.round(s.cpu * 100)}% busy${s.dead ? `, ${big(s.dead)} dead rows` : ""}`}</title>
            </g>
          );
        })}
        {snap.metrics.deadMax ? <path d={`M${snap.seconds.map((s, i) => `${x(i + 0.5).toFixed(1)} ${(mTop + M - (s.dead / deadMax) * M).toFixed(1)}`).join(" L")}`} fill="none" stroke="var(--warn)" strokeWidth={1.8} pointerEvents="none" /> : null}
        {snap.marks.map((m, i) => {
          const y = 114 + (i % 2) * 12;
          return (
            <g key={`${m.label}${m.from}`} pointerEvents="none">
              <rect x={x(m.from)} y={y} width={Math.max(3, (m.to - m.from) * bw)} height={3} fill="var(--warn)" />
              <text x={Math.min(W - 6 - m.label.length * 5, x(m.from) + 2)} y={y - 1.5} fontSize={8.5} fill="var(--warn)">
                {m.label}
              </text>
            </g>
          );
        })}
        {[0, 15, 30, 45, 60].map((t) => (
          <text key={t} x={x(t)} y={144} fontSize={9.5} textAnchor={t === 0 ? "start" : t === 60 ? "end" : "middle"} fill="var(--muted)">
            {t} s
          </text>
        ))}
      </svg>
    </div>
  );
}

function StageCard({ id, snap, count, selected, blamed, onSelect, arrow }: { id: StageId; snap: DbSnapshot; count: number; selected: boolean; blamed: boolean; onSelect: (s: StageId) => void; arrow: boolean }) {
  return (
    <div className={styles.cell}>
      <button
        type="button"
        data-anchor={id}
        className={`${styles.stage}${selected ? ` ${styles.stageSel}` : ""}${blamed ? ` ${styles.stageBad}` : ""}`}
        onClick={() => onSelect(id)}
        aria-label={`${STAGE_TITLE[id]}${count ? `, ${count} problems` : ""}${blamed ? ", where this request went wrong" : ""}`}
      >
        <b>
          {STAGE_TITLE[id]}
          {blamed ? <span className={styles.blame}> ⚠</span> : null}
        </b>
        <span className={styles.line}>{stageSummary(id, snap)}</span>
        <em className={styles.stat}>{count ? <span className={styles.badTxt}>{count} problem{count > 1 ? "s" : ""}</span> : <span className={styles.okTxt}>no problems</span>}</em>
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

function Scorecard({ snap, onPick }: { snap: DbSnapshot; onPick: (id: Pick) => void }) {
  const m = snap.metrics;
  const counts: Array<[IncidentType, number]> = [
    ["failed", m.failed],
    ["slow", m.slow],
    ["late", m.late],
    ["lost", m.lost],
    ["broken", m.broken],
    ["report", m.reports],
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
        {kpi("Done in time", pct(m.ok), m.ok >= 0.99)}
        {kpi("p99", fmtMs(m.p99), m.p99 < 300)}
        {kpi("Cores in use", pct(m.cpu), m.cpu < 0.7)}
        {kpi("Longest wait for a lock", fmtMs(m.lockMax), m.lockMax < 500)}
        {kpi("Wrong data", String(m.wrongData), m.wrongData === 0, m.moneyLost ? `${big(m.moneyLost)} never charged` : m.retries ? `${m.retries} retries` : undefined)}
      </div>
      <div className={styles.catsHead}>Out of {m.requests} requests. By problem: click one to see it happen</div>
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
const WHO_LABEL: Record<Who, string> = { app: "Your code", db: "Database", lock: "Lock", core: "Core" };

function PlanTable({ plan }: { plan: Plan }) {
  return (
    <div className={db.scroll}>
      <table className={db.plan}>
        <thead>
          <tr>
            <th>EXPLAIN ANALYZE</th>
            <th>expected rows</th>
            <th>got rows</th>
            <th>pages</th>
            <th>time</th>
          </tr>
        </thead>
        <tbody>
          {plan.nodes.map((n, i) => {
            const off = n.est * 100 < n.rows;
            return (
              <tr key={i} className={n.bad ? db.bad : undefined}>
                <td style={{ paddingLeft: n.depth * 16 + 8 }}>
                  {n.depth ? "→ " : ""}
                  {n.op}
                  {n.cond || n.removed || n.loops > 1 ? <span>{[n.cond, n.loops > 1 ? `run ${big(n.loops)} times` : "", n.removed ? `Rows Removed: ${big(n.removed)}` : ""].filter(Boolean).join(" · ")}</span> : null}
                </td>
                <td className={off ? db.off : undefined}>{big(n.est * n.loops)}</td>
                <td className={off ? db.off : undefined}>{big(n.rows * n.loops)}</td>
                <td>{big(n.pages)}</td>
                <td>{fmtMs(n.ms * n.loops)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function ThisRequest({ snap }: { snap: DbSnapshot }) {
  const r = snap.request;
  const end = Math.max(r.latencyMs, ...r.spans.map((s) => s.end), 0.1);
  return (
    <div className={styles.trace}>
      <div className={styles.traceHead}>
        <span className={styles.traceQ}>
          {nameOf(r)} #{r.id + 1} · {r.outcome === "ok" ? "done" : r.outcome === "timeout" ? "cancelled" : r.outcome === "error" ? "failed" : r.outcome} · {fmtMs(r.latencyMs)}
          {r.tries > 1 ? ` · ${r.tries} tries` : ""}
        </span>
      </div>
      <pre className={db.sql}>{r.sql}</pre>
      {r.plan ? <PlanTable plan={r.plan} /> : null}
      <p className={own.subHead}>Where the time went · red is waiting</p>
      <div className={own.trace}>
        {r.spans.map((s, i) => (
          <div key={i} className={own.spanRow}>
            <span className={own.spanName} title={`${WHO_LABEL[s.who]}: ${s.name}`}>
              {WHO_LABEL[s.who]} <em>{s.name}</em>
            </span>
            <span className={own.track}>
              <span className={`${own.bar}${s.wait ? ` ${own.barBad}` : ""}`} style={{ left: `${Math.min(99, (s.start / end) * 100)}%`, width: `${((s.end - s.start) / end) * 100}%` }} />
            </span>
            <span className={own.spanMs}>{fmtMs(s.end - s.start)}</span>
          </div>
        ))}
      </div>
      {r.steps.length ? (
        <>
          <p className={own.subHead}>Step by step</p>
          <ol className={trace.timeline}>
            {r.steps.map((s, i) => (
              <li key={i} className={s.kind === "fail" ? trace.tFail : s.kind === "note" ? trace.tNote : ""}>
                <span className={trace.tWho}>{WHO_LABEL[s.who]}</span>
                <span className={trace.tWhat}>
                  {s.kind === "fail" ? "✕ " : ""}
                  {s.label}
                </span>
                <span className={trace.tWhen}>{fmtMs(s.t)}</span>
              </li>
            ))}
          </ol>
        </>
      ) : null}
    </div>
  );
}

function AllIncidents({ snap, onPick }: { snap: DbSnapshot; onPick: (id: number) => void }) {
  const list = shortList(snap);
  return (
    <div className={styles.evalWrap}>
      <div className={styles.evalBar}>
        <span>
          {snap.incidents.length} of {snap.metrics.requests} requests had a problem{snap.incidents.length > LIST_MAX ? `; the first ${LIST_MAX} are listed` : ""} · click one to open it
        </span>
      </div>
      <table className={styles.evalTable}>
        <thead>
          <tr>
            <th>Request</th>
            <th>Problem</th>
            <th>What happened</th>
          </tr>
        </thead>
        <tbody>
          {list.map((i) => (
            <tr key={i.id} onClick={() => onPick(i.id)} className={snap.request.id === i.id ? styles.rowSel : ""}>
              <td>
                #{i.id + 1} {KIND_LABEL[i.kind]}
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
                No problems.
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}

type NumFault = { [K in keyof Faults]: Faults[K] extends number ? K : never }[keyof Faults];
type Slider = { k: NumFault; label: string; min: number; max: number; step: number; fmt: (v: number) => string };
const asPct = (v: number) => `${Math.round(v * 100)}%`;
const perS = (v: number) => `${v} / s`;
const LOAD: readonly Slider[] = [
  { k: "lists", label: "“My newest payments”", min: 0, max: 100, step: 5, fmt: perS },
  { k: "totals", label: "Monthly totals", min: 0, max: 60, step: 2, fmt: perS },
  { k: "logins", label: "Logins", min: 0, max: 100, step: 5, fmt: perS },
  { k: "payments", label: "Payments", min: 0, max: 120, step: 5, fmt: perS },
  { k: "withdrawals", label: "Withdrawals from family accounts", min: 0, max: 40, step: 2, fmt: perS },
  { k: "exports", label: "Export pages", min: 0, max: 10, step: 0.5, fmt: perS },
  { k: "settlements", label: "Settlement runs", min: 0, max: 3, step: 0.2, fmt: perS },
  { k: "imports", label: "Import batches of 1,000 rows", min: 0, max: 20, step: 1, fmt: perS },
  { k: "jobs", label: "Background jobs", min: 0, max: 200, step: 10, fmt: perS },
];
const CASES: readonly Slider[] = [
  { k: "doubleTaps", label: "Two payments from one wallet at once", min: 0, max: 0.5, step: 0.05, fmt: asPct },
  { k: "pairs", label: "Both family accounts pay out at once", min: 0, max: 0.6, step: 0.1, fmt: asPct },
  { k: "hot", label: "Payments that go to one shop", min: 0, max: 1, step: 0.1, fmt: asPct },
  { k: "churn", label: "Other updates to the job table", min: 0, max: 2000, step: 100, fmt: perS },
];

function FaultsPanel({ snap, onFaults }: { snap: DbSnapshot; onFaults: (f: Partial<Faults>) => void }) {
  const f = snap.faults;
  const sliders = (list: readonly Slider[]) => list.map((x) => <Range key={x.k} label={x.label} value={f[x.k]} min={x.min} max={x.max} step={x.step} format={x.fmt} onChange={(v) => onFaults({ [x.k]: v })} />);
  return (
    <div className={trace.faults}>
      <p className={styles.legend}>Change the traffic and see what gives first.</p>
      <p className={own.subHead}>Requests</p>
      <div className={trace.faultGrid}>{sliders(LOAD)}</div>
      <p className={own.subHead}>What makes it hard</p>
      <div className={trace.faultGrid}>
        {sliders(CASES)}
        <Toggle label="A balance report every 10 s" on={f.reports} onChange={(v) => onFaults({ reports: v })} />
        <Toggle label="Someone leaves a transaction open at 5 s" on={f.idleTx} onChange={(v) => onFaults({ idleTx: v })} />
        <Toggle label="A release at 20 s and 40 s" on={f.release} onChange={(v) => onFaults({ release: v })} />
      </div>
    </div>
  );
}

function BottomPanel({ store, logs, onPick, onFaults }: { store: Store; logs: LogEntry[]; onPick: (id: number) => void; onFaults: (f: Partial<Faults>) => void }) {
  const snap = useLabMetrics(store);
  const [tab, setTab] = useState<"request" | "all" | "faults" | "log">("request");
  return (
    <div className={styles.bottom}>
      <div className={styles.tabs} role="tablist" aria-label="Lab output">
        {(["request", "all", "faults", "log"] as const).map((x) => (
          <button key={x} type="button" role="tab" aria-selected={tab === x} onClick={() => setTab(x)}>
            {x === "request" ? "This request" : x === "all" ? `All problems (${snap.incidents.length})` : x === "faults" ? "Traffic" : "Log"}
          </button>
        ))}
      </div>
      <div className={styles.tabBody} role="tabpanel">
        {tab === "request" ? <ThisRequest snap={snap} /> : null}
        {tab === "all" ? (
          <AllIncidents
            snap={snap}
            onPick={(id) => {
              onPick(id);
              setTab("request");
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
  set: (patch: Partial<DbConfig>) => void;
  preset: (p: "naive" | "safe") => void;
}

function Inspector({ stage, focusKey, store, actions, error }: { stage: StageId | null; focusKey: keyof DbConfig | null; store: Store; actions: Actions; error: string | null }) {
  const snap = useLabMetrics(store);
  const c = snap.config;
  const lock = (k: keyof DbConfig) => (snap.locked.includes(k) ? "Fixed in this challenge" : undefined);
  const seg = <K extends keyof DbConfig>(k: K, label: string, options: ReadonlyArray<Extract<DbConfig[K], string | number>>, format: (v: Extract<DbConfig[K], string | number>) => string, note: ReactNode) => (
    <Field label={label} locked={lock(k)} highlight={focusKey === k} note={note}>
      <SegControl label={label} options={options} value={c[k] as Extract<DbConfig[K], string | number>} format={format} onChange={(v) => actions.set({ [k]: v } as Partial<DbConfig>)} />
    </Field>
  );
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
      case "app":
        return (
          <>
            {head("Your transactions", "What your code asks for, and how it protects a decision from what others do at the same time.")}
            {seg("isolation", "Isolation level of payments and withdrawals", ["read committed", "repeatable read", "serializable"], (v) => ({ "read committed": "Read committed", "repeatable read": "Repeatable read", serializable: "Serializable" })[v], "Read committed is PostgreSQL’s default. The other two may cancel a transaction with error 40001.")}
            <Toggle label="Run it again after error 40001" on={c.retry} onChange={(v) => actions.set({ retry: v })} locked={lock("retry")} highlight={focusKey === "retry"} note="The whole transaction, with its reads, up to 6 times." />
            {seg("write", "Checking and changing a balance", ["read-write", "atomic", "for-update"], (v) => ({ "read-write": "Read, then write", atomic: "One UPDATE", "for-update": "FOR UPDATE" })[v], "FOR UPDATE locks the rows when they’re read. The next one waits, and then sees the new values.")}
            {seg("report", "The balance report", ["read committed", "repeatable read"], (v) => (v === "read committed" ? "Read committed" : "Repeatable read"), "It runs two queries and compares the sums.")}
            {seg("paging", "Paging in the export", ["offset", "keyset"], (v) => (v === "offset" ? "OFFSET" : "After the last row"), "Big shops read up to 1,000 pages of 100 rows.")}
          </>
        );
      case "planner":
        return (
          <>
            {head("Planner", "It works out several ways to run a query, estimates each from its statistics, and takes the cheapest. When the estimate is wrong, so is the choice.")}
            {seg("stats", "Statistics", ["stale", "fresh"], (v) => (v === "stale" ? "From yesterday" : "ANALYZE has run"), "80,000 payments were imported this morning. Settlement works on exactly those.")}
          </>
        );
      case "index":
        return (
          <>
            {head("Indexes", "Sorted copies of some columns. They make reads fast and every write a little slower.")}
            <Field label="Index on payments" locked={lock("main")} highlight={focusKey === "main"} note="For “my newest payments”, monthly totals and the export.">
              <select className={db.select} aria-label="Index on payments" value={c.main} disabled={!!lock("main")} onChange={(e) => actions.set({ main: e.target.value as DbConfig["main"] })}>
                <option value="none">none</option>
                <option value="shop">(shop_id)</option>
                <option value="date-shop">(created_at, shop_id)</option>
                <option value="shop-date">(shop_id, created_at)</option>
                <option value="covering">(shop_id, created_at) INCLUDE (amount, status)</option>
              </select>
            </Field>
            {seg("email", "Index on customers", ["plain", "lower"], (v) => (v === "plain" ? "(email)" : "(lower(email))"), "The login asks for lower(email).")}
            <Toggle label={`${EXTRA_INDEXES} more indexes on payments`} on={c.extra} onChange={(v) => actions.set({ extra: v })} locked={lock("extra")} highlight={focusKey === "extra"} note="Added over the years for reports. No query uses them." />
          </>
        );
      case "table":
        return (
          <>
            {head("Table and cores", `Pages of 8 KB, 50 rows each. ${CORES} cores share all the work, and a query is cancelled after ${STATEMENT_TIMEOUT / 1000} s.`)}
            <p className="note">
              There’s nothing to set here. If the cores are full, look at who fills them: open a slow request and read its plan. The traffic is in the <b>Traffic</b> tab.
            </p>
          </>
        );
      case "locks":
        return (
          <>
            {head("Locks", "A changed row stays locked until its transaction ends. Everyone else who wants to change it waits in line.")}
            {seg("hotRow", "The shop’s running total", ["early", "late", "append"], (v) => ({ early: "UPDATE first", late: "UPDATE last", append: "One row each" })[v], "First: locked for about 20 ms. Last: about 3 ms. One row each: a ledger that’s added up later, with no shared row.")}
          </>
        );
      case "jobs":
        return (
          <>
            {head("Job queue", `Jobs are rows in a table. A worker takes the first one that’s NEW, works for ${JOB_MS} ms and marks it as done.`)}
            {seg("queue", "How a worker takes a job", ["for-update", "skip-locked"], (v) => (v === "for-update" ? "FOR UPDATE" : "… SKIP LOCKED"), "SKIP LOCKED passes over rows that someone else has locked.")}
            {seg("workers", "Workers", [10, 40], String, "A job is late after 5 s.")}
          </>
        );
      case "vacuum":
        return (
          <>
            {head("Vacuum", "An UPDATE leaves the old version of the row behind. Vacuum removes it, once no open transaction could still see it.")}
            <Toggle label={`End transactions that sit idle for ${IDLE_LIMIT_S} s`} on={c.idleTimeout} onChange={(v) => actions.set({ idleTimeout: v })} locked={lock("idleTimeout")} highlight={focusKey === "idleTimeout"} note={<code>idle_in_transaction_session_timeout</code>} />
            {seg("vacuumEvery", "Vacuum runs every", [10, 2], (v) => `${v} s`, "On the job table. Real autovacuum starts by itself, by default when about 20% of a table is dead.")}
          </>
        );
      case "release":
        return (
          <>
            {head("The release", "At 20 s it adds a column to payments, while a long query is running. At 40 s it builds an index.")}
            <Toggle label={`lock_timeout = ${LOCK_TIMEOUT} ms, then try again`} on={c.lockTimeout} onChange={(v) => actions.set({ lockTimeout: v })} locked={lock("lockTimeout")} highlight={focusKey === "lockTimeout"} note="ALTER TABLE needs the table for itself, if only for a moment." />
            <Toggle label="CREATE INDEX CONCURRENTLY" on={c.concurrently} onChange={(v) => actions.set({ concurrently: v })} locked={lock("concurrently")} highlight={focusKey === "concurrently"} note="Takes about twice as long, and lets writes go on." />
          </>
        );
      default:
        return (
          <>
            <h3>How to use this lab</h3>
            <p className="note" style={{ marginTop: 0 }}>
              The database of a payment company. You replay the same 60 seconds again and again, with the same customers, until it holds.
            </p>
            <ol className={styles.steps}>
              <li>
                <b>Pick a problem.</b> Press <em>Next incident</em>, or click a red second in the chart.
              </li>
              <li>
                <b>Read the red box,</b> then look at the two bars under it: is the database working, or waiting?
              </li>
              <li>
                <b>Press “Fix it here”.</b> The right setting lights up. Change it, and the 60 seconds replay at once.
              </li>
              <li>
                <b>Check the scorecard.</b> One fix often uncovers the next problem.
              </li>
            </ol>
            <h4>Shortcuts</h4>
            <div className="btn-row">
              <button type="button" className="btn" onClick={() => actions.preset("naive")}>
                Reset to the neglected database
              </button>
              <button type="button" className="btn" onClick={() => actions.preset("safe")}>
                Load a well-kept database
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
export function DatabaseLab() {
  const { modelRef, rootRef, dotsSvgRef, structSnap, metricsStore, logs, paused, setPaused, sync, resetVisuals, onAnchorsMeasured } = useLabDriver<DbSnapshot, Adapter>(() => new Adapter());
  const [stage, setStage] = useState<StageId | null>(null);
  const [focusKey, setFocusKey] = useState<keyof DbConfig | null>(null);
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
  const open = useCallback((s: StageId | null, key: keyof DbConfig | null = null) => {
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
      title="Database Lab"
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
              topic="databases"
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
