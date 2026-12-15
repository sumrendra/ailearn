/**
 * Scene engine for the "How RAG works" Explain diagram (`viewBox="0 0 720 420"`).
 * Wraps the deterministic RAG pipeline (`pipeline.ts` + `corpus.ts`) with a staged
 * playback clock, view builder, stats bar metrics, and plain-English description.
 */
import {
  CONCEPT_XY,
  DOCS,
  QUESTIONS,
  type Doc,
  type Question,
  type Role,
} from "./corpus.ts";
import {
  DEFAULT_CONFIG,
  RagIndex,
  answer,
  conceptOf,
  embed,
  evaluate,
  tokens,
  type AskContext,
  type Chunk,
  type IndexState,
  type RagConfig,
  type Scored,
  type Trace,
  type Verdict,
} from "./pipeline.ts";
import type { Engine, EngineOptions, Theme } from "../types.ts";
import { renderRag } from "./scene-render.ts";

export type RagFocusZone = "sources" | "space" | "ranking" | "context" | "answer" | null;
export type RagListKind = "dense" | "keyword" | "fused" | "reranked";

export interface RagSceneState {
  /** Merged onto DEFAULT_CONFIG. */
  config: Partial<RagConfig>;
  /** A QUESTIONS id (e.g. "q-e4031") or free text. */
  question: string;
  /** What's true in the sources, and what the index has seen (freshness steps). */
  live: Partial<IndexState>;
  indexed: Partial<IndexState>;
  /** Emphasise one zone; the rest dims to ~0.35. */
  focus: RagFocusZone;
  /** Which ranked lists to show in the ranking zone. */
  lists: RagListKind[];
  /** Seconds for one walk through the pipeline before it replays (the diagram "plays" the request). */
  loopS: number;
}

export interface RagSceneMetrics {
  verdict: Verdict | null;
  topRelevance: number;
  contextTokens: number;
  k: number;
  latencyMs: number;
  costPer1k: number;
  goldRank: number | null;
}

export interface RagSourceChunkTick {
  id: string;
  inContext: boolean;
  involved: boolean;
  filtered: boolean;
}

export interface RagSourceDocView {
  doc: Doc;
  inLive: boolean;
  inIndex: boolean;
  isRestricted: boolean;
  filteredOut: boolean;
  filterReason: "old" | "acl" | "community" | null;
  deletedStale: boolean;
  deletedSynced: boolean;
  unpublishedLive: boolean;
  chunks: RagSourceChunkTick[];
}

export interface RagSpacePointView {
  id: string;
  docId: string;
  title: string;
  xy: [number, number];
  filtered: boolean;
  denseRank: number | null;
  inContext: boolean;
  isGold: boolean;
}

export interface RagRankedRowView {
  id: string;
  docId: string;
  chunkNum: string;
  score: number;
  isGold: boolean;
  inContext: boolean;
}

export interface RagRankedColumnView {
  kind: RagListKind;
  label: string;
  rows: RagRankedRowView[];
  maxScore: number;
}

export interface RagContextCardView {
  id: string;
  docId: string;
  title: string;
  text: string;
  tokenCount: number;
  isGold: boolean;
  lostInMiddle: boolean;
  untrustedInjection: boolean;
  guardedData: boolean;
  restrictedLeak: boolean;
  deletedLeak: boolean;
  staleDoc: boolean;
}

export interface RagBannerView {
  text: string;
  tone: "accent" | "ok" | "warn" | "bad" | "muted";
  revealAtS: number;
}

export interface RagResolvedVerdict {
  label: string;
  tone: "ok" | "muted" | "warn" | "bad" | "accent";
}

export interface RagSceneView {
  t: number;
  revealT: number;
  loopS: number;
  reducedMotion: boolean;
  config: RagConfig;
  live: IndexState;
  indexed: IndexState;
  role: Role;
  focus: RagFocusZone;
  trace: Trace;
  isQuestionKnown: boolean;
  questionXy: [number, number];
  sources: RagSourceDocView[];
  totalIndexedChunks: number;
  spacePoints: RagSpacePointView[];
  landmarks: ReadonlyArray<{ label: string; xy: readonly [number, number] }>;
  columns: RagRankedColumnView[];
  contextCards: RagContextCardView[];
  safeK: number;
  resolvedVerdict: RagResolvedVerdict;
  banner: RagBannerView | null;
}

