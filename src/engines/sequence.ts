/**
 * Shared sequence-diagram renderer (`viewBox="0 0 720 420"`): swimlanes with a message per row, revealed one by one.
 * Used by the Payments and Microservices Explain diagrams. Each scene adds its own header strip and outcome card.
 */
import type { Theme } from "./types.ts";

export interface SeqStep {
  from: string;
  to: string;
  label: string;
  kind: "call" | "reply" | "event" | "fail" | "note" | "fix";
}

export interface SeqView {
  steps: readonly SeqStep[];
  revealedCount: number;
  newestIndex: number | null;
  stepProgress: number;
}

const W = 720;
const H = 420;
const MAX_ROWS = 26;
export const MONO = 'font-family="ui-monospace,SFMono-Regular,Menlo,monospace"';

export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
export const r = (n: number): number => Math.round(n * 10) / 10;

export function esc(value: unknown): string {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function truncate(text: string, maxChars: number): string {
  if (maxChars <= 1) return text.slice(0, Math.max(0, maxChars));
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars - 1)}…`;
}

export function wrapText(text: string, maxCharsPerLine: number, maxLines: number): string[] {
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

function stepColor(kind: SeqStep["kind"], c: Theme): string {
  switch (kind) {
    case "call":
      return c.ink;
    case "reply":
    case "note":
      return c.muted;
    case "event":
      return c.accent;
    case "fail":
      return c.bad;
    case "fix":
      return c.ok;
  }
}

export function renderLanes<L extends string>(
  lanes: readonly L[],
  labels: Readonly<Record<L, string>>,
  c: Theme,
): { markup: string; laneX: ReadonlyMap<string, number> } {
  const laneX = new Map<string, number>();
  const count = Math.max(1, lanes.length);
  const slotW = 680 / count;
  const boxW = r(clamp(slotW - 4, 48, 108));
  const boxY = 17;
  const boxH = 22;
  const fontSize = count >= 11 ? 7.7 : count === 10 ? 8.2 : count === 9 ? 8.8 : 9.6;

  let markup = "";
  lanes.forEach((lane, i) => {
    const cx = r(20 + (i + 0.5) * slotW);
    const bx = r(clamp(cx - boxW / 2, 20, 700 - boxW));
    laneX.set(lane, cx);

    markup += `<line x1="${cx}" y1="39" x2="${cx}" y2="360" stroke="${c.line}" stroke-width="1" stroke-dasharray="3 3"/>`;
    markup += `<g data-lane="${esc(lane)}">`;
    markup += `<rect x="${bx}" y="${boxY}" width="${boxW}" height="${boxH}" rx="5" fill="${c.surface}" stroke="${c.line}" stroke-width="1.2"/>`;
    markup += `<text x="${cx}" y="31" text-anchor="middle" font-size="${fontSize}" font-weight="600" fill="${c.ink}">${esc(labels[lane])}</text>`;
    markup += "</g>";
  });

  return { markup, laneX };
}

function renderSelfNote(
  step: SeqStep,
  lx: number,
  ay: number,
  rowPitch: number,
  labelFs: number,
  isNewest: boolean,
  c: Theme,
): string {
  const maxChars = 36;
  const text = truncate(step.label, maxChars);
  const nw = r(clamp(text.length * labelFs * 0.6 + 14, 54, 230));
  const nh = r(clamp(labelFs + 6, 11, Math.max(11, rowPitch - 1)));
  const nx = r(clamp(lx - nw / 2, 16, 704 - nw));
  const ny = r(clamp(ay - nh / 2, 42, 358 - nh));
  const stroke = isNewest ? c.ink : c.line;
  const sw = isNewest ? 1.5 : 1;
  const fw = isNewest ? ' font-weight="600"' : "";

  return (
    `<g data-step-kind="note"><title>${esc(step.label)}</title>` +
    `<rect x="${nx}" y="${ny}" width="${nw}" height="${nh}" rx="3.5" fill="${c.lane}" stroke="${stroke}" stroke-width="${sw}"/>` +
    `<text x="${r(nx + nw / 2)}" y="${r(ny + nh / 2 + labelFs * 0.34)}" text-anchor="middle" font-size="${labelFs}"${fw} ${MONO} fill="${c.muted}">${esc(text)}</text>` +
    "</g>"
  );
}

function renderSelfLoop(
  step: SeqStep,
  lx: number,
  ay: number,
  rowPitch: number,
  labelFs: number,
  isNewest: boolean,
  stepProgress: number,
  c: Theme,
): string {
  const col = stepColor(step.kind, c);
  const sw = isNewest ? 2 : 1.3;
  const fw = isNewest ? ' font-weight="600"' : "";
  const goLeft = lx > 440;
  const dir = goLeft ? -1 : 1;
  const loopW = 16;
  const loopH = r(clamp(rowPitch * 0.45, 5, 10));
  const topY = r(clamp(ay - loopH / 2, 43, 355 - loopH));
  const botY = r(topY + loopH);
  const outerX = r(clamp(lx + dir * loopW, 20, 700));
  const turnX = r(outerX - dir * 4);
  const endX = r(lx + dir * 4);
  const dashAttr = step.kind === "reply" ? ' stroke-dasharray="3.5 2.5"' : "";

  let out = `<g data-step-kind="${esc(step.kind)}"><title>${esc(step.label)}</title>`;
  out += `<path d="M ${lx} ${topY} L ${turnX} ${topY} Q ${outerX} ${topY} ${outerX} ${ay} Q ${outerX} ${botY} ${turnX} ${botY} L ${endX} ${botY}" fill="none" stroke="${col}" stroke-width="${sw}"${dashAttr}/>`;
  out += `<polygon points="${lx},${botY} ${r(lx + dir * 5.2)},${r(botY - 2.4)} ${r(lx + dir * 5.2)},${r(botY + 2.4)}" fill="${col}"/>`;

  const hasBadge = step.kind === "fail" || step.kind === "fix";
  const badgeGlyph = step.kind === "fail" ? "✕" : "✓";
  const badgeW = hasBadge ? 10 : 0;
  const halo = `paint-order="stroke" stroke="${c.surface}" stroke-width="3" stroke-linejoin="round"`;
  const labelY = r(ay + labelFs * 0.32);

  if (goLeft) {
    const xEnd = outerX - 6;
    const availW = Math.max(40, xEnd - 16 - badgeW);
    const maxChars = Math.max(8, Math.floor(availW / (labelFs * 0.6)));
    const text = truncate(step.label, maxChars);
    if (hasBadge) {
      out += `<text x="${r(xEnd)}" y="${labelY}" text-anchor="end" font-size="${labelFs}" font-weight="700" fill="${col}" ${halo}>${badgeGlyph}</text>`;
      out += `<text x="${r(xEnd - badgeW)}" y="${labelY}" text-anchor="end" font-size="${labelFs}"${fw} ${MONO} fill="${col}" ${halo}>${esc(text)}</text>`;
    } else {
      out += `<text x="${r(xEnd)}" y="${labelY}" text-anchor="end" font-size="${labelFs}"${fw} ${MONO} fill="${col}" ${halo}>${esc(text)}</text>`;
    }
  } else {
    const xStart = outerX + 6;
    const availW = Math.max(40, 704 - xStart - badgeW);
    const maxChars = Math.max(8, Math.floor(availW / (labelFs * 0.6)));
    const text = truncate(step.label, maxChars);
    if (hasBadge) {
      out += `<text x="${r(xStart)}" y="${labelY}" font-size="${labelFs}" font-weight="700" fill="${col}" ${halo}>${badgeGlyph}</text>`;
      out += `<text x="${r(xStart + badgeW)}" y="${labelY}" font-size="${labelFs}"${fw} ${MONO} fill="${col}" ${halo}>${esc(text)}</text>`;
    } else {
      out += `<text x="${r(xStart)}" y="${labelY}" font-size="${labelFs}"${fw} ${MONO} fill="${col}" ${halo}>${esc(text)}</text>`;
    }
  }

  if (isNewest) {
    const p = clamp(stepProgress, 0, 1);
    let dx = lx;
    let dy = topY;
    if (p < 0.35) {
      dx = lx + (outerX - lx) * (p / 0.35);
      dy = topY;
    } else if (p < 0.65) {
      dx = outerX;
      dy = topY + (botY - topY) * ((p - 0.35) / 0.3);
    } else {
      dx = outerX + (lx - outerX) * ((p - 0.65) / 0.35);
      dy = botY;
    }
    out += `<circle cx="${r(clamp(dx, 4, W - 4))}" cy="${r(clamp(dy, 4, H - 4))}" r="3.2" fill="${col}" stroke="${c.surface}" stroke-width="0.9"/>`;
  }

  out += "</g>";
  return out;
}

function renderMessageArrow(
  step: SeqStep,
  x1: number,
  x2: number,
  ay: number,
  labelFs: number,
  isNewest: boolean,
  stepProgress: number,
  c: Theme,
): string {
  const col = stepColor(step.kind, c);
  const sw = isNewest ? 2 : 1.3;
  const fw = isNewest ? ' font-weight="600"' : "";
  const dir = x2 > x1 ? 1 : -1;
  const openHead = step.kind === "event" || step.kind === "reply";
  const lineEndX = openHead ? x2 : r(x2 - dir * 5);
  const dashAttr = step.kind === "reply" || step.kind === "note" ? ' stroke-dasharray="4 3"' : "";
  const halo = `paint-order="stroke" stroke="${c.surface}" stroke-width="3" stroke-linejoin="round"`;

  let out = `<g data-step-kind="${esc(step.kind)}"><title>${esc(step.label)}</title>`;
  out += `<line x1="${x1}" y1="${ay}" x2="${lineEndX}" y2="${ay}" stroke="${col}" stroke-width="${sw}"${dashAttr}/>`;

  if (openHead) {
    out += `<path d="M ${r(x2 - dir * 6)} ${r(ay - 3)} L ${x2} ${ay} L ${r(x2 - dir * 6)} ${r(ay + 3)}" fill="none" stroke="${col}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`;
  } else {
    out += `<polygon points="${x2},${ay} ${r(x2 - dir * 6)},${r(ay - 3)} ${r(x2 - dir * 6)},${r(ay + 3)}" fill="${col}"/>`;
  }

  const span = Math.abs(x2 - x1);
  const maxLabelW = Math.min(680, Math.max(span - 14, 260));
  const hasBadge = step.kind === "fail" || step.kind === "fix";
  const badgeGlyph = step.kind === "fail" ? "✕" : "✓";
  const badgeW = hasBadge ? 10 : 0;
  const maxChars = Math.max(8, Math.floor((maxLabelW - badgeW) / (labelFs * 0.6)));
  const text = truncate(step.label, maxChars);
  const estTextW = text.length * labelFs * 0.6;
  const totalW = badgeW + estTextW;
  const midX = (x1 + x2) / 2;
  const centerX = clamp(midX, 16 + totalW / 2, 704 - totalW / 2);
  const labelY = r(ay - 3);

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
    out += `<circle cx="${dotX}" cy="${ay}" r="3.4" fill="${col}" stroke="${c.surface}" stroke-width="0.9"/>`;
  }

  out += "</g>";
  return out;
}

