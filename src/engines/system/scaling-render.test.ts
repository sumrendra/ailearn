import assert from "node:assert/strict";
import test from "node:test";
import type { Theme } from "../types.ts";
import { ScalingEngine } from "./scaling.ts";
import { renderScaling } from "./scaling-render.ts";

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

function run(engine: ScalingEngine, seconds: number, dt = 1 / 60): void {
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) {
    engine.update(dt);
  }
}

test("1. default state contains Users, App 1, Database/Primary, and no Load balancer", () => {
  const engine = new ScalingEngine();
  run(engine, 2);
  const svg = renderScaling(engine.view(), THEME);

  assert.equal(svg.includes("Users"), true);
  assert.equal(svg.includes("App 1"), true);
  assert.equal(svg.includes("Database") || svg.includes("Primary"), true);
  assert.equal(svg.includes("Load balancer"), false);
  assert.doesNotMatch(svg, /NaN|undefined/);
});

test("2. {appServers: 4} contains Load balancer and four app boxes", () => {
  const engine = new ScalingEngine();
  engine.setState({ appServers: 4 });
  run(engine, 2);
  const svg = renderScaling(engine.view(), THEME);

  assert.equal(svg.includes("Load balancer"), true);
  for (let i = 1; i <= 4; i++) {
    assert.equal(svg.includes(`>App ${i}<`), true, `expected App ${i} in SVG`);
  }
  assert.equal(svg.includes(">App 5<"), false);
});

test("3. extreme config stays strictly within viewBox 0 0 720 420 and component boxes do not overlap", () => {
  const engine = new ScalingEngine();
  engine.setState({
    rps: 3000,
    appServers: 8,
    cache: true,
    replicas: 3,
    shards: 4,
    slowWork: true,
    queue: true,
    workers: 8,
  });
  run(engine, 5);
  const svg = renderScaling(engine.view(), THEME);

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

  const rects: Array<{ x: number; y: number; w: number; h: number }> = [];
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
    if (w >= 50 && h >= 30) {
      rects.push({ x, y, w, h });
    }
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

  // Verify no two component boxes overlap (30 boxes: users, lb, 8 apps, cache, 16 db, queue, workers).
  assert.equal(rects.length, 29, `expected 29 component boxes, got ${rects.length}`);
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i];
      const b = rects[j];
      const overlap =
        a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
      assert.equal(overlap, false, `boxes ${i} and ${j} overlap: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
    }
  }
});

test("4. overloaded database ({rps: 600, appServers: 4} after 5s) shows bottleneck tag and uses theme.bad", () => {
  const engine = new ScalingEngine();
  engine.setState({ rps: 600, appServers: 4 });
  run(engine, 5);
  const view = engine.view();
  const svg = renderScaling(view, THEME);

  assert.equal(view.metrics.bottleneck, "db");
  assert.equal(svg.includes(">bottleneck<"), true);
  assert.equal(svg.includes(THEME.bad), true);
  assert.equal(svg.includes("132%"), true);
});

test("5. killApp: 1 after 2s shows ✕ down and banner text", () => {
  const engine = new ScalingEngine();
  engine.setState({ rps: 600, appServers: 4, killApp: 1 });
  run(engine, 2);
  const view = engine.view();
  const svg = renderScaling(view, THEME);

  assert.ok(view.banner, "expected active banner after crash");
  assert.equal(svg.includes("✕ down"), true);
  assert.equal(svg.includes(view.banner), true);
  assert.match(svg, /stroke-dasharray="4 3"/);
});

test("6. purity: calling renderScaling twice on the same view returns identical strings", () => {
  const engine = new ScalingEngine();
  engine.setState({
    rps: 900,
    writeRatio: 0.2,
    appServers: 4,
    cache: true,
    replicas: 2,
    slowWork: true,
    queue: true,
    workers: 2,
  });
  run(engine, 3);
  const view = engine.view();
  const snapshot = JSON.stringify(view);

  const first = renderScaling(view, THEME);
  const second = renderScaling(view, THEME);

  assert.equal(first, second);
  assert.equal(JSON.stringify(view), snapshot);
  assert.equal(engine.render(THEME), first);
});

test("7. text escaping: theme colours containing quotes and special characters do not break markup", () => {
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

  const engine = new ScalingEngine();
  engine.setState({
    rps: 900,
    writeRatio: 0.2,
    appServers: 4,
    cache: true,
    replicas: 1,
    slowWork: true,
    queue: true,
    workers: 2,
    killApp: 1,
  });
  run(engine, 2);
  const view = engine.view();
  const escapedView = {
    ...view,
    banner: 'Alert <script>"bad"&more</script>',
    components: view.components.map((comp) =>
      comp.id === "users" ? { ...comp, detail: '100"<&>' } : comp,
    ),
  };

  const svg = renderScaling(escapedView, evilTheme);

  assert.equal(svg.includes('injected="true"'), false);
  assert.equal(svg.includes('onload="alert(1)"'), false);
  assert.equal(svg.includes('data-evil="1"'), false);
  assert.equal(svg.includes("&quot;"), true);
  assert.equal(svg.includes("<script>"), false);
  assert.equal(svg.includes("&lt;script&gt;&quot;bad&quot;&amp;more&lt;/script&gt;"), true);

  // Every XML tag in the SVG must parse cleanly into valid name="value" attributes.
  for (const [tag] of svg.matchAll(/<[^>]+>/g)) {
    if (tag.startsWith("</")) continue;
    const body = tag.replace(/^<[a-zA-Z][\w:-]*/, "").replace(/\/?>$/, "").trim();
    if (!body) continue;
    assert.match(
      body,
      /^(?:[a-zA-Z_:][\w:.-]*="[^"<]*"(?:\s+|$))+$/,
      `malformed attributes in tag: ${tag}`,
    );
  }
});

test("highlight dims non-selected zones and skips dots with unknown route ids", () => {
  const engine = new ScalingEngine();
  engine.setState({
    rps: 600,
    writeRatio: 0.2,
    appServers: 2,
    cache: true,
    slowWork: true,
    queue: true,
    workers: 2,
    highlight: "queue",
  });
  run(engine, 2);
  const view = engine.view();
  const modifiedView = {
    ...view,
    dots: [
      ...view.dots,
      { route: ["users", "missing-node", "db-0-p"], pos: 0.5, kind: "read" as const },
    ],
  };

  const svg = renderScaling(modifiedView, THEME);
  assert.equal(svg.includes('opacity="0.3"'), true);
  assert.equal(svg.includes(">Queue<"), true);
  assert.equal(svg.includes(">Workers<"), true);
  assert.doesNotMatch(svg, /NaN|undefined/);
});
