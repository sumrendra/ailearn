/**
 * Pure SVG renderer for the "How systems scale" diagram (`viewBox="0 0 720 420"`).
 * Renders Users → (Load balancer) → App tier → (Cache) → Database shards/replicas,
 * plus optional Queue + Workers, live request/job dots, bottleneck tags, and event banners.
 */
import type { Theme } from "../types.ts";
import type { ComponentKind, ComponentView, ScalingState, ScalingView } from "./scaling.ts";

const W = 720;
const H = 420;
const Y_MIN = 44;
const Y_MAX = 396;
const Y_MID = (Y_MIN + Y_MAX) / 2;
const Y_DB_Q_MAX = 330;
const Y_Q_TOP = 350;
const Q_HEIGHT = 54;
const MONO = 'font-family="ui-monospace,SFMono-Regular,Menlo,monospace"';

type HighlightZone = Exclude<ScalingState["highlight"], null>;
type Zone = HighlightZone | "users";

interface BoxLayout {
  comp: ComponentView;
  zone: Zone;
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
  rx: number;
  col: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const r = (n: number): number => Math.round(n * 10) / 10;

function esc(value: unknown): string {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function zoneOf(kind: ComponentKind): Zone {
  if (kind === "users") return "users";
  if (kind === "lb") return "lb";
  if (kind === "app") return "app";
  if (kind === "cache") return "cache";
  if (kind === "queue" || kind === "workers") return "queue";
  return "db";
}

function groupOf(kind: ComponentKind): string {
  return kind.startsWith("db") ? "db" : kind;
}

function utilColor(util: number, c: Theme): string {
  if (util > 1) return c.bad;
  if (util >= 0.7) return c.warn;
  return c.ok;
}

function makeBox(comp: ComponentView, x: number, y: number, w: number, h: number, rx: number, col = 0): BoxLayout {
  return {
    comp,
    zone: zoneOf(comp.kind),
    x: r(x),
    y: r(y),
    w: r(w),
    h: r(h),
    cx: r(x + w / 2),
    cy: r(y + h / 2),
    rx,
    col,
  };
}

function dbShortLabel(comp: ComponentView): string {
  if (comp.kind === "db-primary") return "Primary";
  const match = /-r(\d+)$/.exec(comp.id);
  const idx = match ? Number(match[1]) + 1 : 1;
  return `Replica ${idx}`;
}

function computeLayout(view: ScalingView): {
  boxes: BoxLayout[];
  shardRows: Array<{ shard: number; label: string; labelY: number }>;
  appCount: number;
} {
  const boxes: BoxLayout[] = [];
  const users = view.components.find((c) => c.kind === "users");
  const lb = view.components.find((c) => c.kind === "lb");
  const apps = view.components.filter((c) => c.kind === "app");
  const cache = view.components.find((c) => c.kind === "cache");
  const dbs = view.components.filter((c) => c.kind === "db-primary" || c.kind === "db-replica");
  const queue = view.components.find((c) => c.kind === "queue");
  const workers = view.components.find((c) => c.kind === "workers");

  if (users) {
    boxes.push(makeBox(users, 12, Y_MID - 34, 80, 68, 9));
  }
  if (lb) {
    boxes.push(makeBox(lb, 116, Y_MID - 39, 70, 78, 9));
  }

  const appCount = apps.length;
  if (appCount > 0) {
    const slot = (Y_MAX - Y_MIN) / appCount;
    const h = Math.min(72, Math.max(28, slot - Math.max(9, slot * 0.18)));
    const rx = appCount >= 7 ? 7 : 9;
    apps.forEach((comp, i) => {
      const y = Y_MIN + i * slot + (slot - h) / 2;
      boxes.push(makeBox(comp, 210, y, 110, h, rx));
    });
  }

  if (cache) {
    boxes.push(makeBox(cache, 344, Y_MID - 39, 90, 78, 9));
  }

  const shardRows: Array<{ shard: number; label: string; labelY: number }> = [];
  const hasQueue = Boolean(queue || workers);
  if (dbs.length > 0) {
    const byShard = new Map<number, ComponentView[]>();
    for (const comp of dbs) {
      const sh = comp.shard ?? 0;
      const list = byShard.get(sh);
      if (list) list.push(comp);
      else byShard.set(sh, [comp]);
    }
    const shardNums = [...byShard.keys()].sort((a, b) => a - b);
    const shards = shardNums.length;
    const dbBot = hasQueue ? Y_DB_Q_MAX : Y_MAX;
    const slot = (dbBot - Y_MIN) / shards;
    const hdrH = 14;
    const boxH = shards === 1 ? 74 : Math.min(70, Math.max(40, slot - hdrH - 4));

    shardNums.forEach((sh, rowIdx) => {
      const rowComps = byShard.get(sh) ?? [];
      rowComps.sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === "db-primary" ? -1 : 1;
        return a.id.localeCompare(b.id);
      });
      const cols = rowComps.length;
      const gap = cols >= 3 ? 4 : 8;
      const boxW = cols === 1 ? 136 : (250 - (cols - 1) * gap) / cols;
      const rx = cols >= 4 || shards >= 4 ? 6 : 9;

      const slotTop = Y_MIN + rowIdx * slot;
      const blockH = shards === 1 ? boxH : hdrH + boxH;
      const blockTop = slotTop + (slot - blockH) / 2;
      const boxY = shards === 1 ? blockTop : blockTop + hdrH;
      const labelY = r(boxY - 5);
      shardRows.push({
        shard: sh,
        label: shards > 1 ? `Shard ${sh + 1}` : "Database",
        labelY,
      });

      rowComps.forEach((comp, col) => {
        const bx = 458 + col * (boxW + gap);
        boxes.push(makeBox(comp, bx, boxY, boxW, boxH, rx, col));
      });
    });
  }

