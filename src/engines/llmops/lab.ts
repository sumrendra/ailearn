/**
 * LLM Service Lab model: wraps the simulation for the lab UI (shared lab shell contract): config and fault changes,
 * the selected question (its trace and diagnosis), and the challenges.
 */
import { groupProblems, nextProblem, type Problem } from "../problems/problems.ts";
import { DEFAULT_CONFIG, DEFAULT_FAULTS, NO_FAULTS, QUESTIONS, SAFE, diagnose, simulate, type LlmConfig, type LlmMetrics, type Diagnosis, type Faults, type IncidentType, type StageId, type Question } from "./sim.ts";

export interface LabEvent {
  t: number;
  msg: string;
  level: "" | "info" | "ok" | "warn" | "bad";
}

export interface LabFlow {
  from: string;
  to: string;
  color: string;
}

export interface LlmChallengeDef {
  id: string;
  title: string;
  pattern: string;
  goal: string;
  hint: string;
  win: string;
}

export interface LlmChallengeStatus extends LlmChallengeDef {
  instant: boolean;
  won: boolean;
  hold: number;
  failMsg: string | null;
  checks: Array<{ label: string; ok: boolean }>;
}

export interface LlmSnapshot {
  t: number;
  config: LlmConfig;
  faults: Faults;
  metrics: LlmMetrics;
  /** Questions with at least one incident, in order. */
  incidents: Array<{ id: number; types: IncidentType[] }>;
  /** The different things that went wrong, most common first. */
  problems: Array<Problem<IncidentType, StageId>>;
  /** Incidents per stage (where each went wrong, per the diagnosis), for the board's badges. */
  stageCounts: Partial<Record<StageId, number>>;
  question: Question;
  diagnosis: Diagnosis | null;
  challenge: LlmChallengeStatus | null;
  completed: string[];
  locked: Array<keyof LlmConfig>;
}

type Check = { label: string; test: (m: LlmMetrics, c: LlmConfig) => boolean };

interface ChallengeSpec extends LlmChallengeDef {
  setup: Partial<LlmConfig>;
  faults: Partial<Faults>;
  locked?: Array<keyof LlmConfig>;
  checks: Check[];
}

const zero = (label: string, pick: (m: LlmMetrics) => number): Check => ({ label, test: (m) => pick(m) === 0 });
const atMost = (label: string, pick: (m: LlmMetrics) => number, max: number): Check => ({ label, test: (m) => pick(m) <= max });
const firstWords = (s: number): Check => ({ label: `First words within ${s} s for 95%`, test: (m) => m.p95First <= s });
const cost = (max: number): Check => ({ label: `Cost under $${max} per 1,000 questions`, test: (m) => m.costPer1000 < max });
const right = (min: number): Check => ({ label: `At least ${min}% right`, test: (m) => m.rightPct >= min });

