/**
 * "Zones and regions" Explain diagram (`viewBox="0 0 720 420"`): a cloud region with its zones, subnets, servers and
 * database, or two regions, and under it demand against capacity. A simple minute-by-minute model: traffic that the
 * running servers can't take fails, new servers need time to be noticed and to start, and a database failover stops
 * writes for a minute.
 */
import type { Engine, EngineOptions, Theme } from "../types.ts";
import { MONO, clamp, esc, r, safeTheme } from "../sequence.ts";

export interface ZonesSceneState {
  view: "region" | "two-regions";
  /** Zones in use, and servers in each. */
  zones: number;
  perZone: number;
  rps: number;
  event: "none" | "zone" | "rush" | "region";
  /** Autoscaling: add servers to get back to this utilisation (0 = off). */
  target: number;
  /** rush: servers added ahead of time, by the clock. */
  scheduled: boolean;
  /** two-regions: how the second region runs. */
  standby: "warm" | "active";
  /** Show the network labels and no chart. */
  layout: boolean;
  speed: number;
}

const DEFAULTS: ZonesSceneState = {
  view: "region", zones: 2, perZone: 3, rps: 840, event: "none", target: 0, scheduled: false, standby: "warm", layout: false, speed: 1,
};

export const SERVER_RPS = 200;
const WRITE_SHARE = 0.1;
const EVENT_AT = 2;
/** Minutes until the metric shows it, and until a new server takes traffic. */
const NOTICE_MIN = 1;
const BOOT_MIN = 2;
const DB_FAILOVER_MIN = 1;
const ZONE_NAMES = ["A", "B", "C"];
/** Samples per simulated minute. */
const RES = 12;

interface Point {
  demand: number;
  capacity: number;
  /** Share of requests that fail, 0–1. */
  failed: number;
  /** Running servers per zone (or per region). */
  servers: number[];
  booting: number;
  dbDown: boolean;
  serving: number[];
}

export function simulateZones(s: ZonesSceneState): { points: Point[]; minutes: number } {
  const minutes = s.event === "region" ? 12 : 10;
  const points: Point[] = [];
  const booting: Array<{ at: number; zone: number }> = [];
  const zones = s.view === "two-regions" ? 2 : s.zones;
  const servers = s.view === "two-regions" ? [s.perZone, s.standby === "active" ? s.perZone : 1] : Array<number>(zones).fill(s.perZone);
  let seenOver: number | null = null;
  let lastScale = -99;
  const standbyFull = s.perZone;
  for (let i = 0; i <= minutes * RES; i++) {
    const t = i / RES;
    const hit = t >= EVENT_AT;
    const since = t - EVENT_AT;
    const rush = s.event === "rush" ? clamp(since / 1.5, 0, 1) : 0;
    const demand = s.rps * (1 + 2 * rush);
    if (s.event === "rush" && s.scheduled && i === Math.round((EVENT_AT - 1) * RES)) {
      const want = Math.ceil((s.rps * 3) / SERVER_RPS / 0.7);
      for (let k = servers.reduce((a, b) => a + b, 0), z = 0; k < want; k++, z++) servers[z % zones]++;
    }
    const dead = (z: number) => hit && ((s.event === "zone" && z === 0) || (s.event === "region" && z === 0));
    for (let k = booting.length - 1; k >= 0; k--) if (booting[k].at <= t) servers[booting.splice(k, 1)[0].zone]++;
    // a second region takes over: someone or something decides, promotes the database, moves DNS, and adds servers
    let serving = servers.map((_, z) => !dead(z));
    if (s.view === "two-regions") {
      const moved = s.standby === "active" ? since >= 1 : since >= 3;
      serving = hit && s.event === "region" ? [false, moved || s.standby === "active"] : [true, s.standby === "active"];
      if (s.standby === "warm" && hit && s.event === "region" && since >= 3) {
        const steps = Math.floor((since - 3) / 1) + 1;
        servers[1] = Math.min(standbyFull, 1 + steps * 2);
      }
    }
    const alive = servers.map((n, z) => (serving[z] && !dead(z) ? n : 0));
    const capacity = alive.reduce((a, b) => a + b, 0) * SERVER_RPS;
    const dbDown = (s.event === "zone" && hit && since < DB_FAILOVER_MIN) || (s.event === "region" && hit && (!serving[1] || since < DB_FAILOVER_MIN));
    // until DNS stops sending them there, half the users still go to the dark region
    const lostHalf = s.event === "region" && s.standby === "active" && hit && since < 1 ? 0.5 : 0;
    const over = demand > 0 ? clamp((demand - capacity) / demand, 0, 1) : 0;
    const failed = capacity === 0 ? 1 : 1 - (1 - Math.max(over, lostHalf)) * (1 - (dbDown ? WRITE_SHARE : 0));
    points.push({ demand, capacity, failed, servers: [...servers], booting: booting.length, dbDown, serving: serving.map(Number) });
    // autoscaling looks at the last minute, then starts servers, which need time to boot
    if (s.target > 0 && s.view === "region") {
      const util = capacity > 0 ? demand / capacity : 2;
      if (util > s.target * 1.02) seenOver ??= t;
      else seenOver = null;
      if (seenOver !== null && t - seenOver >= NOTICE_MIN && t - lastScale >= NOTICE_MIN) {
        const have = alive.reduce((a, b) => a + b, 0) + booting.length;
        const want = Math.min(24, Math.ceil(demand / SERVER_RPS / s.target));
        const live = alive.map((_, z) => z).filter((z) => !dead(z));
        for (let k = have; k < want; k++) booting.push({ at: t + BOOT_MIN, zone: live[k % live.length] });
        if (want > have) lastScale = t;
      }
    }
  }
  return { points, minutes };
}