  if (queue) {
    boxes.push(makeBox(queue, 344, Y_Q_TOP, 166, Q_HEIGHT, 9));
  }
  if (workers) {
    boxes.push(makeBox(workers, 542, Y_Q_TOP, 166, Q_HEIGHT, 9));
  }

  return { boxes, shardRows, appCount };
}

function renderLinks(
  boxes: ReadonlyArray<BoxLayout>,
  highlight: HighlightZone | null,
  c: Theme,
): string {
  const users = boxes.find((b) => b.comp.kind === "users");
  const lb = boxes.find((b) => b.comp.kind === "lb");
  const apps = boxes.filter((b) => b.comp.kind === "app");
  const cache = boxes.find((b) => b.comp.kind === "cache");
  const dbs = boxes.filter((b) => b.zone === "db");
  const singleShard = dbs.filter((b) => b.comp.kind === "db-primary").length === 1;
  const queue = boxes.find((b) => b.comp.kind === "queue");
  const workers = boxes.find((b) => b.comp.kind === "workers");

  const pairs: Array<[BoxLayout, BoxLayout]> = [];
  if (users) {
    if (lb) pairs.push([users, lb]);
    else for (const app of apps) pairs.push([users, app]);
  }
  if (lb) {
    for (const app of apps) pairs.push([lb, app]);
  }
  for (const app of apps) {
    if (cache) pairs.push([app, cache]);
    else for (const db of dbs) pairs.push([app, db]);
  }
  if (cache) {
    for (const db of dbs) pairs.push([cache, db]);
  }
  if (queue) {
    for (const app of apps) pairs.push([app, queue]);
    if (workers) pairs.push([queue, workers]);
  }

  const dense = pairs.length > 20;
  const sw = dense ? 1 : 1.3;
  const baseOp = dense ? 0.42 : 0.78;
  let out = "";

  for (const [from, to] of pairs) {
    const ax = r(from.x + from.w);
    const ay = from.cy;
    const bx = to.x;
    const by = to.cy;
    const op = highlight ? (from.zone === highlight && to.zone === highlight ? 0.85 : 0.22) : baseOp;
    let d: string;
    if (singleShard && to.zone === "db" && to.col > 0 && Math.abs(ay - by) < 10) {
      const arch = (to.col % 2 === 1 ? -1 : 1) * 24;
      const cy = r(clamp(by + arch, Y_MIN + 2, Y_MAX - 2));
      d = `M${ax} ${ay} C ${r(ax + 30)} ${r(clamp(ay + arch, Y_MIN + 2, Y_MAX - 2))}, ${r(bx - 20)} ${cy}, ${bx} ${by}`;
    } else {
      const mx = r((ax + bx) / 2);
      d = `M${ax} ${ay} C ${mx} ${ay}, ${mx} ${by}, ${bx} ${by}`;
    }
    out += `<path d="${d}" fill="none" stroke="${c.line}" stroke-width="${sw}" stroke-opacity="${op}"/>`;
  }
  return out;
}

