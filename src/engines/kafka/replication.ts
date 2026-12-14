import type { Engine, EngineOptions, Theme } from "../types.ts";

export type Acks = "0" | "1" | "all";

export interface ReplicationState {
  acks: Acks;
  minIsr: 1 | 2 | 3;
  rate: number;
  slow: number | null;
  down: number[];
  killLeader: boolean;
}

export interface ReplicationStats {
  sent: number;
  acked: number;
  lost: number;
  rejected: number;
  retried: number;
}

export interface BrokerView {
  id: number;
  up: boolean;
  log: ReadonlyArray<{ seq: number }>;
}

interface LogEntry {
  seq: number;
  t: number;
  lostMark?: boolean;
}

interface BrokerRecord {
  id: number;
  up: boolean;
  log: LogEntry[];
}

interface MessageRecord {
  seq: number;
  acked: boolean;
  lost: boolean;
  rejected?: boolean;
}

interface FlashEvent {
  t: number;
  kind: "rej";
}

const REPL_DELAY: ReadonlyArray<number> = [0, 0.75, 0.95];
const SLOW_DELAY = 4.5;
const ISR_TIMEOUT = 2.5;
const REJOIN_LAG = 1.2;
const ELECTION = 1.1;
const INITIAL_LOG_LENGTH = 9;
const MAX_PENDING = 12;
const FLASH_DURATION = 0.8;
const SEQ_COLORS: ReadonlyArray<string> = [
  "#e4572e", "#22998b", "#7b5cd6", "#c08f00",
  "#2f7de1", "#d1495b", "#5f8f2f", "#b85bb0",
  "#0f8aa8", "#a8642a", "#5470c6", "#c2416b",
];
const MONO = 'font-family="ui-monospace,SFMono-Regular,Menlo,monospace"';

