import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { PaymentsScene } from "../src/engines/payments/scene.ts";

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
  const scene = new PaymentsScene({ reducedMotion: true });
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
      <span>charges: ${m.charges}</span>
      <span>${m.latencyMs} ms</span>
      <span>${m.totalSteps} steps</span>
    </div>
  `;
}

const CASES = [
  {
    id: "clean-card",
    title: "1. Clean card payment",
    caption: "Default config with no injected faults: single charge, webhook confirmation, order committed and shipped cleanly.",
    ...buildScene({
      pick: { clean: "card" },
    }),
  },
  {
    id: "double-click",
    title: "2. Double click without idempotency",
    caption: "Two identical POST /checkout requests arrive concurrently with idempotency off, charging the card twice.",
    ...buildScene({
      config: { idempotency: "off" },
      pick: { fault: "doubleClick" },
    }),
  },
  {
    id: "lost-response-fail",
    title: "3. Lost response with unknown: \"fail\"",
    caption: "The PSP charges the card but its response times out; treating timeout as failure triggers an immediate retry and a second charge.",
    ...buildScene({
      config: { unknown: "fail" },
      pick: { fault: "lostResponse" },
    }),
  },
  {
    id: "crash-after-commit",
    title: "4. Crash after commit with dual-write",
    caption: "Under publish: \"dual-write\", crashing after COMMIT order=paid prevents OrderPaid from ever reaching Kafka.",
    ...buildScene({
      config: { publish: "dual-write" },
      pick: { fault: "crashAfterCommit" },
    }),
  },
  {
    id: "duplicate-webhook",
    title: "5. Duplicate webhook without dedupe",
    caption: "With webhookDedupe: false, a redelivered payment.succeeded webhook credits the merchant again and causes duplicate fulfilment.",
    ...buildScene({
      config: { webhookDedupe: false },
      pick: { fault: "webhookDup" },
    }),
  },
  {
    id: "wallet-overdraft-race",
    title: "6. Wallet overdraft race",
    caption: "With walletLock: \"none\", two concurrent debits both read sufficient balance and both succeed, driving the wallet negative.",
    ...buildScene({
      config: { walletLock: "none" },
      pick: { fault: "concurrentDebit" },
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
  <title>PaymentsScene Preview Gallery</title>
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
      <h1>Payments Explain Diagram — Scene Previews</h1>
      <p class="sub">Generated by <code>scripts/payments-scene-preview.mjs</code> from live <code>PaymentsScene</code> runs (viewBox 720 × 420, light theme, standalone HTML).</p>
    </header>
    ${cards}
  </div>
</body>
</html>
`;

const here = dirname(fileURLToPath(import.meta.url));
const outPath = join(here, "..", "docs", "delegated", "payments-scene-preview.html");
writeFileSync(outPath, html, "utf8");
console.log(`Wrote ${outPath} (${CASES.length} preview cards)`);