function renderBar(
  x: number,
  y: number,
  w: number,
  h: number,
  ratio: number,
  color: string,
  c: Theme,
): string {
  const rx = r(h / 2);
  const fillW = r(w * clamp(ratio, 0, 1));
  let s = `<rect x="${r(x)}" y="${r(y)}" width="${r(w)}" height="${r(h)}" rx="${rx}" fill="${c.lane}"/>`;
  if (fillW > 0) {
    s += `<rect x="${r(x)}" y="${r(y)}" width="${fillW}" height="${r(h)}" rx="${rx}" fill="${color}"/>`;
  }
  return s;
}

function renderUtilRow(
  x: number,
  y: number,
  barW: number,
  barH: number,
  util: number,
  pctX: number,
  pctY: number,
  pctFs: number,
  c: Theme,
): string {
  const barCol = utilColor(util, c);
  const pct = `${Math.round(util * 100)}%`;
  const pctCol = util >= 0.7 ? barCol : c.muted;
  return (
    renderBar(x, y, barW, barH, util, barCol, c) +
    `<text x="${r(pctX)}" y="${r(pctY)}" text-anchor="end" font-size="${pctFs}" ${MONO} fill="${pctCol}">${esc(pct)}</text>`
  );
}

function renderBox(
  box: BoxLayout,
  view: ScalingView,
  isBottleneckOutline: boolean,
  highlight: HighlightZone | null,
  c: Theme,
): string {
  const { comp, x, y, w, h, cx, cy, rx } = box;
  const zoneOp = highlight && box.zone !== highlight ? 0.3 : 1;
  const down = !comp.up;
  const op = down ? zoneOp * 0.65 : zoneOp;
  const stroke = isBottleneckOutline
    ? comp.util >= 1
      ? c.bad
      : c.warn
    : down
      ? c.muted
      : c.line;
  const strokeWidth = isBottleneckOutline ? 2 : 1.3;
  const dash = down ? ' stroke-dasharray="4 3"' : "";
  const opAttr = op < 1 ? ` opacity="${r(op)}"` : "";

  let inner = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${c.surface}" stroke="${stroke}" stroke-width="${strokeWidth}"${dash}/>`;

  if (comp.kind === "users") {
    const df = comp.detail.length > 9 ? 9.5 : 10.5;
    inner += `<text x="${cx}" y="${r(y + 28)}" text-anchor="middle" font-size="13" font-weight="600" fill="${c.ink}">${esc(comp.label)}</text>`;
    if (comp.detail) {
      inner += `<text x="${cx}" y="${r(y + 48)}" text-anchor="middle" font-size="${df}" ${MONO} fill="${c.muted}">${esc(comp.detail)}</text>`;
    }
  } else if (comp.kind === "lb") {
    const barCol = utilColor(comp.util, c);
    const pct = `${Math.round(comp.util * 100)}%`;
    inner += `<title>${esc(comp.label)}</title>`;
    inner += `<text x="${cx}" y="${r(y + 20)}" text-anchor="middle" font-size="11.5" font-weight="600" fill="${c.ink}">Load</text>`;
    inner += `<text x="${cx}" y="${r(y + 33)}" text-anchor="middle" font-size="11.5" font-weight="600" fill="${c.ink}">balancer</text>`;
    inner += renderBar(x + 8, y + 45, w - 16, 4, comp.util, barCol, c);
    inner += `<text x="${cx}" y="${r(y + 64)}" text-anchor="middle" font-size="9.5" ${MONO} fill="${comp.util >= 0.7 ? barCol : c.muted}">${esc(pct)}</text>`;
  } else if (comp.kind === "app") {
    if (down) {
      if (h < 46) {
        inner += `<text x="${r(x + 8)}" y="${r(cy + 4)}" font-size="11" font-weight="600" fill="${c.muted}">${esc(comp.label)}</text>`;
        inner += `<text x="${r(x + w - 8)}" y="${r(cy + 3.5)}" text-anchor="end" font-size="10" font-weight="600" ${MONO} fill="${c.bad}">✕ down</text>`;
      } else {
        inner += `<text x="${r(x + 10)}" y="${r(y + 20)}" font-size="12.5" font-weight="600" fill="${c.muted}">${esc(comp.label)}</text>`;
        inner += `<text x="${r(x + 10)}" y="${r(y + h - 14)}" font-size="10.5" font-weight="600" ${MONO} fill="${c.bad}">✕ down</text>`;
      }
    } else {
      const compact = h < 48;
      const pad = compact ? 8 : 10;
      const titleFs = compact ? (h < 38 ? 11 : 11.5) : 12.5;
      const titleY = compact ? y + h * 0.37 : y + 20;
      const pct = `${Math.round(comp.util * 100)}%`;
      const pctFs = compact ? 9.5 : 10;
      const barH = compact ? 4 : 5;
      const barY = compact ? y + h - 11 : y + h - 16;
      const pctY = compact ? y + h - 7 : y + h - 11;
      const pctSlot = Math.max(compact ? 32 : 34, pct.length * 6 + 8);
      const barW = Math.max(12, w - pad * 2 - pctSlot);

      inner += `<text x="${r(x + pad)}" y="${r(titleY)}" font-size="${titleFs}" font-weight="600" fill="${c.ink}">${esc(comp.label)}</text>`;
      if (comp.detail) {
        inner += `<text x="${r(x + w - pad)}" y="${r(titleY)}" text-anchor="end" font-size="${compact ? 9 : 10}" ${MONO} fill="${c.muted}">${esc(comp.detail)}</text>`;
      }
      inner += renderUtilRow(x + pad, barY, barW, barH, comp.util, x + w - pad, pctY, pctFs, c);
    }
  } else if (comp.kind === "cache") {
    const pct = `${Math.round(comp.util * 100)}%`;
    const barW = Math.max(12, Math.min(42, w - 20 - pct.length * 6 - 6));
    inner += `<text x="${r(x + 10)}" y="${r(y + 21)}" font-size="13" font-weight="600" fill="${c.ink}">${esc(comp.label)}</text>`;
    if (comp.detail) {
      inner += `<text x="${r(x + 10)}" y="${r(y + 38)}" font-size="10.5" ${MONO} fill="${c.muted}">${esc(comp.detail)}</text>`;
    }
    inner += renderUtilRow(x + 10, y + 53, barW, 4.5, comp.util, x + w - 10, y + 58, 10, c);
  } else if (comp.kind === "db-primary" || comp.kind === "db-replica") {
    const narrow = w < 70;
    const compactH = h < 60;
    const pad = narrow ? 5 : 8;
    const titleFs = narrow ? 9.5 : w < 100 ? 11 : 12.5;
    const titleY = y + (compactH ? 14 : 18);
    const title = dbShortLabel(comp);
    const pct = `${Math.round(comp.util * 100)}%`;
    const pctFs = narrow ? (pct.length > 4 ? 7.5 : 8.5) : 10;
    const pctSlot = narrow ? (pct.length > 4 ? 26 : 23) : 34;
    const barH = compactH ? 4 : 5;
    const barY = y + h - (compactH ? 12 : 15);
    const pctY = barY + (compactH ? 4.5 : 5.5);
    const barW = Math.max(12, w - 2 * pad - pctSlot - 3);

    inner += `<title>${esc(comp.label)}</title>`;
    inner += `<text x="${r(x + pad)}" y="${r(titleY)}" font-size="${titleFs}" font-weight="600" fill="${c.ink}">${esc(title)}</text>`;
    if (comp.detail) {
      const df = narrow ? (comp.detail.length > 9 ? 7.5 : 8) : w < 100 ? 9 : 10;
      const detailY = y + (compactH ? 26 : 34);
      inner += `<text x="${r(x + pad)}" y="${r(detailY)}" font-size="${df}" ${MONO} fill="${c.muted}">${esc(comp.detail)}</text>`;
    }
    inner += renderUtilRow(x + pad, barY, barW, barH, comp.util, x + w - pad, pctY, pctFs, c);
  } else if (comp.kind === "queue") {
    const ratio = view.metrics.queueBacklog / 1000;
    const barCol = utilColor(ratio, c);
    inner += `<text x="${r(x + 10)}" y="${r(y + 20)}" font-size="12.5" font-weight="600" fill="${c.ink}">${esc(comp.label)}</text>`;
    if (comp.detail) {
      inner += `<text x="${r(x + w - 10)}" y="${r(y + 20)}" text-anchor="end" font-size="10" ${MONO} fill="${ratio >= 0.7 ? barCol : c.muted}">${esc(comp.detail)}</text>`;
    }
    inner += renderBar(x + 10, y + 32, w - 20, 5, ratio, barCol, c);
  } else if (comp.kind === "workers") {
    const pct = `${Math.round(comp.util * 100)}%`;
    inner += `<text x="${r(x + 10)}" y="${r(y + 20)}" font-size="12.5" font-weight="600" fill="${c.ink}">${esc(comp.label)}</text>`;
    if (comp.detail) {
      inner += `<text x="${r(x + w - 10)}" y="${r(y + 20)}" text-anchor="end" font-size="10" ${MONO} fill="${c.muted}">${esc(comp.detail)}</text>`;
    }
    const barW = Math.max(12, Math.min(w - 58, w - 20 - pct.length * 6 - 8));
    inner += renderUtilRow(x + 10, y + 32, barW, 5, comp.util, x + w - 10, y + 38, 10, c);
  }

  return `<g${opAttr}>${inner}</g>`;
}

