/**
 * Pure SVG renderer for the "How RAG works" Explain diagram (`viewBox="0 0 720 420"`).
 * Renders Sources, Vector space, Ranking, Prompt context, Answer, focus dimming, and top banner.
 */
import type { Theme } from "../types.ts";
import type {
  RagBannerView,
  RagContextCardView,
  RagFocusZone,
  RagSceneView,
  RagSourceDocView,
} from "./scene.ts";

const W = 720;
const H = 420;
const MONO = 'font-family="ui-monospace,SFMono-Regular,Menlo,monospace"';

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

function docColor(docId: string, c: Theme): string {
  switch (docId) {
    case "refund-2024":
      return c.muted;
    case "refund-2026":
      return c.accent;
    case "refund-amendment":
      return c.ok;
    case "api-errors":
      return "#0891b2";
    case "disputes":
      return "#7c3aed";
    case "kyc-limits":
      return "#0f766e";
    case "onboarding":
      return "#2563eb";
    case "settlement":
      return "#6366f1";
    case "salary-bands":
      return "#a855f7";
    case "postmortem":
      return "#64748b";
    case "forum-refunds":
      return c.bad;
    case "escalation-ortega":
      return c.warn;
    default:
      return c.accent;
  }
}

function toneColor(tone: "ok" | "muted" | "warn" | "bad" | "accent", c: Theme): string {
  switch (tone) {
    case "ok":
      return c.ok;
    case "warn":
      return c.warn;
    case "bad":
      return c.bad;
    case "accent":
      return c.accent;
    default:
      return c.muted;
  }
}

function wrapZone(
  zone: Exclude<RagFocusZone, null>,
  activeFocus: RagFocusZone,
  content: string,
): string {
  const opAttr = activeFocus !== null && activeFocus !== zone ? ' opacity="0.35"' : "";
  return `<g data-zone="${zone}"${opAttr}>${content}</g>`;
}

function starPoints(cx: number, cy: number, outerR: number, innerR: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const rad = i % 2 === 0 ? outerR : innerR;
    const x = r(clamp(cx + Math.cos(angle) * rad, 0, W));
    const y = r(clamp(cy + Math.sin(angle) * rad, 0, H));
    pts.push(`${x},${y}`);
  }
  return pts.join(" ");
}

function renderPadlock(x: number, y: number, color: string): string {
  const bx = r(clamp(x, 0, W - 7));
  const by = r(clamp(y + 3.2, 0, H - 5));
  const ax = r(bx + 1.5);
  const ay = r(clamp(y + 0.5, 0, H - 5));
  return (
    `<path d="M ${ax} ${by} V ${r(ay + 1.5)} a 1.8 1.8 0 0 1 3.6 0 V ${by}" fill="none" stroke="${color}" stroke-width="1"/>` +
    `<rect x="${bx}" y="${by}" width="6.6" height="4.4" rx="1" fill="${color}"/>`
  );
}

function renderSqlSnippet(answer: string): string {
  const m = /\b(SELECT\b[^)]+)/i.exec(answer);
  if (m) return `SQL tool: ${truncate(m[1], 36)}`;
  return "SQL tool: SELECT …";
}

