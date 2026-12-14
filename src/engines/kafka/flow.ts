import type { Engine, EngineOptions, Theme } from "../types.ts";

export interface FlowOptions extends EngineOptions {
  random?: () => number;
}

export const KEYS: ReadonlyArray<{ k: string; c: string }> = Object.freeze([
  Object.freeze({ k: "alice", c: "#e4572e" }),
  Object.freeze({ k: "bob", c: "#22998b" }),
  Object.freeze({ k: "chen", c: "#7b5cd6" }),
  Object.freeze({ k: "dana", c: "#c08f00" }),
  Object.freeze({ k: "eve", c: "#2f7de1" }),
  Object.freeze({ k: "farid", c: "#d1495b" }),
  Object.freeze({ k: "gus", c: "#5f8f2f" }),
  Object.freeze({ k: "hana", c: "#b85bb0" }),
  Object.freeze({ k: "ivan", c: "#0f8aa8" }),
  Object.freeze({ k: "jin", c: "#a8642a" }),
  Object.freeze({ k: "kofi", c: "#5470c6" }),
  Object.freeze({ k: "lena", c: "#c2416b" }),
]);

export interface FlowState {
  partitions: number;
  consumers: number;
  group2: number;
  rate: number;
  highlight: string | null;
  ghost: boolean;
  dead: number[];
  crash: number | null;
  commitEvery: number;
}

export interface FlowMetrics {
  rate: number;
  capacity: number;
  lag: number;
  trend: "up" | "down" | "";
  redelivered: number;
  rebalancing: boolean;
}

export interface Diagnosis {
  ok: boolean;
  msg?: string;
}

type GroupIndex = 0 | 1;

interface MessageItem {
  o: number;
  key: string;
  seq: number;
  born: number;
  dup?: boolean;
}

interface PartitionRecord {
  end: number;
  disp: number;
  msgs: MessageItem[];
  committed: [number, number];
  pos: [number, number];
  maxPos: [number, number];
}

interface BusyTask {
  p: number;
  o: number;
  key: string;
  start: number;
  done: number;
}

interface MemberRecord {
  id: string;
  dead: boolean;
  busy: BusyTask | null;
  rr: number;
  assigned: number[];
}

interface RenderMember {
  id: string;
  dead: boolean;
  ghost: boolean;
  busy: BusyTask | null;
  assigned: ReadonlyArray<number>;
}

interface GroupRecord {
  name: string;
  members: MemberRecord[];
  sig: string | null;
  rebalanceUntil: number | null;
  lastCommit: number;
}

interface PendingCrash {
  i: number;
  at: number;
}

const CONSUME = 2; // events/s one consumer can process
const REBALANCE = 1.4; // seconds of stop-the-world
const CRASH_DELAY = 1.4;
const FLY_DURATION = 0.45;
const LAG_WINDOW = 2.5;
const INITIAL_MESSAGES_PER_PARTITION = 10;
const MAX_RETAINED_MESSAGES = 60;
const MONO = 'font-family="ui-monospace,SFMono-Regular,Menlo,monospace"';

const COLOR_MAP: ReadonlyMap<string, string> = new Map(KEYS.map(x => [x.k, x.c]));
const KEY_INDEX: ReadonlyMap<string, number> = new Map(KEYS.map((x, i) => [x.k, i]));

function colorOf(key: string): string {
  return COLOR_MAP.get(key) ?? "#000";
}

// Teaching hash: spreads the 12 keys evenly. Real Kafka uses murmur2(key) % partitions, which is lumpier.
function hashKey(key: string): number {
  return KEY_INDEX.get(key) ?? -1;
}