function renderBottleneckTag(
  box: BoxLayout,
  appCount: number,
  apps: ReadonlyArray<BoxLayout>,
  shardRow: { shard: number; label: string; labelY: number } | undefined,
  c: Theme,
): string {
  const col = box.comp.util >= 1 ? c.bad : c.warn;
  const tagW = 56;
  let tagH = 13;
  let tagX = clamp(box.cx - tagW / 2, 4, W - tagW - 4);
  let tagY = box.y - tagH - 3;

  if (box.zone === "app" && appCount >= 7 && apps.indexOf(box) > 0) {
    tagH = 11;
    tagX = box.x + box.w - tagW - 4;
    tagY = box.y - 6.5;
  } else if (box.zone === "db" && shardRow) {
    const labelEndX = 458 + shardRow.label.length * 5.8 + 8;
    tagX = clamp(Math.max(box.cx - tagW / 2, labelEndX), 4, W - tagW - 4);
    tagY = shardRow.labelY - 9.5;
  }

  tagX = r(tagX);
  tagY = r(clamp(tagY, 28, H - tagH - 2));
  const textY = r(tagY + (tagH < 13 ? 8.2 : 9.5));
  return `<g><rect x="${tagX}" y="${tagY}" width="${tagW}" height="${tagH}" rx="4" fill="${c.surface}" stroke="${col}" stroke-width="1.2"/><text x="${r(tagX + tagW / 2)}" y="${textY}" text-anchor="middle" font-size="${tagH < 13 ? 8 : 8.5}" font-weight="600" ${MONO} fill="${col}">bottleneck</text></g>`;
}

