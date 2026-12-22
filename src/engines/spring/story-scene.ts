/**
 * Explain diagram for single stories (`viewBox="0 0 720 420"`): one request on its way through the proxy, or two
 * requests that touch the same row. Scripted, unlike the live scene: each story shows one exact order of events.
 */
import type { Engine, EngineOptions, Theme } from "../types.ts";
import { MONO, clamp, esc, r, renderLanes, renderMessages, safeTheme, truncate, wrapText, type SeqStep } from "../sequence.ts";

export type StoryId =
  | "journey"
  | "commit"
  | "rollback"
  | "self"
  | "self-fixed"
  | "checked"
  | "checked-fixed"
  | "rollback-only"
  | "race"
  | "race-synchronized"
  | "race-sql"
  | "deadlock"
  | "deadlock-sorted";

type Lane = "browser" | "thread" | "controller" | "importer" | "proxy" | "service" | "audit" | "pool" | "db" | "payment" | "a" | "b";

const LABELS: Readonly<Record<Lane, string>> = {
  browser: "Browser",
  thread: "Tomcat thread",
  controller: "Controller",
  importer: "OrderImporter",
  proxy: "Spring’s proxy",
  service: "OrderService",
  audit: "AuditService",
  pool: "Pool",
  db: "Database",
  payment: "Payment",
  a: "Request A",
  b: "Request B",
};

interface Story {
  title: string;
  lanes: Lane[];
  steps: SeqStep[];
  end: { ok: boolean; label: string; db: string; text: string };
}

const s = (from: Lane, to: Lane, label: string, kind: SeqStep["kind"] = "call"): SeqStep => ({ from, to, label, kind });

