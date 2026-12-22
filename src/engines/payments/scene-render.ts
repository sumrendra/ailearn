/**
 * Pure SVG renderer for the "How payments stay correct" Explain diagram (`viewBox="0 0 720 420"`).
 * Renders active swimlanes, animated sequence messages, fault banner, and the outcome card.
 */
import type { Theme } from "../types.ts";
import { MONO, clamp, esc, r, renderLanes, renderMessages, safeTheme, truncate, wrapText } from "../sequence.ts";
import type { Lane } from "./sim.ts";
import type { PaymentsSceneView } from "./scene.ts";

const LANE_LABELS: Readonly<Record<Lane, string>> = {
  customer: "Customer",
  api: "Checkout API",
  db: "Payments DB",
  psp: "PSP",
  webhook: "Webhooks",
  kafka: "Kafka",
  fulfilment: "Fulfilment",
  email: "Email",
  wallet: "Wallet",
  ledger: "Ledger",
  recon: "Reconciler",
};

function bannerColor(tone: PaymentsSceneView["banner"]["tone"], c: Theme): string {
  switch (tone) {
    case "bad":
      return c.bad;
    case "warn":
      return c.warn;
    case "accent":
      return c.accent;
    default:
      return c.lane;
  }
}

function outcomeStyle(
  outcome: PaymentsSceneView["attempt"]["outcome"],
  c: Theme,
): { label: string; color: string } {
  switch (outcome) {
    case "paid":
      return { label: "Paid", color: c.ok };
    case "refunded":
      return { label: "Refunded", color: c.muted };
    case "failed":
      return { label: "Failed", color: c.warn };
    case "unknown":
      return { label: "Money in limbo", color: c.bad };
  }
}

function renderTopStrip(view: PaymentsSceneView, hiddenEarlier: number, c: Theme): string {
  const a = view.attempt;
  const methodLabel = a.method === "wallet" ? "Wallet" : "Card";
  const amountStr = `$${(a.amountCents / 100).toFixed(2)}`;
  const leftNote =
    hiddenEarlier > 0
      ? `${methodLabel} checkout · ${amountStr} · +${hiddenEarlier} earlier`
      : `${methodLabel} checkout · ${amountStr}`;

  let out = `<text x="20" y="11.2" font-size="8.4" ${MONO} fill="${c.muted}">${esc(leftNote)}</text>`;

  const bannerText = truncate(view.banner.text, 64);
  const pillW = clamp(Math.round(bannerText.length * 4.8 + 16), 68, 420);
  const pillX = r(700 - pillW);
  const isMuted = view.banner.tone === "muted";
  const fill = bannerColor(view.banner.tone, c);
  const strokeAttr = isMuted ? ` stroke="${c.line}" stroke-width="0.9"` : "";
  const textCol = isMuted ? c.muted : c.surface;

  out += `<g data-banner="${esc(bannerText)}">`;
  out += `<rect x="${pillX}" y="2" width="${pillW}" height="13" rx="6.5" fill="${fill}"${strokeAttr}/>`;
  out += `<text x="${r(pillX + pillW / 2)}" y="11" text-anchor="middle" font-size="8.2" font-weight="600" fill="${textCol}">${esc(bannerText)}</text>`;
  out += "</g>";

  return out;
}

function renderOutcomeCard(view: PaymentsSceneView, c: Theme): string {
  const x = 20;
  const y = 368;
  const w = 680;
  const h = 46;

  if (!view.allRevealed) {
    return (
      `<g data-outcome-card="pending">` +
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${c.surface}" stroke="${c.line}" stroke-width="1.2"/>` +
      `<text x="360" y="395" text-anchor="middle" font-size="12" ${MONO} fill="${c.muted}">…</text>` +
      "</g>"
    );
  }

  const a = view.attempt;
  const firstIncident = a.incidents[0] ?? null;
  const hasIncident = firstIncident !== null;
  const style = outcomeStyle(a.outcome, c);
  const borderCol = hasIncident ? c.bad : a.outcome === "failed" ? c.warn : c.line;

  let out = `<g data-outcome-card="ready">`;
  out += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${c.surface}" stroke="${borderCol}" stroke-width="1.2"/>`;
  if (hasIncident) {
    out += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${c.bad}" fill-opacity="0.04"/>`;
  }

  const pillW = Math.max(46, Math.round(style.label.length * 5.6 + 18));
  out += `<g data-outcome="${esc(a.outcome)}">`;
  out += `<rect x="30" y="374" width="${pillW}" height="18" rx="9" fill="${style.color}"/>`;
  out += `<text x="${r(30 + pillW / 2)}" y="386" text-anchor="middle" font-size="9.5" font-weight="600" fill="${c.surface}">${esc(style.label)}</text>`;
  out += "</g>";

  const chargesLabel = `${view.cardCharges} card charge${view.cardCharges === 1 ? "" : "s"}`;
  const chargesCol = view.cardCharges > 1 ? c.bad : c.muted;
  const chargesWeight = view.cardCharges > 1 ? "600" : "400";
  out += `<text x="30" y="405" font-size="8.8" ${MONO}><tspan fill="${chargesCol}" font-weight="${chargesWeight}">${esc(chargesLabel)}</tspan><tspan fill="${c.muted}"> · ${a.latencyMs} ms</tspan></text>`;

  out += `<line x1="238" y1="375" x2="238" y2="407" stroke="${c.line}" stroke-width="1"/>`;

  if (firstIncident) {
    const lines = wrapText(firstIncident.detail, 80, 2);
    const startY = lines.length === 1 ? 394 : 386;
    lines.forEach((line, idx) => {
      out += `<text x="248" y="${r(startY + idx * 14)}" font-size="9.4" fill="${c.bad}">${esc(line)}</text>`;
    });
  } else {
    out += `<text x="248" y="394" font-size="9.6" font-weight="500" fill="${c.ok}">No incidents: every step was safe to repeat.</text>`;
  }

  out += "</g>";
  return out;
}

/** Pure SVG renderer for `PaymentsSceneView` within `viewBox="0 0 720 420"`. */
export function renderPayments(view: PaymentsSceneView, theme: Theme): string {
  const c = safeTheme(theme);

  const { markup: lanesMarkup, laneX } = renderLanes(view.lanes, LANE_LABELS, c);
  const { markup: messagesMarkup, hiddenEarlier } = renderMessages({ ...view, steps: view.attempt.steps }, laneX, c);
  const topMarkup = renderTopStrip(view, hiddenEarlier, c);
  const outcomeMarkup = renderOutcomeCard(view, c);

  return topMarkup + lanesMarkup + messagesMarkup + outcomeMarkup;
}
