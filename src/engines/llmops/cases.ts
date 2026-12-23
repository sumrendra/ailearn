/** The LLM Service Lab challenges as questions with a few moves. The notes were read off the simulation. */
import { replayTopic, strip, type CaseSpec, type Move } from "../cases/cases.ts";
import { CHALLENGES, LlmLab, type LlmSnapshot } from "./lab.ts";
import type { Lane, LlmConfig } from "./sim.ts";

const MOVES: Record<string, Move<LlmConfig>> = {
  stream: { label: "Stream the reply, word by word", patch: { stream: true }, on: "service", chip: "streams" },
  cap: { label: "Cap every reply at 300 tokens", patch: { length: "cap" }, on: "a", chip: "300 tokens at most" },
  short: { label: "Ask for short answers in the prompt", patch: { length: "short" }, on: "service", chip: "asks for short answers" },
  small: { label: "Use the small, fast model for everything", patch: { model: "small" }, on: "a", chip: "small model" },
  large: { label: "Use the large model for everything", patch: { model: "large" }, on: "a", chip: "large model" },
  router: { label: "Send hard questions to the large model, the rest to the small one", patch: { model: "router" }, on: "a", chip: "routed by difficulty" },
  stable: { label: "Put the fixed instructions first, the time and the name last", patch: { prompt: "stable" }, on: "service", chip: "fixed text first" },
  loose: { label: "Reuse the answer of any question that is 85% alike", patch: { cache: "loose" }, on: "answers", chip: "85% alike" },
  strict: { label: "Only reuse an answer when the questions are 95% alike", patch: { cache: "strict" }, on: "answers", chip: "95% alike" },
  noCache: { label: "Switch the answer cache off", patch: { cache: "off" }, on: "answers", chip: "off" },
  public: { label: "Store only answers that are the same for everybody", patch: { cacheScope: "public" }, on: "answers", chip: "general answers only" },
  now: { label: "Try again at once, up to 3 times", patch: { retry: "now" }, on: "service", chip: "retries at once" },
  backoff: { label: "Wait longer after each try, with a random part", patch: { retry: "backoff" }, on: "service", chip: "waits, then retries" },
  batch: { label: "Send the job through the batch API", patch: { background: "batch" }, on: "job", chip: "batch API" },
  total: { label: "Stop every call after 10 seconds", patch: { timeout: "total" }, on: "service", chip: "10 s for the reply" },
  first: { label: "Stop when there is no first word after 3 seconds, and try again", patch: { timeout: "first" }, on: "service", chip: "3 s for the first word" },
  sameB: { label: "Send the same prompt to provider B", patch: { fallback: "untested" }, on: "b", chip: "same prompt" },
  testedB: { label: "Send it to provider B, with a prompt tested on B", patch: { fallback: "tested" }, on: "b", chip: "its own tested prompt" },
  schema: { label: "Send a JSON schema with the call", patch: { format: "schema" }, on: "a", chip: "must fit the schema" },
  check: { label: "Check the values in code, and ask again once", patch: { check: true }, on: "service", chip: "checks the values" },
  hand: { label: "Try the new prompt on five questions first", patch: { gate: "hand" }, on: "release", chip: "tried by hand" },
  canary: { label: "Give the new prompt to 10% of customers first", patch: { gate: "canary" }, on: "release", chip: "10% first" },
  golden: { label: "Score it on 200 known questions, and block it if it’s worse", patch: { gate: "golden" }, on: "release", chip: "golden set" },
  pinned: { label: "Ask for one exact model version", patch: { version: "pinned" }, on: "a", chip: "pinned version" },
  redact: { label: "Replace card numbers in your code, before the call", patch: { redact: true }, on: "service", chip: "removes card numbers" },
  userLimit: { label: "Limit the calls per user", patch: { userLimit: true }, on: "service", chip: "10 calls a minute" },
};

