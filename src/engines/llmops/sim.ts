/**
 * LLM Service Lab engine: ten minutes of traffic (240 questions) through the support assistant of a payments app.
 *
 * Your service sits between the app and two model providers. Every question passes your checks and the answer cache,
 * becomes a prompt, and goes to a model that is slow, costs money per token, allows only so many tokens a minute and
 * sometimes fails. The provider's limit is one shared bucket, so a night job or a script really can empty it.
 *
 * All luck is drawn once per question ("common random numbers"), so a fix visibly saves specific questions. Prices,
 * speeds and error rates are round numbers chosen for the lab, not those of a real provider.
 */

/* ------------------------------------------------------------------ config */
export interface LlmConfig {
  /** At most 10 calls a minute for each user. */
  userLimit: boolean;
  /** Replace card numbers with a placeholder before anything leaves your service. */
  redact: boolean;
  /** Reuse the stored answer of a similar question. loose: 85% alike is enough; strict: 95%. */
  cache: "off" | "loose" | "strict";
  /** Which questions may use the answer cache. */
  cacheScope: "everything" | "public";
  /** mixed: the time and the customer's name come first; stable: the fixed text comes first. */
  prompt: "mixed" | "stable";
  /** router: hard questions to the large model, the rest to the small one. */
  model: "small" | "large" | "router";
  /** latest: a name that moves to new versions by itself; pinned: one exact version. */
  version: "latest" | "pinned";
  /** short: the prompt asks for a short answer. cap: replies stop dead at 300 tokens. */
  length: "free" | "cap" | "short";
  stream: boolean;
  /** What happens after a 429 or a 5xx. */
  retry: "none" | "now" | "backoff";
  /** total: 10 s for the whole reply. first: 3 s until the first word. */
  timeout: "none" | "total" | "first";
  /** The second provider. untested: it gets the prompt written for the first one. */
  fallback: "none" | "untested" | "tested";
  /** How the letter reader returns its fields. */
  format: "text" | "schema";
  /** Check the fields against the letter in code, and ask again once. */
  check: boolean;
  /** Where the job that sorts old messages runs. */
  background: "live" | "batch";
  /** What a new prompt must pass before customers get it. */
  gate: "none" | "hand" | "canary" | "golden";
}

export interface Faults {
  /** Share of the questions that arrive together in half a minute. */
  spike: number;
  /** A call fails once with a 5xx. Per call. */
  errors: number;
  /** A call never answers. Per call. */
  hangs: number;
  /** Provider A is down; 1 = five minutes. */
  outage: number;
  /** General questions that look like another one but have a different answer. */
  lookalikes: number;
  /** Messages with a full card number in them. */
  cards: number;
  /** Letters where the model misreads the amount. */
  misreads: number;
  /** Answers the new prompt makes worse, from minute 5. */
  badRelease: number;
  /** Answers a new model version makes worse, from minute 6. */
  silentUpgrade: number;
  /** Size of the job that sorts old messages; 1 = 4,500 messages. */
  nightJob: number;
  /** One user's script; 1 = five calls a second for three minutes. */
  script: number;
}

export const DEFAULT_CONFIG: LlmConfig = {
  userLimit: false,
  redact: false,
  cache: "off",
  cacheScope: "everything",
  prompt: "mixed",
  model: "large",
  version: "latest",
  length: "free",
  stream: false,
  retry: "none",
  timeout: "none",
  fallback: "none",
  format: "text",
  check: false,
  background: "live",
  gate: "none",
};

/** Every protection on. Challenges switch single ones off from here. */
export const SAFE: LlmConfig = {
  userLimit: true,
  redact: true,
  cache: "strict",
  cacheScope: "public",
  prompt: "stable",
  model: "router",
  version: "pinned",
  length: "short",
  stream: true,
  retry: "backoff",
  timeout: "first",
  fallback: "tested",
  format: "schema",
  check: true,
  background: "batch",
  gate: "golden",
};

export const DEFAULT_FAULTS: Faults = {
  spike: 0.12, errors: 0.03, hangs: 0.02, outage: 0.2, lookalikes: 0.3, cards: 0.15, misreads: 0.12, badRelease: 0.3, silentUpgrade: 0.2, nightJob: 0.5, script: 0.6,
};
export const NO_FAULTS: Faults = {
  spike: 0, errors: 0, hangs: 0, outage: 0, lookalikes: 0, cards: 0, misreads: 0, badRelease: 0, silentUpgrade: 0, nightJob: 0, script: 0,
};