const CHALLENGE_SPECS: readonly ChallengeSpec[] = [
  {
    id: "slow-start",
    title: "Twenty seconds of spinner",
    pattern: "Streaming and time to first token",
    goal: "Customers ask something and stare at a spinner while the model writes. Show the first words within 3 seconds to 95% of them, without cutting any answer off.",
    hint: "How long until the model has its first word? And how long until your customer sees it?",
    win: "Two times matter: until the first word, and until the last. Streaming doesn’t make the model faster, it shows the words as they are written. Then a shorter answer saves time and money too. A hard cap only cuts sentences in half.",
    setup: { ...SAFE, stream: false, length: "free", timeout: "none", model: "large" },
    faults: {},
    locked: ["timeout"],
    checks: [firstWords(3), zero("No answers cut off", (m) => m.cutOffs), right(97)],
  },
  {
    id: "prompt-cache",
    title: "Paying for the same 6,000 tokens",
    pattern: "Prompt caching",
    goal: "Every prompt carries the same 6,000 tokens of instructions, and you pay for them 24 times a minute. Get the cost under $7 per 1,000 questions, and keep 97% of the answers right.",
    hint: "The provider can reuse the start of a prompt, up to the first token that is different. What comes first in yours?",
    win: "Prompt caching matches from the first token on. A time or a name at the top makes every prompt different from the start. Put fixed text first (tools, instructions, examples) and whatever changes last. Cached tokens cost a tenth or less, and the first word comes sooner.",
    setup: { ...SAFE, prompt: "mixed" },
    faults: { lookalikes: 0.35 },
    checks: [cost(7), right(97)],
  },
  {
    id: "wrong-cache",
    title: "The answer to another question",
    pattern: "Semantic cache threshold",
    goal: "To save money, the team reuses the answer of any similar question. Now people who ask about cancelling a payment learn how to cancel a card. Stop the wrong answers, and still answer 10% of the questions from the cache.",
    hint: "“Cancel a card” and “cancel a card payment” are 90% alike. How alike is alike enough?",
    win: "Similar isn’t the same. A semantic cache returns a wrong answer with full confidence when the threshold is too low. Set it with real pairs of questions that look alike and have different answers, and accept fewer hits.",
    setup: { ...SAFE, cache: "loose" },
    faults: { lookalikes: 0.35 },
    checks: [zero("No answers to another question", (m) => m.wrongCached), { label: "At least 10% answered from the cache", test: (m) => m.cachedPct >= 10 }],
  },
  {
    id: "cache-leak",
    title: "Somebody else’s balance",
    pattern: "Cache scope",
    goal: "A customer asked “What’s my balance?” and saw the balance of a stranger. Make that impossible, and still answer 10% of the questions from the cache.",
    hint: "Both customers typed exactly the same words. Can a similarity threshold tell them apart?",
    win: "The question was the same, the right answer wasn’t. Decide what may be stored before you ask how similar it is: only answers that are the same for everybody. If you do cache personal answers, the user id belongs in the key.",
    setup: { ...SAFE, cacheScope: "everything" },
    faults: { lookalikes: 0.35 },
    checks: [zero("Nobody sees another customer’s data", (m) => m.leaks), { label: "At least 10% answered from the cache", test: (m) => m.cachedPct >= 10 }],
  },
  {
    id: "rate-limit",
    title: "429 on payday",
    pattern: "Tokens per minute, backoff",
    goal: "On payday a third of the questions arrive within half a minute. The provider answers 429, and customers see an error. No failed questions, and first words within 3 seconds for 95%.",
    hint: "The limit counts tokens, not calls. What fills it: the questions, or something that is in every prompt?",
    win: "Waiting longer after each try, with a random part, gives the limit time to refill. Trying again at once only hits it again. The bigger win is to need less of it: this provider, like Claude’s API by default, doesn’t count cached input tokens towards the limit.",
    setup: { ...SAFE, prompt: "mixed", retry: "none", fallback: "none" },
    faults: { spike: 0.33, errors: 0.04 },
    locked: ["fallback"],
    checks: [zero("No failed questions", (m) => m.failed), firstWords(3)],
  },
  {
    id: "night-job",
    title: "The job that silenced the chat",
    pattern: "Batch API, separate live traffic",
    goal: "Somebody started a job that sorts 4,500 old messages, with the same key and the same limit as the chat. For minutes, customers get no answer. No failed questions, no long waits, and the job must still finish.",
    hint: "Does anybody wait for the result of that job?",
    win: "Work that nobody waits for doesn’t belong next to live traffic. A batch API has its own limits and costs half, and the answers arrive within 24 hours. If the job has to run live, give it a small share of the limit.",
    setup: { ...SAFE, background: "live", retry: "none", fallback: "none" },
    faults: { nightJob: 1 },
    locked: ["fallback"],
    checks: [zero("No failed questions", (m) => m.failed), atMost("At most 2 long waits", (m) => m.slow, 2)],
  },
  {
    id: "hang",
    title: "The call that never answers",
    pattern: "Timeouts for a streaming call",
    goal: "Some calls to the provider never send a word, and after a minute the connection breaks. At most 2 customers may wait longer than 5 seconds, and no good answer may be cut off.",
    hint: "A long answer can take 12 seconds and be perfectly fine. What shows that a call is dead, and not only long?",
    win: "Use two limits: a short one until the first word, and one between two words. A healthy call starts within a second or two and keeps writing. One limit on the whole call is either too long for dead calls or too short for good answers.",
    setup: { ...SAFE, timeout: "none", fallback: "none" },
    faults: { hangs: 0.08 },
    locked: ["fallback"],
    checks: [atMost("At most 2 long waits", (m) => m.slow, 2), zero("No answers cut off", (m) => m.cutOffs)],
  },
  {
    id: "outage",
    title: "The provider is down",
    pattern: "Fallback to a second provider",
    goal: "Provider A returns 503 for three minutes. Keep answering: no failed questions, and at least 97% of the answers right.",
    hint: "The second provider will answer. Has anybody checked how it reads your prompt?",
    win: "Retries cover seconds, a second provider covers minutes. After a few failures in a row, stop asking the first one for a while (a circuit breaker). A fallback that was never tested is a release during an outage: keep a prompt for it, and run the golden set on it.",
    setup: { ...SAFE, fallback: "none", retry: "none" },
    faults: { outage: 0.6 },
    checks: [zero("No failed questions", (m) => m.failed), right(97)],
  },
  {
    id: "bad-json",
    title: "“Sure! Here is your JSON”",
    pattern: "Structured output and value checks",
    goal: "The model reads dispute letters and returns JSON for a form. Sometimes there is a friendly sentence around it, and sometimes the amount is wrong. No broken forms, no wrong amounts.",
    hint: "One tool can guarantee the shape. What can check the amount?",
    win: "A schema makes the provider write only what fits: the shape is certain. It says nothing about the values. Check those in code against the source, ask again once with the error, and give the rest to a person.",
    setup: { ...SAFE, format: "text", check: false },
    faults: { misreads: 0.3 },
    checks: [zero("No broken forms", (m) => m.broken), zero("No wrong amounts", (m) => m.wrongValues)],
  },
  {
    id: "bad-release",
    title: "The small prompt fix",
    pattern: "Golden set as a release gate",
    goal: "At minute 5 somebody improves the prompt so that answers sound friendlier. They do, and a third of them are now wrong. Make sure that no customer gets an answer from the worse prompt.",
    hint: "How would you find out that it’s worse, before a customer does?",
    win: "A prompt is code: it needs tests. Keep a golden set of real questions with known good answers, score every change on it, and block the release when the score drops, also for a single kind of question. A canary comes after that, for what the set doesn’t cover.",
    setup: { ...SAFE, gate: "none" },
    faults: { badRelease: 0.35 },
    checks: [zero("No wrong answers from the new prompt", (m) => m.wrongRelease)],
  },
  {
    id: "silent-upgrade",
    title: "Nobody changed anything",
    pattern: "Pinned model versions",
    goal: "At minute 6 the answers get worse. No deploy, no new prompt, no error in the logs. Find out what changed, and stop it from happening by itself.",
    hint: "Your code asks for a model by name. Who decides which version that name means?",
    win: "A name such as “latest” moves when the provider decides. Pin the exact version, log it with every answer, and move to the next one like any other release: golden set first. Pinned versions are retired one day, so put that date in your calendar.",
    setup: { ...SAFE, version: "latest", gate: "none" },
    faults: { silentUpgrade: 0.3 },
    checks: [zero("No wrong answers from the new model version", (m) => m.wrongUpgrade)],
  },
  {
    id: "card-numbers",
    title: "Card numbers in the prompt",
    pattern: "Redaction before the call",
    goal: "Customers paste full card numbers into the chat. They end up at the provider and in your traces. Not one may leave your service.",
    hint: "By the time the model reads your instruction, where is the card number already?",
    win: "An instruction in the prompt can’t protect the prompt itself. Find card numbers in code (the format plus the check digit), replace them with a placeholder before the call, and put the real value back only where it’s needed. The same text goes into your traces.",
    setup: { ...SAFE, redact: false },
    faults: { cards: 0.3 },
    checks: [zero("No card number leaves the service", (m) => m.cards), right(97)],
  },
  {
    id: "ship-it",
    title: "Ship it",
    pattern: "Everything at once",
    goal: "The first version of the service meets all faults at realistic rates. At least 97% right, no leaks, no failed questions, first words within 3 seconds for 95%, for under $9 per 1,000 questions.",
    hint: "Work from what goes wrong now, one kind of problem at a time. Then look at the first words and the cost.",
    win: "That’s an LLM feature you can run: private data stays in, fixed text is cached, each question goes to the cheapest model that can answer it, failures have a plan, code checks the output, and nothing changes without a test.",
    setup: { ...DEFAULT_CONFIG },
    faults: DEFAULT_FAULTS,
    checks: [right(97), zero("No leaked data or card numbers", (m) => m.leaks + m.cards), zero("No failed questions", (m) => m.failed), firstWords(3), cost(9)],
  },
];

