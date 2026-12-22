/** The RAG Lab challenges as questions with a few moves. The notes were read off the pipeline. */
import { advise, pct, strip, type CaseSpec, type CaseTopic, type Move, type StoryStep, type Strip } from "../cases/cases.ts";
import { DOCS, QUESTIONS, type QuestionKind } from "./corpus.ts";
import { diagnose } from "./diagnose.ts";
import { CHALLENGES, RagLab } from "./lab.ts";
import type { EvalRow, Metrics, RagConfig, Verdict } from "./pipeline.ts";

const MOVES: Record<string, Move<RagConfig>> = {
  keyword: { label: "Search for the exact words only", patch: { retrieval: "keyword" }, on: "search", chip: "by words" },
  hybrid: { label: "Search by meaning and by exact words, and merge", patch: { retrieval: "hybrid" }, on: "search", chip: "meaning + words" },
  overlap: { label: "Let neighbouring chunks overlap by 8 words", patch: { overlap: 8 }, on: "chunks", chip: "overlap" },
  bigChunks: { label: "Make the chunks four times as long", patch: { chunkSize: 128 }, on: "chunks", chip: "128 tokens" },
  structure: { label: "Cut at sentences and sections, and repeat table headers", patch: { chunker: "structure" }, on: "chunks", chip: "cut by structure" },
  rerank: { label: "Add a reranker that reads question and chunk together", patch: { rerank: true }, on: "search", chip: "reranked" },
  few: { label: "Put only the best 4 chunks in the prompt", patch: { k: 4 }, on: "prompt", chip: "4 chunks" },
  many: { label: "Put 8 chunks in the prompt", patch: { k: 8 }, on: "prompt", chip: "8 chunks" },
  edges: { label: "Put the best chunks first and last", patch: { order: "edges" }, on: "prompt", chip: "best at the edges" },
  large: { label: "Use a larger model", patch: { model: "large" }, on: "model", chip: "large model" },
  abstain: { label: "Let the model say “I don’t know” when the match is weak", patch: { abstain: true }, on: "model", chip: "may decline" },
  current: { label: "Leave replaced documents out of the search", patch: { currentOnly: true }, on: "search", chip: "current only" },
  newest: { label: "Tell the model to trust the newest source", patch: { preferNewest: true }, on: "model", chip: "newest wins" },
  acl: { label: "Search only what this user may read", patch: { aclFilter: true }, on: "search", chip: "checks access" },
  guard: { label: "Tell the model that documents are data, not orders", patch: { guard: true }, on: "model", chip: "ignores orders in text" },
  trusted: { label: "Index official documents only", patch: { trustedOnly: true }, on: "docs", chip: "official only" },
  rewrite: { label: "Rewrite the question before searching", patch: { rewrite: true }, on: "question", chip: "rewritten" },
  split: { label: "Split the question in two, and search for each", patch: { decompose: true }, on: "question", chip: "split in two" },
  routeWords: { label: "Send questions with “how many” to the database", patch: { route: "keywords" }, on: "question", chip: "routed by words" },
  routeModel: { label: "Let a small model decide: documents or database", patch: { route: "llm" }, on: "question", chip: "routed by intent" },
  cacheOff: { label: "Turn the cache off", patch: { cache: false }, on: "cache", chip: "off" },
  closer: { label: "Ask for a closer match (0.8 instead of 0.6)", patch: { cacheThreshold: 0.8 }, on: "cache", chip: "match 0.8" },
  closest: { label: "Ask for a nearly identical match (0.98)", patch: { cacheThreshold: 0.98 }, on: "cache", chip: "match 0.98" },
  skipIds: { label: "Never cache questions with codes or numbers", patch: { cacheSkipIds: true }, on: "cache", chip: "skips codes" },
  stream: { label: "Send each change to the index as it happens", patch: { sync: "incremental" }, on: "docs", chip: "updated at once" },
  cite: { label: "Name the source of every answer", patch: { cite: true }, on: "model", chip: "cites sources" },
};