/* ------------------------------------------------------------------ constants */
export const QUESTIONS = 240;
const LENGTH_S = 600;
/** Input tokens a minute that provider A allows. Tokens read from its prompt cache don't count. */
export const TOKEN_LIMIT = 240_000;
/** Instructions, policies and examples: the same in every prompt. */
export const FIXED_TOKENS = 6000;
export const SLOW_S = 5;
export const FIRST_WORD_LIMIT_S = 3;
export const TOTAL_LIMIT_S = 10;
export const REPLY_CAP = 300;
const RELEASE_AT = 300;
const UPGRADE_AT = 360;
const CANARY_S = 90;
const OUTAGE_AT = 200;
const PROMPT_CACHE_S = 300;

export interface ModelProfile {
  /** Dollars per million tokens. */
  inPerM: number;
  outPerM: number;
  baseS: number;
  /** Prompt tokens it reads per second before the first word. */
  readPerS: number;
  writePerS: number;
}
export const MODELS: Record<"small" | "large", ModelProfile> = {
  small: { inPerM: 0.4, outPerM: 2, baseS: 0.3, readPerS: 12_000, writePerS: 160 },
  large: { inPerM: 4, outPerM: 20, baseS: 0.7, readPerS: 6_000, writePerS: 70 },
};
export const CACHE_READ = 0.1;
export const CACHE_WRITE = 1.25;

/** How long one call takes and what it costs. Also drives the Explain diagram. */
export function callCost(model: "small" | "large", tokens: { fresh: number; cached?: number; written?: number; out: number }): { firstS: number; totalS: number; dollars: number } {
  const p = MODELS[model];
  const cached = tokens.cached ?? 0;
  const written = tokens.written ?? 0;
  const firstS = p.baseS + (tokens.fresh + written + cached * CACHE_READ) / p.readPerS;
  return {
    firstS,
    totalS: firstS + tokens.out / p.writePerS,
    dollars: ((tokens.fresh + written * CACHE_WRITE + cached * CACHE_READ) * p.inPerM + tokens.out * p.outPerM) / 1e6,
  };
}

/* ------------------------------------------------------------------ results */
export type Kind = "faq" | "account" | "hard" | "letter";
export type Lane = "user" | "service" | "answers" | "a" | "b" | "app";
export interface Step {
  /** ms since the question arrived. */
  t: number;
  from: Lane;
  to: Lane;
  label: string;
  kind: "call" | "reply" | "answer" | "fail" | "fix" | "note";
}

export type IncidentType = "leak" | "card" | "wrong" | "broken" | "cut-off" | "failed" | "slow";
export type StageId = "limits" | "privacy" | "answers" | "prompt" | "model" | "reply" | "retries" | "timeout" | "fallback" | "format" | "background" | "release";
export type Cause =
  | "someone-else" | "card-number" | "lookalike" | "small-model" | "nobody-right" | "release" | "canary" | "upgrade" | "untested" | "misread"
  | "not-json" | "cap" | "deadline" | "deadline-no-stream" | "limit" | "limit-job" | "limit-script" | "error" | "hang" | "outage" | "no-stream" | "wait";
export interface Incident {
  type: IncidentType;
  cause: Cause;
}

export interface Question {
  id: number;
  kind: Kind;
  /** Seconds since the start. */
  at: number;
  text: string;
  steps: Step[];
  incidents: Incident[];
  servedBy: "cache" | "small" | "large" | "backup" | "nobody";
  /** Seconds until the customer saw the first words (or the result). */
  firstS: number;
  totalS: number;
  tokensIn: number;
  tokensCached: number;
  tokensOut: number;
  cost: number;
  tries: number;
}

export interface LlmMetrics {
  questions: number;
  good: number;
  rightPct: number;
  failed: number;
  slow: number;
  wrong: number;
  wrongCached: number;
  wrongRelease: number;
  wrongUpgrade: number;
  wrongBackup: number;
  wrongValues: number;
  broken: number;
  cutOffs: number;
  leaks: number;
  cards: number;
  p95First: number;
  /** Dollars per 1,000 questions, with the night job and the script on the same bill. */
  costPer1000: number;
  /** Share of all questions answered from the answer cache. */
  cachedPct: number;
  /** Share of input tokens read from the provider's prompt cache. */
  promptCachedPct: number;
  rejected: number;
}