export interface ZonesMetrics {
  t: number;
  failed: number;
  demand: number;
  capacity: number;
  busy: number;
  layout: boolean;
}

export class ZonesScene implements Engine<ZonesSceneState> {
  readonly viewBox = "0 0 720 420";
  private readonly reduced: boolean;
  private s: ZonesSceneState = DEFAULTS;
  private points: Point[] = [];
  private minutes = 10;
  private clock = 0;

  constructor(options?: EngineOptions) {
    this.reduced = Boolean(options?.reducedMotion);
    this.setState({});
  }

  setState(state: Partial<ZonesSceneState>): void {
    this.s = { ...DEFAULTS, ...state };
    const run = simulateZones(this.s);
    this.points = run.points;
    this.minutes = run.minutes;
    this.clock = this.reduced ? 3.5 / this.s.speed : 0;
  }

  update(dt: number): void {
    if (this.reduced || !Number.isFinite(dt) || dt <= 0) return;
    this.clock += dt;
    if (this.clock >= this.minutes / this.s.speed + 2.5) this.clock = 0;
  }

  /** Simulated minutes. */
  private get t(): number {
    return Math.min(this.clock * this.s.speed, this.minutes);
  }

  private point(): Point {
    return this.points[Math.min(this.points.length - 1, Math.floor(this.t * RES))];
  }

  /** The whole run: minutes with more than 1% errors, the worst moment, and failed requests as minutes of traffic. */
  summary(): { badMinutes: number; worst: number; lost: number; maxServers: number } {
    const p = this.points;
    return {
      badMinutes: p.filter((x) => x.failed > 0.01).length / RES,
      worst: Math.max(...p.map((x) => x.failed)),
      lost: p.reduce((a, x) => a + x.failed, 0) / RES,
      maxServers: Math.max(...p.map((x) => x.servers.reduce((a, b) => a + b, 0))),
    };
  }

