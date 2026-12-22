/**
 * "Copies and splits" Explain diagram (`viewBox="0 0 720 420"`), in three modes:
 * - "lag": a write goes to the primary, and the next read may go to a replica that hasn't caught up
 * - "quorum": three copies; a write waits for W of them and a read asks R of them
 * - "keys": 60 keys move between shards when a shard is added, with `hash % N` or with a hash ring
 * The outcomes are worked out from the settings, not scripted.
 */
import type { Engine, EngineOptions, Theme } from "../types.ts";
import { MONO, clamp, esc, r, renderLanes, renderMessages, safeTheme, wrapText, type SeqStep } from "../sequence.ts";

export interface DataSceneState {
  mode: "lag" | "quorum" | "keys";
  /** lag: where the reader's own reads go. */
  readFrom: "replica" | "primary";
  /** quorum: copies a write waits for, and a read asks. */
  w: number;
  r: number;
  /** quorum: copy C can't be reached while the write happens. */
  cut: boolean;
  /** keys: how a key finds its shard. */
  method: "mod" | "ring";
}

const DEFAULTS: DataSceneState = { mode: "lag", readFrom: "replica", w: 2, r: 2, cut: true, method: "mod" };
const STEP_S = 1.1;
const HOLD_S = 3.5;

/* ------------------------------------------------------------------ keys */
export const KEYS = 60;
/** Any decent 32-bit hash: FNV-1a with a final mix. */
export function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}
/** Which shard owns each key, for a number of shards. */
export function owners(method: "mod" | "ring", shards: number, keys = KEYS): number[] {
  const ids = Array.from({ length: keys }, (_, i) => hash(`user-${i}`));
  if (method === "mod") return ids.map((h) => h % shards);
  // 100 points per shard on the ring, so the shares come out even
  const points: Array<[number, number]> = [];
  for (let s = 0; s < shards; s++) for (let v = 0; v < 100; v++) points.push([hash(`shard-${s}#${v}`), s]);
  points.sort((a, b) => a[0] - b[0]);
  return ids.map((h) => (points.find((p) => p[0] >= h) ?? points[0])[1]);
}
export function movedShare(method: "mod" | "ring", from: number, to: number, keys = KEYS): number {
  const a = owners(method, from, keys);
  const b = owners(method, to, keys);
  return a.filter((x, i) => x !== b[i]).length / keys;
}

/* ------------------------------------------------------------------ sequences */
type DLane = "you" | "app" | "primary" | "replica" | "a" | "b" | "c";
const LABELS: Readonly<Record<DLane, string>> = { you: "You", app: "App", primary: "Primary", replica: "Replica", a: "Copy A", b: "Copy B", c: "Copy C" };
interface Script { lanes: DLane[]; steps: SeqStep[]; title: string; ok: boolean; verdict: string; why: string }

function lagScript(s: DataSceneState): Script {
  const step = (from: DLane, to: DLane, label: string, kind: SeqStep["kind"]): SeqStep => ({ from, to, label, kind });
  const stale = s.readFrom === "replica";
  const steps = [
    step("you", "app", "post a comment", "call"),
    step("app", "primary", "INSERT comment", "call"),
    step("primary", "app", "saved", "reply"),
    step("app", "you", "“Posted!”", "reply"),
    step("you", "app", "reload the page", "call"),
    ...(stale
      ? [step("app", "replica", "SELECT comments", "call"), step("replica", "app", "0 comments", "fail"), step("app", "you", "page without your comment", "fail")]
      : [step("app", "primary", "SELECT comments (you just wrote)", "fix"), step("primary", "app", "1 comment", "reply"), step("app", "you", "your comment is there", "reply")]),
    step("primary", "replica", "the copy arrives, 200 ms late", "event"),
  ];
  return {
    lanes: ["you", "app", "primary", "replica"], steps, ok: !stale,
    title: stale ? "Every read goes to the replica" : "Your own reads go to the primary for a few seconds",
    verdict: stale ? "Your comment is missing" : "You see your own write",
    why: stale ? "Nothing is lost: the replica just hadn’t copied the write yet." : "Everyone else still reads from the replica, and may see it 200 ms later.",
  };
}

