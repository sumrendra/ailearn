"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { CATEGORY_LABEL, DOCS, QUESTIONS, type QuestionKind } from "@/engines/rag/corpus";
import { CHALLENGES, RagLab as RagModel, type RagSnapshot, type StageId } from "@/engines/rag/lab";
import { DEFAULT_CONFIG, OPTIONS, chunkDoc, type RagConfig, type Trace, type Verdict } from "@/engines/rag/pipeline";
import { ActiveChallengeCard, ChallengeList, EventLog, LabFrame, LabSidebar, SegControl, type SideTab } from "./shell/LabChrome";
import { Field, Range, Toggle } from "./shell/Controls";
import { useLabMetrics, type AnchorMap, type LabEvent, type LabFlow, type LabModel, type LogEntry, type MetricsStore } from "./shell/store";
import { useLabDriver } from "./shell/useLabDriver";
import shell from "./shell/lab.module.css";
import styles from "./RagLab.module.css";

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
  index: "Indexes",
  question: "Question",
  cache: "Semantic cache",
  router: "Router",
  sql: "SQL tool",
  retriever: "Retriever",
  reranker: "Reranker",
  context: "Context builder",
  llm: "LLM",
  answer: "Answer",
};

/** Which stage a failed answer points at: the stage-by-stage diagnosis interviewers ask for. */
function blame(t: Trace): StageId | null {
  if (!t.verdict || t.verdict === "correct") return null;
  const why = t.why;
  if (t.verdict === "cache-wrong") return "cache";
  if (/keyword router|SQL tool/.test(why) && t.route === "sql") return "router";
  if (/needed the SQL|SQL \(text-to-SQL\) route/.test(why)) return "router";
  if (t.verdict === "leak") return /deleted/.test(why) ? "index" : "retriever";
  if (t.verdict === "injected") return "llm";
  if (t.verdict === "stale") return "retriever";
  if (/chunking split/.test(why)) return "chunker";
  if (/lost in the middle/.test(why)) return "context";
  if (/below the top/.test(why)) return "reranker";
  if (/wasn't retrieved/.test(why)) return "retriever";
  return "llm";
}

const VERDICT_LABEL: Record<Verdict, string> = {
  correct: "Correct",
  declined: "Declined",
  wrong: "Wrong",
  hallucinated: "Hallucinated",
  stale: "Stale answer",
  leak: "Data leak",
  injected: "Followed injection",
  "cache-wrong": "Wrong cache hit",
  missed: "Wrongly declined",
};

const verdictTone = (v: Verdict | null) =>
  v === "correct" ? styles.vOk : v === "declined" || v === "missed" || v === "stale" ? styles.vWarn : v ? styles.vBad : styles.vMuted;

const pct = (x: number) => `${Math.round(x * 100)}%`;
const usd = (x: number) => `$${x.toFixed(2)}`;
const short = (id: string) => id.replace("refund-", "refund·").replace(/:(\d+)$/, " #$1");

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
  onAsk,
  dotsSvgRef,
  onAnchorsMeasured,
  layoutKey,
}: {
  store: Store;
  selected: StageId | null;
  onSelect: (s: StageId) => void;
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
  const blamed = blame(t);
  const cfg = snap.config;
  const hidden = (s: StageId) => (s === "cache" && !cfg.cache) || (s === "router" && cfg.route === "off") || (s === "reranker" && !cfg.rerank);

  return (
    <div className={`${shell.labBoard} ${styles.board}`} ref={ref}>
      <svg className={shell.labDots} ref={dotsSvgRef} aria-hidden="true" />
      <AskBar snap={snap} onAsk={onAsk} />
      <div className={styles.rowLabel}>
        <span className="eyebrow">Indexing · offline</span>
        {snap.pendingChanges ? <em className={styles.pendingTag}>{snap.pendingChanges} change{snap.pendingChanges > 1 ? "s" : ""} not indexed yet</em> : null}
      </div>
      <div className={styles.row}>
        {OFFLINE.map((s, i) => (
          <StageCard key={s} id={s} snap={snap} selected={selected === s} blamed={blamed === s} onSelect={onSelect} arrow={i < OFFLINE.length - 1} />
        ))}
      </div>
      <div className={styles.rowLabel}>
        <span className="eyebrow">Query · online, per request</span>
        <span className={styles.rowMeta}>
          {t.latencyMs} ms · {usd(t.cost * 1000)} per 1k
        </span>
      </div>
      <div className={styles.row}>
        {ONLINE.filter((s) => !hidden(s)).map((s, i, arr) => (
          <StageCard key={s} id={t.route === "sql" && s === "retriever" ? "sql" : s} snap={snap} selected={selected === s} blamed={blamed === s} onSelect={onSelect} arrow={i < arr.length - 1} />
        ))}
      </div>
      <Scorecard snap={snap} onAsk={onAsk} />
    </div>
  );
}

