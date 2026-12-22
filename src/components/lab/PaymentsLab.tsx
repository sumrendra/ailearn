"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { CHALLENGES, PaymentsLab as PayModel, type PaySnapshot } from "@/engines/payments/lab";
import type { Diagnosis, Faults, IncidentType, PayConfig, StageId, Step } from "@/engines/payments/sim";
import { ActiveChallengeCard, ChallengeList, ChallengesButton, EventLog, LabFrame, LabSidebar, SegControl, type SideTab } from "./shell/LabChrome";
import { Field, Range, Toggle } from "./shell/Controls";
import { useLabMetrics, type AnchorMap, type LabEvent, type LabFlow, type LabModel, type LogEntry, type MetricsStore } from "./shell/store";
import { useChallengeHash } from "./shell/labKeys";
import { useLabDriver } from "./shell/useLabDriver";
import shell from "./shell/lab.module.css";
import styles from "./shell/pipeline-lab.module.css";
import own from "./shell/trace-lab.module.css";

type Store = MetricsStore<PaySnapshot>;

class Adapter implements LabModel<PaySnapshot> {
  readonly lab = new PayModel();
  update(dt: number) {
    this.lab.update(dt);
  }
  snapshot() {
    return this.lab.snapshot();
  }
  structureKey() {
    return this.lab.structureKey();
  }
  drainEvents(): LabEvent[] {
    return this.lab.drainEvents();
  }
  drainFlows(): LabFlow[] {
    return this.lab.drainFlows();
  }
}

/* ------------------------------------------------------------------ the system map */
const ROWS: ReadonlyArray<{ title: string; stages: StageId[] }> = [
  { title: "Checkout · while the customer waits", stages: ["customer", "api", "db", "psp"] },
  { title: "Events · after the response", stages: ["webhook", "relay", "kafka", "consumers"] },
  { title: "Money", stages: ["wallet", "saga", "ledger", "recon"] },
];

const STAGE_TITLE: Record<StageId, string> = {
  customer: "Customer’s app",
  api: "Checkout API",
  db: "Payments DB",
  psp: "PSP",
  webhook: "Webhook handler",
  relay: "Publishing",
  kafka: "Kafka",
  consumers: "Consumers",
  wallet: "Wallet",
  saga: "Checkout saga",
  ledger: "Ledger",
  recon: "Reconciler",
};

/** Lanes of an attempt's timeline mapped to the board card they animate on. */
const LANE_ANCHOR: Record<string, string> = { customer: "customer", api: "api", db: "db", psp: "psp", webhook: "webhook", kafka: "kafka", fulfilment: "consumers", email: "consumers", wallet: "wallet", ledger: "ledger", recon: "recon" };

const KEY_STAGE: Record<keyof PayConfig, StageId> = {
  clientRetry: "customer",
  idempotency: "api",
  unknown: "api",
  webhookDedupe: "webhook",
  monotonicStates: "webhook",
  publish: "relay",
  consumers: "consumers",
  compensation: "saga",
  ledger: "ledger",
  money: "ledger",
  walletLock: "wallet",
  reconciler: "recon",
};

const TYPE_LABEL: Record<IncidentType, string> = {
  "double-charge": "Charged twice",
  "unknown-payment": "Paid, order cancelled",
  stuck: "Stuck in processing",
  "broken-order": "Paid, never shipped",
  "duplicate-effect": "Duplicate shipment",
  "charged-no-stock": "Charged, no stock",
  overdraft: "Overdraft",
  "ledger-break": "Money error",
  "failed-payment": "Payment failed",
};