function quorumScript(s: DataSceneState): Script {
  const step = (from: DLane, to: DLane, label: string, kind: SeqStep["kind"]): SeqStep => ({ from, to, label, kind });
  const N = 3;
  const copies: DLane[] = ["a", "b", "c"];
  const reach = (l: DLane) => !(s.cut && l === "c");
  const steps: SeqStep[] = [];
  for (const l of copies) steps.push(step("app", l, "price = 20", reach(l) ? "call" : "fail"));
  const acks = copies.filter(reach);
  for (const l of acks.slice(0, s.w)) steps.push(step(l, "app", "ok", "reply"));
  const written = acks.length >= s.w;
  if (!written) {
    steps.push(step("app", "app", `only ${acks.length} of ${s.w} answered: refuse`, "fail"));
    return {
      lanes: ["app", "a", "b", "c"], steps, ok: false, title: `3 copies · write needs ${s.w} · read asks ${s.r}`, verdict: "Write refused",
      why: "Safe, but not available: with one copy cut off, nobody can write.",
    };
  }
  steps.push(step("app", "app", `${s.w} of ${N} saved: done`, "note"));
  if (s.cut) steps.push(step("app", "c", "copy C is back, still at 10", "event"));
  // the unluckiest read: it asks the copies that missed the write first
  const asked = [...copies].reverse().slice(0, s.r);
  for (const l of asked) steps.push(step("app", l, "price?", "call"));
  for (const l of asked) steps.push(step(l, "app", reach(l) ? "20 (newer)" : "10", reach(l) ? "reply" : "fail"));
  const fresh = asked.some(reach);
  return {
    lanes: ["app", "a", "b", "c"], steps, ok: fresh, title: `3 copies · write needs ${s.w} · read asks ${s.r}`,
    verdict: fresh ? "The read sees 20" : "The read sees 10",
    why: s.w + s.r > N ? `${s.w} + ${s.r} is more than 3, so every read asks at least one copy that has the write.` : `${s.w} + ${s.r} isn’t more than 3, so a read can miss every copy that has the write.`,
  };
}

export interface DataMetrics {
  mode: DataSceneState["mode"];
  stepIndex: number;
  totalSteps: number;
  verdict: string;
  ok: boolean;
  moved: number;
}

const SHARD_X = (i: number) => 20 + i * 174;
const MOVE_FROM = 2;
const MOVE_TO = 6;

export class DataScene implements Engine<DataSceneState> {
  readonly viewBox = "0 0 720 420";
  private readonly reduced: boolean;
  private s: DataSceneState = DEFAULTS;
  private script: Script | null = null;
  private before: number[] = [];
  private after: number[] = [];
  private clock = 0;

  constructor(options?: EngineOptions) {
    this.reduced = Boolean(options?.reducedMotion);
    this.setState({});
  }

