import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import type { Theme } from "../types.ts";
import { K8sScene, type K8sSceneState } from "./scene.ts";
import { renderK8s } from "./scene-render.ts";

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

function run(scene: K8sScene, seconds: number, dt = 0.05): void {
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) {
    scene.update(dt);
  }
}

test("1. default state: after setState({}) and 1 s, render contains Desired, Actual, node-1, Service web, and three Running pods", () => {
  const scene = new K8sScene();
  scene.setState({});
  run(scene, 1);

  const svg = scene.render(THEME);
  const m = scene.metrics();

  assert.equal(scene.viewBox, "0 0 720 420");
  assert.equal(svg.includes(">Desired<"), true);
  assert.equal(svg.includes(">Actual<"), true);
  assert.equal(svg.includes(">node-1<"), true);
  assert.equal(svg.includes("Service web"), true);

  const runningPods = [...svg.matchAll(/data-status="Running"/g)];
  assert.equal(runningPods.length, 3);
  assert.equal(m.desired, 3);
  assert.equal(m.ready, 3);
  assert.equal(m.successRate, 1);
  assert.equal(svg.includes("100% ok"), true);
  assert.equal(m.nodesReady, 3);
  assert.equal(m.nodesTotal, 3);
  assert.doesNotMatch(svg, /NaN|Infinity|undefined/);
});

test("2. determinism: same state gives identical renders after updates, and setState twice gives identical first frame", () => {
  const state: Partial<K8sSceneState> = {
    script: [
      { at: 0.5, op: { op: "setTraffic", service: "web", rps: 120 } },
      { at: 1.5, op: { op: "scale", deployment: "web", replicas: 4 } },
    ],
  };

  const a = new K8sScene();
  a.setState(state);
  const firstFrameA = a.render(THEME);
  a.setState(state);
  const firstFrameA2 = a.render(THEME);
  assert.equal(firstFrameA, firstFrameA2);

  const b = new K8sScene();
  b.setState(state);
  assert.equal(b.render(THEME), firstFrameA);

  run(a, 4);
  run(b, 4);
  assert.equal(a.render(THEME), b.render(THEME));
  assert.deepEqual(a.metrics(), b.metrics());
});

test("3. self-healing script: deletePod causes warn mismatch within 1.5 s and recovers to 3/3 ready by 8 s", () => {
  const scene = new K8sScene();
  scene.setState({
    script: [{ at: 1, op: { op: "deletePod", deployment: "web", index: 0 } }],
  });

  run(scene, 1.25);
  const midSvg = scene.render(THEME);
  const midMetrics = scene.metrics();
  assert.equal(midMetrics.ready, 2);
  assert.equal(midSvg.includes(`fill="${THEME.warn}"`), true);
  assert.equal(midSvg.includes("2/3 ready"), true);

  run(scene, 6.75); // t = 8.0 s
  const endSvg = scene.render(THEME);
  const endMetrics = scene.metrics();
  assert.equal(endMetrics.ready, 3);
  assert.equal(endMetrics.desired, 3);
  assert.equal(endSvg.includes("3/3 ready"), true);
  assert.equal(scene.view().banner, null);
});