  metrics(): ZonesMetrics {
    const p = this.point();
    return { t: this.t, failed: p.failed, demand: p.demand, capacity: p.capacity, busy: p.capacity ? p.demand / p.capacity : 1, layout: this.s.layout };
  }

  describe(): string {
    const s = this.s;
    const n = s.zones * s.perZone;
    if (s.layout) return `A region with ${s.zones} zones. The load balancer is public; servers and databases sit in private subnets, and the database has a standby in another zone.`;
    const z = this.summary();
    const mins = z.badMinutes < 0.2 ? "Nobody notices" : `Requests fail for about ${z.badMinutes < 1.5 ? "a minute" : `${Math.round(z.badMinutes)} minutes`}, up to ${Math.round(z.worst * 100)}% of them`;
    if (s.event === "zone") return `${n} servers over ${s.zones} zones carry ${s.rps} requests a second. Zone A goes dark at ${EVENT_AT} min. ${mins}.`;
    if (s.event === "rush") return `Traffic triples from ${s.rps} to ${s.rps * 3} requests a second. ${s.scheduled ? "Servers were added before the rush." : `Autoscaling aims for ${Math.round(s.target * 100)}% busy.`} ${mins}.`;
    if (s.event === "region") return `Region 1 goes dark at ${EVENT_AT} min. ${s.standby === "warm" ? "Region 2 is a small warm standby" : "Both regions already serve traffic"}. ${mins}.`;
    return `${n} servers over ${s.zones} zones carry ${s.rps} requests a second.`;
  }

  /* ---------------- drawing ---------------- */
  render(theme: Theme): string {
    const c = safeTheme(theme);
    return (this.s.view === "region" ? this.region(c) : this.twoRegions(c)) + (this.s.layout ? "" : this.chart(c));
  }

  private tx(x: number, y: number, size: number, fill: string, str: string, extra = ""): string {
    return `<text x="${r(x)}" y="${r(y)}" font-size="${size}" fill="${fill}" ${extra}>${esc(str)}</text>`;
  }

  private chip(c: Theme, on: boolean, text: string): string {
    const w = Math.round(text.length * 5.1 + 20);
    return `<rect x="${704 - w}" y="3" width="${w}" height="18" rx="9" fill="${on ? c.bad : c.lane}"/>` + this.tx(704 - w / 2, 15.2, 9.6, on ? "#fff" : c.muted, text, 'text-anchor="middle" font-weight="600"');
  }

