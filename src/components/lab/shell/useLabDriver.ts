"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { useSimLoop } from "@/components/scene/runtime";
import {
  createMetricsStore,
  drawDotsToSvg,
  type AnchorMap,
  type LabEvent,
  type LabModel,
  type LiveDot,
  type LogEntry,
  type MetricsStore,
} from "./store";

const MAX_DOTS = 90;
const DOT_TRAVEL_SECONDS = 0.6;
const METRICS_INTERVAL_MS = 180;
const MAX_LOG_ENTRIES = 120;

export interface LabDriver<S, M extends LabModel<S>> {
  /** The live model. Null only before the first effect runs. */
  modelRef: RefObject<M | null>;
  rootRef: RefObject<HTMLDivElement | null>;
  dotsSvgRef: RefObject<SVGSVGElement | null>;
  /** Snapshot taken at the last structural change: drives layout. */
  structSnap: S;
  /** ~5 Hz snapshots for numbers that change every tick. */
  metricsStore: MetricsStore<S>;
  logs: LogEntry[];
  paused: boolean;
  setPaused: (fn: (p: boolean) => boolean) => void;
  /** Call after any mutation: drains events and republishes snapshots. */
  sync: () => void;
  /** Call after load/reset: clears dots and the log, republishes everything. */
  resetVisuals: () => void;
  onAnchorsMeasured: (anchors: AnchorMap) => void;
}

function toEntries(events: LabEvent[], nextId: { current: number }): LogEntry[] {
  const entries = events.map((ev) => ({ ...ev, id: nextId.current++ }));
  entries.reverse();
  return entries;
}

/**
 * Runs a lab model inside the shared shell: the frame loop (only while visible, at the site speed),
 * moving dots, the event log, and the split between structural re-renders and fast metric updates.
 */
export function useLabDriver<S, M extends LabModel<S>>(
  create: () => M,
  /**
   * Runs once on the live model in the browser (never during server rendering), e.g. to open a design
   * from the URL. Return true if it changed the model: its events are then kept for the log, and the
   * first frame picks up the new layout.
   */
  prepare?: (model: M) => boolean,
): LabDriver<S, M> {
  const [initial] = useState(() => {
    const model = create();
    const nextId = { current: 1 };
    const logs = toEntries(model.drainEvents(), nextId);
    return { snapshot: model.snapshot(), key: model.structureKey(), logs, nextId: nextId.current };
  });
  const [structSnap, setStructSnap] = useState<S>(initial.snapshot);
  const [metricsStore] = useState(() => createMetricsStore<S>(initial.snapshot));
  const [logs, setLogs] = useState<LogEntry[]>(initial.logs);
  const [paused, setPausedState] = useState(false);

  const createRef = useRef(create);
  const prepareRef = useRef(prepare);
  const modelRef = useRef<M | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const dotsSvgRef = useRef<SVGSVGElement>(null);
  const structKeyRef = useRef<string>(initial.key);
  const anchorsRef = useRef<AnchorMap>({});
  const dotsRef = useRef<LiveDot[]>([]);
  const nextLogIdRef = useRef<number>(initial.nextId);
  const lastMetricsTickRef = useRef<number>(0);
  /** Set when prepare() changed the model: the first frame replaces the server-rendered log. */
  const replaceLogRef = useRef(false);

  useEffect(() => {
    const model = createRef.current();
    model.drainEvents();
    if (prepareRef.current?.(model)) {
      structKeyRef.current = "";
      replaceLogRef.current = true;
    }
    modelRef.current = model;
    return () => {
      modelRef.current = null;
    };
  }, []);

  const appendEvents = useCallback((events: LabEvent[]) => {
    if (events.length === 0) return;
    const entries = toEntries(events, nextLogIdRef);
    setLogs((prev) => {
      const combined = [...entries, ...prev];
      return combined.length > MAX_LOG_ENTRIES ? combined.slice(0, MAX_LOG_ENTRIES) : combined;
    });
  }, []);

  const sync = useCallback(() => {
    const model = modelRef.current;
    if (!model) return;
    appendEvents(model.drainEvents());
    const nextKey = model.structureKey();
    const snap = model.snapshot();
    lastMetricsTickRef.current = performance.now();
    metricsStore.publish(snap);
    if (nextKey !== structKeyRef.current) {
      structKeyRef.current = nextKey;
      setStructSnap(snap);
    }
  }, [appendEvents, metricsStore]);

  const resetVisuals = useCallback(() => {
    const model = modelRef.current;
    if (!model) return;
    dotsRef.current = [];
    drawDotsToSvg(dotsSvgRef.current, [], anchorsRef.current);
    setLogs(toEntries(model.drainEvents(), nextLogIdRef).slice(0, MAX_LOG_ENTRIES));
    const snap = model.snapshot();
    structKeyRef.current = model.structureKey();
    lastMetricsTickRef.current = performance.now();
    metricsStore.publish(snap);
    setStructSnap(snap);
  }, [metricsStore]);

  useSimLoop(
    rootRef,
    (dt) => {
      const model = modelRef.current;
      if (!model) return;
      model.update(dt);

      const flows = model.drainFlows();
      const active: LiveDot[] = [];
      const step = dt / DOT_TRAVEL_SECONDS;
      for (const d of dotsRef.current) {
        const k = d.k + step;
        if (k < 1) active.push({ from: d.from, to: d.to, color: d.color, k });
      }
      for (const f of flows) {
        if (active.length >= MAX_DOTS) break;
        if (step < 1) active.push({ from: f.from, to: f.to, color: f.color, k: step });
      }
      dotsRef.current = active;
      drawDotsToSvg(dotsSvgRef.current, active, anchorsRef.current);

      if (replaceLogRef.current) {
        replaceLogRef.current = false;
        setLogs(toEntries(model.drainEvents(), nextLogIdRef));
      } else appendEvents(model.drainEvents());

      const nextKey = model.structureKey();
      const now = performance.now();
      if (nextKey !== structKeyRef.current) {
        structKeyRef.current = nextKey;
        lastMetricsTickRef.current = now;
        const snap = model.snapshot();
        metricsStore.publish(snap);
        setStructSnap(snap);
      } else if (now - lastMetricsTickRef.current >= METRICS_INTERVAL_MS) {
        lastMetricsTickRef.current = now;
        metricsStore.publish(model.snapshot());
      }
    },
    paused,
  );

  const onAnchorsMeasured = useCallback((anchors: AnchorMap) => {
    anchorsRef.current = anchors;
    drawDotsToSvg(dotsSvgRef.current, dotsRef.current, anchors);
  }, []);

  return {
    modelRef,
    rootRef,
    dotsSvgRef,
    structSnap,
    metricsStore,
    logs,
    paused,
    setPaused: setPausedState,
    sync,
    resetVisuals,
    onAnchorsMeasured,
  };
}
