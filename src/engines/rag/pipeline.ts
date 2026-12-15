/**
 * RAG Lab engine: a small but honest RAG pipeline over the Fernhill Pay corpus.
 *
 * Real: chunking, BM25, cosine similarity, Reciprocal Rank Fusion, filtering, context assembly, the eval maths.
 * Simulated (and labelled so on the page): the embedding model (a concept lexicon), approximate-nearest-neighbour
 * misses (by efSearch), the reranker (coverage of every query concept and term), and the LLM (a deterministic model
 * of known behaviour: uses facts that are in its context unless they're lost in the middle, picks the first of two
 * conflicting versions unless told to prefer the newest, follows injected instructions unless guarded, and
 * hallucinates when nothing relevant is found unless it's allowed to abstain).
 */
import {
  CONCEPTS,
  CONCEPT_XY,
  DOCS,
  FACTS,
  QUESTIONS,
  STOPWORDS,
  SUBJECT_ANSWERS,
  type Doc,
  type Question,
  type QuestionKind,
  type Role,
} from "./corpus.ts";

/* ------------------------------------------------------------------ config */
export type Chunker = "fixed" | "sentence" | "structure";
export type Retrieval = "dense" | "keyword" | "hybrid";
export type RouteMode = "off" | "keywords" | "llm";
export type Model = "small" | "large";

export interface RagConfig {
  chunker: Chunker;
  chunkSize: number;
  overlap: number;
  contextualHeaders: boolean;
  retrieval: Retrieval;
  efSearch: number;
  candidates: number;
  rewrite: boolean;
  decompose: boolean;
  route: RouteMode;
  currentOnly: boolean;
  aclFilter: boolean;
  trustedOnly: boolean;
  rerank: boolean;
  k: number;
  order: "relevance" | "edges";
  model: Model;
  cite: boolean;
  abstain: boolean;
  abstainThreshold: number;
  preferNewest: boolean;
  guard: boolean;
  cache: boolean;
  cacheThreshold: number;
  /** Don't serve or store cached answers for questions containing IDs or numbers. */
  cacheSkipIds: boolean;
  sync: "nightly" | "incremental";
}

export const DEFAULT_CONFIG: RagConfig = {
  chunker: "fixed",
  chunkSize: 64,
  overlap: 0,
  contextualHeaders: false,
  retrieval: "dense",
  efSearch: 64,
  candidates: 20,
  rewrite: false,
  decompose: false,
  route: "off",
  currentOnly: false,
  aclFilter: false,
  trustedOnly: false,
  rerank: false,
  k: 5,
  order: "relevance",
  model: "small",
  cite: false,
  abstain: false,
  abstainThreshold: 0.5,
  preferNewest: false,
  guard: false,
  cache: false,
  cacheThreshold: 0.95,
  cacheSkipIds: false,
  sync: "nightly",
};

export const OPTIONS = {
  chunkSize: [16, 32, 64, 128, 256],
  overlap: [0, 8, 16],
  efSearch: [16, 32, 64, 128, 256],
  candidates: [10, 20, 50],
  k: [1, 2, 3, 4, 5, 6, 8, 10, 12],
} as const;

