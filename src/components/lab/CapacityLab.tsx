"use client";

import {
  memo,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { SpeedButton } from "@/components/scene/SpeedButton";
import { LIGHT_THEME } from "@/components/scene/scenes";
import { prefersReducedMotion, readTheme, useSimLoop } from "@/components/scene/runtime";
import {
  ChallengeRun,
  SCALING_CHALLENGES,
  SPEC,
  ScalingEngine,
  type ScalingChallenge,
  type ScalingMetrics,
  type ScalingState,
} from "@/engines/system/scaling";
import styles from "./CapacityLab.module.css";

const VIEWBOX = "0 0 720 420";
const TELEMETRY_INTERVAL_MS = 250;

const BOTTLENECK_LABELS: Readonly<Record<string, string>> = {
  app: "app tier",
  db: "database",
  cache: "cache",
  lb: "load balancer",
  workers: "worker pool",
};

type PanelTab = "controls" | "challenges";

interface ControlsState {
  rps: number;
  writeRatio: number;
  appServers: number;
  appSize: ScalingState["appSize"];
  cache: boolean;
  hitRatio: number;
  replicas: number;
  shards: number;
  hotShard: boolean;
  slowWork: boolean;
  queue: boolean;
  workers: number;
}

interface ChallengeTelemetry {
  id: string;
  hold: number;
  holdS: number;
  won: boolean;
  overBudgetMsg: string | null;
}

interface TelemetrySnapshot {
  metrics: ScalingMetrics;
  appsUp: boolean[];
  spiking: boolean;
  describe: string;
  challenge: ChallengeTelemetry | null;
}

interface TelemetryStore {
  getSnapshot: () => TelemetrySnapshot;
  subscribe: (listener: () => void) => () => void;
  publish: (snapshot: TelemetrySnapshot) => void;
}

function createTelemetryStore(initial: TelemetrySnapshot): TelemetryStore {
  let current = initial;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => current,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    publish: (snapshot) => {
      current = snapshot;
      listeners.forEach((listener) => listener());
    },
  };
}

function useTelemetry(store: TelemetryStore): TelemetrySnapshot {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}

function extractControls(s: Readonly<ScalingState>): ControlsState {
  return {
    rps: s.rps,
    writeRatio: s.writeRatio,
    appServers: s.appServers,
    appSize: s.appSize,
    cache: s.cache,
    hitRatio: s.hitRatio,
    replicas: s.replicas,
    shards: s.shards,
    hotShard: s.hotShard,
    slowWork: s.slowWork,
    queue: s.queue,
    workers: s.workers,
  };
}

function buildTelemetry(
  engine: ScalingEngine,
  run: ChallengeRun | null,
  overBudgetMsg: string | null,
): TelemetrySnapshot {
  const view = engine.view();
  const appsUp: boolean[] = [];
  for (const c of view.components) {
    if (c.kind === "app") {
      appsUp.push(c.up);
    }
  }
  return {
    metrics: view.metrics,
    appsUp,
    spiking: view.metrics.rps > view.state.rps,
    describe: engine.describe(),
    challenge: run
      ? {
          id: run.def.id,
          hold: run.hold,
          holdS: run.def.holdS,
          won: run.won,
          overBudgetMsg,
        }
      : null,
  };
}

function createInitialState(): {
  controls: ControlsState;
  telemetry: TelemetrySnapshot;
  svg: string;
} {
  const engine = new ScalingEngine();
  return {
    controls: extractControls(engine.state),
    telemetry: buildTelemetry(engine, null, null),
    svg: engine.render(LIGHT_THEME),
  };
}

function formatErrorRate(rate: number): string {
  const pct = rate * 100;
  return `${pct.toFixed(rate > 0 && rate < 0.1 ? 1 : 0)}%`;
}