  private region(c: Theme): string {
    const s = this.s;
    const p = this.point();
    const hit = this.t >= EVENT_AT;
    const zoneDown = s.event === "zone" && hit;
    const full = s.layout;
    const H = full ? 374 : 212;
    let out = "";
    if (!full) {
      const text = s.event === "zone" ? (zoneDown ? "Zone A is dark" : "All healthy") : s.event === "rush" ? (hit ? "Morning rush: 3× traffic" : s.scheduled && this.t >= 1 ? "Servers added early" : "Quiet") : "All healthy";
      out += this.tx(14, 15, 9.5, c.muted, `${Math.floor(this.t)} min`, MONO) + this.chip(c, hit && s.event !== "none", text);
    }
    const y0 = full ? 14 : 26;
    out += this.box(c, 8, y0 + (full ? 150 : 84), 78, 46) + this.tx(47, y0 + (full ? 170 : 104), 10.6, c.ink, "Internet", 'text-anchor="middle" font-weight="600"') + this.tx(47, y0 + (full ? 184 : 118), 8.2, c.muted, full ? "users" : `${Math.round(p.demand)}/s`, `text-anchor="middle" ${MONO}`);
    out += `<rect x="112" y="${y0}" width="600" height="${H}" rx="12" fill="none" stroke="${c.accent}" stroke-width="1.4"/>`;
    out += this.tx(124, y0 + 15, 9.6, c.accent, full ? "Region · your private network (VPC)" : "Region", 'font-weight="600"');
    const zw = (584 - (s.zones - 1) * 10) / s.zones;
    const zy = y0 + 24;
    const zh = H - 32;
    const lbY = zy + (full ? 42 : 18);
    const lbH = full ? 58 : 26;
    const apY = lbY + lbH + (full ? 22 : 10);
    const apH = full ? 96 : 56;
    const dbY = apY + apH + (full ? 22 : 10);
    const dbH = full ? 64 : 34;
    for (let z = 0; z < s.zones; z++) {
      const x = 120 + z * (zw + 10);
      const down = zoneDown && z === 0;
      out += `<g${down ? ' opacity="0.45"' : ""}>`;
      out += `<rect x="${r(x)}" y="${zy}" width="${r(zw)}" height="${zh}" rx="9" fill="${down ? c.lane : "none"}" stroke="${down ? c.bad : c.line}" stroke-width="${down ? 2 : 1.2}" stroke-dasharray="5 4"/>`;
      out += this.tx(x + 10, zy + (full ? 17 : 12), 9.4, down ? c.bad : c.muted, `Zone ${ZONE_NAMES[z]}${down ? ": no power" : ""}`, 'font-weight="600"');
      const sub = (yy: number, h: number, label: string, fill: string) => {
        if (!full) return "";
        return `<rect x="${r(x + 8)}" y="${yy - 14}" width="${r(zw - 16)}" height="${h + 20}" rx="7" fill="${fill}" fill-opacity="0.55"/>` + this.tx(x + 14, yy - 3, 8.2, c.muted, label, MONO);
      };
      out += sub(lbY, lbH, "public subnet", c.accentSoft) + sub(apY, apH, "private subnet", c.lane) + sub(dbY, dbH, "private subnet", c.lane);
      // app servers
      const n = p.servers[z] ?? 0;
      const ax = x + 16;
      const aw = zw - 32;
      const busy = p.capacity ? p.demand / p.capacity : 1;
      const col = down ? c.muted : busy > 1 ? c.bad : busy >= 0.8 ? c.warn : c.ok;
      const per = full ? n : Math.max(6, Math.ceil(n / 2));
      const rows = Math.ceil(n / per);
      const bw = Math.min(full ? 40 : 30, (aw - 4) / per - 5);
      for (let i = 0; i < n; i++) {
        const row = Math.floor(i / per);
        const bx = ax + (i % per) * (bw + 5);
        const by = apY + (full ? 10 : rows > 1 ? 4 : 14) + row * 26;
        out += `<rect x="${r(bx)}" y="${r(by)}" width="${r(bw)}" height="${full ? 40 : 22}" rx="5" fill="${c.surface}" stroke="${col}" stroke-width="1.6"/>`;
        if (!down) out += `<rect x="${r(bx + 3)}" y="${r(by + (full ? 31 : 14))}" width="${r((bw - 6) * clamp(busy, 0, 1))}" height="5" rx="2.5" fill="${col}"/>`;
        if (full) out += this.tx(bx + bw / 2, by + 18, 8.6, c.ink, "App", 'text-anchor="middle"');
      }
      if (full) out += this.tx(ax, apY + 70, 8.8, c.muted, "autoscaling group");
      // database: primary in A, standby in B; the standby is promoted when A goes dark
      if (z < 2) {
        const role = z === 0 ? "Primary" : zoneDown ? (p.dbDown ? "Promoting…" : "New primary") : "Standby";
        const hot = z === 1 && zoneDown;
        out += this.box(c, ax, dbY, Math.min(aw, 130), dbH - (full ? 10 : 4), hot ? (p.dbDown ? c.warn : c.ok) : c.line, hot ? 1.8 : 1.3);
        out += this.tx(ax + 10, dbY + (full ? 22 : 19), 10, c.ink, `DB ${role}`, 'font-weight="600"');
        if (full) out += this.tx(ax + 10, dbY + 37, 8.6, c.muted, z === 0 ? "takes the writes" : "copied on every write");
      }
      out += "</g>";
    }
    // the load balancer spans the zones
    const lbX = 136;
    const lbW = 568 - 8;
    out += this.box(c, lbX, lbY + 4, lbW, lbH - 4, c.accent) + this.tx(lbX + lbW / 2, lbY + (full ? 30 : 19), 10.6, c.ink, full ? "Load balancer: one address, a node in every zone" : "Load balancer", 'text-anchor="middle" font-weight="600"');
    if (full) out += this.tx(lbX + lbW / 2, lbY + 45, 8.6, c.muted, "the only part the internet can reach", 'text-anchor="middle"');
    out += `<path d="M86 ${y0 + (full ? 173 : 107)} C 108 ${y0 + (full ? 173 : 107)}, 108 ${lbY + lbH / 2 + 2}, ${lbX} ${lbY + lbH / 2 + 2}" fill="none" stroke="${c.accent}" stroke-width="1.6"/>`;
    if (p.booting) out += this.tx(704, y0 + 15, 9, c.warn, `${p.booting} server${p.booting === 1 ? "" : "s"} starting…`, `text-anchor="end" ${MONO}`);
    if (full) out += this.tx(124, 404, 9.6, c.muted, "Private servers reach the internet only outwards, through a NAT gateway. Nothing outside can open a connection to them.");
    return out;
  }