function renderDots(
  view: ScalingView,
  boxById: ReadonlyMap<string, BoxLayout>,
  highlight: HighlightZone | null,
  c: Theme,
): string {
  let out = "";
  for (const dot of view.dots) {
    if (dot.route.length === 0) continue;
    if (!dot.route.every((id) => boxById.has(id))) continue;
    const p = clamp(dot.pos, 0, dot.route.length - 1);
    const i0 = Math.floor(p);
    const i1 = Math.min(dot.route.length - 1, Math.ceil(p));
    const frac = p - i0;
    const b0 = boxById.get(dot.route[i0]);
    const b1 = boxById.get(dot.route[i1]);
    if (!b0 || !b1) continue;
    const cx = r(b0.cx + (b1.cx - b0.cx) * frac);
    const cy = r(b0.cy + (b1.cy - b0.cy) * frac);

    const op =
      highlight && !dot.route.some((id) => boxById.get(id)?.zone === highlight) ? 0.3 : 1;

    if (dot.kind === "error") {
      const opAttr = op < 1 ? ` opacity="${op}"` : "";
      out += `<g${opAttr}><circle cx="${cx}" cy="${cy}" r="5.5" fill="${c.bad}" stroke="${c.surface}" stroke-width="1"/><text x="${cx}" y="${r(cy + 2.7)}" text-anchor="middle" font-size="7.5" font-weight="700" fill="#fff">✕</text></g>`;
    } else {
      const col = dot.kind === "write" ? c.accent2 : dot.kind === "job" ? c.ok : c.accent;
      const opAttr = op < 1 ? ` opacity="${op}"` : "";
      out += `<circle cx="${cx}" cy="${cy}" r="4" fill="${col}" stroke="${c.surface}" stroke-width="1"${opAttr}/>`;
    }
  }
  return out;
}

