/**
 * Challenges for the LLM Playground. Pure: each one reads what the player has done (the dials, the
 * last "Sample 100 times" run, the tokens generated so far) and says which of its goals are met.
 */
import { nextDist, PROMPTS, shape } from "./generation.ts";

export const SOUP = 0;
export const CAPITAL = 1;
export const STORY = 2;

/** The last "Sample 100 times" run: the dials it used and where in the text it sampled. */
export interface SampleRun {
  prompt: number;
  temp: number;
  topP: number;
  /** Tokens generated before the sampled position (0 = the first token after the prompt). */
  at: number;
  counts: Record<string, number>;
}

export interface PlaygroundFacts {
  prompt: number;
  temp: number;
  topP: number;
  samples: SampleRun | null;
  /** The generated tokens so far, after the prompt. */
  generated: ReadonlyArray<string>;
}

export interface PlaygroundChallenge {
  id: string;
  title: string;
  goal: string;
  hint: string;
  win: string;
  instant: true;
  /** The dials the challenge starts from. */
  start: { prompt: number; temp: number; topP: number };
  checks: (f: PlaygroundFacts) => ReadonlyArray<{ label: string; ok: boolean }>;
}

const distinct = (r: SampleRun) => Object.values(r.counts).filter((n) => n > 0).length;
const top = (r: SampleRun) => Math.max(0, ...Object.values(r.counts));
const kept = (prompt: number, temp: number, topP: number) => shape(nextDist(PROMPTS[prompt].toks), temp, topP).filter((d) => !d.cut).length;

/** The probability the model gave each generated token when it was picked. */
export function pickProbabilities(prompt: number, generated: ReadonlyArray<string>): number[] {
  const toks = [...PROMPTS[prompt].toks];
  return generated.map((t) => {
    const p = nextDist(toks).find(([tok]) => tok === t)?.[1] ?? 0;
    toks.push(t);
    return p;
  });
}

const finished = (g: ReadonlyArray<string>) => g.length > 0 && (g[g.length - 1] === "." || g[g.length - 1] === "!" || g.length >= 9);

export const PLAYGROUND_CHALLENGES: ReadonlyArray<PlaygroundChallenge> = [
  {
    id: "greedy",
    title: "Same answer every time",
    goal: "On the Story prompt, make Sample 100 times give the same next word all 100 times.",
    hint: "The model always produces a spread of probabilities. Which dial decides how the sampler picks from it, and what happens at its lowest setting?",
    win: "At temperature 0 the sampler always takes the most likely token: greedy decoding. Use it for extraction and classification, where you want one stable answer. (Real servers can still differ in the last digits between runs, because batching changes floating-point order.)",
    instant: true,
    start: { prompt: STORY, temp: 0.8, topP: 1 },
    checks: (f) => [
      { label: "Story prompt", ok: f.prompt === STORY },
      { label: "100 samples, all one word", ok: Boolean(f.samples && f.samples.prompt === STORY && distinct(f.samples) === 1) },
    ],
  },
  {
    id: "confident",
    title: "When temperature barely matters",
    goal: "Keep temperature at 1.2 or more and top-p at 1. Find the prompt where one word still wins at least 80 of 100 samples.",
    hint: "Temperature reshapes the probabilities the model gives. Look at the bars for each prompt: which one is already almost certain?",
    win: "Temperature stretches or flattens the model's distribution, but it can't invent doubt the model doesn't have: Paris starts at 92% and is still above 80% at 1.2. How varied the output is depends on the context as much as on the dial.",
    instant: true,
    start: { prompt: SOUP, temp: 1.2, topP: 1 },
    checks: (f) => {
      const r = f.samples;
      const dials = f.temp >= 1.2 - 1e-9 && f.topP >= 1 - 1e-9;
      return [
        { label: "Temperature ≥ 1.2, top-p 1", ok: dials },
        { label: "Sampled with those dials: one word ≥ 80 of 100", ok: Boolean(r && r.temp >= 1.2 - 1e-9 && r.topP >= 1 - 1e-9 && top(r) >= 80) },
      ];
    },
  },
  {
    id: "tail",
    title: "Cut the long tail",
    goal: "The soup's next word has 8 candidates. Keep temperature at 1 or more, yet make 100 samples use only 2 or 3 different words.",
    hint: "Temperature can't remove a candidate, it only makes it less likely. The other dial keeps the smallest set of top words whose probabilities add up to its value.",
    win: "Top-p (nucleus sampling) drops the unlikely tail, where odd words come from, while keeping some variety among the good ones. Most teams tune one of the two dials, not both, and leave the other near its default.",
    instant: true,
    start: { prompt: SOUP, temp: 1, topP: 1 },
    checks: (f) => {
      const r = f.samples;
      return [
        { label: "Temperature ≥ 1", ok: f.temp >= 1 - 1e-9 },
        { label: "Soup, first word: 2 or 3 different words in 100 samples", ok: Boolean(r && r.prompt === SOUP && r.at === 0 && r.temp >= 1 - 1e-9 && distinct(r) >= 2 && distinct(r) <= 3) },
      ];
    },
  },
  {
    id: "nucleus",
    title: "One top-p, two prompts",
    goal: "At temperature 1, find a top-p that leaves Capital a single candidate but keeps 4 or more for Story.",
    hint: "Read the bars of both prompts. Top-p keeps adding words, most likely first, until their probabilities add up to its value. Paris alone is 0.92.",
    win: "Top-p adapts: when the model is sure it keeps one word, when it's unsure it keeps many. A fixed top-k (say 4) would keep 4 for both, including three wrong capitals.",
    instant: true,
    start: { prompt: CAPITAL, temp: 1, topP: 1 },
    checks: (f) => {
      const t1 = Math.abs(f.temp - 1) < 1e-9;
      return [
        { label: "Temperature 1", ok: t1 },
        { label: "Capital keeps 1 candidate", ok: t1 && kept(CAPITAL, f.temp, f.topP) === 1 },
        { label: "Story keeps 4 or more", ok: t1 && kept(STORY, f.temp, f.topP) >= 4 },
      ];
    },
  },
  {
    id: "surprise",
    title: "One unlikely word",
    goal: "Generate soup sentences until one finishes with a word the model gave less than a 10% chance.",
    hint: "Keep top-p at 1 so the tail stays in play, and press Next token (or Auto). Each sentence is a new roll: Reset and go again.",
    win: "Sampling sometimes takes an unlikely word, and every word after it is predicted from it, so the whole sentence bends around that choice. That's one root of odd or made-up output. At temperature 0, or with a tighter top-p, it can't happen.",
    instant: true,
    start: { prompt: SOUP, temp: 1, topP: 1 },
    checks: (f) => [
      { label: "Soup prompt", ok: f.prompt === SOUP },
      { label: "A word under 10% was picked", ok: f.prompt === SOUP && pickProbabilities(SOUP, f.generated).some((p) => p < 0.1) },
      { label: "The sentence finished", ok: finished(f.generated) },
    ],
  },
];

export function challengeWon(c: PlaygroundChallenge, f: PlaygroundFacts): boolean {
  return c.checks(f).every((x) => x.ok);
}
