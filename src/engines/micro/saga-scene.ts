/**
 * "One order, many databases" Explain diagram: one real order from `simulate()`, played as a sequence diagram
 * (`viewBox="0 0 720 420"`). The loyalty lookup and the gateway hop are left out, to keep the saga in view.
 */
import type { Engine, EngineOptions, Theme } from "../types.ts";
import { MONO, clamp, esc, r, renderLanes, renderMessages, safeTheme, truncate, wrapText } from "../sequence.ts";
import { DEFAULT_CONFIG, NO_FAULTS, simulate, type Faults, type IncidentType, type Lane, type MicroConfig, type Order, type Step } from "./sim.ts";

export interface SagaSceneState {
  config: Partial<MicroConfig>;
  faults: Partial<Faults>;
  /** Show the first order that has all of these faults (default: the first order without any). */
  pick: ReadonlyArray<keyof Faults>;
  stepS: number;
  holdS: number;
}

type SagaLane = Exclude<Lane, "gateway" | "loyalty">;
const LANES: readonly SagaLane[] = ["customer", "order", "inventory", "payment", "shipping", "kafka", "email"];
const LABELS: Readonly<Record<SagaLane, string>> = { customer: "Customer", order: "Order", inventory: "Inventory", payment: "Payment", shipping: "Shipping", kafka: "Kafka", email: "Email" };

const FAULT_TEXT: Partial<Record<keyof Faults, string>> = {
  shipRejects: "Shipping can’t deliver",
  crash: "Payment crashes after the charge",
  duplicate: "a message arrives twice",
  refundFails: "the refund call fails",
  cancel: "the customer cancels midway",
  schemaDeploy: "Payment renamed a field",
  declines: "the card is declined",
};

const VERDICT: Record<IncidentType, string> = {
  failed: "Checkout failed",
  slow: "Slow",
  "told-failed": "Charged, told “failed”",
  charged: "Charged, no parcel",
  stuck: "Stuck in PENDING",
  duplicate: "Done twice",
  "cancelled-shipped": "Refunded and shipped",
};

/** Drop the gateway and loyalty hops: the customer talks to the Order service. */
function simplify(steps: readonly Step[]): Step[] {
  return steps
    .filter((s) => s.from !== "loyalty" && s.to !== "loyalty" && !(s.from === "gateway" && s.to !== "customer"))
    .map((s) => ({ ...s, from: s.from === "gateway" ? "order" : s.from, to: s.to === "gateway" ? "order" : s.to }));
}

export interface SagaMetrics {
  stepIndex: number;
  totalSteps: number;
  status: string;
  charges: number;
  refunds: number;
  shipments: number;
  incident: IncidentType | null;
}

export class SagaScene implements Engine<SagaSceneState> {
  readonly viewBox = "0 0 720 420";
  private readonly reduced: boolean;
  private clock = 0;
  private stepS = 0.9;
  private holdS = 3.5;
  private order!: Order;
  private steps: Step[] = [];
  private lanes: SagaLane[] = [];
  private cfg: MicroConfig = DEFAULT_CONFIG;
  private active: Array<keyof Faults> = [];

  constructor(options?: EngineOptions) {
    this.reduced = Boolean(options?.reducedMotion);
    this.setState({});
  }