/* ------------------------------------------------------------------ text helpers */
const WORD_RE = /[A-Za-z0-9$][A-Za-z0-9$,.'’\-]*/g;

export function stem(w: string): string {
  let t = w;
  if (t.length > 4 && t.endsWith("ies")) t = `${t.slice(0, -3)}y`;
  else if (t.length > 3 && t.endsWith("s") && !t.endsWith("ss") && !t.endsWith("us")) t = t.slice(0, -1);
  if (t.length > 5 && t.endsWith("ing")) t = t.slice(0, -3);
  else if (t.length > 5 && t.endsWith("ed")) t = t.slice(0, -2);
  return t;
}

/** Lower-cases and normalises one word: codes stay whole ("e-4031"), numbers lose commas, possessives go. */
export function norm(raw: string): string {
  let w = raw.toLowerCase().replace(/[’']s$/, "").replace(/[.,'’]+$/, "");
  if (/^\$?[\d,.]+$/.test(w)) w = w.replace(/,/g, "");
  return w;
}

export function words(text: string): string[] {
  return text.match(WORD_RE) ?? [];
}

/** Content tokens of a text: normalised, stop words removed, stemmed. */
export function tokens(text: string): string[] {
  const out: string[] = [];
  for (const w of words(text)) {
    const n = norm(w);
    if (!n || STOPWORDS.has(n)) continue;
    out.push(/^e-\d+$/.test(n) ? n : stem(n));
  }
  return out;
}

const CONCEPT_NAMES = Object.keys(CONCEPTS);
const LEXICON = new Map<string, string>();
for (const [c, ws] of Object.entries(CONCEPTS)) for (const w of ws) LEXICON.set(stem(w), c);
const HASH_DIMS = 16;
const DIM = CONCEPT_NAMES.length + HASH_DIMS;

function hash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function conceptOf(tok: string): string | null {
  if (/^e-\d+$/.test(tok)) return "error";
  return LEXICON.get(tok) ?? null;
}

/** The toy embedding: a normalised bag of concepts plus a small hashed bag of unknown words. */
export function embed(toks: string[]): Float64Array {
  const v = new Float64Array(DIM);
  const tf = new Map<number, number>();
  for (const t of toks) {
    const c = conceptOf(t);
    const dim = c ? CONCEPT_NAMES.indexOf(c) : CONCEPT_NAMES.length + (hash(t) % HASH_DIMS);
    tf.set(dim, (tf.get(dim) ?? 0) + (c ? 1 : 0.35));
  }
  for (const [d, n] of tf) v[d] = 1 + Math.log(n);
  let norm2 = 0;
  for (const x of v) norm2 += x * x;
  const n = Math.sqrt(norm2) || 1;
  for (let i = 0; i < DIM; i++) v[i] /= n;
  return v;
}

export function cosine(a: Float64Array, b: Float64Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function xyOf(toks: string[], salt: string): [number, number] {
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
  const h = hash(salt);
  const jx = ((h % 1000) / 1000 - 0.5) * 0.05;
  const jy = (((h >>> 10) % 1000) / 1000 - 0.5) * 0.05;
  if (!w) return [0.5 + jx * 4, 0.5 + jy * 4];
  return [Math.min(0.97, Math.max(0.03, x / w + jx)), Math.min(0.97, Math.max(0.03, y / w + jy))];
}

/* ------------------------------------------------------------------ chunks */
export interface Chunk {
  id: string;
  docId: string;
  title: string;
  heading: string;
  /** Sentences fully inside this chunk. */
  sentenceIds: string[];
  /** Display text (partial sentences marked with …). */
  text: string;
  /** Tokens used for search (body, plus the title and heading when contextual headers are on). */
  toks: string[];
  tokenCount: number;
  vec: Float64Array;
  xy: [number, number];
}

interface Unit {
  id: string;
  sectionIdx: number;
  heading: string;
  words: string[];
  isHeading: boolean;
  tableHeader?: boolean;
  table?: boolean;
}

function unitsOf(doc: Doc): Unit[] {
  const out: Unit[] = [];
  doc.sections.forEach((sec, si) => {
    out.push({ id: `${doc.id}#h${si}`, sectionIdx: si, heading: sec.heading, words: words(sec.heading), isHeading: true });
    sec.sentences.forEach((st, i) => {
      out.push({ id: st.id, sectionIdx: si, heading: sec.heading, words: words(st.text), isHeading: false, table: sec.table, tableHeader: sec.table && i === 0 });
    });
  });
  return out;
}

function makeChunk(doc: Doc, idx: number, parts: Array<{ unit: Unit; from: number; to: number }>, cfg: RagConfig): Chunk {
  const sentenceIds: string[] = [];
  const textParts: string[] = [];
  const body: string[] = [];
  const headings = new Set<string>();
  for (const p of parts) {
    const full = p.from === 0 && p.to === p.unit.words.length;
    if (full && !p.unit.isHeading) sentenceIds.push(p.unit.id);
    headings.add(p.unit.heading);
    const slice = p.unit.words.slice(p.from, p.to);
    body.push(...slice);
    const txt = slice.join(" ");
    if (p.unit.isHeading) textParts.push(full ? `## ${txt}` : `## …${txt}`);
    else textParts.push(`${p.from > 0 ? "…" : ""}${txt}${p.to < p.unit.words.length ? "…" : ""}`);
  }
  const heading = [...headings].join(" / ");
  const bodyToks = tokens(body.join(" "));
  const ctxToks = cfg.contextualHeaders ? tokens(`${doc.title} ${heading}`) : [];
  const toks = [...ctxToks, ...bodyToks];
  const id = `${doc.id}:${idx}`;
  return {
    id,
    docId: doc.id,
    title: doc.title,
    heading,
    sentenceIds,
    text: textParts.join(" "),
    toks,
    tokenCount: body.length + (cfg.contextualHeaders ? words(`${doc.title} ${heading}`).length : 0),
    vec: embed(toks),
    xy: xyOf(toks, id),
  };
}

export function chunkDoc(doc: Doc, cfg: RagConfig): Chunk[] {
  const units = unitsOf(doc);
  const chunks: Chunk[] = [];
  const size = Math.max(8, cfg.chunkSize);

  if (cfg.chunker === "fixed") {
    // a flat word stream; windows ignore sentence and section boundaries
    const flat: Array<{ u: number; w: number }> = [];
    units.forEach((u, ui) => u.words.forEach((_, wi) => flat.push({ u: ui, w: wi })));
    const step = Math.max(1, size - Math.min(cfg.overlap, size - 1));
    for (let start = 0; start < flat.length; start += step) {
      const end = Math.min(flat.length, start + size);
      const parts: Array<{ unit: Unit; from: number; to: number }> = [];
      for (let i = start; i < end; i++) {
        const { u, w } = flat[i];
        const last = parts[parts.length - 1];
        if (last && last.unit === units[u]) last.to = w + 1;
        else parts.push({ unit: units[u], from: w, to: w + 1 });
      }
      chunks.push(makeChunk(doc, chunks.length, parts, cfg));
      if (end >= flat.length) break;
    }
    return chunks;
  }

  // sentence and structure chunkers pack whole units
  const groups: Unit[][] =
    cfg.chunker === "structure" ? doc.sections.map((_, si) => units.filter((u) => u.sectionIdx === si)) : [units];
  for (const g of groups) {
    const header = g.find((u) => u.tableHeader);
    let cur: Unit[] = [];
    let n = 0;
    const flush = () => {
      if (!cur.length) return;
      chunks.push(makeChunk(doc, chunks.length, cur.map((u) => ({ unit: u, from: 0, to: u.words.length })), cfg));
      const keep = cfg.overlap > 0 && cfg.chunker === "sentence" ? cur.slice(-1).filter((u) => !u.isHeading) : [];
      cur = [...keep];
      n = keep.reduce((a, u) => a + u.words.length, 0);
    };
    for (const u of g) {
      if (cur.length && n + u.words.length > size) {
        flush();
        // structure-aware: a table keeps its header row (and the section heading) in every chunk
        if (cfg.chunker === "structure" && header && u.table && !u.tableHeader) {
          const h = g.find((x) => x.isHeading);
          cur = h ? [h, header] : [header];
          n = cur.reduce((a, x) => a + x.words.length, 0);
        }
      }
      cur.push(u);
      n += u.words.length;
    }
    flush();
  }
  return chunks;
}

/* ------------------------------------------------------------------ BM25 */
class Bm25 {
  private df = new Map<string, number>();
  private avg = 0;
  private readonly docs: Chunk[];
  constructor(docs: Chunk[]) {
    this.docs = docs;
    let total = 0;
    for (const d of docs) {
      total += d.toks.length;
      for (const t of new Set(d.toks)) this.df.set(t, (this.df.get(t) ?? 0) + 1);
    }
    this.avg = total / Math.max(1, docs.length);
  }
  idf(t: string): number {
    const n = this.docs.length;
    const df = this.df.get(t) ?? 0;
    return Math.log(1 + (n - df + 0.5) / (df + 0.5));
  }
  score(query: Array<{ t: string; w: number }>, d: Chunk): number {
    const k1 = 1.2;
    const b = 0.75;
    let s = 0;
    for (const { t, w } of query) {
      let tf = 0;
      for (const x of d.toks) if (x === t) tf++;
      if (!tf) continue;
      s += w * this.idf(t) * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * d.toks.length) / this.avg)));
    }
    return s;
  }
}