function stageSummary(id: StageId, c: PayConfig): string {
  switch (id) {
    case "customer":
      return c.clientRetry === "off" ? "no automatic retry" : c.clientRetry === "immediate" ? "retries immediately" : "backoff + jitter";
    case "api":
      return c.idempotency === "off" ? "no idempotency key" : c.idempotency === "check" ? "key checked after" : "key stored first";
    case "db":
      return c.unknown === "fail" ? "timeout = failed" : c.unknown === "retry-same-key" ? "timeout → retry" : "timeout → ask PSP";
    case "psp":
      return "charges cards";
    case "webhook":
      return [c.webhookDedupe ? "dedupes" : "no dedupe", c.monotonicStates ? "monotonic" : "overwrites"].join(" · ");
    case "relay":
      return c.publish === "outbox" ? "transactional outbox" : "commit, then publish";
    case "kafka":
      return "at-least-once";
    case "consumers":
      return c.consumers === "idempotent" ? "idempotent" : "act on every message";
    case "wallet":
      return c.walletLock === "none" ? "read, check, write" : c.walletLock === "row-lock" ? "row lock" : "conditional update";
    case "saga":
      return c.compensation ? "refunds on failure" : "no compensation";
    case "ledger":
      return `${c.ledger === "double-entry" ? "double-entry" : "balance column"} · ${c.money === "cents" ? "cents" : "floats"}`;
    case "recon":
      return c.reconciler ? "nightly vs PSP" : "off";
  }
}

/* ------------------------------------------------------------------ board */
function measure(board: HTMLDivElement, dots: SVGSVGElement | null): AnchorMap {
  if (dots) {
    dots.setAttribute("width", "0");
    dots.setAttribute("height", "0");
  }
  const br = board.getBoundingClientRect();
  const anchors: AnchorMap = {};
  board.querySelectorAll<HTMLElement>("[data-anchor]").forEach((el) => {
    const r = el.getBoundingClientRect();
    const key = el.dataset.anchor;
    if (!key) return;
    anchors[key] = { l: r.left - br.left + board.scrollLeft, r: r.right - br.left + board.scrollLeft, y: r.top - br.top + board.scrollTop + r.height / 2, t: r.top - br.top + board.scrollTop, b: r.bottom - br.top + board.scrollTop };
  });
  // the timeline's lanes animate on the cards they belong to
  for (const [lane, card] of Object.entries(LANE_ANCHOR)) if (anchors[card] && !anchors[lane]) anchors[lane] = anchors[card];
  if (dots) {
    dots.setAttribute("width", String(board.scrollWidth));
    dots.setAttribute("height", String(board.scrollHeight));
  }
  return anchors;
}

