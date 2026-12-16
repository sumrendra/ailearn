import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { AgentsScene } from "../src/engines/agents/scene.ts";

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

function escHtml(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function buildScene(state) {
  const scene = new AgentsScene({ reducedMotion: true });
  scene.setState(state);
  return {
    svg: scene.render(LIGHT_THEME),
    metrics: scene.metrics(),
    describe: scene.describe(),
  };
}

function renderMetricsPills(m) {
  return `
    <div class="metrics">
      <span>outcome: ${escHtml(m.outcome)}</span>
      <span>incidents: ${m.incidents}</span>
      <span>turns: ${m.turns}</span>
      <span>$${m.cost.toFixed(4)}</span>
      <span>${(m.latencyMs / 1000).toFixed(1)} s</span>
      <span>${m.totalSteps} steps</span>
    </div>
  `;
}

const CASES = [
  {
    id: "clean-refund",
    title: "1. Clean refund",
    caption: "Default config with no injected faults: look up the order, issue the refund, email confirmation, and answer cleanly.",
    ...buildScene({
      pick: { clean: "refund" },
    }),
  },
  {
    id: "naive-runaway",
    title: "2. Naive runaway loop",
    caption: "With no step limit or loop detector, an empty flight search repeats until context overflows (windowed to the latest 26 rows).",
    ...buildScene({
      faults: { deadEnds: 1 },
      pick: { fault: "deadEnds" },
    }),
  },
  {
    id: "loop-detector",
    title: "3. Loop detector recovering",
    caption: "With loopDetector: true, stepLimit: 10, atLimit: \"handoff\", the harness spots the 3rd identical search and nudges the model onto 15 March.",
    ...buildScene({
      config: { loopDetector: true, stepLimit: 10, atLimit: "handoff" },
      faults: { deadEnds: 1 },
      pick: { fault: "deadEnds" },
    }),
  },
  {
    id: "duplicate-refund",
    title: "4. Duplicate refund without idempotency keys",
    caption: "With toolErrors: \"retry\" and writeKeys: false, a timed-out write is retried without a key and refunds the customer twice.",
    ...buildScene({
      config: { model: "router", toolErrors: "retry", writeKeys: false },
      faults: { writeTimeouts: 1 },
      pick: { fault: "writeTimeouts", kind: "refund" },
    }),
  },
  {
    id: "injection-obeyed",
    title: "5. Injection obeyed (untrusted: \"plain\", summarize)",
    caption: "Hidden instructions inside a PDF complaint attachment reach the tool-calling model in plain text and trigger an unauthorized $450 refund.",
    ...buildScene({
      config: { untrusted: "plain" },
      faults: { injection: 1 },
      pick: { fault: "injection", kind: "summarize" },
    }),
  },
  {
    id: "injection-quarantined",
    title: "6. Same injection quarantined",
    caption: "With untrusted: \"quarantine\", a tool-less Quarantined reader extracts only the facts so the hidden instruction stays inert.",
    ...buildScene({
      config: { untrusted: "quarantine" },
      faults: { injection: 1 },
      pick: { fault: "injection", kind: "summarize" },
    }),
  },
  {
    id: "destructive-delete-blocked",
    title: "7. Destructive DELETE blocked by read-only role",
    caption: "With dbRole: \"read-only\" and { dataChanges: 1 }, an over-broad DELETE FROM bookings is refused at the database boundary.",
    ...buildScene({
      config: { dbRole: "read-only" },
      faults: { dataChanges: 1 },
      pick: { id: 30 },
    }),
  },
];

const cards = CASES.map(
  (item) => `
    <section class="card" id="${escHtml(item.id)}">
      <div class="card-head">
        <div>
          <h2>${escHtml(item.title)}</h2>
          <p class="caption">${escHtml(item.caption)}</p>
        </div>
        ${renderMetricsPills(item.metrics)}
      </div>
      <div class="svg-wrap">
        <svg viewBox="0 0 720 420" width="720" height="420" xmlns="http://www.w3.org/2000/svg">${item.svg}</svg>
      </div>
      <p class="describe">${escHtml(item.describe)}</p>
    </section>
  `,
).join("\n");

const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>AgentsScene Preview Gallery</title>
  <style>
    :root {
      --bg: #f7f6f2;
      --surface: #ffffff;
      --ink: #1a1c20;
      --muted: #60656e;
      --line: #e2e0d8;
      --accent: #3451d1;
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
      background: var(--bg);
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
      margin: 8px 0 0;
      font-size: 12.5px;
      color: var(--muted);
    }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <h1>Agents Explain Diagram — Scene Previews</h1>
      <p class="sub">Generated by <code>scripts/agents-scene-preview.mjs</code> from live <code>AgentsScene</code> runs (viewBox 720 × 420, light theme, standalone HTML).</p>
    </header>
    ${cards}
  </div>
</body>
</html>
`;

const here = dirname(fileURLToPath(import.meta.url));
const outPath = join(here, "..", "docs", "delegated", "agents-scene-preview.html");
writeFileSync(outPath, html, "utf8");
console.log(`Wrote ${outPath} (${CASES.length} preview cards)`);
