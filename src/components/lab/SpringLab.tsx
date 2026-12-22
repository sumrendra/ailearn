"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { CHALLENGES, SpringLab as SpringModel, type SpringSnapshot } from "@/engines/spring/lab";
import { CONTAINER_MB, CORES, DB_CORES, KEY_STAGE, PAGE_SIZE, fmtMs, heapMb, type Counts, type Diagnosis, type Doing, type Faults, type IncidentType, type Kind, type Request, type SpringConfig, type StageId, type Who } from "@/engines/spring/sim";
import { ActiveChallengeCard, ChallengeList, ChallengesButton, EventLog, LabFrame, LabSidebar, SegControl, type SideTab } from "./shell/LabChrome";
import { Field, Range, Toggle } from "./shell/Controls";
import { useChallengeHash } from "./shell/labKeys";
import { useLabMetrics, type AnchorMap, type LabEvent, type LabFlow, type LabModel, type LogEntry, type MetricsStore } from "./shell/store";
import { useLabDriver } from "./shell/useLabDriver";
import shell from "./shell/lab.module.css";
import styles from "./shell/pipeline-lab.module.css";
import trace from "./shell/trace-lab.module.css";
import own from "./shell/services-lab.module.css";
import strip from "./shell/spring-lab.module.css";

type Store = MetricsStore<SpringSnapshot>;
type Pick = number | "next" | "clean";