function Board({
  store,
  selected,
  onSelect,
  onFix,
  onPick,
  dotsSvgRef,
  onAnchorsMeasured,
  layoutKey,
}: {
  store: Store;
  selected: StageId | null;
  onSelect: (s: StageId) => void;
  onFix: (d: Diagnosis) => void;
  onPick: (id: number | "next" | "clean") => void;
  dotsSvgRef: RefObject<SVGSVGElement | null>;
  onAnchorsMeasured: (a: AnchorMap) => void;
  layoutKey: unknown;
}) {
  const snap = useLabMetrics(store);
  const ref = useRef<HTMLDivElement>(null);
  const cb = useRef(onAnchorsMeasured);
  useLayoutEffect(() => {
    cb.current = onAnchorsMeasured;
    if (ref.current) onAnchorsMeasured(measure(ref.current, dotsSvgRef.current));
  }, [layoutKey, dotsSvgRef, onAnchorsMeasured]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => cb.current(measure(el, dotsSvgRef.current)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [dotsSvgRef]);

  const d = snap.diagnosis;
  return (
    <div className={`${shell.labBoard} ${styles.board}`} ref={ref}>
      <svg className={shell.labDots} ref={dotsSvgRef} aria-hidden="true" />
      <AttemptBar snap={snap} onPick={onPick} />
      <DiagnosisCard snap={snap} onFix={onFix} onPick={onPick} />
      <div className={styles.pipe}>
        {ROWS.map((row) => (
          <div key={row.title}>
            <div className={styles.rowLabel}>
              <span className="eyebrow">{row.title}</span>
            </div>
            <div className={styles.row}>
              {row.stages.map((s, i) => (
                <StageCard key={s} id={s} snap={snap} count={snap.stageCounts[s] ?? 0} selected={selected === s} blamed={d?.stage === s} onSelect={onSelect} arrow={i < row.stages.length - 1} />
              ))}
            </div>
          </div>
        ))}
      </div>
      <Scorecard snap={snap} onPick={onPick} />
    </div>
  );
}

function AttemptBar({ snap, onPick }: { snap: PaySnapshot; onPick: (id: number | "next" | "clean") => void }) {
  const a = snap.attempt;
  return (
    <div className={styles.ask}>
      <span className={styles.askLabel}>Checkout</span>
      <select className={styles.select} aria-label="Checkout attempt" value={a.id} onChange={(e) => onPick(Number(e.target.value))}>
        {!a.incidents.length ? <option value={a.id}>#{a.id + 1} · {a.method} · no incidents</option> : null}
        {snap.incidents.map((i) => (
          <option key={i.id} value={i.id}>
            #{i.id + 1} · {i.types.map((t) => TYPE_LABEL[t]).join(", ")}
          </option>
        ))}
      </select>
      <button type="button" className="btn primary" data-lab-next="" disabled={!snap.incidents.length} onClick={() => onPick("next")}>
        Next incident ›
      </button>
      <button type="button" className={shell.iconBtn} onClick={() => onPick("clean")}>
        A clean checkout
      </button>
    </div>
  );
}

function DiagnosisCard({ snap, onFix, onPick }: { snap: PaySnapshot; onFix: (d: Diagnosis) => void; onPick: (id: number | "next" | "clean") => void }) {
  const a = snap.attempt;
  const d = snap.diagnosis;
  const total = snap.incidents.length;
  if (!d) {
    return (
      <div className={`${styles.diag} ${styles.diagOk}`}>
        <span className={`${styles.pill} ${styles.vOk}`}>✓ {a.outcome === "refunded" ? "Refunded" : a.outcome === "failed" ? "Failed cleanly" : "Paid"}</span>
        <div className={styles.diagMain}>
          <b>
            Checkout #{a.id + 1}: {a.method === "wallet" ? "wallet" : "card"} payment of ${(a.amountCents / 100).toFixed(2)}, every step safe.
          </b>
          <span className={styles.diagWhy}>{total ? `${total} of ${snap.metrics.attempts} checkouts had an incident.` : `All ${snap.metrics.attempts} checkouts went through without an incident.`}</span>
        </div>
        {total ? (
          <button type="button" className="btn" onClick={() => onPick("next")}>
            Show an incident ›
          </button>
        ) : null}
      </div>
    );
  }
  const first = a.incidents[0];
  return (
    <div className={`${styles.diag} ${styles.diagBad}`}>
      <span className={`${styles.pill} ${styles.vBad}`}>{TYPE_LABEL[first.type]}</span>
      <div className={styles.diagMain}>
        <span className={styles.diagLine}>
          <b>Broke at: {STAGE_TITLE[d.stage]}.</b> {d.problem}
        </span>
        <span className={styles.diagFix}>
          <b>Try:</b> {d.fix}
        </span>
      </div>
      {d.key ? (
        <button type="button" className="btn primary" data-lab-fix="" onClick={() => onFix(d)}>
          Fix it here ›
        </button>
      ) : null}
    </div>
  );
}

function StageCard({ id, snap, count, selected, blamed, onSelect, arrow }: { id: StageId; snap: PaySnapshot; count: number; selected: boolean; blamed: boolean; onSelect: (s: StageId) => void; arrow: boolean }) {
  const off = (id === "recon" && !snap.config.reconciler) || (id === "saga" && !snap.config.compensation);
  return (
    <div className={styles.cell}>
      <button
        type="button"
        data-anchor={id}
        className={`${styles.stage}${selected ? ` ${styles.stageSel}` : ""}${blamed ? ` ${styles.stageBad}` : ""}${off ? ` ${styles.stageOff}` : ""}`}
        onClick={() => onSelect(id)}
        aria-label={`${STAGE_TITLE[id]}${count ? `, ${count} incidents` : ""}${blamed ? ", where this checkout went wrong" : ""}`}
      >
        <b>
          {STAGE_TITLE[id]}
          {blamed ? <span className={styles.blame}> ⚠</span> : null}
        </b>
        <span className={styles.line}>{stageSummary(id, snap.config)}</span>
        <em className={styles.stat}>{count ? <span className={styles.badTxt}>{count} incident{count > 1 ? "s" : ""}</span> : <span className={styles.okTxt}>no incidents</span>}</em>
      </button>
      {arrow ? <span className={styles.arrow} aria-hidden="true">›</span> : null}
    </div>
  );
}

function Scorecard({ snap, onPick }: { snap: PaySnapshot; onPick: (id: number | "next" | "clean") => void }) {
  const m = snap.metrics;
  const first = (t: IncidentType) => snap.incidents.find((i) => i.types.includes(t))?.id;
  const types: IncidentType[] = ["double-charge", "unknown-payment", "stuck", "charged-no-stock", "broken-order", "duplicate-effect", "overdraft", "ledger-break", "failed-payment"];
  const counts: Record<IncidentType, number> = {
    "double-charge": m.doubleCharges,
    "unknown-payment": m.unknownPayments,
    stuck: m.stuck,
    "charged-no-stock": m.chargedNoStock,
    "broken-order": m.brokenOrders,
    "duplicate-effect": m.duplicateEffects,
    overdraft: m.overdrafts,
    "ledger-break": m.ledgerBreaks,
    "failed-payment": m.failedPayments,
  };
  const kpi = (label: string, v: number) => (
    <div className={styles.kpi}>
      <span>{label}</span>
      <b className={v ? styles.badTxt : styles.okTxt}>{v}</b>
    </div>
  );
  return (
    <div className={styles.score}>
      <div className={styles.kpis}>
        {kpi("Customers charged twice", m.chargedTwice)}
        {kpi("Money in limbo", m.moneyInLimbo)}
        {kpi("Broken or duplicated orders", m.orderProblems)}
        {kpi("Money errors", m.moneyErrors)}
        <div className={styles.kpi}>
          <span>p95 checkout</span>
          <b>{(m.p95 / 1000).toFixed(1)} s</b>
        </div>
      </div>
      <div className={styles.catsHead}>
        Out of {m.attempts} checkouts. By incident: click one to see it happen
      </div>
      <div className={styles.cats}>
        {types.map((t) => {
          const n = counts[t];
          const id = first(t);
          return (
            <button key={t} type="button" className={`${styles.cat} ${n ? styles.catBad : styles.catOk}`} disabled={!n || id == null} onClick={() => id != null && onPick(id)}>
              {n ? "" : "✓ "}
              {TYPE_LABEL[t]} <b>{n}</b>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ bottom panel */
const LANE_LABEL: Record<string, string> = { customer: "Customer", api: "API", db: "DB", psp: "PSP", webhook: "Webhooks", kafka: "Kafka", fulfilment: "Fulfilment", email: "Email", wallet: "Wallet", ledger: "Ledger", recon: "Reconciler" };

function Timeline({ steps }: { steps: Step[] }) {
  return (
    <ol className={own.timeline}>
      {steps.map((s, i) => (
        <li key={i} className={s.kind === "fail" ? own.tFail : s.kind === "fix" ? own.tFix : s.kind === "event" ? own.tEvent : s.kind === "note" ? own.tNote : ""}>
          <span className={own.tWho}>
            {LANE_LABEL[s.from] ?? s.from}
            {s.to !== s.from ? ` → ${LANE_LABEL[s.to] ?? s.to}` : ""}
          </span>
          <span className={own.tWhat}>
            {s.kind === "fail" ? "✕ " : s.kind === "fix" ? "✓ " : ""}
            {s.label}
          </span>
          <span className={own.tWhen}>{s.t >= 3_600_000 ? "next day" : `${(s.t / 1000).toFixed(s.t < 10000 ? 2 : 1)} s`}</span>
        </li>
      ))}
    </ol>
  );
}

function ThisCheckout({ snap }: { snap: PaySnapshot }) {
  const a = snap.attempt;
  return (
    <div className={styles.trace}>
      <div className={styles.traceHead}>
        <span className={styles.traceQ}>
          Checkout #{a.id + 1} · {a.method} · ${(a.amountCents / 100).toFixed(2)} · {a.outcome}
          {a.resolvedByRecon ? " · repaired next day by the reconciler" : ""}
        </span>
      </div>
      <p className={styles.legend}>Read it top to bottom: who called whom, in order. Red steps went wrong; green steps are a protection doing its job.</p>
      <Timeline steps={a.steps} />
    </div>
  );
}

function AllIncidents({ snap, onPick }: { snap: PaySnapshot; onPick: (id: number) => void }) {
  return (
    <div className={styles.evalWrap}>
      <div className={styles.evalBar}>
        <span>
          {snap.incidents.length} of {snap.metrics.attempts} checkouts had an incident · click one to replay it
        </span>
      </div>
      <table className={styles.evalTable}>
        <thead>
          <tr>
            <th>Checkout</th>
            <th>What happened</th>
          </tr>
        </thead>
        <tbody>
          {snap.incidents.map((i) => (
            <tr key={i.id} onClick={() => onPick(i.id)} className={snap.attempt.id === i.id ? styles.rowSel : ""}>
              <td>#{i.id + 1}</td>
              <td>
                {i.types.map((t) => (
                  <span key={t} className={`${styles.pill} ${styles.vBad}`} style={{ marginRight: 4 }}>
                    {TYPE_LABEL[t]}
                  </span>
                ))}
              </td>
            </tr>
          ))}
          {!snap.incidents.length ? (
            <tr>
              <td colSpan={2} className={styles.empty}>
                No incidents.
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}

const FAULT_INFO: ReadonlyArray<{ k: keyof Faults; label: string; max: number }> = [
  { k: "doubleClick", label: "Double clicks", max: 0.2 },
  { k: "lostResponse", label: "PSP charges, response lost", max: 0.2 },
  { k: "pspBrownout", label: "PSP brownout (no answer)", max: 0.4 },
  { k: "webhookDup", label: "Duplicate webhooks", max: 0.3 },
  { k: "webhookOutOfOrder", label: "Stale webhooks out of order", max: 0.2 },
  { k: "crashAfterCommit", label: "Crash after commit", max: 0.2 },
  { k: "redelivery", label: "Consumer redelivery", max: 0.3 },
  { k: "outOfStock", label: "Out of stock after charge", max: 0.2 },
  { k: "concurrentDebit", label: "Concurrent wallet debits", max: 0.3 },
];

function FaultsPanel({ snap, onFaults }: { snap: PaySnapshot; onFaults: (f: Partial<Faults>) => void }) {
  return (
    <div className={own.faults}>
      <p className={styles.legend}>How often each thing goes wrong, per checkout. Challenges set these for you; in free play, crank them up and see what holds.</p>
      <div className={own.faultGrid}>
        {FAULT_INFO.map((f) => (
          <Range key={f.k} label={f.label} value={snap.faults[f.k]} min={0} max={f.max} step={0.01} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => onFaults({ [f.k]: v })} />
        ))}
      </div>
    </div>
  );
}

function BottomPanel({ store, logs, onPick, onFaults }: { store: Store; logs: LogEntry[]; onPick: (id: number) => void; onFaults: (f: Partial<Faults>) => void }) {
  const snap = useLabMetrics(store);
  const [tab, setTab] = useState<"checkout" | "all" | "faults" | "log">("checkout");
  return (
    <div className={styles.bottom}>
      <div className={styles.tabs} role="tablist" aria-label="Lab output">
        {(["checkout", "all", "faults", "log"] as const).map((x) => (
          <button key={x} type="button" role="tab" aria-selected={tab === x} onClick={() => setTab(x)}>
            {x === "checkout" ? "This checkout" : x === "all" ? `All incidents (${snap.incidents.length})` : x === "faults" ? "Faults" : "Log"}
          </button>
        ))}
      </div>
      <div className={styles.tabBody} role="tabpanel">
        {tab === "checkout" ? <ThisCheckout snap={snap} /> : null}
        {tab === "all" ? (
          <AllIncidents
            snap={snap}
            onPick={(id) => {
              onPick(id);
              setTab("checkout");
            }}
          />
        ) : null}
        {tab === "faults" ? <FaultsPanel snap={snap} onFaults={onFaults} /> : null}
        {tab === "log" ? <EventLog logs={logs} title="Log · newest first" /> : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ inspector */
interface Actions {
  set: (patch: Partial<PayConfig>) => void;
  preset: (p: "naive" | "safe") => void;
  openChallenges: () => void;
  startFirst: () => void;
}

function Inspector({ stage, focusKey, store, actions, error }: { stage: StageId | null; focusKey: keyof PayConfig | null; store: Store; actions: Actions; error: string | null }) {
  const snap = useLabMetrics(store);
  const c = snap.config;
  const lock = (k: keyof PayConfig) => (snap.locked.includes(k) ? "Fixed in this challenge" : undefined);
  const hl = (k: keyof PayConfig) => focusKey === k;
  const seg = <K extends keyof PayConfig>(k: K, label: string, options: ReadonlyArray<PayConfig[K] & string>, fmt: (v: PayConfig[K] & string) => string, note?: ReactNode) => (
    <Field label={label} locked={lock(k)} note={note} highlight={hl(k)}>
      <SegControl label={label} options={options} value={c[k] as PayConfig[K] & string} format={fmt} onChange={(v) => actions.set({ [k]: v } as Partial<PayConfig>)} />
    </Field>
  );
  const tog = (k: keyof PayConfig, label: string, note?: ReactNode) => (
    <Toggle label={label} on={Boolean(c[k])} onChange={(v) => actions.set({ [k]: v } as Partial<PayConfig>)} locked={lock(k)} note={note} highlight={hl(k)} />
  );
  const head = (title: string, note: ReactNode) => (
    <>
      <h3>{title}</h3>
      <p className="note" style={{ marginTop: 0 }}>
        {note}
      </p>
    </>
  );
  const body = (() => {
    switch (stage) {
      case "customer":
        return (
          <>
            {head("Customer’s app", "What the app does when checkout doesn’t answer.")}
            {seg("clientRetry", "On timeout", ["off", "immediate", "backoff"] as const, (v) => (v === "off" ? "Show an error" : v === "immediate" ? "Retry now" : "Backoff + jitter"), "Retries need an idempotency key to be safe, and backoff to be kind to a struggling PSP.")}
          </>
        );
      case "api":
      case "db":
        return (
          <>
            {head(stage === "api" ? "Checkout API" : "Payments DB", "Turns “charge this order” into exactly one charge, even when requests repeat.")}
            {seg("idempotency", "Idempotency key", ["off", "check", "store-first"] as const, (v) => (v === "off" ? "None" : v === "check" ? "Look it up after" : "Store it first"), "“Store it first” inserts the key (UNIQUE) before calling the PSP, so a repeat finds it even while the first request is in flight.")}
            {seg("unknown", "When the PSP times out", ["fail", "retry-same-key", "query-psp"] as const, (v) => (v === "fail" ? "Mark failed" : v === "retry-same-key" ? "Retry, same key" : "Ask the PSP"), "A timeout means “I don’t know”, not “it failed”.")}
          </>
        );
      case "psp":
        return (
          <>
            {head("PSP", "The payment provider. You can’t change it: you can only call it safely. Its faults are in the Faults tab below.")}
            {seg("unknown", "When the PSP times out", ["fail", "retry-same-key", "query-psp"] as const, (v) => (v === "fail" ? "Mark failed" : v === "retry-same-key" ? "Retry, same key" : "Ask the PSP"))}
          </>
        );
      case "webhook":
        return (
          <>
            {head("Webhook handler", "The PSP’s webhooks are the source of truth, delivered at least once and in any order.")}
            {tog("webhookDedupe", "Ignore duplicate events (by event ID)")}
            {tog("monotonicStates", "Never move a payment backwards (succeeded is final)")}
          </>
        );
      case "relay":
        return (
          <>
            {head("Publishing OrderPaid", "Saving the order and telling the rest of the system about it are two writes.")}
            {seg("publish", "How", ["dual-write", "outbox"] as const, (v) => (v === "dual-write" ? "Commit, then publish" : "Transactional outbox"), "An outbox row in the same transaction survives a crash; a relay publishes it afterwards.")}
          </>
        );
      case "kafka":
      case "consumers":
        return (
          <>
            {head(stage === "kafka" ? "Kafka" : "Consumers", "Fulfilment and email react to OrderPaid. Delivery is at-least-once, so a message can arrive twice.")}
            {seg("consumers", "Consumers", ["naive", "idempotent"] as const, (v) => (v === "naive" ? "Act on every message" : "Skip processed IDs"))}
          </>
        );
      case "wallet":
        return (
          <>
            {head("Wallet", "Customers can pay from a stored balance. Two debits can arrive at the same moment.")}
            {seg("walletLock", "Debit", ["none", "row-lock", "conditional"] as const, (v) => (v === "none" ? "Read, check, write" : v === "row-lock" ? "Row lock" : "Conditional update"), "Make the balance check part of the write, or lock the row first.")}
          </>
        );
      case "saga":
        return (
          <>
            {head("Checkout saga", "Charge, then reserve stock. If a later step fails, earlier ones must be undone.")}
            {tog("compensation", "Refund the charge when stock can’t be reserved")}
          </>
        );
      case "ledger":
        return (
          <>
            {head("Ledger", "Where money is recorded.")}
            {seg("ledger", "Model", ["balance", "double-entry"] as const, (v) => (v === "balance" ? "Balance column" : "Double-entry"), "Double-entry: every payment writes balanced lines, keyed by payment ID.")}
            {seg("money", "Amounts", ["float", "cents"] as const, (v) => (v === "float" ? "Floating point" : "Integer cents"))}
          </>
        );
      case "recon":
        return (
          <>
            {head("Reconciler", "Compares your records with the PSP’s settlement file, and fixes what differs.")}
            {tog("reconciler", "Run the nightly reconciliation")}
          </>
        );
      default:
        return (
          <>
            <h3>How to use this lab</h3>
            <ol className={styles.steps}>
              <li>
                <b>Pick an incident.</b> Press <em>Next incident</em>, or click an incident type.
              </li>
              <li>
                <b>Read the red box,</b> and the checkout’s steps below: which call went wrong, and why.
              </li>
              <li>
                <b>Press “Fix it here”.</b> The right setting lights up. Change it: all {snap.metrics.attempts} checkouts re-run instantly.
              </li>
              <li>
                <b>Check the scorecard</b> for new problems, and the p95 for slowness.
              </li>
            </ol>
            <div className="btn-row">
              <button type="button" className="btn primary" onClick={actions.startFirst}>
                Start the first challenge
              </button>
              <button type="button" className="btn" onClick={actions.openChallenges}>
                All {CHALLENGES.length} challenges
              </button>
            </div>
            <p className="note">You start with a naive payment system and realistic faults: {snap.incidents.length} of {snap.metrics.attempts} checkouts go wrong.</p>
            <h4>Shortcuts</h4>
            <div className="btn-row">
              <button type="button" className="btn" onClick={() => actions.preset("naive")}>
                Reset to naive
              </button>
              <button type="button" className="btn" onClick={() => actions.preset("safe")}>
                Load a production-grade setup
              </button>
            </div>
          </>
        );
    }
  })();
  return (
    <>
      {body}
      {error ? <p className={shell.errMsg}>{error}</p> : null}
    </>
  );
}

/* ------------------------------------------------------------------ lab */
export function PaymentsLab() {
  const { modelRef, rootRef, dotsSvgRef, structSnap, metricsStore, logs, paused, setPaused, sync, resetVisuals, onAnchorsMeasured } = useLabDriver<PaySnapshot, Adapter>(() => new Adapter());
  const [stage, setStage] = useState<StageId | null>(null);
  const [focusKey, setFocusKey] = useState<keyof PayConfig | null>(null);
  const [sideTab, setSideTab] = useState<SideTab>("inspect");
  const [showHint, setShowHint] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = useLabMetrics(metricsStore);
  const lab = () => modelRef.current?.lab ?? null;

  const pick = useCallback(
    (id: number | "next" | "clean") => {
      const l = modelRef.current?.lab;
      if (!l) return;
      if (id === "next") {
        const n = l.nextIncident();
        if (n != null) l.select(n);
      } else if (id === "clean") {
        const s = l.snapshot();
        const ids = new Set(s.incidents.map((i) => i.id));
        let c = (s.attempt.id + 1) % s.metrics.attempts;
        while (ids.has(c) && c !== s.attempt.id) c = (c + 1) % s.metrics.attempts;
        l.select(c);
      } else l.select(id);
      setFocusKey(null);
      sync();
    },
    [modelRef, sync],
  );
  const select = useCallback((s: StageId) => {
    setStage(s);
    setFocusKey(null);
    setSideTab("inspect");
    setError(null);
  }, []);
  const fix = useCallback((d: Diagnosis) => {
    setStage(d.key ? KEY_STAGE[d.key] : d.stage);
    setFocusKey(d.key ?? null);
    setSideTab("inspect");
    setError(null);
  }, []);
  const startChallenge = (id: string) => {
    lab()?.startChallenge(id);
    setShowHint(false);
    setSideTab("inspect");
    setStage(null);
    setFocusKey(null);
    resetVisuals();
  };
  useChallengeHash(CHALLENGES, startChallenge);
  const actions: Actions = {
    set: (patch) => {
      setError(lab()?.configure(patch) ?? null);
      sync();
    },
    preset: (p) => {
      lab()?.loadPreset(p);
      setFocusKey(null);
      sync();
    },
    openChallenges: () => setSideTab("challenges"),
    startFirst: () => startChallenge(CHALLENGES[0].id),
  };

  const ch = live.challenge;
  return (
    <LabFrame
      rootRef={rootRef}
      title="Payments Lab"
      addButtons={
        <ChallengesButton topic="payments" completed={live.completed} total={CHALLENGES.length} onOpen={() => setSideTab("challenges")} />
      }
      paused={paused}
      onTogglePause={() => setPaused((p) => !p)}
      onReset={() => {
        const l = lab();
        if (!l) return;
        if (l.snapshot().challenge) l.restartChallenge();
        else l.loadPreset("naive");
        resetVisuals();
        setStage(null);
        setFocusKey(null);
      }}
      board={<Board store={metricsStore} selected={stage} onSelect={select} onFix={fix} onPick={pick} dotsSvgRef={dotsSvgRef} onAnchorsMeasured={onAnchorsMeasured} layoutKey={structSnap} />}
      logs={logs}
      onChallenges={() => setSideTab("challenges")}
      bottomName="trace"
      bottomHeight={225}
      bottom={
        <BottomPanel
          store={metricsStore}
          logs={logs}
          onPick={pick}
          onFaults={(f) => {
            lab()?.setFaults(f);
            sync();
          }}
        />
      }
      sidebar={
        <LabSidebar
          activeChallenge={
            <ActiveChallengeCard
              challenge={ch}
              checks={ch?.checks}
              showHint={showHint}
              onToggleHint={() => setShowHint((h) => !h)}
              onRestart={() => startChallenge(ch?.id ?? CHALLENGES[0].id)}
              onClose={() => {
                lab()?.stopChallenge();
                setShowHint(false);
                sync();
              }}
            />
          }
          sideTab={sideTab}
          onChangeTab={setSideTab}
          inspector={
            <>
              {stage ? (
                <div className="btn-row" style={{ marginBottom: 8 }}>
                  <button
                    type="button"
                    className={shell.iconBtn}
                    onClick={() => {
                      setStage(null);
                      setFocusKey(null);
                    }}
                  >
                    ← How to use
                  </button>
                </div>
              ) : null}
              <Inspector stage={stage} focusKey={focusKey} store={metricsStore} actions={actions} error={error} />
            </>
          }
          challenges={<ChallengeList topic="payments" challenges={CHALLENGES.map((c) => ({ ...c, goal: `${c.pattern}. ${c.goal}` }))} completed={live.completed} currentId={ch?.id ?? null} onStart={startChallenge} />}
        />
      }
    />
  );
}