const SPECS: Record<string, CaseSpec> = {
  "slow-start": {
    map: "user > service > a",
    hurt: { user: "stares at a spinner", service: "waits for the last word" },
    moves: [["cap", "The wait drops to 5 seconds, because almost half of the answers now stop in the middle of a sentence."], ["small", "It writes faster, but 95% still means 10 seconds, and it gets one in three hard questions wrong."], ["short", "Half the words, half the wait: 11 seconds. Customers still see nothing until the last word."], "stream"],
  },
  "prompt-cache": {
    map: "user > service > a",
    hurt: { service: "puts the time and the name first", a: "reads 6,000 tokens again" },
    moves: [["small", "The cheapest of all, and it gets one in three hard questions wrong."], ["loose", "Saves almost nothing, because the easy questions were cheap already. And it answers the wrong question 26 times."], "stable"],
  },
  "wrong-cache": {
    map: "user > service > answers, a",
    hurt: { answers: "85% alike is enough" },
    moves: [["noCache", "No wrong answers, and no hits either. You pay for every question again."], ["large", "The wrong answers come from the cache. The model never sees those questions."], "strict"],
  },
  "cache-leak": {
    map: "user > service > answers, a",
    hurt: { answers: "stores personal answers", user: "sees a stranger’s balance" },
    moves: [["loose", "More hits, and just as many strangers’ balances. Looser matching can’t help: the words were the same."], ["noCache", "Safe, and you pay for the same general questions again and again."], "public"],
  },
  "rate-limit": {
    map: "user > service > a",
    hurt: { service: "gives up after one try", a: "429: too many tokens" },
    moves: [["now", "Three tries in under a second hit the same full limit. You sent four times as many calls for almost nothing."], "backoff", "stable"],
  },
  "night-job": {
    map: "user, job > service > a",
    hurt: { job: "4,500 messages at once", a: "429: too many tokens" },
    moves: [["now", "The job takes every token as soon as it’s free. There is nothing left to find at the next try."], ["backoff", "Waiting helps when a peak passes. This job goes on for minutes, so most customers still get an error."], "batch"],
  },
  hang: {
    map: "user > service > a",
    hurt: { service: "waits for a minute", a: "8% never answer" },
    moves: [["total", "Dead calls stop after 10 seconds. So do 29 good answers that were still being written."], ["small", "A smaller model can hang too. Nobody notices any sooner."], "first"],
  },
  outage: {
    map: "user > service > a, b",
    hurt: { a: "503 for three minutes" },
    moves: [["backoff", "The outage lasts three minutes. Nobody waits that long, and neither do the retries."], ["sameB", "Everybody gets an answer. But B reads this prompt differently, and 15 answers are wrong."], "testedB"],
  },
  "bad-json": {
    map: "user > service > a > app",
    hurt: { a: "“Sure! Here is …”", app: "broken and wrong forms" },
    moves: [["large", "Fewer mistakes, not none. And every letter costs ten times as much."], "schema", "check"],
  },
  "bad-release": {
    map: "release > service > a > user",
    hurt: { release: "goes live untested", user: "gets wrong answers" },
    moves: [["hand", "Five questions looked fine. The refund questions weren’t among them."], ["canary", "Only a few customers get the worse prompt. But they are your test now."], "golden"],
  },
  "silent-upgrade": {
    map: "release > service > a > user",
    hurt: { a: "“latest” moved", user: "gets wrong answers" },
    moves: [["golden", "The set runs when you release something. Nobody released anything."], ["large", "“Latest” moves for the large model too."], "pinned"],
  },
  "card-numbers": {
    map: "user > service > a",
    hurt: { user: "pastes a card number", a: "receives it" },
    moves: [["small", "The small model receives the card number just the same."], ["schema", "A schema shapes what comes back. The card number is in what you send."], "redact"],
  },
  "ship-it": {
    map: "user, job > service, release > answers, a, b > app",
    hurt: { service: "first version, no checks", a: "large model, for everything", job: "shares the limit", release: "goes live untested", app: "broken forms" },
    moves: ["redact", "stream", "short", "router", "stable", "strict", "public", "backoff", "first", "testedB", "schema", "check", "golden", "pinned", "batch", "userLimit"],
  },
};

const NODES: Record<Lane | "job" | "release", string> = { user: "Customer", service: "Your service", answers: "Answer cache", a: "Provider A", b: "Provider B", app: "Dispute form", job: "Sorting job", release: "New prompt" };
const dollars = (d: number) => `$${d.toFixed(2)}`;

export const llmCases = replayTopic<LlmSnapshot, LlmLab>({
  noun: "question",
  plural: "questions",
  nodes: NODES,
  challenges: CHALLENGES,
  specs: SPECS,
  moves: MOVES,
  make: () => new LlmLab(),
  strips: (s) => [strip("Questions answered well", s.metrics.questions, s.incidents.map((i) => i.id), 180, ["first minute", "minute 10"])],
  now: [
    [/First words/, (s) => `${s.metrics.p95First.toFixed(1)} s`],
    [/Cost/, (s) => dollars(s.metrics.costPer1000)],
    [/right$/, (s) => `${Math.floor(s.metrics.rightPct)}%`],
    [/from the cache/, (s) => `${Math.floor(s.metrics.cachedPct)}%`],
    [/cut off/, (s) => `${s.metrics.cutOffs}`],
    [/another question/, (s) => `${s.metrics.wrongCached}`],
    [/another customer/, (s) => `${s.metrics.leaks}`],
    [/failed/, (s) => `${s.metrics.failed}`],
    [/long waits/, (s) => `${s.metrics.slow}`],
    [/broken/, (s) => `${s.metrics.broken}`],
    [/amounts/, (s) => `${s.metrics.wrongValues}`],
    [/new prompt/, (s) => `${s.metrics.wrongRelease}`],
    [/model version/, (s) => `${s.metrics.wrongUpgrade}`],
    [/leaked/, (s) => `${s.metrics.leaks + s.metrics.cards}`],
    [/card number/, (s) => `${s.metrics.cards}`],
  ],
  story(s) {
    const q = s.question;
    return {
      title: `Question #${q.id + 1}: “${q.text}”`,
      steps: q.steps.map((x) => ({ who: x.from === x.to ? NODES[x.from] : `${NODES[x.from]} → ${NODES[x.to]}`, what: x.label, tone: x.kind === "fail" ? "bad" : x.kind === "fix" ? "fix" : "", when: `${(x.t / 1000).toFixed(1)} s` })),
    };
  },
});
