/** The LLM Playground challenges as questions with a few moves: the dials of the toy model, sampled 100 times. */
import { pct, playTopic, strip, type CaseSpec, type CaseTopic, type Move, type Played } from "../cases/cases.ts";
import { nextDist, PROMPTS, sample, shape } from "./generation.ts";
import { CAPITAL, PLAYGROUND_CHALLENGES, pickProbabilities, SOUP, STORY } from "./playground-challenges.ts";

interface Settings {
  prompt: number;
  temp: number;
  topP: number;
}

const MOVES: Record<string, Move<Settings>> = {
  temp0: { label: "Set the temperature to 0", patch: { temp: 0 }, on: "sampler", chip: "temperature 0" },
  temp05: { label: "Set the temperature to 0.5", patch: { temp: 0.5 }, on: "sampler", chip: "temperature 0.5" },
  temp07: { label: "Set the temperature to 0.7", patch: { temp: 0.7 }, on: "sampler", chip: "temperature 0.7" },
  temp2: { label: "Raise the temperature to 2", patch: { temp: 2 }, on: "sampler", chip: "temperature 2" },
  p95: { label: "Keep the top words up to 95% (top-p 0.95)", patch: { topP: 0.95 }, on: "sampler", chip: "top-p 0.95" },
  p90: { label: "Keep the top words up to 90% (top-p 0.9)", patch: { topP: 0.9 }, on: "sampler", chip: "top-p 0.9" },
  p80: { label: "Keep the top words up to 80% (top-p 0.8)", patch: { topP: 0.8 }, on: "sampler", chip: "top-p 0.8" },
  p60: { label: "Keep the top words up to 60% (top-p 0.6)", patch: { topP: 0.6 }, on: "sampler", chip: "top-p 0.6" },
  p50: { label: "Keep the top words up to 50% (top-p 0.5)", patch: { topP: 0.5 }, on: "sampler", chip: "top-p 0.5" },
  story: { label: "Ask for a story: “Once upon a time, there was a…”", patch: { prompt: STORY }, on: "prompt", chip: "a story" },
  capital: { label: "Ask for a fact: “The capital of France is…”", patch: { prompt: CAPITAL }, on: "prompt", chip: "a fact" },
};

const SPECS: Record<string, CaseSpec> = {
  greedy: {
    map: "prompt > model > sampler",
    hurt: { sampler: "picks at random" },
    moves: [["p80", "The odd words are gone. It still rolls the dice among the rest."], "temp0", ["temp05", "The top word wins more often, but not every time."]],
    without: { temp0: "The model gives each word a chance, and the sampler rolls the dice." },
  },
  confident: {
    map: "prompt > model > sampler",
    hurt: { model: "many words could follow", sampler: "temperature 1.2" },
    moves: [["story", "After “there was a…”, almost any noun could follow."], ["temp2", "That flattens the odds even more."], "capital"],
    without: { capital: "Many words could describe a soup, so no single one can win." },
  },
  tail: {
    map: "prompt > model > sampler",
    hurt: { sampler: "any of 8 words" },
    moves: [["temp2", "That gives the unlikely words an even better chance."], "p60", ["p95", "Only the least likely words are gone. Too many are left."]],
    without: { p60: "Every one of the 8 words can come up, even the odd ones." },
  },
  nucleus: {
    map: "prompt > model > sampler",
    hurt: { sampler: "keeps every word" },
    moves: [["p50", "Too strict: the story has only a few words to pick from now."], ["p95", "Too loose: Paris alone is 92%, so a wrong word gets in to fill up the rest."], "p80"],
    without: { p80: "Nothing is cut, so even wrong capitals have a chance." },
  },
  surprise: {
    map: "prompt > model > sampler",
    hurt: { sampler: "now and then, an odd word" },
    moves: [["temp07", "Odd words are rarer now, not gone."], "p60", ["temp2", "Now odd words come up all the time."]],
    without: { p60: "Any word can be picked, and every word after it has to follow from it." },
  },
};

const TEXT: Record<string, { pattern: string; goal: string; hint?: string; win?: string }> = {
  greedy: { pattern: "Temperature 0", goal: "The same prompt gives a different story every time. Make the model pick the same next word 100 times out of 100.", hint: "The model always gives a list of chances. Which dial decides how much luck is in the pick?" },
  confident: { pattern: "Temperature and certainty", goal: "The temperature is high, so “The soup was…” can go anywhere. Keep it at 1.2 or more. When does one word still win 80 of 100 times?", hint: "The temperature reshapes the model’s chances. When is the model almost certain anyway?" },
  tail: { pattern: "Top-p", goal: "The next word about the soup can be any of 8. Keep the temperature, but allow only the best 2 or 3 words.", hint: "One dial keeps the most likely words until their chances add up to its value, and drops the rest." },
  nucleus: { pattern: "Top-p adapts", goal: "Find one top-p that leaves a single word for a fact, and at least 4 words for a story.", hint: "Paris alone has 92%. Top-p keeps adding words until it reaches its value." },
  surprise: { pattern: "Where odd output comes from", goal: "In about half of the soup sentences, the model picks a word that it gave less than 10%, and the rest has to follow from it. Make sure that never happens.", hint: "Making odd words rarer isn’t enough. What removes them?" },
};