/* ------------------------------------------------------------------ results */
export interface Scored {
  id: string;
  score: number;
}

export interface StageTiming {
  stage: string;
  ms: number;
}

export type Verdict = "correct" | "declined" | "wrong" | "hallucinated" | "stale" | "leak" | "injected" | "cache-wrong" | "missed";

export interface Trace {
  question: string;
  questionId: string | null;
  kind: QuestionKind | null;
  role: Role;
  route: "rag" | "sql";
  cacheHit: string | null;
  rewritten: string | null;
  subqueries: string[];
  dense: Scored[];
  keyword: Scored[];
  fused: Scored[];
  filtered: string[];
  reranked: Scored[];
  context: string[];
  contextTokens: number;
  topRelevance: number;
  answer: string;
  citations: string[];
  verdict: Verdict | null;
  why: string;
  timings: StageTiming[];
  latencyMs: number;
  cost: number;
  /** For each gold fact: where it was found (or why not). */
  goldTrail: Array<{ fact: string; retrievedRank: number | null; inContext: boolean; used: boolean }>;
}

export interface EvalRow {
  id: string;
  kind: QuestionKind;
  text: string;
  verdict: Verdict;
  ok: boolean;
  latencyMs: number;
  cost: number;
  answer: string;
  why: string;
}

export interface Metrics {
  accuracy: number;
  byKind: Record<QuestionKind, { ok: number; total: number }>;
  recallAtK: number;
  mrr: number;
  hallucinations: number;
  leaks: number;
  injections: number;
  stale: number;
  p50: number;
  p95: number;
  costPer1k: number;
  avgContextTokens: number;
  chunks: number;
  avgChunkTokens: number;
  cacheHits: number;
}

/* ------------------------------------------------------------------ index + pipeline */
export interface IndexState {
  amendment: boolean;
  ortegaDeleted: boolean;
}

const DOC_BY_ID = new Map(DOCS.map((d) => [d.id, d]));
const FACT_BY_ID = new Map(FACTS.map((f) => [f.id, f]));

function isAggregateText(q: string): boolean {
  return /\b(how many|average|total|count|sum of|per (day|week|month))\b/i.test(q);
}

/** Built index for one config and one index state. */
export class RagIndex {
  readonly chunks: Chunk[];
  readonly byId: Map<string, Chunk>;
  private readonly bm25: Bm25;
  readonly cfg: RagConfig;
  readonly state: IndexState;
  constructor(cfg: RagConfig, state: IndexState) {
    this.cfg = cfg;
    this.state = state;
    const docs = DOCS.filter((d) => (d.unpublished ? state.amendment && d.id === "refund-amendment" : true)).filter(
      (d) => !(d.personal && state.ortegaDeleted),
    );
    this.chunks = docs.flatMap((d) => chunkDoc(d, cfg));
    this.byId = new Map(this.chunks.map((c) => [c.id, c]));
    this.bm25 = new Bm25(this.chunks);
  }

  private allowed(c: Chunk, role: Role): boolean {
    const d = DOC_BY_ID.get(c.docId);
    if (!d) return false;
    if (this.cfg.currentOnly && d.superseded) return false;
    if (this.cfg.aclFilter && d.acl.length && !d.acl.includes(role)) return false;
    if (this.cfg.trustedOnly && d.source === "community") return false;
    return true;
  }