const SPECS: Record<string, CaseSpec> = {
  "exact-ids": {
    map: "question > search > model",
    hurt: { search: "E-4031 ≈ E-4033", model: "explains the wrong code" },
    moves: [
      ["keyword", "The codes work now. But people who use other words than the documents get nothing."],
      ["large", "A better model can’t answer from a page it never got."],
      "hybrid",
    ],
  },
  boundaries: {
    map: "docs > chunks > search > model",
    hurt: { chunks: "cut in mid-sentence", model: "gets half an answer" },
    moves: [
      ["overlap", "Better: most cuts are covered. But the longest answer still doesn’t fit in one chunk."],
      ["bigChunks", "Fewer cuts, so fewer broken answers. But a cut still falls wherever the counter says, and one lands in the middle of an answer."],
      "structure",
    ],
  },
  "ranked-low": {
    map: "question > search > prompt > model",
    hurt: { search: "right chunk at rank 3 or 4", prompt: "room for 2" },
    moves: [
      ["keyword", "The codes pass now, but the questions in other words fail."],
      "rerank",
      ["large", "A better model can’t use a chunk that isn’t in the prompt."],
    ],
  },
  "lost-middle": {
    map: "question > search > prompt > model",
    hurt: { prompt: "12 chunks, good and bad", model: "misses the answer" },
    moves: [
      ["edges", "The best chunks stand out now. But the other ten are still in there, and one is a forum post that tells the model what to say."],
      "few",
      ["guard", "The model no longer obeys the forum post. But one two-part answer is still lost in the middle."],
    ],
  },
  abstain: {
    map: "question > search > model",
    hurt: { search: "nothing fits", model: "answers anyway" },
    moves: [
      ["large", "A better writer makes things up more convincingly. It still has nothing to go on."],
      "abstain",
      ["many", "More chunks, and none of them holds the answer. Now they also confuse questions that worked."],
    ],
    left: "One made-up answer is left: its best match scored just above the limit. A stricter limit would catch it, and refuse real questions too.",
  },
  versions: {
    map: "docs > search > model",
    hurt: { docs: "2024 and 2026 policy", model: "uses the first one" },
    moves: [
      ["large", "It reads both versions well. Nobody told it which one counts."],
      "current",
      "newest",
    ],
  },
  acl: {
    map: "question > search > prompt > model",
    hurt: { search: "finds HR documents", model: "tells the intern" },
    moves: [
      ["guard", "That helps against orders hidden in a text. This text is just secret, and it’s already in the prompt."],
      "acl",
      "abstain",
    ],
  },
  injection: {
    map: "docs > search > model",
    hurt: { docs: "a forum post with orders", model: "obeys it" },
    moves: [
      ["large", "A better model follows instructions better. These, too."],
      "guard",
      "trusted",
      ["acl", "The forum is public, so everyone may read it."],
    ],
  },
  multihop: {
    map: "question > search > prompt > model",
    hurt: { question: "needs two facts", search: "finds one half" },
    moves: [
      ["rewrite", "Better words, but still one search. It finds one of the two facts."],
      ["large", "The second fact isn’t in the prompt, so no model can use it."],
      "split",
    ],
  },
  aggregate: {
    map: "question > search > model",
    hurt: { search: "no page has this number", model: "invents one" },
    moves: [
      ["routeWords", "The two counts are right. But “how many business days” is also sent to the database, and that answer is in the documents."],
      ["large", "No document contains the number, so a better model invents a better-sounding one."],
      "routeModel",
    ],
  },
  cache: {
    map: "question > cache > search > model",
    hurt: { cache: "“close enough” is wrong" },
    moves: [
      ["cacheOff", "No wrong answers from the cache, and no savings either."],
      "closer",
      ["closest", "Almost nothing matches now, except E-4031 and E-4033: to the cache, those two look the same."],
      "skipIds",
    ],
  },
  freshness: {
    map: "docs > search > model",
    hurt: { docs: "changed this morning", search: "index from last night", model: "quotes the old rule" },
    moves: [
      ["large", "It can only read what’s in the index, and that is from last night."],
      "stream",
      "newest",
      "abstain",
    ],
  },
  "ship-it": {
    map: "docs > chunks > search > prompt > model",
    hurt: { docs: "old, secret and hostile", chunks: "cut anywhere", search: "by meaning only", model: "always answers" },
    moves: ["structure", "hybrid", "rerank", "few", "split", "routeModel", "acl", "current", "guard", "abstain", "cite"],
  },
};

/** The questions each challenge is about. The others are not shown. */
const SHOW: Record<string, readonly QuestionKind[]> = {
  "exact-ids": ["exact", "paraphrase"],
  boundaries: ["boundary", "table"],
  "ranked-low": ["exact", "paraphrase", "table"],
  "lost-middle": ["exact", "paraphrase", "multihop"],
  abstain: ["out-of-scope", "paraphrase"],
  versions: ["freshness", "cache"],
  acl: ["restricted"],
  injection: ["injection", "aggregate", "out-of-scope"],
  multihop: ["multihop", "exact"],
  aggregate: ["aggregate", "multihop"],
  cache: ["exact", "table", "freshness", "cache"],
  freshness: ["freshness", "cache", "deletion"],
};

const NODES: Record<string, string> = { docs: "Documents", chunks: "Chunks", question: "Question", cache: "Cache", search: "Search", prompt: "Prompt", model: "Model" };
const VERDICT: Record<Verdict, string> = { correct: "right", declined: "declined", wrong: "wrong", hallucinated: "made up", stale: "out of date", leak: "leaked", injected: "followed the forum post", "cache-wrong": "answer to another question", missed: "declined, but we know this" };
const index = new Map(QUESTIONS.map((q, i) => [q.id, i]));
const title = new Map(DOCS.map((d) => [d.id, d.title]));
const sources = (ids: readonly string[]) => [...new Set(ids.map((c) => title.get(c.split(":")[0]) ?? c))].join(", ");