/** Render a ScalingView snapshot into SVG inner markup for viewBox "0 0 720 420". */
export function renderScaling(view: ScalingView, theme: Theme): string {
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

  const highlight = view.state.highlight ?? null;
  const { boxes, shardRows, appCount } = computeLayout(view);
  const boxById = new Map<string, BoxLayout>();
  for (const b of boxes) boxById.set(b.comp.id, b);

  const bottleneckGroup = view.metrics.bottleneck;
  let busiestBox: BoxLayout | null = null;
  if (bottleneckGroup) {
    for (const b of boxes) {
      if (b.comp.up && groupOf(b.comp.kind) === bottleneckGroup && b.comp.util >= 0.7) {
        if (!busiestBox || b.comp.util > busiestBox.comp.util) busiestBox = b;
      }
    }
  }

  let out = "";
  out += renderLinks(boxes, highlight, c);

  if (shardRows.length > 0) {
    const dbOp = highlight && highlight !== "db" ? ' opacity="0.3"' : "";
    for (const row of shardRows) {
      out += `<text x="458" y="${row.labelY}" font-size="9.5" ${MONO} fill="${c.muted}"${dbOp}>${esc(row.label)}</text>`;
    }
  }

  const apps = boxes.filter((b) => b.comp.kind === "app");
  for (const box of boxes) {
    const isGroupOutline =
      bottleneckGroup !== null &&
      box.comp.up &&
      groupOf(box.comp.kind) === bottleneckGroup &&
      box.comp.util >= 0.7;
    out += renderBox(box, view, isGroupOutline, highlight, c);
  }

  if (busiestBox) {
    const shardIdx = busiestBox.comp.shard ?? 0;
    const shardRow =
      busiestBox.zone === "db"
        ? shardRows.find((sr) => sr.shard === shardIdx)
        : undefined;
    out += renderBottleneckTag(busiestBox, appCount, apps, shardRow, c);
  }

  out += renderDots(view, boxById, highlight, c);

  if (view.banner) {
    const bw = Math.min(680, Math.max(220, Math.round(view.banner.length * 6.8 + 32)));
    const bx = r((W - bw) / 2);
    out += `<rect x="${bx}" y="4" width="${bw}" height="22" rx="11" fill="${c.accent}"/><text x="${W / 2}" y="19" text-anchor="middle" font-size="11.5" font-weight="600" fill="#fff">${esc(view.banner)}</text>`;
  }

  return out;
}