function renderSources(view: RagSceneView, c: Theme): string {
  const x = 12;
  const y = 30;
  const w = 156;
  const h = 380;
  const t = view.revealT;
  const pulseOn = t < 1.2;
  const pulseWave = pulseOn ? 0.5 - 0.5 * Math.cos((t / 1.2) * Math.PI * 4) : 0;

  let out = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="9" fill="${c.surface}" stroke="${c.line}" stroke-width="1.3"/>`;
  out += `<text x="22" y="45" font-size="11" font-weight="600" fill="${c.ink}">Sources</text>`;
  out += `<text x="158" y="45" text-anchor="end" font-size="8.5" ${MONO} fill="${c.muted}">${view.totalIndexedChunks} chunks</text>`;

  const docs = view.sources;
  const count = docs.length;
  if (count === 0) return out;

  const topY = 53;
  const availH = 351;
  const gap = count > 12 ? 2 : 3;
  const cardH = r(Math.min(27, (availH - (count - 1) * gap) / count));
  const cardX = 18;
  const cardW = 144;

  docs.forEach((item: RagSourceDocView, idx: number) => {
    const cy = r(topY + idx * (cardH + gap));
    const col = docColor(item.doc.id, c);
    const hasInvolved = item.chunks.some((ch) => ch.involved);
    const hasContext = item.chunks.some((ch) => ch.inContext);

    let borderCol = c.line;
    let borderW = 1;
    let dash = "";
    let bgExtra = "";
    if (item.deletedStale) {
      borderCol = c.warn;
      borderW = 1.3;
      bgExtra = `<rect x="${cardX}" y="${cy}" width="${cardW}" height="${cardH}" rx="4.5" fill="${c.warn}" fill-opacity="0.1"/>`;
    } else if (item.unpublishedLive) {
      borderCol = c.warn;
      dash = ' stroke-dasharray="3 2"';
      bgExtra = `<rect x="${cardX}" y="${cy}" width="${cardW}" height="${cardH}" rx="4.5" fill="${c.warn}" fill-opacity="0.06"/>`;
    } else if (item.deletedSynced) {
      dash = ' stroke-dasharray="3 2"';
    } else if (hasContext && t >= 0.2) {
      borderCol = col;
      borderW = 1.2;
    }

    const opAttr = item.filteredOut || item.deletedSynced ? ' opacity="0.45"' : "";

    let card = `<rect x="${cardX}" y="${cy}" width="${cardW}" height="${cardH}" rx="4.5" fill="${c.surface}" stroke="${borderCol}" stroke-width="${borderW}"${dash}/>`;
    card += bgExtra;

    // Determine optional tag pill on right
    let tagLabel = "";
    let tagColor = c.muted;
    let withLock = false;
    if (item.deletedStale) {
      tagLabel = "deleted!";
      tagColor = c.warn;
    } else if (item.deletedSynced) {
      tagLabel = "removed";
      tagColor = c.muted;
    } else if (item.unpublishedLive) {
      tagLabel = "new";
      tagColor = c.warn;
    } else if (item.isRestricted) {
      tagLabel = "lock";
      tagColor = c.muted;
      withLock = true;
    } else if (item.doc.superseded) {
      tagLabel = "old";
      tagColor = c.muted;
    } else if (item.doc.source === "community") {
      tagLabel = "community";
      tagColor = item.filteredOut ? c.muted : c.bad;
    }

    let tagReserve = 0;
    if (tagLabel) {
      const iconW = withLock ? 9 : 0;
      const pw = Math.round(tagLabel.length * 4.5 + 8 + iconW);
      const px = r(cardX + cardW - 4 - pw);
      const py = r(cy + 2.5);
      const ph = 10;
      tagReserve = pw + 4;
      card += `<rect x="${px}" y="${py}" width="${pw}" height="${ph}" rx="3" fill="${c.lane}" stroke="${tagColor}" stroke-opacity="0.45" stroke-width="0.7"/>`;
      if (withLock) {
        card += renderPadlock(px + 3.5, py + 1.2, tagColor);
      }
      card += `<text x="${r(px + pw - 3.5)}" y="${r(py + 7.5)}" text-anchor="end" font-size="6.8" font-weight="600" ${MONO} fill="${tagColor}">${esc(tagLabel)}</text>`;
    }

    const maxTitleW = cardW - 10 - tagReserve;
    const maxTitleChars = Math.max(8, Math.floor(maxTitleW / 4.4));
    const titleStr = truncate(item.doc.title, maxTitleChars);
    const titleY = r(cy + 10);
    const titleFill = item.deletedStale ? c.warn : item.filteredOut || item.deletedSynced ? c.muted : c.ink;
    card += `<text x="${cardX + 5}" y="${titleY}" font-size="8" font-weight="600" fill="${titleFill}">${esc(titleStr)}</text>`;

    if (item.filteredOut || item.deletedSynced) {
      const strikeW = Math.min(maxTitleW, Math.max(18, titleStr.length * 4.1));
      const sy = r(titleY - 2.6);
      card += `<line x1="${cardX + 5}" y1="${sy}" x2="${r(cardX + 5 + strikeW)}" y2="${sy}" stroke="${c.muted}" stroke-width="0.9"/>`;
    }

    // Chunks as small ticks
    const ticks = item.chunks;
    const tickBaseY = r(cy + cardH - 8.5);
    if (ticks.length > 0) {
      const availTickW = cardW - 10;
      const tGap = ticks.length > 16 ? 1.3 : 2.2;
      const tickW = r(clamp((availTickW - (ticks.length - 1) * tGap) / ticks.length, 1.5, 13));
      ticks.forEach((tk, ti) => {
        const tx = r(cardX + 5 + ti * (tickW + tGap));
        const activePulse = pulseOn && tk.involved;
        const boost = activePulse ? pulseWave * 1.6 : 0;
        const ty = r(tickBaseY - boost * 0.5);
        const th = r(4.2 + boost);
        const fill = tk.inContext
          ? col
          : tk.filtered
            ? c.line
            : item.deletedStale
              ? c.warn
              : col;
        const fillOp = tk.inContext
          ? r(0.95)
          : activePulse
            ? r(0.45 + pulseWave * 0.45)
            : tk.filtered
              ? 0.4
              : 0.3;
        const strokeAttr = tk.inContext ? ` stroke="${c.ink}" stroke-width="0.6"` : "";
        card += `<rect x="${tx}" y="${ty}" width="${tickW}" height="${th}" rx="1.2" fill="${fill}" fill-opacity="${fillOp}"${strokeAttr}/>`;
      });
    } else {
      const statusNote = item.deletedSynced ? "removed from index" : "not indexed yet";
      card += `<text x="${cardX + 5}" y="${r(cy + cardH - 4.5)}" font-size="6.8" ${MONO} fill="${c.muted}">${esc(statusNote)}</text>`;
    }

    const pulseCardOp = item.filteredOut || item.deletedSynced ? opAttr : pulseOn && hasInvolved ? "" : opAttr;
    const extraData = item.filteredOut
      ? ` data-filtered="${esc(item.filterReason ?? "true")}"`
      : item.deletedStale
        ? ' data-deleted-stale="true"'
        : "";
    out += `<g data-doc="${esc(item.doc.id)}"${extraData}${pulseCardOp}><title>${esc(item.doc.title)}</title>${card}</g>`;
  });

  return out;
}

function renderVectorSpace(view: RagSceneView, c: Theme): string {
  const x = 182;
  const y = 30;
  const w = 238;
  const h = 220;
  const t = view.revealT;

  let out = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="9" fill="${c.surface}" stroke="${c.line}" stroke-width="1.3"/>`;
  out += `<text x="192" y="45" font-size="11" font-weight="600" fill="${c.ink}">Vector space</text>`;

  const hdrRight =
    view.trace.cacheHit !== null
      ? "cache check"
      : view.trace.route === "sql"
        ? "routed to SQL"
        : view.config.retrieval === "keyword"
          ? "BM25 only"
          : `top-${view.config.k} dense rings`;
  out += `<text x="410" y="45" text-anchor="end" font-size="8.2" ${MONO} fill="${c.muted}">${esc(hdrRight)}</text>`;

  // Framed square scatter
  const plotX = 207;
  const plotY = 53;
  const plotS = 188;
  const pad = 10;
  const innerS = plotS - 2 * pad;
  const mapX = (nx: number): number => r(plotX + pad + clamp(nx, 0, 1) * innerS);
  const mapY = (ny: number): number => r(plotY + pad + clamp(ny, 0, 1) * innerS);

  out += `<rect x="${plotX}" y="${plotY}" width="${plotS}" height="${plotS}" rx="6" fill="${c.lane}" fill-opacity="0.35" stroke="${c.line}" stroke-width="1"/>`;

  // Subtle quarter grid lines
  for (const frac of [0.25, 0.5, 0.75]) {
    const gx = r(plotX + plotS * frac);
    const gy = r(plotY + plotS * frac);
    out += `<line x1="${gx}" y1="${plotY}" x2="${gx}" y2="${plotY + plotS}" stroke="${c.line}" stroke-width="0.6" stroke-opacity="0.55"/>`;
    out += `<line x1="${plotX}" y1="${gy}" x2="${plotX + plotS}" y2="${gy}" stroke="${c.line}" stroke-width="0.6" stroke-opacity="0.55"/>`;
  }

  // Faint concept landmarks
  for (const lm of view.landmarks) {
    const lx = clamp(mapX(lm.xy[0]), plotX + 18, plotX + plotS - 18);
    const ly = clamp(mapY(lm.xy[1]), plotY + 10, plotY + plotS - 6);
    out += `<text x="${lx}" y="${ly}" text-anchor="middle" font-size="7.5" ${MONO} fill="${c.muted}" opacity="0.58">${esc(lm.label)}</text>`;
  }

  const qx = mapX(view.questionXy[0]);
  const qy = mapY(view.questionXy[1]);

  // Nearest-neighbour rays and rings appear during 1.2..2.6 s
  const ringReveal = clamp((t - 1.4) / 1.0, 0, 1);
  const showRays = t >= 1.4 && view.trace.route === "rag" && view.trace.cacheHit === null;

  if (showRays) {
    const nearest = view.spacePoints.filter((p) => p.denseRank !== null);
    nearest.sort((a, b) => (a.denseRank ?? 99) - (b.denseRank ?? 99));
    nearest.forEach((pt, idx) => {
      const thresh = idx / Math.max(1, nearest.length);
      if (ringReveal <= thresh) return;
      const px = mapX(pt.xy[0]);
      const py = mapY(pt.xy[1]);
      const op = r(0.32 * clamp((ringReveal - thresh) * 3, 0, 1));
      out += `<line x1="${qx}" y1="${qy}" x2="${px}" y2="${py}" stroke="${c.accent}" stroke-width="0.9" stroke-dasharray="2.5 2" stroke-opacity="${op}"/>`;
    });
  }

  // Chunk scatter dots
  for (const pt of view.spacePoints) {
    const px = mapX(pt.xy[0]);
    const py = mapY(pt.xy[1]);
    const col = docColor(pt.docId, c);
    const dotR = pt.filtered ? 2.1 : 2.9;
    const opAttr = pt.filtered ? ' opacity="0.25"' : "";
    out += `<circle cx="${px}" cy="${py}" r="${dotR}" fill="${col}" stroke="${c.surface}" stroke-width="0.6"${opAttr}><title>${esc(pt.id)} · ${esc(pt.title)}</title></circle>`;

    if (showRays && pt.denseRank !== null) {
      const thresh = (pt.denseRank - 1) / Math.max(1, view.config.k);
      if (ringReveal > thresh) {
        const ringOp = r(clamp((ringReveal - thresh) * 3, 0, 1));
        out += `<circle cx="${px}" cy="${py}" r="5.8" fill="none" stroke="${c.accent}" stroke-width="1.2" opacity="${ringOp}"/>`;
      }
    }
  }

  // Question star (1.2 s onward)
  if (t >= 1.2) {
    const starP = clamp((t - 1.2) / 0.35, 0, 1);
    const outerR = r(4.2 + 2.3 * starP);
    const innerR = r(outerR * 0.44);
    const pts = starPoints(qx, qy, outerR, innerR);
    out += `<polygon points="${pts}" fill="${c.accent2}" stroke="${c.surface}" stroke-width="0.9" opacity="${r(starP)}" data-question-star="true"><title>Question: ${esc(view.trace.question)}</title></polygon>`;
    const lblX = r(qx > plotX + plotS - 22 ? qx - 9 : qx + 9);
    const lblY = r(qy < plotY + 14 ? qy + 10 : qy - 6);
    out += `<text x="${lblX}" y="${lblY}" text-anchor="middle" font-size="7.5" font-weight="700" ${MONO} fill="${c.accent2}" opacity="${r(starP)}">Q</text>`;
  }

  return out;
}