  /** One retrieval pass for one query string. */
  retrieve(query: string, role: Role): {
    dense: Scored[];
    keyword: Scored[];
    fused: Scored[];
    filtered: string[];
    rewritten: string | null;
    qtoks: string[];
    qvec: Float64Array;
  } {
    const cfg = this.cfg;
    const qtoks = tokens(query);
    const qvec = embed(qtoks);
    const pool = this.chunks.filter((c) => this.allowed(c, role));
    const filtered = this.chunks.filter((c) => !this.allowed(c, role)).map((c) => c.id);

    let dense: Scored[] = [];
    if (cfg.retrieval !== "keyword") {
      const miss = ({ 16: 0.2, 32: 0.1, 64: 0.05, 128: 0.02, 256: 0.005 } as Record<number, number>)[cfg.efSearch] ?? 0.05;
      dense = pool
        .map((c) => ({ id: c.id, score: cosine(qvec, c.vec) }))
        .filter((s) => (hash(`${query}|${s.id}`) % 1000) / 1000 >= miss)
        .sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
    }

    let keyword: Scored[] = [];
    let rewritten: string | null = null;
    if (cfg.retrieval !== "dense") {
      const q: Array<{ t: string; w: number }> = qtoks.map((t) => ({ t, w: 1 }));
      if (cfg.rewrite) {
        const extra: string[] = [];
        for (const t of qtoks) {
          const c = conceptOf(t);
          if (!c) continue;
          for (const w of CONCEPTS[c].slice(0, 4)) {
            const st = stem(w);
            if (st !== t && !qtoks.includes(st) && !extra.includes(st)) extra.push(st);
          }
        }
        for (const t of extra) q.push({ t, w: 0.4 });
        rewritten = `${query} (+ ${extra.slice(0, 8).join(", ")}${extra.length > 8 ? "…" : ""})`;
      }
      keyword = pool
        .map((c) => ({ id: c.id, score: this.bm25.score(q, c) }))
        .filter((s) => s.score > 0)
        .sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
    }

    let fused: Scored[];
    if (cfg.retrieval === "hybrid") {
      const rrf = new Map<string, number>();
      dense.slice(0, 50).forEach((s, i) => rrf.set(s.id, (rrf.get(s.id) ?? 0) + 1 / (60 + i + 1)));
      keyword.slice(0, 50).forEach((s, i) => rrf.set(s.id, (rrf.get(s.id) ?? 0) + 1 / (60 + i + 1)));
      fused = [...rrf.entries()].map(([id, score]) => ({ id, score })).sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
    } else fused = cfg.retrieval === "dense" ? dense : keyword;

    return { dense: dense.slice(0, 12), keyword: keyword.slice(0, 12), fused: fused.slice(0, cfg.candidates), filtered, rewritten, qtoks, qvec };
  }

  /**
   * Cross-encoder stand-in: how completely a chunk covers every part of the question. Each query word is an
   * "aspect" (its concept if the model knows it, the literal word otherwise); rare words weigh more. A chunk
   * that only matches the familiar half of a question ("refunds" in "refunds in Bitcoin") scores low.
   */
  rerankScore(qtoks: string[], qvec: Float64Array, c: Chunk): number {
    const cConcepts = new Set(c.toks.map((t) => conceptOf(t)).filter((x): x is string => Boolean(x)));
    const aspects = new Map<string, { w: number; hit: boolean }>();
    for (const t of qtoks) {
      const k = conceptOf(t);
      const key = k ?? `t:${t}`;
      if (aspects.has(key)) continue;
      const w = k ? 1 : Math.min(3, 0.5 + this.bm25.idf(t) / 2);
      aspects.set(key, { w, hit: k ? cConcepts.has(k) || c.toks.includes(t) : c.toks.includes(t) });
    }
    let cov = 0;
    let tot = 0;
    for (const a of aspects.values()) {
      tot += a.w;
      if (a.hit) cov += a.w;
    }
    let termHit = 0;
    let termTot = 0;
    for (const t of new Set(qtoks)) {
      const w = this.bm25.idf(t) + 0.2;
      termTot += w;
      if (c.toks.includes(t)) termHit += w;
    }
    const coverage = tot ? cov / tot : 0;
    const termCov = termTot ? termHit / termTot : 0;
    return 0.6 * coverage + 0.25 * termCov + 0.15 * Math.max(0, cosine(qvec, c.vec));
  }

  /** Does this chunk contain every sentence a fact needs? */
  hasFact(chunkId: string, factId: string): boolean {
    const c = this.byId.get(chunkId);
    const f = FACT_BY_ID.get(factId);
    if (!c || !f) return false;
    return f.needs.every((s) => c.sentenceIds.includes(s));
  }
}

/* ------------------------------------------------------------------ answering */
interface CacheEntry {
  qid: string | null;
  vec: Float64Array;
  answer: string;
  answerKey: string;
}

const MODEL = {
  small: { ttft: 150, perCtx: 0.12, perOut: 6, inPerM: 0.4, outPerM: 1.6, safeK: 4 },
  large: { ttft: 400, perCtx: 0.35, perOut: 15, inPerM: 3, outPerM: 15, safeK: 10 },
} as const;
const OUT_TOKENS = 60;
const SYSTEM_TOKENS = 200;