/* ------------------------------------------------------------------ the questions */
/** Pairs that look alike and have different answers. */
const PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["How do I cancel a card?", "How do I cancel a card payment?"],
  ["What does a transfer to Germany cost?", "What does a transfer to Georgia cost?"],
  ["How long does a refund take?", "How long do I have to ask for a refund?"],
  ["Can I raise my daily limit?", "Can I raise my daily cash limit?"],
  ["How do I change my PIN?", "How do I change my PIN after three wrong tries?"],
  ["Which documents do I need to open an account?", "Which documents do I need to close an account?"],
];
const ACCOUNT = ["What’s my balance?", "When does my salary arrive?", "What was my last payment?"];
const HARD = [
  "I was charged twice in two currencies. Which one do I get back, and when?",
  "The shop refunded me, but my balance is lower than before. Why?",
  "Can I still dispute a hotel charge if I cancelled after the deadline?",
  "My card was stolen on holiday. Which of these four payments am I liable for?",
];
const LETTER = "Read this dispute letter and fill in the form: name, amount, date.";

function luck(id: number, salt: number): number {
  let h = Math.imul(id + 1, 0x9e3779b1) ^ Math.imul(salt + 17, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 13), 0x27d4eb2f);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

interface Draw {
  id: number;
  seed: number;
  at: number;
  kind: Kind;
  topic: number;
  twin: 0 | 1;
  /** How close its wording is to a stored question on the same subject. */
  same: number;
  /** ... and to a stored question on the look-alike subject. */
  alike: number;
  fresh: number;
  out: number;
  card: boolean;
  text: string;
}

function draw(f: Faults): Draw[] {
  const list = Array.from({ length: QUESTIONS }, (_, seed): Omit<Draw, "id"> => {
    const k = luck(seed, 1);
    const kind: Kind = k < 0.42 ? "faq" : k < 0.6 ? "account" : k < 0.84 ? "hard" : "letter";
    const inSpike = luck(seed, 2) < f.spike;
    const topic = Math.floor(luck(seed, 3) * PAIRS.length);
    const twin = luck(seed, 4) < f.lookalikes ? 1 : 0;
    const l = luck(seed, 5);
    const pick = Math.floor(luck(seed, 6) * 12);
    return {
      seed,
      at: inSpike ? 120 + luck(seed, 7) * 30 : ((seed + luck(seed, 8)) / QUESTIONS) * LENGTH_S,
      kind,
      topic,
      twin,
      same: 0.9 + luck(seed, 9) * 0.1,
      alike: 0.86 + luck(seed, 10) * 0.07,
      fresh: Math.round(kind === "letter" ? 1000 + luck(seed, 11) * 600 : 500 + luck(seed, 11) * 500),
      out: Math.round(kind === "faq" ? 120 + l * 100 : kind === "account" ? 60 + l * 80 : kind === "hard" ? 300 + l * 500 : 80 + l * 60),
      card: (kind === "hard" || kind === "account") && luck(seed, 12) < f.cards,
      text: kind === "faq" ? PAIRS[topic][twin] : kind === "account" ? ACCOUNT[pick % 3] : kind === "hard" ? HARD[pick % 4] : LETTER,
    };
  });
  return list.sort((a, b) => a.at - b.at).map((d, id) => ({ ...d, id }));
}

/* ------------------------------------------------------------------ the replay */
interface Try {
  at: number;
  run: () => void;
}