  setState(s: Partial<SagaSceneState>): void {
    this.cfg = { ...DEFAULT_CONFIG, gatewayRetry: false, email: "event", ...s.config };
    const faults: Faults = { ...NO_FAULTS, ...s.faults };
    this.stepS = s.stepS && s.stepS > 0 ? s.stepS : 0.9;
    this.holdS = s.holdS ?? 3.5;
    this.clock = 0;
    const { orders } = simulate(this.cfg, faults, { durationS: 30, window: [0, 30] });
    const pick = s.pick ?? [];
    this.order = (pick.length ? orders.find((o) => pick.every((f) => o.faults[f])) : orders.find((o) => !Object.keys(o.faults).length)) ?? orders[0];
    this.active = (Object.keys(this.order.faults) as Array<keyof Faults>).filter((f) => this.order.faults[f] && FAULT_TEXT[f]);
    this.steps = simplify(this.order.steps);
    const used = new Set(this.steps.flatMap((x) => [x.from, x.to]));
    this.lanes = LANES.filter((l) => used.has(l));
  }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.clock = (this.clock + dt) % (this.steps.length * this.stepS + this.holdS);
  }

  private reveal(): { count: number; newest: number | null; progress: number; done: boolean } {
    const n = this.steps.length;
    const done = this.reduced || this.clock >= n * this.stepS - 1e-9;
    if (done) return { count: n, newest: null, progress: 1, done };
    const i = Math.min(n - 1, Math.floor(this.clock / this.stepS + 1e-9));
    return { count: i + 1, newest: i, progress: clamp(this.clock / this.stepS - i, 0, 1), done };
  }

  render(theme: Theme): string {
    const c = safeTheme(theme);
    const v = this.reveal();
    const lanes = renderLanes(this.lanes, LABELS, c);
    const msgs = renderMessages({ steps: this.steps, revealedCount: v.count, newestIndex: v.newest, stepProgress: v.progress }, lanes.laneX, c);
    return this.header(c, msgs.hiddenEarlier) + lanes.markup + msgs.markup + this.card(c, v.done);
  }

  private header(c: Theme, hidden: number): string {
    const style = this.cfg.saga === "none" ? "No saga: calls in a row" : this.cfg.saga === "choreography" ? "Saga by choreography" : "Saga by orchestration";
    const left = `${style} · $${this.order.amount}${hidden ? ` · +${hidden} earlier` : ""}`;
    const text = truncate(this.active.length ? this.active.map((f) => FAULT_TEXT[f]).join(" + ") : "Nothing goes wrong", 72);
    const w = clamp(Math.round(text.length * 4.8 + 16), 68, 430);
    const bad = this.order.incidents.length > 0;
    const on = this.active.length > 0;
    return (
      `<text x="20" y="11.2" font-size="8.6" ${MONO} fill="${c.muted}">${esc(left)}</text>` +
      `<rect x="${r(700 - w)}" y="2" width="${w}" height="13" rx="6.5" fill="${!on ? c.lane : bad ? c.bad : c.warn}"/>` +
      `<text x="${r(700 - w / 2)}" y="11" text-anchor="middle" font-size="8.4" font-weight="600" fill="${on ? c.surface : c.muted}">${esc(text)}</text>`
    );
  }

  /** The four databases' final word on this order: do they agree? */
  private card(c: Theme, done: boolean): string {
    const o = this.order;
    const inc = o.incidents[0];
    let out = `<rect x="20" y="368" width="680" height="46" rx="8" fill="${c.surface}" stroke="${done && inc ? c.bad : c.line}" stroke-width="1.2"/>`;
    if (!done) return out + `<text x="360" y="395" text-anchor="middle" font-size="12" ${MONO} fill="${c.muted}">…</text>`;
    const label = inc ? VERDICT[inc.type] : o.status === "CANCELLED" ? "Cleanly undone" : "All services agree";
    const w = Math.round(label.length * 5.4 + 20);
    out += `<rect x="30" y="374" width="${w}" height="18" rx="9" fill="${inc ? c.bad : c.ok}"/><text x="${r(30 + w / 2)}" y="386.3" text-anchor="middle" font-size="9.5" font-weight="600" fill="${c.surface}">${esc(label)}</text>`;
    const facts = [`order ${o.status}`, o.charges ? `charged ${o.charges}×${o.refunds ? `, refunded ${o.refunds}×` : ""}` : "not charged", o.shipments > 0 ? `${o.shipments} parcel${o.shipments > 1 ? "s" : ""}` : "no parcel"].join(" · ");
    out += `<text x="30" y="406" font-size="9" ${MONO} fill="${c.muted}">${esc(facts)}</text>`;
    const lines = wrapText(inc ? inc.detail : o.manual ? "Handed to a person." : "Every service’s database tells the same story.", 62, 2);
    lines.forEach((l, i) => {
      out += `<text x="350" y="${lines.length === 1 ? 395 : 388 + i * 14}" font-size="9.6" fill="${inc ? c.bad : c.ok}">${esc(l)}</text>`;
    });
    return out;
  }

  metrics(): SagaMetrics {
    const v = this.reveal();
    const o = this.order;
    return { stepIndex: v.count - (v.done ? 0 : 1), totalSteps: this.steps.length, status: o.status, charges: o.charges, refunds: o.refunds, shipments: o.shipments, incident: o.incidents[0]?.type ?? null };
  }

  describe(): string {
    const o = this.order;
    const how = this.cfg.saga === "none" ? "Checkout calls each service in turn" : this.cfg.saga === "choreography" ? "Each service reacts to the previous one’s event" : "The Order service tells each service what to do";
    const fault = this.active.length ? ` This time, ${this.active.map((f) => FAULT_TEXT[f]).join(" and ")}.` : "";
    return `${how}.${fault} The order ends ${o.status}. ${o.incidents[0]?.detail ?? "All services agree."}`;
  }
}
