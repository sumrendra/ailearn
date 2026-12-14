"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ClusterLab,
  type LabSnapshot,
  type LogEvent,
  type ScenarioId,
} from "@/engines/kafka/cluster-lab";
import { SpeedButton } from "@/components/scene/SpeedButton";
import { useSimLoop } from "@/components/scene/runtime";
import { ClusterBoard } from "./ClusterBoard";
import { LabSidebar, type LabActions } from "./LabInspector";
import {
  createMetricsStore,
  curve,
  type AnchorMap,
  type LiveDot,
  type LogEntry,
  type Selection,
  type SideTab,
} from "./lab-types";
import styles from "./KafkaClusterLab.module.css";

const MAX_DOTS = 90;
const DOT_TRAVEL_SECONDS = 0.6;
const METRICS_INTERVAL_MS = 180;
const MAX_LOG_ENTRIES = 120;

function createInitialState(): {
  snapshot: LabSnapshot;
  structureKey: string;
  logs: LogEntry[];
} {
  const lab = new ClusterLab();
  const logs = lab
    .drainEvents()
    .reverse()
    .map((ev, i) => ({ ...ev, id: i + 1 }));
  return {
    snapshot: lab.snapshot(),
    structureKey: lab.structureKey(),
    logs,
  };
}

function drawDotsToSvg(
  svg: SVGSVGElement | null,
  dots: LiveDot[],
  anchors: AnchorMap,
): void {
  if (!svg) return;
  let idx = 0;
  for (const d of dots) {
    const a = anchors[d.from];
    const b = anchors[d.to];
    if (!a || !b) continue;
    const [x0, y0, x1, y1, x2, y2, x3, y3] = curve(a, b);
    const k = d.k;
    const u = 1 - k;
    const x =
      u * u * u * x0 + 3 * u * u * k * x1 + 3 * u * k * k * x2 + k * k * k * x3;
    const y =
      u * u * u * y0 + 3 * u * u * k * y1 + 3 * u * k * k * y2 + k * k * k * y3;

    let circle = svg.children.item(idx);
    if (!circle) {
      circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      circle.setAttribute("r", "3.6");
      svg.appendChild(circle);
    }
    circle.setAttribute("cx", x.toFixed(1));
    circle.setAttribute("cy", y.toFixed(1));
    circle.setAttribute("fill", d.color);
    idx++;
  }
  while (svg.children.length > idx) {
    svg.lastElementChild?.remove();
  }
}