const STORIES: Record<StoryId, Story> = {
  journey: {
    title: "POST /orders, everything it borrows",
    lanes: ["browser", "thread", "proxy", "service", "pool", "db"],
    steps: [
      s("browser", "thread", "POST /orders"),
      s("thread", "thread", "one of 200 threads is mine now", "note"),
      s("thread", "proxy", "controller calls placeOrder()"),
      s("proxy", "pool", "a connection, please"),
      s("pool", "proxy", "1 of 10", "reply"),
      s("proxy", "db", "BEGIN"),
      s("proxy", "service", "placeOrder()"),
      s("service", "db", "INSERT order"),
      s("service", "db", "UPDATE stock"),
      s("service", "proxy", "returns", "reply"),
      s("proxy", "db", "COMMIT", "fix"),
      s("proxy", "pool", "connection back"),
      s("thread", "browser", "201 Created", "reply"),
      s("thread", "thread", "thread free for the next request", "note"),
    ],
    end: { ok: true, label: "All given back", db: "order NEW · stock 41", text: "A thread, a connection and some heap: borrowed at the start, given back at the end." },
  },
  commit: {
    title: "The method returns normally",
    lanes: ["controller", "proxy", "service", "db"],
    steps: [
      s("controller", "proxy", "orders.placeOrder(cart)"),
      s("proxy", "db", "BEGIN"),
      s("proxy", "service", "placeOrder(cart)"),
      s("service", "db", "INSERT order"),
      s("service", "db", "UPDATE stock"),
      s("service", "proxy", "returns", "reply"),
      s("proxy", "db", "COMMIT", "fix"),
      s("proxy", "controller", "returns", "reply"),
    ],
    end: { ok: true, label: "Both saved", db: "order NEW · stock 41", text: "Your class has no transaction code. The proxy in front of it does." },
  },
  rollback: {
    title: "The method throws a RuntimeException",
    lanes: ["controller", "proxy", "service", "db"],
    steps: [
      s("controller", "proxy", "orders.placeOrder(cart)"),
      s("proxy", "db", "BEGIN"),
      s("proxy", "service", "placeOrder(cart)"),
      s("service", "db", "INSERT order"),
      s("service", "service", "throws IllegalStateException", "fail"),
      s("service", "proxy", "exception", "reply"),
      s("proxy", "db", "ROLLBACK", "fix"),
      s("proxy", "controller", "exception → 500", "reply"),
    ],
    end: { ok: true, label: "Nothing saved", db: "no order · stock 42", text: "The proxy sees the exception on its way out and rolls everything back." },
  },
  self: {
    title: "this.placeOrder(), called from the same class",
    lanes: ["controller", "proxy", "service", "db"],
    steps: [
      s("controller", "proxy", "orders.importAll(file)"),
      s("proxy", "service", "importAll(): not @Transactional, no BEGIN"),
      s("service", "service", "this.placeOrder(cart)", "event"),
      s("service", "service", "the proxy never sees this call", "note"),
      s("service", "db", "INSERT order: saved at once"),
      s("service", "service", "throws IllegalStateException", "fail"),
      s("service", "proxy", "exception", "reply"),
      s("proxy", "proxy", "no transaction to roll back", "fail"),
      s("proxy", "controller", "exception → 500", "reply"),
    ],
    end: { ok: false, label: "Half-made order saved", db: "order NEW · stock 42", text: "@Transactional is on the method, and it did nothing." },
  },
  "self-fixed": {
    title: "The same method, called on another bean",
    lanes: ["importer", "proxy", "service", "db"],
    steps: [
      s("importer", "proxy", "orders.placeOrder(cart)"),
      s("proxy", "db", "BEGIN"),
      s("proxy", "service", "placeOrder(cart)"),
      s("service", "db", "INSERT order"),
      s("service", "service", "throws IllegalStateException", "fail"),
      s("service", "proxy", "exception", "reply"),
      s("proxy", "db", "ROLLBACK", "fix"),
      s("proxy", "importer", "exception: go on with the next order", "reply"),
    ],
    end: { ok: true, label: "Nothing saved", db: "no order · stock 42", text: "The loop moved to its own class, so each call comes in through the proxy." },
  },
  checked: {
    title: "OutOfStockException extends Exception",
    lanes: ["controller", "proxy", "service", "db"],
    steps: [
      s("controller", "proxy", "orders.placeOrder(cart)"),
      s("proxy", "db", "BEGIN"),
      s("proxy", "service", "placeOrder(cart)"),
      s("service", "db", "INSERT order"),
      s("service", "db", "SELECT stock: 0 left"),
      s("service", "service", "throws OutOfStockException", "fail"),
      s("service", "proxy", "exception", "reply"),
      s("proxy", "proxy", "checked exception: a normal result", "note"),
      s("proxy", "db", "COMMIT", "fail"),
      s("proxy", "controller", "exception → 409 sold out", "reply"),
    ],
    end: { ok: false, label: "Half-made order saved", db: "order NEW · stock 0", text: "The customer reads “sold out”, and the order is in the database." },
  },
  "checked-fixed": {
    title: "@Transactional(rollbackFor = Exception.class)",
    lanes: ["controller", "proxy", "service", "db"],
    steps: [
      s("controller", "proxy", "orders.placeOrder(cart)"),
      s("proxy", "db", "BEGIN"),
      s("proxy", "service", "placeOrder(cart)"),
      s("service", "db", "INSERT order"),
      s("service", "db", "SELECT stock: 0 left"),
      s("service", "service", "throws OutOfStockException", "fail"),
      s("service", "proxy", "exception", "reply"),
      s("proxy", "db", "ROLLBACK", "fix"),
      s("proxy", "controller", "exception → 409 sold out", "reply"),
    ],
    end: { ok: true, label: "Nothing saved", db: "no order · stock 0", text: "Every exception rolls back now, checked or not." },
  },
  "rollback-only": {
    title: "try { audit.log() } catch, in one shared transaction",
    lanes: ["controller", "proxy", "service", "audit", "db"],
    steps: [
      s("controller", "proxy", "orders.placeOrder(cart)"),
      s("proxy", "db", "BEGIN"),
      s("proxy", "service", "placeOrder(cart)"),
      s("service", "db", "INSERT order"),
      s("service", "audit", "audit.log(): REQUIRED, joins in"),
      s("audit", "audit", "throws RuntimeException", "fail"),
      s("audit", "service", "its proxy marks it rollback-only", "reply"),
      s("service", "service", "catches it: “audit isn’t important”", "note"),
      s("service", "proxy", "returns normally", "reply"),
      s("proxy", "db", "ROLLBACK", "fail"),
      s("proxy", "controller", "UnexpectedRollbackException", "fail"),
    ],
    end: { ok: false, label: "The order is lost", db: "no order · stock 42", text: "There’s only one transaction. Once a part of it says “roll back”, nobody can take that back." },
  },
  race: {
    title: "One ticket left, two requests",
    lanes: ["a", "db", "b"],
    steps: [
      s("a", "db", "SELECT qty"),
      s("db", "a", "1", "reply"),
      s("b", "db", "SELECT qty"),
      s("db", "b", "1", "reply"),
      s("a", "db", "UPDATE SET qty = 0"),
      s("a", "db", "COMMIT", "fix"),
      s("b", "db", "UPDATE SET qty = 0"),
      s("b", "db", "COMMIT", "fail"),
    ],
    end: { ok: false, label: "Sold twice", db: "qty 0 · 2 tickets sold", text: "Both read 1 and both wrote 0. A’s sale is lost: that’s a lost update." },
  },
  "race-synchronized": {
    title: "synchronized around the read and the write",
    lanes: ["a", "db", "b"],
    steps: [
      s("a", "a", "enters synchronized", "event"),
      s("a", "db", "SELECT qty"),
      s("db", "a", "1", "reply"),
      s("a", "db", "UPDATE SET qty = 0 (not committed)"),
      s("a", "a", "leaves synchronized", "event"),
      s("b", "b", "enters synchronized", "event"),
      s("b", "db", "SELECT qty"),
      s("db", "b", "1: A hasn’t committed yet", "fail"),
      s("a", "db", "COMMIT, by the proxy, after the method"),
      s("b", "db", "UPDATE SET qty = 0, COMMIT", "fail"),
    ],
    end: { ok: false, label: "Sold twice", db: "qty 0 · 2 tickets sold", text: "The lock ends before the commit. And a second pod doesn’t have this lock at all." },
  },
  "race-sql": {
    title: "UPDATE stock SET qty = qty - 1 WHERE id = ? AND qty > 0",
    lanes: ["a", "db", "b"],
    steps: [
      s("a", "db", "UPDATE if qty > 0"),
      s("db", "a", "1 row changed, row locked", "reply"),
      s("b", "db", "UPDATE if qty > 0"),
      s("b", "b", "waits for A’s row lock", "note"),
      s("a", "db", "COMMIT", "fix"),
      s("db", "db", "checks qty > 0 again: it’s 0", "event"),
      s("db", "b", "0 rows changed", "reply"),
      s("b", "b", "“sold out”", "fix"),
    ],
    end: { ok: true, label: "Sold once", db: "qty 0 · 1 ticket sold", text: "Check and change are one step, under the database’s own lock. It works for any number of pods." },
  },
  deadlock: {
    title: "Two carts: A then B, and B then A",
    lanes: ["a", "db", "b"],
    steps: [
      s("a", "db", "UPDATE item 1: locked by A"),
      s("b", "db", "UPDATE item 2: locked by B"),
      s("a", "db", "UPDATE item 2"),
      s("a", "a", "waits for B", "note"),
      s("b", "db", "UPDATE item 1"),
      s("b", "b", "waits for A", "note"),
      s("db", "db", "1 s later: a circle", "event"),
      s("db", "b", "ERROR: deadlock detected", "fail"),
      s("db", "a", "item 2 is yours", "reply"),
      s("a", "db", "COMMIT", "fix"),
    ],
    end: { ok: false, label: "One request cancelled", db: "A saved · B rolled back", text: "Nobody did anything wrong alone. Together they waited in a circle." },
  },
  "deadlock-sorted": {
    title: "Both sort the items by ID first",
    lanes: ["a", "db", "b"],
    steps: [
      s("a", "db", "UPDATE item 1: locked by A"),
      s("b", "db", "UPDATE item 1"),
      s("b", "b", "waits for A", "note"),
      s("a", "db", "UPDATE item 2: locked by A"),
      s("a", "db", "COMMIT", "fix"),
      s("db", "b", "item 1 is yours", "reply"),
      s("b", "db", "UPDATE item 2: locked by B"),
      s("b", "db", "COMMIT", "fix"),
    ],
    end: { ok: true, label: "Both saved", db: "A saved · B saved", text: "B waits a few milliseconds at the first row, holding nothing that A needs." },
  },
};