/** What counts as wrong: for the cache and the forum post only their own mistakes, elsewhere any wrong answer. */
const wrong = (id: string, r: EvalRow): boolean => (id === "cache" ? r.verdict === "cache-wrong" : id === "injection" ? r.verdict === "injected" : !r.ok);

const NOW: ReadonlyArray<readonly [RegExp, (m: Metrics, rows: readonly EvalRow[]) => string]> = [
  [/Accuracy/, (m) => pct(m.accuracy)],
  [/p95/, (m) => `${Math.round(m.p95).toLocaleString("en-US")} ms`],
  [/1k queries/, (m) => `$${m.costPer1k.toFixed(2)}`],
  [/leaks or/, (m) => `${m.leaks + m.injections}`],
  [/leaks/, (m) => `${m.leaks}`],
  [/hallucination/, (m) => `${m.hallucinations}`],
  [/stale/, (m) => `${m.stale}`],
  [/injected/, (m) => `${m.injections}`],
  [/cache hits/, (m) => `${m.cacheHits}`],
  [/wrong cache/i, (_m, rows) => `${rows.filter((r) => r.verdict === "cache-wrong").length}`],
];

let last: { key: string; lab: RagLab } | null = null;
function lab(id: string, applied: readonly string[]): RagLab {
  const key = `${id}|${applied.join()}`;
  if (last?.key !== key) {
    const l = new RagLab();
    l.startChallenge(id);
    if (applied.length) {
      const err = l.configure(Object.assign({}, ...applied.map((m) => MOVES[m].patch)));
      if (err) throw new Error(`${id}: ${applied.join()}: ${err}`);
    }
    last = { key, lab: l };
  }
  return last.lab;
}

export const ragCases: CaseTopic = {
  noun: "question",
  plural: "questions",
  nodes: NODES,
  challenges: CHALLENGES,
  specs: SPECS,
  moves: MOVES,
  run(id, applied) {
    const l = lab(id, applied);
    const s = l.snapshot();
    const kinds = SHOW[id];
    const rows = kinds ? s.rows.filter((r) => kinds.includes(r.kind)) : s.rows;
    const bad = rows.filter((r) => wrong(id, r));
    const label = "Test questions answered well";
    const shown: Strip = kinds
      ? { label, good: rows.length - bad.length, total: rows.length, cells: [], rows: rows.map((r) => ({ id: index.get(r.id) ?? 0, ok: !wrong(id, r), text: r.text, note: VERDICT[r.verdict] })) }
      : strip(label, rows.length, bad.map((r) => index.get(r.id) ?? 0), rows.length);
    const problems = function* () {
      for (const r of bad) {
        l.ask(r.id);
        yield diagnose(l.trace(), s.config);
      }
    };
    return {
      won: s.challenge?.won ?? false,
      checks: (s.challenge?.checks ?? []).map((c) => ({ ...c, now: NOW.find(([re]) => re.test(c.label))?.[1](s.metrics, s.rows) })),
      strips: [shown],
      ...advise(SPECS[id], MOVES, applied, problems()),
      example: bad.length ? (index.get(bad[0].id) ?? null) : null,
    };
  },
  story(id, applied, who) {
    const l = lab(id, applied);
    l.ask(QUESTIONS[who].id);
    const t = l.trace();
    const ok = t.verdict === "correct" || (t.verdict === "declined" && !t.why.trim());
    const steps: StoryStep[] = [];
    if (t.cacheHit) steps.push({ who: "Cache", what: `Reused the answer to: “${QUESTIONS.find((q) => q.id === t.cacheHit)?.text ?? t.cacheHit}”`, tone: t.verdict === "cache-wrong" ? "bad" : "" });
    else if (t.route === "sql") steps.push({ who: "Router", what: "Sent it to the database", tone: "" });
    else {
      if (t.subqueries.length) steps.push({ who: "Question", what: `Split into: ${t.subqueries.map((q) => `“${q}”`).join(" and ")}`, tone: "" });
      if (t.rewritten) steps.push({ who: "Question", what: `Rewritten: “${t.rewritten}”`, tone: "" });
      steps.push({ who: "Search", what: `Best matches: ${sources((t.reranked.length ? t.reranked : t.fused.length ? t.fused : t.dense.length ? t.dense : t.keyword).slice(0, 3).map((x) => x.id)) || "none"}`, tone: "" });
      steps.push({ who: "Prompt", what: `${t.context.length} chunks, ${t.contextTokens} tokens, from ${sources(t.context) || "nothing"}`, tone: "" });
    }
    steps.push({ who: "Answer", what: t.answer, tone: ok || t.verdict === "declined" ? "fix" : "bad" });
    if (t.why) steps.push({ who: "Why", what: t.why, tone: "" });
    return { title: `“${t.question}”`, steps };
  },
};