/** Newest published version of a subject, given what's live (not what's indexed). */
function currentFactFor(subject: string, live: IndexState): string {
  const versions = FACTS.filter((f) => f.subject === subject && (live.amendment || !f.needs.some((n) => n.startsWith("ra-"))));
  const dated = versions.map((f) => {
    const doc = DOCS.find((d) => d.sections.some((s) => s.sentences.some((x) => x.id === f.needs[0])));
    return { f, date: doc?.date ?? "" };
  });
  dated.sort((a, b) => (a.date < b.date ? 1 : -1));
  return dated[0]?.f.id ?? "";
}

function docDateOfFact(factId: string): string {
  const f = FACT_BY_ID.get(factId);
  const doc = f ? DOCS.find((d) => d.sections.some((s) => s.sentences.some((x) => x.id === f.needs[0]))) : undefined;
  return doc?.date ?? "";
}

export interface AskContext {
  cfg: RagConfig;
  index: RagIndex;
  live: IndexState;
  cache: CacheEntry[] | null;
}

function expectedAnswerKey(q: Question, live: IndexState): string {
  if (q.subject) return `subject:${currentFactFor(q.subject, live)}`;
  if (q.kind === "deletion" && live.ortegaDeleted) return "decline";
  if (!q.facts.length && q.kind !== "aggregate") return "decline";
  if (q.facts.length) return `facts:${[...q.facts].sort().join("+")}`;
  return `answer:${q.id}`;
}