test("4. rollout: setImage web:1.1 at 1 s shows both ReplicaSets and rollout banner, then finishes by 30 s", () => {
  const scene = new K8sScene();
  scene.setState({
    script: [{ at: 1, op: { op: "setImage", deployment: "web", image: "web:1.1" } }],
  });

  let sawBothRs = false;
  let sawBanner = false;
  for (let i = 0; i < 600; i++) {
    scene.update(0.05);
    const view = scene.view();
    const pods = view.snapshot.nodes.flatMap(n => n.pods);
    const rsSet = new Set(pods.map(p => p.replicaSet));
    if (rsSet.size >= 2) {
      const svg = renderK8s(view, THEME);
      const renderedRs = new Set([...svg.matchAll(/data-rs="([^"]+)"/g)].map(m => m[1]));
      if (renderedRs.size >= 2) {
        sawBothRs = true;
      }
    }
    if (view.banner && view.banner.includes("Rolling out") && view.banner.includes("web:1.1")) {
      sawBanner = true;
    }
  }

  assert.equal(sawBothRs, true, "expected pods from both old and new ReplicaSets simultaneously");
  assert.equal(sawBanner, true, "expected banner to mention rollout of web:1.1");

  const finalPods = scene.cluster().snapshot().nodes.flatMap(n => n.pods);
  assert.equal(finalPods.length, 3);
  assert.equal(finalPods.every(p => p.image === "web:1.1" && p.ready), true);
  assert.equal(scene.view().banner, null);
});

test("5. pending: insufficient cpu shows Pending tray and Insufficient cpu reason", () => {
  const scene = new K8sScene();
  scene.setState({
    setup: [
      { op: "setResources", deployment: "web", requests: { cpu: 1500, memory: 256 }, limits: null },
      { op: "scale", deployment: "web", replicas: 10 },
    ],
  });

  const view = scene.view();
  const svg = scene.render(THEME);
  assert.equal(view.snapshot.unscheduledPods.length, 4);
  assert.equal(svg.includes(">Pending<"), true);
  assert.equal(svg.includes("Insufficient cpu"), true);
  assert.equal(scene.metrics().pending, 4);
});

test("6. node failure: killNode node-1 triggers NotReady banner, then faded node and rescheduled pods", () => {
  const scene = new K8sScene();
  scene.setState({
    script: [{ at: 0.5, op: { op: "killNode", node: "node-1" } }],
  });

  // nodeMonitorGraceS = 4 s -> NotReady at t = 4.5 s
  run(scene, 5);
  const notReadyView = scene.view();
  const notReadySvg = renderK8s(notReadyView, THEME);
  assert.ok(notReadyView.banner && notReadyView.banner.includes("NotReady"));
  assert.equal(notReadySvg.includes("NotReady"), true);
  assert.equal(scene.describe().includes("NotReady"), true);

  // podEvictionTimeoutS = 5 s -> evicted at t = 9.5 s; rescheduled & Ready ~ t = 14 s
  run(scene, 11); // t = 16 s
  const healedView = scene.view();
  const healedSvg = renderK8s(healedView, THEME);
  const node1 = healedView.snapshot.nodes.find(n => n.name === "node-1");
  assert.ok(node1);
  assert.equal(node1.status, "NotReady");
  assert.equal(node1.pods.length, 0);
  assert.equal(healedView.snapshot.deployments[0].readyReplicas, 3);
  assert.equal(healedSvg.includes('opacity="0.52"'), true);
  assert.equal(healedSvg.includes('stroke-dasharray="5 3"'), true);
});

test("7. bounds: extreme case (5 nodes, 12 pods each, 10 pending, 3 services) stays strictly inside viewBox 0 0 720 420", () => {
  const scene = new K8sScene();
  scene.setState({
    scenario: "empty",
    settle: 10,
    setup: [
      { op: "addNode", size: "medium" },
      { op: "addNode", size: "medium" },
      {
        op: "createDeployment",
        spec: {
          name: "web",
          image: "web:1.0",
          replicas: 30,
          requests: { cpu: 320, memory: 256 },
          limits: { cpu: 640, memory: 512 },
        },
      },
      {
        op: "createDeployment",
        spec: {
          name: "api",
          image: "api:1.0",
          replicas: 20,
          requests: { cpu: 320, memory: 256 },
          limits: { cpu: 640, memory: 512 },
        },
      },
      {
        op: "createDeployment",
        spec: {
          name: "worker",
          image: "worker:1.0",
          replicas: 20,
          requests: { cpu: 320, memory: 256 },
          limits: { cpu: 640, memory: 512 },
        },
      },
      { op: "createService", spec: { name: "web", selector: "web", rps: 80 } },
      { op: "createService", spec: { name: "api", selector: "api", rps: 60 } },
      { op: "createService", spec: { name: "worker", selector: "worker", rps: 40 } },
    ],
  });

  run(scene, 1);
  const view = scene.view();
  assert.equal(view.snapshot.nodes.length, 5);
  assert.equal(view.snapshot.nodes.every(n => n.pods.length === 12), true);
  assert.equal(view.snapshot.unscheduledPods.length, 10);
  assert.equal(view.snapshot.services.length, 3);

  const svg = renderK8s(view, THEME);
  assert.doesNotMatch(svg, /NaN|Infinity|undefined/);

  const attrMatches = [...svg.matchAll(/\b(x|y|cx|cy|width|height)="([^"]+)"/g)];
  assert.ok(attrMatches.length > 0);
  for (const [, name, raw] of attrMatches) {
    const val = Number(raw);
    assert.equal(Number.isFinite(val), true, `${name}="${raw}" is not finite`);
    if (name === "x" || name === "cx" || name === "width") {
      assert.ok(val >= 0 && val <= 720, `${name}=${val} out of [0, 720]`);
    } else {
      assert.ok(val >= 0 && val <= 420, `${name}=${val} out of [0, 420]`);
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
    const r = getNum("r");
    assert.ok(cx - r >= 0 && cx + r <= 720, `circle out of x bounds: cx=${cx}, r=${r}`);
    assert.ok(cy - r >= 0 && cy + r <= 420, `circle out of y bounds: cy=${cy}, r=${r}`);
  }
});

test("8. loop: with loop: 10, visible clock resets back to ~0 after 10 s", () => {
  const scene = new K8sScene();
  scene.setState({
    loop: 10,
    script: [{ at: 1, op: { op: "scale", deployment: "web", replicas: 4 } }],
  });

  run(scene, 5);
  assert.ok(Math.abs(scene.metrics().t - 5) < 0.05);
  assert.equal(scene.metrics().desired, 4);

  run(scene, 5.2); // total 10.2 s -> wrapped past 10 s
  const m = scene.metrics();
  assert.ok(m.t < 0.5, `expected visible clock near 0 after loop, got ${m.t}`);
  assert.equal(m.desired, 3, "expected state reset back to initial desired=3 after loop");
});

test("9. purity: calling renderK8s twice on the same view produces identical strings", () => {
  const scene = new K8sScene();
  scene.setState({
    focus: "nodes",
    script: [{ at: 0.5, op: { op: "setImage", deployment: "web", image: "web:1.1" } }],
  });
  run(scene, 2);

  const view = scene.view();
  const snapshotCopy = JSON.stringify(view);
  const first = renderK8s(view, THEME);
  const second = renderK8s(view, THEME);

  assert.equal(first, second);
  assert.equal(JSON.stringify(view), snapshotCopy);
  assert.equal(scene.render(THEME), first);
});

test("extra: focus dimming, CrashLoopBackOff, HPA scaling banner, cordon/drain, and escaping", () => {
  // CrashLoopBackOff + stuck banner
  const crashScene = new K8sScene();
  crashScene.setState({
    script: [{ at: 0, op: { op: "setImage", deployment: "web", image: "web:2.0-bad" } }],
  });
  run(crashScene, 6.5);
  const crashView = crashScene.view();
  const crashSvg = renderK8s(crashView, THEME);
  assert.equal(crashView.banner, "Rollout stuck: new pods never become Ready");
  assert.equal(crashSvg.includes("CrashLoopBackOff"), true);

  // HPA scaling banner + desired/actual HPA line
  const hpaScene = new K8sScene();
  hpaScene.setState({
    setup: [
      { op: "createHpa", spec: { deployment: "web", min: 2, max: 6, targetCpu: 70 } },
      { op: "setTraffic", service: "web", rps: 200 },
    ],
  });
  run(hpaScene, 3.5);
  const hpaView = hpaScene.view();
  const hpaSvg = renderK8s(hpaView, THEME);
  assert.equal(hpaSvg.includes("HPA 2–6 · CPU 70%"), true);
  assert.ok(hpaView.banner && hpaView.banner.includes("HPA scaling web"));

  // Cordon & drain
  const drainScene = new K8sScene();
  drainScene.setState({
    script: [
      { at: 0.2, op: { op: "cordon", node: "node-2" } },
      { at: 0.4, op: { op: "drain", node: "node-1" } },
    ],
  });
  run(drainScene, 0.5);
  const drainSvg = drainScene.render(THEME);
  assert.equal(drainSvg.includes("SchedulingDisabled"), true);
  assert.equal(drainScene.view().banner, "Draining node-1");

  // Focus dimming
  const focusScene = new K8sScene();
  focusScene.setState({ focus: "control" });
  assert.equal(focusScene.render(THEME).includes('opacity="0.35"'), true);

  // Escaping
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
  const baseView = focusScene.view();
  const evilView = {
    ...baseView,
    banner: 'Alert <script>"bad"&more</script>',
  };
  const evilSvg = renderK8s(evilView, evilTheme);
  assert.equal(evilSvg.includes('injected="true"'), false);
  assert.equal(evilSvg.includes('onload="alert(1)"'), false);
  assert.equal(evilSvg.includes("<script>"), false);
  assert.equal(evilSvg.includes("&lt;script&gt;&quot;bad&quot;&amp;more&lt;/script&gt;"), true);
});

test("extra: scene.ts and scene-render.ts contain no Math.random, DOM, or Node globals", () => {
  const dir = dirname(fileURLToPath(import.meta.url));
  for (const file of ["scene.ts", "scene-render.ts"]) {
    const src = readFileSync(join(dir, file), "utf8");
    assert.equal(src.includes("Math.random"), false, `${file} must not use Math.random`);
    assert.equal(/\b(window|document|process|require|node:)\b/.test(src), false, `${file} must not use DOM/Node globals`);
  }
});
