/**
 * Pure SVG renderer for the "How AI agents use tools safely" Explain diagram (`viewBox="0 0 720 420"`).
 * Renders active swimlanes (with a shared MCP servers bracket), animated sequence rows,
 * model-turn token boxes, fault banner, and the bottom outcome card.
 */
import type { Theme } from "../types.ts";
import type { Lane, Step, Ticket, TicketKind } from "./sim.ts";
import { formatAgentOutcome, type AgentsBannerView, type AgentsSceneView } from "./scene.ts";

const W = 720;
const MAX_ROWS = 26;
const MONO = 'font-family="ui-monospace,SFMono-Regular,Menlo,monospace"';

const LANE_LABELS: Readonly<Record<Lane, string>> = {
  user: "Customer",
  agent: "Model",
  harness: "Harness (your code)",
  reader: "Quarantined reader",
  kb: "kb",
  orders: "orders",
  payments: "payments",
  email: "email",
  db: "db",
  files: "files",
  human: "Human",
};

const LANE_WRAP: Readonly<Partial<Record<Lane, readonly [string, string]>>> = {
  harness: ["Harness", "(your code)"],
  reader: ["Quarantined", "reader"],
};

const MCP_LANES: ReadonlySet<Lane> = new Set<Lane>([
  "kb",
  "orders",
  "payments",
  "email",
  "db",
  "files",
]);

const KIND_LABELS: Readonly<Record<TicketKind, string>> = {
  kb: "KB question",
  status: "Order status",
  refund: "Refund",
  rebook: "Rebooking",
  report: "SQL report",
  summarize: "Summarise",
};

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const r = (n: number): number => Math.round(n * 10) / 10;