function esc(value: unknown): string {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function normState(s: Partial<ReplicationState>): ReplicationState {
  return {
    acks: s.acks ?? "all",
    minIsr: s.minIsr ?? 1,
    rate: s.rate ?? 2,
    slow: s.slow ?? null,
    down: s.down ? [...s.down] : [],
    killLeader: s.killLeader ?? false,
  };
}

export class ReplicationEngine implements Engine<ReplicationState> {
  private static nextUid = 0;

  readonly viewBox = "0 0 720 330";

  private readonly uid: number;
  private readonly reduced: boolean;

  private state!: ReplicationState;
  private t = 0;
  private acc = 0;
  private seq = 0;
  private _hw = 0;
  private oldLeader: number | null = null;
  private _brokers: BrokerRecord[] = [];
  private _leader: number | null = 0;
  private _isr: Set<number> = new Set();
  private electAt: number | null = null;
  private _offline = false;
  private msgs: Map<number, MessageRecord> = new Map();
  private pending: MessageRecord[] = [];
  private _stats: ReplicationStats = { acked: 0, lost: 0, rejected: 0, retried: 0, sent: 0 };
  private flash: FlashEvent[] = [];
  private disp = 0;
  private killAt: number | null = null;

  constructor(options?: EngineOptions) {
    this.uid = ReplicationEngine.nextUid++;
    this.reduced = Boolean(options?.reducedMotion);
    this.setState({});
  }

  /** Steps reset the cluster so every demo starts healthy and the same way. */
  setState(state: Partial<ReplicationState>): void {
    this.state = normState(state);
    this.t = 0;
    this.acc = 0;
    this.seq = 0;
    this._hw = 0;
    this.oldLeader = null;
    this._brokers = [0, 1, 2].map(i => ({ id: i + 1, up: true, log: [] }));
    this._leader = 0;
    this._isr = new Set([0, 1, 2]);
    this.electAt = null;
    this._offline = false;
    this.msgs = new Map();
    this.pending = [];
    this._stats = { acked: 0, lost: 0, rejected: 0, retried: 0, sent: 0 };
    this.flash = [];

    for (let i = 0; i < INITIAL_LOG_LENGTH; i++) {
      const m: MessageRecord = { seq: ++this.seq, acked: true, lost: false };
      this.msgs.set(m.seq, m);
      for (const b of this._brokers) {
        b.log.push({ seq: m.seq, t: -9 });
      }
    }
    // Keep _hw current immediately after seeding so headless callers see the committed baseline even if all brokers start down.
    this._hw = INITIAL_LOG_LENGTH;
    this.disp = INITIAL_LOG_LENGTH;

    for (const i of this.state.down) {
      this.killBroker(i, true);
    }
    this.killAt = this.state.killLeader ? 1.8 : null;
  }

  /** Sandbox: change settings WITHOUT resetting the cluster. */
  configure(c: Partial<Pick<ReplicationState, "acks" | "minIsr" | "rate" | "slow">>): void {
    if (c.acks !== undefined) this.state.acks = c.acks;
    if (c.minIsr !== undefined) this.state.minIsr = c.minIsr;
    if (c.rate !== undefined) this.state.rate = c.rate;
    if (c.slow !== undefined) this.state.slow = c.slow;
  }

  kill(broker: number): void {
    this.killBroker(broker, false);
  }

  restart(broker: number): void {
    const b = this._brokers[broker];
    if (!b || b.up) return;
    b.up = true;
    b.log = b.log.slice(0, Math.min(b.log.length, this.computeHw()));
    if (this._leader === null && this._offline) {
      this._leader = broker;
      this._isr = new Set([broker]);
      this._offline = false;
      for (const m of this.pending.splice(0)) {
        this.send(m);
      }
    }
  }

  get leader(): number | null {
    return this._leader;
  }

  get isr(): ReadonlySet<number> {
    return new Set(this._isr);
  }

  get highWatermark(): number {
    return this.computeHw();
  }

  get stats(): Readonly<ReplicationStats> {
    return { ...this._stats };
  }

  get brokers(): ReadonlyArray<BrokerView> {
    return this._brokers.map(b => ({
      id: b.id,
      up: b.up,
      log: b.log.map(e => ({ seq: e.seq })),
    }));
  }

  get electing(): boolean {
    return this.electAt !== null;
  }

  get offline(): boolean {
    return this._offline;
  }

  update(dt: number): void {
    this.t += dt;
    const S = this.state;

    if (this.killAt !== null && this.t >= this.killAt) {
      this.killAt = null;
      if (this._leader !== null) {
        this.killBroker(this._leader, false);
      }
    }
    if (this.electAt !== null && this.t >= this.electAt) {
      this.elect();
    }

    if (S.rate > 0) {
      this.acc += dt * S.rate;
      while (this.acc >= 1) {
        this.acc -= 1;
        const m: MessageRecord = { seq: ++this.seq, acked: false, lost: false };
        this.msgs.set(m.seq, m);
        this._stats.sent++;
        this.send(m);
      }
    }

    const L = this.leaderBroker();
    if (L) {
      this._brokers.forEach((b, i) => {
        if (!b.up || i === this._leader) return;
        const delay = S.slow === i ? SLOW_DELAY : REPL_DELAY[i] || 0.8;
        while (b.log.length < L.log.length && this.t - L.log[b.log.length].t >= delay) {
          b.log.push({ seq: L.log[b.log.length].seq, t: this.t });
        }
        // Like replica.lag.time.max.ms: out of sync once the oldest write it's missing is older than the timeout.
        const missing = L.log[b.log.length];
        const behind = missing ? this.t - missing.t : 0;
        if (this._isr.has(i) && behind > ISR_TIMEOUT) this._isr.delete(i);
        if (!this._isr.has(i) && behind < REJOIN_LAG) this._isr.add(i);
      });

      this._hw = this.computeHw();
      if (S.acks === "all") {
        const hw = this._hw;
        for (const e of L.log.slice(Math.max(0, hw - 40), hw)) {
          const m = this.msgs.get(e.seq);
          if (m && !m.acked && !m.lost) {
            m.acked = true;
            this._stats.acked++;
          }
        }
      }
      this.disp += (L.log.length - this.disp) * (this.reduced ? 1 : Math.min(1, dt * 6));
    }

    this.flash = this.flash.filter(f => this.t - f.t < FLASH_DURATION);
  }

  render(theme: Theme): string {
    const W = 720;
    const X0 = 222;
    const X1 = 548;
    const CW = 24;
    const LH = 40;
    const rows = [78, 163, 248];
    const { ink, muted, line, lane, surface, accent, warn, bad, ok } = theme;
    const S = this.state;
    const hw = this.computeHw();
    const disp = this.disp;
    const xOf = (o: number): number => X1 - 3 - (disp - o) * CW;
    let s = "";

    // producer -> leader
    const py = 163;
    const ly = this._leader !== null ? rows[this._leader] : null;
    s += `<rect x="12" y="${py - 44}" width="90" height="88" rx="10" fill="${surface}" stroke="${line}"/>
      <text x="57" y="${py - 18}" text-anchor="middle" font-size="13" font-weight="600" fill="${ink}">Producer</text>
      <text x="57" y="${py + 2}" text-anchor="middle" font-size="11" ${MONO} fill="${accent}">acks=${esc(S.acks)}</text>
      <text x="57" y="${py + 20}" text-anchor="middle" font-size="10" ${MONO} fill="${muted}">${this.pending.length ? `retrying ${this.pending.length}` : `${esc(S.rate)}/s`}</text>`;
    if (this.flash.some(f => f.kind === "rej")) {
      s += `<text x="57" y="${py + 60}" text-anchor="middle" font-size="10.5" font-weight="600" ${MONO} fill="${bad}">rejected</text>`;
    }
    if (ly !== null) {
      s += `<path d="M102 ${py} C 120 ${py}, 112 ${ly}, ${X0 - 90} ${ly}" fill="none" stroke="${accent}" stroke-width="1.6" stroke-dasharray="4 3"/>`;
    }

    this._brokers.forEach((b, i) => {
      const y = rows[i] - LH / 2;
      const isL = i === this._leader;
      const inIsr = this._isr.has(i);
      const role = !b.up ? "✕ down" : isL ? "leader" : inIsr ? "follower" : "out of ISR";
      const roleCol = !b.up ? bad : isL ? accent : inIsr ? muted : warn;
      s += `<text x="${X0 - 86}" y="${rows[i] - 3}" font-size="13" font-weight="600" fill="${ink}" opacity="${b.up ? 1 : 0.5}">Broker ${esc(b.id)}</text>`;
      s += `<text x="${X0 - 86}" y="${rows[i] + 13}" font-size="10.5" ${MONO} fill="${roleCol}">${esc(role)}${S.slow === i && b.up ? " · slow" : ""}</text>`;
      if (isL) {
        s += `<rect x="${X0 - 1}" y="${y - 1}" width="${X1 - X0 + 2}" height="${LH + 2}" rx="8" fill="none" stroke="${accent}" stroke-width="1.5"/>`;
      }
      const cid = `rc-${this.uid}-${i}`;
      s += `<clipPath id="${cid}"><rect x="${X0}" y="${y}" width="${X1 - X0}" height="${LH}"/></clipPath><rect x="${X0}" y="${y}" width="${X1 - X0}" height="${LH}" rx="7" fill="${lane}"/>`;
      let cells = "";
      b.log.forEach((e, o) => {
        const x = xOf(o) - CW + 4;
        if (x < X0 - CW) return;
        const col = SEQ_COLORS[e.seq % SEQ_COLORS.length];
        const committed = o < hw;
        const lostE = Boolean(e.lostMark) && !b.up;
        const fill = !b.up && !lostE ? muted : col;
        const op = lostE ? 0.15 : !b.up ? 0.35 : committed ? 1 : 0.28;
        const st = lostE ? `stroke="${bad}" stroke-width="2"` : !committed && b.up ? `stroke="${col}" stroke-width="1.2"` : "";
        cells += `<rect x="${x}" y="${y + 6}" width="${CW - 4}" height="${LH - 12}" rx="3.5" fill="${fill}" fill-opacity="${op}" ${st}/>`;
        cells += `<text x="${x + (CW - 4) / 2}" y="${y + LH / 2 + 3.5}" text-anchor="middle" font-size="9" font-weight="600" ${MONO} fill="${lostE ? bad : committed && b.up ? "#fff" : col}">${esc(e.seq)}</text>`;
      });
      s += `<g clip-path="url(#${cid})">${cells}</g>`;
    });

    // high watermark
    const xh = xOf(hw) - CW + 2;
    if (xh > X0 && xh < X1 + 4) {
      s += `<line x1="${xh}" x2="${xh}" y1="40" y2="${rows[2] + LH / 2 + 8}" stroke="${ok}" stroke-width="2" stroke-dasharray="5 4"/><text x="${xh}" y="34" text-anchor="middle" font-size="10.5" ${MONO} fill="${ok}">high watermark</text>`;
    }

    // status panel
    const px = 566;
    const lines: ReadonlyArray<readonly [string, string, string]> = [
      ["ISR", [...this._isr].sort((a, b) => a - b).map(i => `B${i + 1}`).join(" ") || "—", this._isr.size < 3 ? warn : ink],
      ["min.insync", String(S.minIsr), ink],
      ["acked", String(this._stats.acked), ink],
      ["acked & lost", String(this._stats.lost), this._stats.lost ? bad : ink],
      ["rejected", String(this._stats.rejected), this._stats.rejected ? warn : ink],
    ];
    s += `<rect x="${px}" y="40" width="${W - px - 8}" height="${lines.length * 34 + 16}" rx="10" fill="${surface}" stroke="${line}"/>`;
    lines.forEach(([k, v, c], j) => {
      const y = 64 + j * 34;
      s += `<text x="${px + 12}" y="${y}" font-size="10" ${MONO} fill="${muted}">${esc(k)}</text><text x="${px + 12}" y="${y + 16}" font-size="14" font-weight="600" ${MONO} fill="${c}">${esc(v)}</text>`;
    });

    if (this.electAt !== null) {
      s += this.banner("Leader down · electing a new leader from the ISR", accent);
    } else if (this._offline) {
      s += this.banner("No in-sync replica left · partition offline", bad);
    } else if (S.acks === "all" && this._isr.size < S.minIsr) {
      s += this.banner(`ISR (${this._isr.size}) < min.insync.replicas (${S.minIsr}) · writes rejected`, warn);
    }
    return s;
  }

  describe(): string {
    const S = this.state;
    const st = this._stats;
    const isr = [...this._isr].sort((a, b) => a - b).map(i => `Broker ${i + 1}`);
    let t =
      this._leader !== null
        ? `Broker ${this._leader + 1} leads the partition. `
        : this._offline
          ? "The partition is offline: no in-sync replica is alive. "
          : "The leader is down and a new one is being elected. ";
    t += `In-sync replicas: ${isr.join(", ") || "none"}. `;
    t +=
      S.acks === "all"
        ? "With acks=all the producer is acknowledged only once every in-sync replica has the write (left of the green line). "
        : S.acks === "1"
          ? "With acks=1 the producer is acknowledged as soon as the leader has the write, before followers copy it. "
          : "With acks=0 the producer doesn't wait at all. ";
    if (st.lost) {
      t += `${st.lost} acknowledged write${st.lost > 1 ? "s were" : " was"} lost in the failover (red outlines). `;
    }
    if (st.rejected) {
      t += `${st.rejected} write${st.rejected > 1 ? "s were" : " was"} rejected because too few replicas were in sync. `;
    }
    return t;
  }

  private leaderBroker(): BrokerRecord | null {
    return this._leader === null ? null : this._brokers[this._leader];
  }

  private computeHw(): number {
    if (this._leader === null) return this._hw;
    let m = Infinity;
    for (const i of this._isr) {
      m = Math.min(m, this._brokers[i].log.length);
    }
    return Math.max(this._hw, m === Infinity ? 0 : m);
  }

  private send(m: MessageRecord): void {
    const S = this.state;
    const L = this.leaderBroker();
    if (!L) {
      if (S.acks === "0") {
        m.acked = true;
        m.lost = true;
        this._stats.acked++;
        this._stats.lost++;
      } else if (this.pending.length < MAX_PENDING) {
        this.pending.push(m);
      }
      return;
    }
    if (S.acks === "all" && this._isr.size < S.minIsr) {
      this._stats.rejected++;
      m.rejected = true;
      this.flash.push({ t: this.t, kind: "rej" });
      return;
    }
    L.log.push({ seq: m.seq, t: this.t });
    if (S.acks !== "all" && !m.acked) {
      m.acked = true;
      this._stats.acked++;
    }
  }

  private killBroker(i: number, silent: boolean): void {
    const b = this._brokers[i];
    if (!b || !b.up) return;
    b.up = false;
    this._isr.delete(i);
    if (i === this._leader) {
      this.oldLeader = i;
      this._leader = null;
      this.electAt = this.t + (silent ? 0 : ELECTION);
      if (silent) this.elect();
    } else {
      this._hw = this.computeHw();
    }
  }

  private elect(): void {
    this.electAt = null;
    const cand = [...this._isr].filter(i => this._brokers[i].up);
    if (!cand.length) {
      this._offline = true;
      return;
    }
    const nl = cand[0];
    const newLen = this._brokers[nl].log.length;
    this._leader = nl;
    // Writes the old leader had but the new leader never copied are gone.
    const old = this.oldLeader !== null ? this._brokers[this.oldLeader] : undefined;
    if (old) {
      for (const e of old.log.slice(newLen)) {
        const m = this.msgs.get(e.seq);
        if (!m || m.lost) continue;
        if (m.acked) {
          m.lost = true;
          this._stats.lost++;
          e.lostMark = true;
        } else if (this.state.acks !== "0") {
          this.pending.push(m);
          this._stats.retried++;
        }
      }
    }
    const leaderBroker = this.leaderBroker();
    for (const b of this._brokers) {
      if (b.up && b !== leaderBroker && b.log.length > newLen) {
        b.log.length = newLen;
      }
    }
    this._hw = Math.min(this._hw, newLen);
    for (const m of this.pending.splice(0)) {
      this.send(m);
    }
  }

  private banner(text: string, col: string): string {
    return `<rect x="150" y="2" width="400" height="22" rx="11" fill="${col}"/><text x="350" y="17" text-anchor="middle" font-size="11.5" font-weight="600" fill="#fff">${esc(text)}</text>`;
  }
}
