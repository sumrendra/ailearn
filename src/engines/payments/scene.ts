/**
 * Scene engine for the "How payments stay correct" Explain diagram (`viewBox="0 0 720 420"`).
 * Selects one checkout attempt from `simulate()` and plays its sequence diagram step by step.
 */
import {
  DEFAULT_CONFIG,
  NO_FAULTS,
  simulate,
  type Attempt,
  type Faults,
  type Lane,
  type PayConfig,
} from "./sim.ts";
import type { Engine, EngineOptions, Theme } from "../types.ts";
import { renderPayments } from "./scene-render.ts";

export interface PaymentsSceneState {
  config: Partial<PayConfig>;
  faults: Partial<Faults>;
  /** Which attempt to show: the first attempt (lowest id) that has this fault flag (e.g. "lostResponse"),
   *  or method "wallet"/"card" with no faults ("clean"), or an explicit attempt id. Default: first clean card attempt. */
  pick: { fault?: keyof Faults; clean?: "card" | "wallet"; id?: number };
  /** Seconds per revealed step (default 0.9) and pause at the end before looping (default 3). */
  stepS: number;
  holdS: number;
}

export interface PaymentsSceneMetrics {
  outcome: Attempt["outcome"];
  incidents: number;
  charges: number;
  latencyMs: number;
  stepIndex: number;
  totalSteps: number;
}

export interface PaymentsBannerView {
  text: string;
  tone: "muted" | "warn" | "bad" | "accent";
}

export interface PaymentsSceneView {
  t: number;
  stepS: number;
  holdS: number;
  reducedMotion: boolean;
  attempt: Attempt;
  lanes: Lane[];
  revealedCount: number;
  newestIndex: number | null;
  stepProgress: number;
  allRevealed: boolean;
  cardCharges: number;
  banner: PaymentsBannerView;
}

export const LANE_ORDER: readonly Lane[] = [
  "customer",
  "api",
  "db",
  "psp",
  "webhook",
  "kafka",
  "fulfilment",
  "email",
  "wallet",
  "ledger",
  "recon",
];

const FAULT_ORDER: readonly (keyof Faults)[] = [
  "lostResponse",
  "doubleClick",
  "pspBrownout",
  "webhookDup",
  "webhookOutOfOrder",
  "crashAfterCommit",
  "redelivery",
  "outOfStock",
  "concurrentDebit",
];

const FAULT_PHRASE: Readonly<Record<keyof Faults, string>> = {
  lostResponse: "the PSP’s response is lost",
  doubleClick: "double click",
  pspBrownout: "PSP brownout",
  webhookDup: "duplicate webhook",
  webhookOutOfOrder: "stale webhook",
  crashAfterCommit: "crash after commit",
  redelivery: "consumer redelivery",
  outOfStock: "out of stock",
  concurrentDebit: "concurrent debits",
};

const FAULT_SHORT: Readonly<Record<keyof Faults, string>> = {
  lostResponse: "response lost",
  doubleClick: "double click",
  pspBrownout: "brownout",
  webhookDup: "dup webhook",
  webhookOutOfOrder: "stale webhook",
  crashAfterCommit: "crash",
  redelivery: "redelivery",
  outOfStock: "out of stock",
  concurrentDebit: "concurrent debits",
};

const DEFAULT_STEP_S = 0.9;
const DEFAULT_HOLD_S = 3;
const EPS = 1e-9;

function hasAnyFault(attempt: Attempt): boolean {
  for (const k of FAULT_ORDER) {
    if (attempt.faults[k]) return true;
  }
  return false;
}

function selectAttempt(attempts: readonly Attempt[], pick: PaymentsSceneState["pick"]): Attempt {
  if (pick.id !== undefined) {
    const byId = attempts.find((a) => a.id === pick.id);
    if (byId) return byId;
  }
  if (pick.fault !== undefined) {
    const faultKey = pick.fault;
    const byFault = attempts.find((a) => Boolean(a.faults[faultKey]));
    if (byFault) return byFault;
  }
  const method = pick.clean ?? "card";
  const cleanMatch = attempts.find((a) => a.method === method && !hasAnyFault(a));
  if (cleanMatch) return cleanMatch;
  const methodMatch = attempts.find((a) => a.method === method);
  return methodMatch ?? attempts[0];
}

function collectLanes(attempt: Attempt): Lane[] {
  const used = new Set<Lane>();
  for (const step of attempt.steps) {
    used.add(step.from);
    used.add(step.to);
  }
  return LANE_ORDER.filter((lane) => used.has(lane));
}

function countCardCharges(attempt: Attempt): number {
  let count = 0;
  for (const step of attempt.steps) {
    if (step.label.startsWith("charged") || step.label === "card charged") {
      count++;
    }
  }
  return count;
}

function computeBanner(attempt: Attempt): PaymentsBannerView {
  const active = FAULT_ORDER.filter((k) => Boolean(attempt.faults[k]));
  if (active.length === 0) {
    return { text: "No faults", tone: "muted" };
  }
  const tone: PaymentsBannerView["tone"] = attempt.incidents.length > 0 ? "bad" : "warn";
  if (active.length === 1) {
    return { text: `Fault: ${FAULT_PHRASE[active[0]]}`, tone };
  }
  return { text: `Faults: ${active.map((k) => FAULT_SHORT[k]).join(" + ")}`, tone };
}