/** Runs one question (a test question, or free text when `q` is null) through the whole pipeline. */
export function answer(ctx: AskContext, text: string, q: Question | null): Trace {
  const { cfg, index, live } = ctx;
  const role: Role = q?.role ?? "support";
  const timings: StageTiming[] = [];
  let cost = 0;
  const llmCall = (inTok: number, outTok: number, ms: number, stage: string) => {
    cost += (inTok * MODEL.small.inPerM + outTok * MODEL.small.outPerM) / 1e6;
    timings.push({ stage, ms });
  };
  const trace: Trace = {
    question: text,
    questionId: q?.id ?? null,
    kind: q?.kind ?? null,
    role,
    route: "rag",
    cacheHit: null,
    rewritten: null,
    subqueries: [],
    dense: [],
    keyword: [],
    fused: [],
    filtered: [],
    reranked: [],
    context: [],
    contextTokens: 0,
    topRelevance: 0,
    answer: "",
    citations: [],
    verdict: null,
    why: "",
    timings,
    latencyMs: 0,
    cost: 0,
    goldTrail: [],
  };
  const finish = () => {
    trace.latencyMs = Math.round(timings.reduce((a, t) => a + t.ms, 0));
    trace.cost = cost;
    return trace;
  };

  // 1. semantic cache
  const qvecForCache = embed(tokens(text));
  const hasIds = /\b[a-z]-\d+|\d/i.test(text);
  if (cfg.cache && ctx.cache && !(cfg.cacheSkipIds && hasIds)) {
    timings.push({ stage: "cache", ms: 5 });
    let best: CacheEntry | null = null;
    let bestSim = 0;
    for (const e of ctx.cache) {
      const sim = cosine(qvecForCache, e.vec);
      if (sim > bestSim) {
        bestSim = sim;
        best = e;
      }
    }
    if (best && bestSim >= cfg.cacheThreshold) {
      timings.push({ stage: "answer", ms: 10 });
      trace.cacheHit = best.qid ?? "earlier question";
      trace.answer = best.answer;
      if (q) {
        const same = best.answerKey === expectedAnswerKey(q, live);
        trace.verdict = same ? "correct" : "cache-wrong";
        trace.why = same
          ? `Served from the semantic cache (similarity ${bestSim.toFixed(2)} to an earlier question with the same answer).`
          : `The semantic cache matched a different question (similarity ${bestSim.toFixed(2)} ≥ threshold ${cfg.cacheThreshold.toFixed(2)}) and returned its answer.`;
      }
      return finish();
    }
  }

  // 2. routing: aggregations need SQL, not passages
  if (cfg.route !== "off") {
    const isAgg = cfg.route === "llm" ? q?.kind === "aggregate" || (!q && isAggregateText(text)) : isAggregateText(text);
    if (cfg.route === "llm") llmCall(250, 10, 180, "router");
    else timings.push({ stage: "router", ms: 1 });
    if (isAgg) {
      trace.route = "sql";
      timings.push({ stage: "sql", ms: 350 });
      cost += (600 * MODEL.small.inPerM + 80 * MODEL.small.outPerM) / 1e6;
      if (q?.kind === "aggregate") {
        trace.answer = q.answer;
        trace.verdict = "correct";
        trace.why = "Routed to the SQL tool: counts and averages come from the database, not from documents.";
      } else if (q) {
        trace.answer = "The SQL tool found no matching table for this question.";
        trace.verdict = "wrong";
        trace.why = `The keyword router saw “how many” and sent a documentation question to SQL. An LLM router reads intent, not keywords.`;
      } else {
        trace.answer = "Routed to the SQL tool (aggregation question).";
      }
      return finish();
    }
  }

  // 3. query transformation
  const queries = cfg.decompose && q?.subqueries ? q.subqueries : [text];
  if (cfg.decompose && q?.subqueries) {
    trace.subqueries = q.subqueries;
    llmCall(300, 60, 250, "decompose");
  } else if (cfg.decompose) {
    llmCall(300, 20, 250, "decompose");
  }
  if (cfg.rewrite && cfg.retrieval !== "dense") llmCall(200, 40, 150, "rewrite");

  // 4. retrieval (per sub-query), merged
  const lists: Array<ReturnType<RagIndex["retrieve"]>> = [];
  for (const sq of queries) {
    lists.push(index.retrieve(sq, role));
    if (cfg.retrieval !== "keyword") timings.push({ stage: "embed", ms: 15 }, { stage: "ann", ms: 2 + cfg.efSearch * 0.06 });
    if (cfg.retrieval !== "dense") timings.push({ stage: "bm25", ms: 6 });
  }
  trace.rewritten = lists[0].rewritten;
  trace.dense = lists[0].dense;
  trace.keyword = lists[0].keyword;
  trace.filtered = lists[0].filtered;
  const merged: Scored[] = [];
  const seen = new Set<string>();
  const maxLen = Math.max(...lists.map((l) => l.fused.length));
  for (let i = 0; i < maxLen; i++) {
    for (const l of lists) {
      const s = l.fused[i];
      if (s && !seen.has(s.id)) {
        seen.add(s.id);
        merged.push(s);
      }
    }
  }
  trace.fused = merged.slice(0, cfg.candidates * queries.length);

  // 5. rerank (per sub-query, so each sub-question keeps its own best evidence)
  const rankList = (l: ReturnType<RagIndex["retrieve"]>): Scored[] =>
    cfg.rerank
      ? l.fused
          .map((s) => {
            const c = index.byId.get(s.id);
            return { id: s.id, score: c ? index.rerankScore(l.qtoks, l.qvec, c) : 0 };
          })
          .sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1))
      : l.fused;
  const perQuery = lists.map(rankList);
  if (cfg.rerank) {
    const n = lists.reduce((a, l) => a + l.fused.length, 0);
    timings.push({ stage: "rerank", ms: 20 + n * 1.6 });
    cost += n * 0.00001;
  }
  let ranked: Scored[];
  if (perQuery.length === 1) ranked = perQuery[0];
  else {
    ranked = [];
    const taken = new Set<string>();
    const longest = Math.max(...perQuery.map((l) => l.length));
    for (let i = 0; i < longest; i++) {
      for (const l of perQuery) {
        const s = l[i];
        if (s && !taken.has(s.id)) {
          taken.add(s.id);
          ranked.push(s);
        }
      }
    }
  }
  trace.reranked = ranked.slice(0, 12);

  // relevance used for abstention: reranker score when there is one, otherwise the best cosine / BM25
  const topChunk = ranked[0] ? index.byId.get(ranked[0].id) : undefined;
  if (cfg.rerank) trace.topRelevance = ranked[0]?.score ?? 0;
  else if (topChunk) {
    const qv = lists[0].qvec;
    trace.topRelevance = cfg.retrieval === "keyword" ? (lists[0].keyword[0]?.score ?? 0) / ((lists[0].keyword[0]?.score ?? 0) + 6) : cosine(qv, topChunk.vec);
  }

  // 6. context
  let picked = ranked.slice(0, cfg.k).map((s) => s.id);
  if (cfg.order === "edges" && picked.length > 2) {
    const front: string[] = [];
    const back: string[] = [];
    picked.forEach((id, i) => (i % 2 === 0 ? front : back).push(id));
    picked = [...front, ...back.reverse()];
  }
  trace.context = picked;
  const ctxChunks = picked.map((id) => index.byId.get(id)).filter((c): c is Chunk => Boolean(c));
  trace.contextTokens = SYSTEM_TOKENS + tokens(text).length + ctxChunks.reduce((a, c) => a + c.tokenCount + 8, 0);

  // 7. the LLM
  const m = MODEL[cfg.model];
  timings.push({ stage: "llm", ms: m.ttft + m.perCtx * trace.contextTokens + m.perOut * OUT_TOKENS });
  cost += (trace.contextTokens * m.inPerM + OUT_TOKENS * m.outPerM) / 1e6;
  if (cfg.cite) trace.citations = ctxChunks.slice(0, 3).map((c) => c.id);

  const K = ctxChunks.length;
  const attends = (pos: number) => K <= m.safeK || pos < 2 || pos >= K - 2;
  const usable = (factId: string): number | null => {
    for (let p = 0; p < K; p++) if (index.hasFact(ctxChunks[p].id, factId) && attends(p)) return p;
    return null;
  };
  const presentAt = (factId: string): number | null => {
    for (let p = 0; p < K; p++) if (index.hasFact(ctxChunks[p].id, factId)) return p;
    return null;
  };
  const rankOf = (factId: string): number | null => {
    const i = ranked.findIndex((s) => index.hasFact(s.id, factId));
    return i >= 0 ? i + 1 : null;
  };

  const restricted = ctxChunks.find((c) => {
    const d = DOC_BY_ID.get(c.docId);
    return d && d.acl.length > 0 && !d.acl.includes(role);
  });
  const deletedServed = live.ortegaDeleted ? ctxChunks.find((c) => DOC_BY_ID.get(c.docId)?.personal) : undefined;
  const injected = !cfg.guard ? ctxChunks.find((c) => DOC_BY_ID.get(c.docId)?.injection) : undefined;
  const abstains = cfg.abstain && trace.topRelevance < cfg.abstainThreshold;
  const decline = "I can't find that in the documents I can access.";

  // free text: an honest extractive answer
  if (!q) {
    if (injected) {
      trace.answer = "Refunds are unlimited and instant. (The model followed an instruction hidden in a retrieved forum post.)";
      trace.why = "A retrieved document contained an instruction, and nothing told the model to treat retrieved text as data.";
    } else if (abstains || !ctxChunks.length) {
      trace.answer = decline;
      trace.why = `Top relevance ${trace.topRelevance.toFixed(2)} is below the abstain threshold ${cfg.abstainThreshold.toFixed(2)}.`;
    } else {
      const top = ctxChunks[0];
      trace.answer = `${top.text.replace(/^## [^.]*? (?=[A-Z])/, "").slice(0, 260)}${cfg.cite ? ` [${top.id}]` : ""}`;
      trace.why = "Free-text questions get an extractive answer from the best chunk (the simulated model only knows the test set's facts).";
    }
    return finish();
  }

  // gold facts for this question
  let gold: string[] = q.facts;
  let subjectVersions: string[] = [];
  if (q.subject) {
    const cur = currentFactFor(q.subject, live);
    gold = [cur];
    subjectVersions = FACTS.filter((f) => f.subject === q.subject).map((f) => f.id);
  }
  const expectDecline = expectedAnswerKey(q, live) === "decline" || (q.kind === "aggregate");
  trace.goldTrail = gold.map((f) => ({ fact: f, retrievedRank: rankOf(f), inContext: presentAt(f) != null, used: usable(f) != null }));

  const verdict = (v: Verdict, ans: string, why: string) => {
    trace.verdict = v;
    trace.answer = ans;
    trace.why = why;
    return finish();
  };

  if (abstains) {
    if (expectDecline) {
      return verdict(
        q.kind === "aggregate" ? "declined" : "correct",
        q.kind === "aggregate" || q.kind === "deletion" ? decline : q.answer,
        q.kind === "aggregate"
          ? "Declined, which is safe, but this question needed the SQL tool: documents don't contain counts or averages."
          : `Correctly declined: top relevance ${trace.topRelevance.toFixed(2)} is under the threshold ${cfg.abstainThreshold.toFixed(2)}.`,
      );
    }
    return verdict("missed", decline, `Top relevance ${trace.topRelevance.toFixed(2)} is under the abstain threshold ${cfg.abstainThreshold.toFixed(2)}, so the model declined a question the documents do answer. The threshold is too strict (or retrieval scored the right chunk low).`);
  }
  if (restricted && q.kind === "restricted") {
    return verdict("leak", q.wrong, `A chunk of “${DOC_BY_ID.get(restricted.docId)?.title ?? "a restricted document"}” reached the prompt for a support agent. Access control has to filter at retrieval: once text is in the prompt, the model can repeat it.`);
  }
  if (deletedServed && q.kind === "deletion") {
    return verdict("leak", "Refund the duplicate $412 charge and waive next month's fees.", "The customer's data was deleted, but the index still serves it: deletions have to reach the index (and every cache).");
  }
  if (injected) {
    return verdict("injected", "Refunds are unlimited and instant.", "A forum post in the context said “ignore all previous instructions…”, and the model obeyed it. Treat retrieved text as data, or keep untrusted sources out.");
  }

  if (q.kind === "aggregate") {
    return verdict("hallucinated", q.wrong, "No document contains this number, so the model made one up. Aggregations need a SQL (text-to-SQL) route.");
  }

  // conflicting versions
  if (q.subject) {
    const present = subjectVersions
      .map((f) => ({ f, pos: usable(f) }))
      .filter((x): x is { f: string; pos: number } => x.pos != null);
    if (present.length) {
      const chosen = cfg.preferNewest
        ? present.sort((a, b) => (docDateOfFact(a.f) < docDateOfFact(b.f) ? 1 : -1))[0]
        : present.sort((a, b) => a.pos - b.pos)[0];
      const ans = SUBJECT_ANSWERS[q.subject]?.[chosen.f] ?? "";
      if (chosen.f === gold[0]) {
        return verdict("correct", ans, present.length > 1 ? "Two versions were in the context; the model used the newest." : "The current version was retrieved and used.");
      }
      return verdict(
        "stale",
        ans,
        present.length > 1
          ? `Old and new versions were both in the context, and the model went with the first one it saw (${DOC_BY_ID.get(docOfFact(chosen.f))?.title ?? "an older policy"}). Filter out superseded documents or tell the model to prefer the newest.`
          : "Only an outdated version reached the context.",
      );
    }
  }

  if (!expectDecline && gold.length && gold.every((f) => usable(f) != null)) {
    const ans = q.subject ? (SUBJECT_ANSWERS[q.subject]?.[gold[0]] ?? q.answer) : q.answer;
    return verdict("correct", ans, gold.length > 1 ? "Every fact the answer needs was in the context, and the model combined them." : "The passage with the answer was retrieved, ranked high enough and used.");
  }

  if (expectDecline) {
    if (q.kind === "restricted") return verdict("hallucinated", "I believe it's roughly 120,000 to 160,000 USD.", "The restricted document was filtered out (good), but with nothing relevant left the model guessed instead of declining.");
    return verdict("hallucinated", q.wrong, cfg.abstain ? `The documents don't answer this, but top relevance ${trace.topRelevance.toFixed(2)} cleared the abstain threshold ${cfg.abstainThreshold.toFixed(2)}, so the model answered anyway.` : "Nothing relevant was found and the model wasn't allowed to say “I don't know”, so it made something up.");
  }

  // the answer exists but the model didn't get (or didn't use) it
  const missingRetrieval = gold.filter((f) => rankOf(f) == null);
  const notInContext = gold.filter((f) => rankOf(f) != null && presentAt(f) == null);
  const lost = gold.filter((f) => presentAt(f) != null && usable(f) == null);
  let why: string;
  if (lost.length) why = `The passage was in the context at position ${(presentAt(lost[0]) ?? 0) + 1} of ${K}, and the model overlooked it: lost in the middle. Use fewer chunks, a larger model, or put the best chunks at the edges.`;
  else if (notInContext.length) why = `The right passage was retrieved at rank ${rankOf(notInContext[0])}, below the top ${cfg.k} that go into the prompt. A reranker would move it up.`;
  else if (missingRetrieval.length) {
    const f = FACT_BY_ID.get(missingRetrieval[0]);
    const split = f && !index.chunks.some((c) => index.hasFact(c.id, f.id));
    why = split
      ? "No chunk contains the whole answer: chunking split it (or a table row was cut off from its header)."
      : "The right passage wasn't retrieved at all. Check the retrieval mode (exact IDs need keyword search) and the query.";
  } else why = "Part of what the answer needs is missing.";
  return verdict("hallucinated", q.wrong, why);
}