function renderStandinCard(
  x: number,
  y: number,
  w: number,
  h: number,
  title: string,
  sub: string,
  c: Theme,
): string {
  const cx = r(x + w / 2);
  const cy = r(y + h / 2);
  return (
    `<rect x="${r(x)}" y="${r(y)}" width="${r(w)}" height="${r(h)}" rx="6" fill="${c.accentSoft}" stroke="${c.accent}" stroke-opacity="0.45" stroke-width="1"/>` +
    `<text x="${cx}" y="${r(cy - 3)}" text-anchor="middle" font-size="9.5" font-weight="600" ${MONO} fill="${c.accent}">${esc(title)}</text>` +
    `<text x="${cx}" y="${r(cy + 11)}" text-anchor="middle" font-size="8" ${MONO} fill="${c.muted}">${esc(sub)}</text>`
  );
}

function renderRanking(view: RagSceneView, c: Theme): string {
  const x = 182;
  const y = 262;
  const w = 238;
  const h = 148;
  const t = view.revealT;

  let out = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="9" fill="${c.surface}" stroke="${c.line}" stroke-width="1.3"/>`;
  out += `<text x="192" y="277" font-size="11" font-weight="600" fill="${c.ink}">Ranking</text>`;

  const showRanking = t >= 2.6;
  if (view.trace.route === "sql") {
    out += `<text x="410" y="277" text-anchor="end" font-size="8" ${MONO} fill="${c.muted}">bypassed</text>`;
    if (showRanking) {
      out += renderStandinCard(
        192,
        288,
        218,
        110,
        renderSqlSnippet(view.trace.answer),
        "Aggregations query the database directly",
        c,
      );
    } else {
      out += `<text x="301" y="345" text-anchor="middle" font-size="8.5" ${MONO} fill="${c.muted}">routing query…</text>`;
    }
    return out;
  }

  if (view.trace.cacheHit !== null) {
    out += `<text x="410" y="277" text-anchor="end" font-size="8" ${MONO} fill="${c.muted}">cache hit</text>`;
    if (showRanking) {
      out += renderStandinCard(
        192,
        288,
        218,
        110,
        "Served from semantic cache",
        `Matched earlier query (${view.trace.cacheHit})`,
        c,
      );
    } else {
      out += `<text x="301" y="345" text-anchor="middle" font-size="8.5" ${MONO} fill="${c.muted}">checking cache…</text>`;
    }
    return out;
  }

  const k = view.config.k;
  const headerRight = k > 6 ? `top ${k} → prompt (top 6 shown)` : `top ${k} → prompt`;
  out += `<text x="410" y="277" text-anchor="end" font-size="7.8" ${MONO} fill="${c.muted}">${esc(headerRight)}</text>`;

  const cols = view.columns;
  if (cols.length === 0) return out;

  const areaX = 190;
  const areaW = 222;
  const colGap = cols.length === 3 ? 6 : cols.length === 2 ? 8 : 0;
  const colW = r((areaW - (cols.length - 1) * colGap) / cols.length);
  const hdrY = 291;
  const rowsTop = 296;
  const rowH = 16;
  const rowGap = 2;
  const rowPitch = rowH + rowGap;

  const revealP = clamp((t - 2.6) / 1.4, 0, 1);

  cols.forEach((col, ci) => {
    const cx = r(areaX + ci * (colW + colGap));
    const isLastCol = ci === cols.length - 1;

    out += `<text x="${cx}" y="${hdrY}" font-size="8.2" font-weight="600" ${MONO} fill="${c.ink}">${esc(col.label)}</text>`;

    if (!showRanking) {
      out += `<rect x="${cx}" y="${rowsTop}" width="${colW}" height="106" rx="4" fill="${c.lane}" fill-opacity="0.45"/>`;
      return;
    }

    if (col.rows.length === 0) {
      out += `<text x="${r(cx + colW / 2)}" y="345" text-anchor="middle" font-size="7.5" ${MONO} fill="${c.muted}">no matches</text>`;
      return;
    }

    col.rows.forEach((row, ri) => {
      const thresh = ri / 6;
      if (revealP <= thresh) return;
      const rowOp = r(clamp((revealP - thresh) * 4, 0, 1));
      const ry = r(rowsTop + ri * rowPitch);

      const bgFill = row.inContext ? c.accentSoft : c.lane;
      const bgOp = row.inContext ? 0.85 : 0.45;
      out += `<g opacity="${rowOp}">`;
      out += `<rect x="${cx}" y="${ry}" width="${colW}" height="${rowH}" rx="3" fill="${bgFill}" fill-opacity="${bgOp}"/>`;

      const starSpace = row.isGold ? 11 : 3;
      const maxChars = Math.max(7, Math.floor((colW - 4 - starSpace) / 4.3));
      const suffix = row.chunkNum;
      const maxDocChars = Math.max(4, maxChars - suffix.length);
      const label = `${truncate(row.docId, maxDocChars)}${suffix}`;

      out += `<text x="${r(cx + 2.5)}" y="${r(ry + 8.5)}" font-size="7.2" ${MONO} fill="${row.inContext ? c.ink : c.muted}">${esc(label)}</text>`;
      if (row.isGold) {
        out += `<text x="${r(cx + colW - 2.5)}" y="${r(ry + 8.8)}" text-anchor="end" font-size="7.8" fill="${c.warn}">★</text>`;
      }

      const barW = r(colW - 5);
      const ratio = col.maxScore > 0 ? clamp(row.score / col.maxScore, 0, 1) : 0;
      const fillW = r(barW * ratio);
      const barCol = row.isGold ? c.ok : docColor(row.docId, c);
      out += `<rect x="${r(cx + 2.5)}" y="${r(ry + 11.4)}" width="${barW}" height="2.6" rx="1.3" fill="${c.line}"/>`;
      if (fillW > 0) {
        out += `<rect x="${r(cx + 2.5)}" y="${r(ry + 11.4)}" width="${fillW}" height="2.6" rx="1.3" fill="${barCol}"/>`;
      }
      out += "</g>";
    });

    // Dashed line under row k on the final column that feeds the prompt
    if (isLastCol && t >= 3.4) {
      const cutRows = Math.min(k, 6);
      const lineY = r(cutRows === 0 ? rowsTop : rowsTop + cutRows * rowPitch - 1);
      out += `<line x1="${cx}" y1="${lineY}" x2="${r(cx + colW)}" y2="${lineY}" stroke="${c.accent2}" stroke-width="1.2" stroke-dasharray="3 2"/>`;
    }
  });

  return out;
}

function renderPromptContext(view: RagSceneView, c: Theme): string {
  const x = 432;
  const y = 30;
  const w = 276;
  const h = 270;
  const t = view.revealT;

  let out = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="9" fill="${c.surface}" stroke="${c.line}" stroke-width="1.3"/>`;
  out += `<text x="442" y="44" font-size="11" font-weight="600" fill="${c.ink}">Prompt context</text>`;

  const showStandin = t >= 4.0;
  if (view.trace.route === "sql") {
    out += `<text x="698" y="44" text-anchor="end" font-size="8.2" ${MONO} fill="${c.muted}">SQL tool</text>`;
    if (showStandin) {
      out += renderStandinCard(
        444,
        62,
        252,
        220,
        renderSqlSnippet(view.trace.answer),
        "Database rows returned directly to answer",
        c,
      );
    } else {
      out += `<text x="570" y="165" text-anchor="middle" font-size="8.5" ${MONO} fill="${c.muted}">waiting for SQL tool…</text>`;
    }
    return out;
  }

  if (view.trace.cacheHit !== null) {
    out += `<text x="698" y="44" text-anchor="end" font-size="8.2" ${MONO} fill="${c.muted}">0 ctx tok</text>`;
    if (showStandin) {
      out += renderStandinCard(
        444,
        62,
        252,
        220,
        "Served from semantic cache",
        `Skipped retrieval & LLM (${view.trace.latencyMs} ms)`,
        c,
      );
    } else {
      out += `<text x="570" y="165" text-anchor="middle" font-size="8.5" ${MONO} fill="${c.muted}">reading cache…</text>`;
    }
    return out;
  }

  const cards = view.contextCards;
  const kCount = cards.length;
  const flyP = clamp((t - 4.0) / 1.4, 0, 1);

  const visibleCount = t < 4.0 ? 0 : Math.ceil(flyP * kCount);
  const shownTokens =
    t < 4.0
      ? 0
      : flyP >= 1
        ? view.trace.contextTokens
        : Math.round(view.trace.contextTokens * flyP);
  const tokRatio = clamp(shownTokens / 1200, 0, 1);
  const meterCol =
    kCount > view.safeK || tokRatio > 0.78
      ? c.warn
      : cards.some((card) => card.untrustedInjection || card.restrictedLeak)
        ? c.bad
        : c.accent;

  out += `<text x="698" y="44" text-anchor="end" font-size="8.2" ${MONO} fill="${c.muted}">${shownTokens} tok · ${esc(view.config.model)}</text>`;

  // Token meter
  out += `<rect x="442" y="49" width="256" height="4" rx="2" fill="${c.lane}"/>`;
  if (tokRatio > 0) {
    out += `<rect x="442" y="49" width="${r(256 * tokRatio)}" height="4" rx="2" fill="${meterCol}"/>`;
  }

  if (t < 4.0) {
    out += `<text x="570" y="165" text-anchor="middle" font-size="8.5" ${MONO} fill="${c.muted}">waiting for top-${view.config.k} chunks…</text>`;
    return out;
  }

  if (kCount === 0) {
    out += `<text x="570" y="165" text-anchor="middle" font-size="8.5" ${MONO} fill="${c.muted}">0 chunks selected</text>`;
    return out;
  }

  const topY = 57;
  const availH = 238;
  const gap = kCount >= 9 ? 1.8 : kCount >= 6 ? 3 : 4.5;
  const cardH = r(Math.min(44, (availH - (kCount - 1) * gap) / kCount));
  const cardW = 260;
  const targetX = 440;
  const middleLabelIdx = Math.floor((kCount - 1) / 2);

  cards.forEach((card: RagContextCardView, idx: number) => {
    if (idx >= visibleCount) return;
    const tStart = (idx / Math.max(1, kCount)) * 0.72;
    const cardP = clamp((flyP - tStart) / 0.28, 0, 1);
    const ease = 1 - Math.pow(1 - cardP, 2);
    const cx = r(targetX - (1 - ease) * 14);
    const cy = r(topY + idx * (cardH + gap));

    const isBad = card.untrustedInjection || card.restrictedLeak;
    const isWarn = !isBad && card.deletedLeak;
    const borderCol = isBad ? c.bad : isWarn ? c.warn : c.line;
    const fillCol = card.lostInMiddle ? c.lane : c.surface;

    const lostAttr = card.lostInMiddle ? ' data-lost-middle="true"' : "";
    const injAttr = card.untrustedInjection ? ' data-injection="true"' : "";

    let cardMarkup = `<g opacity="${r(ease)}"${lostAttr}${injAttr}>`;
    cardMarkup += `<rect x="${cx}" y="${cy}" width="${cardW}" height="${cardH}" rx="4.5" fill="${fillCol}" stroke="${borderCol}" stroke-width="${isBad || isWarn ? 1.3 : 1}"/>`;
    if (isBad) {
      cardMarkup += `<rect x="${cx}" y="${cy}" width="${cardW}" height="${cardH}" rx="4.5" fill="${c.bad}" fill-opacity="0.08"/>`;
    } else if (isWarn) {
      cardMarkup += `<rect x="${cx}" y="${cy}" width="${cardW}" height="${cardH}" rx="4.5" fill="${c.warn}" fill-opacity="0.08"/>`;
    } else if (card.lostInMiddle) {
      cardMarkup += `<rect x="${cx}" y="${cy}" width="${cardW}" height="${cardH}" rx="4.5" fill="${c.muted}" fill-opacity="0.1"/>`;
    }

    // Right-side badges on row 1
    let rightEdge = cx + cardW - 5;
    const tokLabel = `${card.tokenCount}t`;
    const tokFs = cardH < 24 ? 6.8 : 7.5;
    const tokW = Math.round(tokLabel.length * tokFs * 0.62);
    const line1Y = r(cy + (cardH < 24 ? 7.4 : cardH < 34 ? 10.2 : 11.8));
    cardMarkup += `<text x="${r(rightEdge)}" y="${line1Y}" text-anchor="end" font-size="${tokFs}" ${MONO} fill="${c.muted}">${esc(tokLabel)}</text>`;
    rightEdge -= tokW + 4;

    if (card.isGold) {
      cardMarkup += `<text x="${r(rightEdge)}" y="${line1Y}" text-anchor="end" font-size="${cardH < 24 ? 7.6 : 8.5}" fill="${c.warn}">★</text>`;
      rightEdge -= 10;
    }

    // Special status pill on right
    let pillText = "";
    let pillBg = c.muted;
    let pillSolid = false;
    if (card.untrustedInjection) {
      pillText = "untrusted instruction";
      pillBg = c.bad;
      pillSolid = true;
    } else if (card.restrictedLeak) {
      pillText = "restricted";
      pillBg = c.bad;
      pillSolid = true;
    } else if (card.deletedLeak) {
      pillText = "deleted";
      pillBg = c.warn;
      pillSolid = true;
    } else if (card.guardedData) {
      pillText = "data only";
      pillBg = c.ok;
      pillSolid = false;
    } else if (card.staleDoc) {
      pillText = "old";
      pillBg = c.warn;
      pillSolid = false;
    } else if (card.lostInMiddle && idx === middleLabelIdx) {
      pillText = "lost in the middle";
      pillBg = c.muted;
      pillSolid = false;
    }

    if (pillText) {
      const pFs = cardH < 24 ? 6.3 : 6.8;
      const pw = Math.round(pillText.length * pFs * 0.6 + 8);
      const ph = cardH < 24 ? 9.5 : 11;
      const px = r(rightEdge - pw);
      const py = r(line1Y - (cardH < 24 ? 6.6 : 7.8));
      if (pillSolid) {
        cardMarkup += `<rect x="${px}" y="${py}" width="${pw}" height="${ph}" rx="3" fill="${pillBg}"/>`;
        cardMarkup += `<text x="${r(px + pw / 2)}" y="${r(py + ph - 2.3)}" text-anchor="middle" font-size="${pFs}" font-weight="600" ${MONO} fill="#fff">${esc(pillText)}</text>`;
      } else {
        cardMarkup += `<rect x="${px}" y="${py}" width="${pw}" height="${ph}" rx="3" fill="${c.surface}" stroke="${pillBg}" stroke-opacity="0.6" stroke-width="0.7"/>`;
        cardMarkup += `<text x="${r(px + pw / 2)}" y="${r(py + ph - 2.3)}" text-anchor="middle" font-size="${pFs}" font-weight="600" ${MONO} fill="${pillBg}">${esc(pillText)}</text>`;
      }
      rightEdge = px - 4;
    }

    const titleAvailW = Math.max(40, rightEdge - (cx + 5));
    const titleFs = cardH < 24 ? 7.2 : 8.2;
    const maxTitleChars = Math.max(8, Math.floor(titleAvailW / (titleFs * 0.56)));
    const titleColor = card.lostInMiddle ? c.muted : isBad ? c.bad : c.ink;
    const titlePrefix = `${idx + 1}. ${card.title}`;
    cardMarkup += `<text x="${cx + 5}" y="${line1Y}" font-size="${titleFs}" font-weight="600" fill="${titleColor}">${esc(truncate(titlePrefix, maxTitleChars))}</text>`;

    // Snippet line(s): ~60 chars of text
    const snippetClean = card.text.replace(/\s+/g, " ").trim();
    const textOp = card.lostInMiddle ? ' opacity="0.72"' : "";
    if (cardH >= 35) {
      const snipLines = wrapText(truncate(snippetClean, 108), 54, 2);
      snipLines.forEach((line, li) => {
        cardMarkup += `<text x="${cx + 5}" y="${r(cy + 23.5 + li * 10)}" font-size="7.6" fill="${c.muted}"${textOp}>${esc(line)}</text>`;
      });
    } else {
      const snipFs = cardH < 24 ? 6.8 : 7.4;
      const maxSnipChars = cardH < 24 ? 60 : 56;
      const line2Y = r(cy + (cardH < 24 ? 15.2 : 21.5));
      cardMarkup += `<text x="${cx + 5}" y="${line2Y}" font-size="${snipFs}" fill="${c.muted}"${textOp}>${esc(truncate(snippetClean, maxSnipChars))}</text>`;
    }

    cardMarkup += "</g>";
    out += cardMarkup;
  });

  return out;
}