function formatOutcome(outcome: Attempt["outcome"]): string {
  switch (outcome) {
    case "paid":
      return "Paid";
    case "refunded":
      return "Refunded";
    case "failed":
      return "Failed";
    case "unknown":
      return "Money in limbo";
  }
}

export class PaymentsScene implements Engine<PaymentsSceneState> {
  readonly viewBox = "0 0 720 420";

  private readonly reduced: boolean;
  private cfg: PayConfig = { ...DEFAULT_CONFIG };
  private faults: Faults = { ...NO_FAULTS };
  private pick: PaymentsSceneState["pick"] = { clean: "card" };
  private stepS = DEFAULT_STEP_S;
  private holdS = DEFAULT_HOLD_S;
  private clock = 0;

  private attempt!: Attempt;
  private lanes: Lane[] = [];
  private cardCharges = 0;
  private labelCharges = 0;
  private banner: PaymentsBannerView = { text: "No faults", tone: "muted" };

  constructor(options?: EngineOptions) {
    this.reduced = Boolean(options?.reducedMotion);
    this.setState({});
  }

  setState(state: Partial<PaymentsSceneState>): void {
    this.cfg = { ...DEFAULT_CONFIG, ...state.config };
    const mergedFaults: Faults = { ...NO_FAULTS, ...state.faults };
    this.pick = state.pick ? { ...state.pick } : { clean: "card" };
    if (this.pick.fault !== undefined && mergedFaults[this.pick.fault] <= 0) {
      mergedFaults[this.pick.fault] = 1;
    }
    this.faults = mergedFaults;
    this.stepS =
      typeof state.stepS === "number" && Number.isFinite(state.stepS) && state.stepS > 0
        ? state.stepS
        : DEFAULT_STEP_S;
    this.holdS =
      typeof state.holdS === "number" && Number.isFinite(state.holdS) && state.holdS >= 0
        ? state.holdS
        : DEFAULT_HOLD_S;
    this.clock = 0;

    const { attempts } = simulate(this.cfg, this.faults);
    this.attempt = selectAttempt(attempts, this.pick);
    this.lanes = collectLanes(this.attempt);
    this.cardCharges = countCardCharges(this.attempt);
    this.labelCharges = this.attempt.steps.filter((s) => s.label.startsWith("charged")).length;
    this.banner = computeBanner(this.attempt);
  }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const totalDuration = this.attempt.steps.length * this.stepS + this.holdS;
    if (totalDuration <= 0) return;
    this.clock += dt;
    if (this.clock >= totalDuration - EPS) {
      this.clock = this.clock % totalDuration;
      if (Math.abs(this.clock - totalDuration) <= EPS) this.clock = 0;
    }
  }

  view(): PaymentsSceneView {
    const totalSteps = this.attempt.steps.length;
    const revealDuration = totalSteps * this.stepS;
    const allRevealed = this.reduced || totalSteps === 0 || this.clock >= revealDuration - EPS;

    let revealedCount = totalSteps;
    let newestIndex: number | null = null;
    let stepProgress = 1;

    if (!allRevealed && totalSteps > 0) {
      const idx = Math.min(totalSteps - 1, Math.floor((this.clock + EPS) / this.stepS));
      revealedCount = idx + 1;
      newestIndex = idx;
      const localT = this.clock - idx * this.stepS;
      stepProgress = Math.max(0, Math.min(1, localT / this.stepS));
    }

    return {
      t: this.clock,
      stepS: this.stepS,
      holdS: this.holdS,
      reducedMotion: this.reduced,
      attempt: this.attempt,
      lanes: [...this.lanes],
      revealedCount,
      newestIndex,
      stepProgress,
      allRevealed,
      cardCharges: this.cardCharges,
      banner: { ...this.banner },
    };
  }

  render(theme: Theme): string {
    return renderPayments(this.view(), theme);
  }

  metrics(): PaymentsSceneMetrics {
    const totalSteps = this.attempt.steps.length;
    const revealDuration = totalSteps * this.stepS;
    const allRevealed = this.reduced || totalSteps === 0 || this.clock >= revealDuration - EPS;
    const stepIndex = allRevealed
      ? totalSteps
      : Math.min(totalSteps - 1, Math.floor((this.clock + EPS) / this.stepS));

    return {
      outcome: this.attempt.outcome,
      incidents: this.attempt.incidents.length,
      charges: this.labelCharges,
      latencyMs: this.attempt.latencyMs,
      stepIndex,
      totalSteps,
    };
  }

  describe(): string {
    const a = this.attempt;
    const methodLabel = a.method === "wallet" ? "Wallet" : "Card";
    const amountStr = `$${(a.amountCents / 100).toFixed(2)}`;
    const activeFaults = FAULT_ORDER.filter((k) => Boolean(a.faults[k]));
    const faultSummary =
      activeFaults.length === 0
        ? "with no injected faults"
        : `with ${activeFaults.map((k) => FAULT_PHRASE[k]).join(" and ")}`;

    const outcomeLabel = formatOutcome(a.outcome);
    const incidentText = a.incidents[0]?.detail ?? "No incidents.";
    return `${methodLabel} checkout (${amountStr}) ${faultSummary}. Outcome: ${outcomeLabel} (${a.latencyMs} ms). ${incidentText}`;
  }
}
