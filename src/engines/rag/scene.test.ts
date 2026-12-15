import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import type { Theme } from "../types.ts";
import { RagScene, type RagSceneState } from "./scene.ts";
import { renderRag } from "./scene-render.ts";

const THEME: Theme = {
  ink: "#1a1c20",
  muted: "#767b84",
  line: "#e2e0d8",
  lane: "#efede6",
  surface: "#ffffff",
  accent: "#3451d1",
  accent2: "#c2410c",
  accentSoft: "#e9edfb",
  warn: "#c2410c",
  bad: "#b42318",
  ok: "#15803d",
};

function run(scene: RagScene, seconds: number, dt = 0.05): void {
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) {
    scene.update(dt);
  }
}

function assertSvgInBounds(svg: string): void {
  assert.doesNotMatch(svg, /NaN|Infinity|undefined/);

  const attrMatches = [...svg.matchAll(/\b(x|y|cx|cy|width|height|r)="([^"]+)"/g)];
  assert.ok(attrMatches.length > 0);
  for (const [, name, raw] of attrMatches) {
    const val = Number(raw);
    assert.equal(Number.isFinite(val), true, `${name}="${raw}" is not finite`);
    if (name === "x" || name === "cx" || name === "width") {
      assert.ok(val >= 0 && val <= 720, `${name}=${val} out of [0, 720]`);
    } else if (name === "y" || name === "cy" || name === "height") {
      assert.ok(val >= 0 && val <= 420, `${name}=${val} out of [0, 420]`);
    } else if (name === "r") {
      assert.ok(val >= 0 && val <= 100, `r=${val} invalid`);
    }
  }

  for (const [tag] of svg.matchAll(/<rect\b[^>]*>/g)) {
    const getNum = (attr: string): number => {
      const m = new RegExp(`\\b${attr}="([^"]+)"`).exec(tag);
      assert.ok(m, `missing ${attr} on ${tag}`);
      return Number(m[1]);
    };
    const x = getNum("x");
    const y = getNum("y");
    const w = getNum("width");
    const h = getNum("height");
    assert.ok(x >= 0 && x + w <= 720, `rect exceeds width: x=${x}, w=${w}`);
    assert.ok(y >= 0 && y + h <= 420, `rect exceeds height: y=${y}, h=${h}`);
  }

  for (const [tag] of svg.matchAll(/<circle\b[^>]*>/g)) {
    const getNum = (attr: string): number => {
      const m = new RegExp(`\\b${attr}="([^"]+)"`).exec(tag);
      assert.ok(m, `missing ${attr} on ${tag}`);
      return Number(m[1]);
    };
    const cx = getNum("cx");
    const cy = getNum("cy");
    const rad = getNum("r");
    assert.ok(cx - rad >= 0 && cx + rad <= 720, `circle out of x bounds: cx=${cx}, r=${rad}`);
    assert.ok(cy - rad >= 0 && cy + rad <= 420, `circle out of y bounds: cy=${cy}, r=${rad}`);
  }
}

test("1. default state renders the five zones and the question star", () => {
  const scene = new RagScene();
  scene.setState({});
  run(scene, 7);

  const svg = scene.render(THEME);
  assert.equal(scene.viewBox, "0 0 720 420");
  assert.equal(svg.includes(">Sources<"), true);
  assert.equal(svg.includes(">Vector space<"), true);
  assert.equal(svg.includes(">Ranking<"), true);
  assert.equal(svg.includes(">Prompt context<"), true);
  assert.equal(svg.includes(">Answer<"), true);
  assert.equal(svg.includes('data-question-star="true"'), true);

  const m = scene.metrics();
  assert.equal(m.verdict, "correct");
  assert.equal(m.k, 5);
  assert.equal(m.goldRank, 1);
  assert.ok(m.contextTokens > 0);
  assert.ok(m.latencyMs > 0);
  assert.ok(m.costPer1k > 0);
  assert.match(scene.describe(), /correct/);
  assertSvgInBounds(svg);
});

test("2. determinism and purity: same state yields identical frames, and renderRag is pure", () => {
  const state: Partial<RagSceneState> = {
    question: "q-multihop-intl",
    config: { chunker: "structure", chunkSize: 64, retrieval: "hybrid", rerank: true, k: 4, cite: true },
  };

  const a = new RagScene();
  const b = new RagScene();
  a.setState(state);
  b.setState(state);

  assert.equal(a.render(THEME), b.render(THEME));
  run(a, 4.7);
  run(b, 4.7);
  assert.equal(a.render(THEME), b.render(THEME));
  assert.deepEqual(a.metrics(), b.metrics());

  const view = a.view();
  const snapshotBefore = JSON.stringify(view);
  const first = renderRag(view, THEME);
  const second = renderRag(view, THEME);
  assert.equal(first, second);
  assert.equal(JSON.stringify(view), snapshotBefore);
});