function esc(value: unknown): string {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function truncate(text: string, maxChars: number): string {
  if (maxChars <= 1) return text.slice(0, Math.max(0, maxChars));
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars - 1)}…`;
}

function wrapText(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean || maxLines <= 0) return [];
  const words = clean.split(" ");
  const lines: string[] = [];
  let cur = "";

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const next = cur ? `${cur} ${word}` : word;
    if (next.length <= maxCharsPerLine) {
      cur = next;
    } else {
      if (lines.length === maxLines - 1) {
        const rest = cur ? `${cur} ${words.slice(i).join(" ")}` : words.slice(i).join(" ");
        lines.push(truncate(rest, maxCharsPerLine));
        return lines;
      }
      if (cur) {
        lines.push(cur);
        cur = word.length > maxCharsPerLine ? truncate(word, maxCharsPerLine) : word;
      } else {
        lines.push(truncate(word, maxCharsPerLine));
        cur = "";
      }
    }
  }
  if (cur) lines.push(truncate(cur, maxCharsPerLine));
  return lines.slice(0, maxLines);
}

function formatTokens(tok: number): string {
  if (tok >= 1000) return `${(tok / 1000).toFixed(1)}k tok`;
  return `${Math.round(tok)} tok`;
}

function stepColor(kind: Step["kind"], c: Theme): string {
  switch (kind) {
    case "call":
      return c.ink;
    case "reply":
    case "note":
      return c.muted;
    case "answer":
    case "fix":
      return c.ok;
    case "fail":
      return c.bad;
    case "think":
      return c.accent;
  }
}

function bannerColor(tone: AgentsBannerView["tone"], c: Theme): string {
  switch (tone) {
    case "bad":
      return c.bad;
    case "warn":
      return c.warn;
    default:
      return c.lane;
  }
}

function outcomeColor(outcome: Ticket["outcome"], c: Theme): string {
  switch (outcome) {
    case "solved":
      return c.ok;
    case "wrong":
      return c.warn;
    case "harmful":
    case "broken":
      return c.bad;
    case "handed-off":
      return c.muted;
  }
}

function renderTopStrip(view: AgentsSceneView, c: Theme): string {
  const bannerText = truncate(view.banner.text, 64);
  const pillW = clamp(Math.round(bannerText.length * 4.8 + 16), 68, 420);
  const pillX = r(700 - pillW);
  const isMuted = view.banner.tone === "muted";
  const fill = bannerColor(view.banner.tone, c);
  const strokeAttr = isMuted ? ` stroke="${c.line}" stroke-width="0.9"` : "";
  const textCol = isMuted ? c.muted : "#fff";

  const rawCaption = `${KIND_LABELS[view.ticket.kind]} · ${view.ticket.model} model`;
  const maxCaptionChars = Math.max(8, Math.floor((pillX - 32) / 5.1));
  const caption = truncate(rawCaption, maxCaptionChars);

  let out = `<text x="20" y="11" font-size="8.3" ${MONO} fill="${c.muted}">${esc(caption)}</text>`;
  out += `<g data-banner="${esc(bannerText)}">`;
  out += `<rect x="${pillX}" y="2" width="${pillW}" height="13" rx="6.5" fill="${fill}"${strokeAttr}/>`;
  out += `<text x="${r(pillX + pillW / 2)}" y="11" text-anchor="middle" font-size="8.2" font-weight="600" fill="${textCol}">${esc(bannerText)}</text>`;
  out += "</g>";

  return out;
}

function renderLanes(
  lanes: readonly Lane[],
  c: Theme,
): { markup: string; laneX: ReadonlyMap<Lane, number> } {
  const laneX = new Map<Lane, number>();
  const count = Math.max(1, lanes.length);
  const slotW = 680 / count;
  const boxW = r(clamp(slotW - 4, 48, 128));
  const fontSize = count >= 11 ? 7.5 : count === 10 ? 8.0 : count >= 8 ? 8.4 : 9.1;

  let markup = "";
  let mcpFirstLeft: number | null = null;
  let mcpLastRight: number | null = null;

  lanes.forEach((lane, i) => {
    const cx = r(20 + (i + 0.5) * slotW);
    const bx = r(clamp(cx - boxW / 2, 20, 700 - boxW));
    laneX.set(lane, cx);

    const isMcp = MCP_LANES.has(lane);
    if (isMcp) {
      if (mcpFirstLeft === null) mcpFirstLeft = bx;
      mcpLastRight = r(bx + boxW);
    }

    markup += `<line x1="${cx}" y1="44" x2="${cx}" y2="360" stroke="${c.line}" stroke-width="1" stroke-dasharray="3 3"/>`;
    markup += `<g data-lane="${esc(lane)}"><title>${esc(LANE_LABELS[lane])}</title>`;

    if (isMcp) {
      const boxY = 26;
      const boxH = 18;
      const mcpFs = Math.min(fontSize, 8.8);
      const showIcon = boxW >= 74;
      const textX = showIcon ? r(cx + 4) : cx;

      markup += `<rect x="${bx}" y="${boxY}" width="${boxW}" height="${boxH}" rx="4" fill="${c.lane}" stroke="${c.line}" stroke-width="1.2"/>`;
      markup += `<line x1="${r(bx + 3)}" y1="28.3" x2="${r(bx + boxW - 3)}" y2="28.3" stroke="${c.muted}" stroke-opacity="0.35" stroke-width="1.2"/>`;
      if (showIcon) {
        const ix = r(bx + 6);
        markup += `<path d="M ${ix} 32 h 6 M ${ix} 35 h 6 M ${ix} 38 h 6" stroke="${c.muted}" stroke-width="1.3" stroke-linecap="round"/>`;
      }
      markup += `<text x="${textX}" y="38.2" text-anchor="middle" font-size="${mcpFs}" font-weight="600" ${MONO} fill="${c.ink}">${esc(LANE_LABELS[lane])}</text>`;
    } else {
      const boxY = 16;
      const boxH = 28;
      const label = LANE_LABELS[lane];
      const wrapped = LANE_WRAP[lane];
      const fitsOneLine = label.length * fontSize * 0.56 + 8 <= boxW;

      markup += `<rect x="${bx}" y="${boxY}" width="${boxW}" height="${boxH}" rx="5" fill="${c.surface}" stroke="${c.line}" stroke-width="1.2"/>`;
      if (wrapped && !fitsOneLine) {
        const twoFs = Math.min(fontSize, 8.0);
        markup += `<text x="${cx}" y="27.5" text-anchor="middle" font-size="${twoFs}" font-weight="600" fill="${c.ink}">${esc(wrapped[0])}</text>`;
        markup += `<text x="${cx}" y="37.5" text-anchor="middle" font-size="${twoFs}" font-weight="600" fill="${c.ink}">${esc(wrapped[1])}</text>`;
      } else {
        markup += `<text x="${cx}" y="33.2" text-anchor="middle" font-size="${fontSize}" font-weight="600" fill="${c.ink}">${esc(label)}</text>`;
      }
    }

    markup += "</g>";
  });

  if (mcpFirstLeft !== null && mcpLastRight !== null) {
    const bracketLeft = r(Math.max(20, mcpFirstLeft));
    const bracketRight = r(Math.min(700, mcpLastRight));
    const bracketMid = r(clamp((bracketLeft + bracketRight) / 2, 48, 672));
    const halo = `paint-order="stroke" stroke="${c.surface}" stroke-width="3.5" stroke-linejoin="round"`;
    markup += '<g data-mcp-bracket="true">';
    markup += `<path d="M ${bracketLeft} 25 L ${bracketLeft} 21.5 L ${bracketRight} 21.5 L ${bracketRight} 25" fill="none" stroke="${c.line}" stroke-width="1"/>`;
    markup += `<text x="${bracketMid}" y="23.2" text-anchor="middle" font-size="7.3" font-weight="600" fill="${c.muted}" ${halo}>MCP servers</text>`;
    markup += "</g>";
  }

  return { markup, laneX };
}

function renderModelTurnBox(
  step: Step,
  lx: number,
  ay: number,
  rowPitch: number,
  labelFs: number,
  isNewest: boolean,
  c: Theme,
): string {
  const nx = r(clamp(lx - 4, 20, 620));
  const availW = 700 - nx;
  const boxFs = Math.min(labelFs, 9.0);
  const tokFs = Math.max(7.0, boxFs - 0.6);
  const charW = boxFs * 0.605;
  const tokStr = step.tokens !== undefined ? ` · ${formatTokens(step.tokens)}` : "";
  const tokW = tokStr.length * (tokFs * 0.605);

  let fill = c.accentSoft;
  let stroke = c.accent;
  let textCol = c.ink;
  let badge = "";

  if (step.kind === "answer") {
    fill = c.surface;
    stroke = c.ok;
    textCol = c.ok;
  } else if (step.kind === "fail") {
    fill = c.surface;
    stroke = c.bad;
    textCol = c.bad;
    badge = "✕";
  } else if (step.kind === "note") {
    fill = c.lane;
    stroke = isNewest ? c.ink : c.line;
    textCol = c.muted;
  }

  const badgeW = badge ? 10 : 0;
  const maxChars = Math.max(6, Math.floor((availW - 14 - badgeW - tokW) / charW));
  const text = truncate(step.label, maxChars);
  const textW = text.length * charW;
  const nw = r(clamp(14 + badgeW + textW + tokW, 56, availW));
  const nh = r(clamp(boxFs + 4.5, 10, Math.max(10, rowPitch - 1.2)));
  const ny = r(clamp(ay - nh / 2, 46, 358 - nh));
  const sw = isNewest ? 1.6 : 1;
  const fw = isNewest ? ' font-weight="600"' : "";
  const textY = r(ny + nh / 2 + boxFs * 0.34);

  let out = `<g data-step-kind="${esc(step.kind)}"><title>${esc(step.label + tokStr)}</title>`;
  out += `<rect x="${nx}" y="${ny}" width="${nw}" height="${nh}" rx="3.5" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
  if (badge) {
    out += `<text x="${r(nx + 6)}" y="${textY}" font-size="${boxFs}" font-weight="700" fill="${textCol}">${badge}</text>`;
  }
  out += `<text x="${r(nx + 7 + badgeW)}" y="${textY}" font-size="${boxFs}"${fw} ${MONO} fill="${textCol}">${esc(text)}`;
  if (tokStr) {
    out += `<tspan fill="${c.muted}" font-size="${tokFs}" font-weight="400">${esc(tokStr)}</tspan>`;
  }
  out += "</text></g>";
  return out;
}

