"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { CHALLENGES, LlmLab, type LlmSnapshot } from "@/engines/llmops/lab";
import { FIRST_WORD_LIMIT_S, FIXED_TOKENS, MODELS, REPLY_CAP, TOKEN_LIMIT, TOTAL_LIMIT_S, type Diagnosis, type Faults, type IncidentType, type Kind, type LlmConfig, type StageId, type Step } from "@/engines/llmops/sim";
import { EventLog, LabFrame, LabSidebar, SegControl } from "./shell/LabChrome";
import { Field, Range, Toggle } from "./shell/Controls";
import { IncidentPicker } from "./shell/IncidentPicker";
import { ByHandCard } from "./shell/ByHand";
import { useChallengeHash } from "./shell/labKeys";
import { useLabMetrics, type AnchorMap, type LabEvent, type LabFlow, type LabModel, type LogEntry, type MetricsStore } from "./shell/store";
import { useLabDriver } from "./shell/useLabDriver";
import shell from "./shell/lab.module.css";
import styles from "./shell/pipeline-lab.module.css";
import own from "./shell/trace-lab.module.css";

type Store = MetricsStore<LlmSnapshot>;
type Pick = number | "next" | "clean";

class Adapter implements LabModel<LlmSnapshot> {
  readonly lab = new LlmLab();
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
  { title: "Before the call · your service", stages: ["limits", "privacy", "answers", "prompt"] },
  { title: "The call · provider A", stages: ["model", "reply", "timeout", "retries"] },
  { title: "Around it · when it fails, and when it changes", stages: ["fallback", "format", "background", "release"] },
];

const STAGE_TITLE: Record<StageId, string> = {
  limits: "User limit",
  privacy: "Private data",
  answers: "Answer cache",
  prompt: "Prompt",
  model: "Model",
  reply: "Reply",
  timeout: "Time limit",
  retries: "Retries",
  fallback: "Provider B",
  format: "Form reader",
  background: "Night job",
  release: "Releases",
};

/** Lanes of a question's trace mapped to the board card they animate on. */
const LANE_ANCHOR: Record<string, string> = { user: "limits", service: "prompt", answers: "answers", a: "model", b: "fallback", app: "format" };

const KEY_STAGE: Record<keyof LlmConfig, StageId> = {
  userLimit: "limits",
  redact: "privacy",
  cache: "answers",
  cacheScope: "answers",
  prompt: "prompt",
  model: "model",
  version: "model",
  length: "reply",
  stream: "reply",
  timeout: "timeout",
  retry: "retries",
  fallback: "fallback",
  format: "format",
  check: "format",
  background: "background",
  gate: "release",
};

const TYPE_LABEL: Record<IncidentType, string> = {
  leak: "Someone else’s data",
  card: "Card number sent out",
  wrong: "Wrong answer",
  broken: "Broken form",
  "cut-off": "Cut off",
  failed: "No answer",
  slow: "Long wait",
};

const KIND_LABEL: Record<Kind, string> = { faq: "general", account: "about the account", hard: "hard", letter: "dispute letter" };

const SERVED: Record<LlmSnapshot["question"]["servedBy"], string> = { cache: "from the answer cache", small: "small model", large: "large model", backup: "provider B", nobody: "not answered" };