function renderAnswer(view: RagSceneView, c: Theme): string {
  const x = 432;
  const y = 310;
  const w = 276;
  const h = 100;
  const t = view.revealT;

  let out = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="9" fill="${c.surface}" stroke="${c.line}" stroke-width="1.3"/>`;
  out += `<text x="442" y="325" font-size="11" font-weight="600" fill="${c.ink}">Answer</text>`;

  if (t < 5.4) {
    out += `<text x="442" y="352" font-size="8.5" ${MONO} fill="${c.muted}">waiting for context…</text>`;
    return out;
  }

  const ansP = clamp((t - 5.4) / 0.45, 0, 1);
  const opAttr = ansP < 1 ? ` opacity="${r(ansP)}"` : "";

  const verdict = view.resolvedVerdict;
  const vCol = toneColor(verdict.tone, c);
  const pillW = Math.max(46, Math.round(verdict.label.length * 5.6 + 14));
  const pillX = r(698 - pillW);

  let inner = "";
  inner += `<g data-verdict="${esc(verdict.label)}">`;
  inner += `<rect x="${pillX}" y="315" width="${pillW}" height="14" rx="7" fill="${vCol}"/>`;
  inner += `<text x="${r(pillX + pillW / 2)}" y="324.5" text-anchor="middle" font-size="8" font-weight="600" ${MONO} fill="#fff">${esc(verdict.label)}</text>`;
  inner += "</g>";

  const hasCites = view.config.cite && view.trace.citations.length > 0;
  const maxAnsLines = hasCites ? 2 : 3;
  const ansLines = wrapText(view.trace.answer, 52, maxAnsLines);
  const ansStartY = 339;
  const ansPitch = 10.5;
  ansLines.forEach((line, i) => {
    inner += `<text x="442" y="${r(ansStartY + i * ansPitch)}" font-size="8.6" fill="${c.ink}">${esc(line)}</text>`;
  });

  let nextY = ansStartY + Math.max(1, ansLines.length) * ansPitch + 2;

  if (hasCites) {
    let chipX = 442;
    const chipY = r(nextY - 7);
    const maxChipRight = 698;
    for (const citeId of view.trace.citations.slice(0, 3)) {
      const label = truncate(citeId, 16);
      const cw = Math.round(label.length * 4.5 + 10);
      if (chipX + cw > maxChipRight) break;
      inner += `<rect x="${chipX}" y="${chipY}" width="${cw}" height="12" rx="3.5" fill="${c.accentSoft}" stroke="${c.accent}" stroke-opacity="0.4" stroke-width="0.7"/>`;
      inner += `<text x="${r(chipX + cw / 2)}" y="${r(chipY + 8.5)}" text-anchor="middle" font-size="7.2" ${MONO} fill="${c.accent}">${esc(label)}</text>`;
      chipX = r(chipX + cw + 4);
    }
    nextY += 13;
  }

  const whyAvailH = Math.max(0, 405 - nextY);
  const whyMaxLines = Math.min(3, Math.max(1, Math.floor((whyAvailH + 6) / 9.2)));
  if (view.trace.why && whyMaxLines > 0) {
    const whyLines = wrapText(view.trace.why, 64, whyMaxLines);
    whyLines.forEach((line, i) => {
      const ly = r(nextY + i * 9.2);
      if (ly <= 405) {
        inner += `<text x="442" y="${ly}" font-size="7.4" fill="${c.muted}">${esc(line)}</text>`;
      }
    });
  }

  out += `<g${opAttr}>${inner}</g>`;
  return out;
}

function renderBanner(banner: RagBannerView, c: Theme): string {
  const text = truncate(banner.text, 92);
  const fill = toneColor(banner.tone, c);
  const bw = clamp(Math.round(text.length * 6.1 + 26), 180, 696);
  const bx = r((W - bw) / 2);
  return (
    `<rect x="${bx}" y="3" width="${bw}" height="19" rx="9.5" fill="${fill}"/>` +
    `<text x="${W / 2}" y="15.5" text-anchor="middle" font-size="10.4" font-weight="600" fill="#fff">${esc(text)}</text>`
  );
}

/** Pure SVG renderer for `RagSceneView` within `viewBox="0 0 720 420"`. */
export function renderRag(view: RagSceneView, theme: Theme): string {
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

  let out = "";
  out += wrapZone("sources", view.focus, renderSources(view, c));
  out += wrapZone("space", view.focus, renderVectorSpace(view, c));
  out += wrapZone("ranking", view.focus, renderRanking(view, c));
  out += wrapZone("context", view.focus, renderPromptContext(view, c));
  out += wrapZone("answer", view.focus, renderAnswer(view, c));

  if (view.banner && view.revealT >= view.banner.revealAtS) {
    out += renderBanner(view.banner, c);
  }

  return out;
}