  setState(state: Partial<DataSceneState>): void {
    this.s = { ...DEFAULTS, ...state };
    this.clock = 0;
    this.script = this.s.mode === "lag" ? lagScript(this.s) : this.s.mode === "quorum" ? quorumScript(this.s) : null;
    this.before = owners(this.s.method, 3);
    this.after = owners(this.s.method, 4);
  }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const len = this.script ? this.script.steps.length * STEP_S + HOLD_S : MOVE_TO + 5;
    this.clock = (this.clock + dt) % len;
  }

  private reveal(): { count: number; newest: number | null; progress: number; done: boolean } {
    const n = this.script?.steps.length ?? 0;
    const done = this.reduced || this.clock >= n * STEP_S - 1e-9;
    if (done) return { count: n, newest: null, progress: 1, done };
    const i = Math.min(n - 1, Math.floor(this.clock / STEP_S + 1e-9));
    return { count: i + 1, newest: i, progress: clamp(this.clock / STEP_S - i, 0, 1), done };
  }

  private get moveK(): number {
    return this.reduced ? 1 : clamp((this.clock - MOVE_FROM) / (MOVE_TO - MOVE_FROM), 0, 1);
  }

  private get movedKeys(): number[] {
    return this.before.map((_, i) => i).filter((i) => this.before[i] !== this.after[i]);
  }

  metrics(): DataMetrics {
    const v = this.reveal();
    const moved = this.movedKeys.length;
    return {
      mode: this.s.mode, stepIndex: v.count - (v.done ? 0 : 1), totalSteps: this.script?.steps.length ?? 0,
      verdict: this.script ? (v.done ? this.script.verdict : "…") : "", ok: this.script ? !v.done || this.script.ok : true,
      moved: Math.round(moved * this.moveK),
    };
  }

  describe(): string {
    if (this.script) return `${this.script.title}. ${this.script.verdict}: ${this.script.why}`;
    const m = this.movedKeys.length;
    return `${KEYS} keys on three shards, then a fourth shard is added. With ${this.s.method === "mod" ? "hash % N" : "a hash ring"}, ${m} of ${KEYS} keys (${Math.round((m / KEYS) * 100)}%) have to move.`;
  }

  render(theme: Theme): string {
    const c = safeTheme(theme);
    return this.script ? this.sequence(c, this.script) : this.keys(c);
  }

  private sequence(c: Theme, sc: Script): string {
    const v = this.reveal();
    const lanes = renderLanes(sc.lanes, LABELS, c);
    const msgs = renderMessages({ steps: sc.steps, revealedCount: v.count, newestIndex: v.newest, stepProgress: v.progress }, lanes.laneX, c);
    let out = `<text x="20" y="11.2" font-size="8.8" ${MONO} fill="${c.muted}">${esc(sc.title)}</text>` + lanes.markup + msgs.markup;
    out += `<rect x="20" y="368" width="680" height="46" rx="8" fill="${c.surface}" stroke="${v.done && !sc.ok ? c.bad : c.line}" stroke-width="1.2"/>`;
    if (!v.done) return out + `<text x="360" y="395" text-anchor="middle" font-size="12" ${MONO} fill="${c.muted}">…</text>`;
    const w = Math.round(sc.verdict.length * 5.6 + 22);
    out += `<rect x="30" y="382" width="${w}" height="18" rx="9" fill="${sc.ok ? c.ok : c.bad}"/><text x="${r(30 + w / 2)}" y="394.3" text-anchor="middle" font-size="9.8" font-weight="600" fill="#fff">${esc(sc.verdict)}</text>`;
    const lines = wrapText(sc.why, 84, 2);
    lines.forEach((l, i) => (out += `<text x="${w + 44}" y="${lines.length === 1 ? 394.5 : 387 + i * 14}" font-size="10" fill="${c.ink}">${esc(l)}</text>`));
    return out;
  }

  private keys(c: Theme): string {
    const k = this.moveK;
    const added = this.reduced || this.clock > 1;
    const colors = [c.accent, c.accent2, c.ok, c.warn];
    const moved = new Set(this.movedKeys);
    // slot of a key inside its shard's box, before and after the move
    const place = (own: number[]): Array<[number, number]> => {
      const n = [0, 0, 0, 0];
      return own.map((s) => {
        const i = n[s]++;
        return [SHARD_X(s) + 14 + (i % 6) * 22, 112 + Math.floor(i / 6) * 22];
      });
    };
    const p0 = place(this.before);
    const p1 = place(this.after);
    let out = `<text x="20" y="22" font-size="12" font-weight="600" fill="${c.ink}">${this.s.method === "mod" ? `shard = hash(user ID) % ${added ? 4 : 3}` : "shard = the next point on the ring after hash(user ID)"}</text>`;
    out += `<text x="20" y="40" font-size="9.6" fill="${c.muted}">${KEYS} keys, each coloured by the shard it started on</text>`;
    for (let s = 0; s < 4; s++) {
      const on = s < 3 || added;
      const count = (k >= 1 ? this.after : this.before).filter((x) => x === s).length;
      out += `<rect x="${SHARD_X(s)}" y="62" width="158" height="226" rx="10" fill="${c.surface}" stroke="${on ? (s === 3 ? c.warn : c.line) : c.line}" stroke-width="${s === 3 && on ? 1.8 : 1.3}"${on ? "" : ' stroke-dasharray="4 4" opacity="0.5"'}/>`;
      out += `<text x="${SHARD_X(s) + 14}" y="84" font-size="11" font-weight="600" fill="${on ? c.ink : c.muted}">Shard ${s + 1}${s === 3 && on ? " (new)" : ""}</text>`;
      if (on) out += `<text x="${SHARD_X(s) + 144}" y="84" text-anchor="end" font-size="9" ${MONO} fill="${c.muted}">${k > 0 && k < 1 ? "moving" : `${count} keys`}</text>`;
    }
    const order = this.movedKeys;
    this.before.forEach((s, i) => {
      const m = moved.has(i);
      // moved keys leave one after another; the others slide into their new slot at the end
      const rank = m ? order.indexOf(i) / Math.max(1, order.length) : 0.6;
      const q = clamp((k - rank * 0.75) / 0.25, 0, 1);
      const e = q * q * (3 - 2 * q);
      const x = p0[i][0] + (p1[i][0] - p0[i][0]) * e;
      const y = p0[i][1] + (p1[i][1] - p0[i][1]) * e - (m ? Math.sin(e * Math.PI) * 26 : 0);
      out += `<rect x="${r(x)}" y="${r(y)}" width="16" height="16" rx="4" fill="${colors[s]}" fill-opacity="${m && k > 0 ? 1 : 0.5}"${m && k > 0 ? ` stroke="${c.ink}" stroke-width="1.3"` : ""}/>`;
    });
    const n = Math.round(order.length * k);
    const share = n / KEYS;
    out += `<text x="20" y="322" font-size="11" fill="${c.ink}">Keys copied to another shard</text><text x="700" y="322" text-anchor="end" font-size="12" font-weight="600" ${MONO} fill="${share > 0.4 ? c.bad : c.ink}">${n} of ${KEYS} · ${Math.round(share * 100)}%</text>`;
    out += `<rect x="20" y="332" width="680" height="12" rx="6" fill="${c.lane}"/>`;
    if (n) out += `<rect x="20" y="332" width="${r(680 * share)}" height="12" rx="6" fill="${share > 0.4 ? c.bad : c.ok}"/>`;
    out += `<path d="M${20 + 170} 328 V350" stroke="${c.ink}" stroke-width="1.2"/><text x="190" y="364" text-anchor="middle" font-size="9" ${MONO} fill="${c.muted}">25%: the least possible for a fair share</text>`;
    out += `<text x="20" y="398" font-size="10.5" fill="${c.ink}">${this.s.method === "mod" ? "The divisor changed, so almost every answer changed, even between the old shards." : "The new shard takes over some stretches of the ring. Every other key stays where it was."}</text>`;
    return out;
  }
}