function RangeControl({
  label,
  value,
  displayValue,
  min,
  max,
  step,
  ariaValueText,
  disabled = false,
  onChange,
}: {
  label: string;
  value: number;
  displayValue: string;
  min: number;
  max: number;
  step: number;
  ariaValueText: string;
  disabled?: boolean;
  onChange: (next: number) => void;
}) {
  const id = useId();
  const pct = max > min ? Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100)) : 0;

  return (
    <div className={styles.ctl}>
      <label className={styles.lbl} htmlFor={id}>
        <span>{label}</span>
        <b>{displayValue}</b>
      </label>
      <input
        id={id}
        className={styles.range}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-valuetext={ariaValueText}
        style={{ "--slider-pct": `${pct}%` } as CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}

function StepperControl({
  label,
  value,
  min,
  max,
  disabled = false,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  disabled?: boolean;
  onChange: (next: number) => void;
}) {
  const labelId = useId();

  return (
    <div className={styles.stepperRow}>
      <span id={labelId} className={styles.rowLabel}>
        {label}
      </span>
      <div className={styles.stepper} role="group" aria-labelledby={labelId}>
        <button
          type="button"
          className={styles.stepBtn}
          aria-label={`Decrease ${label.toLowerCase()}`}
          disabled={disabled || value <= min}
          onClick={() => onChange(Math.max(min, value - 1))}
        >
          −
        </button>
        <span className={styles.stepVal}>{value}</span>
        <button
          type="button"
          className={styles.stepBtn}
          aria-label={`Increase ${label.toLowerCase()}`}
          disabled={disabled || value >= max}
          onClick={() => onChange(Math.min(max, value + 1))}
        >
          +
        </button>
      </div>
    </div>
  );
}

function ToggleControl({
  label,
  pressed,
  disabled = false,
  onToggle,
}: {
  label: string;
  pressed: boolean;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className={styles.toggleBtn}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onToggle}
    >
      <span className={styles.toggleText}>{label}</span>
      <span className={styles.togglePill} aria-hidden="true">
        {pressed ? "On" : "Off"}
      </span>
    </button>
  );
}

