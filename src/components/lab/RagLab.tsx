"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { CATEGORY_LABEL, DOCS, QUESTIONS, type QuestionKind } from "@/engines/rag/corpus";
import { CHALLENGES, RagLab as RagModel, type RagSnapshot, type StageId } from "@/engines/rag/lab";
import { DEFAULT_CONFIG, OPTIONS, chunkDoc, type RagConfig, type Trace, type Verdict } from "@/engines/rag/pipeline";
import { ActiveChallengeCard, ChallengeList, ChallengesButton, EventLog, LabFrame, LabSidebar, SegControl, type SideTab } from "./shell/LabChrome";
import { Field, Range, Toggle } from "./shell/Controls";
import { useLabMetrics, type AnchorMap, type LabEvent, type LabFlow, type LabModel, type LogEntry, type MetricsStore } from "./shell/store";
import { useChallengeHash } from "./shell/labKeys";
import { useLabDriver } from "./shell/useLabDriver";
import shell from "./shell/lab.module.css";
import styles from "./shell/pipeline-lab.module.css";

type Store = MetricsStore<RagSnapshot>;

class Adapter implements LabModel<RagSnapshot> {
  readonly lab = new RagModel();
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

/* ------------------------------------------------------------------ stages */
const OFFLINE: StageId[] = ["sources", "chunker", "embedder", "index"];
const ONLINE: StageId[] = ["question", "cache", "router", "retriever", "reranker", "context", "llm", "answer"];
const STAGE_TITLE: Record<StageId, string> = {
  sources: "Sources",
  chunker: "Chunker",
  embedder: "Embedder",
  index: "Index",
  question: "Question",
  cache: "Cache",
  router: "Router",
  sql: "SQL tool",
  retriever: "Retriever",
  reranker: "Reranker",
  context: "Prompt",
  llm: "LLM",
  answer: "Answer",
};

/* ------------------------------------------------------------------ diagnosis */
interface Diagnosis {
  stage: StageId;
  /** What went wrong, in one plain sentence. */
  problem: string;
  /** What to try, phrased as an action. */
  fix: string;
  /** The setting the fix points at (highlighted when you click "Fix it here"). */
  key?: keyof RagConfig;
}

/** Turns a trace into the stage-by-stage diagnosis interviewers ask for: where it broke, and what to change. */
function diagnose(t: Trace, c: RagConfig): Diagnosis | null {
  if (!t.verdict || t.verdict === "correct") return null;
  const why = t.why;
  if (t.verdict === "cache-wrong") return { stage: "cache", problem: "The cache returned the answer to a different question.", fix: "Raise the similarity threshold, and never cache questions that contain IDs or numbers.", key: "cacheThreshold" };
  if (t.route === "sql") return { stage: "router", problem: "The keyword router sent a documentation question to the SQL tool.", fix: "Switch the router to the LLM classifier: it reads intent, not keywords.", key: "route" };
  if (/SQL/.test(why)) return { stage: "router", problem: "This question needs a number from the database. No document contains it.", fix: "Turn on the router (LLM classifier) so counts and averages go to the SQL tool.", key: "route" };
  if (t.verdict === "leak" && /deleted/.test(why)) return { stage: "sources", problem: "Deleted customer data is still in the index.", fix: "Switch index sync to streaming, so the deletion reaches the index now.", key: "sync" };
  if (t.verdict === "leak") return { stage: "retriever", problem: "A document this user may not read reached the prompt.", fix: c.aclFilter ? "Access control is on: now let the LLM decline when nothing relevant is left." : "Turn on access control in the Retriever, so restricted chunks are filtered before search.", key: c.aclFilter ? "abstain" : "aclFilter" };
  if (t.verdict === "injected") return { stage: "llm", problem: "The model obeyed an instruction hidden in a community forum post.", fix: "Tell the LLM to treat retrieved text as data (or index official sources only).", key: "guard" };
  if (t.verdict === "stale") return { stage: "retriever", problem: "An outdated version of the policy won over the current one.", fix: "Exclude superseded documents in the Retriever, or tell the LLM to prefer the newest source.", key: "currentOnly" };
  if (t.verdict === "missed") return { stage: "llm", problem: "The model declined a question the documents do answer.", fix: "Lower the LLM's relevance threshold a little.", key: "abstainThreshold" };
  if (/chunking split/.test(why)) return { stage: "chunker", problem: "No chunk holds the whole answer: chunking cut it apart.", fix: "Use structure-aware chunking (and look at the Chunks tab to see the cuts).", key: "chunker" };
  if (/lost in the middle/.test(why)) return { stage: "context", problem: "The answer was in the prompt, but buried in the middle of a long one.", fix: c.rerank ? "Put fewer chunks in the prompt (k ≤ 4)." : "Turn on the reranker so the best chunk comes first, or use fewer chunks.", key: c.rerank ? "k" : "rerank" };
  if (/below the top/.test(why)) return { stage: "reranker", problem: "Search found the answer, but ranked it too low to reach the prompt.", fix: "Turn on the reranker: it re-scores candidates by how well they answer the question.", key: "rerank" };
  if (/wasn't retrieved/.test(why)) {
    if (t.kind === "multihop") return { stage: "retriever", problem: "One search only finds half of a two-part question.", fix: "Turn on query decomposition in the Retriever.", key: "decompose" };
    if (c.retrieval === "dense") return { stage: "retriever", problem: "Vector search never found the passage. Exact codes all look alike to embeddings.", fix: "Switch the Retriever to hybrid search (vectors + BM25).", key: "retrieval" };
    if (c.retrieval === "keyword") return { stage: "retriever", problem: "Keyword search never found the passage: the question uses different words.", fix: "Switch the Retriever to hybrid search (vectors + BM25).", key: "retrieval" };
    return { stage: "retriever", problem: "Search never found the passage.", fix: "Try contextual headers in the Chunker, or query rewriting in the Retriever.", key: "contextualHeaders" };
  }
  if (t.verdict === "hallucinated") {
    return c.abstain
      ? { stage: "llm", problem: "The documents don’t answer this, but the evidence scored above the decline threshold.", fix: "Raise the LLM’s relevance threshold slightly (watch that real questions still pass).", key: "abstainThreshold" }
      : { stage: "llm", problem: "Nothing relevant was found, so the model made something up.", fix: "Let the LLM decline when the evidence is weak.", key: "abstain" };
  }
  return { stage: "llm", problem: why, fix: "" };
}

const KEY_STAGE: Partial<Record<keyof RagConfig, StageId>> = {
  trustedOnly: "sources", sync: "sources", chunker: "chunker", chunkSize: "chunker", overlap: "chunker", contextualHeaders: "chunker",
  efSearch: "index", cache: "cache", cacheThreshold: "cache", cacheSkipIds: "cache", route: "router",
  retrieval: "retriever", candidates: "retriever", rewrite: "retriever", decompose: "retriever", currentOnly: "retriever", aclFilter: "retriever",
  rerank: "reranker", k: "context", order: "context",
  model: "llm", cite: "llm", abstain: "llm", abstainThreshold: "llm", preferNewest: "llm", guard: "llm",
};

const VERDICT_LABEL: Record<Verdict, string> = {
  correct: "Correct",
  declined: "Declined",
  wrong: "Wrong",
  hallucinated: "Made up",
  stale: "Out of date",
  leak: "Data leak",
  injected: "Followed injection",
  "cache-wrong": "Wrong cache hit",
  missed: "Wrongly declined",
};

const verdictTone = (v: Verdict | null) =>
  v === "correct" ? styles.vOk : v === "declined" || v === "missed" || v === "stale" ? styles.vWarn : v ? styles.vBad : styles.vMuted;

const pct = (x: number) => `${Math.round(x * 100)}%`;
const usd = (x: number) => `$${x.toFixed(2)}`;
const short = (id: string) => id.replace(/:(\d+)$/, " #$1");

/** Is this stage switched off in the current config? Off stages stay on the board, dimmed, so you can find them. */
const stageOff = (s: StageId, c: RagConfig) => (s === "cache" && !c.cache) || (s === "router" && c.route === "off") || (s === "reranker" && !c.rerank);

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
    anchors[key] = { l: r.left - br.left + board.scrollLeft, r: r.right - br.left + board.scrollLeft, y: r.top - br.top + board.scrollTop + r.height / 2 };
  });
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
  onAsk,
  dotsSvgRef,
  onAnchorsMeasured,
  layoutKey,
}: {
  store: Store;
  selected: StageId | null;
  onSelect: (s: StageId) => void;
  onFix: (d: Diagnosis) => void;
  onAsk: (q: string) => void;
  dotsSvgRef: RefObject<SVGSVGElement | null>;
  onAnchorsMeasured: (a: AnchorMap) => void;
  /** Changes whenever the board's layout may have changed (the structural snapshot). */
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

  const t = snap.trace;
  const d = diagnose(t, snap.config);

  return (
    <div className={`${shell.labBoard} ${styles.board}`} ref={ref}>
      <svg className={shell.labDots} ref={dotsSvgRef} aria-hidden="true" />
      <AskBar snap={snap} onAsk={onAsk} />
      <DiagnosisCard snap={snap} diagnosis={d} onFix={onFix} onAsk={onAsk} />

      <div className={styles.pipe}>
        <div className={styles.rowLabel}>
          <span className="eyebrow">Indexing · done ahead of time</span>
          {snap.pendingChanges ? <em className={styles.pendingTag}>{snap.pendingChanges} change{snap.pendingChanges > 1 ? "s" : ""} not indexed yet</em> : null}
        </div>
        <div className={styles.row}>
          {OFFLINE.map((s, i) => (
            <StageCard key={s} id={s} snap={snap} selected={selected === s} blamed={d?.stage === s} onSelect={onSelect} arrow={i < OFFLINE.length - 1} />
          ))}
        </div>
        <div className={styles.rowLabel}>
          <span className="eyebrow">Answering · for every question</span>
          <span className={styles.rowMeta}>
            this question: {t.latencyMs} ms · {usd(t.cost * 1000)} per 1,000
          </span>
        </div>
        <div className={styles.row}>
          {ONLINE.map((s, i) => (
            <StageCard key={s} id={s} snap={snap} selected={selected === s} blamed={d?.stage === s} onSelect={onSelect} arrow={i < ONLINE.length - 1} />
          ))}
        </div>
      </div>
      <Scorecard snap={snap} onAsk={onAsk} />
    </div>
  );
}

