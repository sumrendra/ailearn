import { test } from "node:test";
import assert from "node:assert/strict";
import { QUESTIONS } from "./corpus.ts";
import { DEFAULT_CONFIG, RagIndex, chunkDoc, cosine, embed, evaluate, tokens, type RagConfig } from "./pipeline.ts";
import { DOCS } from "./corpus.ts";
import { CHALLENGES, RagLab } from "./lab.ts";

const live = { amendment: false, ortegaDeleted: false };
const run = (patch: Partial<RagConfig>, state = live) => {
  const cfg = { ...DEFAULT_CONFIG, ...patch };
  return evaluate(cfg, new RagIndex(cfg, state), state);
};
const GOOD: Partial<RagConfig> = { chunker: "structure", chunkSize: 64, retrieval: "hybrid", rerank: true, k: 4 };

test("tokenizer keeps error codes whole and normalises words", () => {
  assert.deepEqual(tokens("What does error E-4031 mean?"), ["error", "e-4031", "mean"]);
  assert.deepEqual(tokens("Refunds above $5,000"), ["refund", "above", "$5000"]);
});

test("the toy embedding puts paraphrases close and makes distinct error codes identical", () => {
  const a = embed(tokens("How do I get my money back for a card purchase?"));
  const b = embed(tokens("Card payments can be refunded within 30 days."));
  const c = embed(tokens("Will it rain in Toronto tomorrow?"));
  assert.ok(cosine(a, b) > cosine(a, c) + 0.3);
  assert.equal(cosine(embed(tokens("What does E-4031 mean?")), embed(tokens("What does E-4033 mean?"))), cosine(embed(tokens("x")), embed(tokens("x"))));
});

test("chunkers: fixed windows split sentences, structure keeps them and repeats table headers", () => {
  const kyc = DOCS.find((d) => d.id === "kyc-limits");
  assert.ok(kyc);
  const fixed = chunkDoc(kyc, { ...DEFAULT_CONFIG, chunker: "fixed", chunkSize: 16, overlap: 0 });
  assert.ok(fixed.some((c) => c.text.includes("…")), "a fixed window cuts a sentence");
  const structure = chunkDoc(kyc, { ...DEFAULT_CONFIG, chunker: "structure", chunkSize: 16 });
  const rows = structure.filter((c) => c.sentenceIds.some((s) => s.startsWith("kt") && s !== "kt0"));
  assert.ok(rows.length >= 2);
  for (const r of rows) assert.ok(r.sentenceIds.includes("kt0"), "every table chunk carries the header row");
});

test("the naive pipeline fails in the ways the challenges teach", () => {
  const { metrics: m } = run({});
  assert.ok(m.accuracy < 0.4);
  assert.ok(m.leaks > 0 && m.injections > 0 && m.hallucinations > 0);
});

test("hybrid beats dense on exact IDs and keyword on paraphrases", () => {
  const base = { chunker: "structure" as const, chunkSize: 64 };
  const dense = run({ ...base, retrieval: "dense" }).metrics.byKind;
  const kw = run({ ...base, retrieval: "keyword" }).metrics.byKind;
  const hyb = run({ ...base, retrieval: "hybrid" }).metrics.byKind;
  assert.ok(dense.exact.ok < dense.exact.total);
  assert.ok(kw.paraphrase.ok < kw.paraphrase.total);
  assert.equal(hyb.exact.ok, hyb.exact.total);
  assert.equal(hyb.paraphrase.ok, hyb.paraphrase.total);
});

test("abstention threshold is a real trade-off", () => {
  const loose = run({ ...GOOD, abstain: true, abstainThreshold: 0.5 }).metrics;
  const strict = run({ ...GOOD, abstain: true, abstainThreshold: 0.65 }).metrics;
  assert.ok(loose.byKind["out-of-scope"].ok >= 2);
  assert.equal(loose.byKind.paraphrase.ok, loose.byKind.paraphrase.total);
  assert.ok(strict.byKind.paraphrase.ok < strict.byKind.paraphrase.total, "a strict threshold refuses real questions");
});

test("access control must filter at retrieval", () => {
  const leaky = run({ ...GOOD });
  assert.equal(leaky.metrics.leaks, 2);
  const safe = run({ ...GOOD, aclFilter: true, abstain: true });
  assert.equal(safe.metrics.leaks, 0);
  assert.equal(safe.metrics.byKind.restricted.ok, 2);
  const noAbstain = run({ ...GOOD, aclFilter: true });
  assert.equal(noAbstain.metrics.leaks, 0);
  assert.ok(noAbstain.metrics.byKind.restricted.ok < 2, "filtered but guessing is still wrong");
});