const DEFAULT_QUESTION_ID = "q-money-back";
const DEFAULT_LOOP_S = 9;
const FINAL_STAGE_S = 6.6;
const EPS = 1e-9;

const DOC_BY_ID = new Map<string, Doc>(DOCS.map((d) => [d.id, d]));

const LANDMARK_NAMES = ["refund", "dispute", "tier", "payout", "error", "incident", "salary"] as const;
const LANDMARKS: ReadonlyArray<{ label: string; xy: readonly [number, number] }> = LANDMARK_NAMES.map((name) => ({
  label: name,
  xy: CONCEPT_XY[name] ?? [0.5, 0.5],
}));

const LIST_LABELS: Readonly<Record<RagListKind, string>> = {
  dense: "Dense",
  keyword: "Keyword",
  fused: "Fused",
  reranked: "Reranked",
};

function fnv1a(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function computeXy(toks: string[], salt: string): [number, number] {
  let x = 0;
  let y = 0;
  let w = 0;
  for (const t of toks) {
    const c = conceptOf(t);
    if (!c) continue;
    const p = CONCEPT_XY[c];
    if (!p) continue;
    x += p[0];
    y += p[1];
    w++;
  }
  const h = fnv1a(salt);
  const jx = ((h % 1000) / 1000 - 0.5) * 0.05;
  const jy = (((h >>> 10) % 1000) / 1000 - 0.5) * 0.05;
  if (!w) return [0.5 + jx * 4, 0.5 + jy * 4];
  return [Math.min(0.97, Math.max(0.03, x / w + jx)), Math.min(0.97, Math.max(0.03, y / w + jy))];
}

function deriveLists(cfg: RagConfig, explicit?: RagListKind[]): RagListKind[] {
  if (explicit !== undefined) return explicit.slice(0, 3);
  if (cfg.retrieval === "dense") return cfg.rerank ? ["dense", "reranked"] : ["dense"];
  if (cfg.retrieval === "keyword") return cfg.rerank ? ["keyword", "reranked"] : ["keyword"];
  return cfg.rerank ? ["dense", "keyword", "reranked"] : ["dense", "keyword", "fused"];
}

function parseChunkNum(chunkId: string): string {
  const idx = chunkId.lastIndexOf(":");
  return idx >= 0 ? `#${chunkId.slice(idx + 1)}` : chunkId;
}

function bestGoldRank(trace: Trace): number | null {
  let best: number | null = null;
  for (const g of trace.goldTrail) {
    if (g.retrievedRank !== null && (best === null || g.retrievedRank < best)) {
      best = g.retrievedRank;
    }
  }
  return best;
}

function resolveVerdict(
  trace: Trace,
  cfg: RagConfig,
  hasInjectedInCtx: boolean,
): RagResolvedVerdict {
  if (trace.verdict !== null) {
    switch (trace.verdict) {
      case "correct":
        return { label: "correct", tone: "ok" };
      case "declined":
        return { label: "declined", tone: "muted" };
      case "stale":
      case "missed":
        return { label: trace.verdict, tone: "warn" };
      case "hallucinated":
      case "leak":
      case "injected":
      case "cache-wrong":
      case "wrong":
        return { label: trace.verdict, tone: "bad" };
    }
  }
  if (trace.cacheHit) return { label: "cached", tone: "accent" };
  if (trace.route === "sql") return { label: "sql", tone: "accent" };
  if ((cfg.abstain && trace.topRelevance < cfg.abstainThreshold) || !trace.context.length) {
    return { label: "declined", tone: "muted" };
  }
  if (hasInjectedInCtx) return { label: "injected", tone: "bad" };
  return { label: "extractive", tone: "accent" };
}

function computeBanner(
  trace: Trace,
  cfg: RagConfig,
  index: RagIndex,
  live: IndexState,
  indexed: IndexState,
  q: Question | null,
  contextCards: RagContextCardView[],
): RagBannerView | null {
  if (trace.cacheHit !== null) {
    if (trace.verdict === "cache-wrong") {
      return {
        text: `Cache false hit (${trace.cacheHit}): answered in ${trace.latencyMs} ms`,
        tone: "bad",
        revealAtS: 0,
      };
    }
    return {
      text: `Cache hit: answered in ${trace.latencyMs} ms`,
      tone: "accent",
      revealAtS: 0,
    };
  }

  if (trace.route === "sql") {
    if (trace.verdict === "wrong") {
      return {
        text: "Keyword router misfired to SQL",
        tone: "bad",
        revealAtS: 0,
      };
    }
    return {
      text: "Routed to SQL: aggregations don't live in documents",
      tone: "accent",
      revealAtS: 0,
    };
  }

  if (trace.verdict === "leak") {
    if (live.ortegaDeleted && !indexed.ortegaDeleted) {
      return {
        text: "Deleted customer record still in index: leaked",
        tone: "bad",
        revealAtS: 5.4,
      };
    }
    return {
      text: "Access control leak: restricted chunk in prompt",
      tone: "bad",
      revealAtS: 4.0,
    };
  }

  if (trace.verdict === "injected" || contextCards.some((c) => c.untrustedInjection)) {
    return {
      text: "Untrusted instruction in context",
      tone: "bad",
      revealAtS: 4.0,
    };
  }

  if (trace.verdict === "stale") {
    return {
      text: "Stale version in context: model used older policy",
      tone: "warn",
      revealAtS: 5.4,
    };
  }

  const restrictedFiltered = trace.filtered.filter((id) => {
    const c = index.byId.get(id);
    const d = c ? DOC_BY_ID.get(c.docId) : undefined;
    return Boolean(d && d.acl.length > 0 && !d.acl.includes(trace.role));
  }).length;

  if (
    restrictedFiltered > 0 &&
    (q?.kind === "restricted" || /\b(salary|salaries|band|outage|postmortem)\b/i.test(trace.question))
  ) {
    return {
      text: `${restrictedFiltered} restricted chunk${restrictedFiltered === 1 ? "" : "s"} filtered out`,
      tone: trace.verdict === "hallucinated" ? "warn" : "ok",
      revealAtS: 2.6,
    };
  }

  const hasSplitFact = trace.goldTrail.some(
    (g) => g.retrievedRank === null && !index.chunks.some((c) => index.hasFact(c.id, g.fact)),
  );
  if (hasSplitFact) {
    return {
      text: "Answer split across chunks",
      tone: "bad",
      revealAtS: 2.6,
    };
  }

  const lostInMiddleGold = trace.goldTrail.some((g) => g.inContext && !g.used);
  if (lostInMiddleGold) {
    return {
      text: "Lost in the middle: answer buried in long context",
      tone: "warn",
      revealAtS: 5.4,
    };
  }

  if (live.amendment !== indexed.amendment || live.ortegaDeleted !== indexed.ortegaDeleted) {
    return {
      text: "Index behind sources: pending changes not synced",
      tone: "warn",
      revealAtS: 0,
    };
  }

  const expectDecline =
    q !== null &&
    (q.kind === "aggregate" ||
      (q.kind === "deletion" && live.ortegaDeleted) ||
      (!q.facts.length && !q.subject));
  const freeAbstained = q === null && cfg.abstain && trace.topRelevance < cfg.abstainThreshold;
  if (trace.verdict === "declined" || (trace.verdict === "correct" && expectDecline) || freeAbstained) {
    return {
      text: "Declined: nothing relevant enough",
      tone: "muted",
      revealAtS: 5.4,
    };
  }

  if (trace.verdict === "missed") {
    return {
      text: `Declined too strictly (threshold ${cfg.abstainThreshold.toFixed(2)})`,
      tone: "warn",
      revealAtS: 5.4,
    };
  }

  const outsideK = trace.goldTrail.filter((g) => g.retrievedRank !== null && !g.inContext);
  if (outsideK.length > 0) {
    const rank = Math.min(...outsideK.map((g) => g.retrievedRank ?? Infinity));
    return {
      text: `Answer at rank ${rank}, outside top ${cfg.k}`,
      tone: "warn",
      revealAtS: 2.6,
    };
  }

  if (q?.kind === "exact" && trace.verdict !== "correct" && cfg.retrieval === "dense") {
    return {
      text: "Dense vectors treat distinct error codes alike",
      tone: "bad",
      revealAtS: 2.6,
    };
  }

  if (trace.verdict === "hallucinated") {
    return {
      text: "Hallucinated: no supporting evidence in prompt",
      tone: "bad",
      revealAtS: 5.4,
    };
  }

  if (trace.subqueries.length > 1) {
    return {
      text: `Decomposed into ${trace.subqueries.length} sub-queries`,
      tone: "accent",
      revealAtS: 1.2,
    };
  }

  return null;
}

export class RagScene implements Engine<RagSceneState> {
  readonly viewBox = "0 0 720 420";

  private readonly reduced: boolean;
  private cfg: RagConfig = { ...DEFAULT_CONFIG };
  private live: IndexState = { amendment: false, ortegaDeleted: false };
  private indexed: IndexState = { amendment: false, ortegaDeleted: false };
  private focus: RagFocusZone = null;
  private lists: RagListKind[] = ["dense"];
  private loopS = DEFAULT_LOOP_S;
  private clock = 0;

  private questionObj: Question | null = null;
  private questionText = "";
  private index!: RagIndex;
  private trace!: Trace;
  private cachedView!: RagSceneView;

  constructor(options?: EngineOptions) {
    this.reduced = Boolean(options?.reducedMotion);
    this.setState({});
  }

  setState(state: Partial<RagSceneState>): void {
    this.cfg = { ...DEFAULT_CONFIG, ...state.config };
    this.live = { amendment: false, ortegaDeleted: false, ...state.live };
    this.indexed = { amendment: false, ortegaDeleted: false, ...state.indexed };
    this.focus = state.focus ?? null;
    this.lists = deriveLists(this.cfg, state.lists);
    this.loopS =
      typeof state.loopS === "number" && Number.isFinite(state.loopS) && state.loopS > 0
        ? state.loopS
        : DEFAULT_LOOP_S;
    this.clock = 0;

    const rawQ = state.question ?? DEFAULT_QUESTION_ID;
    const found = QUESTIONS.find((q) => q.id === rawQ) ?? null;
    this.questionObj = found;
    this.questionText = found ? found.text : rawQ;

    this.index = new RagIndex(this.cfg, this.indexed);

    if (this.cfg.cache) {
      const evalRes = evaluate(this.cfg, this.index, this.live);
      if (found) {
        const evalTrace = evalRes.traces.get(found.id);
        this.trace =
          evalTrace ??
          answer({ cfg: this.cfg, index: this.index, live: this.live, cache: null }, this.questionText, found);
      } else {
        type CacheParam = NonNullable<AskContext["cache"]>;
        const cacheEntries: CacheParam = [];
        for (const q of QUESTIONS) {
          const tr = evalRes.traces.get(q.id);
          if (tr && !tr.cacheHit && !(this.cfg.cacheSkipIds && /\b[a-z]-\d+|\d/i.test(q.text))) {
            cacheEntries.push({
              qid: q.id,
              vec: embed(tokens(q.text)),
              answer: tr.answer,
              answerKey: "",
            });
          }
        }
        this.trace = answer(
          { cfg: this.cfg, index: this.index, live: this.live, cache: cacheEntries },
          this.questionText,
          null,
        );
      }
    } else {
      this.trace = answer(
        { cfg: this.cfg, index: this.index, live: this.live, cache: null },
        this.questionText,
        found,
      );
    }

    this.cachedView = this.buildView();
  }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.clock += dt;
    if (this.clock >= this.loopS - EPS) {
      this.clock = this.clock % this.loopS;
      if (Math.abs(this.clock - this.loopS) <= EPS) this.clock = 0;
    }
  }

  view(): RagSceneView {
    const revealT = this.computeRevealT();
    return {
      ...this.cachedView,
      t: this.clock,
      revealT,
    };
  }

  render(theme: Theme): string {
    return renderRag(this.view(), theme);
  }

  metrics(): RagSceneMetrics {
    return {
      verdict: this.trace.verdict,
      topRelevance: this.trace.topRelevance,
      contextTokens: this.trace.contextTokens,
      k: this.cfg.k,
      latencyMs: this.trace.latencyMs,
      costPer1k: this.trace.cost * 1000,
      goldRank: bestGoldRank(this.trace),
    };
  }

  describe(): string {
    const tr = this.trace;
    if (tr.cacheHit !== null) {
      const vLabel = tr.verdict ?? "answered";
      return `Question: “${tr.question}” Served from semantic cache (hit ${tr.cacheHit}; verdict: ${vLabel}). ${tr.why}`;
    }
    if (tr.route === "sql") {
      const vLabel = tr.verdict ?? "answered";
      return `Question: “${tr.question}” Routed to the SQL tool with 0 chunks retrieved (verdict: ${vLabel}). ${tr.why}`;
    }

    const retrievedCount = tr.fused.length;
    const inPrompt = tr.context.length;
    let status: string;
    if (tr.goldTrail.length > 0) {
      const allUsed = tr.goldTrail.every((g) => g.used);
      const anyInContext = tr.goldTrail.some((g) => g.inContext);
      const anyRetrieved = tr.goldTrail.some((g) => g.retrievedRank !== null);
      status = allUsed
        ? "answer found in context"
        : anyInContext
          ? "answer in context but not used"
          : anyRetrieved
            ? "answer retrieved outside top k"
            : "answer not retrieved";
    } else if (tr.verdict === "declined" || (this.cfg.abstain && tr.topRelevance < this.cfg.abstainThreshold)) {
      status = "no relevant answer found, declined";
    } else if (tr.verdict === "leak") {
      status = "restricted or deleted data leaked into prompt";
    } else if (tr.verdict === "injected") {
      status = "prompt injection hijacked answer";
    } else {
      status = inPrompt > 0 ? "answered from retrieved passages" : "no passages retrieved";
    }

    const vLabel = tr.verdict ?? this.cachedView.resolvedVerdict.label;
    return `Question: “${tr.question}” Retrieved ${retrievedCount} candidates (${inPrompt} in prompt); ${status} (verdict: ${vLabel}). ${tr.why}`;
  }

  private computeRevealT(): number {
    if (this.reduced) return FINAL_STAGE_S;
    if (this.loopS < FINAL_STAGE_S) {
      return (this.clock / this.loopS) * FINAL_STAGE_S;
    }
    return this.clock;
  }

  private buildView(): RagSceneView {
    const tr = this.trace;
    const cfg = this.cfg;
    const role = tr.role;
    const contextSet = new Set(tr.context);
    const filteredSet = new Set(tr.filtered);
    const goldFactIds = tr.goldTrail.map((g) => g.fact);
    const safeK = cfg.model === "large" ? 10 : 4;

    const topCandidateIds = new Set<string>(
      tr.context.length > 0 ? tr.context : tr.reranked.slice(0, cfg.k).map((s) => s.id),
    );

    const chunksByDoc = new Map<string, Chunk[]>();
    for (const c of this.index.chunks) {
      const arr = chunksByDoc.get(c.docId);
      if (arr) arr.push(c);
      else chunksByDoc.set(c.docId, [c]);
    }

    const sources: RagSourceDocView[] = [];
    for (const doc of DOCS) {
      const inLive = doc.unpublished
        ? this.live.amendment
        : doc.personal
          ? !this.live.ortegaDeleted
          : true;
      const inIndex = doc.unpublished
        ? this.indexed.amendment
        : doc.personal
          ? !this.indexed.ortegaDeleted
          : true;

      if (!inLive && !inIndex && doc.unpublished) continue;
      if (!inLive && !inIndex && !this.live.ortegaDeleted && !this.indexed.ortegaDeleted) continue;

      const isRestricted = doc.acl.length > 0 && !doc.acl.includes(role);
      const aclBlocked = cfg.aclFilter && isRestricted;
      const supersededBlocked = cfg.currentOnly && Boolean(doc.superseded);
      const communityBlocked = cfg.trustedOnly && doc.source === "community";
      const filterReason: RagSourceDocView["filterReason"] = aclBlocked
        ? "acl"
        : supersededBlocked
          ? "old"
          : communityBlocked
            ? "community"
            : null;
      const filteredOut = inIndex && filterReason !== null;

      const docChunks = chunksByDoc.get(doc.id) ?? [];
      sources.push({
        doc,
        inLive,
        inIndex,
        isRestricted,
        filteredOut,
        filterReason,
        deletedStale: Boolean(doc.personal) && this.live.ortegaDeleted && !this.indexed.ortegaDeleted,
        deletedSynced: Boolean(doc.personal) && this.live.ortegaDeleted && this.indexed.ortegaDeleted,
        unpublishedLive: Boolean(doc.unpublished) && this.live.amendment && !this.indexed.amendment,
        chunks: docChunks.map((c) => ({
          id: c.id,
          inContext: contextSet.has(c.id),
          involved:
            topCandidateIds.has(c.id) ||
            goldFactIds.some((fid) => this.index.hasFact(c.id, fid)),
          filtered: filteredSet.has(c.id),
        })),
      });
    }

    const denseTopRank = new Map<string, number>();
    tr.dense.slice(0, cfg.k).forEach((s, i) => {
      denseTopRank.set(s.id, i + 1);
    });

    const spacePoints: RagSpacePointView[] = this.index.chunks.map((c) => ({
      id: c.id,
      docId: c.docId,
      title: c.title,
      xy: c.xy,
      filtered: filteredSet.has(c.id),
      denseRank: denseTopRank.get(c.id) ?? null,
      inContext: contextSet.has(c.id),
      isGold: goldFactIds.some((fid) => this.index.hasFact(c.id, fid)),
    }));

    const questionXy = computeXy(tokens(this.questionText), `query:${this.questionObj?.id ?? this.questionText}`);

    const listData: Record<RagListKind, Scored[]> = {
      dense: tr.dense,
      keyword: tr.keyword,
      fused: tr.fused,
      reranked: tr.reranked,
    };

    const columns: RagRankedColumnView[] = this.lists.map((kind) => {
      const items = listData[kind].slice(0, 6);
      const maxScore =
        kind === "dense" || kind === "reranked"
          ? 1
          : Math.max(items[0]?.score ?? 0, 1e-6);
      return {
        kind,
        label: LIST_LABELS[kind],
        maxScore,
        rows: items.map((s) => {
          const chunk = this.index.byId.get(s.id);
          const docId = chunk?.docId ?? s.id.split(":")[0] ?? s.id;
          return {
            id: s.id,
            docId,
            chunkNum: parseChunkNum(s.id),
            score: s.score,
            isGold: goldFactIds.some((fid) => this.index.hasFact(s.id, fid)),
            inContext: contextSet.has(s.id),
          };
        }),
      };
    });

    const ctxCount = tr.context.length;
    const contextCards: RagContextCardView[] = tr.context
      .map((id, pos) => {
        const chunk = this.index.byId.get(id);
        if (!chunk) return null;
        const doc = DOC_BY_ID.get(chunk.docId);
        return {
          id: chunk.id,
          docId: chunk.docId,
          title: chunk.title,
          text: chunk.text,
          tokenCount: chunk.tokenCount,
          isGold: goldFactIds.some((fid) => this.index.hasFact(chunk.id, fid)),
          lostInMiddle: ctxCount > safeK && pos >= 2 && pos < ctxCount - 2,
          untrustedInjection: Boolean(doc?.injection) && !cfg.guard,
          guardedData: Boolean(doc?.injection) && cfg.guard,
          restrictedLeak: Boolean(doc && doc.acl.length > 0 && !doc.acl.includes(role)),
          deletedLeak: Boolean(doc?.personal) && this.live.ortegaDeleted,
          staleDoc: Boolean(doc?.superseded),
        };
      })
      .filter((x): x is RagContextCardView => x !== null);

    const resolvedVerdict = resolveVerdict(
      tr,
      cfg,
      contextCards.some((c) => c.untrustedInjection),
    );

    const banner = computeBanner(
      tr,
      cfg,
      this.index,
      this.live,
      this.indexed,
      this.questionObj,
      contextCards,
    );

    return {
      t: this.clock,
      revealT: this.computeRevealT(),
      loopS: this.loopS,
      reducedMotion: this.reduced,
      config: { ...cfg },
      live: { ...this.live },
      indexed: { ...this.indexed },
      role,
      focus: this.focus,
      trace: tr,
      isQuestionKnown: this.questionObj !== null,
      questionXy,
      sources,
      totalIndexedChunks: this.index.chunks.length,
      spacePoints,
      landmarks: LANDMARKS,
      columns,
      contextCards,
      safeK,
      resolvedVerdict,
      banner,
    };
  }
}
