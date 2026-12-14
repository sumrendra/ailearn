import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { Theme } from "../types.ts";
import { LlmEngine, PROMPTS, nextDist, sample, shape, type Phase } from "./generation.ts";

const THEME: Theme = {
  ink: "#111111",
  muted: "#666666",
  line: "#cccccc",
  lane: "#eeeeee",
  surface: "#ffffff",
  accent: "#2563eb",
  accent2: "#ea580c",
  accentSoft: "#dbeafe",
  warn: "#d97706",
  bad: "#dc2626",
  ok: "#16a34a",
};

function makeSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function advance(engine: LlmEngine, seconds: number, step = 0.05): void {
  const steps = Math.round(seconds / step);
  for (let i = 0; i < steps; i++) {
    engine.update(step);
  }
}

describe("nextDist", () => {
  it("puts ' Paris' first for '...France is' and falls back to END for unknown tokens", () => {
    const franceDist = nextDist(["The", " capital", " of", " France", " is"]);
    assert.equal(franceDist[0][0], " Paris");
    assert.equal(franceDist[0][1], 0.92);

    const unknownDist = nextDist(["hello", "xyzzy"]);
    assert.deepEqual(unknownDist, [
      [".", 0.62],
      ["!", 0.14],
      [",", 0.12],
      [" and", 0.07],
      [" today", 0.05],
    ]);
  });

  it("handles Object.prototype property names safely without crashing", () => {
    const protoDist = nextDist(["constructor", "toString"]);
    assert.equal(protoDist[0][0], ".");
  });
});

describe("shape", () => {
  it("handles temperature 0, temperature 1 / topP 1, and topP 0.5 truncation", () => {
    const d = nextDist(PROMPTS[0].toks);

    const greedy = shape(d, 0, 1);
    assert.equal(greedy[0].p, 1);
    for (let i = 1; i < greedy.length; i++) {
      assert.equal(greedy[i].p, 0);
    }

    const identity = shape(d, 1, 1);
    for (const entry of identity) {
      assert.equal(entry.cut, false);
      assert.ok(Math.abs(entry.p - entry.base) < 1e-12);
    }

    const nucleus = shape(d, 1, 0.5);
    const kept = nucleus.filter(x => !x.cut);
    const cut = nucleus.filter(x => x.cut);
    assert.equal(kept.length, 2);
    assert.ok(cut.length > 0);
    for (const entry of cut) {
      assert.equal(entry.p, 0);
    }
    const keptSum = kept.reduce((s, x) => s + x.p, 0);
    assert.ok(Math.abs(keptSum - 1) < 1e-12);
  });

  it("keeps the top token when topP <= 0 and picks max weight on unsorted input at temp 0", () => {
    const unsorted: ReadonlyArray<readonly [string, number]> = [
      [" low", 0.2],
      [" high", 0.8],
    ];
    const greedyUnsorted = shape(unsorted, 0, 1);
    assert.equal(greedyUnsorted[0].p, 0);
    assert.equal(greedyUnsorted[1].p, 1);

    const zeroTopP = shape(nextDist(PROMPTS[0].toks), 1, 0);
    assert.equal(zeroTopP[0].cut, false);
    assert.equal(zeroTopP[0].p, 1);
    assert.ok(zeroTopP.slice(1).every(x => x.cut && x.p === 0));
  });
});

describe("sample", () => {
  it("returns the first token for 0 and the last non-cut token for 0.9999", () => {
    const shaped = shape(nextDist(PROMPTS[0].toks), 1, 0.5);
    const nonCut = shaped.filter(x => !x.cut);
    assert.equal(sample(shaped, () => 0), nonCut[0].tok);
    assert.equal(sample(shaped, () => 0.9999), nonCut[nonCut.length - 1].tok);
  });
});