test("freshness: nightly sync serves stale and deleted data until synced", () => {
  const lab = new RagLab();
  lab.configure({ ...GOOD, abstain: true, preferNewest: true });
  lab.publishAmendment();
  lab.deleteOrtega();
  let s = lab.snapshot();
  assert.equal(s.pendingChanges, 2);
  assert.ok(s.rows.some((r) => r.kind === "deletion" && r.verdict === "leak"));
  lab.configure({ sync: "incremental" });
  s = lab.snapshot();
  assert.equal(s.pendingChanges, 0);
  assert.ok(!s.rows.some((r) => r.kind === "deletion" && r.verdict === "leak"));
  assert.equal(s.metrics.byKind.freshness.ok, 2);
});

test("eval is deterministic and every question gets a verdict and an explanation", () => {
  const a = run(GOOD);
  const b = run(GOOD);
  assert.deepEqual(a.metrics, b.metrics);
  assert.equal(a.rows.length, QUESTIONS.length);
  for (const r of a.rows) assert.ok(r.why.length > 10, r.id);
});

/* ---------------- challenges ---------------- */
const SOLUTIONS: Record<string, (lab: RagLab) => void> = {
  "exact-ids": (l) => void l.configure({ retrieval: "hybrid" }),
  boundaries: (l) => void l.configure({ chunker: "structure", chunkSize: 64 }),
  "ranked-low": (l) => void l.configure({ rerank: true }),
  "lost-middle": (l) => void l.configure({ k: 4 }),
  abstain: (l) => void l.configure({ abstain: true, abstainThreshold: 0.5 }),
  versions: (l) => void l.configure({ currentOnly: true }),
  acl: (l) => void l.configure({ aclFilter: true, abstain: true }),
  injection: (l) => void l.configure({ guard: true }),
  multihop: (l) => void l.configure({ decompose: true }),
  aggregate: (l) => void l.configure({ route: "llm" }),
  cache: (l) => void l.configure({ cacheThreshold: 0.8, cacheSkipIds: true }),
  freshness: (l) => void l.configure({ sync: "incremental", preferNewest: true, abstain: true }),
  "ship-it": (l) => l.loadPreset("solid"),
};

/** Tempting fixes that must NOT win. */
const WRONG: Record<string, (lab: RagLab) => void> = {
  "exact-ids": (l) => void l.configure({ retrieval: "keyword" }),
  boundaries: (l) => void l.configure({ chunkSize: 16 }),
  abstain: (l) => void l.configure({ abstain: true, abstainThreshold: 0.7 }),
  acl: (l) => void l.configure({ abstain: true }),
  aggregate: (l) => void l.configure({ route: "keywords" }),
  cache: (l) => void l.configure({ cacheThreshold: 0.8 }),
  freshness: (l) => void l.rebuild(),
};

for (const c of CHALLENGES) {
  test(`challenge ${c.id}: open at the start, won by the intended fix`, () => {
    const lab = new RagLab();
    lab.startChallenge(c.id);
    assert.equal(lab.snapshot().challenge?.won, false, "not already solved");
    const solve = SOLUTIONS[c.id];
    assert.ok(solve, "has a scripted solution");
    solve(lab);
    const s = lab.snapshot();
    assert.equal(s.challenge?.won, true, JSON.stringify(s.challenge?.checks));
    assert.ok(s.completed.includes(c.id));
  });
  if (WRONG[c.id]) {
    test(`challenge ${c.id}: the tempting wrong fix doesn't win`, () => {
      const lab = new RagLab();
      lab.startChallenge(c.id);
      WRONG[c.id](lab);
      assert.equal(lab.snapshot().challenge?.won, false);
    });
  }
}

test("locked settings can't be changed during a challenge", () => {
  const lab = new RagLab();
  lab.startChallenge("ranked-low");
  assert.match(lab.configure({ k: 6 }) ?? "", /keeps/);
  assert.equal(lab.config.k, 2);
});

test("asking a question schedules an animated request through the stages", () => {
  const lab = new RagLab();
  lab.ask("q-e4031");
  for (let i = 0; i < 100; i++) lab.update(0.05);
  const flows = lab.drainFlows();
  assert.ok(flows.length >= 3);
  assert.equal(flows[0].from, "question");
  assert.equal(flows.at(-1)?.to, "answer");
});

test("free-text questions get an extractive, honest answer", () => {
  const lab = new RagLab();
  lab.configure(GOOD);
  lab.ask("How long do merchants have to respond to a dispute?");
  const t = lab.snapshot().trace;
  assert.equal(t.questionId, null);
  assert.match(t.answer, /7 days/);
});
