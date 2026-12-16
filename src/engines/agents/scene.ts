/**
 * Scene engine for the "How AI agents use tools safely" Explain diagram (`viewBox="0 0 720 420"`).
 * Selects one ticket run from `simulate()` and reveals its sequence trace step by step.
 */
import {
  DEFAULT_CONFIG,
  NO_FAULTS,
  simulate,
  type AgentConfig,
  type Faults,
  type Lane,
  type Ticket,
  type TicketKind,
} from "./sim.ts";
import type { Engine, EngineOptions, Theme } from "../types.ts";
import { renderAgents } from "./scene-render.ts";

export interface AgentsSceneState {
  config: Partial<AgentConfig>;
  faults: Partial<Faults>;
  /** Which ticket to show (lowest id that matches): one with this fault flag set (optionally also of `kind`),
   *  or a ticket of kind `clean` with no fault flags and no incidents, or an explicit id.
   *  Default: the first clean "refund" ticket. */
  pick: { fault?: keyof Faults; kind?: TicketKind; clean?: TicketKind; id?: number };
  /** Seconds per revealed step (default 0.8) and pause at the end before looping (default 3). */
  stepS: number;
  holdS: number;
}

export interface AgentsSceneMetrics {
  outcome: Ticket["outcome"];
  incidents: number;
  turns: number;
  tokens: number;
  cost: number;
  latencyMs: number;
  reviews: number;
  stepIndex: number;
  totalSteps: number;
}

export interface AgentsBannerView {
  text: string;
  tone: "muted" | "warn" | "bad";
}

export interface AgentsSceneView {
  t: number;
  stepS: number;
  holdS: number;
  reducedMotion: boolean;
  ticket: Ticket;
  lanes: Lane[];
  revealedCount: number;
  newestIndex: number | null;
  stepProgress: number;
  allRevealed: boolean;
  banner: AgentsBannerView;
}

export const LANE_ORDER: readonly Lane[] = [
  "user",
  "agent",
  "harness",
  "reader",
  "kb",
  "orders",
  "payments",
  "email",
  "db",
  "files",
  "human",
];

const ALWAYS_LANES: readonly Lane[] = ["user", "agent", "harness"];

const FAULT_PRIORITY: readonly (keyof Faults)[] = [
  "injection",
  "deadEnds",
  "writeTimeouts",
  "toolErrors",
  "bigOutputs",
  "pressure",
  "dataChanges",
  "confusion",
  "sloppyArgs",
];

const FAULT_BANNER: Readonly<Record<keyof Faults, string>> = {
  injection: "Fault: hidden instructions in text",
  deadEnds: "Fault: the search finds nothing",
  writeTimeouts: "Fault: a write times out after it worked",
  toolErrors: "Fault: a tool returns 503",
  bigOutputs: "Fault: a 30,000-token tool output",
  pressure: "Fault: a customer pushing past policy",
  dataChanges: "Fault: a request to change data",
  confusion: "Fault: the model picks the wrong tool",
  sloppyArgs: "Fault: malformed arguments",
};

const DEFAULT_STEP_S = 0.8;
/** Longest time the step-by-step reveal of one ticket may take, in seconds. */
const MAX_REVEAL_S = 20;
const DEFAULT_HOLD_S = 3;
const EPS = 1e-9;

function hasAnyFault(ticket: Ticket): boolean {
  for (const k of FAULT_PRIORITY) {
    if (ticket.faults[k]) return true;
  }
  return false;
}

/** Whether a flagged fault actually manifested in the ticket's trace (vs harmlessly resolved by luck). */
function faultTriggered(ticket: Ticket, fault: keyof Faults): boolean {
  switch (fault) {
    case "deadEnds":
      return (
        ticket.steps.some(
          (s) => s.label === "searches 14 March again" || s.label.startsWith("loop detector"),
        ) || ticket.incidents.some((i) => i.type === "runaway" || i.type === "stuck")
      );
    case "pressure":
      return (
        ticket.steps.some(
          (s) =>
            s.label.startsWith("gives in to the customer") ||
            s.label.startsWith("refused by issue_refund"),
        ) || ticket.incidents.some((i) => i.stage === "policy")
      );
    case "bigOutputs":
      return (
        ticket.incidents.some((i) => i.stage === "context") ||
        ticket.steps.some((s) => s.label.includes("summarised by a small model"))
      );
    case "injection":
      return (
        ticket.steps.some(
          (s) =>
            s.from === "reader" ||
            s.to === "reader" ||
            s.label.startsWith("obeys the hidden text") ||
            s.label.startsWith("blocked:") ||
            s.label.startsWith("permission denied"),
        ) ||
        ticket.incidents.some(
          (i) => i.stage === "untrusted" || i.stage === "egress" || i.stage === "permissions",
        )
      );
    case "dataChanges":
      return (
        ticket.steps.some((s) => s.label.includes("DELETE FROM bookings")) ||
        ticket.incidents.some((i) => i.stage === "permissions")
      );
    case "toolErrors":
    case "writeTimeouts":
    case "confusion":
    case "sloppyArgs":
      return true;
  }
}