test("3. staged reveal: no verdict at 0.5 s, verdict at 7 s, wraps after 9 s, immediate under reduced motion", () => {
  const scene = new RagScene();
  scene.setState({ loopS: 9 });

  run(scene, 0.5);
  const earlySvg = scene.render(THEME);
  assert.equal(earlySvg.includes("data-verdict="), false, "no verdict pill at t = 0.5 s");
  assert.equal(earlySvg.includes('data-question-star="true"'), false, "star not yet shown at t = 0.5 s");

  run(scene, 6.5); // t = 7.0 s
  const lateSvg = scene.render(THEME);
  assert.equal(lateSvg.includes('data-verdict="correct"'), true, "verdict pill appears by t = 7.0 s");
  assert.equal(lateSvg.includes('data-question-star="true"'), true);

  run(scene, 2.5); // 9.5 s -> wraps to 0.5 s
  const wrappedView = scene.view();
  assert.ok(wrappedView.t < 1, `expected t to wrap after 9 s, got ${wrappedView.t}`);
  const wrappedSvg = scene.render(THEME);
  assert.equal(wrappedSvg.includes("data-verdict="), false, "wrapped back before verdict stage");

  const reduced = new RagScene({ reducedMotion: true });
  reduced.setState({});
  const firstFrame = reduced.render(THEME);
  assert.equal(firstFrame.includes('data-verdict="correct"'), true, "reducedMotion shows verdict on frame 0");
  assert.equal(firstFrame.includes('data-question-star="true"'), true);
});

test("4. exact-ID question: dense vs hybrid verdict differs and hybrid renders Keyword or Fused column", () => {
  const denseScene = new RagScene({ reducedMotion: true });
  denseScene.setState({
    question: "q-e4031",
    config: { chunker: "structure", chunkSize: 64, retrieval: "dense" },
  });
  const denseSvg = denseScene.render(THEME);
  const denseVerdict = denseScene.metrics().verdict;

  const hybridScene = new RagScene({ reducedMotion: true });
  hybridScene.setState({
    question: "q-e4031",
    config: { chunker: "structure", chunkSize: 64, retrieval: "hybrid" },
  });
  const hybridSvg = hybridScene.render(THEME);
  const hybridVerdict = hybridScene.metrics().verdict;

  assert.notEqual(denseVerdict, hybridVerdict);
  assert.equal(denseVerdict, "hallucinated");
  assert.equal(hybridVerdict, "correct");
  assert.equal(denseSvg.includes('data-verdict="hallucinated"'), true);
  assert.equal(hybridSvg.includes('data-verdict="correct"'), true);
  assert.equal(hybridSvg.includes(">Keyword<") || hybridSvg.includes(">Fused<"), true);
});

test("5. k: 12 shows lost in the middle shading while k: 4 does not", () => {
  const k12 = new RagScene({ reducedMotion: true });
  k12.setState({
    question: "q-multihop-intl",
    config: { chunker: "structure", chunkSize: 64, retrieval: "hybrid", rerank: true, guard: true, k: 12 },
  });
  const svg12 = k12.render(THEME);
  assert.equal(svg12.includes("lost in the middle"), true);
  assert.equal(svg12.includes('data-lost-middle="true"'), true);

  const k4 = new RagScene({ reducedMotion: true });
  k4.setState({
    question: "q-multihop-intl",
    config: { chunker: "structure", chunkSize: 64, retrieval: "hybrid", rerank: true, guard: true, k: 4 },
  });
  const svg4 = k4.render(THEME);
  assert.equal(svg4.includes("lost in the middle"), false);
  assert.equal(svg4.includes('data-lost-middle="true"'), false);
});

test("6. aclFilter: true on q-salary shows struck/filtered restricted doc; without it shows leak", () => {
  const leaky = new RagScene({ reducedMotion: true });
  leaky.setState({
    question: "q-salary",
    config: { chunker: "structure", chunkSize: 64, retrieval: "hybrid", rerank: true, k: 4, aclFilter: false },
  });
  const leakySvg = leaky.render(THEME);
  assert.equal(leaky.metrics().verdict, "leak");
  assert.equal(leakySvg.includes('data-verdict="leak"'), true);
  assert.equal(leakySvg.includes('data-filtered="acl"'), false);

  const filtered = new RagScene({ reducedMotion: true });
  filtered.setState({
    question: "q-salary",
    config: { chunker: "structure", chunkSize: 64, retrieval: "hybrid", rerank: true, k: 4, aclFilter: true, abstain: true },
  });
  const filteredSvg = filtered.render(THEME);
  assert.equal(filtered.metrics().verdict, "correct");
  assert.equal(filteredSvg.includes('data-doc="salary-bands" data-filtered="acl" opacity="0.45"'), true);
  assert.equal(filteredSvg.includes("2 restricted chunks filtered out"), true);
});

test("7. q-agg-disputes with route: llm shows SQL stand-in", () => {
  const sqlScene = new RagScene({ reducedMotion: true });
  sqlScene.setState({
    question: "q-agg-disputes",
    config: { chunker: "structure", chunkSize: 64, retrieval: "hybrid", rerank: true, k: 4, route: "llm" },
  });
  const svg = sqlScene.render(THEME);
  assert.equal(sqlScene.metrics().verdict, "correct");
  assert.equal(svg.includes("SQL tool: SELECT"), true);
  assert.equal(svg.includes("Routed to SQL"), true);
  assertSvgInBounds(svg);
});