describe("LlmEngine", () => {
  it("generates tokens, stops on '.'/'!' or MAX_GEN=9, and restarts on play:true", () => {
    const engine = new LlmEngine({ random: makeSeededRandom(7) });
    let tokenEvents = 0;
    engine.onToken = () => {
      tokenEvents++;
    };

    engine.setState({ prompt: 0, play: true });
    assert.equal(engine.promptLength, 8);
    assert.equal(engine.tokens.length, 8);
    assert.equal<Phase>(engine.phase, "fwd");

    let safety = 0;
    while (engine.phase !== "done" && safety < 2000) {
      engine.update(0.05);
      safety++;
    }
    assert.equal<Phase>(engine.phase, "done");
    const generated = engine.tokens.length - engine.promptLength;
    assert.ok(generated >= 1 && generated <= 9);
    assert.equal(tokenEvents, generated);
    const lastTok = engine.tokens[engine.tokens.length - 1];
    assert.ok(lastTok === "." || lastTok === "!" || generated === 9);
    assert.ok(engine.render(THEME).includes("end of sentence · restarting"));

    // Advance past done duration (2.2s) to restart from prompt
    advance(engine, 2.3);
    assert.equal(engine.tokens.length, engine.promptLength);
    assert.deepEqual(engine.tokens, PROMPTS[0].toks);
    assert.equal(engine.phase, "fwd");
  });

  it("stepOnce() with play:false appends exactly one token then returns to idle", () => {
    const engine = new LlmEngine({ random: makeSeededRandom(11) });
    engine.setState({ prompt: 0, play: false });
    assert.equal<Phase>(engine.phase, "idle");

    engine.stepOnce();
    assert.equal<Phase>(engine.phase, "fwd");

    let ticks = 0;
    while (engine.tokens.length === engine.promptLength && ticks < 200) {
      engine.update(0.05);
      ticks++;
    }
    assert.equal(engine.tokens.length, engine.promptLength + 1);
    assert.equal<Phase>(engine.phase, "idle");

    advance(engine, 3.0);
    assert.equal(engine.tokens.length, engine.promptLength + 1);
    assert.equal<Phase>(engine.phase, "idle");
  });

  it("configure starts generation on play:true without resetting from idle, and resets from done", () => {
    const engine = new LlmEngine({ random: makeSeededRandom(19) });
    engine.setState({ prompt: 0, play: false });
    engine.stepOnce();
    advance(engine, 3.0);
    assert.equal<Phase>(engine.phase, "idle");
    const afterStep = engine.tokens.length;
    assert.equal(afterStep, engine.promptLength + 1);

    engine.configure({ play: true, temp: 0.5, topP: 0.8 });
    assert.equal<Phase>(engine.phase, "fwd");
    assert.equal(engine.tokens.length, afterStep);
    assert.deepEqual(engine.metrics(), { tokens: afterStep, temp: 0.5, topP: 0.8 });

    let safety = 0;
    while (engine.phase !== "done" && safety < 2000) {
      engine.update(0.05);
      safety++;
    }
    assert.equal<Phase>(engine.phase, "done");

    engine.configure({ play: false });
    engine.configure({ play: true });
    assert.equal<Phase>(engine.phase, "fwd");
    assert.equal(engine.tokens.length, engine.promptLength);
  });

  it("reducedMotion jumps flying token directly to destination during append", () => {
    const animated = new LlmEngine({ random: makeSeededRandom(7), reducedMotion: false });
    const reduced = new LlmEngine({ random: makeSeededRandom(7), reducedMotion: true });
    animated.setState({ prompt: 0, play: true });
    reduced.setState({ prompt: 0, play: true });

    let ticks = 0;
    while (animated.phase !== "append" && ticks < 200) {
      animated.update(0.05);
      reduced.update(0.05);
      ticks++;
    }
    assert.equal<Phase>(animated.phase, "append");
    assert.equal<Phase>(reduced.phase, "append");
    // Advance slightly into append (0.1s of 0.5s): animated is mid-flight, reduced is already at destination
    animated.update(0.1);
    reduced.update(0.1);
    assert.notEqual(animated.render(THEME), reduced.render(THEME));
  });

  it("resets stale stepOnce state when reset/setState switches to pulse mode", () => {
    const engine = new LlmEngine({ random: makeSeededRandom(5) });
    engine.setState({ prompt: 0, play: false });
    engine.stepOnce();
    // Interrupt mid-forward-pass with pulse-only state
    engine.setState({ prompt: 0, play: false, pulse: true });

    advance(engine, 3.0);
    assert.equal(engine.tokens.length, engine.promptLength);
    assert.ok(engine.phase === "fwd" || engine.phase === "rest");
  });

  it("setAttention(3) updates caption when focus === 'attn' and ignores calls otherwise", () => {
    const engine = new LlmEngine({ random: makeSeededRandom(3) });
    engine.setState({ prompt: 0, focus: "tokens" });
    engine.setAttention(3);
    assert.ok(!engine.describe().includes("looks back"));

    engine.setState({ prompt: 0, focus: "attn" });
    engine.setAttention(3);
    const caption = engine.describe();
    assert.ok(caption.startsWith('"the" looks back'), `Unexpected caption: ${caption}`);

    // Out-of-bounds negative row is ignored safely
    engine.setAttention(-1);
    assert.ok(engine.describe().startsWith('"the" looks back'));
  });

  it("describes top token at 100% when prompt:0, focus:'output', temp:0", () => {
    const engine = new LlmEngine({ random: makeSeededRandom(1) });
    engine.setState({ prompt: 0, focus: "output", temp: 0 });
    assert.ok(engine.describe().includes('"was" 100%'));
  });

  it("renders context bracket when prompt:2, play:true, ctx:10 and > 10 tokens exist", () => {
    const engine = new LlmEngine({ random: makeSeededRandom(42) });
    engine.setState({ prompt: 2, play: true, ctx: 10 });
    assert.equal(engine.promptLength, 8);

    let ticks = 0;
    while (engine.tokens.length <= 10 && ticks < 1000) {
      engine.update(0.05);
      ticks++;
    }
    assert.ok(engine.tokens.length > 10, "Expected more than 10 tokens to be generated");
    const svg = engine.render(THEME);
    assert.ok(svg.includes("context: 10 tokens"));
  });

  it("renders KV cache bracket when showKV:true, play:true, focus:'kv'", () => {
    const engine = new LlmEngine({ random: makeSeededRandom(1) });
    engine.setState({ showKV: true, play: true, focus: "kv" });
    const svg = engine.render(THEME);
    assert.ok(svg.includes("K,V cached"));
    assert.ok(svg.includes("← new"));
  });

  it("is deterministic, render() is pure, getters return copies, and source has no Math.random", () => {
    const runSequence = (): { svgs: string[]; caption: string; metrics: ReturnType<LlmEngine["metrics"]> } => {
      const e = new LlmEngine();
      const svgs: string[] = [];
      e.setState({ prompt: 0, play: true });
      for (let i = 0; i < 80; i++) {
        e.update(0.05);
        if (i % 10 === 0) svgs.push(e.render(THEME));
      }
      e.configure({ focus: "attn", temp: 0.7, topP: 0.8 });
      e.setAttention(2);
      svgs.push(e.render(THEME));
      return { svgs, caption: e.describe(), metrics: e.metrics() };
    };

    const a = runSequence();
    const b = runSequence();
    assert.deepEqual(a, b);

    // render() purity & getter isolation
    const engine = new LlmEngine({ reducedMotion: true });
    engine.setState({ prompt: 1, play: true });
    advance(engine, 1.8);
    const snapBefore = {
      tokens: [...engine.tokens],
      phase: engine.phase,
      dist: engine.distribution.map(d => ({ ...d })),
      metrics: engine.metrics(),
    };
    const svg1 = engine.render(THEME);
    const svg2 = engine.render(THEME);
    assert.equal(svg1, svg2);
    assert.deepEqual(engine.tokens, snapBefore.tokens);
    assert.equal(engine.phase, snapBefore.phase);
    assert.deepEqual(engine.distribution, snapBefore.dist);
    assert.deepEqual(engine.metrics(), snapBefore.metrics);

    // Ensure returned arrays/objects are defensive copies
    (engine.tokens as string[]).push("tamper");
    assert.equal(engine.tokens.length, snapBefore.tokens.length);
    (engine.distribution as Array<{ p: number }>)[0].p = 999;
    assert.equal(engine.distribution[0].p, snapBefore.dist[0].p);

    const src = readFileSync(new URL("./generation.ts", import.meta.url), "utf8");
    assert.ok(!/Math\.random/.test(src), "generation.ts must not reference Math.random");
  });
});