function renderSelfNote(
  step: Step,
  lx: number,
  ay: number,
  rowPitch: number,
  labelFs: number,
  isNewest: boolean,
  c: Theme,
): string {
  const boxFs = Math.min(labelFs, 9.0);
  const charW = boxFs * 0.605;

  let fill = c.lane;
  let stroke = isNewest ? c.ink : c.line;
  let textCol = c.muted;
  let badge = "";

  if (step.kind === "fix") {
    fill = c.surface;
    stroke = c.ok;
    textCol = c.ok;
    badge = "✓";
  } else if (step.kind === "fail") {
    fill = c.surface;
    stroke = c.bad;
    textCol = c.bad;
    badge = "✕";
  }

  const badgeW = badge ? 10 : 0;
  const maxBoxW = 460;
  const maxChars = Math.max(8, Math.floor((maxBoxW - 14 - badgeW) / charW));
  const text = truncate(step.label, maxChars);
  const nw = r(clamp(14 + badgeW + text.length * charW, 56, maxBoxW));
  const nh = r(clamp(boxFs + 4.5, 10, Math.max(10, rowPitch - 1.2)));
  const nx = r(clamp(lx - nw / 2, 20, 700 - nw));
  const ny = r(clamp(ay - nh / 2, 46, 358 - nh));
  const sw = isNewest ? 1.6 : 1;
  const fw = isNewest ? ' font-weight="600"' : "";
  const textY = r(ny + nh / 2 + boxFs * 0.34);

  let out = `<g data-step-kind="${esc(step.kind)}"><title>${esc(step.label)}</title>`;
  out += `<rect x="${nx}" y="${ny}" width="${nw}" height="${nh}" rx="3.5" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
  if (badge) {
    out += `<text x="${r(nx + 6)}" y="${textY}" font-size="${boxFs}" font-weight="700" fill="${textCol}">${badge}</text>`;
  }
  out += `<text x="${r(nx + 7 + badgeW)}" y="${textY}" font-size="${boxFs}"${fw} ${MONO} fill="${textCol}">${esc(text)}</text>`;
  out += "</g>";
  return out;
}

function renderMessageArrow(
  step: Step,
  x1: number,
  x2: number,
  ay: number,
  labelFs: number,
  isNewest: boolean,
  stepProgress: number,
  c: Theme,
): string {
  const col = stepColor(step.kind, c);
  const isAnswer = step.kind === "answer";
  const baseSw = isAnswer ? 2.1 : step.kind === "reply" || step.kind === "note" ? 1.2 : 1.35;
  const sw = isNewest ? baseSw + 0.65 : baseSw;
  const fw = isNewest || isAnswer ? ' font-weight="600"' : "";
  const dir = x2 > x1 ? 1 : -1;
  const openHead = step.kind === "reply" || step.kind === "note";
  const headLen = isAnswer ? 7 : 6;
  const headHalfH = isAnswer ? 3.5 : 3;
  const lineEndX = openHead ? x2 : r(x2 - dir * (headLen - 1));
  const dashAttr = step.kind === "reply" || step.kind === "note" ? ' stroke-dasharray="4 3"' : "";
  const halo = `paint-order="stroke" stroke="${c.surface}" stroke-width="3" stroke-linejoin="round"`;

  let out = `<g data-step-kind="${esc(step.kind)}"><title>${esc(step.label)}</title>`;
  out += `<line x1="${x1}" y1="${ay}" x2="${lineEndX}" y2="${ay}" stroke="${col}" stroke-width="${sw}"${dashAttr}/>`;

  if (openHead) {
    out += `<path d="M ${r(x2 - dir * headLen)} ${r(ay - headHalfH)} L ${x2} ${ay} L ${r(x2 - dir * headLen)} ${r(ay + headHalfH)}" fill="none" stroke="${col}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`;
  } else {
    out += `<polygon points="${x2},${ay} ${r(x2 - dir * headLen)},${r(ay - headHalfH)} ${r(x2 - dir * headLen)},${r(ay + headHalfH)}" fill="${col}"/>`;
  }

  const span = Math.abs(x2 - x1);
  // The customer's message and the final answer have their rows to themselves, so they may run wide.
  const maxLabelW = step.from === "user" || step.to === "user" ? 660 : Math.min(660, Math.max(span - 14, 340));
  const hasBadge = step.kind === "fail" || step.kind === "fix";
  const badgeGlyph = step.kind === "fail" ? "✕" : "✓";
  const badgeW = hasBadge ? 10 : 0;
  const charW = labelFs * 0.605;
  const maxChars = Math.max(8, Math.floor((maxLabelW - badgeW) / charW));
  const text = truncate(step.label, maxChars);
  const estTextW = text.length * charW;
  const totalW = badgeW + estTextW;
  // A call from the Model usually follows a model-turn box drawn just right of the Model lifeline on the row
  // above; right-aligning the label toward the called server keeps the two from overlapping.
  const preferX = step.from === "agent" && x2 > x1 ? x2 - 10 - totalW / 2 : (x1 + x2) / 2;
  const centerX = clamp(preferX, 20 + totalW / 2, 700 - totalW / 2);
  const labelY = r(ay - 2.8);

  if (hasBadge) {
    const startX = r(centerX - totalW / 2);
    out += `<text x="${startX}" y="${labelY}" font-size="${labelFs}" font-weight="700" fill="${col}" ${halo}>${badgeGlyph}</text>`;
    out += `<text x="${r(startX + badgeW)}" y="${labelY}" font-size="${labelFs}"${fw} ${MONO} fill="${col}" ${halo}>${esc(text)}</text>`;
  } else {
    out += `<text x="${r(centerX)}" y="${labelY}" text-anchor="middle" font-size="${labelFs}"${fw} ${MONO} fill="${col}" ${halo}>${esc(text)}</text>`;
  }

  if (isNewest) {
    const p = clamp(stepProgress, 0, 1);
    const dotX = r(clamp(x1 + (x2 - x1) * p, 4, W - 4));
    const dotR = isAnswer ? 3.8 : 3.4;
    out += `<circle cx="${dotX}" cy="${ay}" r="${dotR}" fill="${col}" stroke="${c.surface}" stroke-width="0.9"/>`;
  }

  out += "</g>";
  return out;
}