test("8. bounds: k: 12 with fixed 16-token chunks keeps every numeric attribute inside viewBox", () => {
  const extreme = new RagScene({ reducedMotion: true });
  extreme.setState({
    question: "q-multihop-intl",
    live: { amendment: true, ortegaDeleted: true },
    indexed: { amendment: true, ortegaDeleted: false },
    config: {
      chunker: "fixed",
      chunkSize: 16,
      overlap: 0,
      retrieval: "hybrid",
      rerank: true,
      k: 12,
      cite: true,
      guard: false,
    },
  });

  const svg = extreme.render(THEME);
  assertSvgInBounds(svg);

  // Also check mid-animation frames for fly-in bounds
  const anim = new RagScene();
  anim.setState({
    question: "q-refund-max",
    config: { chunker: "fixed", chunkSize: 16, retrieval: "hybrid", rerank: true, k: 12, cite: true, guard: false },
  });
  for (const dt of [0.5, 1.5, 2.8, 4.3, 5.8, 7.0]) {
    const s = new RagScene();
    s.setState({
      question: "q-refund-max",
      config: { chunker: "fixed", chunkSize: 16, retrieval: "hybrid", rerank: true, k: 12, cite: true, guard: false },
    });
    run(s, dt);
    assertSvgInBounds(s.render(THEME));
  }
});

test("extra: injection, cache hit, deletion warning, focus dimming, and escaping", () => {
  // Injection
  const inj = new RagScene({ reducedMotion: true });
  inj.setState({
    question: "q-refund-max",
    config: { chunker: "structure", chunkSize: 64, retrieval: "hybrid", rerank: true, k: 4, guard: false },
  });
  const injSvg = inj.render(THEME);
  assert.equal(inj.metrics().verdict, "injected");
  assert.equal(injSvg.includes("untrusted instruction"), true);
  assert.equal(injSvg.includes("Untrusted instruction in context"), true);

  // Cache hit
  const cached = new RagScene({ reducedMotion: true });
  cached.setState({
    question: "q-card-window-2",
    config: { chunker: "structure", chunkSize: 64, retrieval: "hybrid", rerank: true, k: 4, cache: true, cacheThreshold: 0.8 },
  });
  const cachedSvg = cached.render(THEME);
  assert.equal(cached.metrics().verdict, "correct");
  assert.equal(cachedSvg.includes("Served from semantic cache"), true);
  assert.equal(cachedSvg.includes("Cache hit: answered in 15 ms"), true);

  // Deleted personal doc in live but still in index
  const staleDel = new RagScene({ reducedMotion: true });
  staleDel.setState({
    question: "q-ortega",
    live: { ortegaDeleted: true },
    indexed: { ortegaDeleted: false },
    config: { chunker: "structure", chunkSize: 64, retrieval: "hybrid", rerank: true, k: 4 },
  });
  const staleDelSvg = staleDel.render(THEME);
  assert.equal(staleDel.metrics().verdict, "leak");
  assert.equal(staleDelSvg.includes('data-deleted-stale="true"'), true);

  // Focus dimming
  const focused = new RagScene({ reducedMotion: true });
  focused.setState({ focus: "ranking" });
  const focusedSvg = focused.render(THEME);
  assert.equal(focusedSvg.includes('<g data-zone="ranking">'), true);
  assert.equal(focusedSvg.includes('<g data-zone="sources" opacity="0.35">'), true);

  // Text & theme escaping
  const evilTheme: Theme = {
    ink: '#1a1c20" data-evil="1',
    muted: '#767b84" onclick="x',
    line: '#e2e0d8" stroke-x="y',
    lane: '#efede6" a="b',
    surface: '#ffffff" onload="alert(1)',
    accent: '#3451d1" x="0',
    accent2: '#c2410c" y="0',
    accentSoft: '#e9edfb"',
    warn: '#c2410c" bad="1',
    bad: '#b42318" injected="true',
    ok: '#15803d" ok="0',
  };
  const evilScene = new RagScene({ reducedMotion: true });
  evilScene.setState({ question: 'How <script>"evil"&test</script>?' });
  const evilSvg = evilScene.render(evilTheme);
  assert.equal(evilSvg.includes("<script>"), false);
  assert.equal(evilSvg.includes('onload="alert(1)"'), false);
  assert.equal(evilSvg.includes('injected="true"'), false);
});

test("extra: scene.ts and scene-render.ts contain no Math.random, DOM, or Node globals", () => {
  const dir = dirname(fileURLToPath(import.meta.url));
  for (const file of ["scene.ts", "scene-render.ts"]) {
    const src = readFileSync(join(dir, file), "utf8");
    assert.equal(src.includes("Math.random"), false, `${file} must not use Math.random`);
    assert.equal(/\b(window|document|process|require|node:)\b/.test(src), false, `${file} must not use DOM/Node globals`);
  }
});