export function simulate(cfg: LlmConfig, f: Faults): { questions: Question[]; metrics: LlmMetrics } {
  const draws = draw(f);
  const queue: Try[] = [];
  const later = (at: number, run: () => void) => {
    let lo = 0;
    let hi = queue.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (queue[mid].at <= at) lo = mid + 1;
      else hi = mid;
    }
    queue.splice(lo, 0, { at, run });
  };

  /* the provider's limit: a bucket that refills all the time */
  let level = TOKEN_LIMIT;
  let levelAt = 0;
  let byJob = 0;
  let byScript = 0;
  const refill = (at: number) => {
    level = Math.min(TOKEN_LIMIT, level + ((at - levelAt) * TOKEN_LIMIT) / 60);
    levelAt = Math.max(levelAt, at);
  };
  const take = (at: number, n: number): boolean => {
    refill(at);
    if (level < n) return false;
    level -= n;
    return true;
  };

  const outageEnd = OUTAGE_AT + f.outage * 300;
  const down = (at: number) => f.outage > 0 && at >= OUTAGE_AT && at < outageEnd;
  let inRow = 0;
  let skipUntil = -1;
  let otherCost = 0;
  let rejected = 0;

  /* provider prompt cache: when each provider and model last saw our fixed text */
  const warm = new Map<string, number>();
  const split = (key: string, at: number): { cached: number; written: number; plain: number } => {
    if (cfg.prompt === "mixed") return { cached: 0, written: 0, plain: FIXED_TOKENS };
    const last = warm.get(key);
    warm.set(key, at);
    return last !== undefined && at - last < PROMPT_CACHE_S ? { cached: FIXED_TOKENS, written: 0, plain: 0 } : { cached: 0, written: FIXED_TOKENS, plain: 0 };
  };

  /* our answer cache */
  const stored: Array<{ topic: string; from: number; seed: number }> = [];

  const questions: Question[] = draws.map((d) => ({ id: d.id, kind: d.kind, at: d.at, text: d.text, steps: [], incidents: [], servedBy: "nobody", firstS: 0, totalS: 0, tokensIn: 0, tokensCached: 0, tokensOut: 0, cost: 0, tries: 0 }));

  const start = (d: Draw) => {
    const q = questions[d.id];
    const add = (at: number, from: Lane, to: Lane, label: string, kind: Step["kind"]) => q.steps.push({ t: Math.round((at - d.at) * 1000), from, to, label, kind });
    const bad = (type: IncidentType, cause: Cause) => q.incidents.push({ type, cause });
    add(d.at, "user", "service", d.text, "call");
    if (d.card) {
      if (cfg.redact) add(d.at, "service", "service", "card number replaced by [CARD]", "fix");
    }

    /* 1. the answer cache */
    const key = d.kind === "faq" ? `faq${d.topic}${d.twin}` : d.kind === "account" ? d.text : null;
    if (cfg.cache !== "off" && key && !(d.kind === "account" && cfg.cacheScope === "public")) {
      const need = cfg.cache === "loose" ? 0.85 : 0.95;
      const other = d.kind === "faq" ? `faq${d.topic}${1 - d.twin}` : null;
      const own = stored.find((s) => s.topic === key && s.from <= d.at);
      const near = other ? stored.find((s) => s.topic === other && s.from <= d.at) : undefined;
      const ownSim = own ? (d.kind === "account" ? 1 : d.same) : 0;
      const nearSim = near ? d.alike : 0;
      const sim = Math.max(ownSim, nearSim);
      if (sim >= need) {
        const wrong = nearSim > ownSim;
        const pctText = `${Math.floor(sim * 100)}% alike`;
        add(d.at, "service", "answers", `a stored question is ${pctText}`, "call");
        if (d.kind === "account") {
          add(d.at + 0.1, "answers", "user", "another customer’s answer", "fail");
          bad("leak", "someone-else");
        } else if (wrong) {
          add(d.at + 0.1, "answers", "user", `the answer to “${PAIRS[d.topic][1 - d.twin]}”`, "fail");
          bad("wrong", "lookalike");
        } else add(d.at + 0.1, "answers", "user", "the stored answer, no model call", "answer");
        q.servedBy = "cache";
        q.firstS = q.totalS = 0.1;
        return;
      }
      add(d.at, "service", "answers", sim ? `closest stored question: ${Math.floor(sim * 100)}% alike, not enough` : "nothing similar stored", "note");
    }

    /* 2. the model */
    const model: "small" | "large" = cfg.model === "router" ? (d.kind === "hard" ? "large" : "small") : cfg.model;
    if (cfg.model === "router") add(d.at, "service", "service", d.kind === "hard" ? "hard question: large model" : "easy question: small model", "note");
    const wanted = Math.round(d.out * (cfg.length === "short" || d.kind === "letter" ? 1 : 2.2));
    const capped = cfg.length === "cap" && wanted > REPLY_CAP;
    const out = capped ? REPLY_CAP : wanted;
    let waited = false;
    let hung = false;
    let sentCard = false;

    const fail = (at: number, cause: Cause) => {
      add(at, "service", "user", "“Something went wrong. Please try again.”", "fail");
      bad("failed", cause);
      q.firstS = q.totalS = at - d.at;
    };

    const reply = (at: number, who: "a" | "b") => {
      if (d.card && !cfg.redact && !sentCard) {
        sentCard = true;
        bad("card", "card-number");
        add(at, "service", who, "the prompt contains a full card number", "fail");
      }
      const name = who === "a" ? model : "backup";
      const s = split(`${who}${model}`, at);
      const c = callCost(model, { fresh: d.fresh + s.plain, cached: s.cached, written: s.written, out });
      q.tokensIn += d.fresh + FIXED_TOKENS;
      q.tokensCached += s.cached;
      q.servedBy = who === "a" ? model : "backup";
      add(at, "service", who, `prompt: ${(d.fresh + FIXED_TOKENS).toLocaleString("en-US")} tokens${s.cached ? `, ${s.cached.toLocaleString("en-US")} of them cached` : ""}`, "call");
      const showsWords = cfg.stream && d.kind !== "letter";

      /* our own time limit, on a call that works */
      const tooLong = cfg.timeout === "total" ? c.totalS > TOTAL_LIMIT_S : cfg.timeout === "first" && !cfg.stream ? c.totalS > FIRST_WORD_LIMIT_S : false;
      if (tooLong) {
        const cutS = cfg.timeout === "total" ? TOTAL_LIMIT_S : FIRST_WORD_LIMIT_S;
        q.tokensOut += Math.max(0, Math.round((cutS - c.firstS) * MODELS[model].writePerS));
        q.cost += c.dollars;
        if (showsWords) {
          add(at + c.firstS, who, "user", "first words", "reply");
          add(at + cutS, "service", "user", `we stop the call after ${cutS} s, in the middle of a good answer`, "fail");
          bad("cut-off", "deadline");
          q.firstS = at + c.firstS - d.at;
          q.totalS = at + cutS - d.at;
        } else {
          add(at + cutS, "service", who, `no words after ${cutS} s, so we stop the call`, "fail");
          fail(at + cutS, cfg.stream ? "deadline" : cfg.timeout === "first" ? "deadline-no-stream" : "deadline");
        }
        return;
      }

      q.tokensOut += out;
      q.cost += c.dollars * (who === "b" ? 1.2 : 1);
      let first = at + (showsWords ? c.firstS : c.totalS);
      let end = at + c.totalS;
      if (showsWords) add(first, who, "user", "first words", "reply");

      if (d.kind === "letter") {
        const small = model === "small" ? 1 : 0.5;
        const untested = who === "b" && cfg.fallback === "untested";
        const notJson = (n: number) => cfg.format === "text" && luck(d.seed, 40 + n) < (untested ? 0.6 : 0.24 * small);
        const misread = (n: number) => luck(d.seed, 50 + n) < f.misreads * small * (n ? 0.3 : 1);
        let state: "ok" | "not-json" | "misread" = notJson(0) ? "not-json" : misread(0) ? "misread" : "ok";
        add(end, who, "service", state === "not-json" ? "“Sure! Here is the JSON you asked for: …”" : state === "misread" ? "{ amount: 12.00 }, but the letter says 1,200" : "name, amount and date", state === "ok" ? "reply" : "note");
        if (state !== "ok" && cfg.check) {
          add(end, "service", who, state === "not-json" ? "can’t read it: ask again, with the error" : "amount isn’t in the letter: ask again", "fix");
          q.cost += c.dollars;
          q.tokensOut += out;
          end += c.totalS;
          first = end;
          state = notJson(1) ? "not-json" : misread(1) ? "misread" : "ok";
          add(end, who, "service", state === "ok" ? "name, amount and date, now correct" : state === "not-json" ? "again text around the JSON" : "again the wrong amount", state === "ok" ? "reply" : "note");
          if (state === "misread") {
            add(end, "service", "app", "still wrong: the form goes to a person", "fix");
            state = "ok";
          }
        }
        if (state === "not-json") {
          add(end, "service", "app", "JSON.parse fails, the form stays empty", "fail");
          bad("broken", untested ? "untested" : "not-json");
        } else if (state === "misread") {
          add(end, "service", "app", "the form is saved with the wrong amount", "fail");
          bad("wrong", "misread");
        } else add(end, "service", "app", "the form is filled in", "answer");
      }

      q.firstS = first - d.at;
      q.totalS = end - d.at;

      /* is the answer right? */
      const newPrompt = f.badRelease > 0 && d.at >= RELEASE_AT && (cfg.gate === "none" || cfg.gate === "hand" || (cfg.gate === "canary" && d.at < RELEASE_AT + CANARY_S && luck(d.seed, 30) < 0.1));
      const newModel = f.silentUpgrade > 0 && cfg.version === "latest" && d.at >= UPGRADE_AT && who === "a";
      const judged = d.kind !== "letter";
      let cause: Cause | null = null;
      let says = "";
      if (judged && who === "b" && cfg.fallback === "untested" && luck(d.seed, 31) < 0.35) [cause, says] = ["untested", "ignores the refund rules: it reads this prompt differently"];
      else if (judged && newPrompt && luck(d.seed, 32) < f.badRelease) [cause, says] = [cfg.gate === "canary" ? "canary" : "release", "wrong since prompt version 2"];
      else if (judged && newModel && luck(d.seed, 33) < f.silentUpgrade) [cause, says] = ["upgrade", "wrong since the provider moved “latest”"];
      else if (d.kind === "hard" && model === "small" && luck(d.seed, 34) < 0.35) [cause, says] = ["small-model", "a confident answer that misses a rule"];
      else if (d.kind === "hard" && luck(d.seed, 34) < 0.02) [cause, says] = ["nobody-right", "a confident answer that misses a rule"];
      if (cause) {
        add(end, who, "user", says, "fail");
        bad("wrong", cause);
      } else if (judged && !capped) add(end, who, "user", `the full answer (${name === "backup" ? "backup provider" : `${name} model`}, ${out} tokens)`, "answer");
      if (capped) {
        add(end, who, "user", `the reply stops at ${REPLY_CAP} tokens, in the middle of a sentence`, "fail");
        bad("cut-off", "cap");
      }
      if (q.firstS >= SLOW_S) bad("slow", hung ? "hang" : waited ? "wait" : "no-stream");
      if (key && cfg.cache !== "off" && !cause && !capped && !(d.kind === "account" && cfg.cacheScope === "public") && !stored.some((x) => x.topic === key)) stored.push({ topic: key, from: end, seed: d.seed });
    };

    const attempt = (at: number, n: number) => {
      q.tries = n + 1;
      if (cfg.fallback !== "none" && at < skipUntil) {
        add(at, "service", "b", "provider A keeps failing, so we skip it for now", "fix");
        return reply(at, "b");
      }
      /* what goes wrong, and when we notice */
      const need = d.fresh + (cfg.prompt === "mixed" || (warm.get(`a${model}`) ?? -1e9) < at - PROMPT_CACHE_S ? FIXED_TOKENS : 0);
      let cause: Cause | null = null;
      let seen = at;
      if (down(at)) {
        cause = "outage";
        seen = at + 1;
        add(seen, "a", "service", "503: service unavailable", "fail");
      } else if (!take(at, need)) {
        cause = byJob > 0 && byJob >= byScript ? "limit-job" : byScript > 0 ? "limit-script" : "limit";
        seen = at + 0.1;
        rejected++;
        add(seen, "a", "service", "429: over the limit of tokens per minute", "fail");
      } else if (luck(d.seed, 60 + n) < f.errors) {
        cause = "error";
        seen = at + 0.5;
        add(seen, "a", "service", "529: overloaded", "fail");
      } else if (luck(d.seed, 70 + n) < f.hangs) {
        cause = "hang";
        hung = true;
        const limit = cfg.timeout === "none" ? 60 : cfg.timeout === "total" ? TOTAL_LIMIT_S : FIRST_WORD_LIMIT_S;
        seen = at + limit;
        add(at, "service", "a", "prompt sent", "call");
        add(seen, "service", "a", cfg.timeout === "none" ? "nothing for 60 s, then the connection breaks" : `no words after ${limit} s: we stop waiting`, cfg.timeout === "none" ? "fail" : "fix");
      }
      if (!cause) {
        inRow = 0;
        return reply(at, "a");
      }
      const limited = cause.startsWith("limit");
      if (!limited && ++inRow >= 3 && cfg.fallback !== "none") skipUntil = seen + 30;

      /* what we do about it */
      const max = cfg.retry === "none" ? 0 : cfg.retry === "now" ? 3 : 5;
      const toBackup = cfg.fallback !== "none" && (limited ? n >= max : n >= 1 || max === 0);
      if (toBackup) {
        add(seen, "service", "b", "send it to provider B instead", "fix");
        return later(seen, () => reply(seen, "b"));
      }
      if (n >= max) return fail(seen, cause);
      const wait = cfg.retry === "now" ? 0.2 : cause === "hang" ? 0.1 : 2 ** (n + 1) * (0.5 + 0.5 * luck(d.seed, 80 + n));
      if (limited || cause === "outage" || cause === "error") waited = true;
      add(seen, "service", "service", cfg.retry === "now" ? "try again at once" : `wait ${wait.toFixed(1)} s, then try again`, "note");
      later(seen + wait, () => attempt(seen + wait, n + 1));
    };
    attempt(d.at, 0);
  };

  for (const d of draws) later(d.at, () => start(d));

  /* the job that sorts old messages */
  const messages = Math.round(f.nightJob * 4500);
  const MESSAGE_TOKENS = 400;
  const messageCost = callCost("small", { fresh: MESSAGE_TOKENS, out: 20 }).dollars;
  if (messages) {
    if (cfg.background === "batch") otherCost += (messages * messageCost) / 2;
    else {
      let left = messages;
      const tick = (at: number) => {
        byJob = at < 90 ? 0 : 1;
        while (left && take(at, MESSAGE_TOKENS)) {
          left--;
          otherCost += messageCost;
        }
        if (left) later(at + 0.1, () => tick(at + 0.1));
        else byJob = 0;
      };
      later(90, () => tick(90));
    }
  }

  /* one user's script */
  if (f.script) {
    const gap = Math.max(0.2 / f.script, cfg.userLimit ? 6 : 0);
    const cost = callCost(cfg.model === "large" ? "large" : "small", { fresh: 2000, out: 100 }).dollars;
    for (let at = 330; at < 510; at += gap) {
      later(at, () => {
        if (!cfg.userLimit) byScript = 1;
        if (take(at, 2000)) otherCost += cost;
      });
    }
    later(511, () => (byScript = 0));
  }

  while (queue.length) queue.shift()!.run();

  const ORDER: IncidentType[] = ["leak", "card", "wrong", "broken", "cut-off", "failed", "slow"];
  for (const q of questions) {
    q.incidents.sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type));
    q.steps.sort((a, b) => a.t - b.t);
  }
  const has = (t: IncidentType, ...causes: Cause[]) => questions.filter((q) => q.incidents.some((i) => i.type === t && (!causes.length || causes.includes(i.cause)))).length;
  const notRight = questions.filter((q) => q.incidents.some((i) => i.type !== "slow" && i.type !== "card")).length;
  const firsts = questions.map((q) => q.firstS).sort((a, b) => a - b);
  const tokensIn = questions.reduce((a, q) => a + q.tokensIn, 0);
  const metrics: LlmMetrics = {
    questions: QUESTIONS,
    good: questions.filter((q) => !q.incidents.length).length,
    rightPct: (1 - notRight / QUESTIONS) * 100,
    failed: has("failed"),
    slow: has("slow"),
    wrong: has("wrong"),
    wrongCached: has("wrong", "lookalike"),
    wrongRelease: has("wrong", "release", "canary"),
    wrongUpgrade: has("wrong", "upgrade"),
    wrongBackup: has("wrong", "untested") + has("broken", "untested"),
    wrongValues: has("wrong", "misread"),
    broken: has("broken"),
    cutOffs: has("cut-off"),
    leaks: has("leak"),
    cards: has("card"),
    p95First: firsts[Math.floor(QUESTIONS * 0.95)],
    costPer1000: ((questions.reduce((a, q) => a + q.cost, 0) + otherCost) / QUESTIONS) * 1000,
    cachedPct: (questions.filter((q) => q.servedBy === "cache").length / QUESTIONS) * 100,
    promptCachedPct: tokensIn ? (questions.reduce((a, q) => a + q.tokensCached, 0) / tokensIn) * 100 : 0,
    rejected,
  };
  return { questions, metrics };
}