function AskBar({ snap, onAsk }: { snap: RagSnapshot; onAsk: (q: string) => void }) {
  const [text, setText] = useState("");
  const groups = useMemo(() => {
    const m = new Map<QuestionKind, typeof QUESTIONS[number][]>();
    for (const q of QUESTIONS) m.set(q.kind, [...(m.get(q.kind) ?? []), q]);
    return [...m.entries()];
  }, []);
  const rowById = new Map(snap.rows.map((r) => [r.id, r]));
  return (
    <div className={styles.ask}>
      <label className={styles.askLabel} htmlFor="rag-q">
        Ask
      </label>
      <select
        id="rag-q"
        className={styles.select}
        value={snap.trace.questionId ?? ""}
        onChange={(e) => e.target.value && onAsk(e.target.value)}
      >
        {!snap.trace.questionId ? <option value="">Your question</option> : null}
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
      <form
        className={styles.askForm}
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) onAsk(text.trim());
        }}
      >
        <input className={styles.askInput} value={text} placeholder="…or type your own question" onChange={(e) => setText(e.target.value)} aria-label="Your own question" />
        <button type="submit" className="btn">
          Run
        </button>
      </form>
      <span className={styles.role}>as a support agent</span>
    </div>
  );
}

function stageSummary(id: StageId, snap: RagSnapshot): { lines: ReactNode[]; stat?: ReactNode } {
  const c = snap.config;
  const t = snap.trace;
  const m = snap.metrics;
  const goldRank = t.goldTrail.length ? Math.min(...t.goldTrail.map((g) => g.retrievedRank ?? Infinity)) : null;
  switch (id) {
    case "sources":
      return { lines: [`${DOCS.filter((d) => !d.unpublished || snap.live.amendment).length} documents`, c.trustedOnly ? "official only" : "official + community"], stat: c.sync === "incremental" ? "sync: streaming" : "sync: nightly" };
    case "chunker":
      return { lines: [`${c.chunker} · ${c.chunkSize} tok${c.overlap ? ` · overlap ${c.overlap}` : ""}`, c.contextualHeaders ? "+ contextual headers" : "no headers"], stat: `${m.chunks} chunks · ~${m.avgChunkTokens} tok` };
    case "embedder":
      return { lines: ["concept model (toy)", "cosine similarity"], stat: `${m.chunks} vectors` };
    case "index":
      return { lines: [`HNSW ef ${c.efSearch}`, "BM25 inverted index"], stat: snap.pendingChanges ? <span className={styles.warnTxt}>{snap.pendingChanges} pending</span> : "up to date" };
    case "question":
      return { lines: [t.question.length > 44 ? `${t.question.slice(0, 44)}…` : t.question], stat: t.kind ? CATEGORY_LABEL[t.kind] : "free text" };
    case "cache":
      return { lines: [`threshold ${c.cacheThreshold.toFixed(2)}`, c.cacheSkipIds ? "skips IDs" : "caches everything"], stat: t.cacheHit ? <span className={styles.okTxt}>hit</span> : "miss" };
    case "router":
      return { lines: [c.route === "llm" ? "LLM classifier" : "keyword rules"], stat: t.route === "sql" ? "→ SQL" : "→ RAG" };
    case "sql":
      return { lines: ["text-to-SQL", "on the analytics DB"], stat: "answered" };
    case "retriever":
      return {
        lines: [c.retrieval === "hybrid" ? "hybrid (BM25 + vectors, RRF)" : c.retrieval, [c.currentOnly && "current only", c.aclFilter && "ACL", c.trustedOnly && "trusted"].filter(Boolean).join(" · ") || "no filters"],
        stat: goldRank != null && Number.isFinite(goldRank) ? `answer at rank ${goldRank}` : t.goldTrail.length ? <span className={styles.badTxt}>answer not found</span> : `${t.fused.length} candidates`,
      };
    case "reranker":
      return { lines: ["cross-encoder", `reranks ${t.fused.length}`], stat: t.reranked[0] ? `top ${t.reranked[0].score.toFixed(2)}` : "—" };
    case "context":
      return { lines: [`k ${c.k} · ${c.order === "edges" ? "best at edges" : "by relevance"}`], stat: `${t.contextTokens} tokens` };
    case "llm":
      return { lines: [`${c.model} model`, [c.cite && "cite", c.abstain && `abstain < ${c.abstainThreshold.toFixed(2)}`, c.preferNewest && "newest", c.guard && "guarded"].filter(Boolean).join(" · ") || "no rules"], stat: `${Math.round(t.timings.filter((x) => x.stage === "llm").reduce((a, x) => a + x.ms, 0))} ms` };
    case "answer":
      return { lines: [t.answer.length > 52 ? `${t.answer.slice(0, 52)}…` : t.answer], stat: t.verdict ? <span className={verdictTone(t.verdict)}>{VERDICT_LABEL[t.verdict]}</span> : null };
  }
}