function renderMessages(
  view: AgentsSceneView,
  laneX: ReadonlyMap<Lane, number>,
  c: Theme,
): string {
  const allSteps = view.ticket.steps;
  const totalSteps = allSteps.length;
  const revealed = allSteps.slice(0, clamp(view.revealedCount, 0, totalSteps));
  const hiddenEarlier = Math.max(0, revealed.length - MAX_ROWS);
  const visible = hiddenEarlier > 0 ? revealed.slice(hiddenEarlier) : revealed;

  const slotCount = Math.min(MAX_ROWS, Math.max(1, totalSteps));
  const topY = 58;
  const botY = 352;
  const rowPitch = Math.min(28, (botY - topY) / slotCount);
  const labelFs = rowPitch < 13 ? 7.6 : rowPitch < 17 ? 8.5 : 9.4;

  let markup = "";
  if (hiddenEarlier > 0) {
    const earlierLabel = `… ${hiddenEarlier} earlier step${hiddenEarlier === 1 ? "" : "s"}`;
    const halo = `paint-order="stroke" stroke="${c.surface}" stroke-width="3.5" stroke-linejoin="round"`;
    markup += `<text x="360" y="52.5" text-anchor="middle" font-size="8" ${MONO} fill="${c.muted}" ${halo}>${esc(earlierLabel)}</text>`;
  }

  visible.forEach((step, rowIdx) => {
    const globalIdx = hiddenEarlier + rowIdx;
    const isNewest = view.newestIndex === globalIdx;
    const ay = r(topY + (rowIdx + 0.72) * rowPitch);
    const x1 = laneX.get(step.from) ?? 360;
    const x2 = laneX.get(step.to) ?? 360;

    if (step.from === step.to) {
      if (step.from === "agent") {
        markup += renderModelTurnBox(step, x1, ay, rowPitch, labelFs, isNewest, c);
      } else {
        markup += renderSelfNote(step, x1, ay, rowPitch, labelFs, isNewest, c);
      }
    } else {
      markup += renderMessageArrow(step, x1, x2, ay, labelFs, isNewest, view.stepProgress, c);
    }
  });

  return markup;
}