/* ------------------------------------------------------------------ diagnosis */
export interface Diagnosis {
  stage: StageId;
  problem: string;
  fix: string;
  key?: keyof LlmConfig;
}

export function diagnose(i: Incident, c: LlmConfig): Diagnosis {
  switch (i.cause) {
    case "someone-else":
      return { stage: "answers", problem: "“What’s my balance?” is the same question from everybody, so the cache returned another customer’s answer.", fix: "Store only answers that are the same for everybody. Personal questions skip the cache.", key: "cacheScope" };
    case "lookalike":
      return { stage: "answers", problem: "Two questions with almost the same words and different answers. The cache thought they were the same.", fix: "Ask for a closer match. You get fewer hits, and the ones you get are right.", key: "cache" };
    case "card-number":
      return { stage: "privacy", problem: "The customer typed a full card number, and it went to the provider and into your logs.", fix: "Replace card numbers with a placeholder in your code, before the prompt is built.", key: "redact" };
    case "small-model":
      return { stage: "model", problem: "The small model isn’t good enough for questions that need several rules at once.", fix: "Send only the hard questions to the large model.", key: "model" };
    case "nobody-right":
      return { stage: "model", problem: "Even the large model gets a few hard questions wrong. No setting changes that.", fix: "Add this question to the golden set, so that the next prompt is tested on it." };
    case "release":
      return c.gate === "hand"
        ? { stage: "release", problem: "Somebody tried the new prompt on five questions, and all five were fine. The refund questions broke.", fix: "Run a golden set of real questions on every change, and block the release when the score drops.", key: "gate" }
        : { stage: "release", problem: "A new prompt went to every customer at once, and nobody had measured it.", fix: "Run a golden set of real questions on every change, and block the release when the score drops.", key: "gate" };
    case "canary":
      return { stage: "release", problem: "The new prompt went to 10% of customers first. They are the ones who found out that it was worse.", fix: "Test on a golden set first. Then the canary only has to catch what the set missed.", key: "gate" };
    case "upgrade":
      return { stage: "model", problem: "You changed nothing. The name “latest” now points to a new model version, which reads your prompt differently.", fix: "Pin the exact version, and treat an upgrade like any other release.", key: "version" };
    case "untested":
      return { stage: "fallback", problem: "Provider B got the prompt that was written for provider A, and followed it differently.", fix: "Keep a prompt for B, and run the golden set against it too.", key: "fallback" };
    case "misread":
      return { stage: "format", problem: "The reply had the right shape and the wrong amount. A schema can’t see that.", fix: "Check the values in code: is this amount in the letter? If not, ask again once, then give it to a person.", key: "check" };
    case "not-json":
      return { stage: "format", problem: "The prompt asked for JSON, and the model wrote a friendly sentence around it. The app couldn’t read it.", fix: "Send a schema with the call. The provider then only lets the model write tokens that fit it.", key: "format" };
    case "cap":
      return { stage: "reply", problem: `The reply was cut at ${REPLY_CAP} tokens. The model doesn’t know about the cap, so it doesn’t write shorter.`, fix: "Ask for a short answer in the prompt, and keep the cap only as a safety net far above it.", key: "length" };
    case "deadline":
      return { stage: "timeout", problem: `The answer was fine and still coming, and our ${TOTAL_LIMIT_S} s limit stopped it.`, fix: "Limit the time until the first word. A call that is writing is healthy.", key: "timeout" };
    case "deadline-no-stream":
      return { stage: "reply", problem: "Without streaming, the first word arrives together with the last one. A limit on the first word stops every longer answer.", fix: "Stream the reply.", key: "stream" };
    case "limit-job":
      return { stage: "background", problem: "The job that sorts old messages uses the same tokens per minute as your customers, and it takes all of them.", fix: "Send the job through the batch API: its own limits, and half the price.", key: "background" };
    case "limit-script":
      return { stage: "limits", problem: "One user’s script used up the tokens per minute for everybody.", fix: "Limit the calls per user in your own service, before the provider limits all of you.", key: "userLimit" };
    case "limit":
    case "wait":
      if (c.retry === "none") return { stage: "retries", problem: "Too many tokens in one minute. The provider answered 429, and the customer got an error.", fix: "Wait and try again: longer each time, with a random part.", key: "retry" };
      if (c.retry === "now") return { stage: "retries", problem: "Three more tries in under a second. The limit was still full each time.", fix: "Wait longer after each try, with a random part, so that the limit can refill.", key: "retry" };
      if (c.prompt === "mixed" && i.cause === "limit") return { stage: "prompt", problem: "Every prompt spends 6,000 tokens of the limit on the same instructions.", fix: "Put the fixed text first. This provider doesn’t count cached tokens towards the limit.", key: "prompt" };
      if (c.background === "live") return { stage: "background", problem: "The question had to wait for free tokens, next to a job that takes them all.", fix: "Send the job through the batch API: its own limits, and half the price.", key: "background" };
      if (c.prompt === "mixed") return { stage: "prompt", problem: "The question waited until the limit had room again. Every prompt spends 6,000 tokens of it on the same instructions.", fix: "Put the fixed text first. This provider doesn’t count cached tokens towards the limit.", key: "prompt" };
      if (!c.userLimit) return { stage: "limits", problem: "The question had to wait for free tokens, next to a script that takes them all.", fix: "Limit the calls per user in your own service.", key: "userLimit" };
      return c.fallback === "none"
        ? { stage: "fallback", problem: "The provider kept failing, and the customer waited for our retries.", fix: "Send the question to a second provider after the first failed retry.", key: "fallback" }
        : { stage: "retries", problem: "The first try failed, so this answer started a few seconds late.", fix: "Nothing to change: this is what a retry costs." };
    case "error":
      return { stage: "retries", problem: "The provider was busy for a moment (529), and we gave up after one try.", fix: "Call again after a short wait. Most of these errors are gone in a second.", key: "retry" };
    case "hang":
      if (c.timeout !== "first") return { stage: "timeout", problem: c.timeout === "none" ? "The call never answered, and we waited 60 seconds for it." : `The call never answered, and we only noticed after ${TOTAL_LIMIT_S} s.`, fix: "Stop when there is no first word after 3 s, and try again.", key: "timeout" };
      return c.retry === "none" ? { stage: "retries", problem: "We stopped waiting after 3 s, and then gave up.", fix: "Call again. The next one almost always works.", key: "retry" } : { stage: "timeout", problem: "The first call hung, so this answer started a few seconds late.", fix: "Nothing to change: this is what a retry costs." };
    case "outage":
      return { stage: "fallback", problem: "Provider A was down for minutes. Retries only help when the problem is shorter than your patience.", fix: "Add a second provider, with a prompt you have tested on it.", key: "fallback" };
    case "no-stream":
      return c.stream
        ? { stage: "reply", problem: "The customer waited until the whole reply was written.", fix: "Ask for a shorter answer.", key: "length" }
        : { stage: "reply", problem: "The customer looked at a spinner until the last word was written.", fix: "Stream the reply: show each word as soon as it exists.", key: "stream" };
  }
}