class Adapter implements LabModel<SpringSnapshot> {
  readonly lab = new SpringModel();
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

/* ------------------------------------------------------------------ the pod */
const ROWS: ReadonlyArray<{ title: string; stages: StageId[]; arrows: boolean }> = [
  { title: "The way of one request", stages: ["web", "proxy", "jpa", "pool", "db"], arrows: true },
  { title: "Beside it", stages: ["payment", "heap"], arrows: false },
];

const STAGE_TITLE: Record<StageId, string> = {
  web: "Tomcat threads",
  proxy: "@Transactional",
  jpa: "JPA",
  pool: "Connection pool",
  db: "Database",
  payment: "Payment (another service)",
  heap: "Memory",
};

const TYPE_LABEL: Record<IncidentType, string> = {
  failed: "Request failed",
  slow: "Slow request",
  ghost: "Half-made order saved",
  charged: "Charged, no order",
  oversold: "Sold twice",
};

const KIND_LABEL: Record<Kind, string> = { product: "Product page", orders: "Order list", checkout: "Checkout" };

function stageSummary(id: StageId, c: SpringConfig, f: Faults): string {
  switch (id) {
    case "web":
      return c.threads === "virtual" ? `virtual threads · Java ${c.jdk}` : `${c.threads} platform threads · Java ${c.jdk}`;
    case "proxy":
      return [c.txCall === "self" ? "called as this.reserve()" : "called through the proxy", c.txScope === "whole" ? "Payment inside" : "Payment outside", c.rollback === "all" ? "rolls back on all" : "runtime exceptions only", c.audit === "same" ? "" : "audit: REQUIRES_NEW"].filter(Boolean).join(" · ");
    case "jpa":
      return `${c.fetch === "lazy" ? `lazy: 1 + ${PAGE_SIZE} queries` : "join fetch: 1 query"} · open-in-view ${c.osiv ? "on" : "off"}`;
    case "pool":
      return `HikariCP · ${c.pool} connections`;
    case "db":
      return `${DB_CORES} cores · ${f.dbRttMs} ms away · stock: ${c.stock === "sql" ? "one UPDATE" : c.stock === "synchronized" ? "synchronized" : "read, then write"}`;
    case "payment":
      return `0.3 s per card${f.paymentSlowMs ? `, +${fmtMs(f.paymentSlowMs)} in the rush` : ""}`;
    case "heap":
      return `heap ${heapMb(c)} of ${CONTAINER_MB} MB · cache ${c.cache === "bounded" ? "bounded" : "without limit"}`;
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

function RequestBar({ snap, onPick }: { snap: SpringSnapshot; onPick: (id: Pick) => void }) {
  const r = snap.request;
  return (
    <div className={styles.ask}>
      <span className={styles.askLabel}>Request</span>
      <select className={styles.select} aria-label="Request" value={r.id} onChange={(e) => onPick(Number(e.target.value))}>
        {!r.incidents.length ? (
          <option value={r.id}>
            #{r.id + 1} · {KIND_LABEL[r.kind]} · at {(r.at / 1000).toFixed(1)} s · went well
          </option>
        ) : null}
        {shortList(snap).map((i) => (
          <option key={i.id} value={i.id}>
            #{i.id + 1} · {KIND_LABEL[i.kind]} · {TYPE_LABEL[i.types[0]]}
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

const LIST_MAX = 200;
/** An outage can break thousands of requests: list the first ones, plus the selected one. */
function shortList(snap: SpringSnapshot): SpringSnapshot["incidents"] {
  const head = snap.incidents.slice(0, LIST_MAX);
  const sel = snap.incidents.find((i) => i.id === snap.request.id);
  return sel && !head.includes(sel) ? [...head, sel] : head;
}

const outcome = (r: Request): string => (r.http === 409 ? "Sold out" : r.http === 402 ? "Card declined" : r.kind === "checkout" ? "Order paid" : "Answered");

function DiagnosisCard({ snap, onFix, onPick }: { snap: SpringSnapshot; onFix: (d: Diagnosis) => void; onPick: (id: Pick) => void }) {
  const r = snap.request;
  const d = snap.diagnosis;
  const n = snap.incidents.length;
  if (!d) {
    return (
      <div className={`${styles.diag} ${styles.diagOk}`}>
        <span className={`${styles.pill} ${styles.vOk}`}>✓ {outcome(r)}</span>
        <div className={styles.diagMain}>
          <b>
            {KIND_LABEL[r.kind]} #{r.id + 1}: answered in {fmtMs(r.latencyMs)}, {r.queries} {r.queries === 1 ? "query" : "queries"}
            {r.connMs ? `, held a connection for ${fmtMs(r.connMs)}` : ""}.
          </b>
          <span className={styles.diagWhy}>{n ? `${n} of ${snap.metrics.requests} requests had an incident.` : `All ${snap.metrics.requests} requests ended the way they should.`}</span>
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

/* What threads and connections are doing, in four groups a reader can tell apart. */
const GROUPS: ReadonlyArray<{ label: string; doing: Doing[]; color: string }> = [
  { label: "working", doing: ["cpu", "query"], color: "var(--ok)" },
  { label: "wait for Payment", doing: ["payment"], color: "var(--accent)" },
  { label: "wait for a connection", doing: ["conn"], color: "var(--bad)" },
  { label: "wait for a lock, a core or GC", doing: ["lock", "core", "gc"], color: "var(--muted)" },
];
const groupSum = (c: Counts, d: Doing[]) => d.reduce((n, k) => n + c[k], 0);

function Moment({ snap }: { snap: SpringSnapshot }) {
  const m = snap.moment;
  const c = snap.config;
  const rows = [
    { name: "Threads", doing: m.threadDoing, busy: m.threads, size: c.threads === "virtual" ? Math.max(200, m.threads) : c.threads, limit: c.threads !== "virtual", wait: m.threadWait },
    { name: "Connections", doing: m.connDoing, busy: m.conns, size: c.pool, limit: true, wait: m.connWait },
  ];
  return (
    <div className={strip.moment}>
      <div className={strip.head}>
        <b>During this request, at {(m.t / 1000).toFixed(1)} s</b>
        {GROUPS.map((g) => (
          <span key={g.label} className={strip.key}>
            <i style={{ background: g.color }} /> {g.label}
          </span>
        ))}
      </div>
      {m.up ? (
        rows.map((r) => (
          <div key={r.name} className={strip.poolRow}>
            <span>{r.name}</span>
            <span className={strip.meter} role="img" aria-label={`${r.busy}${r.limit ? ` of ${r.size}` : ""} in use: ${GROUPS.map((g) => `${groupSum(r.doing, g.doing)} ${g.label}`).join(", ")}`}>
              {GROUPS.map((g) => {
                const n = groupSum(r.doing, g.doing);
                return n ? <span key={g.label} style={{ width: `${(n / r.size) * 100}%`, background: g.color }} title={`${n} ${g.label}`} /> : null;
              })}
            </span>
            <span className={r.limit && r.busy >= r.size ? strip.full : undefined}>
              {r.limit ? `${r.busy} of ${r.size}` : `${r.busy}, no limit`}
              {r.wait ? ` · ${r.wait} wait` : ""}
            </span>
          </div>
        ))
      ) : (
        <span className={strip.full}>The app is down: it’s restarting.</span>
      )}
    </div>
  );
}

/** 60 seconds: requests that worked or failed, and the memory still in use after each collection. */
function TrafficChart({ snap, onPick }: { snap: SpringSnapshot; onPick: (id: Pick) => void }) {
  const W = 720;
  const X0 = 62;
  const bw = (W - X0 - 6) / snap.seconds.length;
  const H = 44;
  const top = 12;
  const M = 38;
  const mTop = 68;
  const peak = Math.max(1, ...snap.seconds.map((s) => s.ok + s.failed));
  const win = snap.window;
  const max = heapMb(snap.config);
  const mem = (mb: number) => (Math.min(mb, max) / max) * M;
  const firstAt = (sec: number) => snap.incidents.find((i) => i.id >= starts[sec] && i.id < starts[sec + 1])?.id;
  // request ids are in arrival order, so each second starts at a running total
  const starts = snap.seconds.reduce<number[]>((a, s) => [...a, a[a.length - 1] + s.ok + s.failed], [0]);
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
        <span className={own.key}>
          <i style={{ background: "var(--accent)" }} /> memory left after GC
        </span>
        {win ? (
          <span className={own.key}>
            <i style={{ background: "color-mix(in srgb, var(--warn) 22%, transparent)" }} /> the rush
          </span>
        ) : null}
        <span>click a second to open one of its requests</span>
      </div>
      <svg viewBox={`0 0 ${W} 124`} role="img" aria-label={`${Math.round(snap.metrics.ok * 100)}% of requests worked, ${snap.crashes.length} restarts, ${Math.round(snap.metrics.gcShare * 100)}% of time in garbage collection.`}>
        {win ? <rect x={X0 + win.start * bw} y={4} width={(win.end - win.start) * bw} height={104} fill="var(--warn)" opacity={0.13} /> : null}
        <text x={0} y={top + H - 4} fontSize={10.5} fill="var(--muted)">
          requests
        </text>
        <text x={0} y={mTop + 12} fontSize={10.5} fill="var(--muted)">
          heap
        </text>
        <text x={0} y={mTop + 24} fontSize={9.5} fill="var(--muted)">
          {max} MB
        </text>
        <path d={`M${X0} ${mTop} H${W - 6}`} stroke="var(--line)" strokeDasharray="3 3" />
        {snap.seconds.map((s, i) => {
          const x = X0 + i * bw;
          const okH = (s.ok / peak) * H;
          const badH = (s.failed / peak) * H;
          return (
            <g key={i} className={own.sec} onClick={() => onPick(firstAt(i) ?? Math.min(snap.metrics.requests - 1, starts[i]))}>
              <rect x={x} y={4} width={bw} height={104} fill="transparent" />
              <rect x={x + 0.8} y={top + H - okH} width={bw - 1.6} height={okH} fill="var(--ok)" />
              <rect x={x + 0.8} y={top + H - okH - badH} width={bw - 1.6} height={badH} fill="var(--bad)" />
              {s.up ? (
                <>
                  <rect x={x} y={mTop + M - mem(s.heapUsed)} width={bw} height={mem(s.heapUsed)} fill="var(--accent)" opacity={0.2} />
                  <rect x={x} y={mTop + M - mem(s.live)} width={bw} height={mem(s.live)} fill="var(--accent)" opacity={0.75} />
                </>
              ) : (
                <rect x={x} y={mTop} width={bw} height={M} fill="var(--bad)" opacity={0.25} />
              )}
              <title>{`${i}–${i + 1} s: ${s.ok} worked, ${s.failed} failed, ${s.slow} slow; ${s.up ? `${Math.round(s.live)} MB left after GC, ${Math.round(s.gcMs)} ms of GC` : "the app was down"}`}</title>
            </g>
          );
        })}
        {snap.crashes.map((c) => (
          <text key={c.t} x={X0 + (c.t / 1000) * bw + 3} y={mTop + 22} fontSize={9.5} fontWeight={600} fill="var(--bad)" pointerEvents="none">
            {c.why === "oom" ? "out of memory" : "OOMKilled"}
          </text>
        ))}
        {[0, 15, 30, 45, 60].map((t) => (
          <text key={t} x={X0 + t * bw} y={120} fontSize={9.5} textAnchor={t === 0 ? "start" : t === 60 ? "end" : "middle"} fill="var(--muted)">
            {t} s
          </text>
        ))}
      </svg>
    </div>
  );
}

function StageCard({ id, snap, count, selected, blamed, onSelect, arrow }: { id: StageId; snap: SpringSnapshot; count: number; selected: boolean; blamed: boolean; onSelect: (s: StageId) => void; arrow: boolean }) {
  return (
    <div className={styles.cell}>
      <button
        type="button"
        data-anchor={id}
        className={`${styles.stage}${selected ? ` ${styles.stageSel}` : ""}${blamed ? ` ${styles.stageBad}` : ""}`}
        onClick={() => onSelect(id)}
        aria-label={`${STAGE_TITLE[id]}${count ? `, ${count} incidents` : ""}${blamed ? ", where this request went wrong" : ""}`}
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

function Scorecard({ snap, onPick }: { snap: SpringSnapshot; onPick: (id: Pick) => void }) {
  const m = snap.metrics;
  const counts: Array<[IncidentType, number]> = [
    ["failed", m.failed],
    ["slow", m.slow],
    ["ghost", m.ghosts],
    ["charged", m.charged],
    ["oversold", m.oversold],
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
        {kpi("Requests answered", pct(m.ok), m.ok >= 0.99)}
        {kpi("p99, without Payment", fmtMs(m.p99), m.p99 < 500)}
        {kpi("Longest wait for a connection", fmtMs(m.connWaitMax), m.connWaitMax < 500)}
        {kpi("Time in GC", pct(m.gcShare), m.gcShare < 0.05, m.restarts ? `${m.restarts} restart${m.restarts > 1 ? "s" : ""}` : undefined)}
        {kpi("Wrong data", String(m.wrongData), m.wrongData === 0, m.deadlocks ? `${m.deadlocks} deadlocks` : undefined)}
      </div>
      <div className={styles.catsHead}>Out of {m.requests} requests. By incident: click one to see it happen</div>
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
const WHO_LABEL: Record<Who, string> = { client: "Client", web: "Tomcat", service: "Service", proxy: "Proxy", pool: "Pool", db: "Database", payment: "Payment", jvm: "JVM" };

function ThisRequest({ snap }: { snap: SpringSnapshot }) {
  const r = snap.request;
  // When the client has given up, nobody sees the rest: draw up to that point and say how long the server went on.
  const gone = r.http === 0;
  const last = Math.max(r.latencyMs, ...r.spans.map((s) => s.end), 1);
  const end = gone ? r.latencyMs : last;
  const spans = gone ? r.spans.filter((s) => s.start < end).map((s) => ({ ...s, end: Math.min(s.end, end) })) : r.spans;
  return (
    <div className={styles.trace}>
      <div className={styles.traceHead}>
        <span className={styles.traceQ}>
          {KIND_LABEL[r.kind]} #{r.id + 1} · {r.http ? `HTTP ${r.http}` : "no answer"} · {fmtMs(r.latencyMs)} · {r.queries} {r.queries === 1 ? "query" : "queries"}
          {r.kind === "checkout" ? ` · order row: ${r.row === "none" ? "none" : r.row}` : ""}
        </span>
      </div>
      {spans.length ? (
        <>
          <p className={own.subHead}>Trace · where the time went · red is waiting</p>
          {gone && last > end + 100 ? <p className={styles.legend}>The customer left after {fmtMs(end)}. The server didn’t notice, and was busy with this request for {fmtMs(last - end)} more.</p> : null}
          <div className={own.trace}>
            {spans.map((s, i) => (
              <div key={i} className={own.spanRow}>
                <span className={own.spanName} title={`${WHO_LABEL[s.who]}: ${s.name}`}>
                  {WHO_LABEL[s.who]} <em>{s.name}{s.n > 1 ? ` ×${s.n}` : ""}</em>
                </span>
                <span className={own.track}>
                  <span className={`${own.bar}${s.wait ? ` ${own.barBad}` : ""}`} style={{ left: `${Math.min(99, (s.start / end) * 100)}%`, width: `${((s.end - s.start) / end) * 100}%` }} />
                </span>
                <span className={own.spanMs}>{fmtMs(s.end - s.start)}</span>
              </div>
            ))}
          </div>
        </>
      ) : (
        <p className={styles.legend}>{r.kind === "product" ? "No database, no other service: it only needs a thread and a few milliseconds of CPU." : "It never got far enough to do anything."}</p>
      )}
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

function AllIncidents({ snap, onPick }: { snap: SpringSnapshot; onPick: (id: number) => void }) {
  const list = shortList(snap);
  return (
    <div className={styles.evalWrap}>
      <div className={styles.evalBar}>
        <span>
          {snap.incidents.length} of {snap.metrics.requests} requests had an incident{snap.incidents.length > LIST_MAX ? `; the first ${LIST_MAX} are listed` : ""} · click one to open it
        </span>
      </div>
      <table className={styles.evalTable}>
        <thead>
          <tr>
            <th>Request</th>
            <th>Incident</th>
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
type Slider = { k: NumFault; label: string; min: number; max: number; step: number; fmt: (v: number) => string };
const asPct = (v: number) => `${Math.round(v * 100)}%`;
const perS = (v: number) => `${v} / s`;
const LOAD: readonly Slider[] = [
  { k: "products", label: "Product pages", min: 0, max: 120, step: 5, fmt: perS },
  { k: "lists", label: "Order lists", min: 0, max: 120, step: 5, fmt: perS },
  { k: "checkouts", label: "Checkouts", min: 0, max: 100, step: 5, fmt: perS },
  { k: "burst", label: "More traffic in the rush", min: 1, max: 3, step: 0.1, fmt: (v) => `× ${v.toFixed(1)}` },
  { k: "paymentSlowMs", label: "Payment: extra wait in the rush", min: 0, max: 5000, step: 100, fmt: fmtMs },
  { k: "dbRttMs", label: "Distance to the database", min: 0.5, max: 10, step: 0.5, fmt: (v) => `${v} ms` },
];
const CASES: readonly Slider[] = [
  { k: "soldOut", label: "Item is sold out (checked exception)", min: 0, max: 0.2, step: 0.01, fmt: asPct },
  { k: "declines", label: "Card declined (runtime exception)", min: 0, max: 0.2, step: 0.01, fmt: asPct },
  { k: "sale", label: "Checkouts that buy the sale items", min: 0, max: 0.8, step: 0.05, fmt: asPct },
  { k: "saleStock", label: "Stock of each sale item", min: 0, max: 600, step: 20, fmt: (v) => (v ? String(v) : "plenty") },
  { k: "catalogMb", label: "Memory for the product catalogue", min: 20, max: 300, step: 10, fmt: (v) => `${v} MB` },
];

function FaultsPanel({ snap, onFaults }: { snap: SpringSnapshot; onFaults: (f: Partial<Faults>) => void }) {
  const f = snap.faults;
  const sliders = (list: readonly Slider[]) => list.map((x) => <Range key={x.k} label={x.label} value={f[x.k]} min={x.min} max={x.max} step={x.step} format={x.fmt} onChange={(v) => onFaults({ [x.k]: v })} />);
  return (
    <div className={trace.faults}>
      <p className={styles.legend}>Challenges set these for you. In free play, change the load and see what gives first.</p>
      <p className={own.subHead}>Load · the rush is from 15 s to 35 s</p>
      <div className={trace.faultGrid}>{sliders(LOAD)}</div>
      <p className={own.subHead}>What customers do</p>
      <div className={trace.faultGrid}>
        {sliders(CASES)}
        <Toggle label="A second pod sells the same stock" on={f.secondPod} onChange={(v) => onFaults({ secondPod: v })} />
        <Toggle label="Old payment SDK (synchronized inside)" on={f.legacySdk} onChange={(v) => onFaults({ legacySdk: v })} />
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
            {x === "request" ? "This request" : x === "all" ? `All incidents (${snap.incidents.length})` : x === "faults" ? "Traffic" : "Log"}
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
  set: (patch: Partial<SpringConfig>) => void;
  preset: (p: "naive" | "safe") => void;
  openChallenges: () => void;
  startFirst: () => void;
}

function Inspector({ stage, focusKey, store, actions, error }: { stage: StageId | null; focusKey: keyof SpringConfig | null; store: Store; actions: Actions; error: string | null }) {
  const snap = useLabMetrics(store);
  const c = snap.config;
  const lock = (k: keyof SpringConfig) => (snap.locked.includes(k) ? "Fixed in this challenge" : undefined);
  const seg = <K extends keyof SpringConfig>(k: K, label: string, options: ReadonlyArray<Extract<SpringConfig[K], string | number>>, format: (v: Extract<SpringConfig[K], string | number>) => string, note: ReactNode) => (
    <Field label={label} locked={lock(k)} highlight={focusKey === k} note={note}>
      <SegControl label={label} options={options} value={c[k] as Extract<SpringConfig[K], string | number>} format={format} onChange={(v) => actions.set({ [k]: v } as Partial<SpringConfig>)} />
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
      case "web":
        return (
          <>
            {head("Tomcat threads", "Each request keeps one thread from start to end, also while it waits. The product page needs nothing else, so it shows when threads run out.")}
            {seg("threads", "Threads", [200, 800, "virtual"], (v) => (v === "virtual" ? "Virtual" : String(v)), <>200 is Tomcat’s default. Virtual: <code>spring.threads.virtual.enabled=true</code>, and then there’s no limit.</>)}
            {seg("jdk", "Java", [21, 25], (v) => `Java ${v}`, `Only matters for virtual threads. They run on ${CORES} carrier threads here, one per CPU core.`)}
          </>
        );
      case "proxy":
        return (
          <>
            {head("@Transactional", "Spring puts a proxy around your bean. The proxy opens a transaction before the method and commits or rolls back after it.")}
            {seg("txCall", "How the method is called", ["self", "proxy"], (v) => (v === "self" ? "this.reserve()" : "On another bean"), "Only calls that come in through the proxy are intercepted.")}
            {seg("rollback", "Rolls back on", ["runtime", "all"], (v) => (v === "runtime" ? "Runtime (default)" : "All exceptions"), "OutOfStockException is checked. PaymentDeclinedException is a runtime exception.")}
            {seg("txScope", "Payment call", ["whole", "short"], (v) => (v === "whole" ? "In the transaction" : "Between two"), "Between two: save the order as NEW, charge, then a second short transaction marks it PAID or CANCELLED.")}
            {seg("audit", "Audit row", ["requires-new", "same"], (v) => (v === "same" ? "Same transaction" : "REQUIRES_NEW"), "REQUIRES_NEW pauses the running transaction and opens another one, on another connection.")}
          </>
        );
      case "jpa":
        return (
          <>
            {head("JPA and Hibernate", `The order list shows ${PAGE_SIZE} orders with their items.`)}
            {seg("fetch", "Loading the items", ["lazy", "join"], (v) => (v === "lazy" ? "Lazy, one by one" : "JOIN FETCH"), "Lazy loading runs a query each time the code touches order.getItems().")}
            <Toggle label="Open session in view" on={c.osiv} onChange={(v) => actions.set({ osiv: v })} locked={lock("osiv")} highlight={focusKey === "osiv"} note={<>On by default (<code>spring.jpa.open-in-view</code>). Once a request has used the database, it keeps the connection until the response is sent.</>} />
          </>
        );
      case "pool":
        return (
          <>
            {head("Connection pool", "HikariCP keeps connections to the database open and lends them out. When all are out, a request waits, up to 30 s.")}
            {seg("pool", "Maximum size", [5, 10, 20, 100], String, `10 is the default. The database has ${DB_CORES} cores.`)}
          </>
        );
      case "db":
        return (
          <>
            {head("Database", `${DB_CORES} cores. An UPDATE locks its row until the transaction ends. After 1 s of waiting, the database looks for a deadlock and cancels one of the two.`)}
            {seg("stock", "Taking stock", ["read-write", "synchronized", "sql"], (v) => (v === "read-write" ? "Read, then write" : v === "synchronized" ? "synchronized" : "One UPDATE"), "One UPDATE: SET qty = qty - 1 WHERE id = ? AND qty > 0.")}
            {seg("lockOrder", "Order of the row locks", ["as-is", "sorted"], (v) => (v === "as-is" ? "As in the cart" : "Sorted by ID"), "Matters when two carts hold the same two items.")}
          </>
        );
      case "heap":
        return (
          <>
            {head("Memory", `The pod may use ${CONTAINER_MB} MB. The heap is only a part of it: thread stacks, metaspace, compiled code and buffers come on top.`)}
            {seg("heap", "Heap, as a share of the pod", [25, 50, 75, 100], (v) => `${v}%`, <>25% is what Java takes by itself. Set it with <code>-XX:MaxRAMPercentage</code>.</>)}
            {seg("cache", "Product cache", ["unbounded", "bounded"], (v) => (v === "unbounded" ? "static Map" : "Caffeine, max size"), "Every product page adds an entry.")}
          </>
        );
      case "payment":
        return (
          <>
            {head("Payment", "Another team’s service. A normal charge takes about 0.3 s. You can’t make it faster, only decide what you hold on to while you wait.")}
            <p className="note">
              Whether it’s called inside the transaction is set on the <b>@Transactional</b> card. Make it slower in the <b>Traffic</b> tab.
            </p>
          </>
        );
      default:
        return (
          <>
            <h3>How to use this lab</h3>
            <p className="note" style={{ marginTop: 0 }}>
              One Spring Boot service in one pod. You replay the same 60 seconds again and again, with the same customers, until your service survives them.
            </p>
            <ol className={styles.steps}>
              <li>
                <b>Pick an incident.</b> Press <em>Next incident</em>, or click a red second in the chart.
              </li>
              <li>
                <b>Read the red box,</b> then look at the two bars under it: what are all the threads and connections doing?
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
                Reset to the hurried version
              </button>
              <button type="button" className="btn" onClick={() => actions.preset("safe")}>
                Load a well-built service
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
export function SpringLab() {
  const { modelRef, rootRef, dotsSvgRef, structSnap, metricsStore, logs, paused, setPaused, sync, resetVisuals, onAnchorsMeasured } = useLabDriver<SpringSnapshot, Adapter>(() => new Adapter());
  const [stage, setStage] = useState<StageId | null>(null);
  const [focusKey, setFocusKey] = useState<keyof SpringConfig | null>(null);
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
  const open = useCallback((s: StageId | null, key: keyof SpringConfig | null = null) => {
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
  useChallengeHash(CHALLENGES, startChallenge);

  const ch = live.challenge;
  return (
    <LabFrame
      rootRef={rootRef}
      title="Spring Lab"
      addButtons={<ChallengesButton topic="spring-boot" completed={live.completed} total={CHALLENGES.length} onOpen={() => setSideTab("challenges")} />}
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
          challenges={<ChallengeList topic="spring-boot" challenges={CHALLENGES.map((c) => ({ ...c, goal: `${c.pattern}. ${c.goal}` }))} completed={live.completed} currentId={ch?.id ?? null} onStart={startChallenge} />}
        />
      }
    />
  );
}