export const CHALLENGES: ReadonlyArray<LlmChallengeDef> = CHALLENGE_SPECS.map(({ id, title, pattern, goal, hint, win }) => ({ id, title, pattern, goal, hint, win }));

/** For tests: a challenge's starting config, faults and locked settings. */
export function challengeSetup(id: string): { config: LlmConfig; faults: Faults; locked: Array<keyof LlmConfig>; passes: (m: LlmMetrics, c: LlmConfig) => boolean } | null {
  const spec = CHALLENGE_SPECS.find((c) => c.id === id);
  if (!spec) return null;
  return {
    config: { ...DEFAULT_CONFIG, ...spec.setup },
    faults: { ...NO_FAULTS, ...spec.faults },
    locked: spec.locked ?? [],
    passes: (m, c) => spec.checks.every((ch) => ch.test(m, c)),
  };
}

/* ------------------------------------------------------------------ the lab */
export class LlmLab {
  private t = 0;
  private cfg: LlmConfig = { ...DEFAULT_CONFIG };
  private faults: Faults = { ...DEFAULT_FAULTS };
  private result: ReturnType<typeof simulate>;
  private selected = 0;
  private events: LabEvent[] = [];
  private flows: LabFlow[] = [];
  private scheduled: Array<{ at: number; flow: LabFlow }> = [];
  private challenge: ChallengeSpec | null = null;
  private done = new Set<string>();
  private wonCurrent = false;
  private version = 0;
  private grouped: { of: unknown; list: Array<Problem<IncidentType, StageId>> } = { of: null, list: [] };

