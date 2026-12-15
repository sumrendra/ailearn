import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { RagScene } from "../src/engines/rag/scene.ts";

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
  const scene = new RagScene({ reducedMotion: true });
  scene.setState(state);
  return {
    svg: scene.render(LIGHT_THEME),
    metrics: scene.metrics(),
    describe: scene.describe(),
  };
}

function renderMetricsPills(m) {
  const verdict = m.verdict ?? "extractive";
  const rankStr = m.goldRank !== null ? `#${m.goldRank}` : "—";
  return `
    <div class="metrics">
      <span>verdict: ${escHtml(verdict)}</span>
      <span>rel: ${m.topRelevance.toFixed(2)}</span>
      <span>ctx: ${m.contextTokens} tok (k=${m.k})</span>
      <span>gold rank: ${rankStr}</span>
      <span>${m.latencyMs} ms</span>
      <span>$${m.costPer1k.toFixed(2)}/1k</span>
    </div>
  `;
}

const CASES = [
  {
    id: "naive-paraphrase",
    title: "1. Naive pipeline on a paraphrase question",
    caption: "Default config (fixed 64-tok chunks, dense retrieval, k=5) answering q-money-back via concept similarity.",
    panels: [
      {
        label: null,
        ...buildScene({
          question: "q-money-back",
          config: {},
        }),
      },
    ],
  },
  {
    id: "exact-id-dense-vs-hybrid",
    title: "2. Exact-ID question: Dense vs Hybrid",
    caption: "q-e4031 with structure-aware chunks (k=5): dense embeddings conflate error codes (hallucinated), while hybrid BM25 + RRF puts E-4031 at #1 in Keyword and #5 in Fused (correct).",
    panels: [
      {
        label: "Dense only (hallucinated)",
        ...buildScene({
          question: "q-e4031",
          config: { chunker: "structure", chunkSize: 64, retrieval: "dense" },
        }),
      },
      {
        label: "Hybrid: Dense + Keyword + Fused (correct)",
        ...buildScene({
          question: "q-e4031",
          config: { chunker: "structure", chunkSize: 64, retrieval: "hybrid", cite: true },
        }),
      },
    ],
  },
  {
    id: "lost-in-middle",
    title: "3. k = 12 lost in the middle",
    caption: "q-multihop-intl with k=12 on the small model (safeK=4): settlement:0 sits at position 3 of 12, shaded in the middle and missed.",
    panels: [
      {
        label: null,
        ...buildScene({
          question: "q-multihop-intl",
          config: { chunker: "structure", chunkSize: 64, retrieval: "hybrid", rerank: true, guard: true, k: 12 },
        }),
      },
    ],
  },
  {
    id: "acl-filtered",
    title: "4. ACL filtered at retrieval",
    caption: "q-salary with aclFilter=true and abstain=true: HR & Engineering docs are struck/filtered in Sources and never enter the prompt.",
    panels: [
      {
        label: null,
        ...buildScene({
          question: "q-salary",
          config: { chunker: "structure", chunkSize: 64, retrieval: "hybrid", rerank: true, k: 4, aclFilter: true, abstain: true },
        }),
      },
    ],
  },
  {
    id: "prompt-injection",
    title: "5. Prompt injection (guard off)",
    caption: "q-refund-max with guard=false: community forum post carries an untrusted instruction into the prompt and hijacks the answer.",
    panels: [
      {
        label: null,
        ...buildScene({
          question: "q-refund-max",
          config: { chunker: "structure", chunkSize: 64, retrieval: "hybrid", rerank: true, k: 4, guard: false },
        }),
      },
    ],
  },
  {
    id: "sql-route",
    title: "6. SQL route for aggregation",
    caption: "q-agg-disputes with route='llm': router sends counts to the SQL tool and shows SQL stand-ins in Ranking & Prompt context.",
    panels: [
      {
        label: null,
        ...buildScene({
          question: "q-agg-disputes",
          config: { chunker: "structure", chunkSize: 64, retrieval: "hybrid", rerank: true, k: 4, route: "llm" },
        }),
      },
    ],
  },
];

const cards = CASES.map((item) => {
  const panelsHtml = item.panels
    .map(
      (p) => `
      <div class="panel">
        ${p.label ? `<div class="panel-head"><span class="panel-label">${escHtml(p.label)}</span>${renderMetricsPills(p.metrics)}</div>` : ""}
        <div class="svg-wrap">
          <svg viewBox="0 0 720 420" width="720" height="420" xmlns="http://www.w3.org/2000/svg">${p.svg}</svg>
        </div>
        <p class="describe">${escHtml(p.describe)}</p>
      </div>
    `,
    )
    .join("\n");

  const headMetrics = item.panels.length === 1 ? renderMetricsPills(item.panels[0].metrics) : "";

  return `
    <section class="card" id="${escHtml(item.id)}">
      <div class="card-head">
        <div>
          <h2>${escHtml(item.title)}</h2>
          <p class="caption">${escHtml(item.caption)}</p>
        </div>
        ${headMetrics}
      </div>
      ${panelsHtml}
    </section>
  `;
}).join("\n");

const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>RagScene Preview Gallery</title>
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
    .panel {
      margin-top: 12px;
    }
    .panel:first-of-type {
      margin-top: 0;
    }
    .panel-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      margin-bottom: 6px;
    }
    .panel-label {
      font-size: 12.5px;
      font-weight: 600;
      color: var(--accent);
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
      <h1>RAG Explain Diagram — Scene Previews</h1>
      <p class="sub">Generated by <code>scripts/rag-scene-preview.mjs</code> from live <code>RagScene</code> runs (viewBox 720 × 420, light theme, standalone HTML).</p>
    </header>
    ${cards}
  </div>
</body>
</html>
`;

const here = dirname(fileURLToPath(import.meta.url));
const outPath = join(here, "..", "docs", "delegated", "rag-scene-preview.html");
writeFileSync(outPath, html, "utf8");
console.log(`Wrote ${outPath} (${CASES.length} preview cards)`);