function stageSummary(id: StageId, c: LlmConfig): string {
  switch (id) {
    case "limits":
      return c.userLimit ? "10 calls a minute each" : "no limit";
    case "privacy":
      return c.redact ? "card numbers replaced" : "sent as typed";
    case "answers":
      return c.cache === "off" ? "off" : `${c.cache === "loose" ? "85%" : "95%"} alike · ${c.cacheScope === "public" ? "general only" : "every answer"}`;
    case "prompt":
      return c.prompt === "stable" ? "fixed text first" : "time and name first";
    case "model":
      return `${c.model} · ${c.version === "pinned" ? "pinned" : "“latest”"}`;
    case "reply":
      return `${c.stream ? "streamed" : "not streamed"} · ${c.length === "free" ? "any length" : c.length === "cap" ? `cut at ${REPLY_CAP}` : "kept short"}`;
    case "timeout":
      return c.timeout === "none" ? "none" : c.timeout === "total" ? `${TOTAL_LIMIT_S} s for the reply` : `${FIRST_WORD_LIMIT_S} s for the first word`;
    case "retries":
      return c.retry === "none" ? "none" : c.retry === "now" ? "3 times, at once" : "waits longer each time";
    case "fallback":
      return c.fallback === "none" ? "not connected" : c.fallback === "untested" ? "gets the prompt for A" : "own, tested prompt";
    case "format":
      return `${c.format === "schema" ? "schema" : "asks for JSON"} · ${c.check ? "values checked" : "unchecked"}`;
    case "background":
      return c.background === "live" ? "same limit as the chat" : "batch API";
    case "release":
      return { none: "straight to everybody", hand: "five tries by hand", canary: "10% of customers first", golden: "golden set first" }[c.gate];
  }
}