function ServerHealthRow({
  appServers,
  telemetryStore,
  onToggleServer,
}: {
  appServers: number;
  telemetryStore: TelemetryStore;
  onToggleServer: (index: number, isCurrentlyUp: boolean) => void;
}) {
  const snap = useTelemetry(telemetryStore);
  const labelId = useId();

  return (
    <div className={styles.ctl}>
      <div id={labelId} className={styles.subLbl}>
        Server health (kill or restart)
      </div>
      <div className={styles.serverRow} role="group" aria-labelledby={labelId}>
        {Array.from({ length: appServers }, (_, i) => {
          const isUp = snap.appsUp[i] ?? true;
          return (
            <button
              key={i}
              type="button"
              className={`${styles.serverBtn}${isUp ? "" : ` ${styles.serverDown}`}`}
              aria-pressed={!isUp}
              aria-label={`Kill App ${i + 1}`}
              onClick={() => onToggleServer(i, isUp)}
            >
              <span className={styles.serverDot} aria-hidden="true" />
              <span>App {i + 1}</span>
              {!isUp ? (
                <span className={styles.downTag} aria-hidden="true">
                  down
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function SpikeButton({
  telemetryStore,
  onStartSpike,
}: {
  telemetryStore: TelemetryStore;
  onStartSpike: () => void;
}) {
  const snap = useTelemetry(telemetryStore);
  return (
    <button type="button" className="btn" onClick={onStartSpike}>
      Spike ×3
      {snap.spiking ? (
        <span className={styles.activeTag} aria-hidden="true">
          active
        </span>
      ) : null}
    </button>
  );
}

function WarmupNote({
  telemetryStore,
  cacheEnabled,
}: {
  telemetryStore: TelemetryStore;
  cacheEnabled: boolean;
}) {
  const snap = useTelemetry(telemetryStore);
  if (!cacheEnabled || !snap.metrics.cacheWarming) return null;
  return (
    <p className={`note ${styles.inlineNote}`}>
      Warming cache: effective hit ratio {Math.round(snap.metrics.effectiveHitRatio * 100)}%.
    </p>
  );
}

function StatsBar({
  telemetryStore,
  slowWork,
  writeRatio,
  queue,
  activeBudget,
  paused,
  onTogglePause,
}: {
  telemetryStore: TelemetryStore;
  slowWork: boolean;
  writeRatio: number;
  queue: boolean;
  activeBudget: number | null;
  paused: boolean;
  onTogglePause: () => void;
}) {
  const snap = useTelemetry(telemetryStore);
  const m = snap.metrics;

  const bottleneckLabel = m.bottleneck
    ? `${BOTTLENECK_LABELS[m.bottleneck] ?? m.bottleneck} ${Math.round(m.bottleneckUtil * 100)}%`
    : "none";
  const bottleneckTone =
    m.bottleneckUtil >= 1 ? styles.bad : m.bottleneck ? styles.warn : undefined;
  const errorTone =
    m.errorRate >= 0.01 ? styles.bad : m.errorRate > 0 ? styles.warn : undefined;
  const p99Tone =
    m.p99 >= SPEC.timeoutMs ? styles.bad : m.p99 >= 300 ? styles.warn : undefined;
  const overBudget = activeBudget != null && m.costPerMonth > activeBudget;
  const queueDelayTone =
    queue && m.queueDelayS >= 5 ? styles.bad : queue && m.queueDelayS >= 1 ? styles.warn : undefined;

  return (
    <div className={styles.bar}>
      <div className={styles.stats}>
        <span>
          traffic{" "}
          <b className={snap.spiking ? styles.warn : undefined}>
            {Math.round(m.rps).toLocaleString()} req/s
          </b>
        </span>
        <span>
          p50 <b>{m.p50} ms</b>
        </span>
        <span>
          p99 <b className={p99Tone}>{m.p99} ms</b>
        </span>
        <span>
          errors <b className={errorTone}>{formatErrorRate(m.errorRate)}</b>
        </span>
        <span>
          cost{" "}
          <b className={overBudget ? styles.bad : undefined}>
            ${m.costPerMonth.toLocaleString()}/mo
          </b>
        </span>
        <span>
          bottleneck <b className={bottleneckTone}>{bottleneckLabel}</b>
        </span>
        {slowWork ? (
          <>
            <span>
              write p50 <b>{writeRatio > 0 ? `${m.writeP50} ms` : "—"}</b>
            </span>
            <span>
              queue delay{" "}
              <b className={queueDelayTone}>
                {queue ? `${m.queueDelayS.toFixed(1)} s` : "inline"}
              </b>
            </span>
          </>
        ) : null}
      </div>
      <div className={styles.barActions}>
        <SpeedButton className={styles.iconBtn} />
        <button
          type="button"
          className={styles.iconBtn}
          aria-pressed={paused}
          onClick={onTogglePause}
        >
          {paused ? "Resume" : "Pause"}
        </button>
      </div>
    </div>
  );
}

function DiagramCaption({
  id,
  telemetryStore,
}: {
  id: string;
  telemetryStore: TelemetryStore;
}) {
  const snap = useTelemetry(telemetryStore);
  return (
    <figcaption id={id} className={styles.srOnly}>
      {snap.describe}
    </figcaption>
  );
}

function ActiveChallengeCard({
  def,
  telemetryStore,
  showHint,
  onToggleHint,
  onRestart,
  onClose,
}: {
  def: ScalingChallenge;
  telemetryStore: TelemetryStore;
  showHint: boolean;
  onToggleHint: () => void;
  onRestart: () => void;
  onClose: () => void;
}) {
  const snap = useTelemetry(telemetryStore);
  const c = snap.challenge;
  if (!c || c.id !== def.id) return null;

  const pct = c.won ? 100 : Math.min(100, (c.hold / c.holdS) * 100);
  const holdText = c.won
    ? `Held for ${c.holdS}s — complete`
    : c.hold > 0
      ? `Holding… ${c.hold.toFixed(1)}s of ${c.holdS}s`
      : `Hold condition for ${c.holdS}s`;

  return (
    <section
      className={`${styles.activeChal}${c.won ? ` ${styles.won}` : ""}`}
      aria-label={`Active challenge: ${def.title}`}
    >
      <div className={styles.activeHeader}>
        <b>
          {c.won ? "✓ " : ""}
          {def.title}
        </b>
        {def.budget != null ? (
          <span className={styles.budgetTag}>≤ ${def.budget.toLocaleString()}/mo</span>
        ) : null}
      </div>
      <p className={styles.msg}>{def.goal}</p>
      <div
        className={styles.meter}
        role="progressbar"
        aria-label="Challenge hold progress"
        aria-valuemin={0}
        aria-valuemax={c.holdS}
        aria-valuenow={Number(c.hold.toFixed(1))}
      >
        <i style={{ width: `${pct}%` }} />
      </div>
      <div className={styles.holdTxt}>{holdText}</div>
      {c.overBudgetMsg && !c.won ? (
        <p className={styles.badMsg} role="status">
          {c.overBudgetMsg}
        </p>
      ) : null}
      {c.won ? (
        <p className={styles.winMsg} role="status">
          {def.win}
        </p>
      ) : null}
      <div className="btn-row">
        {!c.won ? (
          <button
            type="button"
            className={styles.iconBtn}
            aria-expanded={showHint}
            onClick={onToggleHint}
          >
            {showHint ? "Hide hint" : "Hint"}
          </button>
        ) : null}
        <button type="button" className={styles.iconBtn} onClick={onRestart}>
          Restart
        </button>
        <button type="button" className={styles.iconBtn} onClick={onClose}>
          Close
        </button>
      </div>
      {showHint && !c.won ? <p className={styles.hintMsg}>{def.hint}</p> : null}
    </section>
  );
}

const ControlsPanel = memo(function ControlsPanel({
  controls,
  hasActiveChallenge,
  telemetryStore,
  onConfigure,
  onChangeAppServers,
  onToggleServer,
  onStartSpike,
  onFlushCache,
  onReset,
}: {
  controls: ControlsState;
  hasActiveChallenge: boolean;
  telemetryStore: TelemetryStore;
  onConfigure: (patch: Partial<ControlsState>) => void;
  onChangeAppServers: (next: number) => void;
  onToggleServer: (index: number, isCurrentlyUp: boolean) => void;
  onStartSpike: () => void;
  onFlushCache: () => void;
  onReset: () => void;
}) {
  const writePct = Math.round(controls.writeRatio * 100);
  const hitPct = Math.round(controls.hitRatio * 100);

  return (
    <div className={styles.controlsBody}>
      <section className={styles.group}>
        <h3>Traffic</h3>
        <RangeControl
          label="Requests/s"
          value={controls.rps}
          displayValue={`${controls.rps.toLocaleString()}/s`}
          min={50}
          max={4000}
          step={50}
          ariaValueText={`${controls.rps.toLocaleString()} requests per second`}
          onChange={(rps) => onConfigure({ rps })}
        />
        <RangeControl
          label="Writes %"
          value={writePct}
          displayValue={`${writePct}%`}
          min={0}
          max={60}
          step={1}
          ariaValueText={`${writePct} percent writes`}
          onChange={(pct) => onConfigure({ writeRatio: pct / 100 })}
        />
        <div className="btn-row">
          <SpikeButton telemetryStore={telemetryStore} onStartSpike={onStartSpike} />
        </div>
      </section>

      <section className={styles.group}>
        <h3>App tier</h3>
        <StepperControl
          label="Servers"
          value={controls.appServers}
          min={1}
          max={8}
          onChange={onChangeAppServers}
        />
        <div className={styles.ctl}>
          <div className={styles.lbl}>
            <span>Size</span>
          </div>
          <div className={styles.seg} role="group" aria-label="App server size">
            <button
              type="button"
              aria-pressed={controls.appSize === "small"}
              onClick={() => onConfigure({ appSize: "small" })}
            >
              small
            </button>
            <button
              type="button"
              aria-pressed={controls.appSize === "large"}
              onClick={() => onConfigure({ appSize: "large" })}
            >
              large
            </button>
          </div>
          <p className={`note ${styles.inlineNote}`}>
            Small: {SPEC.app.small.capacity}/s (${SPEC.app.small.cost}/mo) · Large:{" "}
            {SPEC.app.large.capacity}/s (${SPEC.app.large.cost}/mo)
            {controls.appServers > 1 ? ` · LB $${SPEC.lb.cost}/mo` : ""}
          </p>
        </div>
        <ServerHealthRow
          appServers={controls.appServers}
          telemetryStore={telemetryStore}
          onToggleServer={onToggleServer}
        />
      </section>

      <section className={styles.group}>
        <h3>Cache</h3>
        <ToggleControl
          label={`Cache ($${SPEC.cache.cost}/mo)`}
          pressed={controls.cache}
          onToggle={() => onConfigure({ cache: !controls.cache })}
        />
        <RangeControl
          label="Hit ratio"
          value={hitPct}
          displayValue={`${hitPct}%`}
          min={0}
          max={95}
          step={1}
          disabled={!controls.cache}
          ariaValueText={`${hitPct} percent cache hit ratio`}
          onChange={(pct) => onConfigure({ hitRatio: pct / 100 })}
        />
        <div className="btn-row">
          <button
            type="button"
            className="btn"
            disabled={!controls.cache}
            onClick={onFlushCache}
          >
            Flush cache
          </button>
        </div>
        <WarmupNote telemetryStore={telemetryStore} cacheEnabled={controls.cache} />
      </section>

      <section className={styles.group}>
        <h3>Database</h3>
        <StepperControl
          label="Replicas per shard"
          value={controls.replicas}
          min={0}
          max={3}
          onChange={(replicas) => onConfigure({ replicas })}
        />
        <StepperControl
          label="Shards"
          value={controls.shards}
          min={1}
          max={4}
          onChange={(shards) => onConfigure({ shards })}
        />
        <ToggleControl
          label="Hot shard"
          pressed={controls.hotShard}
          onToggle={() => onConfigure({ hotShard: !controls.hotShard })}
        />
        <p className={`note ${styles.inlineNote}`}>
          {SPEC.db.capacity} ops/s per node (${SPEC.db.cost}/mo)
          {controls.shards === 1 && controls.hotShard ? " · needs 2+ shards to skew traffic" : ""}
        </p>
      </section>

      <section className={styles.group}>
        <h3>Slow work</h3>
        <ToggleControl
          label="Each write sends an email (300 ms)"
          pressed={controls.slowWork}
          onToggle={() => onConfigure({ slowWork: !controls.slowWork })}
        />
        <ToggleControl
          label="Use a queue"
          pressed={controls.queue}
          disabled={!controls.slowWork}
          onToggle={() => onConfigure({ queue: !controls.queue })}
        />
        <StepperControl
          label="Workers"
          value={controls.workers}
          min={1}
          max={8}
          disabled={!(controls.slowWork && controls.queue)}
          onChange={(workers) => onConfigure({ workers })}
        />
        <p className={`note ${styles.inlineNote}`}>
          Queue ${SPEC.queue.cost}/mo + ${SPEC.queue.workerCost}/mo per worker (
          {SPEC.queue.workerRate} jobs/s each).
        </p>
      </section>

      <div className={`btn-row ${styles.resetRow}`}>
        <button type="button" className="btn" onClick={onReset}>
          {hasActiveChallenge ? "Reset challenge" : "Reset"}
        </button>
      </div>
    </div>
  );
});

const ChallengesList = memo(function ChallengesList({
  activeChallengeId,
  completedIds,
  onStartChallenge,
}: {
  activeChallengeId: string | null;
  completedIds: readonly string[];
  onStartChallenge: (def: ScalingChallenge) => void;
}) {
  const completedSet = new Set(completedIds);

  return (
    <div className={styles.challengesBody}>
      <p className={`note ${styles.chalIntro}`}>
        Each challenge sets up a traffic problem. Keep the goal steady for the hold window to solve
        it.
      </p>
      <ul className={styles.chalList} role="list">
        {SCALING_CHALLENGES.map((c) => {
          const isCurrent = activeChallengeId === c.id;
          const isDone = completedSet.has(c.id);
          return (
            <li key={c.id} className={styles.chal}>
              <div className={styles.chalHead}>
                <h3>{c.title}</h3>
                {isDone ? <span className={styles.doneBadge}>✓ Done</span> : null}
              </div>
              {c.budget != null ? (
                <div className={styles.chalBudget}>Budget: ≤ ${c.budget.toLocaleString()}/mo</div>
              ) : null}
              <p>{c.goal}</p>
              <button
                type="button"
                className={isCurrent ? "btn" : "btn primary"}
                onClick={() => onStartChallenge(c)}
              >
                {isCurrent ? "Restart" : "Start"}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
});

/** Free-play capacity & scaling simulator with interactive controls and live challenges. */
export function CapacityLab() {
  const [initial] = useState(createInitialState);
  const [initialSvgHtml] = useState(() => ({ __html: initial.svg }));
  const [telemetryStore] = useState(() => createTelemetryStore(initial.telemetry));
  const [controls, setControls] = useState<ControlsState>(initial.controls);
  const [paused, setPaused] = useState(false);
  const [sideTab, setSideTab] = useState<PanelTab>("controls");
  const [activeChallengeId, setActiveChallengeId] = useState<string | null>(null);
  const [completedIds, setCompletedIds] = useState<string[]>([]);
  const [showHint, setShowHint] = useState(false);

  const figRef = useRef<HTMLElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const engineRef = useRef<ScalingEngine | null>(null);
  const challengeRunRef = useRef<ChallengeRun | null>(null);
  const overBudgetMsgRef = useRef<string | null>(null);
  const pausedRef = useRef(paused);
  const lastTelemetryTickRef = useRef(0);
  const controlsBtnRef = useRef<HTMLButtonElement>(null);
  const challengesBtnRef = useRef<HTMLButtonElement>(null);

  const capId = useId();
  const controlsTabId = useId();
  const challengesTabId = useId();
  const controlsPanelId = useId();
  const challengesPanelId = useId();

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    const engine = new ScalingEngine({ reducedMotion: prefersReducedMotion() });
    engineRef.current = engine;
    if (svgRef.current) {
      svgRef.current.setAttribute("viewBox", engine.viewBox);
      svgRef.current.innerHTML = engine.render(readTheme());
    }
    const handleThemeChange = () => {
      if (svgRef.current && engineRef.current) {
        svgRef.current.innerHTML = engineRef.current.render(readTheme());
      }
    };
    const observer = new MutationObserver(handleThemeChange);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => {
      observer.disconnect();
      engineRef.current = null;
      challengeRunRef.current = null;
    };
  }, []);

  const syncAfterEngineChange = useCallback(
    (engine: ScalingEngine) => {
      if (pausedRef.current) {
        engine.update(0);
      }
      if (svgRef.current) {
        svgRef.current.innerHTML = engine.render(readTheme());
      }
      const run = challengeRunRef.current;
      const msg = run ? run.tick(engine, 0) : null;
      overBudgetMsgRef.current = msg;
      lastTelemetryTickRef.current = performance.now();
      telemetryStore.publish(buildTelemetry(engine, run, msg));
    },
    [telemetryStore],
  );

  useSimLoop(
    figRef,
    (dt) => {
      const engine = engineRef.current;
      if (!engine) return;
      engine.update(dt);
      if (svgRef.current) {
        svgRef.current.innerHTML = engine.render(readTheme());
      }
      const run = challengeRunRef.current;
      let wonNow = false;
      let msg: string | null = null;
      if (run) {
        const wasWon = run.won;
        msg = run.tick(engine, dt);
        if (!wasWon && run.won) {
          wonNow = true;
        }
      }
      overBudgetMsgRef.current = msg;
      const now = performance.now();
      if (wonNow) {
        if (run) {
          setCompletedIds((prev) => (prev.includes(run.def.id) ? prev : [...prev, run.def.id]));
        }
        lastTelemetryTickRef.current = now;
        telemetryStore.publish(buildTelemetry(engine, run, msg));
      } else if (now - lastTelemetryTickRef.current >= TELEMETRY_INTERVAL_MS) {
        lastTelemetryTickRef.current = now;
        telemetryStore.publish(buildTelemetry(engine, run, msg));
      }
    },
    paused,
  );

  const handleConfigure = useCallback(
    (patch: Partial<ControlsState>) => {
      const engine = engineRef.current;
      if (!engine) return;
      engine.configure(patch);
      setControls(extractControls(engine.state));
      syncAfterEngineChange(engine);
    },
    [syncAfterEngineChange],
  );

  const handleChangeAppServers = useCallback(
    (next: number) => {
      const engine = engineRef.current;
      if (!engine) return;
      const prev = engine.state.appServers;
      if (next < prev) {
        for (let i = next; i < prev; i++) {
          engine.restartServer(i);
        }
      }
      engine.configure({ appServers: next, lb: next > 1 });
      setControls(extractControls(engine.state));
      syncAfterEngineChange(engine);
    },
    [syncAfterEngineChange],
  );

  const handleToggleServer = useCallback(
    (index: number, isCurrentlyUp: boolean) => {
      const engine = engineRef.current;
      if (!engine) return;
      if (isCurrentlyUp) {
        engine.killServer(index);
      } else {
        engine.restartServer(index);
      }
      syncAfterEngineChange(engine);
    },
    [syncAfterEngineChange],
  );

  const handleStartSpike = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.startSpike();
    syncAfterEngineChange(engine);
  }, [syncAfterEngineChange]);

  const handleFlushCache = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.flushCache();
    syncAfterEngineChange(engine);
  }, [syncAfterEngineChange]);

  const loadChallenge = useCallback(
    (def: ScalingChallenge) => {
      const engine = engineRef.current;
      if (!engine) return;
      engine.setState(def.setup);
      const run = new ChallengeRun(def);
      challengeRunRef.current = run;
      overBudgetMsgRef.current = null;
      setControls(extractControls(engine.state));
      setActiveChallengeId(def.id);
      setShowHint(false);
      setSideTab("controls");
      setPaused(false);
      pausedRef.current = false;
      syncAfterEngineChange(engine);
    },
    [syncAfterEngineChange],
  );

  const handleRestartChallenge = useCallback(() => {
    const run = challengeRunRef.current;
    if (!run) return;
    loadChallenge(run.def);
  }, [loadChallenge]);

  const handleCloseChallenge = useCallback(() => {
    const engine = engineRef.current;
    challengeRunRef.current = null;
    overBudgetMsgRef.current = null;
    setActiveChallengeId(null);
    setShowHint(false);
    if (engine) {
      syncAfterEngineChange(engine);
    }
  }, [syncAfterEngineChange]);

  const handleReset = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const run = challengeRunRef.current;
    if (run) {
      loadChallenge(run.def);
      return;
    }
    engine.setState({});
    setControls(extractControls(engine.state));
    syncAfterEngineChange(engine);
  }, [loadChallenge, syncAfterEngineChange]);

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, current: PanelTab) => {
    let next: PanelTab | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      next = current === "controls" ? "challenges" : "controls";
    } else if (e.key === "Home") {
      next = "controls";
    } else if (e.key === "End") {
      next = "challenges";
    }
    if (!next) return;
    e.preventDefault();
    setSideTab(next);
    (next === "controls" ? controlsBtnRef.current : challengesBtnRef.current)?.focus();
  };

  const activeChallengeDef = activeChallengeId
    ? (SCALING_CHALLENGES.find((c) => c.id === activeChallengeId) ?? null)
    : null;

  return (
    <div className={`wrap ${styles.page}`}>
      <header className={styles.header}>
        <div className="eyebrow">Capacity Lab</div>
        <h2 className={styles.title}>Scale it yourself</h2>
        <p className="lede">
          Set the traffic, change any part of the system, break things, and watch latency, errors
          and cost.
        </p>
      </header>

      <div className={styles.grid}>
        <div className={styles.stage}>
          <figure ref={figRef} className={styles.card}>
            <svg
              ref={svgRef}
              viewBox={VIEWBOX}
              role="img"
              aria-labelledby={capId}
              className={styles.svg}
              dangerouslySetInnerHTML={initialSvgHtml}
              suppressHydrationWarning
            />
            <StatsBar
              telemetryStore={telemetryStore}
              slowWork={controls.slowWork}
              writeRatio={controls.writeRatio}
              queue={controls.queue}
              activeBudget={activeChallengeDef?.budget ?? null}
              paused={paused}
              onTogglePause={() => setPaused((p) => !p)}
            />
            <DiagramCaption id={capId} telemetryStore={telemetryStore} />
          </figure>
        </div>

        <aside className={styles.panel} aria-label="Simulator controls and challenges">
          {activeChallengeDef ? (
            <ActiveChallengeCard
              def={activeChallengeDef}
              telemetryStore={telemetryStore}
              showHint={showHint}
              onToggleHint={() => setShowHint((h) => !h)}
              onRestart={handleRestartChallenge}
              onClose={handleCloseChallenge}
            />
          ) : null}

          <div className={styles.tabs} role="tablist" aria-label="Lab panels">
            <button
              ref={controlsBtnRef}
              id={controlsTabId}
              type="button"
              role="tab"
              aria-selected={sideTab === "controls"}
              aria-controls={controlsPanelId}
              tabIndex={sideTab === "controls" ? 0 : -1}
              onClick={() => setSideTab("controls")}
              onKeyDown={(e) => handleTabKeyDown(e, "controls")}
            >
              Controls
            </button>
            <button
              ref={challengesBtnRef}
              id={challengesTabId}
              type="button"
              role="tab"
              aria-selected={sideTab === "challenges"}
              aria-controls={challengesPanelId}
              tabIndex={sideTab === "challenges" ? 0 : -1}
              onClick={() => setSideTab("challenges")}
              onKeyDown={(e) => handleTabKeyDown(e, "challenges")}
            >
              Challenges{" "}
              <span className={styles.tabCount}>
                {completedIds.length}/{SCALING_CHALLENGES.length}
              </span>
            </button>
          </div>

          <div
            id={controlsPanelId}
            className={styles.tabPanel}
            role="tabpanel"
            aria-labelledby={controlsTabId}
            hidden={sideTab !== "controls"}
          >
            <ControlsPanel
              controls={controls}
              hasActiveChallenge={activeChallengeDef != null}
              telemetryStore={telemetryStore}
              onConfigure={handleConfigure}
              onChangeAppServers={handleChangeAppServers}
              onToggleServer={handleToggleServer}
              onStartSpike={handleStartSpike}
              onFlushCache={handleFlushCache}
              onReset={handleReset}
            />
          </div>

          <div
            id={challengesPanelId}
            className={styles.tabPanel}
            role="tabpanel"
            aria-labelledby={challengesTabId}
            hidden={sideTab !== "challenges"}
          >
            <ChallengesList
              activeChallengeId={activeChallengeId}
              completedIds={completedIds}
              onStartChallenge={loadChallenge}
            />
          </div>
        </aside>
      </div>
    </div>
  );
}