  private box(c: Theme, x: number, y: number, w: number, h: number, col?: string, sw = 1.3): string {
    return `<rect x="${r(x)}" y="${r(y)}" width="${r(w)}" height="${r(h)}" rx="8" fill="${c.surface}" stroke="${col ?? c.line}" stroke-width="${sw}"/>`;
  }

  private twoRegions(c: Theme): string {
    const s = this.s;
    const p = this.point();
    const hit = this.t >= EVENT_AT && s.event === "region";
    let out = this.tx(14, 15, 9.5, c.muted, `${Math.floor(this.t)} min`, MONO) + this.chip(c, hit, hit ? "Region 1 is dark" : "All healthy");
    out += this.box(c, 8, 92, 92, 62) + this.tx(54, 114, 10.6, c.ink, "DNS", 'text-anchor="middle" font-weight="600"');
    const to = p.serving[0] && p.serving[1] ? "both regions" : p.serving[0] ? "→ region 1" : p.serving[1] ? "→ region 2" : "→ region 1";
    out += this.tx(54, 130, 8.6, c.muted, to, `text-anchor="middle" ${MONO}`) + this.tx(54, 143, 8.2, c.muted, `${Math.round(p.demand)}/s`, `text-anchor="middle" ${MONO}`);
    for (let i = 0; i < 2; i++) {
      const y = 28 + i * 108;
      const down = hit && i === 0;
      const on = p.serving[i] === 1;
      out += `<path d="M100 123 C 125 123, 115 ${y + 48}, 140 ${y + 48}" fill="none" stroke="${on ? c.accent : c.line}" stroke-width="${on ? 1.8 : 1.2}"${on ? "" : ' stroke-dasharray="4 4"'}/>`;
      out += `<g${down ? ' opacity="0.45"' : ""}><rect x="140" y="${y}" width="572" height="98" rx="11" fill="${down ? c.lane : "none"}" stroke="${down ? c.bad : on ? c.accent : c.line}" stroke-width="${down ? 2 : 1.4}"/>`;
      const role = s.standby === "active" ? "serves half the users" : i === 0 ? "serves everyone" : hit && on ? "now serves everyone" : "warm standby: one server";
      out += this.tx(154, y + 18, 10.4, c.ink, `Region ${i + 1}`, 'font-weight="650"') + this.tx(214, y + 18, 9.2, down ? c.bad : c.muted, down ? "dark" : role);
      const n = p.servers[i];
      const share = p.serving[0] && p.serving[1] ? 0.5 : 1;
      const busy = on && n ? (p.demand * share) / (n * SERVER_RPS) : 0;
      const col = down ? c.muted : busy > 1 ? c.bad : busy >= 0.8 ? c.warn : c.ok;
      for (let k = 0; k < n; k++) {
        const bx = 154 + (k % 8) * 38;
        const by = y + 32 + Math.floor(k / 8) * 28;
        out += `<rect x="${bx}" y="${by}" width="32" height="24" rx="5" fill="${c.surface}" stroke="${col}" stroke-width="1.5"/>`;
        if (!down) out += `<rect x="${bx + 3}" y="${by + 15}" width="${r(26 * clamp(busy, 0, 1))}" height="5" rx="2.5" fill="${col}"/>`;
      }
      const db = i === 0 ? "DB primary" : hit ? (on ? "DB new primary" : "DB copy") : s.standby === "active" ? "DB copy" : "DB copy";
      out += this.box(c, 500, y + 30, 196, 40) + this.tx(512, y + 47, 10.4, c.ink, db, 'font-weight="600"');
      out += this.tx(512, y + 61, 8.6, c.muted, i === 0 ? "takes every write" : hit ? "missing the last ~2 s of writes" : "about 2 s behind", MONO);
      out += "</g>";
    }
    out += `<path d="M598 ${28 + 70} V${136 + 30}" stroke="${c.accent2}" stroke-width="1.5" stroke-dasharray="4 3"/>` + this.tx(606, 112, 8.6, c.muted, "copied later", MONO);
    return out;
  }