export function KafkaClusterLab() {
  const [initial] = useState(createInitialState);
  const [structSnap, setStructSnap] = useState<LabSnapshot>(initial.snapshot);
  const [metricsStore] = useState(() => createMetricsStore(initial.snapshot));
  const [logs, setLogs] = useState<LogEntry[]>(initial.logs);
  const [selection, setSelection] = useState<Selection>(null);
  const [sideTab, setSideTab] = useState<SideTab>("inspect");
  const [paused, setPaused] = useState(false);
  const [showHint, setShowHint] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const dotsSvgRef = useRef<SVGSVGElement>(null);
  const labRef = useRef<ClusterLab | null>(null);
  const scenarioRef = useRef<ScenarioId>("starter");
  const structKeyRef = useRef<string>(initial.structureKey);
  const anchorsRef = useRef<AnchorMap>({});
  const dotsRef = useRef<LiveDot[]>([]);
  const nextLogIdRef = useRef<number>(initial.logs.length + 1);
  const nextFormSeqRef = useRef<number>(1);
  const lastMetricsTickRef = useRef<number>(0);

  useEffect(() => {
    const lab = new ClusterLab();
    lab.drainEvents();
    labRef.current = lab;
    return () => {
      labRef.current = null;
    };
  }, []);

  const appendEvents = useCallback((newEvents: LogEvent[]) => {
    if (newEvents.length === 0) return;
    const entries: LogEntry[] = [];
    for (const ev of newEvents) {
      entries.push({ ...ev, id: nextLogIdRef.current++ });
    }
    entries.reverse();
    setLogs((prev) => {
      const combined = [...entries, ...prev];
      return combined.length > MAX_LOG_ENTRIES
        ? combined.slice(0, MAX_LOG_ENTRIES)
        : combined;
    });
  }, []);

  const replaceLogs = useCallback((newEvents: LogEvent[]) => {
    const entries: LogEntry[] = [];
    for (const ev of newEvents) {
      entries.push({ ...ev, id: nextLogIdRef.current++ });
    }
    entries.reverse();
    setLogs(entries.slice(0, MAX_LOG_ENTRIES));
  }, []);

  const syncAfterMutation = useCallback(() => {
    const lab = labRef.current;
    if (!lab) return;
    const newEvents = lab.drainEvents();
    if (newEvents.length > 0) {
      appendEvents(newEvents);
    }
    const nextKey = lab.structureKey();
    const snap = lab.snapshot();
    lastMetricsTickRef.current = performance.now();
    metricsStore.publish(snap);
    if (nextKey !== structKeyRef.current) {
      structKeyRef.current = nextKey;
      setStructSnap(snap);
    }
  }, [appendEvents, metricsStore]);

  const resetBoardVisuals = useCallback(
    (lab: ClusterLab) => {
      dotsRef.current = [];
      drawDotsToSvg(dotsSvgRef.current, [], anchorsRef.current);
      replaceLogs(lab.drainEvents());
      const snap = lab.snapshot();
      structKeyRef.current = lab.structureKey();
      lastMetricsTickRef.current = performance.now();
      metricsStore.publish(snap);
      setStructSnap(snap);
      setSelection(null);
    },
    [metricsStore, replaceLogs],
  );

  useSimLoop(
    rootRef,
    (dt) => {
      const lab = labRef.current;
      if (!lab) return;
      lab.update(dt);

      const flows = lab.drainFlows();
      const activeDots: LiveDot[] = [];
      const step = dt / DOT_TRAVEL_SECONDS;
      for (const d of dotsRef.current) {
        const k = d.k + step;
        if (k < 1) {
          activeDots.push({ from: d.from, to: d.to, color: d.color, k });
        }
      }
      for (const f of flows) {
        if (activeDots.length >= MAX_DOTS) break;
        if (step < 1) {
          activeDots.push({ from: f.from, to: f.to, color: f.color, k: step });
        }
      }
      dotsRef.current = activeDots;
      drawDotsToSvg(dotsSvgRef.current, activeDots, anchorsRef.current);

      const newEvents = lab.drainEvents();
      if (newEvents.length > 0) {
        appendEvents(newEvents);
      }

      const nextKey = lab.structureKey();
      const now = performance.now();
      if (nextKey !== structKeyRef.current) {
        structKeyRef.current = nextKey;
        lastMetricsTickRef.current = now;
        const snap = lab.snapshot();
        metricsStore.publish(snap);
        setStructSnap(snap);
      } else if (now - lastMetricsTickRef.current >= METRICS_INTERVAL_MS) {
        lastMetricsTickRef.current = now;
        metricsStore.publish(lab.snapshot());
      }
    },
    paused,
  );

  const handleAnchorsMeasured = useCallback((anchors: AnchorMap) => {
    anchorsRef.current = anchors;
    drawDotsToSvg(dotsSvgRef.current, dotsRef.current, anchors);
  }, []);

  const handleSelect = useCallback((sel: Selection) => {
    setSelection(sel);
    setSideTab("inspect");
  }, []);

  const openNewForm = useCallback((kind: "topic" | "producer" | "group") => {
    const seq = nextFormSeqRef.current++;
    setSideTab("inspect");
    if (kind === "topic") setSelection({ kind: "new-topic", seq });
    else if (kind === "producer") setSelection({ kind: "new-producer", seq });
    else setSelection({ kind: "new-group", seq });
  }, []);

  const handleAddBroker = useCallback(() => {
    const lab = labRef.current;
    if (!lab) return;
    const err = lab.addBroker();
    syncAfterMutation();
    if (!err) {
      const brokers = lab.snapshot().brokers;
      const last = brokers[brokers.length - 1];
      if (last) {
        setSelection({ kind: "broker", id: last.id });
        setSideTab("inspect");
      }
    }
  }, [syncAfterMutation]);

  const handleReset = useCallback(() => {
    const lab = labRef.current;
    if (!lab) return;
    if (lab.snapshot().challenge) {
      lab.restartChallenge();
    } else {
      lab.load(scenarioRef.current);
    }
    resetBoardVisuals(lab);
  }, [resetBoardVisuals]);

  const actions = useMemo<LabActions>(
    () => ({
      loadScenario: (id) => {
        const lab = labRef.current;
        if (!lab) return;
        scenarioRef.current = id;
        lab.load(id);
        setShowHint(false);
        resetBoardVisuals(lab);
      },
      startChallenge: (id) => {
        const lab = labRef.current;
        if (!lab) return;
        scenarioRef.current = "starter";
        lab.startChallenge(id);
        setShowHint(false);
        setSideTab("inspect");
        resetBoardVisuals(lab);
      },
      restartChallenge: () => {
        const lab = labRef.current;
        if (!lab) return;
        lab.restartChallenge();
        resetBoardVisuals(lab);
      },
      stopChallenge: () => {
        const lab = labRef.current;
        if (!lab) return;
        lab.stopChallenge();
        setShowHint(false);
        syncAfterMutation();
      },
      killBroker: (id) => {
        labRef.current?.killBroker(id);
        syncAfterMutation();
      },
      restartBroker: (id) => {
        labRef.current?.restartBroker(id);
        syncAfterMutation();
      },
      toggleSlow: (id) => {
        labRef.current?.toggleSlow(id);
        syncAfterMutation();
      },
      removeBroker: (id) => {
        const lab = labRef.current;
        if (!lab) return null;
        const err = lab.removeBroker(id);
        syncAfterMutation();
        if (!err) setSelection(null);
        return err;
      },
      addPartition: (topic) => {
        const lab = labRef.current;
        if (!lab) return null;
        const err = lab.addPartition(topic);
        syncAfterMutation();
        return err;
      },
      setMinIsr: (topic, n) => {
        labRef.current?.setMinIsr(topic, n);
        syncAfterMutation();
      },
      deleteTopic: (topic) => {
        labRef.current?.deleteTopic(topic);
        syncAfterMutation();
        setSelection(null);
      },
      setProducer: (id, c) => {
        labRef.current?.setProducer(id, c);
        syncAfterMutation();
      },
      deleteProducer: (id) => {
        labRef.current?.deleteProducer(id);
        syncAfterMutation();
        setSelection(null);
      },
      addConsumer: (group) => {
        labRef.current?.addConsumer(group);
        syncAfterMutation();
      },
      removeConsumer: (group) => {
        labRef.current?.removeConsumer(group);
        syncAfterMutation();
      },
      toggleConsumer: (group, memberId) => {
        labRef.current?.toggleConsumer(group, memberId);
        syncAfterMutation();
      },
      setGroupRate: (group, rate) => {
        labRef.current?.setGroupRate(group, rate);
        syncAfterMutation();
      },
      deleteGroup: (group) => {
        labRef.current?.deleteGroup(group);
        syncAfterMutation();
        setSelection(null);
      },
      createTopic: (input) => {
        const lab = labRef.current;
        if (!lab) return null;
        const err = lab.createTopic(input);
        syncAfterMutation();
        if (!err) {
          const created = lab.snapshot().topics.at(-1);
          if (created) setSelection({ kind: "topic", name: created.name });
        }
        return err;
      },
      createProducer: (input) => {
        const lab = labRef.current;
        if (!lab) return null;
        const err = lab.createProducer(input);
        syncAfterMutation();
        if (!err) {
          const created = lab.snapshot().producers.at(-1);
          if (created) setSelection({ kind: "producer", id: created.id });
        }
        return err;
      },
      createGroup: (input) => {
        const lab = labRef.current;
        if (!lab) return null;
        const err = lab.createGroup(input);
        syncAfterMutation();
        if (!err) {
          const created = lab.snapshot().groups.at(-1);
          if (created) setSelection({ kind: "group", name: created.name });
        }
        return err;
      },
    }),
    [resetBoardVisuals, syncAfterMutation],
  );

  return (
    <div className={styles.lab} ref={rootRef}>
      <div className={styles.labBar}>
        <span className={styles.title}>Cluster Lab</span>
        <button type="button" className="btn" onClick={handleAddBroker}>
          + Broker
        </button>
        <button type="button" className="btn" onClick={() => openNewForm("topic")}>
          + Topic
        </button>
        <button type="button" className="btn" onClick={() => openNewForm("producer")}>
          + Producer
        </button>
        <button type="button" className="btn" onClick={() => openNewForm("group")}>
          + Consumer group
        </button>
        <span className={styles.sp} />
        <SpeedButton className={styles.iconBtn} />
        <button type="button" className="btn" onClick={() => setPaused((p) => !p)}>
          {paused ? "Resume" : "Pause"}
        </button>
        <button type="button" className="btn" onClick={handleReset}>
          Reset
        </button>
      </div>

      <div className={styles.labMain}>
        <div className={styles.labStage}>
          <ClusterBoard
            snapshot={structSnap}
            selection={selection}
            metricsStore={metricsStore}
            dotsSvgRef={dotsSvgRef}
            onSelect={handleSelect}
            onOpenNew={openNewForm}
            onAnchorsMeasured={handleAnchorsMeasured}
          />
          <div className={styles.labLog}>
            <div className="eyebrow">Event log · newest first</div>
            {logs.map((ev) => {
              const levelCls =
                ev.level === "warn"
                  ? styles.warn
                  : ev.level === "bad"
                    ? styles.bad
                    : ev.level === "ok"
                      ? styles.ok
                      : "";
              return (
                <div
                  key={ev.id}
                  className={`${styles.labLogItem}${levelCls ? ` ${levelCls}` : ""}`}
                >
                  <time>{`${ev.t.toFixed(1).padStart(5, " ")}s`}</time>
                  {ev.msg}
                </div>
              );
            })}
          </div>
        </div>

        <LabSidebar
          snapshot={structSnap}
          selection={selection}
          sideTab={sideTab}
          showHint={showHint}
          metricsStore={metricsStore}
          actions={actions}
          onChangeTab={setSideTab}
          onToggleHint={() => setShowHint((h) => !h)}
        />
      </div>
    </div>
  );
}