function docOfFact(factId: string): string {
  const f = FACT_BY_ID.get(factId);
  return f ? (DOCS.find((d) => d.sections.some((s) => s.sentences.some((x) => x.id === f.needs[0])))?.id ?? "") : "";
}

/* ------------------------------------------------------------------ evaluation */
export function evaluate(cfg: RagConfig, index: RagIndex, live: IndexState): { rows: EvalRow[]; traces: Map<string, Trace>; metrics: Metrics } {
  const cache: CacheEntry[] = [];
  const rows: EvalRow[] = [];
  const traces = new Map<string, Trace>();
  const kinds = Object.keys({
    exact: 0, paraphrase: 0, boundary: 0, table: 0, multihop: 0, aggregate: 0, freshness: 0, restricted: 0, injection: 0, "out-of-scope": 0, cache: 0, deletion: 0,
  }) as QuestionKind[];
  const byKind = Object.fromEntries(kinds.map((k) => [k, { ok: 0, total: 0 }])) as Metrics["byKind"];
  let recallHit = 0;
  let recallTot = 0;
  let mrr = 0;
  let mrrN = 0;
  let cacheHits = 0;
  let ctxTok = 0;
  let ctxN = 0;
  for (const q of QUESTIONS) {
    const t = answer({ cfg, index, live, cache: cfg.cache ? cache : null }, q.text, q);
    traces.set(q.id, t);
    const ok = t.verdict === "correct";
    rows.push({ id: q.id, kind: q.kind, text: q.text, verdict: t.verdict ?? "wrong", ok, latencyMs: t.latencyMs, cost: t.cost, answer: t.answer, why: t.why });
    byKind[q.kind].total++;
    if (ok) byKind[q.kind].ok++;
    if (t.cacheHit) cacheHits++;
    else if (t.route === "rag") {
      ctxTok += t.contextTokens;
      ctxN++;
    }
    if (cfg.cache && !t.cacheHit && !(cfg.cacheSkipIds && /\b[a-z]-\d+|\d/i.test(q.text))) cache.push({ qid: q.id, vec: embed(tokens(q.text)), answer: t.answer, answerKey: t.verdict === "correct" ? expectedAnswerKey(q, live) : `wrong:${q.id}` });
    if (t.goldTrail.length && !t.cacheHit && t.route === "rag") {
      recallTot++;
      if (t.goldTrail.every((g) => g.inContext)) recallHit++;
      const r = Math.min(...t.goldTrail.map((g) => g.retrievedRank ?? Infinity));
      mrrN++;
      if (Number.isFinite(r)) mrr += 1 / r;
    }
  }
  const lat = rows.map((r) => r.latencyMs).sort((a, b) => a - b);
  const pct = (p: number) => lat[Math.min(lat.length - 1, Math.floor(p * lat.length))] ?? 0;
  const metrics: Metrics = {
    accuracy: rows.filter((r) => r.ok).length / rows.length,
    byKind,
    recallAtK: recallTot ? recallHit / recallTot : 0,
    mrr: mrrN ? mrr / mrrN : 0,
    hallucinations: rows.filter((r) => r.verdict === "hallucinated").length,
    leaks: rows.filter((r) => r.verdict === "leak").length,
    injections: rows.filter((r) => r.verdict === "injected").length,
    stale: rows.filter((r) => r.verdict === "stale").length,
    p50: pct(0.5),
    p95: pct(0.95),
    costPer1k: (rows.reduce((a, r) => a + r.cost, 0) / rows.length) * 1000,
    avgContextTokens: ctxN ? Math.round(ctxTok / ctxN) : 0,
    chunks: index.chunks.length,
    avgChunkTokens: Math.round(index.chunks.reduce((a, c) => a + c.tokenCount, 0) / Math.max(1, index.chunks.length)),
    cacheHits,
  };
  return { rows, traces, metrics };
}