  private chart(c: Theme): string {
    const x0 = 74;
    const w = 704 - x0;
    const top = 262;
    const base = 392;
    const t = this.t;
    const upto = Math.floor(t * RES);
    const maxY = Math.max(...this.points.map((p) => Math.max(p.demand, p.capacity))) * 1.08;
    const px = (m: number) => r(x0 + (m / this.minutes) * w);
    const py = (v: number) => r(base - (v / maxY) * (base - top));
    const bw = w / this.minutes / RES;
    let out = `<path d="M8 248 H712" stroke="${c.line}" stroke-width="1"/>`;
    this.points.forEach((p, i) => {
      if (i > upto || i >= this.points.length - 1) return;
      const okY = py(p.demand * (1 - p.failed));
      out += `<rect x="${px(i / RES)}" y="${okY}" width="${r(bw + 0.3)}" height="${r(base - okY)}" fill="${c.ok}" fill-opacity="0.75"/>`;
      if (p.failed > 0.001) out += `<rect x="${px(i / RES)}" y="${py(p.demand)}" width="${r(bw + 0.3)}" height="${r(okY - py(p.demand))}" fill="${c.bad}"/>`;
    });
    const line = this.points.slice(0, upto + 1).map((p, i) => `${i ? "L" : "M"}${px(i / RES)} ${py(p.capacity)}`).join(" ");
    out += `<path d="${line}" fill="none" stroke="${c.ink}" stroke-width="1.8"/>`;
    out += `<path d="M${px(t)} ${top - 6} V${base}" stroke="${c.ink}" stroke-width="1"/>`;
    const key = (x: number, y: number, col: string, label: string, line2 = false) => (line2 ? `<path d="M${x} ${y - 3} h10" stroke="${col}" stroke-width="2"/>` : `<rect x="${x}" y="${y - 7}" width="9" height="9" rx="2" fill="${col}"/>`) + this.tx(x + 14, y, 8.8, c.muted, label);
    out += key(8, 284, c.ok, "worked") + key(8, 302, c.bad, "failed") + key(8, 320, c.ink, "capacity", true);
    for (let m = 0; m <= this.minutes; m += 2) out += this.tx(px(m), 408, 8.8, c.muted, `${m} min`, `text-anchor="${m === 0 ? "start" : m === this.minutes ? "end" : "middle"}" ${MONO}`);
    return out;
  }
}
