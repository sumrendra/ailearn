"use client";

import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { CHALLENGES, ClusterLab, type LabSnapshot, type ScenarioId } from "@/engines/kafka/cluster-lab";
import { diagnoseKafka, type KafkaFix, type KafkaFocus } from "@/engines/kafka/lab-diagnosis";
import { ClusterBoard } from "./ClusterBoard";
import { KafkaSidebar, type LabActions } from "./LabInspector";
import { useLabMetrics, type MetricsStore, type Selection } from "./lab-types";
import { LabFrame } from "./shell/LabChrome";
import { BoardWithHead, DiagnosisBox } from "./shell/Diagnosis";
import { useChallengeHash } from "./shell/labKeys";
import { useLabDriver } from "./shell/useLabDriver";

/** What is wrong right now, from the live snapshot. */
function KafkaDiagnosis({ store, onFix }: { store: MetricsStore; onFix: (f: KafkaFix) => void }) {
  const d = diagnoseKafka(useLabMetrics(store));
  const f = d.fix;
  return <DiagnosisBox d={d} fixLabel={f?.label} direct={Boolean(f?.action)} onFix={f ? () => onFix(f) : undefined} />;
}

export function KafkaClusterLab({ tools }: { tools?: ReactNode }) {
  const {
    modelRef,
    rootRef,
    dotsSvgRef,
    structSnap,
    metricsStore,
    logs,
    paused,
    setPaused,
    sync,
    resetVisuals,
    onAnchorsMeasured,
  } = useLabDriver<LabSnapshot, ClusterLab>(() => new ClusterLab());
  const [selection, setSelection] = useState<Selection>(null);
  const [showHint, setShowHint] = useState(false);
  const [focus, setFocus] = useState<KafkaFocus | null>(null);
  const scenarioRef = useRef<ScenarioId>("starter");
  const nextFormSeqRef = useRef<number>(1);

  const resetBoard = useCallback(() => {
    resetVisuals();
    setSelection(null);
    setFocus(null);
  }, [resetVisuals]);

  const handleSelect = useCallback((sel: Selection) => {
    setSelection(sel);
    setFocus(null);
  }, []);

  const openNewForm = useCallback((kind: "topic" | "producer" | "group") => {
    const seq = nextFormSeqRef.current++;
    if (kind === "topic") setSelection({ kind: "new-topic", seq });
    else if (kind === "producer") setSelection({ kind: "new-producer", seq });
    else setSelection({ kind: "new-group", seq });
  }, []);

  const handleAddBroker = useCallback(() => {
    const lab = modelRef.current;
    if (!lab) return;
    const err = lab.addBroker();
    sync();
    if (!err) {
      const last = lab.snapshot().brokers.at(-1);
      if (last) {
        setSelection({ kind: "broker", id: last.id });
      }
    }
  }, [modelRef, sync]);

  /** "Fix it here": act at once, or open the component with the one setting lit up. */
  const handleFix = useCallback(
    (f: KafkaFix) => {
      const lab = modelRef.current;
      if (!lab) return;
      const a = f.action;
      if (a) {
        if (a.kind === "kill-broker") lab.killBroker(a.id);
        else if (a.kind === "restart-broker") lab.restartBroker(a.id);
        else if (a.kind === "add-consumer") lab.addConsumer(a.group);
        else if (a.kind === "add-partition") lab.addPartition(a.topic);
        else {
          lab.restartChallenge();
          resetBoard();
          return;
        }
        sync();
        return;
      }
      const t = f.target;
      if (!t) return;
      if (t.kind === "new-group") setSelection({ kind: "new-group", seq: nextFormSeqRef.current++ });
      else setSelection(t);
      setFocus(f.focus ?? null);
    },
    [modelRef, resetBoard, sync],
  );

  const handleReset = useCallback(() => {
    const lab = modelRef.current;
    if (!lab) return;
    if (lab.snapshot().challenge) lab.restartChallenge();
    else lab.load(scenarioRef.current);
    resetBoard();
  }, [modelRef, resetBoard]);

  const actions = useMemo<LabActions>(
    () => ({
      loadScenario: (id) => {
        const lab = modelRef.current;
        if (!lab) return;
        scenarioRef.current = id;
        lab.load(id);
        setShowHint(false);
        resetBoard();
      },
      startChallenge: (id) => {
        const lab = modelRef.current;
        if (!lab) return;
        scenarioRef.current = "starter";
        lab.startChallenge(id);
        setShowHint(false);
        resetBoard();
      },
      restartChallenge: () => {
        const lab = modelRef.current;
        if (!lab) return;
        lab.restartChallenge();
        resetBoard();
      },
      stopChallenge: () => {
        const lab = modelRef.current;
        if (!lab) return;
        lab.stopChallenge();
        setShowHint(false);
        sync();
      },
      killBroker: (id) => {
        modelRef.current?.killBroker(id);
        sync();
      },
      restartBroker: (id) => {
        modelRef.current?.restartBroker(id);
        sync();
      },
      toggleSlow: (id) => {
        modelRef.current?.toggleSlow(id);
        sync();
      },
      removeBroker: (id) => {
        const lab = modelRef.current;
        if (!lab) return null;
        const err = lab.removeBroker(id);
        sync();
        if (!err) setSelection(null);
        return err;
      },
      addPartition: (topic) => {
        const lab = modelRef.current;
        if (!lab) return null;
        const err = lab.addPartition(topic);
        sync();
        return err;
      },
      setMinIsr: (topic, n) => {
        modelRef.current?.setMinIsr(topic, n);
        sync();
      },
      deleteTopic: (topic) => {
        modelRef.current?.deleteTopic(topic);
        sync();
        setSelection(null);
      },
      setProducer: (id, c) => {
        modelRef.current?.setProducer(id, c);
        sync();
      },
      deleteProducer: (id) => {
        modelRef.current?.deleteProducer(id);
        sync();
        setSelection(null);
      },
      addConsumer: (group) => {
        modelRef.current?.addConsumer(group);
        sync();
      },
      removeConsumer: (group) => {
        modelRef.current?.removeConsumer(group);
        sync();
      },
      toggleConsumer: (group, memberId) => {
        modelRef.current?.toggleConsumer(group, memberId);
        sync();
      },
      setGroupRate: (group, rate) => {
        modelRef.current?.setGroupRate(group, rate);
        sync();
      },
      deleteGroup: (group) => {
        modelRef.current?.deleteGroup(group);
        sync();
        setSelection(null);
      },
      createTopic: (input) => {
        const lab = modelRef.current;
        if (!lab) return null;
        const err = lab.createTopic(input);
        sync();
        if (!err) {
          const created = lab.snapshot().topics.at(-1);
          if (created) setSelection({ kind: "topic", name: created.name });
        }
        return err;
      },
      createProducer: (input) => {
        const lab = modelRef.current;
        if (!lab) return null;
        const err = lab.createProducer(input);
        sync();
        if (!err) {
          const created = lab.snapshot().producers.at(-1);
          if (created) setSelection({ kind: "producer", id: created.id });
        }
        return err;
      },
      createGroup: (input) => {
        const lab = modelRef.current;
        if (!lab) return null;
        const err = lab.createGroup(input);
        sync();
        if (!err) {
          const created = lab.snapshot().groups.at(-1);
          if (created) setSelection({ kind: "group", name: created.name });
        }
        return err;
      },
    }),
    [modelRef, resetBoard, sync],
  );
  useChallengeHash(CHALLENGES, actions.startChallenge);

  return (
    <LabFrame
      rootRef={rootRef}
      title="Cluster Lab"
      extraTools={tools}
      addButtons={
        <>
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
        </>
      }
      paused={paused}
      onTogglePause={() => setPaused((p) => !p)}
      onReset={handleReset}
      hasNext={false}
      board={
        <BoardWithHead head={<KafkaDiagnosis store={metricsStore} onFix={handleFix} />}>
        <ClusterBoard
          snapshot={structSnap}
          selection={selection}
          metricsStore={metricsStore}
          dotsSvgRef={dotsSvgRef}
          onSelect={handleSelect}
          onOpenNew={openNewForm}
          onAnchorsMeasured={onAnchorsMeasured}
        />
        </BoardWithHead>
      }
      logs={logs}
      sidebar={
        <KafkaSidebar
          snapshot={structSnap}
          selection={selection}
          showHint={showHint}
          metricsStore={metricsStore}
          actions={actions}
          onToggleHint={() => setShowHint((h) => !h)}
          focus={focus}
        />
      }
    />
  );
}
