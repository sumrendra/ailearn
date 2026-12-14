import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { K8sScene } from "../src/engines/k8s/scene.ts";

const LIGHT_THEME = {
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

const DARK_THEME = {
  ink: "#ececec",
  muted: "#878c95",
  line: "#2a2c32",
  lane: "#212227",
  surface: "#191a1e",
  accent: "#8299ff",
  accent2: "#fb923c",
  accentSoft: "#1f2540",
  warn: "#fb923c",
  bad: "#f87171",
  ok: "#4ade80",
};

function step(scene, seconds, dt = 0.05) {
  const n = Math.round(seconds / dt);
  for (let i = 0; i < n; i++) {
    scene.update(dt);
  }
}

function escHtml(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

const CASES = [
  {
    id: "steady-starter",
    title: "1. Steady starter",
    caption: "Default starter cluster after settle (3 medium nodes, 3/3 web pods ready, live service traffic).",
    build() {
      const s = new K8sScene();
      s.setState({});
      step(s, 1.2);
      return s;
    },
  },
  {
    id: "mid-rollout",
    title: "2. Mid-rollout (web:1.0 → web:1.1)",
    caption: "Rolling update in progress: old ReplicaSet pods, new Ready pod, and ContainerCreating pod visible simultaneously.",
    build() {
      const s = new K8sScene();
      s.setState({
        script: [{ at: 0.5, op: { op: "setImage", deployment: "web", image: "web:1.1" } }],
      });
      step(s, 10.5);
      return s;
    },
  },
  {
    id: "crashloop",
    title: "3. CrashLoopBackOff",
    caption: "Broken image web:2.0-bad stalls rollout with CrashLoopBackOff while healthy web:1.0 pods keep serving.",
    build() {
      const s = new K8sScene();
      s.setState({
        script: [{ at: 0.2, op: { op: "setImage", deployment: "web", image: "web:2.0-bad" } }],
      });
      step(s, 6.5);
      return s;
    },
  },
  {
    id: "pending-tray",
    title: "4. Pending tray (Insufficient cpu)",
    caption: "10 replicas requesting 1500m CPU each on 3 medium nodes: 6 Running, 4 Pending with FailedScheduling reason.",
    build() {
      const s = new K8sScene();
      s.setState({
        setup: [
          { op: "setResources", deployment: "web", requests: { cpu: 1500, memory: 256 }, limits: null },
          { op: "scale", deployment: "web", replicas: 10 },
        ],
      });
      step(s, 1.0);
      return s;
    },
  },
  {
    id: "notready-node",
    title: "5. NotReady node",
    caption: "node-1 loses heartbeats and turns NotReady (faded, dashed border) with pod eviction countdown banner.",
    build() {
      const s = new K8sScene();
      s.setState({
        script: [{ at: 0.5, op: { op: "killNode", node: "node-1" } }],
      });
      step(s, 5.5);
      return s;
    },
  },
  {
    id: "extreme-fit",
    title: "6. Extreme fit case (5 nodes × 12 pods + 10 pending + 3 services)",
    caption: "Maximum density stress test: 60 Running pods across 5 nodes, 10 unscheduled Pending pods, 3 Services, and 3 Deployments.",
    build() {
      const s = new K8sScene();
      s.setState({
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
      step(s, 1.0);
      return s;
    },
  },
];

const cards = CASES.map(item => {
  const scene = item.build();
  const lightSvg = scene.render(LIGHT_THEME);
  const darkSvg = scene.render(DARK_THEME);
  const metrics = scene.metrics();
  const desc = scene.describe();

  return `
    <section class="card" id="${escHtml(item.id)}">
      <div class="card-head">
        <div>
          <h2>${escHtml(item.title)}</h2>
          <p class="caption">${escHtml(item.caption)}</p>
        </div>
        <div class="metrics">
          <span>t=${metrics.t.toFixed(1)}s</span>
          <span>ready ${metrics.ready}/${metrics.desired}</span>
          <span>pending ${metrics.pending}</span>
          <span>nodes ${metrics.nodesReady}/${metrics.nodesTotal}</span>
          <span>ok ${(metrics.successRate * 100).toFixed(1)}%</span>
        </div>
      </div>
      <div class="svg-wrap light-only">
        <svg viewBox="0 0 720 420" width="720" height="420" xmlns="http://www.w3.org/2000/svg">${lightSvg}</svg>
      </div>
      <div class="svg-wrap dark-only">
        <svg viewBox="0 0 720 420" width="720" height="420" xmlns="http://www.w3.org/2000/svg">${darkSvg}</svg>
      </div>
      <p class="describe">${escHtml(desc)}</p>
    </section>
  `;
}).join("\n");

const html = `<!doctype html>
<html lang="en" data-theme="light">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>K8sScene Preview Gallery</title>
  <style>
    :root {
      --bg: #f7f6f2;
      --surface: #ffffff;
      --ink: #1a1c20;
      --muted: #60656e;
      --line: #e2e0d8;
      --accent: #3451d1;
    }
    :root[data-theme="dark"] {
      --bg: #111214;
      --surface: #191a1e;
      --ink: #ececec;
      --muted: #878c95;
      --line: #2a2c32;
      --accent: #8299ff;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 28px 20px 48px;
      background: var(--bg);
      color: var(--ink);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, system-ui, sans-serif;
    }
    .wrap {
      max-width: 820px;
      margin: 0 auto;
    }
    header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
      margin-bottom: 24px;
    }
    h1 {
      margin: 0;
      font-size: 22px;
      font-weight: 700;
    }
    .sub {
      margin: 4px 0 0;
      color: var(--muted);
      font-size: 13.5px;
    }
    button {
      border: 1px solid var(--line);
      background: var(--surface);
      color: var(--ink);
      padding: 7px 14px;
      border-radius: 8px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    button:hover { border-color: var(--accent); }
    .card {
      background: var(--surface);
      border: 1px solid var(--line);
      border-radius: 14px;
      padding: 18px 20px;
      margin-bottom: 22px;
    }
    .card-head {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
      margin-bottom: 12px;
    }
    h2 {
      margin: 0;
      font-size: 16px;
      font-weight: 650;
    }
    .caption {
      margin: 4px 0 0;
      font-size: 13px;
      color: var(--muted);
    }
    .metrics {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      justify-content: flex-end;
      font: 11px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace;
      color: var(--muted);
      flex-shrink: 0;
    }
    .metrics span {
      border: 1px solid var(--line);
      border-radius: 6px;
      padding: 3px 7px;
    }
    .svg-wrap {
      border: 1px solid var(--line);
      border-radius: 10px;
      overflow: hidden;
      background: var(--bg);
    }
    svg {
      display: block;
      width: 100%;
      height: auto;
    }
    .describe {
      margin: 10px 0 0;
      font-size: 12.5px;
      color: var(--muted);
    }
    [data-theme="light"] .dark-only { display: none; }
    [data-theme="dark"] .light-only { display: none; }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div>
        <h1>Kubernetes Explain Diagram — Scene Previews</h1>
        <p class="sub">Generated by <code>scripts/k8s-scene-preview.mjs</code> from live <code>K8sScene</code> runs (viewBox 720 × 420).</p>
      </div>
      <button type="button" id="themeBtn">Switch to Dark Theme</button>
    </header>
    ${cards}
  </div>
  <script>
    const btn = document.getElementById("themeBtn");
    btn.addEventListener("click", () => {
      const root = document.documentElement;
      const next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
      root.setAttribute("data-theme", next);
      btn.textContent = next === "dark" ? "Switch to Light Theme" : "Switch to Dark Theme";
    });
  </script>
</body>
</html>
`;

const here = dirname(fileURLToPath(import.meta.url));
const outPath = join(here, "..", "docs", "delegated", "k8s-scene-preview.html");
writeFileSync(outPath, html, "utf8");
console.log(`Wrote ${outPath} (${CASES.length} scenes)`);