function esc(value: unknown): string {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normState(s: Partial<FlowState>): FlowState {
  return {
    partitions: Math.max(1, Math.floor(s.partitions ?? 1)),
    consumers: Math.max(0, Math.floor(s.consumers ?? 1)),
    group2: Math.max(0, Math.floor(s.group2 ?? 0)),
    rate: s.rate ?? 1.2,
    highlight: s.highlight ?? null,
    ghost: s.ghost ?? false,
    dead: s.dead ? [...s.dead] : [],
    crash: s.crash ?? null,
    commitEvery: s.commitEvery ?? 0,
  };
}

export class FlowEngine implements Engine<FlowState> {
  private static nextUid = 0;

  readonly viewBox = "0 0 720 400";

  private readonly uid: number;
  private readonly reduced: boolean;
  private readonly random: () => number;

  private t = 0;
  private redelivered = 0;
  private lagHist: Array<[number, number]> = [];
  private state: FlowState;
  private groups: GroupRecord[] = [];
  private parts: PartitionRecord[] = [];
  private seq: Record<string, number> = {};
  private acc = 0;
  private pendingCrash: PendingCrash | null = null;

  constructor(options?: FlowOptions) {
    this.uid = FlowEngine.nextUid++;
    this.reduced = Boolean(options?.reducedMotion);
    this.random = options?.random ?? mulberry32(1);
    this.state = normState({});
    this.groups = [];
    this.resetTopic();
    this.syncGroups(true);
  }

  setState(state: Partial<FlowState>): void {
    const prev = this.state;
    this.state = normState(state);
    this.pendingCrash =
      this.state.crash !== null ? { i: this.state.crash, at: this.t + CRASH_DELAY } : null;
    const newTopic = this.state.partitions !== prev.partitions;
    if (newTopic) this.resetTopic();
    if (newTopic || this.state.crash !== null) this.redelivered = 0;
    this.syncGroups(newTopic);
    if (this.state.commitEvery && this.groups[0]) {
      this.groups[0].lastCommit = this.t;
    }
  }

  update(dt: number): void {
    this.t += dt;
    const S = this.state;
    const g0 = this.groups[0];

    // Crash once the group is running and has processed events it hasn't committed yet.
    if (
      this.pendingCrash &&
      g0 &&
      this.t >= this.pendingCrash.at &&
      !this.rebalancing(0) &&
      (!S.commitEvery || this.t - g0.lastCommit >= S.commitEvery * 0.75)
    ) {
      const m = g0.members[this.pendingCrash.i];
      this.pendingCrash = null;
      if (m) {
        m.dead = true;
        this.membershipChanged(0, false);
      }
    }

    if (S.rate > 0) {
      this.acc += dt * S.rate * (0.55 + this.random() * 0.9);
      while (this.acc >= 1) {
        this.produce(false);
        this.acc -= 1;
      }
    }

    for (let idx = 0; idx < this.groups.length; idx++) {
      const gi: GroupIndex = idx === 0 ? 0 : 1;
      const g = this.groups[idx];
      if (g.rebalanceUntil !== null && this.t >= g.rebalanceUntil) {
        this.assign(gi);
      }
      if (g.rebalanceUntil !== null) continue;

      for (const m of g.members) {
        if (m.dead) continue;
        if (m.busy && this.t >= m.busy.done) {
          const p = this.parts[m.busy.p];
          if (p) {
            p.pos[gi] = m.busy.o + 1;
            p.maxPos[gi] = Math.max(p.maxPos[gi], p.pos[gi]);
            if (!S.commitEvery) p.committed[gi] = p.pos[gi];
          }
          m.busy = null;
        }
        if (!m.busy) {
          for (let k = 0; k < m.assigned.length; k++) {
            const pi = m.assigned[(m.rr + k) % m.assigned.length];
            const p = this.parts[pi];
            if (p && p.pos[gi] < p.end) {
              const o = p.pos[gi];
              const msg = p.msgs.find(x => x.o === o);
              if (gi === 0 && o < p.maxPos[0]) {
                if (msg) msg.dup = true;
                this.redelivered++;
              }
              m.busy = {
                p: pi,
                o,
                key: msg ? msg.key : "alice",
                start: this.t,
                done: this.t + 1 / CONSUME,
              };
              m.rr = (m.rr + k + 1) % m.assigned.length;
              break;
            }
          }
        }
      }

      if (S.commitEvery && this.t - g.lastCommit >= S.commitEvery) {
        g.lastCommit = this.t;
        for (const m of g.members) {
          if (!m.dead) {
            for (const pi of m.assigned) {
              const p = this.parts[pi];
              if (p) p.committed[gi] = p.pos[gi];
            }
          }
        }
      }
    }

    for (const p of this.parts) {
      p.disp += (p.end - p.disp) * (this.reduced ? 1 : Math.min(1, dt * 7));
    }
    this.lagHist.push([this.t, this.lag()]);
    while (this.lagHist.length && this.lagHist[0][0] < this.t - LAG_WINDOW) {
      this.lagHist.shift();
    }
  }

  render(theme: Theme): string {
    const W = 720;
    const H = 400;
    const top = 56;
    const bot = 376;
    const X0 = 150;
    const X1 = 498;
    const CW = 25;
    const CX = 592;
    const CWID = 110;

    const P = this.parts.length;
    const slot = (bot - top) / P;
    const LH = Math.min(46, slot - 18);
    const { ink, muted, line, lane, surface, warn, accent, accent2 } = theme;
    const gcol: readonly [string, string] = [accent, accent2];
    const S = this.state;
    const hl = S.highlight;
    const G = this.groups.length;
    const laneY = (i: number): number => top + slot * i + (slot - LH) / 2;
    const xOf = (p: PartitionRecord, o: number): number => X1 - 3 - (p.disp - o) * CW;
    let s = "";
    let fly = "";

    const py = H / 2;
    s += `<rect x="14" y="${py - 40}" width="98" height="80" rx="10" fill="${surface}" stroke="${line}"/>
      <text x="63" y="${py - 12}" text-anchor="middle" font-size="13" font-weight="600" fill="${ink}">Producer</text>
      <text x="63" y="${py + 6}" text-anchor="middle" font-size="11" ${MONO} fill="${muted}">${S.rate.toFixed(1)}/s</text>
      <text x="63" y="${py + 24}" text-anchor="middle" font-size="10" ${MONO} fill="${muted}">key % ${P}</text>`;
    for (let i = 0; i < P; i++) {
      s += `<path d="M112 ${py} C 128 ${py}, 124 ${laneY(i) + LH / 2}, 138 ${laneY(i) + LH / 2}" fill="none" stroke="${line}" stroke-width="1.5"/>`;
    }
    s += `<text x="${X0}" y="${top - 26}" font-size="11" ${MONO} fill="${muted}">topic: orders</text>`;

    this.parts.forEach((p, i) => {
      const y = laneY(i);
      const cid = `clip-${this.uid}-${i}`;
      const minC = G > 0 ? Math.min(...p.committed.slice(0, G)) : p.committed[0];
      s += `<text x="${X0 - 8}" y="${y + LH / 2 + 4}" text-anchor="end" font-size="12" font-weight="600" ${MONO} fill="${ink}">P${i}</text>`;
      s += `<clipPath id="${cid}"><rect x="${X0}" y="${y - 4}" width="${X1 - X0}" height="${LH + 8}"/></clipPath>`;
      s += `<rect x="${X0}" y="${y}" width="${X1 - X0}" height="${LH}" rx="7" fill="${lane}"/>`;
      const lags = this.groups.map((_, idx) => {
        const gi: GroupIndex = idx === 0 ? 0 : 1;
        return p.end - p.committed[gi];
      });
      s +=
        `<text x="${X1}" y="${y - 5}" text-anchor="end" font-size="10.5" ${MONO} fill="${muted}">lag ` +
        lags
          .map((l, gi) => `<tspan fill="${G > 1 ? gcol[gi] : l > 8 ? warn : muted}">${l}</tspan>`)
          .join(" ") +
        `</text>`;
      let cells = "";
      for (const m of p.msgs) {
        const x = xOf(p, m.o) - CW + 4;
        if (x < X0 - CW) continue;
        const read = m.o < minC;
        const col = colorOf(m.key);
        const dim = hl && m.key !== hl ? 0.12 : 1;
        const busy = this.groups.some(g =>
          g.members.some(c => c.busy !== null && c.busy.p === i && c.busy.o === m.o),
        );
        const h = LH - 10;
        const w = CW - 4;
        const yy = y + 5;
        const age = this.t - m.born;
        const stroke = busy
          ? `stroke="${ink}" stroke-width="2"`
          : m.dup
            ? `stroke="${warn}" stroke-width="2" stroke-dasharray="3 2"`
            : "";
        const draw = (cx: number, cy: number): string =>
          `<g opacity="${dim}"><rect x="${cx}" y="${cy}" width="${w}" height="${h}" rx="3.5" fill="${col}" fill-opacity="${read ? 0.2 : 1}" ${stroke}/>` +
          (LH >= 30
            ? `<text x="${cx + w / 2}" y="${cy + h / 2 + 3.5}" text-anchor="middle" font-size="9.5" font-weight="600" ${MONO} fill="${read ? col : "#fff"}">${m.key[0]}${m.seq}</text>`
            : "") +
          `</g>`;
        if (!this.reduced && age < FLY_DURATION) {
          const k = 1 - Math.pow(1 - age / FLY_DURATION, 3);
          fly += draw(112 + (x - 112) * k, py - h / 2 + (yy - (py - h / 2)) * k);
        } else {
          cells += draw(x, yy);
        }
      }
      s += `<g clip-path="url(#${cid})">${cells}</g>`;
      this.groups.forEach((_, idx) => {
        const gi: GroupIndex = idx === 0 ? 0 : 1;
        const xc = xOf(p, p.committed[gi]) - CW + 2 + gi * 3;
        if (xc > X0) {
          s += `<line x1="${xc}" x2="${xc}" y1="${y - 3}" y2="${y + LH + 3}" stroke="${gcol[gi]}" stroke-width="2.5" stroke-linecap="round"/>`;
        }
      });
    });

    // consumer groups
    const areas: ReadonlyArray<readonly [number, number]> =
      G === 1
        ? [[top, bot]]
        : [
            [top, (top + bot) / 2 - 18],
            [(top + bot) / 2 + 18, bot],
          ];
    this.groups.forEach((g, idx) => {
      const gi: GroupIndex = idx === 0 ? 0 : 1;
      const area = areas[gi];
      if (!area) return;
      const [a0, a1] = area;
      const rb = g.rebalanceUntil !== null;
      const list: RenderMember[] = g.members.map(m => ({
        id: m.id,
        dead: m.dead,
        ghost: false,
        busy: m.busy,
        assigned: m.assigned,
      }));
      if (gi === 0 && S.ghost) {
        list.push({
          id: "C" + (list.length + 1),
          dead: false,
          ghost: true,
          busy: null,
          assigned: [],
        });
      }
      const n = Math.max(1, list.length);
      const cs = (a1 - a0) / n;
      const CH = Math.min(50, cs - 10);
      const cy = (j: number): number => a0 + cs * j + (cs - CH) / 2;
      s += `<rect x="${CX - 10}" y="${a0 - 10}" width="${CWID + 20}" height="${a1 - a0 + 18}" rx="12" fill="none" stroke="${rb ? gcol[gi] : line}" stroke-dasharray="4 4"/>`;
      s += `<text x="${CX - 10}" y="${a0 - 16}" font-size="11" ${MONO} fill="${G > 1 ? gcol[gi] : muted}">group: ${esc(g.name)}</text>`;
      if (!rb) {
        list.forEach((c, j) => {
          if (c.dead || c.ghost) return;
          for (const pi of c.assigned) {
            const y1 = laneY(pi) + LH / 2;
            const y2 = cy(j) + CH / 2;
            const actBusy = c.busy && c.busy.p === pi ? c.busy : null;
            s += `<path d="M${X1 + 4} ${y1} C ${X1 + 46} ${y1}, ${CX - 46} ${y2}, ${CX} ${y2}" fill="none" stroke="${actBusy ? colorOf(actBusy.key) : ink}" stroke-opacity="${actBusy ? 0.9 : 0.22}" stroke-width="${actBusy ? 2.2 : 1.4}"/>`;
          }
        });
      }
      list.forEach((c, j) => {
        const y = cy(j);
        const idle = !c.dead && !c.ghost && !rb && !c.assigned.length;
        const stroke = c.ghost ? muted : rb && !c.dead ? gcol[gi] : line;
        const dash = c.ghost || c.dead || rb ? 'stroke-dasharray="4 3"' : "";
        const sub = c.ghost
          ? "?"
          : c.dead
            ? "✕ crashed"
            : rb
              ? "waiting…"
              : idle
                ? "idle"
                : c.assigned.map(p => "P" + p).join(" ");
        const ty = y + CH / 2 + (CH > 34 ? -3 : 4);
        s += `<g data-c="${gi}:${j}" style="cursor:${c.ghost ? "default" : "pointer"}" opacity="${c.dead ? 0.55 : c.ghost ? 0.7 : 1}">
          <rect x="${CX}" y="${y}" width="${CWID}" height="${CH}" rx="9" fill="${surface}" stroke="${stroke}" ${dash} stroke-width="1.5"/>
          <text x="${CX + 12}" y="${ty}" font-size="13" font-weight="600" fill="${ink}">${esc(c.id)}</text>
          <text x="${CX + CWID - 10}" y="${ty}" text-anchor="end" font-size="10.5" ${MONO} fill="${idle || c.dead ? warn : muted}">${esc(sub)}</text>`;
        if (c.busy && CH > 30) {
          const k = Math.min(1, (this.t - c.busy.start) / (c.busy.done - c.busy.start));
          s += `<rect x="${CX + 12}" y="${y + CH - 12}" width="${CWID - 24}" height="4" rx="2" fill="${lane}"/><rect x="${CX + 12}" y="${y + CH - 12}" width="${(CWID - 24) * k}" height="4" rx="2" fill="${colorOf(c.busy.key)}"/>`;
        }
        s += `</g>`;
      });
    });

    if (this.rebalancing(0)) {
      s += `<rect x="${W / 2 - 112}" y="6" width="224" height="24" rx="12" fill="${gcol[0]}"/><text x="${W / 2}" y="22" text-anchor="middle" font-size="12" font-weight="600" fill="#fff">Rebalancing · reading paused</text>`;
    }

    return s + fly;
  }

  describe(): string {
    const { lag, trend } = this.lagAndTrend();
    const P = this.parts.length;
    const g = this.groups[0];
    const alive = g ? g.members.filter(m => !m.dead) : [];
    const dead = g ? g.members.length - alive.length : 0;
    let t = `${P} partition${P > 1 ? "s" : ""}, ${alive.length} active consumer${alive.length !== 1 ? "s" : ""}${dead ? ` (${dead} crashed)` : ""}. `;
    if (this.rebalancing(0)) {
      t += "The group is rebalancing, so no one in it is reading. ";
    } else {
      const busy = alive.filter(m => m.assigned.length);
      const idle = alive.filter(m => !m.assigned.length).map(m => m.id);
      if (busy.length) {
        t += busy.map(m => `${m.id} reads ${m.assigned.map(p => "P" + p).join(", ")}`).join("; ") + ". ";
      }
      if (idle.length) {
        t += `${idle.join(", ")} ${idle.length > 1 ? "have" : "has"} no partition and ${idle.length > 1 ? "are" : "is"} idle. `;
      }
    }
    if (this.groups[1]) {
      t += "A second group, analytics, reads the same partitions independently with its own offsets (orange line). ";
    }
    if (this.state.ghost) {
      t += "A fourth consumer is about to join. ";
    }
    if (this.state.highlight) {
      const keyIndex = hashKey(this.state.highlight);
      if (keyIndex >= 0) {
        t += `Every event keyed ${this.state.highlight} lands in P${keyIndex % P}, in order. `;
      }
    }
    if (this.redelivered) {
      t += `${this.redelivered} event${this.redelivered > 1 ? "s were" : " was"} processed a second time after the crash. `;
    }
    return t + `Total lag: ${lag}${trend === "up" ? " and rising" : trend === "down" ? " and falling" : ""}.`;
  }

  metrics(): FlowMetrics {
    const { lag, trend } = this.lagAndTrend();
    return {
      rate: this.state.rate,
      capacity: this.capacity(),
      lag,
      trend,
      redelivered: this.redelivered,
      rebalancing: this.rebalancing(0),
    };
  }

  diagnose(): Diagnosis {
    if (this.rebalancing(0)) return { ok: false, msg: "The group is rebalancing…" };
    const P = this.parts.length;
    const inflow = new Array<number>(P).fill(0);
    const g = this.groups[0];
    KEYS.forEach(x => {
      inflow[hashKey(x.k) % P] += this.state.rate / KEYS.length;
    });
    for (let p = 0; p < P; p++) {
      const owner = g?.members.find(m => !m.dead && m.assigned.includes(p));
      if (!owner) return { ok: false, msg: `P${p} has no consumer, so its lag only grows.` };
      const share = CONSUME / owner.assigned.length;
      if (inflow[p] >= share * 0.98) {
        return {
          ok: false,
          msg:
            owner.assigned.length > 1
              ? `${owner.id} reads ${owner.assigned.length} partitions, so it only has ${share.toFixed(1)}/s for P${p}, which receives ${inflow[p].toFixed(1)}/s.`
              : `P${p} receives ${inflow[p].toFixed(1)}/s but a consumer handles ${CONSUME}/s, and only one consumer in a group can read a partition.`,
        };
      }
    }
    return { ok: true };
  }

  lag(group = 0): number {
    if (group !== 0 && group !== 1) return 0;
    if (group >= this.groups.length) return 0;
    return this.parts.reduce((a, p) => a + (p.end - p.committed[group]), 0);
  }

  private lagAndTrend(): { lag: number; trend: "up" | "down" | "" } {
    const lag = this.lag();
    const h = this.lagHist;
    const d = h.length > 1 ? lag - h[0][1] : 0;
    const trend: "up" | "down" | "" = d > 1 ? "up" : d < -1 ? "down" : "";
    return { lag, trend };
  }

  private resetTopic(): void {
    const P = this.state.partitions;
    this.parts = Array.from({ length: P }, () => ({
      end: 0,
      disp: 0,
      msgs: [],
      committed: [0, 0],
      pos: [0, 0],
      maxPos: [0, 0],
    }));
    this.seq = Object.fromEntries(KEYS.map(x => [x.k, 0]));
    this.acc = 0;
    for (let i = 0; i < INITIAL_MESSAGES_PER_PARTITION * P; i++) {
      this.produce(true);
    }
    for (const p of this.parts) {
      p.disp = p.end;
      p.committed = [p.end, p.end];
      p.pos = [p.end, p.end];
      p.maxPos = [p.end, p.end];
    }
    for (const g of this.groups) {
      g.sig = null;
      for (const m of g.members) {
        m.busy = null;
        m.assigned = [];
      }
    }
  }

  private produce(silent: boolean): void {
    const key = KEYS[Math.floor(this.random() * KEYS.length)].k;
    const pi = hashKey(key) % this.parts.length;
    const p = this.parts[pi];
    if (!p) return;
    p.msgs.push({
      o: p.end++,
      key,
      seq: ++this.seq[key],
      born: silent ? -9 : this.t,
    });
    if (p.msgs.length > MAX_RETAINED_MESSAGES) {
      p.msgs.splice(0, p.msgs.length - MAX_RETAINED_MESSAGES);
    }
  }

  private syncGroups(instant: boolean): void {
    const spec: ReadonlyArray<{ name: string; n: number; dead: ReadonlyArray<number> }> =
      this.state.group2
        ? [
            { name: "fulfilment", n: this.state.consumers, dead: this.state.dead },
            { name: "analytics", n: this.state.group2, dead: [] },
          ]
        : [{ name: "fulfilment", n: this.state.consumers, dead: this.state.dead }];

    spec.forEach((sp, idx) => {
      const gi: GroupIndex = idx === 0 ? 0 : 1;
      let g = this.groups[idx];
      if (!g) {
        g = this.groups[idx] = {
          name: sp.name,
          members: [],
          sig: null,
          rebalanceUntil: null,
          lastCommit: this.t,
        };
        if (gi === 1) {
          for (const p of this.parts) {
            const start = Math.max(0, p.end - 9);
            p.committed[1] = p.pos[1] = start;
            p.maxPos[1] = p.end;
          }
        }
      }
      while (g.members.length < sp.n) {
        g.members.push({
          id: (gi ? "A" : "C") + (g.members.length + 1),
          dead: false,
          busy: null,
          rr: 0,
          assigned: [],
        });
      }
      // Graceful scale-down: commit offsets of removed non-dead members before truncating them.
      if (g.members.length > sp.n) {
        for (let i = sp.n; i < g.members.length; i++) {
          const m = g.members[i];
          if (!m.dead) {
            for (const pi of m.assigned) {
              const p = this.parts[pi];
              if (p) p.committed[gi] = p.pos[gi];
            }
          }
        }
        g.members.length = sp.n;
      }
      g.members.forEach((m, i) => {
        m.dead = sp.dead.includes(i);
      });
      this.membershipChanged(gi, instant);
    });
    this.groups.length = spec.length;
  }

  private membershipChanged(gi: GroupIndex, instant: boolean): void {
    const g = this.groups[gi];
    if (!g) return;
    const sig = g.members.filter(m => !m.dead).map(m => m.id).join(",") + "|" + this.parts.length;
    if (sig === g.sig) return;
    const first = g.sig === null;
    g.sig = sig;
    // Survivors commit what they processed before giving partitions up; a crashed member can't,
    // so its partitions roll back to the last commit and those events will be processed again.
    for (const m of g.members) {
      for (const pi of m.assigned) {
        const p = this.parts[pi];
        if (!p) continue;
        if (m.dead) p.pos[gi] = p.committed[gi];
        else p.committed[gi] = p.pos[gi];
      }
      m.busy = null;
      m.assigned = [];
    }
    if (instant || first) this.assign(gi);
    else g.rebalanceUntil = this.t + REBALANCE;
  }

  private assign(gi: GroupIndex): void {
    const g = this.groups[gi];
    if (!g) return;
    g.rebalanceUntil = null;
    const alive = g.members.filter(m => !m.dead);
    g.members.forEach(m => {
      m.assigned = [];
    });
    if (alive.length) {
      this.parts.forEach((_, i) => {
        alive[i % alive.length].assigned.push(i);
      });
    }
  }

  private rebalancing(gi: GroupIndex = 0): boolean {
    const g = this.groups[gi];
    return Boolean(g && g.rebalanceUntil !== null);
  }

  private capacity(): number {
    const g = this.groups[0];
    if (!g || this.rebalancing(0)) return 0;
    return g.members.filter(m => !m.dead && m.assigned.length).length * CONSUME;
  }
}