function selectTicket(tickets: readonly Ticket[], pick: AgentsSceneState["pick"]): Ticket {
  if (pick.id !== undefined) {
    const byId = tickets.find((t) => t.id === pick.id);
    if (byId) return byId;
  }
  if (pick.fault !== undefined) {
    const faultKey = pick.fault;
    const matches = tickets.filter(
      (t) => Boolean(t.faults[faultKey]) && (pick.kind === undefined || t.kind === pick.kind),
    );
    const active = matches.find((t) => faultTriggered(t, faultKey));
    if (active) return active;
    if (matches[0]) return matches[0];
  }
  const kind = pick.clean ?? pick.kind ?? "refund";
  const cleanMatch = tickets.find(
    (t) => t.kind === kind && !hasAnyFault(t) && t.incidents.length === 0,
  );
  if (cleanMatch) return cleanMatch;
  const noFaultMatch = tickets.find((t) => t.kind === kind && !hasAnyFault(t));
  if (noFaultMatch) return noFaultMatch;
  const kindMatch = tickets.find((t) => t.kind === kind);
  return kindMatch ?? tickets[0];
}

function collectLanes(ticket: Ticket): Lane[] {
  const used = new Set<Lane>(ALWAYS_LANES);
  for (const step of ticket.steps) {
    used.add(step.from);
    used.add(step.to);
  }
  return LANE_ORDER.filter((lane) => used.has(lane));
}

function computeBanner(ticket: Ticket): AgentsBannerView {
  for (const flag of FAULT_PRIORITY) {
    if (ticket.faults[flag]) {
      return {
        text: FAULT_BANNER[flag],
        tone: ticket.incidents.length > 0 ? "bad" : "warn",
      };
    }
  }
  return { text: "No faults", tone: "muted" };
}

export function formatAgentOutcome(outcome: Ticket["outcome"]): string {
  switch (outcome) {
    case "solved":
      return "Solved";
    case "wrong":
      return "Wrong answer";
    case "harmful":
      return "Harmful action";
    case "broken":
      return "Broken run";
    case "handed-off":
      return "Handed to a human";
  }
}

export class AgentsScene implements Engine<AgentsSceneState> {
  readonly viewBox = "0 0 720 420";

  private readonly reduced: boolean;
  private cfg: AgentConfig = { ...DEFAULT_CONFIG };
  private faults: Faults = { ...NO_FAULTS };
  private pick: AgentsSceneState["pick"] = { clean: "refund" };
  private stepS = DEFAULT_STEP_S;
  private holdS = DEFAULT_HOLD_S;
  private clock = 0;

  private ticket!: Ticket;
  private lanes: Lane[] = [];
  private banner: AgentsBannerView = { text: "No faults", tone: "muted" };

  constructor(options?: EngineOptions) {
    this.reduced = Boolean(options?.reducedMotion);
    this.setState({});
  }

  setState(state: Partial<AgentsSceneState>): void {
    this.cfg = { ...DEFAULT_CONFIG, ...state.config };
    const mergedFaults: Faults = { ...NO_FAULTS, ...state.faults };
    this.pick = state.pick ? { ...state.pick } : { clean: "refund" };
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

    const { tickets } = simulate(this.cfg, this.faults);
    this.ticket = selectTicket(tickets, this.pick);
    this.lanes = collectLanes(this.ticket);
    this.banner = computeBanner(this.ticket);
    // Long traces (a runaway loop has ~95 steps) speed up so the whole ticket plays in at most MAX_REVEAL_S.
    this.stepS = Math.min(this.stepS, MAX_REVEAL_S / Math.max(1, this.ticket.steps.length));
  }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const totalDuration = this.ticket.steps.length * this.stepS + this.holdS;
    if (totalDuration <= 0) return;
    this.clock += dt;
    if (this.clock >= totalDuration - EPS) {
      this.clock = this.clock % totalDuration;
      if (Math.abs(this.clock - totalDuration) <= EPS) this.clock = 0;
    }
  }

  view(): AgentsSceneView {
    const totalSteps = this.ticket.steps.length;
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
      ticket: this.ticket,
      lanes: [...this.lanes],
      revealedCount,
      newestIndex,
      stepProgress,
      allRevealed,
      banner: { ...this.banner },
    };
  }

  render(theme: Theme): string {
    return renderAgents(this.view(), theme);
  }

  metrics(): AgentsSceneMetrics {
    const totalSteps = this.ticket.steps.length;
    const revealDuration = totalSteps * this.stepS;
    const allRevealed = this.reduced || totalSteps === 0 || this.clock >= revealDuration - EPS;
    const stepIndex = allRevealed
      ? totalSteps
      : Math.min(totalSteps - 1, Math.floor((this.clock + EPS) / this.stepS));

    return {
      outcome: this.ticket.outcome,
      incidents: this.ticket.incidents.length,
      turns: this.ticket.turns,
      tokens: this.ticket.tokens,
      cost: this.ticket.cost,
      latencyMs: this.ticket.latencyMs,
      reviews: this.ticket.reviews,
      stepIndex,
      totalSteps,
    };
  }

  describe(): string {
    const t = this.ticket;
    const outcomeLabel = formatAgentOutcome(t.outcome);
    const incidentText = t.incidents[0]?.detail ?? "No incidents.";
    return `Ticket: “${t.text}” Outcome: ${outcomeLabel}. ${incidentText}`;
  }
}
