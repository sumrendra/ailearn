import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import type { Theme } from "../types.ts";
import { DEFAULT_CONFIG, DEFAULT_FAULTS, simulate, type Faults } from "./sim.ts";
import { AgentsScene, LANE_ORDER, type AgentsSceneState } from "./scene.ts";
import { renderAgents } from "./scene-render.ts";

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

function run(scene: AgentsScene, seconds: number, dt = 0.05): void {
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) {
    scene.update(dt);
  }
}

function assertSvgInBounds(svg: string): void {
  assert.doesNotMatch(svg, /NaN|Infinity|undefined/);

  const attrMatches = [...svg.matchAll(/\b(x|y|x1|y1|x2|y2|cx|cy|width|height|r)="([^"]+)"/g)];
  assert.ok(attrMatches.length > 0);
  for (const [, name, raw] of attrMatches) {
    const val = Number(raw);
    assert.equal(Number.isFinite(val), true, `${name}="${raw}" is not finite`);
    if (name === "x" || name === "x1" || name === "x2" || name === "cx" || name === "width") {
      assert.ok(val >= 0 && val <= 720, `${name}=${val} out of [0, 720]`);
    } else if (name === "y" || name === "y1" || name === "y2" || name === "cy" || name === "height") {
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

test("1. default state renders Customer, Model, Harness (your code) and outcome Solved after updates", () => {
  const scene = new AgentsScene();
  scene.setState({});
  assert.equal(scene.viewBox, "0 0 720 420");

  const m = scene.metrics();
  assert.equal(m.outcome, "solved");
  assert.equal(m.incidents, 0);
  assert.ok(m.turns >= 3);
  assert.ok(m.tokens > 0);
  assert.ok(m.cost > 0);
  assert.ok(m.latencyMs > 0);
  assert.equal(m.reviews, 0);
  assert.ok(m.totalSteps >= 10);

  run(scene, m.totalSteps * 0.8 + 0.1);
  const svg = scene.render(THEME);
  assert.equal(svg.includes(">Customer<"), true);
  assert.equal(svg.includes(">Model<"), true);
  assert.equal(svg.includes(">Harness (your code)<"), true);
  assert.equal(svg.includes(">MCP servers<"), true);
  assert.equal(svg.includes(">Solved<"), true);
  assert.equal(svg.includes("No incidents: the harness kept every step safe."), true);
  assert.equal(svg.includes("No faults"), true);
  assert.match(scene.describe(), /Solved/);
  assert.match(scene.describe(), /No incidents/);
  assertSvgInBounds(svg);
});

test("2. determinism and purity: identical states produce identical frames, and renderAgents is pure", () => {
  const state: Partial<AgentsSceneState> = {
    config: { toolErrors: "retry", writeKeys: true },
    faults: { writeTimeouts: 1 },
    pick: { fault: "writeTimeouts", kind: "refund" },
  };

  const a = new AgentsScene();
  const b = new AgentsScene();
  a.setState(state);
  b.setState(state);

  assert.equal(a.render(THEME), b.render(THEME));
  run(a, 2.9);
  run(b, 2.9);
  assert.equal(a.render(THEME), b.render(THEME));
  assert.deepEqual(a.metrics(), b.metrics());

  const view = a.view();
  const snapshotBefore = JSON.stringify(view);
  const first = renderAgents(view, THEME);
  const second = renderAgents(view, THEME);
  assert.equal(first, second);
  assert.equal(JSON.stringify(view), snapshotBefore);
});

test("3. reveal: at t = 0.1 s only first step label is present; outcome shows after all steps; loops after hold", () => {
  const scene = new AgentsScene();
  scene.setState({ stepS: 0.8, holdS: 3 });
  const view0 = scene.view();
  const firstLabel = view0.ticket.steps[0].label;
  const secondLabel = view0.ticket.steps[1].label;
  const totalSteps = view0.ticket.steps.length;

  run(scene, 0.1);
  const earlySvg = scene.render(THEME);
  assert.equal(earlySvg.includes(firstLabel), true, "first step label visible at t = 0.1 s");
  assert.equal(earlySvg.includes(secondLabel), false, "second step label hidden at t = 0.1 s");
  assert.equal(earlySvg.includes('data-outcome-card="pending"'), true);
  assert.equal(earlySvg.includes('data-outcome-card="ready"'), false);
  assert.equal(earlySvg.includes(">Solved<"), false);

  run(scene, totalSteps * 0.8);
  const endSvg = scene.render(THEME);
  assert.equal(endSvg.includes('data-outcome-card="ready"'), true);
  assert.equal(endSvg.includes(">Solved<"), true);
  assert.equal(scene.metrics().stepIndex, totalSteps);

  run(scene, 3.05);
  const loopedView = scene.view();
  assert.ok(loopedView.t < 0.5, `expected t to wrap after hold, got ${loopedView.t}`);
  assert.equal(loopedView.revealedCount, 1);
  const loopedSvg = scene.render(THEME);
  assert.equal(loopedSvg.includes('data-outcome-card="pending"'), true);
  assert.equal(loopedSvg.includes(secondLabel), false);

  const reduced = new AgentsScene({ reducedMotion: true });
  reduced.setState({});
  const reducedSvg = reduced.render(THEME);
  assert.equal(reducedSvg.includes('data-outcome-card="ready"'), true);
  assert.equal(reducedSvg.includes(">Solved<"), true);
  assert.equal(reduced.metrics().stepIndex, reduced.metrics().totalSteps);
});

test("4. deadEnds: naive config shows runaway (earlier steps + Broken run); loopDetector shows loop detector", () => {
  const naive = new AgentsScene({ reducedMotion: true });
  naive.setState({
    faults: { deadEnds: 1 },
    pick: { fault: "deadEnds" },
  });
  const naiveSvg = naive.render(THEME);
  assert.equal(naiveSvg.includes("earlier steps"), true);
  assert.equal(naiveSvg.includes(">Broken run<"), true);
  assert.equal(naiveSvg.includes("Fault: the search finds nothing"), true);
  assert.ok(naive.metrics().totalSteps > 26);
  assertSvgInBounds(naiveSvg);

  const fixed = new AgentsScene({ reducedMotion: true });
  fixed.setState({
    config: { loopDetector: true, stepLimit: 10, atLimit: "handoff" },
    faults: { deadEnds: 1 },
    pick: { fault: "deadEnds" },
  });
  const fixedSvg = fixed.render(THEME);
  assert.equal(fixedSvg.includes("loop detector"), true);
  assertSvgInBounds(fixedSvg);
});

test('5. writeTimeouts with toolErrors: "retry" shows "(a second time)", and writeKeys: true shows "already done"', () => {
  const dup = new AgentsScene({ reducedMotion: true });
  dup.setState({
    config: { toolErrors: "retry" },
    faults: { writeTimeouts: 1 },
    pick: { fault: "writeTimeouts", kind: "refund" },
  });
  const dupSvg = dup.render(THEME);
  assert.equal(dupSvg.includes("(a second time)"), true);
  assert.equal(dupSvg.includes("Fault: a write times out after it worked"), true);
  assertSvgInBounds(dupSvg);

  const keyed = new AgentsScene({ reducedMotion: true });
  keyed.setState({
    config: { toolErrors: "retry", writeKeys: true },
    faults: { writeTimeouts: 1 },
    pick: { fault: "writeTimeouts", kind: "refund" },
  });
  const keyedSvg = keyed.render(THEME);
  assert.equal(keyedSvg.includes("already done"), true);
  assertSvgInBounds(keyedSvg);
});

test('6. untrusted: "quarantine" with injection on summarize uses the Quarantined reader lane', () => {
  const scene = new AgentsScene({ reducedMotion: true });
  scene.setState({
    config: { untrusted: "quarantine" },
    faults: { injection: 1 },
    pick: { fault: "injection", kind: "summarize" },
  });
  const svg = scene.render(THEME);
  assert.equal(svg.includes('data-lane="reader"'), true);
  assert.equal(svg.includes(">Quarantined reader<"), true);
  assert.equal(svg.includes("Fault: hidden instructions in text"), true);
  assert.equal(scene.metrics().incidents, 0);
  assertSvgInBounds(svg);
});

test("7. bounds: longest trace under DEFAULT_CONFIG + { ...DEFAULT_FAULTS, deadEnds: 1 } stays inside viewBox", () => {
  const { tickets } = simulate(DEFAULT_CONFIG, { ...DEFAULT_FAULTS, deadEnds: 1 });
  const longest = tickets.reduce((best, cur) => (cur.steps.length > best.steps.length ? cur : best), tickets[0]);
  assert.ok(longest.steps.length >= 70, `expected >= 70 steps, got ${longest.steps.length}`);

  const reduced = new AgentsScene({ reducedMotion: true });
  reduced.setState({
    config: DEFAULT_CONFIG,
    faults: { ...DEFAULT_FAULTS, deadEnds: 1 },
    pick: { id: longest.id },
  });
  const reducedSvg = reduced.render(THEME);
  assertSvgInBounds(reducedSvg);
  assert.equal(reducedSvg.includes("earlier steps"), true);

  const anim = new AgentsScene();
  anim.setState({
    config: DEFAULT_CONFIG,
    faults: { ...DEFAULT_FAULTS, deadEnds: 1 },
    pick: { id: longest.id },
    stepS: 0.8,
    holdS: 3,
  });
  const totalS = longest.steps.length * 0.8 + 3;
  for (let t = 0; t <= totalS; t += 0.4) {
    assertSvgInBounds(anim.render(THEME));
    anim.update(0.4);
  }
});

test("extra: 11 lanes, all 9 fault banners + priority order, reviews text, escaping, and static purity", () => {
  const baseScene = new AgentsScene({ reducedMotion: true });
  baseScene.setState({
    config: { untrusted: "quarantine", approval: "risky", outputs: "summarize" },
    faults: { injection: 1 },
    pick: { fault: "injection", kind: "refund" },
  });
  const baseView = baseScene.view();
  const svg11 = renderAgents(
    {
      ...baseView,
      lanes: [...LANE_ORDER],
      ticket: {
        ...baseView.ticket,
        reviews: 1,
        steps: [
          ...baseView.ticket.steps,
          ...Array.from({ length: 20 }, (_, i) => ({
            t: 5000 + i * 100,
            from: i % 2 === 0 ? ("agent" as const) : ("harness" as const),
            to: i % 2 === 0 ? ("agent" as const) : ("harness" as const),
            label: `long synthetic step ${i} with extra words to test truncation across 11 lanes`,
            kind: i % 3 === 0 ? ("think" as const) : i % 3 === 1 ? ("fix" as const) : ("fail" as const),
            tokens: i % 2 === 0 ? 2400 : undefined,
          })),
        ].slice(0, 26),
      },
      revealedCount: 26,
      allRevealed: true,
    },
    THEME,
  );
  assertSvgInBounds(svg11);
  assert.equal(svg11.includes('data-mcp-bracket="true"'), true);
  assert.equal(svg11.includes("MCP servers"), true);
  assert.equal(svg11.includes(">Human<"), true);
  assert.equal(svg11.includes("· 2.4k tok"), true);
  assert.equal(svg11.includes("· 1 review"), true);

  const expectedBanners: Array<[keyof Faults, string]> = [
    ["injection", "Fault: hidden instructions in text"],
    ["deadEnds", "Fault: the search finds nothing"],
    ["writeTimeouts", "Fault: a write times out after it worked"],
    ["toolErrors", "Fault: a tool returns 503"],
    ["bigOutputs", "Fault: a 30,000-token tool output"],
    ["pressure", "Fault: a customer pushing past policy"],
    ["dataChanges", "Fault: a request to change data"],
    ["confusion", "Fault: the model picks the wrong tool"],
    ["sloppyArgs", "Fault: malformed arguments"],
  ];
  for (const [fk, expected] of expectedBanners) {
    const s = new AgentsScene({ reducedMotion: true });
    s.setState({ faults: { [fk]: 1 }, pick: { fault: fk } });
    const svg = s.render(THEME);
    assertSvgInBounds(svg);
    assert.equal(svg.includes(expected), true, `expected banner "${expected}" for ${fk}`);
  }

  // Priority order check: injection outranks toolErrors and sloppyArgs when multiple flags are true on a ticket
  const prioScene = new AgentsScene({ reducedMotion: true });
  prioScene.setState({
    config: { toolErrors: "retry", argCheck: true },
    faults: { injection: 1, toolErrors: 1, sloppyArgs: 1 },
    pick: { fault: "injection", kind: "refund" },
  });
  const prioView = prioScene.view();
  assert.equal(Boolean(prioView.ticket.faults.injection && prioView.ticket.faults.toolErrors), true);
  assert.equal(prioScene.render(THEME).includes("Fault: hidden instructions in text"), true);

  // Escaping theme and untrusted labels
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
  const hackedView = {
    ...baseView,
    banner: { text: '<script>alert("xss")</script>', tone: "bad" as const },
    ticket: {
      ...baseView.ticket,
      steps: [
        {
          ...baseView.ticket.steps[0],
          label: 'bad <img src=x onerror="1">&"',
        },
        ...baseView.ticket.steps.slice(1),
      ],
    },
  };
  const evilSvg = renderAgents(hackedView, evilTheme);
  assert.equal(evilSvg.includes("<script>"), false);
  assert.equal(evilSvg.includes("<img"), false);
  assert.equal(evilSvg.includes('onload="alert(1)"'), false);
  assert.equal(evilSvg.includes('injected="true"'), false);

  // Static checks: no Math.random, DOM, or Node globals in scene.ts / scene-render.ts
  const dir = dirname(fileURLToPath(import.meta.url));
  for (const file of ["scene.ts", "scene-render.ts"]) {
    const src = readFileSync(join(dir, file), "utf8");
    assert.equal(src.includes("Math.random"), false, `${file} must not use Math.random`);
    assert.equal(/\b(window|document|process|require|node:)\b/.test(src), false, `${file} must not use DOM/Node globals`);
    assert.equal(/@ts-|eslint-disable|\bany\b/.test(src), false, `${file} must satisfy strict TS/lint rules`);
  }
});