function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const said = (tok: string) => `“${tok.trim()}”`;

function sentence(prompt: number, temp: number, topP: number, random: () => number): string[] {
  const toks = [...PROMPTS[prompt].toks];
  const out: string[] = [];
  while (out.length < 9 && out.at(-1) !== "." && out.at(-1) !== "!") {
    const t = sample(shape(nextDist(toks), temp, topP), random);
    toks.push(t);
    out.push(t);
  }
  return out;
}

function play(id: string, o: Partial<Settings>): Played {
  const c = PLAYGROUND_CHALLENGES.find((x) => x.id === id);
  if (!c) throw new Error(`unknown challenge ${id}`);
  const { prompt, temp, topP } = { ...c.start, ...(id === "greedy" ? { topP: 1 } : {}), ...o };
  const random = rng(7);

  if (id === "surprise") {
    const all = Array.from({ length: 100 }, () => sentence(SOUP, temp, topP, random));
    const odd = all.flatMap((s, i) => (pickProbabilities(SOUP, s).some((p) => p < 0.1) ? [i] : []));
    const show = all[odd[0] ?? 0];
    const p = pickProbabilities(SOUP, show);
    return {
      won: odd.length === 0,
      checks: [{ label: "No sentence contains a word under 10%", ok: odd.length === 0, now: `${odd.length} of 100 do` }],
      strips: [{ ...strip("Sentences without an odd word", 100, odd, 100), pick: false }],
      log: [{ who: "Prompt", what: PROMPTS[SOUP].toks.join(""), tone: "" }, ...show.map((t, i) => ({ who: `Word ${i + 1}`, what: `${said(t)}, which had a chance of ${pct(p[i])}`, tone: p[i] < 0.1 ? ("bad" as const) : ("" as const) }))],
    };
  }

  if (id === "nucleus") {
    const rows = [CAPITAL, STORY].map((n) => {
      const kept = shape(nextDist(PROMPTS[n].toks), temp, topP).filter((d) => !d.cut);
      return { id: n, n: kept.length, ok: n === CAPITAL ? kept.length === 1 : kept.length >= 4, text: `${PROMPTS[n].toks.join("")}… ${kept.map((d) => d.tok.trim()).join(", ")}`, note: `${kept.length} ${kept.length === 1 ? "word" : "words"}` };
    });
    return {
      won: rows.every((r) => r.ok),
      checks: [
        { label: "One word is left for the fact", ok: rows[0].ok, now: `${rows[0].n}` },
        { label: "4 or more are left for the story", ok: rows[1].ok, now: `${rows[1].n}` },
      ],
      strips: [{ label: "Prompts with the right choice of words", good: rows.filter((r) => r.ok).length, total: 2, cells: [], pick: false, rows }],
      log: [],
    };
  }

  const dist = shape(nextDist(PROMPTS[prompt].toks), temp, topP);
  const counts: Record<string, number> = {};
  for (let i = 0; i < 100; i++) {
    const t = sample(dist, random);
    counts[t] = (counts[t] ?? 0) + 1;
  }
  const words = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const facts = { prompt, temp, topP, generated: [], samples: { prompt, temp, topP, at: 0, counts } };
  const won = c.checks(facts).every((x) => x.ok);
  const allowed = id === "tail" ? 3 : 1;
  const good = words.slice(0, allowed).reduce((a, [, n]) => a + n, 0);
  const goal = id === "tail" ? { label: "Only 2 or 3 different words", now: `${words.length}` } : { label: id === "greedy" ? "The same word every time" : "One word wins at least 80 of 100 times", now: `${words[0][1]} of 100` };
  return {
    won,
    checks: [{ ...goal, ok: won }],
    strips: [{ label: id === "tail" ? "Picks among the top 3 words" : "Picks of the top word", good, total: 100, cells: [], pick: false, rows: words.map(([t, n], i) => ({ id: i, ok: i < allowed, text: `${PROMPTS[prompt].toks.join("")} ${said(t)}`, note: `${n} of 100` })) }],
    log: [],
  };
}

export const llmCases: CaseTopic = playTopic<Settings>({
  noun: "word",
  plural: "words",
  board: "Turn the dials yourself",
  nodes: { prompt: "Prompt", model: "Model", sampler: "Sampler" },
  challenges: PLAYGROUND_CHALLENGES.map((c) => ({ id: c.id, title: c.title, win: c.win, hint: c.hint, ...TEXT[c.id] })),
  specs: SPECS,
  moves: MOVES,
  play,
});
