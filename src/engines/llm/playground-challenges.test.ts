import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { nextDist, PROMPTS, sample, shape } from "./generation.ts";
import { CAPITAL, challengeWon, PLAYGROUND_CHALLENGES, SOUP, STORY, type PlaygroundFacts, type SampleRun } from "./playground-challenges.ts";

function makeRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** What "Sample 100 times" records, at the first position after the prompt. */
function roll(prompt: number, temp: number, topP: number, seed: number): SampleRun {
  const sh = shape(nextDist(PROMPTS[prompt].toks), temp, topP);
  const counts: Record<string, number> = {};
  const r = makeRandom(seed);
  for (let i = 0; i < 100; i++) {
    const t = sample(sh, r);
    counts[t] = (counts[t] ?? 0) + 1;
  }
  return { prompt, temp, topP, at: 0, counts };
}

/** Generate one sentence the way the playground does. */
function sentence(prompt: number, temp: number, topP: number, seed: number): string[] {
  const toks = [...PROMPTS[prompt].toks];
  const r = makeRandom(seed);
  const out: string[] = [];
  while (out.length < 9) {
    const t = sample(shape(nextDist(toks), temp, topP), r);
    toks.push(t);
    out.push(t);
    if (t === "." || t === "!") break;
  }
  return out;
}

const facts = (f: Partial<PlaygroundFacts> & { prompt: number; temp: number; topP: number }): PlaygroundFacts => ({ samples: null, generated: [], ...f });
const byId = (id: string) => PLAYGROUND_CHALLENGES.find((c) => c.id === id)!;

describe("LLM playground challenges", () => {
  it("none is won from its starting dials", () => {
    for (const c of PLAYGROUND_CHALLENGES) {
      assert.equal(challengeWon(c, facts(c.start)), false, c.id);
      assert.equal(challengeWon(c, facts({ ...c.start, samples: roll(c.start.prompt, c.start.temp, c.start.topP, 1) })), false, c.id);
    }
  });

  it("greedy: temperature 0 wins, temperature 0.8 doesn't", () => {
    for (const seed of [1, 2, 3]) {
      assert.ok(challengeWon(byId("greedy"), facts({ prompt: STORY, temp: 0, topP: 1, samples: roll(STORY, 0, 1, seed) })));
      assert.ok(!challengeWon(byId("greedy"), facts({ prompt: STORY, temp: 0.8, topP: 1, samples: roll(STORY, 0.8, 1, seed) })));
    }
  });

  it("confident: only Capital keeps a word above 80% at 1.2", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      assert.ok(challengeWon(byId("confident"), facts({ prompt: CAPITAL, temp: 1.2, topP: 1, samples: roll(CAPITAL, 1.2, 1, seed) })));
      for (const p of [SOUP, STORY]) {
        assert.ok(!challengeWon(byId("confident"), facts({ prompt: p, temp: 1.2, topP: 1, samples: roll(p, 1.2, 1, seed) })));
      }
    }
  });

  it("tail: top-p 0.6 trims the soup to 3 words; temperature alone can't", () => {
    for (const seed of [1, 2, 3]) {
      assert.ok(challengeWon(byId("tail"), facts({ prompt: SOUP, temp: 1, topP: 0.6, samples: roll(SOUP, 1, 0.6, seed) })));
      assert.ok(!challengeWon(byId("tail"), facts({ prompt: SOUP, temp: 1, topP: 1, samples: roll(SOUP, 1, 1, seed) })));
    }
  });

  it("nucleus: a top-p between 0.6 and 0.9 works, the extremes don't", () => {
    for (const topP of [0.65, 0.7, 0.8, 0.9]) assert.ok(challengeWon(byId("nucleus"), facts({ prompt: CAPITAL, temp: 1, topP })), String(topP));
    for (const topP of [0.5, 0.95, 1]) assert.ok(!challengeWon(byId("nucleus"), facts({ prompt: CAPITAL, temp: 1, topP })), String(topP));
  });

  it("surprise: some sentence at T=1 wins within a few tries; greedy never does", () => {
    let tries = 0;
    while (!challengeWon(byId("surprise"), facts({ prompt: SOUP, temp: 1, topP: 1, generated: sentence(SOUP, 1, 1, tries + 1) }))) {
      tries++;
      assert.ok(tries < 20, "should happen within 20 sentences");
    }
    for (const seed of [1, 2, 3]) assert.ok(!challengeWon(byId("surprise"), facts({ prompt: SOUP, temp: 0, topP: 1, generated: sentence(SOUP, 0, 1, seed) })));
  });
});