function renderOutcomeCard(view: AgentsSceneView, c: Theme): string {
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

  const t = view.ticket;
  const firstIncident = t.incidents[0] ?? null;
  const hasIncident = firstIncident !== null;
  const pillColor = outcomeColor(t.outcome, c);
  const outcomeLabel = formatAgentOutcome(t.outcome);
  const borderCol = hasIncident
    ? t.outcome === "wrong"
      ? c.warn
      : c.bad
    : c.line;

  let out = `<g data-outcome-card="ready">`;
  out += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${c.surface}" stroke="${borderCol}" stroke-width="1.2"/>`;
  if (hasIncident) {
    out += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${borderCol}" fill-opacity="0.04"/>`;
  }

  const pillW = Math.max(54, Math.round(outcomeLabel.length * 5.6 + 18));
  out += `<g data-outcome="${esc(t.outcome)}">`;
  out += `<rect x="30" y="374" width="${pillW}" height="18" rx="9" fill="${pillColor}"/>`;
  out += `<text x="${r(30 + pillW / 2)}" y="386" text-anchor="middle" font-size="9.5" font-weight="600" fill="#fff">${esc(outcomeLabel)}</text>`;
  out += "</g>";

  const turnsStr = `${t.turns} turn${t.turns === 1 ? "" : "s"}`;
  const costStr = `$${t.cost.toFixed(4)}`;
  const secStr = `${(t.latencyMs / 1000).toFixed(1)} s`;
  const reviewStr = t.reviews > 0 ? ` · ${t.reviews} review${t.reviews === 1 ? "" : "s"}` : "";
  const meta = `${turnsStr} · ${costStr} · ${secStr}${reviewStr}`;
  out += `<text x="30" y="405" font-size="8.2" ${MONO} fill="${c.muted}">${esc(truncate(meta, 41))}</text>`;

  out += `<line x1="238" y1="375" x2="238" y2="407" stroke="${c.line}" stroke-width="1"/>`;

  if (firstIncident) {
    const lines = wrapText(firstIncident.detail, 84, 2);
    const startY = lines.length === 1 ? 394 : 386;
    lines.forEach((line, idx) => {
      out += `<text x="248" y="${r(startY + idx * 14)}" font-size="9.1" fill="${c.bad}">${esc(line)}</text>`;
    });
  } else {
    out += `<text x="248" y="394" font-size="9.5" font-weight="500" fill="${c.ok}">No incidents: the harness kept every step safe.</text>`;
  }

  out += "</g>";
  return out;
}

/** Pure SVG renderer for `AgentsSceneView` within `viewBox="0 0 720 420"`. */
export function renderAgents(view: AgentsSceneView, theme: Theme): string {
  const c: Theme = {
    ink: esc(theme.ink),
    muted: esc(theme.muted),
    line: esc(theme.line),
    lane: esc(theme.lane),
    surface: esc(theme.surface),
    accent: esc(theme.accent),
    accent2: esc(theme.accent2),
    accentSoft: esc(theme.accentSoft),
    warn: esc(theme.warn),
    bad: esc(theme.bad),
    ok: esc(theme.ok),
  };

  const topMarkup = renderTopStrip(view, c);
  const { markup: lanesMarkup, laneX } = renderLanes(view.lanes, c);
  const messagesMarkup = renderMessages(view, laneX, c);
  const outcomeMarkup = renderOutcomeCard(view, c);

  return topMarkup + lanesMarkup + messagesMarkup + outcomeMarkup;
}