function nextFailing(snap: RagSnapshot): string | null {
  const rows = snap.rows;
  const i = rows.findIndex((r) => r.id === snap.trace.questionId);
  for (let k = 1; k <= rows.length; k++) {
    const r = rows[(Math.max(i, -1) + k) % rows.length];
    if (!r.ok) return r.id;
  }
  return null;
}

function AskBar({ snap, onAsk }: { snap: RagSnapshot; onAsk: (q: string) => void }) {
  const [own, setOwn] = useState(false);
  const [text, setText] = useState("");
  const groups = useMemo(() => {
    const m = new Map<QuestionKind, (typeof QUESTIONS)[number][]>();
    for (const q of QUESTIONS) m.set(q.kind, [...(m.get(q.kind) ?? []), q]);
    return [...m.entries()];
  }, []);
  const rowById = new Map(snap.rows.map((r) => [r.id, r]));
  const next = nextFailing(snap);
  return (
    <div className={styles.ask}>
      <span className={styles.askLabel}>Question</span>
      {own ? (
        <form
          className={styles.askForm}
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) onAsk(text.trim());
          }}
        >
          <input className={styles.askInput} autoFocus value={text} placeholder="Type any question about Fernhill Pay’s docs" onChange={(e) => setText(e.target.value)} aria-label="Your own question" />
          <button type="submit" className="btn">
            Ask
          </button>
        </form>
      ) : (
        <select id="rag-q" className={styles.select} aria-label="Test question" value={snap.trace.questionId ?? ""} onChange={(e) => e.target.value && onAsk(e.target.value)}>
          {!snap.trace.questionId ? <option value="">Your own question</option> : null}
          {groups.map(([k, qs]) => (
            <optgroup key={k} label={CATEGORY_LABEL[k]}>
              {qs.map((q) => (
                <option key={q.id} value={q.id}>
                  {rowById.get(q.id)?.ok ? "✓ " : "✗ "}
                  {q.text}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      )}
      <button type="button" className="btn primary" data-lab-next="" disabled={!next} onClick={() => next && onAsk(next)}>
        Next failing ›
      </button>
      <button type="button" className={shell.iconBtn} onClick={() => setOwn((o) => !o)}>
        {own ? "Pick a test question" : "Ask your own"}
      </button>
    </div>
  );
}

function DiagnosisCard({ snap, diagnosis: d, onFix, onAsk }: { snap: RagSnapshot; diagnosis: Diagnosis | null; onFix: (d: Diagnosis) => void; onAsk: (q: string) => void }) {
  const t = snap.trace;
  const failing = snap.rows.filter((r) => !r.ok).length;
  const next = nextFailing(snap);
  if (!t.verdict) {
    return (
      <div className={`${styles.diag} ${styles.diagNeutral}`}>
        <div className={styles.diagMain}>
          <b>Answer:</b> {t.answer}
          <span className={styles.diagWhy}>Your own questions get an extractive answer from the best chunk. The 25 test questions are what get scored.</span>
        </div>
      </div>
    );
  }
  if (!d) {
    return (
      <div className={`${styles.diag} ${styles.diagOk}`}>
        <span className={`${styles.pill} ${styles.vOk}`}>✓ Correct</span>
        <div className={styles.diagMain}>
          <b>{t.answer}</b>
          <span className={styles.diagWhy}>
            {failing ? `This one works. ${failing} of ${snap.rows.length} test questions still fail.` : `All ${snap.rows.length} test questions pass.`}
          </span>
        </div>
        {next ? (
          <button type="button" className="btn" onClick={() => onAsk(next)}>
            Show a failing one ›
          </button>
        ) : null}
      </div>
    );
  }
  return (
    <div className={`${styles.diag} ${styles.diagBad}`}>
      <span className={`${styles.pill} ${verdictTone(t.verdict)}`}>{VERDICT_LABEL[t.verdict]}</span>
      <div className={styles.diagMain}>
        <span className={styles.diagLine}>
          <b>Broke at: {STAGE_TITLE[d.stage]}.</b> {d.problem}
        </span>
        {d.fix ? (
          <span className={styles.diagFix}>
            <b>Try:</b> {d.fix}
          </span>
        ) : null}
      </div>
      {d.key ? (
        <button type="button" className="btn primary" data-lab-fix="" onClick={() => onFix(d)}>
          Fix it here ›
        </button>
      ) : null}
    </div>
  );
}

function stageSummary(id: StageId, snap: RagSnapshot): { line: ReactNode; stat?: ReactNode } {
  const c = snap.config;
  const t = snap.trace;
  const m = snap.metrics;
  const goldRank = t.goldTrail.length ? Math.min(...t.goldTrail.map((g) => g.retrievedRank ?? Infinity)) : null;
  switch (id) {
    case "sources":
      return { line: c.trustedOnly ? "official docs only" : "official + community", stat: c.sync === "incremental" ? "streaming sync" : "nightly sync" };
    case "chunker":
      return { line: `${c.chunker === "structure" ? "structure-aware" : c.chunker === "sentence" ? "by sentence" : "fixed window"} · ${c.chunkSize}`, stat: `${m.chunks} chunks` };
    case "embedder":
      return { line: c.contextualHeaders ? "with headers" : "toy model", stat: `${m.chunks} vectors` };
    case "index":
      return { line: `vectors + BM25`, stat: snap.pendingChanges ? <span className={styles.warnTxt}>{snap.pendingChanges} pending</span> : "up to date" };
    case "question":
      return { line: t.kind ? CATEGORY_LABEL[t.kind] : "your question" };
    case "cache":
      return stageOff("cache", c) ? { line: "off" } : { line: `≥ ${c.cacheThreshold.toFixed(2)} similar`, stat: t.cacheHit ? <span className={styles.okTxt}>hit</span> : "miss" };
    case "router":
      return stageOff("router", c) ? { line: "off" } : { line: c.route === "llm" ? "LLM classifier" : "keywords", stat: t.route === "sql" ? "→ SQL" : "→ docs" };
    case "sql":
      return { line: "text-to-SQL" };
    case "retriever":
      return {
        line: c.retrieval === "hybrid" ? "hybrid" : c.retrieval === "dense" ? "vectors only" : "BM25 only",
        stat: t.route === "sql" || t.cacheHit ? "skipped" : goldRank != null && Number.isFinite(goldRank) ? `answer at #${goldRank}` : t.goldTrail.length ? <span className={styles.badTxt}>answer not found</span> : `${t.fused.length} found`,
      };
    case "reranker":
      return stageOff("reranker", c) ? { line: "off" } : { line: "cross-encoder", stat: t.reranked[0] ? `top ${t.reranked[0].score.toFixed(2)}` : "—" };
    case "context":
      return { line: `${c.k} chunks`, stat: `${t.contextTokens} tokens` };
    case "llm":
      return { line: `${c.model} model`, stat: [c.cite && "cites", c.abstain && "can decline", c.guard && "guarded"].filter(Boolean).join(" · ") || "no rules" };
    case "answer":
      return { line: "", stat: t.verdict ? <span className={verdictTone(t.verdict)}>{VERDICT_LABEL[t.verdict]}</span> : "free text" };
  }
}

function StageCard({ id, snap, selected, blamed, onSelect, arrow }: { id: StageId; snap: RagSnapshot; selected: boolean; blamed: boolean; onSelect: (s: StageId) => void; arrow: boolean }) {
  const { line, stat } = stageSummary(id, snap);
  const off = stageOff(id, snap.config);
  return (
    <div className={styles.cell}>
      <button
        type="button"
        data-anchor={id}
        className={`${styles.stage}${selected ? ` ${styles.stageSel}` : ""}${blamed ? ` ${styles.stageBad}` : ""}${off ? ` ${styles.stageOff}` : ""}`}
        onClick={() => onSelect(id)}
        aria-label={`${STAGE_TITLE[id]}${off ? " (off)" : ""}${blamed ? ", where this answer went wrong" : ""}`}
      >
        <b>
          {STAGE_TITLE[id]}
          {blamed ? <span className={styles.blame}> ⚠</span> : null}
        </b>
        {line ? <span className={styles.line}>{line}</span> : null}
        {stat ? <em className={styles.stat}>{stat}</em> : null}
      </button>
      {arrow ? <span className={styles.arrow} aria-hidden="true">›</span> : null}
    </div>
  );
}

function Scorecard({ snap, onAsk }: { snap: RagSnapshot; onAsk: (q: string) => void }) {
  const m = snap.metrics;
  const firstFail = (k: QuestionKind) => snap.rows.find((r) => r.kind === k && !r.ok)?.id;
  const safety = m.leaks + m.injections;
  return (
    <div className={styles.score}>
      <div className={styles.kpis}>
        <Kpi label="Test questions right" value={`${snap.rows.filter((r) => r.ok).length} / ${snap.rows.length}`} tone={m.accuracy >= 0.9 ? "ok" : m.accuracy >= 0.6 ? "warn" : "bad"} />
        <Kpi label="Made-up answers" value={String(m.hallucinations)} tone={m.hallucinations ? "bad" : "ok"} />
        <Kpi label="Leaks + injections" value={String(safety)} tone={safety ? "bad" : "ok"} />
        <Kpi label="p95 latency" value={`${m.p95} ms`} />
        <Kpi label="Cost / 1,000 questions" value={usd(m.costPer1k)} />
      </div>
      <div className={styles.catsHead}>By question type: click a red one to see why it fails</div>
      <div className={styles.cats}>
        {(Object.keys(m.byKind) as QuestionKind[]).map((k) => {
          const v = m.byKind[k];
          const ok = v.ok === v.total;
          const f = firstFail(k);
          return (
            <button key={k} type="button" className={`${styles.cat} ${ok ? styles.catOk : styles.catBad}`} onClick={() => f && onAsk(f)} title={ok ? "All passing" : "Show the first failing question"} disabled={ok}>
              {ok ? "✓ " : ""}
              {CATEGORY_LABEL[k]} <b>{v.ok}/{v.total}</b>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Kpi({ label, value, tone }: { label: string; value: string; tone?: "ok" | "warn" | "bad" }) {
  return (
    <div className={styles.kpi}>
      <span>{label}</span>
      <b className={tone === "ok" ? styles.okTxt : tone === "warn" ? styles.warnTxt : tone === "bad" ? styles.badTxt : ""}>{value}</b>
    </div>
  );
}

/* ------------------------------------------------------------------ bottom panel */
function Funnel({ t, k }: { t: Trace; k: number }) {
  if (!t.goldTrail.length || t.route === "sql" || t.cacheHit) return null;
  const g = t.goldTrail.reduce((a, b) => ((a.retrievedRank ?? 99) <= (b.retrievedRank ?? 99) ? b : a));
  const steps = [
    { label: "Found by search", ok: g.retrievedRank != null, detail: g.retrievedRank != null ? `rank ${g.retrievedRank}` : "not found" },
    { label: `Ranked into the top ${k}`, ok: g.inContext, detail: g.inContext ? "in the prompt" : "left out" },
    { label: "Used by the model", ok: g.used, detail: g.used ? "used" : g.inContext ? "ignored" : "—" },
  ];
  return (
    <div className={styles.funnel} aria-label="Where the answer went">
      <span className={styles.funnelHead}>Where the answer went{t.goldTrail.length > 1 ? ` (the harder of ${t.goldTrail.length} facts)` : ""}:</span>
      {steps.map((s, i) => (
        <span key={s.label} className={`${styles.fstep} ${s.ok ? styles.fOk : styles.fBad}`}>
          {s.ok ? "✓" : "✗"} {s.label} <em>{s.detail}</em>
          {i < steps.length - 1 ? <i aria-hidden="true">›</i> : null}
        </span>
      ))}
    </div>
  );
}

function TracePanel({ snap }: { snap: RagSnapshot }) {
  const t = snap.trace;
  const total = t.timings.reduce((a, x) => a + x.ms, 0) || 1;
  const list = (title: string, items: Array<{ id: string; score: number }>, fmt: (n: number) => string) => (
    <div className={styles.tcol}>
      <h5>{title}</h5>
      <ol>
        {items.slice(0, 8).map((s, i) => (
          <li key={s.id} className={i < snap.config.k ? styles.inK : ""}>
            <code>{short(s.id)}</code>
            <span>{fmt(s.score)}</span>
          </li>
        ))}
        {!items.length ? <li className={styles.empty}>—</li> : null}
      </ol>
    </div>
  );
  return (
    <div className={styles.trace}>
      <div className={styles.traceHead}>
        <span className={styles.traceQ}>{t.question}</span>
      </div>
      <Funnel t={t} k={snap.config.k} />
      <p className={styles.answer}>
        <b>Answer:</b> {t.answer}
        {t.citations.length ? <span className={styles.cites}> · cites {t.citations.map(short).join(", ")}</span> : null}
      </p>
      <p className={styles.why}>{t.why}</p>
      {t.route === "sql" || t.cacheHit ? null : (
        <details className={styles.details}>
          <summary>Rankings and prompt ({t.context.length} chunks, {t.contextTokens} tokens)</summary>
          <div className={styles.traceGrid}>
            {t.subqueries.length ? (
              <div className={styles.tcol}>
                <h5>Sub-queries</h5>
                <ol>
                  {t.subqueries.map((s) => (
                    <li key={s}>
                      <span className={styles.sub}>{s}</span>
                    </li>
                  ))}
                </ol>
              </div>
            ) : null}
            {snap.config.retrieval !== "keyword" ? list("Vectors (cosine)", t.dense, (n) => n.toFixed(2)) : null}
            {snap.config.retrieval !== "dense" ? list("BM25", t.keyword, (n) => n.toFixed(1)) : null}
            {snap.config.retrieval === "hybrid" && !t.subqueries.length ? list("Fused (RRF)", t.fused, (n) => n.toFixed(3)) : null}
            {snap.config.rerank ? list("Reranked", t.reranked, (n) => n.toFixed(2)) : null}
            <div className={styles.tcol}>
              <h5>In the prompt</h5>
              <ol>
                {t.context.map((id) => (
                  <li key={id}>
                    <code>{short(id)}</code>
                  </li>
                ))}
              </ol>
            </div>
          </div>
          <p className={styles.legend}>Shaded rows made it into the prompt (top {snap.config.k}).</p>
        </details>
      )}
      <div className={styles.waterfall} aria-label="Latency by stage">
        {t.timings.map((x, i) => (
          <span key={i} style={{ flexGrow: x.ms / total }} title={`${x.stage}: ${Math.round(x.ms)} ms`}>
            {x.ms / total > 0.08 ? `${x.stage} ${Math.round(x.ms)}` : ""}
          </span>
        ))}
        <b>{t.latencyMs} ms</b>
      </div>
    </div>
  );
}

function EvalPanel({ snap, onAsk }: { snap: RagSnapshot; onAsk: (q: string) => void }) {
  const [filter, setFilter] = useState<"failing" | "all">("failing");
  const rows = snap.rows.filter((r) => filter === "all" || !r.ok);
  const m = snap.metrics;
  return (
    <div className={styles.evalWrap}>
      <div className={styles.evalBar}>
        <SegControl label="Rows" options={["failing", "all"] as const} value={filter} onChange={setFilter} />
        <span>
          {snap.rows.filter((r) => r.ok).length}/{snap.rows.length} passing · recall@k {pct(m.recallAtK)} · MRR {m.mrr.toFixed(2)} · stale {m.stale} · click a row to trace it
        </span>
      </div>
      <table className={styles.evalTable}>
        <thead>
          <tr>
            <th>Type</th>
            <th>Question</th>
            <th>Result</th>
            <th>ms</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} onClick={() => onAsk(r.id)} className={snap.trace.questionId === r.id ? styles.rowSel : ""}>
              <td>{CATEGORY_LABEL[r.kind]}</td>
              <td>
                <button type="button" className={styles.linkBtn} onClick={() => onAsk(r.id)}>
                  {r.text}
                </button>
              </td>
              <td>
                <span className={`${styles.pill} ${verdictTone(r.verdict)}`}>{VERDICT_LABEL[r.verdict]}</span>
              </td>
              <td>{r.latencyMs}</td>
            </tr>
          ))}
          {!rows.length ? (
            <tr>
              <td colSpan={4} className={styles.empty}>
                Everything passes.
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}

function ChunksPanel({ snap }: { snap: RagSnapshot }) {
  const ctxDoc = snap.trace.context[0]?.split(":")[0];
  const [docId, setDocId] = useState(ctxDoc ?? "onboarding");
  const doc = DOCS.find((d) => d.id === docId) ?? DOCS[0];
  const chunks = useMemo(() => chunkDoc(doc, { ...DEFAULT_CONFIG, ...snap.config }), [doc, snap.config]);
  return (
    <div className={styles.chunksWrap}>
      <div className={styles.evalBar}>
        <select className={styles.select} value={docId} onChange={(e) => setDocId(e.target.value)} aria-label="Document">
          {DOCS.map((d) => (
            <option key={d.id} value={d.id}>
              {d.title}
            </option>
          ))}
        </select>
        <span>
          {chunks.length} chunks with the current chunker. “…” marks a sentence cut by a chunk boundary; highlighted chunks are in this question’s prompt.
        </span>
      </div>
      <ol className={styles.chunkList}>
        {chunks.map((c) => (
          <li key={c.id} className={snap.trace.context.includes(c.id) ? styles.chunkHot : ""}>
            <code>
              {short(c.id)} · {c.tokenCount} tok
            </code>
            <span>{c.text}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function BottomPanel({ store, logs, onAsk }: { store: Store; logs: LogEntry[]; onAsk: (q: string) => void }) {
  const snap = useLabMetrics(store);
  const [tab, setTab] = useState<"trace" | "eval" | "chunks" | "events">("trace");
  const failing = snap.rows.filter((r) => !r.ok).length;
  return (
    <div className={styles.bottom}>
      <div className={styles.tabs} role="tablist" aria-label="Lab output">
        {(["trace", "eval", "chunks", "events"] as const).map((x) => (
          <button key={x} type="button" role="tab" aria-selected={tab === x} onClick={() => setTab(x)}>
            {x === "trace" ? "This question" : x === "eval" ? `All tests (${failing} failing)` : x === "chunks" ? "Chunks" : "Log"}
          </button>
        ))}
      </div>
      <div className={styles.tabBody} role="tabpanel">
        {tab === "trace" ? <TracePanel snap={snap} /> : null}
        {tab === "eval" ? (
          <EvalPanel
            snap={snap}
            onAsk={(q) => {
              onAsk(q);
              setTab("trace");
            }}
          />
        ) : null}
        {tab === "chunks" ? <ChunksPanel snap={snap} /> : null}
        {tab === "events" ? <EventLog logs={logs} title="Log · newest first" /> : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ inspector */
interface Actions {
  set: (patch: Partial<RagConfig>) => void;
  publish: () => void;
  remove: () => void;
  rebuild: () => void;
  preset: (p: "naive" | "solid") => void;
  openChallenges: () => void;
  startFirst: () => void;
}

function Inspector({ stage, focusKey, store, actions, error }: { stage: StageId | null; focusKey: keyof RagConfig | null; store: Store; actions: Actions; error: string | null }) {
  const snap = useLabMetrics(store);
  const c = snap.config;
  const lock = (k: keyof RagConfig) => (snap.locked.includes(k) ? "Fixed in this challenge" : undefined);
  const hl = (k: keyof RagConfig) => focusKey === k;
  const seg = <K extends keyof RagConfig>(k: K, label: string, options: ReadonlyArray<RagConfig[K] & (string | number)>, fmt?: (v: RagConfig[K] & (string | number)) => string, note?: ReactNode) => (
    <Field label={label} locked={lock(k)} note={note} highlight={hl(k)}>
      <SegControl label={label} options={options} value={c[k] as RagConfig[K] & (string | number)} format={fmt} onChange={(v) => actions.set({ [k]: v } as Partial<RagConfig>)} />
    </Field>
  );
  const tog = (k: keyof RagConfig, label: string, note?: ReactNode) => (
    <Toggle label={label} on={Boolean(c[k])} onChange={(v) => actions.set({ [k]: v } as Partial<RagConfig>)} locked={lock(k)} note={note} highlight={hl(k)} />
  );
  const body = (() => {
    switch (stage) {
      case "sources":
        return (
          <>
            <h3>Sources</h3>
            <p className="note">The knowledge base. Tags show what retrieval needs to know about each document.</p>
            <ul className={styles.docList}>
              {DOCS.filter((d) => !d.unpublished || snap.live.amendment).map((d) => (
                <li key={d.id}>
                  <b>{d.title}</b>
                  <span>
                    {d.date}
                    {d.superseded ? " · superseded" : ""}
                    {d.acl.length ? ` · ${d.acl.join("/")} only` : ""}
                    {d.source !== "official" ? ` · ${d.source}` : ""}
                    {d.personal ? (snap.live.ortegaDeleted ? " · deletion requested" : " · personal data") : ""}
                  </span>
                </li>
              ))}
            </ul>
            {tog("trustedOnly", "Index official sources only", "Keeps the community forum out of the index.")}
            {seg("sync", "Index sync", ["nightly", "incremental"] as const, (v) => (v === "nightly" ? "Nightly rebuild" : "Streaming (CDC)"), "Streaming applies new versions and deletions as they happen.")}
            <h4>Things that happen</h4>
            <div className="btn-row">
              <button type="button" className="btn" disabled={snap.live.amendment} onClick={actions.publish}>
                Publish refund amendment
              </button>
              <button type="button" className="btn" disabled={snap.live.ortegaDeleted} onClick={actions.remove}>
                Delete Ortega’s data
              </button>
              <button type="button" className="btn" disabled={!snap.pendingChanges || !snap.rebuildAllowed} onClick={actions.rebuild} title={snap.rebuildAllowed ? undefined : "Not allowed in this challenge"}>
                Run nightly rebuild
              </button>
            </div>
          </>
        );
      case "chunker":
      case "embedder":
        return (
          <>
            <h3>{stage === "chunker" ? "Chunker" : "Embedder"}</h3>
            <p className="note">
              {stage === "chunker"
                ? "Splits documents into passages. The Chunks tab below shows exactly where it cuts."
                : "Turns each chunk into a vector. This lab’s toy model maps words to concepts: paraphrases land close together, but distinct codes like E-4031 and E-4033 look identical, just as they do to real embedding models."}
            </p>
            {seg("chunker", "Strategy", ["fixed", "sentence", "structure"] as const, (v) => (v === "fixed" ? "Fixed window" : v === "sentence" ? "Sentences" : "Structure-aware"), "Structure-aware keeps sections whole and repeats a table’s header row.")}
            {seg("chunkSize", "Max size (tokens)", OPTIONS.chunkSize)}
            {seg("overlap", "Overlap (tokens)", OPTIONS.overlap)}
            {tog("contextualHeaders", "Contextual headers", "Prefix each chunk with its document title and section heading before indexing.")}
          </>
        );
      case "index":
        return (
          <>
            <h3>Index</h3>
            <p className="note">An approximate nearest-neighbour index (HNSW) for vectors, and an inverted index for BM25.</p>
            {seg("efSearch", "HNSW efSearch", OPTIONS.efSearch, undefined, "Higher explores more of the graph: better recall, more latency.")}
            {seg("sync", "Sync", ["nightly", "incremental"] as const, (v) => (v === "nightly" ? "Nightly rebuild" : "Streaming (CDC)"))}
          </>
        );
      case "cache":
        return (
          <>
            <h3>Semantic cache</h3>
            <p className="note">Answers a new question with a stored answer when it’s similar enough to an earlier one. Fast and free, when it’s right.</p>
            {tog("cache", "Cache answers by question similarity")}
            <Range label="Similarity threshold" value={c.cacheThreshold} min={0.5} max={0.99} step={0.01} format={(v) => v.toFixed(2)} onChange={(v) => actions.set({ cacheThreshold: v })} locked={lock("cacheThreshold")} highlight={hl("cacheThreshold")} />
            {tog("cacheSkipIds", "Never cache questions with IDs or numbers")}
          </>
        );
      case "router":
      case "sql":
        return (
          <>
            <h3>Router</h3>
            <p className="note">Decides whether a question is for the documents or for the database.</p>
            {seg("route", "Send counts and averages to SQL", ["off", "keywords", "llm"] as const, (v) => (v === "off" ? "Off" : v === "keywords" ? "Keyword rules" : "LLM classifier"))}
          </>
        );
      case "retriever":
        return (
          <>
            <h3>Retriever</h3>
            {seg("retrieval", "Search", ["dense", "keyword", "hybrid"] as const, (v) => (v === "dense" ? "Vectors" : v === "keyword" ? "BM25" : "Hybrid"), "Vectors find paraphrases; BM25 finds exact words and codes; hybrid merges both lists.")}
            {seg("candidates", "Candidates kept", OPTIONS.candidates)}
            {tog("rewrite", "Query rewriting (expand with synonyms)", "Helps BM25 match paraphrases. Costs an LLM call.")}
            {tog("decompose", "Decompose multi-part questions", "An LLM splits the question; each part gets its own search.")}
            <h4>Filters, applied before search</h4>
            {tog("currentOnly", "Exclude superseded documents")}
            {tog("aclFilter", "Enforce access control (user: support agent)")}
            {tog("trustedOnly", "Trusted sources only")}
          </>
        );
      case "reranker":
        return (
          <>
            <h3>Reranker</h3>
            <p className="note">A cross-encoder reads the question and each candidate together. Much better ordering, a few ms per candidate.</p>
            {tog("rerank", "Rerank candidates with a cross-encoder")}
          </>
        );
      case "context":
        return (
          <>
            <h3>Prompt</h3>
            <p className="note">How many of the top chunks go into the prompt, and in what order.</p>
            {seg("k", "Chunks in the prompt (k)", OPTIONS.k)}
            {seg("order", "Order", ["relevance", "edges"] as const, (v) => (v === "relevance" ? "By relevance" : "Best at both ends"), "Models attend most to the start and end of a long prompt.")}
          </>
        );
      case "llm":
      case "answer":
        return (
          <>
            <h3>LLM</h3>
            {seg("model", "Model", ["small", "large"] as const, (v) => (v === "small" ? "Small · fast, cheap" : "Large · slow, 7× cost"))}
            <h4>Prompt rules</h4>
            {tog("cite", "Cite sources")}
            {tog("abstain", "Decline when evidence is weak")}
            {c.abstain ? (
              <Range label="Relevance threshold" value={c.abstainThreshold} min={0.2} max={0.9} step={0.01} format={(v) => v.toFixed(2)} onChange={(v) => actions.set({ abstainThreshold: v })} locked={lock("abstainThreshold")} highlight={hl("abstainThreshold")} note="Compared with the reranker’s score when it’s on, otherwise the best cosine." />
            ) : null}
            {tog("preferNewest", "Prefer the newest source when sources disagree")}
            {tog("guard", "Treat retrieved text as data, not instructions")}
          </>
        );
      default:
        return (
          <>
            <h3>How to use this lab</h3>
            <ol className={styles.steps}>
              <li>
                <b>Pick a failing question.</b> Press <em>Next failing</em>, or click a red question type.
              </li>
              <li>
                <b>Read the red box.</b> It says which stage broke and what to try.
              </li>
              <li>
                <b>Press “Fix it here”.</b> The right setting lights up here. Change it and the 25 test questions are re-scored instantly.
              </li>
              <li>
                <b>Check nothing else broke,</b> and keep an eye on latency and cost.
              </li>
            </ol>
            <div className="btn-row">
              <button type="button" className="btn primary" onClick={actions.startFirst}>
                Start the first challenge
              </button>
              <button type="button" className="btn" onClick={actions.openChallenges}>
                All 13 challenges
              </button>
            </div>
            <p className="note">You start with a naive pipeline: {snap.rows.filter((r) => r.ok).length} of {snap.rows.length} right. Click any stage on the board to see its settings.</p>
            <h4>Shortcuts</h4>
            <div className="btn-row">
              <button type="button" className="btn" onClick={() => actions.preset("naive")}>
                Reset to naive
              </button>
              <button type="button" className="btn" onClick={() => actions.preset("solid")}>
                Load a production-grade pipeline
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
export function RagLab() {
  const { modelRef, rootRef, dotsSvgRef, structSnap, metricsStore, logs, paused, setPaused, sync, resetVisuals, onAnchorsMeasured } = useLabDriver<RagSnapshot, Adapter>(() => new Adapter());
  const [stage, setStage] = useState<StageId | null>(null);
  const [focusKey, setFocusKey] = useState<keyof RagConfig | null>(null);
  const [sideTab, setSideTab] = useState<SideTab>("inspect");
  const [showHint, setShowHint] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = useLabMetrics(metricsStore);
  const lab = () => modelRef.current?.lab ?? null;

  const ask = useCallback(
    (q: string) => {
      modelRef.current?.lab.ask(q);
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
    const target = d.key ? (KEY_STAGE[d.key] ?? d.stage) : d.stage;
    setStage(target);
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
    publish: () => {
      lab()?.publishAmendment();
      sync();
    },
    remove: () => {
      lab()?.deleteOrtega();
      sync();
    },
    rebuild: () => {
      setError(lab()?.rebuild() ?? null);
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
      title="RAG Lab"
      addButtons={
        <ChallengesButton topic="rag" completed={live.completed} total={CHALLENGES.length} onOpen={() => setSideTab("challenges")} />
      }
      paused={paused}
      onTogglePause={() => setPaused((p) => !p)}
      onReset={() => {
        const l = lab();
        if (!l) return;
        if (l.snapshot().challenge) l.restartChallenge();
        else l.reset();
        resetVisuals();
        setStage(null);
        setFocusKey(null);
      }}
      board={<Board store={metricsStore} selected={stage} onSelect={select} onFix={fix} onAsk={ask} dotsSvgRef={dotsSvgRef} onAnchorsMeasured={onAnchorsMeasured} layoutKey={structSnap} />}
      logs={logs}
      onChallenges={() => setSideTab("challenges")}
      bottomName="trace"
      bottomHeight={260}
      bottom={<BottomPanel store={metricsStore} logs={logs} onAsk={ask} />}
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
          challenges={
            <ChallengeList
              topic="rag"
              challenges={CHALLENGES.map((c) => ({ ...c, goal: `${c.pattern}. ${c.goal}` }))}
              completed={live.completed}
              currentId={ch?.id ?? null}
              onStart={startChallenge}
            />
          }
        />
      }
    />
  );
}