function stageOff(id: StageId, c: LlmConfig): boolean {
  switch (id) {
    case "limits":
      return !c.userLimit;
    case "privacy":
      return !c.redact;
    case "answers":
      return c.cache === "off";
    case "timeout":
      return c.timeout === "none";
    case "retries":
      return c.retry === "none";
    case "fallback":
      return c.fallback === "none";
    case "release":
      return c.gate === "none";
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
      <QuestionBar snap={snap} onPick={onPick} />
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

function QuestionBar({ snap, onPick }: { snap: LlmSnapshot; onPick: (id: Pick) => void }) {
  const q = snap.question;
  return <IncidentPicker noun="Question" plural="questions" id={q.id} problems={snap.problems} typeLabel={TYPE_LABEL} stageTitle={STAGE_TITLE} fine={`${KIND_LABEL[q.kind]} · answered`} cleanLabel="One that went well" onPick={onPick} />;
}

function DiagnosisCard({ snap, onFix, onPick }: { snap: LlmSnapshot; onFix: (d: Diagnosis) => void; onPick: (id: Pick) => void }) {
  const q = snap.question;
  const d = snap.diagnosis;
  const total = snap.incidents.length;
  if (!d) {
    return (
      <div className={`${styles.diag} ${styles.diagOk}`}>
        <span className={`${styles.pill} ${styles.vOk}`}>✓ Answered</span>
        <div className={styles.diagMain}>
          <b>
            “{q.text}” First words after {q.firstS.toFixed(1)} s, for {(q.cost * 100).toFixed(2)}¢.
          </b>
          <span className={styles.diagWhy}>{total ? `${total} of ${snap.metrics.questions} questions went wrong.` : `All ${snap.metrics.questions} questions went well.`}</span>
        </div>
        {total ? (
          <button type="button" className="btn" onClick={() => onPick("next")}>
            Show one that went wrong ›
          </button>
        ) : null}
      </div>
    );
  }
  const first = q.incidents[0];
  return (
    <div className={`${styles.diag} ${styles.diagBad}`}>
      <span className={`${styles.pill} ${styles.vBad}`}>{TYPE_LABEL[first.type]}</span>
      <div className={styles.diagMain}>
        <span className={styles.diagLine}>
          <b>{STAGE_TITLE[d.stage]}.</b> {d.problem}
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

function StageCard({ id, snap, count, selected, blamed, onSelect, arrow }: { id: StageId; snap: LlmSnapshot; count: number; selected: boolean; blamed: boolean; onSelect: (s: StageId) => void; arrow: boolean }) {
  const off = stageOff(id, snap.config);
  return (
    <div className={styles.cell}>
      <button
        type="button"
        data-anchor={id}
        className={`${styles.stage}${selected ? ` ${styles.stageSel}` : ""}${blamed ? ` ${styles.stageBad}` : ""}${off ? ` ${styles.stageOff}` : ""}`}
        onClick={() => onSelect(id)}
        aria-label={`${STAGE_TITLE[id]}${count ? `, ${count} incidents` : ""}${blamed ? ", where this question went wrong" : ""}`}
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

function Scorecard({ snap, onPick }: { snap: LlmSnapshot; onPick: (id: Pick) => void }) {
  const m = snap.metrics;
  const first = (t: IncidentType) => snap.incidents.find((i) => i.types.includes(t))?.id;
  const counts: Record<IncidentType, number> = { wrong: m.wrong, failed: m.failed, slow: m.slow, leak: m.leaks, card: m.cards, broken: m.broken, "cut-off": m.cutOffs };
  const priv = m.leaks + m.cards;
  const types = Object.keys(counts) as IncidentType[];
  return (
    <div className={styles.score}>
      <div className={styles.kpis}>
        <div className={styles.kpi}>
          <span>Right answers</span>
          <b className={m.rightPct >= 97 ? styles.okTxt : styles.badTxt}>{m.rightPct.toFixed(0)}%</b>
        </div>
        <div className={styles.kpi}>
          <span>No answer</span>
          <b className={m.failed ? styles.badTxt : styles.okTxt}>{m.failed}</b>
        </div>
        <div className={styles.kpi}>
          <span>Private data out</span>
          <b className={priv ? styles.badTxt : styles.okTxt}>{priv}</b>
        </div>
        <div className={styles.kpi}>
          <span>First words, 95%</span>
          <b className={m.p95First <= 3 ? styles.okTxt : styles.badTxt}>{m.p95First.toFixed(1)} s</b>
        </div>
        <div className={styles.kpi}>
          <span>Per 1,000 questions</span>
          <b>${m.costPer1000.toFixed(2)}</b>
          <small className={styles.kpiSub}>{m.promptCachedPct.toFixed(0)}% of input cached</small>
        </div>
      </div>
      <div className={styles.catsHead}>Out of {m.questions} questions. What went wrong: click one to see it happen</div>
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
const LANE_LABEL: Record<string, string> = { user: "Customer", service: "Service", answers: "Cache", a: "Provider A", b: "Provider B", app: "Form" };
const KIND_CLASS: Partial<Record<Step["kind"], string>> = { fail: own.tFail, fix: own.tFix, note: own.tNote, answer: own.tAnswer };

function Timeline({ steps }: { steps: Step[] }) {
  return (
    <ol className={own.timeline}>
      {steps.map((s, i) => (
        <li key={i} className={KIND_CLASS[s.kind] ?? ""}>
          <span className={own.tWho}>
            {LANE_LABEL[s.from] ?? s.from}
            {s.to !== s.from ? ` → ${LANE_LABEL[s.to] ?? s.to}` : ""}
          </span>
          <span className={own.tWhat}>
            {s.kind === "fail" ? "✕ " : s.kind === "fix" ? "✓ " : ""}
            {s.label}
          </span>
          <span className={own.tWhen}>{(s.t / 1000).toFixed(s.t < 10000 ? 2 : 1)} s</span>
        </li>
      ))}
    </ol>
  );
}

function ThisQuestion({ snap }: { snap: LlmSnapshot }) {
  const q = snap.question;
  return (
    <div className={styles.trace}>
      <div className={styles.traceHead}>
        <span className={styles.traceQ}>
          #{q.id + 1} “{q.text}”
        </span>
      </div>
      <p className={styles.legend}>
        {SERVED[q.servedBy]} · {q.servedBy === "nobody" ? `gave up after ${q.totalS.toFixed(1)} s` : `first words ${q.firstS.toFixed(1)} s, last ${q.totalS.toFixed(1)} s`}
        {q.tokensIn ? ` · ${q.tokensIn.toLocaleString("en-US")} tokens in (${q.tokensCached.toLocaleString("en-US")} cached), ${q.tokensOut.toLocaleString("en-US")} out` : ""} · {(q.cost * 100).toFixed(2)}¢. Red went wrong, green is a protection at work.
      </p>
      <Timeline steps={q.steps} />
    </div>
  );
}

function AllIncidents({ snap, onPick }: { snap: LlmSnapshot; onPick: (id: number) => void }) {
  return (
    <div className={styles.evalWrap}>
      <div className={styles.evalBar}>
        <span>
          {snap.incidents.length} of {snap.metrics.questions} questions went wrong · click one to replay it
        </span>
      </div>
      <table className={styles.evalTable}>
        <thead>
          <tr>
            <th>Question</th>
            <th>What happened</th>
          </tr>
        </thead>
        <tbody>
          {snap.incidents.map((i) => (
            <tr key={i.id} onClick={() => onPick(i.id)} className={snap.question.id === i.id ? styles.rowSel : ""}>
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
                Nothing went wrong.
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}

const FAULT_INFO: ReadonlyArray<{ k: keyof Faults; label: string; max: number }> = [
  { k: "spike", label: "Questions that arrive in one half minute", max: 0.5 },
  { k: "nightJob", label: "Night job (100% = 4,500 messages)", max: 1 },
  { k: "script", label: "One user’s script (100% = 5 calls a second)", max: 1 },
  { k: "errors", label: "Calls that fail once (5xx)", max: 0.2 },
  { k: "hangs", label: "Calls that never answer", max: 0.2 },
  { k: "outage", label: "Provider A down (100% = 5 minutes)", max: 1 },
  { k: "lookalikes", label: "Questions that look like another one", max: 0.6 },
  { k: "cards", label: "Messages with a card number", max: 0.5 },
  { k: "misreads", label: "Letters where the amount is misread", max: 0.5 },
  { k: "badRelease", label: "Answers a new prompt makes worse", max: 0.6 },
  { k: "silentUpgrade", label: "Answers a new model version makes worse", max: 0.6 },
];

function FaultsPanel({ snap, onFaults }: { snap: LlmSnapshot; onFaults: (f: Partial<Faults>) => void }) {
  return (
    <div className={own.faults}>
      <p className={styles.legend}>How often each thing goes wrong. Turn them up and see what holds.</p>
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
  const [tab, setTab] = useState<"question" | "all" | "faults" | "log">("question");
  return (
    <div className={styles.bottom}>
      <div className={styles.tabs} role="tablist" aria-label="Lab output">
        {(["question", "all", "faults", "log"] as const).map((x) => (
          <button key={x} type="button" role="tab" aria-selected={tab === x} onClick={() => setTab(x)}>
            {x === "question" ? "This question" : x === "all" ? `All that went wrong (${snap.incidents.length})` : x === "faults" ? "Faults" : "Log"}
          </button>
        ))}
      </div>
      <div className={styles.tabBody} role="tabpanel">
        {tab === "question" ? <ThisQuestion snap={snap} /> : null}
        {tab === "all" ? (
          <AllIncidents
            snap={snap}
            onPick={(id) => {
              onPick(id);
              setTab("question");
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
  set: (patch: Partial<LlmConfig>) => void;
  preset: (p: "naive" | "safe") => void;
}

const price = (m: "small" | "large") => `$${MODELS[m].inPerM} / $${MODELS[m].outPerM} per million tokens in / out`;

function Inspector({ stage, focusKey, store, actions, error }: { stage: StageId | null; focusKey: keyof LlmConfig | null; store: Store; actions: Actions; error: string | null }) {
  const snap = useLabMetrics(store);
  const c = snap.config;
  const lock = (k: keyof LlmConfig) => (snap.locked.includes(k) ? "Fixed in this challenge" : undefined);
  const hl = (k: keyof LlmConfig) => focusKey === k;
  const seg = <K extends keyof LlmConfig>(k: K, label: string, options: ReadonlyArray<LlmConfig[K] & (string | number)>, fmt: (v: LlmConfig[K] & (string | number)) => string, note?: ReactNode) => (
    <Field label={label} locked={lock(k)} note={note} highlight={hl(k)}>
      <SegControl label={label} options={options} value={c[k] as LlmConfig[K] & (string | number)} format={fmt} onChange={(v) => actions.set({ [k]: v } as Partial<LlmConfig>)} />
    </Field>
  );
  const tog = (k: keyof LlmConfig, label: string, note?: ReactNode) => (
    <Toggle label={label} on={Boolean(c[k])} onChange={(v) => actions.set({ [k]: v } as Partial<LlmConfig>)} locked={lock(k)} note={note} highlight={hl(k)} />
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
      case "limits":
        return (
          <>
            {head("User limit", "The provider’s limit is for all your customers together. Yours is for each of them.")}
            {tog("userLimit", "At most 10 calls a minute per user", "Nobody types that fast. A script does.")}
          </>
        );
      case "privacy":
        return (
          <>
            {head("Private data", "Whatever is in the prompt goes to another company, and into your traces.")}
            {tog("redact", "Replace card numbers in code", "13 to 19 digits with a valid check digit become [CARD_1], before the prompt is built.")}
          </>
        );
      case "answers":
        return (
          <>
            {head("Answer cache", "Return a stored answer when a new question is similar enough. No call, no cost.")}
            {seg("cache", "How alike must they be?", ["off", "loose", "strict"] as const, (v) => (v === "off" ? "Off" : v === "loose" ? "85%" : "95%"), "Lower means more hits, and more answers to a different question.")}
            {seg("cacheScope", "What may be stored", ["everything", "public"] as const, (v) => (v === "everything" ? "Every answer" : "General answers only"), "“What’s my balance?” is the same text from everybody.")}
          </>
        );
      case "prompt":
        return (
          <>
            {head("Prompt", `${FIXED_TOKENS.toLocaleString("en-US")} tokens of instructions and examples, the same every time, plus what changes.`)}
            {seg("prompt", "What comes first", ["mixed", "stable"] as const, (v) => (v === "mixed" ? "Time and name" : "Fixed text"), "The provider reuses a prompt from its first token up to the first difference. Cached tokens cost a tenth, and here they don’t count towards the limit.")}
          </>
        );
      case "model":
        return (
          <>
            {head("Model", "The small one is ten times cheaper and twice as fast. It gets one in three hard questions wrong.")}
            {seg("model", "Which model", ["small", "large", "router"] as const, (v) => (v === "small" ? "Small" : v === "large" ? "Large" : "Router"), `Small: ${price("small")}. Large: ${price("large")}. Router: hard questions to the large one, the rest to the small one.`)}
            {seg("version", "Which version", ["latest", "pinned"] as const, (v) => (v === "latest" ? "“latest”" : "Pinned"), "“latest” moves to a new version when the provider decides.")}
          </>
        );
      case "reply":
        return (
          <>
            {head("Reply", "Written one token after the other. Twice as long takes twice as long.")}
            {tog("stream", "Stream it", "Show each word as soon as it’s written.")}
            {seg("length", "How long", ["free", "cap", "short"] as const, (v) => (v === "free" ? "Any length" : v === "cap" ? `Cut at ${REPLY_CAP}` : "Ask for short"), "The model doesn’t know about the cut, so it stops in the middle of a sentence.")}
          </>
        );
      case "timeout":
        return (
          <>
            {head("Time limit", "Some calls never answer. After 60 seconds the connection breaks by itself.")}
            {seg("timeout", "Give up after", ["none", "total", "first"] as const, (v) => (v === "none" ? "Never" : v === "total" ? `${TOTAL_LIMIT_S} s in all` : `${FIRST_WORD_LIMIT_S} s of silence`), "A call that’s writing is healthy, however long it takes. This needs streaming: without it, everything is silence until the end.")}
          </>
        );
      case "retries":
        return (
          <>
            {head("Retries", `After a 429 or a 5xx. The limit is ${TOKEN_LIMIT.toLocaleString("en-US")} tokens a minute, and refills all the time.`)}
            {seg("retry", "Try again", ["none", "now", "backoff"] as const, (v) => (v === "none" ? "No" : v === "now" ? "At once" : "Wait longer each time"), "Waiting has a random part, so that not everybody comes back at the same moment.")}
          </>
        );
      case "fallback":
        return (
          <>
            {head("Provider B", "Takes over when provider A keeps failing. After a few failures in a row, A isn’t asked for a while.")}
            {seg("fallback", "Send it", ["none", "untested", "tested"] as const, (v) => (v === "none" ? "Nothing" : v === "untested" ? "The prompt for A" : "Its own, tested"), "B follows a prompt written for A differently. It still answers with 200.")}
          </>
        );
      case "format":
        return (
          <>
            {head("Form reader", "Reads a dispute letter and returns name, amount and date as JSON for your code.")}
            {seg("format", "Ask for JSON", ["text", "schema"] as const, (v) => (v === "text" ? "In the prompt" : "With a schema"), "With a schema the provider only allows tokens that fit it.")}
            {tog("check", "Compare the values with the letter", "In code. If the amount isn’t in the letter: ask again once, then a person.")}
          </>
        );
      case "background":
        return (
          <>
            {head("Night job", "Sorts old messages with the same model. Nobody is waiting for it.")}
            {seg("background", "Where it runs", ["live", "batch"] as const, (v) => (v === "live" ? "Next to the chat" : "Batch API"), "The batch API has its own limits, costs half, and answers within 24 hours.")}
          </>
        );
      case "release":
        return (
          <>
            {head("Releases", "At minute 5 somebody changes the prompt. Some answers get worse, and nobody knows it yet.")}
            {seg("gate", "Before everybody gets it", ["none", "hand", "canary", "golden"] as const, (v) => ({ none: "Nothing", hand: "5 tries", canary: "10% first", golden: "Golden set" })[v], "Golden set: 200 real questions with known answers, scored on every change.")}
          </>
        );
      default:
        return (
          <>
            <h3>How to use this lab</h3>
            <ol className={styles.steps}>
              <li>
                <b>Pick a problem.</b> Use the list at the top, or click one in the scorecard.
              </li>
              <li>
                <b>Read the red box,</b> and the question’s trace below: every call, second by second.
              </li>
              <li>
                <b>Press “Fix it here”.</b> The right setting lights up. Change it: the same ten minutes run again at once.
              </li>
              <li>
                <b>Check the scorecard:</b> right answers, waiting time and cost pull against each other.
              </li>
            </ol>
            <p className="note">
              {snap.incidents.length} of {snap.metrics.questions} questions go wrong right now.
            </p>
            <h4>Shortcuts</h4>
            <div className="btn-row">
              <button type="button" className="btn" onClick={() => actions.preset("naive")}>
                Reset to the first version
              </button>
              <button type="button" className="btn" onClick={() => actions.preset("safe")}>
                Switch every protection on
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
export function LlmServiceLab() {
  const { modelRef, rootRef, dotsSvgRef, structSnap, metricsStore, logs, paused, setPaused, sync, resetVisuals, onAnchorsMeasured } = useLabDriver<LlmSnapshot, Adapter>(() => new Adapter());
  const [stage, setStage] = useState<StageId | null>(null);
  const [focusKey, setFocusKey] = useState<keyof LlmConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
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
        let c = (s.question.id + 1) % s.metrics.questions;
        while (ids.has(c) && c !== s.question.id) c = (c + 1) % s.metrics.questions;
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
    setError(null);
  }, []);
  const fix = useCallback((d: Diagnosis) => {
    setStage(d.key ? KEY_STAGE[d.key] : d.stage);
    setFocusKey(d.key ?? null);
    setError(null);
  }, []);
  const startChallenge = (id: string) => {
    lab()?.startChallenge(id);
    setStage(null);
    setFocusKey(null);
    setError(null);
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
      title="LLM Service Lab"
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
      bottomName="trace"
      bottomHeight={190}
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
              topic="llm-production"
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
        />
      }
    />
  );
}
