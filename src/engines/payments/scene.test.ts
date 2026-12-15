import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import type { Theme } from "../types.ts";
import { DEFAULT_CONFIG, DEFAULT_FAULTS, simulate, type Faults } from "./sim.ts";
import { PaymentsScene, LANE_ORDER, type PaymentsSceneState } from "./scene.ts";
import { renderPayments } from "./scene-render.ts";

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

function run(scene: PaymentsScene, seconds: number, dt = 0.05): void {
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

test("1. default state renders lane headers (Customer, Checkout API, PSP) and outcome Paid after updates", () => {
  const scene = new PaymentsScene();
  scene.setState({});
  assert.equal(scene.viewBox, "0 0 720 420");

  const m = scene.metrics();
  assert.equal(m.outcome, "paid");
  assert.equal(m.incidents, 0);
  assert.equal(m.charges, 1);
  assert.ok(m.totalSteps >= 9);

  run(scene, m.totalSteps * 0.9 + 0.1);
  const svg = scene.render(THEME);
  assert.equal(svg.includes(">Customer<"), true);
  assert.equal(svg.includes(">Checkout API<"), true);
  assert.equal(svg.includes(">PSP<"), true);
  assert.equal(svg.includes(">Paid<"), true);
  assert.equal(svg.includes("No incidents: every step was safe to repeat."), true);
  assert.match(scene.describe(), /Paid/);
  assert.match(scene.describe(), /No incidents/);
  assertSvgInBounds(svg);
});

test("2. determinism and purity: same state yields identical frames, and renderPayments is pure", () => {
  const state: Partial<PaymentsSceneState> = {
    config: { idempotency: "store-first", publish: "outbox" },
    pick: { fault: "lostResponse" },
  };

  const a = new PaymentsScene();
  const b = new PaymentsScene();
  a.setState(state);
  b.setState(state);

  assert.equal(a.render(THEME), b.render(THEME));
  run(a, 3.2);
  run(b, 3.2);
  assert.equal(a.render(THEME), b.render(THEME));
  assert.deepEqual(a.metrics(), b.metrics());

  const view = a.view();
  const snapshotBefore = JSON.stringify(view);
  const first = renderPayments(view, THEME);
  const second = renderPayments(view, THEME);
  assert.equal(first, second);
  assert.equal(JSON.stringify(view), snapshotBefore);
});

test("3. reveal: at t = 0.1 s only first step label is present; after all steps outcome shows; loops after hold", () => {
  const scene = new PaymentsScene();
  scene.setState({ stepS: 0.9, holdS: 3 });
  const view0 = scene.view();
  const firstLabel = view0.attempt.steps[0].label;
  const secondLabel = view0.attempt.steps[1].label;
  const totalSteps = view0.attempt.steps.length;

  run(scene, 0.1);
  const earlySvg = scene.render(THEME);
  assert.equal(earlySvg.includes(firstLabel), true, "first step label visible at t = 0.1 s");
  assert.equal(earlySvg.includes(secondLabel), false, "second step label not visible at t = 0.1 s");
  assert.equal(earlySvg.includes('data-outcome-card="pending"'), true);
  assert.equal(earlySvg.includes('data-outcome-card="ready"'), false);
  assert.equal(earlySvg.includes(">Paid<"), false);

  run(scene, totalSteps * 0.9); // into hold period
  const endSvg = scene.render(THEME);
  assert.equal(endSvg.includes('data-outcome-card="ready"'), true);
  assert.equal(endSvg.includes(">Paid<"), true);
  assert.equal(scene.metrics().stepIndex, totalSteps);

  // Advance past end of hold (total = totalSteps * 0.9 + 3.0) so clock loops back near 0
  run(scene, 3.05);
  const loopedView = scene.view();
  assert.ok(loopedView.t < 0.5, `expected t to wrap after hold, got ${loopedView.t}`);
  assert.equal(loopedView.revealedCount, 1);
  const loopedSvg = scene.render(THEME);
  assert.equal(loopedSvg.includes('data-outcome-card="pending"'), true);
  assert.equal(loopedSvg.includes(secondLabel), false);

  // Reduced motion jumps immediately to all steps revealed and outcome card ready
  const reduced = new PaymentsScene({ reducedMotion: true });
  reduced.setState({});
  const reducedSvg = reduced.render(THEME);
  assert.equal(reducedSvg.includes('data-outcome-card="ready"'), true);
  assert.equal(reducedSvg.includes(">Paid<"), true);
  assert.equal(reduced.metrics().stepIndex, reduced.metrics().totalSteps);
});

test("4. lostResponse with default config shows response lost and double charge; fixed config has no incident", () => {
  const broken = new PaymentsScene({ reducedMotion: true });
  broken.setState({ pick: { fault: "lostResponse" } });
  const brokenSvg = broken.render(THEME);

  assert.equal(brokenSvg.includes("response lost"), true);
  assert.equal(brokenSvg.includes("2 card charges"), true);
  assert.equal(brokenSvg.includes("charged the card again"), true);
  assert.equal(brokenSvg.includes("Fault: the PSP’s response is lost"), true);
  assert.ok(broken.metrics().incidents >= 1);

  const fixed = new PaymentsScene({ reducedMotion: true });
  fixed.setState({
    config: { unknown: "query-psp", idempotency: "store-first" },
    pick: { fault: "lostResponse" },
  });
  const fixedSvg = fixed.render(THEME);

  assert.equal(fixed.metrics().incidents, 0);
  assert.equal(fixedSvg.includes("response lost"), true);
  assert.equal(fixedSvg.includes("1 card charge"), true);
  assert.equal(fixedSvg.includes("No incidents: every step was safe to repeat."), true);
});

test("5. crashAfterCommit: dual-write shows fail step; outbox shows relay step", () => {
  const dual = new PaymentsScene({ reducedMotion: true });
  dual.setState({
    config: { publish: "dual-write" },
    pick: { fault: "crashAfterCommit" },
  });
  const dualSvg = dual.render(THEME);
  assert.equal(dualSvg.includes('data-step-kind="fail"'), true);
  assert.equal(dualSvg.includes("crash before publishing OrderPaid"), true);
  assert.ok(dual.metrics().incidents >= 1);

  const outbox = new PaymentsScene({ reducedMotion: true });
  outbox.setState({
    config: { publish: "outbox" },
    pick: { fault: "crashAfterCommit" },
  });
  const outboxSvg = outbox.render(THEME);
  assert.equal(outboxSvg.includes("relay publishes OrderPaid"), true);
  assert.equal(outboxSvg.includes('data-step-kind="fix"'), true);
  assert.equal(outbox.metrics().incidents, 0);
});

test("6. pick clean wallet uses the Wallet lane and not the PSP lane", () => {
  const wallet = new PaymentsScene({ reducedMotion: true });
  wallet.setState({ pick: { clean: "wallet" } });
  const svg = wallet.render(THEME);

  assert.equal(svg.includes('data-lane="wallet"'), true);
  assert.equal(svg.includes(">Wallet<"), true);
  assert.equal(svg.includes('data-lane="psp"'), false);
  assert.equal(svg.includes(">PSP<"), false);
  assert.equal(wallet.metrics().outcome, "paid");
  assert.equal(wallet.metrics().incidents, 0);
});

test("7. bounds: longest timeline under DEFAULT_CONFIG + DEFAULT_FAULTS stays strictly inside viewBox", () => {
  const { attempts } = simulate(DEFAULT_CONFIG, DEFAULT_FAULTS);
  const longest = attempts.reduce((best, cur) => (cur.steps.length > best.steps.length ? cur : best), attempts[0]);
  assert.ok(longest.steps.length >= 16);

  const scene = new PaymentsScene({ reducedMotion: true });
  scene.setState({
    config: DEFAULT_CONFIG,
    faults: DEFAULT_FAULTS,
    pick: { id: longest.id },
  });
  assertSvgInBounds(scene.render(THEME));

  // Also sweep animated frames across the longest timeline
  const anim = new PaymentsScene();
  anim.setState({
    config: DEFAULT_CONFIG,
    faults: DEFAULT_FAULTS,
    pick: { id: longest.id },
    stepS: 0.9,
    holdS: 3,
  });
  const totalS = longest.steps.length * 0.9 + 3;
  for (let t = 0; t <= totalS; t += 0.45) {
    assertSvgInBounds(anim.render(THEME));
    anim.update(0.45);
  }
});

test("extra: >26 steps, 11 lanes, all 9 faults, escaping, and static purity checks", () => {
  // Force > 26 steps & 10 lanes via multiple card faults + outbox + reconciler
  const heavyFaults: Faults = {
    doubleClick: 1,
    lostResponse: 1,
    pspBrownout: 0,
    webhookDup: 1,
    webhookOutOfOrder: 0,
    crashAfterCommit: 1,
    redelivery: 1,
    outOfStock: 0,
    concurrentDebit: 1,
  };
  const heavyCfg = {
    ...DEFAULT_CONFIG,
    idempotency: "check" as const,
    unknown: "fail" as const,
    publish: "outbox" as const,
    reconciler: true,
  };
  const heavySim = simulate(heavyCfg, heavyFaults);
  const longestHeavy = heavySim.attempts.reduce((b, c) => (c.steps.length > b.steps.length ? c : b), heavySim.attempts[0]);
  assert.ok(longestHeavy.steps.length > 26, `expected >26 steps, got ${longestHeavy.steps.length}`);

  const heavyScene = new PaymentsScene({ reducedMotion: true });
  heavyScene.setState({
    config: heavyCfg,
    faults: heavyFaults,
    pick: { id: longestHeavy.id },
  });
  const heavySvg = heavyScene.render(THEME);
  assertSvgInBounds(heavySvg);
  assert.equal(heavySvg.includes("earlier"), true, "indicates truncated earlier steps when > 26");

  // Also check all 11 lanes simultaneously with 26 steps
  const view11 = heavyScene.view();
  const svg11 = renderPayments(
    {
      ...view11,
      lanes: [...LANE_ORDER],
      attempt: {
        ...view11.attempt,
        steps: view11.attempt.steps.slice(0, 26),
      },
      revealedCount: 26,
    },
    THEME,
  );
  assertSvgInBounds(svg11);
  assert.equal(svg11.includes(">Reconciler<"), true);
  assert.equal(svg11.includes(">Wallet<"), true);

  // All 9 faults render without error and stay in bounds
  const faultKeys: Array<keyof Faults> = [
    "doubleClick",
    "lostResponse",
    "pspBrownout",
    "webhookDup",
    "webhookOutOfOrder",
    "crashAfterCommit",
    "redelivery",
    "outOfStock",
    "concurrentDebit",
  ];
  for (const fk of faultKeys) {
    const s = new PaymentsScene({ reducedMotion: true });
    s.setState({ pick: { fault: fk } });
    const svg = s.render(THEME);
    assertSvgInBounds(svg);
    assert.equal(svg.includes("Fault:"), true, `banner mentions Fault for ${fk}`);
  }

  // Escaping theme and labels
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
  const evilScene = new PaymentsScene({ reducedMotion: true });
  evilScene.setState({ pick: { fault: "lostResponse" } });
  const baseView = evilScene.view();
  const hackedView = {
    ...baseView,
    banner: { text: '<script>alert("xss")</script>', tone: "bad" as const },
    attempt: {
      ...baseView.attempt,
      steps: [
        {
          ...baseView.attempt.steps[0],
          label: 'bad <img src=x onerror="1">&"',
        },
        ...baseView.attempt.steps.slice(1),
      ],
    },
  };
  const evilSvg = renderPayments(hackedView, evilTheme);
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
  }
});