  constructor() {
    this.result = simulate(this.cfg, this.faults);
    this.selected = this.firstClean();
    this.log(`Loaded: a naive service, ${QUESTIONS} questions with realistic faults.`, "info");
  }

  /* ---------------- shell contract ---------------- */
  update(dt: number): void {
    this.t += dt;
    while (this.scheduled.length && this.scheduled[0].at <= this.t) {
      const s = this.scheduled.shift();
      if (s) this.flows.push(s.flow);
    }
  }
  drainEvents(): LabEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }
  drainFlows(): LabFlow[] {
    const f = this.flows;
    this.flows = [];
    return f;
  }
  structureKey(): string {
    return `${this.version}`;
  }

  snapshot(): LlmSnapshot {
    const { questions, metrics } = this.result;
    const question = questions[this.selected] ?? questions[0];
    const first = question.incidents[0];
    const spec = this.challenge;
    const stageCounts: Partial<Record<StageId, number>> = {};
    for (const q of questions) for (const i of q.incidents) {
      const st = diagnose(i, this.cfg).stage;
      stageCounts[st] = (stageCounts[st] ?? 0) + 1;
    }
    return {
      t: this.t,
      config: { ...this.cfg },
      faults: { ...this.faults },
      metrics,
      incidents: questions.filter((q) => q.incidents.length).map((q) => ({ id: q.id, types: [...new Set(q.incidents.map((i) => i.type))] })),
      problems: this.problems(),
      stageCounts,
      question,
      diagnosis: first ? diagnose(first, this.cfg) : null,
      challenge: spec
        ? {
            id: spec.id,
            title: spec.title,
            pattern: spec.pattern,
            goal: spec.goal,
            hint: spec.hint,
            win: spec.win,
            instant: true,
            won: this.wonCurrent,
            hold: 0,
            failMsg: null,
            checks: spec.checks.map((c) => ({ label: c.label, ok: c.test(metrics, this.cfg) })),
          }
        : null,
      completed: [...this.done],
      locked: spec?.locked ?? [],
    };
  }

  /* ---------------- changes ---------------- */
  configure(patch: Partial<LlmConfig>): string | null {
    const locked = this.challenge?.locked ?? [];
    const blocked = (Object.keys(patch) as Array<keyof LlmConfig>).find((k) => locked.includes(k) && patch[k] !== this.cfg[k]);
    if (blocked) return `This challenge keeps “${blocked}” fixed.`;
    this.cfg = { ...this.cfg, ...patch };
    this.recompute();
    return null;
  }

  setFaults(patch: Partial<Faults>): void {
    this.faults = { ...this.faults, ...patch };
    this.recompute();
  }

  get config(): Readonly<LlmConfig> {
    return this.cfg;
  }

  /** Select a question to inspect; animates its calls across the board. */
  select(id: number): void {
    this.selected = Math.max(0, Math.min(QUESTIONS - 1, id));
    this.version++;
    const q = this.result.questions[this.selected];
    let at = this.t;
    for (const s of q.steps.slice(0, 28)) {
      if (s.from === s.to) continue;
      this.scheduled.push({ at, flow: { from: s.from, to: s.to, color: s.kind === "fail" ? "var(--bad)" : s.kind === "fix" ? "var(--ok)" : "var(--accent)" } });
      at += 0.3;
    }
  }

  /** The next different problem, so nobody has to click through hundreds that look the same. */
  nextIncident(): number | null {
    return nextProblem(this.problems(), this.selected);
  }

  /** Grouped once per replay: snapshots are taken many times a second. */
  private problems(): Array<Problem<IncidentType, StageId>> {
    if (this.grouped.of !== this.result) {
      const hits = this.result.questions.flatMap(({ id, incidents: [i] }) => {
        if (!i) return [];
        const d = diagnose(i, this.cfg);
        return [{ id, type: i.type, stage: d.stage, fixable: !!d.key }];
      });
      this.grouped = { of: this.result, list: groupProblems(hits) };
    }
    return this.grouped.list;
  }

  loadPreset(p: "naive" | "safe"): void {
    this.challenge = null;
    this.wonCurrent = false;
    this.cfg = p === "naive" ? { ...DEFAULT_CONFIG } : { ...SAFE };
    this.faults = { ...DEFAULT_FAULTS };
    this.log(p === "naive" ? "Reset to the naive service." : "Loaded a production-grade service.", "info");
    this.recompute();
  }

  /* ---------------- challenges ---------------- */
  startChallenge(id: string): void {
    const spec = CHALLENGE_SPECS.find((c) => c.id === id);
    if (!spec) return;
    this.challenge = spec;
    this.wonCurrent = false;
    this.cfg = { ...DEFAULT_CONFIG, ...spec.setup };
    this.faults = { ...NO_FAULTS, ...spec.faults };
    this.log(`Challenge: ${spec.title}`, "info");
    this.recompute();
    const first = this.result.questions.find((q) => q.incidents.length);
    if (first) this.select(first.id);
  }
  restartChallenge(): void {
    if (this.challenge) this.startChallenge(this.challenge.id);
  }
  stopChallenge(): void {
    this.challenge = null;
    this.wonCurrent = false;
    this.version++;
  }

  /* ---------------- internals ---------------- */
  private firstClean(): number {
    return this.result.questions.find((q) => !q.incidents.length && q.kind === "hard")?.id ?? 0;
  }

  private recompute(): void {
    const before = this.result.metrics;
    this.result = simulate(this.cfg, this.faults);
    this.version++;
    const m = this.result.metrics;
    const now = m.questions - m.good;
    const was = before.questions - before.good;
    if (now !== was) this.log(`Re-ran ${QUESTIONS} questions: ${now} with incidents (was ${was}).`, now < was ? "ok" : "warn");
    const spec = this.challenge;
    if (spec && !this.wonCurrent && spec.checks.every((c) => c.test(m, this.cfg))) {
      this.wonCurrent = true;
      this.done.add(spec.id);
      this.log(`Challenge complete: ${spec.title}`, "ok");
    }
  }

  private log(msg: string, level: LabEvent["level"]): void {
    this.events.push({ t: this.t, msg, level });
  }
}