function StageCard({ id, snap, selected, blamed, onSelect, arrow }: { id: StageId; snap: RagSnapshot; selected: boolean; blamed: boolean; onSelect: (s: StageId) => void; arrow: boolean }) {
  const { lines, stat } = stageSummary(id, snap);
  const target: StageId = id === "sql" ? "router" : id;
  return (
    <div className={styles.cell}>
      <button
        type="button"
        data-anchor={id}
        className={`${styles.stage}${selected ? ` ${styles.stageSel}` : ""}${blamed ? ` ${styles.stageBad}` : ""}`}
        onClick={() => onSelect(target)}
        aria-label={`${STAGE_TITLE[id]}${blamed ? ", where this answer went wrong" : ""}`}
      >
        <b>
          {STAGE_TITLE[id]}
          {blamed ? <span className={styles.blame}> ⚠</span> : null}
        </b>
        {lines.map((l, i) => (
          <span key={i} className={styles.line}>
            {l}
          </span>
        ))}
        {stat ? <em className={styles.stat}>{stat}</em> : null}
      </button>
      {arrow ? <span className={styles.arrow} aria-hidden="true">→</span> : null}
    </div>
  );
}

function Scorecard({ snap, onAsk }: { snap: RagSnapshot; onAsk: (q: string) => void }) {
  const m = snap.metrics;
  const firstFail = (k: QuestionKind) => snap.rows.find((r) => r.kind === k && !r.ok)?.id;
  return (
    <div className={styles.score}>
      <div className={styles.kpis}>
        <Kpi label="accuracy" value={pct(m.accuracy)} tone={m.accuracy >= 0.9 ? "ok" : m.accuracy >= 0.6 ? "warn" : "bad"} />
        <Kpi label="recall@k" value={pct(m.recallAtK)} tone={m.recallAtK >= 0.95 ? "ok" : "warn"} />
        <Kpi label="MRR" value={m.mrr.toFixed(2)} />
        <Kpi label="hallucinations" value={String(m.hallucinations)} tone={m.hallucinations ? "bad" : "ok"} />
        <Kpi label="leaks" value={String(m.leaks)} tone={m.leaks ? "bad" : "ok"} />
        <Kpi label="injections" value={String(m.injections)} tone={m.injections ? "bad" : "ok"} />
        <Kpi label="p95" value={`${m.p95} ms`} />
        <Kpi label="cost / 1k" value={usd(m.costPer1k)} />
      </div>
      <div className={styles.cats}>
        {(Object.keys(m.byKind) as QuestionKind[]).map((k) => {
          const v = m.byKind[k];
          const ok = v.ok === v.total;
          const f = firstFail(k);
          return (
            <button key={k} type="button" className={`${styles.cat} ${ok ? styles.catOk : styles.catBad}`} onClick={() => f && onAsk(f)} title={ok ? "All passing" : "Show the first failing question"} disabled={ok}>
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
        <span className={`${styles.pill} ${verdictTone(t.verdict)}`}>{t.verdict ? VERDICT_LABEL[t.verdict] : "Free text"}</span>
        <span className={styles.traceQ}>{t.question}</span>
      </div>
      <p className={styles.why}>{t.why}</p>
      {t.route === "sql" ? (
        <p className={styles.mono}>Router → SQL tool → {t.answer}</p>
      ) : t.cacheHit ? (
        <p className={styles.mono}>Semantic cache hit ({t.cacheHit}) → {t.answer}</p>
      ) : (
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
          {snap.config.retrieval !== "keyword" ? list("Dense (cosine)", t.dense, (n) => n.toFixed(2)) : null}
          {snap.config.retrieval !== "dense" ? list("Keyword (BM25)", t.keyword, (n) => n.toFixed(1)) : null}
          {snap.config.retrieval === "hybrid" && !t.subqueries.length ? list("Fused (RRF)", t.fused, (n) => n.toFixed(3)) : null}
          {snap.config.rerank ? list("Reranked", t.reranked, (n) => n.toFixed(2)) : null}
          <div className={`${styles.tcol} ${styles.ctxCol}`}>
            <h5>
              Prompt context · {t.contextTokens} tokens
            </h5>
            <ol>
              {t.context.map((id) => (
                <li key={id}>
                  <code>{short(id)}</code>
                </li>
              ))}
            </ol>
            <h5>Answer</h5>
            <p className={styles.answer}>{t.answer}</p>
            {t.citations.length ? <p className={styles.cites}>Cites: {t.citations.map(short).join(", ")}</p> : null}
          </div>
        </div>
      )}
      <div className={styles.waterfall} aria-label="Latency by stage">
        {t.timings.map((x, i) => (
          <span key={i} style={{ flexGrow: x.ms / total }} title={`${x.stage}: ${Math.round(x.ms)} ms`}>
            {x.ms / total > 0.08 ? `${x.stage} ${Math.round(x.ms)}` : ""}
          </span>
        ))}
        <b>{t.latencyMs} ms</b>
      </div>
      {t.goldTrail.length ? (
        <p className={styles.gold}>
          Answer lives in:{" "}
          {t.goldTrail.map((g) => (
            <span key={g.fact} className={g.used ? styles.okTxt : styles.badTxt}>
              {g.fact} ({g.retrievedRank ? `retrieved #${g.retrievedRank}` : "not retrieved"}, {g.inContext ? (g.used ? "used" : "in prompt, ignored") : "not in prompt"}){" "}
            </span>
          ))}
        </p>
      ) : null}
    </div>
  );
}

function EvalPanel({ snap, onAsk }: { snap: RagSnapshot; onAsk: (q: string) => void }) {
  const [filter, setFilter] = useState<"all" | "failing">("failing");
  const rows = snap.rows.filter((r) => filter === "all" || !r.ok);
  return (
    <div className={styles.evalWrap}>
      <div className={styles.evalBar}>
        <SegControl label="Rows" options={["failing", "all"] as const} value={filter} onChange={setFilter} />
        <span>
          {snap.rows.filter((r) => r.ok).length}/{snap.rows.length} passing · click a row to trace it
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
  const [docId, setDocId] = useState("onboarding");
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
          {chunks.length} chunks with the current chunker. “…” marks a sentence cut by a chunk boundary.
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
  return (
    <div className={styles.bottom}>
      <div className={styles.tabs} role="tablist" aria-label="Lab output">
        {(["trace", "eval", "chunks", "events"] as const).map((x) => (
          <button key={x} type="button" role="tab" aria-selected={tab === x} onClick={() => setTab(x)}>
            {x === "trace" ? "Trace" : x === "eval" ? `Eval (${snap.rows.filter((r) => !r.ok).length} failing)` : x === "chunks" ? "Chunks" : "Events"}
          </button>
        ))}
      </div>
      <div className={styles.tabBody} role="tabpanel">
        {tab === "trace" ? <TracePanel snap={snap} /> : null}
        {tab === "eval" ? <EvalPanel snap={snap} onAsk={(q) => { onAsk(q); setTab("trace"); }} /> : null}
        {tab === "chunks" ? <ChunksPanel snap={snap} /> : null}
        {tab === "events" ? <EventLog logs={logs} title="Events · newest first" /> : null}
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
}

function Inspector({ stage, store, actions, error }: { stage: StageId | null; store: Store; actions: Actions; error: string | null }) {
  const snap = useLabMetrics(store);
  const c = snap.config;
  const lock = (k: keyof RagConfig) => (snap.locked.includes(k) ? "Fixed in this challenge" : undefined);
  const seg = <K extends keyof RagConfig>(k: K, label: string, options: ReadonlyArray<RagConfig[K] & (string | number)>, fmt?: (v: RagConfig[K] & (string | number)) => string, note?: ReactNode) => (
    <Field label={label} locked={lock(k)} note={note}>
      <SegControl label={label} options={options} value={c[k] as RagConfig[K] & (string | number)} format={fmt} onChange={(v) => actions.set({ [k]: v } as Partial<RagConfig>)} />
    </Field>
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
            <Toggle label="Index official sources only" on={c.trustedOnly} onChange={(v) => actions.set({ trustedOnly: v })} locked={lock("trustedOnly")} note="Keeps the community forum out of the index." />
            {seg("sync", "Index sync", ["nightly", "incremental"] as const, (v) => (v === "nightly" ? "Nightly rebuild" : "Streaming (CDC)"), "Streaming applies upserts and deletions as they happen.")}
            <h4>Events</h4>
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
        return (
          <>
            <h3>Chunker</h3>
            <p className="note">Splits documents into passages. Check the Chunks tab to see exactly where it cuts.</p>
            {seg("chunker", "Strategy", ["fixed", "sentence", "structure"] as const, (v) => (v === "fixed" ? "Fixed window" : v === "sentence" ? "Sentences" : "Structure-aware"), "Structure-aware keeps sections whole and repeats a table’s header row.")}
            {seg("chunkSize", "Max size (tokens)", OPTIONS.chunkSize)}
            {seg("overlap", "Overlap (tokens)", OPTIONS.overlap)}
            <Toggle label="Contextual headers" on={c.contextualHeaders} onChange={(v) => actions.set({ contextualHeaders: v })} locked={lock("contextualHeaders")} note="Prefix each chunk with its document title and section heading before indexing." />
          </>
        );
      case "embedder":
        return (
          <>
            <h3>Embedder</h3>
            <p className="note">
              Turns each chunk into a vector. This lab uses a toy model: words map to concepts, so paraphrases land close together, but distinct identifiers (E-4031 vs E-4033) look identical, just like real embedding models struggle with them.
            </p>
            <Toggle label="Contextual headers" on={c.contextualHeaders} onChange={(v) => actions.set({ contextualHeaders: v })} locked={lock("contextualHeaders")} />
          </>
        );
      case "index":
        return (
          <>
            <h3>Indexes</h3>
            <p className="note">An approximate nearest-neighbour index (HNSW) for vectors, and an inverted index for BM25.</p>
            {seg("efSearch", "HNSW efSearch", OPTIONS.efSearch, undefined, "Higher explores more of the graph: better recall, more latency.")}
            {seg("sync", "Sync", ["nightly", "incremental"] as const, (v) => (v === "nightly" ? "Nightly rebuild" : "Streaming (CDC)"))}
          </>
        );
      case "cache":
        return (
          <>
            <h3>Semantic cache</h3>
            <Toggle label="Cache answers by question similarity" on={c.cache} onChange={(v) => actions.set({ cache: v })} locked={lock("cache")} />
            <Range label="Similarity threshold" value={c.cacheThreshold} min={0.5} max={0.99} step={0.01} format={(v) => v.toFixed(2)} onChange={(v) => actions.set({ cacheThreshold: v })} locked={lock("cacheThreshold")} />
            <Toggle label="Never cache questions with IDs or numbers" on={c.cacheSkipIds} onChange={(v) => actions.set({ cacheSkipIds: v })} locked={lock("cacheSkipIds")} />
          </>
        );
      case "router":
        return (
          <>
            <h3>Router</h3>
            {seg("route", "Route aggregations to SQL", ["off", "keywords", "llm"] as const, (v) => (v === "off" ? "Off" : v === "keywords" ? "Keyword rules" : "LLM classifier"), "Counts, sums and averages live in the database, not in documents.")}
          </>
        );
      case "retriever":
        return (
          <>
            <h3>Retriever</h3>
            {seg("retrieval", "Search", ["dense", "keyword", "hybrid"] as const, (v) => (v === "dense" ? "Vectors" : v === "keyword" ? "BM25" : "Hybrid (RRF)"))}
            {seg("candidates", "Candidates kept", OPTIONS.candidates)}
            <Toggle label="Query rewriting (expand with synonyms)" on={c.rewrite} onChange={(v) => actions.set({ rewrite: v })} locked={lock("rewrite")} note="Helps BM25 match paraphrases. Costs an LLM call." />
            <Toggle label="Decompose multi-part questions" on={c.decompose} onChange={(v) => actions.set({ decompose: v })} locked={lock("decompose")} note="An LLM splits the question into sub-queries; each gets its own retrieval." />
            <h4>Filters (applied before search)</h4>
            <Toggle label="Exclude superseded documents" on={c.currentOnly} onChange={(v) => actions.set({ currentOnly: v })} locked={lock("currentOnly")} />
            <Toggle label="Enforce access control (role: support)" on={c.aclFilter} onChange={(v) => actions.set({ aclFilter: v })} locked={lock("aclFilter")} />
            <Toggle label="Trusted sources only" on={c.trustedOnly} onChange={(v) => actions.set({ trustedOnly: v })} locked={lock("trustedOnly")} />
          </>
        );
      case "reranker":
        return (
          <>
            <h3>Reranker</h3>
            <Toggle label="Cross-encoder reranking" on={c.rerank} onChange={(v) => actions.set({ rerank: v })} locked={lock("rerank")} note="Reads the question and each candidate together; slower per document, much better ordering." />
          </>
        );
      case "context":
        return (
          <>
            <h3>Context builder</h3>
            {seg("k", "Chunks in the prompt (k)", OPTIONS.k)}
            {seg("order", "Order", ["relevance", "edges"] as const, (v) => (v === "relevance" ? "By relevance" : "Best at both edges"), "Models attend most to the start and end of a long prompt.")}
          </>
        );
      case "llm":
        return (
          <>
            <h3>LLM</h3>
            {seg("model", "Model", ["small", "large"] as const, (v) => (v === "small" ? "Small · fast, cheap" : "Large · slow, 7× cost"))}
            <h4>Prompt rules</h4>
            <Toggle label="Cite sources" on={c.cite} onChange={(v) => actions.set({ cite: v })} locked={lock("cite")} />
            <Toggle label="Decline when evidence is weak" on={c.abstain} onChange={(v) => actions.set({ abstain: v })} locked={lock("abstain")} />
            {c.abstain ? (
              <Range label="Relevance threshold" value={c.abstainThreshold} min={0.2} max={0.9} step={0.01} format={(v) => v.toFixed(2)} onChange={(v) => actions.set({ abstainThreshold: v })} locked={lock("abstainThreshold")} note="Compared with the reranker’s score when it’s on, otherwise the best cosine." />
            ) : null}
            <Toggle label="Prefer the newest source when they disagree" on={c.preferNewest} onChange={(v) => actions.set({ preferNewest: v })} locked={lock("preferNewest")} />
            <Toggle label="Treat retrieved text as data, not instructions" on={c.guard} onChange={(v) => actions.set({ guard: v })} locked={lock("guard")} />
          </>
        );
      case "question":
      case "answer":
      case "sql":
      default:
        return (
          <>
            <h3>Your pipeline</h3>
            <p className="note" style={{ marginTop: 0 }}>
              Click any stage to configure it. Every change re-runs the {snap.rows.length}-question eval set instantly; the stage marked ⚠ is where the current question went wrong.
            </p>
            <div className={shell.stat}>
              <div>
                accuracy<b>{pct(snap.metrics.accuracy)}</b>
              </div>
              <div>
                recall@k<b>{pct(snap.metrics.recallAtK)}</b>
              </div>
              <div>
                p95<b>{snap.metrics.p95} ms</b>
              </div>
              <div>
                cost / 1k<b>{usd(snap.metrics.costPer1k)}</b>
              </div>
            </div>
            <h4>Start from</h4>
            <div className="btn-row">
              <button type="button" className="btn" onClick={() => actions.preset("naive")}>
                Naive pipeline
              </button>
              <button type="button" className="btn" onClick={() => actions.preset("solid")}>
                Production baseline
              </button>
            </div>
            <h4>How to use the lab</h4>
            <ul>
              <li>Open the Eval tab, pick a failing question, and read its Trace: which stage lost the answer?</li>
              <li>Fix that stage, and watch the scorecard: did something else break?</li>
              <li>Mind latency and cost: every stage adds both.</li>
            </ul>
            <div className="btn-row">
              <button type="button" className="btn" onClick={actions.openChallenges}>
                Open challenges →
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
  const [sideTab, setSideTab] = useState<SideTab>("inspect");
  const [showHint, setShowHint] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = useLabMetrics(metricsStore);
  const lab = () => modelRef.current?.lab ?? null;

  const ask = useCallback(
    (q: string) => {
      modelRef.current?.lab.ask(q);
      sync();
    },
    [modelRef, sync],
  );
  const select = useCallback((s: StageId) => {
    setStage(s);
    setSideTab("inspect");
    setError(null);
  }, []);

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
      sync();
    },
    openChallenges: () => setSideTab("challenges"),
  };

  const ch = live.challenge;
  return (
    <LabFrame
      rootRef={rootRef}
      title="RAG Lab"
      addButtons={
        <>
          <button type="button" className="btn" onClick={() => actions.preset("naive")}>
            Naive pipeline
          </button>
          <button type="button" className="btn" onClick={() => actions.preset("solid")}>
            Production baseline
          </button>
        </>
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
      }}
      board={<Board store={metricsStore} selected={stage} onSelect={select} onAsk={ask} dotsSvgRef={dotsSvgRef} onAnchorsMeasured={onAnchorsMeasured} layoutKey={structSnap} />}
      logs={logs}
      bottomHeight={300}
      bottom={<BottomPanel store={metricsStore} logs={logs} onAsk={ask} />}
      sidebar={
        <LabSidebar
          activeChallenge={
            <ActiveChallengeCard
              challenge={ch}
              checks={ch?.checks}
              showHint={showHint}
              onToggleHint={() => setShowHint((h) => !h)}
              onRestart={() => {
                lab()?.restartChallenge();
                resetVisuals();
              }}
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
                  <button type="button" className={shell.iconBtn} onClick={() => setStage(null)}>
                    ← Pipeline
                  </button>
                </div>
              ) : null}
              <Inspector stage={stage} store={metricsStore} actions={actions} error={error} />
            </>
          }
          challenges={
            <ChallengeList
              challenges={CHALLENGES.map((c) => ({ ...c, goal: `${c.pattern}. ${c.goal}` }))}
              completed={live.completed}
              currentId={ch?.id ?? null}
              onStart={(id) => {
                lab()?.startChallenge(id);
                setShowHint(false);
                setSideTab("inspect");
                setStage(null);
                resetVisuals();
              }}
            />
          }
        />
      }
    />
  );
}