export interface StorySceneState {
  story: StoryId;
  stepS: number;
  holdS: number;
}

export interface StoryMetrics {
  stepIndex: number;
  totalSteps: number;
  ok: boolean;
  label: string;
  db: string;
}

export class StoryScene implements Engine<StorySceneState> {
  readonly viewBox = "0 0 720 420";
  private readonly reduced: boolean;
  private clock = 0;
  private stepS = 1.1;
  private holdS = 4;
  private story: Story = STORIES.commit;

  constructor(options?: EngineOptions) {
    this.reduced = Boolean(options?.reducedMotion);
  }

  setState(st: Partial<StorySceneState>): void {
    this.story = STORIES[st.story ?? "commit"] ?? STORIES.commit;
    this.stepS = st.stepS && st.stepS > 0 ? st.stepS : 1.1;
    this.holdS = st.holdS ?? 4;
    this.clock = 0;
  }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.clock = (this.clock + dt) % (this.story.steps.length * this.stepS + this.holdS);
  }

  private reveal(): { count: number; newest: number | null; progress: number; done: boolean } {
    const n = this.story.steps.length;
    const done = this.reduced || this.clock >= n * this.stepS - 1e-9;
    if (done) return { count: n, newest: null, progress: 1, done };
    const i = Math.min(n - 1, Math.floor(this.clock / this.stepS + 1e-9));
    return { count: i + 1, newest: i, progress: clamp(this.clock / this.stepS - i, 0, 1), done };
  }

  render(theme: Theme): string {
    const c = safeTheme(theme);
    const v = this.reveal();
    const lanes = renderLanes(this.story.lanes, LABELS, c);
    const msgs = renderMessages({ steps: this.story.steps, revealedCount: v.count, newestIndex: v.newest, stepProgress: v.progress }, lanes.laneX, c);
    return `<text x="20" y="11.2" font-size="9" ${MONO} fill="${c.muted}">${esc(truncate(this.story.title, 110))}</text>` + lanes.markup + msgs.markup + this.card(c, v.done);
  }

  private card(c: Theme, done: boolean): string {
    const e = this.story.end;
    let out = `<rect x="20" y="368" width="680" height="46" rx="8" fill="${c.surface}" stroke="${done && !e.ok ? c.bad : c.line}" stroke-width="1.2"/>`;
    if (!done) return out + `<text x="360" y="395" text-anchor="middle" font-size="12" ${MONO} fill="${c.muted}">…</text>`;
    const w = Math.round(e.label.length * 5.4 + 20);
    out += `<rect x="30" y="374" width="${w}" height="18" rx="9" fill="${e.ok ? c.ok : c.bad}"/><text x="${r(30 + w / 2)}" y="386.3" text-anchor="middle" font-size="9.5" font-weight="600" fill="${c.surface}">${esc(e.label)}</text>`;
    out += `<text x="30" y="406" font-size="9" ${MONO} fill="${c.muted}">database: ${esc(e.db)}</text>`;
    const lines = wrapText(e.text, 72, 2);
    lines.forEach((l, i) => (out += `<text x="300" y="${lines.length === 1 ? 395 : 388 + i * 14}" font-size="9.8" fill="${e.ok ? c.ink : c.bad}">${esc(l)}</text>`));
    return out;
  }

  metrics(): StoryMetrics {
    const v = this.reveal();
    return { stepIndex: v.count - (v.done ? 0 : 1), totalSteps: this.story.steps.length, ok: this.story.end.ok, label: this.story.end.label, db: this.story.end.db };
  }

  describe(): string {
    return `${this.story.title}. ${this.story.end.text} In the end: ${this.story.end.db}.`;
  }
}

export const STORY_IDS = Object.keys(STORIES) as StoryId[];