export function renderMessages(
  view: SeqView,
  laneX: ReadonlyMap<string, number>,
  c: Theme,
): { markup: string; hiddenEarlier: number } {
  const allSteps = view.steps;
  const totalSteps = allSteps.length;
  const revealed = allSteps.slice(0, clamp(view.revealedCount, 0, totalSteps));
  const hiddenEarlier = Math.max(0, revealed.length - MAX_ROWS);
  const visible = hiddenEarlier > 0 ? revealed.slice(hiddenEarlier) : revealed;

  const slotCount = Math.min(MAX_ROWS, Math.max(1, totalSteps));
  const rowPitch = Math.min(28, 302 / slotCount);
  const labelFs = rowPitch < 13 ? 7.8 : rowPitch < 17 ? 8.5 : 9.4;

  let markup = "";
  visible.forEach((step, rowIdx) => {
    const globalIdx = hiddenEarlier + rowIdx;
    const isNewest = view.newestIndex === globalIdx;
    const ay = r(52 + (rowIdx + 0.76) * rowPitch);
    const x1 = laneX.get(step.from) ?? 360;
    const x2 = laneX.get(step.to) ?? 360;

    if (step.from === step.to) {
      if (step.kind === "note") {
        markup += renderSelfNote(step, x1, ay, rowPitch, labelFs, isNewest, c);
      } else {
        markup += renderSelfLoop(step, x1, ay, rowPitch, labelFs, isNewest, view.stepProgress, c);
      }
    } else {
      markup += renderMessageArrow(step, x1, x2, ay, labelFs, isNewest, view.stepProgress, c);
    }
  });

  return { markup, hiddenEarlier };
}

/** Theme colours come from CSS variables; escape them once before putting them in attributes. */
export function safeTheme(t: Theme): Theme {
  return Object.fromEntries(Object.entries(t).map(([k, v]) => [k, esc(v)])) as unknown as Theme;
}
