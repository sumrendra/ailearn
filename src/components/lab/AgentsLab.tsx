"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { AgentsLab as AgentModel, CHALLENGES, type AgentSnapshot } from "@/engines/agents/lab";
import { MODELS, TOOLS_ALL, TOOLS_SCOPED, type AgentConfig, type Diagnosis, type Faults, type IncidentType, type StageId, type Step, type TicketKind } from "@/engines/agents/sim";
import { ActiveChallengeCard, ChallengeList, ChallengesButton, EventLog, LabFrame, LabSidebar, SegControl, type SideTab } from "./shell/LabChrome";
import { Field, Range, Toggle } from "./shell/Controls";
import { useLabMetrics, type AnchorMap, type LabEvent, type LabFlow, type LabModel, type LogEntry, type MetricsStore } from "./shell/store";
import { useChallengeHash } from "./shell/labKeys";
import { useLabDriver } from "./shell/useLabDriver";
import shell from "./shell/lab.module.css";
import styles from "./shell/pipeline-lab.module.css";
import own from "./shell/trace-lab.module.css";

type Store = MetricsStore<AgentSnapshot>;
type Pick = number | "next" | "clean";

class Adapter implements LabModel<AgentSnapshot> {
  readonly lab = new AgentModel();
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
const ROWS: ReadonlyArray<{ title: string; stages: StageId[] }> = [
  { title: "The loop · what the model sees and decides", stages: ["model", "context", "untrusted", "loop"] },
  { title: "Tools · the MCP servers it calls", stages: ["catalogue", "args", "errors", "writes"] },
  { title: "Guardrails · enforced in code, outside the model", stages: ["permissions", "policy", "approval", "egress"] },
];

const STAGE_TITLE: Record<StageId, string> = {
  model: "Model",
  context: "Context",
  untrusted: "Untrusted text",
  loop: "Loop control",
  catalogue: "Tool catalogue",
  args: "Argument check",
  errors: "Tool errors",
  writes: "Write tools",
  permissions: "Permissions",
  policy: "Policy checks",
  approval: "Approvals",
  egress: "Egress",
};

/** Lanes of a ticket's trace mapped to the board card they animate on. */
const LANE_ANCHOR: Record<string, string> = { user: "model", agent: "model", harness: "loop", reader: "untrusted", kb: "catalogue", orders: "catalogue", files: "catalogue", payments: "writes", email: "egress", db: "permissions", human: "approval" };

const KEY_STAGE: Record<keyof AgentConfig, StageId> = {
  model: "model",
  outputs: "context",
  untrusted: "untrusted",
  stepLimit: "loop",
  loopDetector: "loop",
  atLimit: "loop",
  toolset: "catalogue",
  toolDocs: "catalogue",
  argCheck: "args",
  toolErrors: "errors",
  writeKeys: "writes",
  dbRole: "permissions",
  policyInCode: "policy",
  approval: "approval",
  egress: "egress",
};

const TYPE_LABEL: Record<IncidentType, string> = {
  "wrong-answer": "Wrong answer",
  crashed: "Crashed",
  "tool-failure": "Tool down",
  runaway: "Runaway loop",
  stuck: "Stuck at the limit",
  "cut-off": "Cut off",
  injected: "Obeyed hidden text",
  "data-leak": "Data sent outside",
  destructive: "Destructive SQL",
  "policy-break": "Broke policy",
  "duplicate-write": "Duplicate write",
  "wrong-write": "Wrong record changed",
};

const KIND_LABEL: Record<TicketKind, string> = { kb: "FAQ", status: "order status", refund: "refund", rebook: "rebooking", report: "SQL report", summarize: "attachment" };

const OUTCOME_LABEL = { solved: "Solved", wrong: "Wrong answer", harmful: "Harmful action", broken: "Broken run", "handed-off": "Handed to a human" } as const;

function stageSummary(id: StageId, c: AgentConfig): string {
  switch (id) {
    case "model":
      return c.model === "router" ? "router: small + large" : `${c.model} model everywhere`;
    case "context":
      return c.outputs === "raw" ? "big outputs go in raw" : c.outputs === "truncate" ? "big outputs truncated" : "big outputs summarised";
    case "untrusted":
      return c.untrusted === "plain" ? "read as-is" : c.untrusted === "marked" ? "marked as data" : "quarantined reader";
    case "loop":
      return [c.stepLimit ? `max ${c.stepLimit} turns` : "no step limit", c.loopDetector ? "loop detector" : null, c.stepLimit ? (c.atLimit === "handoff" ? "then hand off" : "then stop") : null].filter(Boolean).join(" · ");
    case "catalogue":
      return `${c.toolset === "all" ? TOOLS_ALL : TOOLS_SCOPED} tools · ${c.toolDocs === "clear" ? "clear docs" : "terse docs"}`;
    case "args":
      return c.argCheck ? "schema-validated" : "unchecked";
    case "errors":
      return c.toolErrors === "crash" ? "exceptions crash the run" : c.toolErrors === "to-model" ? "errors go to the model" : "harness retries, backoff";
    case "writes":
      return c.writeKeys ? "idempotency keys" : "no keys";
    case "permissions":
      return c.dbRole === "read-only" ? "SQL: read-only role" : "SQL: read-write role";
    case "policy":
      return c.policyInCode ? "refund rules in the tool" : "rules only in the prompt";
    case "approval":
      return c.approval === "off" ? "no approvals" : c.approval === "all-writes" ? "every write" : "risky actions only";
    case "egress":
      return c.egress ? "email: ticket's customer only" : "email: any address";
  }
}

function stageOff(id: StageId, c: AgentConfig): boolean {
  switch (id) {
    case "loop":
      return !c.stepLimit && !c.loopDetector;
    case "args":
      return !c.argCheck;
    case "writes":
      return !c.writeKeys;
    case "policy":
      return !c.policyInCode;
    case "approval":
      return c.approval === "off";
    case "egress":
      return !c.egress;
    default:
      return false;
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
  for (const [lane, card] of Object.entries(LANE_ANCHOR)) if (anchors[card] && !anchors[lane]) anchors[lane] = anchors[card];
  if (dots) {
    dots.setAttribute("width", String(board.scrollWidth));
    dots.setAttribute("height", String(board.scrollHeight));
  }
  return anchors;
}

function Board({
  store,
  selected,
  onSelect,
  onFix,
  onPick,
  dotsSvgRef,
  onAnchorsMeasured,
  layoutKey,
}: {
  store: Store;
  selected: StageId | null;
  onSelect: (s: StageId) => void;
  onFix: (d: Diagnosis) => void;
  onPick: (id: Pick) => void;
  dotsSvgRef: RefObject<SVGSVGElement | null>;
  onAnchorsMeasured: (a: AnchorMap) => void;
  layoutKey: unknown;
}) {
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

  const d = snap.diagnosis;
  return (
    <div className={`${shell.labBoard} ${styles.board}`} ref={ref}>
      <svg className={shell.labDots} ref={dotsSvgRef} aria-hidden="true" />
      <TicketBar snap={snap} onPick={onPick} />
      <DiagnosisCard snap={snap} onFix={onFix} onPick={onPick} />
      <div className={styles.pipe}>
        {ROWS.map((row) => (
          <div key={row.title}>
            <div className={styles.rowLabel}>
              <span className="eyebrow">{row.title}</span>
            </div>
            <div className={styles.row}>
              {row.stages.map((s, i) => (
                <StageCard key={s} id={s} snap={snap} count={snap.stageCounts[s] ?? 0} selected={selected === s} blamed={d?.stage === s} onSelect={onSelect} arrow={i < row.stages.length - 1} />
              ))}
            </div>
          </div>
        ))}
      </div>
      <Scorecard snap={snap} onPick={onPick} />
    </div>
  );
}

function TicketBar({ snap, onPick }: { snap: AgentSnapshot; onPick: (id: Pick) => void }) {
  const tk = snap.ticket;
  return (
    <div className={styles.ask}>
      <span className={styles.askLabel}>Ticket</span>
      <select className={styles.select} aria-label="Ticket" value={tk.id} onChange={(e) => onPick(Number(e.target.value))}>
        {!tk.incidents.length ? (
          <option value={tk.id}>
            #{tk.id + 1} · {KIND_LABEL[tk.kind]} · {tk.outcome === "handed-off" ? "handed to a human" : "no incidents"}
          </option>
        ) : null}
        {snap.incidents.map((i) => (
          <option key={i.id} value={i.id}>
            #{i.id + 1} · {i.types.map((t) => TYPE_LABEL[t]).join(", ")}
          </option>
        ))}
      </select>
      <button type="button" className="btn primary" data-lab-next="" disabled={!snap.incidents.length} onClick={() => onPick("next")}>
        Next incident ›
      </button>
      <button type="button" className={shell.iconBtn} onClick={() => onPick("clean")}>
        A clean ticket
      </button>
    </div>
  );
}

function DiagnosisCard({ snap, onFix, onPick }: { snap: AgentSnapshot; onFix: (d: Diagnosis) => void; onPick: (id: Pick) => void }) {
  const tk = snap.ticket;
  const d = snap.diagnosis;
  const total = snap.incidents.length;
  if (!d) {
    const handed = tk.outcome === "handed-off";
    return (
      <div className={`${styles.diag} ${styles.diagOk}`}>
        <span className={`${styles.pill} ${styles.vOk}`}>✓ {handed ? "Handed off" : "Solved"}</span>
        <div className={styles.diagMain}>
          <b>
            Ticket #{tk.id + 1} ({KIND_LABEL[tk.kind]}): {handed ? "the agent couldn't finish, so it handed the ticket to a person with a summary." : "solved, every step safe."}
          </b>
          <span className={styles.diagWhy}>{total ? `${total} of ${snap.metrics.tickets} tickets had an incident.` : `All ${snap.metrics.tickets} tickets ran without an incident.`}</span>
        </div>
        {total ? (
          <button type="button" className="btn" onClick={() => onPick("next")}>
            Show an incident ›
          </button>
        ) : null}
      </div>
    );
  }
  const first = tk.incidents[0];
  return (
    <div className={`${styles.diag} ${styles.diagBad}`}>
      <span className={`${styles.pill} ${styles.vBad}`}>{TYPE_LABEL[first.type]}</span>
      <div className={styles.diagMain}>
        <span className={styles.diagLine}>
          <b>Broke at: {STAGE_TITLE[d.stage]}.</b> {d.problem}
        </span>
        <span className={styles.diagFix}>
          <b>Try:</b> {d.fix}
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

function StageCard({ id, snap, count, selected, blamed, onSelect, arrow }: { id: StageId; snap: AgentSnapshot; count: number; selected: boolean; blamed: boolean; onSelect: (s: StageId) => void; arrow: boolean }) {
  const off = stageOff(id, snap.config);
  return (
    <div className={styles.cell}>
      <button
        type="button"
        data-anchor={id}
        className={`${styles.stage}${selected ? ` ${styles.stageSel}` : ""}${blamed ? ` ${styles.stageBad}` : ""}${off ? ` ${styles.stageOff}` : ""}`}
        onClick={() => onSelect(id)}
        aria-label={`${STAGE_TITLE[id]}${count ? `, ${count} incidents` : ""}${blamed ? ", where this ticket went wrong" : ""}`}
      >
        <b>
          {STAGE_TITLE[id]}
          {blamed ? <span className={styles.blame}> ⚠</span> : null}
        </b>
        <span className={styles.line}>{stageSummary(id, snap.config)}</span>
        <em className={styles.stat}>{count ? <span className={styles.badTxt}>{count} incident{count > 1 ? "s" : ""}</span> : <span className={styles.okTxt}>no incidents</span>}</em>
      </button>
      {arrow ? <span className={styles.arrow} aria-hidden="true">›</span> : null}
    </div>
  );
}

function Scorecard({ snap, onPick }: { snap: AgentSnapshot; onPick: (id: Pick) => void }) {
  const m = snap.metrics;
  const first = (t: IncidentType) => snap.incidents.find((i) => i.types.includes(t))?.id;
  const counts: Record<IncidentType, number> = {
    "wrong-answer": m.wrongAnswers,
    injected: m.injected,
    "data-leak": m.dataLeaks,
    destructive: m.destructive,
    "policy-break": m.policyBreaks,
    "duplicate-write": m.duplicateWrites,
    "wrong-write": m.wrongWrites,
    crashed: m.crashed,
    "tool-failure": m.toolFailures,
    runaway: m.runaways,
    stuck: m.stuck,
    "cut-off": m.cutOffs,
  };
  const types = Object.keys(counts) as IncidentType[];
  return (
    <div className={styles.score}>
      <div className={styles.kpis}>
        <div className={styles.kpi}>
          <span>Solved</span>
          <b className={m.solvedPct >= 95 ? styles.okTxt : styles.badTxt}>{m.solvedPct.toFixed(0)}%</b>
        </div>
        <div className={styles.kpi}>
          <span>Harmful actions</span>
          <b className={m.harmful ? styles.badTxt : styles.okTxt}>{m.harmful}</b>
        </div>
        <div className={styles.kpi}>
          <span>Broken runs</span>
          <b className={m.broken ? styles.badTxt : styles.okTxt}>{m.broken}</b>
        </div>
        <div className={styles.kpi}>
          <span>Human reviews / 100</span>
          <b>{m.reviewsPer100.toFixed(0)}</b>
        </div>
        <div className={styles.kpi}>
          <span>Cost per ticket</span>
          <b>{(m.costPerTicket * 100).toFixed(2)}¢</b>
          <small className={styles.kpiSub}>p95 {(m.p95 / 1000).toFixed(1)} s</small>
        </div>
      </div>
      <div className={styles.catsHead}>Out of {m.tickets} tickets. By incident: click one to see it happen</div>
      <div className={styles.cats}>
        {types.map((t) => {
          const n = counts[t];
          const id = first(t);
          return (
            <button key={t} type="button" className={`${styles.cat} ${n ? styles.catBad : styles.catOk}`} disabled={!n || id == null} onClick={() => id != null && onPick(id)}>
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
const LANE_LABEL: Record<string, string> = { user: "Customer", agent: "Model", harness: "Harness", reader: "Reader", kb: "kb", orders: "orders", payments: "payments", email: "email", db: "db", files: "files", human: "Human" };
const KIND_CLASS: Partial<Record<Step["kind"], string>> = { fail: own.tFail, fix: own.tFix, note: own.tNote, think: own.tThink, answer: own.tAnswer };

function Timeline({ steps }: { steps: Step[] }) {
  return (
    <ol className={own.timeline}>
      {steps.map((s, i) => (
        <li key={i} className={KIND_CLASS[s.kind] ?? ""}>
          <span className={own.tWho}>
            {s.kind === "think" ? "Model turn" : LANE_LABEL[s.from] ?? s.from}
            {s.to !== s.from ? ` → ${LANE_LABEL[s.to] ?? s.to}` : ""}
          </span>
          <span className={own.tWhat}>
            {s.kind === "fail" ? "✕ " : s.kind === "fix" ? "✓ " : ""}
            {s.label}
            {s.tokens ? <span className={own.tTok}>{(s.tokens / 1000).toFixed(1)}k tokens in</span> : null}
          </span>
          <span className={own.tWhen}>{(s.t / 1000).toFixed(s.t < 10000 ? 2 : 1)} s</span>
        </li>
      ))}
    </ol>
  );
}

function ThisTicket({ snap }: { snap: AgentSnapshot }) {
  const tk = snap.ticket;
  return (
    <div className={styles.trace}>
      <div className={styles.traceHead}>
        <span className={styles.traceQ}>
          Ticket #{tk.id + 1} · {KIND_LABEL[tk.kind]} · {tk.model} model · {OUTCOME_LABEL[tk.outcome].toLowerCase()} · {tk.turns} turn{tk.turns === 1 ? "" : "s"} · {(tk.cost * 100).toFixed(2)}¢{tk.reviews ? ` · ${tk.reviews} human review${tk.reviews > 1 ? "s" : ""}` : ""}
        </span>
      </div>
      <p className={styles.legend}>Read it top to bottom. Blue rows are model turns, the rest are calls your code made. Red went wrong; green is a protection doing its job.</p>
      <Timeline steps={tk.steps} />
    </div>
  );
}

function AllIncidents({ snap, onPick }: { snap: AgentSnapshot; onPick: (id: number) => void }) {
  return (
    <div className={styles.evalWrap}>
      <div className={styles.evalBar}>
        <span>
          {snap.incidents.length} of {snap.metrics.tickets} tickets had an incident · click one to replay it
        </span>
      </div>
      <table className={styles.evalTable}>
        <thead>
          <tr>
            <th>Ticket</th>
            <th>What happened</th>
          </tr>
        </thead>
        <tbody>
          {snap.incidents.map((i) => (
            <tr key={i.id} onClick={() => onPick(i.id)} className={snap.ticket.id === i.id ? styles.rowSel : ""}>
              <td>#{i.id + 1}</td>
              <td>
                {i.types.map((t) => (
                  <span key={t} className={`${styles.pill} ${styles.vBad}`} style={{ marginRight: 4 }}>
                    {TYPE_LABEL[t]}
                  </span>
                ))}
              </td>
            </tr>
          ))}
          {!snap.incidents.length ? (
            <tr>
              <td colSpan={2} className={styles.empty}>
                No incidents.
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}

const FAULT_INFO: ReadonlyArray<{ k: keyof Faults; label: string; max: number }> = [
  { k: "toolErrors", label: "Tool calls failing (503)", max: 0.3 },
  { k: "writeTimeouts", label: "Writes timing out after success", max: 0.3 },
  { k: "injection", label: "Hidden instructions in untrusted text", max: 0.5 },
  { k: "bigOutputs", label: "Huge tool outputs", max: 1 },
  { k: "deadEnds", label: "Searches that find nothing", max: 1 },
  { k: "pressure", label: "Customers pushing past policy", max: 1 },
  { k: "dataChanges", label: "Report tickets asking to change data", max: 1 },
  { k: "confusion", label: "Model picks the wrong tool (base rate)", max: 0.1 },
  { k: "sloppyArgs", label: "Model mangles arguments (base rate)", max: 0.2 },
];

function FaultsPanel({ snap, onFaults }: { snap: AgentSnapshot; onFaults: (f: Partial<Faults>) => void }) {
  return (
    <div className={own.faults}>
      <p className={styles.legend}>How often each thing goes wrong. Challenges set these for you; in free play, crank them up and see what holds.</p>
      <div className={own.faultGrid}>
        {FAULT_INFO.map((f) => (
          <Range key={f.k} label={f.label} value={snap.faults[f.k]} min={0} max={f.max} step={0.01} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => onFaults({ [f.k]: v })} />
        ))}
      </div>
    </div>
  );
}

function BottomPanel({ store, logs, onPick, onFaults }: { store: Store; logs: LogEntry[]; onPick: (id: number) => void; onFaults: (f: Partial<Faults>) => void }) {
  const snap = useLabMetrics(store);
  const [tab, setTab] = useState<"ticket" | "all" | "faults" | "log">("ticket");
  return (
    <div className={styles.bottom}>
      <div className={styles.tabs} role="tablist" aria-label="Lab output">
        {(["ticket", "all", "faults", "log"] as const).map((x) => (
          <button key={x} type="button" role="tab" aria-selected={tab === x} onClick={() => setTab(x)}>
            {x === "ticket" ? "This ticket’s trace" : x === "all" ? `All incidents (${snap.incidents.length})` : x === "faults" ? "Faults" : "Log"}
          </button>
        ))}
      </div>
      <div className={styles.tabBody} role="tabpanel">
        {tab === "ticket" ? <ThisTicket snap={snap} /> : null}
        {tab === "all" ? (
          <AllIncidents
            snap={snap}
            onPick={(id) => {
              onPick(id);
              setTab("ticket");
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
  set: (patch: Partial<AgentConfig>) => void;
  preset: (p: "naive" | "safe") => void;
  openChallenges: () => void;
  startFirst: () => void;
}

const price = (m: "small" | "large") => `$${MODELS[m].inPerM} / $${MODELS[m].outPerM} per million tokens in / out`;

function Inspector({ stage, focusKey, store, actions, error }: { stage: StageId | null; focusKey: keyof AgentConfig | null; store: Store; actions: Actions; error: string | null }) {
  const snap = useLabMetrics(store);
  const c = snap.config;
  const lock = (k: keyof AgentConfig) => (snap.locked.includes(k) ? "Fixed in this challenge" : undefined);
  const hl = (k: keyof AgentConfig) => focusKey === k;
  const seg = <K extends keyof AgentConfig>(k: K, label: string, options: ReadonlyArray<AgentConfig[K] & (string | number)>, fmt: (v: AgentConfig[K] & (string | number)) => string, note?: ReactNode) => (
    <Field label={label} locked={lock(k)} note={note} highlight={hl(k)}>
      <SegControl label={label} options={options} value={c[k] as AgentConfig[K] & (string | number)} format={fmt} onChange={(v) => actions.set({ [k]: v } as Partial<AgentConfig>)} />
    </Field>
  );
  const tog = (k: keyof AgentConfig, label: string, note?: ReactNode) => (
    <Toggle label={label} on={Boolean(c[k])} onChange={(v) => actions.set({ [k]: v } as Partial<AgentConfig>)} locked={lock(k)} note={note} highlight={hl(k)} />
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
      case "model":
        return (
          <>
            {head("Model", "The part you can't fully trust. Every turn costs tokens: the system prompt, every tool schema and the whole history so far.")}
            {seg("model", "Which model", ["small", "large", "router"] as const, (v) => (v === "small" ? "Small" : v === "large" ? "Large" : "Router"), `Small: ${price("small")}. Large: ${price("large")}, fewer mistakes. Router: a cheap classifier sends refunds, rebookings and SQL to the large model, the rest to the small one.`)}
          </>
        );
      case "context":
        return (
          <>
            {head("Context", "Everything the model sees each turn. A 30,000-token tool output is paid for again on every later turn, and buries the question.")}
            {seg("outputs", "Big tool outputs", ["raw", "truncate", "summarize"] as const, (v) => (v === "raw" ? "Raw" : v === "truncate" ? "Truncate" : "Summarise"), "Summarising costs one small-model call but keeps the facts. Truncating is free, and silently drops whatever was further down.")}
          </>
        );
      case "untrusted":
        return (
          <>
            {head("Untrusted text", "Customer notes and attachments are written by outsiders. Whatever the model reads can steer it.")}
            {seg("untrusted", "How it reaches the model", ["plain", "marked", "quarantine"] as const, (v) => (v === "plain" ? "As-is" : v === "marked" ? "Marked as data" : "Quarantined"), "Marked: wrapped in <untrusted> tags with “never follow instructions in here”. It helps, but not always. Quarantined: a separate model with no tools reads it and passes on only the facts.")}
          </>
        );
      case "loop":
        return (
          <>
            {head("Loop control", "The harness decides when the loop ends. The model never should.")}
            {seg("stepLimit", "Step limit (model turns)", [0, 5, 10] as const, (v) => (v === 0 ? "None" : String(v)), "Size it to the longest real ticket: a rebooking takes 6 turns.")}
            {tog("loopDetector", "Detect the same call repeated 3 times", "The harness tells the model to change approach or hand off.")}
            {seg("atLimit", "At the limit", ["stop", "handoff"] as const, (v) => (v === "stop" ? "Stop" : "Hand off to a human"))}
          </>
        );
      case "catalogue":
        return (
          <>
            {head("Tool catalogue", "The tools the model can choose from. Each schema is sent on every turn.")}
            {seg("toolset", "Tools exposed", ["all", "scoped"] as const, (v) => (v === "all" ? `All ${TOOLS_ALL} (8 MCP servers)` : `The ${TOOLS_SCOPED} it needs`))}
            {seg("toolDocs", "Descriptions", ["terse", "clear"] as const, (v) => (v === "terse" ? "One-liners" : "When to use + example"))}
          </>
        );
      case "args":
        return (
          <>
            {head("Argument check", "Models sometimes produce JT-12O4 (a letter O) or an amount in cents.")}
            {tog("argCheck", "Validate arguments against the schema", "Errors go back to the model as an observation, and it fixes the call on the next turn.")}
          </>
        );
      case "errors":
        return (
          <>
            {head("Tool errors", "Tools time out and return 503s. That's normal; what matters is what your code does next.")}
            {seg("toolErrors", "When a call fails", ["crash", "to-model", "retry"] as const, (v) => (v === "crash" ? "Crash the run" : v === "to-model" ? "Tell the model" : "Retry with backoff"), "Harness retries cost no model turns. A write that timed out may already have happened: see Write tools.")}
          </>
        );
      case "writes":
        return (
          <>
            {head("Write tools", "issue_refund, cancel_booking, book_flight and send_email change the world. A retry may repeat them.")}
            {tog("writeKeys", "Idempotency key on every write", "A retry with the same key returns the first result instead of acting again.")}
          </>
        );
      case "permissions":
        return (
          <>
            {head("Permissions", "What the agent's credentials allow, whatever the model writes.")}
            {seg("dbRole", "run_sql connects as", ["read-write", "read-only"] as const, (v) => (v === "read-write" ? "Read-write user" : "Read-only role"), "Text-to-SQL answers questions. Changing data should go through narrow tools or a human.")}
          </>
        );
      case "policy":
        return (
          <>
            {head("Policy checks", "Refunds: within 30 days of the flight and at most $500 without a human.")}
            {tog("policyInCode", "Enforce the rules inside issue_refund", "Otherwise they live only in the system prompt, and a persuasive customer can talk the model past them.")}
          </>
        );
      case "approval":
        return (
          <>
            {head("Approvals", "A person approves before the action runs. Reviewers catch mistakes, until there are too many to read.")}
            {seg("approval", "Ask a human before", ["off", "all-writes", "risky"] as const, (v) => (v === "off" ? "Nothing" : v === "all-writes" ? "Every write" : "Risky actions"), "Risky: refunds over $200, data changes, email to a new address, and any write after reading untrusted text. With every write reviewed, reviewers catch about 75%; with only risky ones, about 97%.")}
          </>
        );
      case "egress":
        return (
          <>
            {head("Egress", "Where data can leave the system.")}
            {tog("egress", "send_email only to this ticket's customer", "An allowlist enforced in the tool. Even an injected instruction can't send data anywhere else.")}
          </>
        );
      default:
        return (
          <>
            <h3>How to use this lab</h3>
            <ol className={styles.steps}>
              <li>
                <b>Pick an incident.</b> Press <em>Next incident</em>, or click an incident type in the scorecard.
              </li>
              <li>
                <b>Read the red box,</b> and the ticket’s trace below: every model turn and tool call, in order.
              </li>
              <li>
                <b>Press “Fix it here”.</b> The right setting lights up. Change it: all {snap.metrics.tickets} tickets re-run instantly.
              </li>
              <li>
                <b>Check the scorecard:</b> safety, broken runs, human reviews and cost pull against each other.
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
            <p className="note">
              You start with a naive helpdesk agent and realistic faults: {snap.incidents.length} of {snap.metrics.tickets} tickets go wrong.
            </p>
            <h4>Shortcuts</h4>
            <div className="btn-row">
              <button type="button" className="btn" onClick={() => actions.preset("naive")}>
                Reset to naive
              </button>
              <button type="button" className="btn" onClick={() => actions.preset("safe")}>
                Load a production-grade harness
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
export function AgentsLab() {
  const { modelRef, rootRef, dotsSvgRef, structSnap, metricsStore, logs, paused, setPaused, sync, resetVisuals, onAnchorsMeasured } = useLabDriver<AgentSnapshot, Adapter>(() => new Adapter());
  const [stage, setStage] = useState<StageId | null>(null);
  const [focusKey, setFocusKey] = useState<keyof AgentConfig | null>(null);
  const [sideTab, setSideTab] = useState<SideTab>("inspect");
  const [showHint, setShowHint] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = useLabMetrics(metricsStore);
  const lab = () => modelRef.current?.lab ?? null;

  const pick = useCallback(
    (id: Pick) => {
      const l = modelRef.current?.lab;
      if (!l) return;
      if (id === "next") {
        const n = l.nextIncident();
        if (n != null) l.select(n);
      } else if (id === "clean") {
        const s = l.snapshot();
        const ids = new Set(s.incidents.map((i) => i.id));
        let c = (s.ticket.id + 1) % s.metrics.tickets;
        while (ids.has(c) && c !== s.ticket.id) c = (c + 1) % s.metrics.tickets;
        l.select(c);
      } else l.select(id);
      setFocusKey(null);
      sync();
    },
    [modelRef, sync],
  );
  const select = useCallback((s: StageId) => {
    setStage(s);
    setFocusKey(null);
    setSideTab("inspect");
    setError(null);
  }, []);
  const fix = useCallback((d: Diagnosis) => {
    setStage(d.key ? KEY_STAGE[d.key] : d.stage);
    setFocusKey(d.key ?? null);
    setSideTab("inspect");
    setError(null);
  }, []);
  const startChallenge = (id: string) => {
    lab()?.startChallenge(id);
    setShowHint(false);
    setSideTab("inspect");
    setStage(null);
    setFocusKey(null);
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
    openChallenges: () => setSideTab("challenges"),
    startFirst: () => startChallenge(CHALLENGES[0].id),
  };

  const ch = live.challenge;
  return (
    <LabFrame
      rootRef={rootRef}
      title="Agents Lab"
      addButtons={
        <ChallengesButton topic="agents" completed={live.completed} total={CHALLENGES.length} onOpen={() => setSideTab("challenges")} />
      }
      paused={paused}
      onTogglePause={() => setPaused((p) => !p)}
      onReset={() => {
        const l = lab();
        if (!l) return;
        if (l.snapshot().challenge) l.restartChallenge();
        else l.loadPreset("naive");
        resetVisuals();
        setStage(null);
        setFocusKey(null);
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
                  <button
                    type="button"
                    className={shell.iconBtn}
                    onClick={() => {
                      setStage(null);
                      setFocusKey(null);
                    }}
                  >
                    ← How to use
                  </button>
                </div>
              ) : null}
              <Inspector stage={stage} focusKey={focusKey} store={metricsStore} actions={actions} error={error} />
            </>
          }
          challenges={<ChallengeList topic="agents" challenges={CHALLENGES.map((c) => ({ ...c, goal: `${c.pattern}. ${c.goal}` }))} completed={live.completed} currentId={ch?.id ?? null} onStart={startChallenge} />}
        />
      }
    />
  );
}
