"use client";

import { memo, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import {
  CHALLENGES,
  SCENARIOS,
  type Acks,
  type BrokerView,
  type GroupView,
  type KeyMode,
  type LabSnapshot,
  type OffsetReset,
  type ProducerView,
  type ScenarioId,
  type TopicView,
} from "@/engines/kafka/cluster-lab";
import {
  useLabMetrics,
  type MetricsStore,
  type Selection,
  type SideTab,
} from "./lab-types";
import styles from "./KafkaClusterLab.module.css";

export interface LabActions {
  loadScenario: (id: ScenarioId) => void;
  startChallenge: (id: string) => void;
  restartChallenge: () => void;
  stopChallenge: () => void;
  killBroker: (id: number) => void;
  restartBroker: (id: number) => void;
  toggleSlow: (id: number) => void;
  removeBroker: (id: number) => string | null;
  addPartition: (topic: string) => string | null;
  setMinIsr: (topic: string, n: number) => void;
  deleteTopic: (topic: string) => void;
  setProducer: (id: number, c: { rate?: number; acks?: Acks; keys?: KeyMode }) => void;
  deleteProducer: (id: number) => void;
  addConsumer: (group: string) => void;
  removeConsumer: (group: string) => void;
  toggleConsumer: (group: string, memberId: string) => void;
  setGroupRate: (group: string, rate: number) => void;
  deleteGroup: (group: string) => void;
  createTopic: (input: { name: string; partitions: number; rf: number; minIsr: number }) => string | null;
  createProducer: (input: { topic: string; rate: number; acks: Acks; keys: KeyMode }) => string | null;
  createGroup: (input: {
    name: string;
    topic: string;
    consumers: number;
    rate: number;
    reset: OffsetReset;
  }) => string | null;
}

function SegControl<T extends string | number>({
  options,
  value,
  onChange,
  label,
}: {
  options: ReadonlyArray<T>;
  value: T;
  onChange: (next: T) => void;
  label: string;
}) {
  return (
    <div className={styles.seg} role="group" aria-label={label}>
      {options.map((opt) => (
        <button
          key={String(opt)}
          type="button"
          aria-pressed={String(opt) === String(value)}
          onClick={() => onChange(opt)}
        >
          {String(opt)}
        </button>
      ))}
    </div>
  );
}

export function ActiveChallenge({
  metricsStore,
  showHint,
  onToggleHint,
  onRestart,
  onClose,
}: {
  metricsStore: MetricsStore;
  showHint: boolean;
  onToggleHint: () => void;
  onRestart: () => void;
  onClose: () => void;
}) {
  const snap = useLabMetrics(metricsStore);
  const c = snap.challenge;
  if (!c) return null;

  const msg = c.won ? c.win : c.failMsg ?? "";
  const holdTxt =
    !c.won && !c.failMsg && c.hold > 0 ? `Holding… ${c.hold.toFixed(1)}s of 5` : "";
  const pct = c.won ? 100 : Math.min(100, (c.hold / 5) * 100);

  return (
    <div className={`${styles.activeChal}${c.won ? ` ${styles.won}` : ""}`}>
      <b>
        {c.won ? "✓ " : ""}
        {c.title}
      </b>
      <div className={styles.msg}>{c.goal}</div>
      {!c.instant ? (
        <div className={styles.meter}>
          <i style={{ width: `${pct}%` }} />
        </div>
      ) : null}
      {holdTxt ? (
        <div className={styles.msg} style={{ marginTop: 4 }}>
          {holdTxt}
        </div>
      ) : null}
      {msg ? (
        <div
          className={styles.msg}
          style={{
            marginTop: 6,
            ...(c.failMsg && !c.won ? { color: "var(--bad)" } : {}),
          }}
        >
          {msg}
        </div>
      ) : null}
      <div className="btn-row" style={{ marginTop: 8 }}>
        {!c.won ? (
          <button type="button" className={styles.iconBtn} onClick={onToggleHint}>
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
      {showHint && !c.won ? (
        <div className={styles.msg} style={{ marginTop: 6 }}>
          {c.hint}
        </div>
      ) : null}
    </div>
  );
}

function BrokerInspector({
  broker,
  topics,
  actions,
}: {
  broker: BrokerView;
  topics: TopicView[];
  actions: LabActions;
}) {
  const [removeErr, setRemoveErr] = useState<string | null>(null);

  const rows: Array<{ key: string; label: string; role: string }> = [];
  for (const t of topics) {
    for (const p of t.partitions) {
      if (!p.replicas.includes(broker.id)) continue;
      rows.push({
        key: `${t.name}-${p.index}`,
        label: `${t.name}-${p.index}`,
        role:
          p.leader === broker.id
            ? "leader"
            : p.isr.includes(broker.id)
              ? "follower (in sync)"
              : "follower (out of sync)",
      });
    }
  }

  return (
    <>
      <h3>Broker {broker.id}</h3>
      <p className="note">{broker.up ? (broker.slow ? "Running, but slow" : "Running") : "Down"}</p>
      <div className="btn-row">
        {broker.up ? (
          <>
            <button
              type="button"
              className={`btn ${styles.danger}`}
              onClick={() => actions.killBroker(broker.id)}
            >
              Kill broker
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => actions.toggleSlow(broker.id)}
            >
              {broker.slow ? "Make healthy" : "Make slow"}
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn primary"
            onClick={() => actions.restartBroker(broker.id)}
          >
            Restart broker
          </button>
        )}
        {rows.length === 0 ? (
          <button
            type="button"
            className="btn"
            onClick={() => {
              const err = actions.removeBroker(broker.id);
              setRemoveErr(err);
            }}
          >
            Remove
          </button>
        ) : null}
      </div>
      {removeErr ? (
        <p className={styles.errMsg} style={{ marginTop: 8 }}>
          {removeErr}
        </p>
      ) : null}
      <h4>Replicas on this broker</h4>
      {rows.length > 0 ? (
        <table>
          <thead>
            <tr>
              <th scope="col">Partition</th>
              <th scope="col">Role</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td>{r.label}</td>
                <td>{r.role}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="note">None. Create a topic or add partitions to place replicas here.</p>
      )}
      <p className="note">
        Killing a broker that leads partitions triggers leader elections. Killing a follower only
        shrinks the ISR.
      </p>
    </>
  );
}

function TopicPartitionsTable({
  topicName,
  metricsStore,
}: {
  topicName: string;
  metricsStore: MetricsStore;
}) {
  const snap = useLabMetrics(metricsStore);
  const t = snap.topics.find((x) => x.name === topicName);
  if (!t) return null;
  const gs = snap.groups.filter((g) => g.topic === t.name);

  return (
    <div
      className={styles.tableWrap}
      tabIndex={0}
      role="region"
      aria-label={`Partitions for ${t.name}`}
    >
      <table>
        <thead>
          <tr>
            <th scope="col">P</th>
            <th scope="col">Leader</th>
            <th scope="col">ISR</th>
            <th scope="col">HW</th>
            {gs.map((g) => (
              <th key={g.name} scope="col">
                lag {g.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {t.partitions.map((p) => (
            <tr key={p.index}>
              <td>{p.index}</td>
              <td>{p.offline ? "offline" : p.leader === null ? "electing…" : `B${p.leader}`}</td>
              <td>{p.isr.length > 0 ? p.isr.map((x) => `B${x}`).join(" ") : "—"}</td>
              <td>{p.hw}</td>
              {gs.map((g) => (
                <td key={g.name}>{g.lagByPartition[p.index] ?? 0}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TopicInspector({
  topic,
  metricsStore,
  actions,
}: {
  topic: TopicView;
  metricsStore: MetricsStore;
  actions: LabActions;
}) {
  const [partErr, setPartErr] = useState<string | null>(null);
  const minIsrOptions = Array.from({ length: topic.rf }, (_, i) => i + 1);

  return (
    <>
      <h3 style={{ "--c": topic.color } as CSSProperties}>
        <i aria-hidden="true" />
        {topic.name}
      </h3>
      <p className="note">
        {topic.partitions.length} partitions · replication factor {topic.rf}
      </p>
      <div className={styles.ctl}>
        <div className={styles.lbl}>
          Partitions <b>{topic.partitions.length}</b>
        </div>
        <div className="btn-row">
          <button
            type="button"
            className="btn"
            onClick={() => {
              const err = actions.addPartition(topic.name);
              setPartErr(err);
            }}
          >
            + Add partition
          </button>
        </div>
        {partErr ? (
          <p className={styles.errMsg} style={{ marginTop: 6, marginBottom: 0 }}>
            {partErr}
          </p>
        ) : null}
        <p className="note" style={{ marginTop: 6 }}>
          Kafka can add partitions but never remove them. Adding one remaps keys.
        </p>
      </div>

      <div className={styles.ctl}>
        <div className={styles.lbl}>min.insync.replicas</div>
        <SegControl
          label="min.insync.replicas"
          options={minIsrOptions}
          value={topic.minIsr}
          onChange={(n) => actions.setMinIsr(topic.name, n)}
        />
        <p className="note" style={{ marginTop: 6 }}>
          With acks=all, writes are rejected when fewer replicas than this are in sync.
        </p>
      </div>

      <h4>Partitions</h4>
      <TopicPartitionsTable topicName={topic.name} metricsStore={metricsStore} />
      <p className="note">
        HW = high watermark: what every in-sync replica has, and the most consumers can read.
      </p>
      <div className="btn-row" style={{ marginTop: 14 }}>
        <button
          type="button"
          className={`btn ${styles.danger}`}
          onClick={() => actions.deleteTopic(topic.name)}
        >
          Delete topic
        </button>
      </div>
    </>
  );
}

function ProducerStats({
  producerId,
  metricsStore,
}: {
  producerId: number;
  metricsStore: MetricsStore;
}) {
  const snap = useLabMetrics(metricsStore);
  const p = snap.producers.find((x) => x.id === producerId);
  if (!p) return null;

  return (
    <div className={styles.stat}>
      <div>
        sent<b>{p.stats.sent}</b>
      </div>
      <div>
        acknowledged<b>{p.stats.acked}</b>
      </div>
      <div className={styles.bad}>
        acked &amp; lost<b>{p.stats.lost}</b>
      </div>
      <div className={styles.warn}>
        rejected<b>{p.stats.rejected}</b>
      </div>
    </div>
  );
}

function ProducerInspector({
  producer,
  metricsStore,
  actions,
}: {
  producer: ProducerView;
  metricsStore: MetricsStore;
  actions: LabActions;
}) {
  const rateId = useId();

  return (
    <>
      <h3>Producer → {producer.topic}</h3>
      <div className={styles.ctl}>
        <label htmlFor={rateId}>
          Rate <b>{producer.rate}</b>
        </label>
        <input
          id={rateId}
          type="range"
          min={0}
          max={20}
          step={1}
          value={producer.rate}
          onChange={(e) => actions.setProducer(producer.id, { rate: Number(e.target.value) })}
        />
      </div>

      <div className={styles.ctl}>
        <div className={styles.lbl}>acks</div>
        <SegControl<Acks>
          label="acks"
          options={["0", "1", "all"]}
          value={producer.acks}
          onChange={(acks) => actions.setProducer(producer.id, { acks })}
        />
        <p className="note" style={{ marginTop: 6 }}>
          0: don&apos;t wait. 1: leader has it. all: every in-sync replica has it.
        </p>
      </div>

      <div className={styles.ctl}>
        <div className={styles.lbl}>Keys</div>
        <SegControl<KeyMode>
          label="Keys"
          options={["spread", "hot", "none"]}
          value={producer.keys}
          onChange={(keys) => actions.setProducer(producer.id, { keys })}
        />
        <p className="note" style={{ marginTop: 6 }}>
          spread: 12 customer IDs. hot: one key sends half the traffic. none: no key, batches
          rotate across partitions.
        </p>
      </div>

      <ProducerStats producerId={producer.id} metricsStore={metricsStore} />

      <div className="btn-row">
        <button
          type="button"
          className={`btn ${styles.danger}`}
          onClick={() => actions.deleteProducer(producer.id)}
        >
          Remove producer
        </button>
      </div>
    </>
  );
}

function GroupLagStat({
  groupName,
  metricsStore,
}: {
  groupName: string;
  metricsStore: MetricsStore;
}) {
  const snap = useLabMetrics(metricsStore);
  const g = snap.groups.find((x) => x.name === groupName);
  if (!g) return null;
  return <b>{g.lag}</b>;
}

function GroupInspector({
  group,
  metricsStore,
  actions,
}: {
  group: GroupView;
  metricsStore: MetricsStore;
  actions: LabActions;
}) {
  const rateId = useId();

  return (
    <>
      <h3>Group {group.name}</h3>
      <p className="note">
        Reads {group.topic} · started from the {group.reset} offset
      </p>

      <div className={styles.ctl}>
        <div className={styles.lbl}>
          Consumers <b>{group.members.length}</b>
        </div>
        <div className="btn-row">
          <button
            type="button"
            className="btn"
            disabled={group.members.length >= 8}
            onClick={() => actions.addConsumer(group.name)}
          >
            + Consumer
          </button>
          <button
            type="button"
            className="btn"
            disabled={group.members.length <= 1}
            onClick={() => actions.removeConsumer(group.name)}
          >
            − Consumer
          </button>
        </div>
      </div>

      <div className={styles.ctl}>
        <label htmlFor={rateId}>
          Each consumer processes <b>{group.rate}</b>/s
        </label>
        <input
          id={rateId}
          type="range"
          min={1}
          max={10}
          step={1}
          value={group.rate}
          onChange={(e) => actions.setGroupRate(group.name, Number(e.target.value))}
        />
      </div>

      <h4>Members</h4>
      <table>
        <thead>
          <tr>
            <th scope="col">
              <span className={styles.srOnly}>Member</span>
            </th>
            <th scope="col">Partitions</th>
            <th scope="col">
              <span className={styles.srOnly}>Action</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {group.members.map((m) => (
            <tr key={m.id}>
              <td>{m.id}</td>
              <td>
                {m.dead
                  ? "crashed"
                  : group.rebalancing
                    ? "rebalancing…"
                    : m.assigned.length > 0
                      ? m.assigned.map((i) => `P${i}`).join(" ")
                      : "idle"}
              </td>
              <td>
                <button
                  type="button"
                  className={styles.iconBtn}
                  onClick={() => actions.toggleConsumer(group.name, m.id)}
                >
                  {m.dead ? "revive" : "crash"}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className={styles.stat}>
        <div>
          total lag
          <GroupLagStat groupName={group.name} metricsStore={metricsStore} />
        </div>
        <div>
          per consumer<b>{group.rate}/s</b>
        </div>
      </div>

      <p className="note">
        Any membership change triggers a rebalance: the whole group pauses while partitions are
        reassigned.
      </p>

      <div className="btn-row">
        <button
          type="button"
          className={`btn ${styles.danger}`}
          onClick={() => actions.deleteGroup(group.name)}
        >
          Delete group
        </button>
      </div>
    </>
  );
}

function NewTopicForm({
  snapshot,
  actions,
}: {
  snapshot: LabSnapshot;
  actions: LabActions;
}) {
  const ups = snapshot.brokers.filter((b) => b.up).length;
  const [name, setName] = useState(() => `topic-${snapshot.topics.length + 1}`);
  const [partitions, setPartitions] = useState(3);
  const [rf, setRf] = useState(() => Math.max(1, Math.min(3, ups)));
  const [minIsr, setMinIsr] = useState(() => Math.max(1, Math.min(2, ups)));
  const [err, setErr] = useState<string | null>(null);

  const nameId = useId();
  const partId = useId();
  const rfOptions = Array.from({ length: Math.min(3, Math.max(1, ups)) }, (_, i) => i + 1);
  const activeRf = rfOptions.includes(rf) ? rf : rfOptions[rfOptions.length - 1];

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const nextErr = actions.createTopic({
          name,
          partitions,
          rf: ups === 0 ? 1 : activeRf,
          minIsr,
        });
        setErr(nextErr);
      }}
    >
      <h3>New topic</h3>
      <div className={styles.ctl}>
        <label htmlFor={nameId}>Name</label>
        <input
          id={nameId}
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <div className={styles.ctl}>
        <label htmlFor={partId}>
          Partitions <b>{partitions}</b>
        </label>
        <input
          id={partId}
          type="range"
          min={1}
          max={12}
          step={1}
          value={partitions}
          onChange={(e) => setPartitions(Number(e.target.value))}
        />
      </div>
      <div className={styles.ctl}>
        <div className={styles.lbl}>Replication factor</div>
        <SegControl
          label="Replication factor"
          options={rfOptions}
          value={activeRf}
          onChange={setRf}
        />
      </div>
      <div className={styles.ctl}>
        <div className={styles.lbl}>min.insync.replicas</div>
        <SegControl
          label="min.insync.replicas"
          options={[1, 2, 3]}
          value={minIsr}
          onChange={setMinIsr}
        />
      </div>
      {err ? <p className={styles.errMsg}>{err}</p> : null}
      <div className="btn-row">
        <button type="submit" className="btn primary">
          Create topic
        </button>
      </div>
    </form>
  );
}

function NewProducerForm({
  snapshot,
  actions,
}: {
  snapshot: LabSnapshot;
  actions: LabActions;
}) {
  const freeTopics = snapshot.topics.filter(
    (t) => !snapshot.producers.some((p) => p.topic === t.name),
  );
  const [topic, setTopic] = useState(() => freeTopics[0]?.name ?? "");
  const [rate, setRate] = useState(4);
  const [acks, setAcks] = useState<Acks>("all");
  const [keys, setKeys] = useState<KeyMode>("spread");
  const [err, setErr] = useState<string | null>(null);

  const rateId = useId();
  const selectedTopic = freeTopics.some((t) => t.name === topic)
    ? topic
    : (freeTopics[0]?.name ?? "");

  return (
    <>
      <h3>New producer</h3>
      {freeTopics.length === 0 ? (
        <p className="note">Every topic already has a producer. Create another topic first.</p>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const nextErr = actions.createProducer({
              topic: selectedTopic,
              rate,
              acks,
              keys,
            });
            setErr(nextErr);
          }}
        >
          <div className={styles.ctl}>
            <div className={styles.lbl}>Topic</div>
            <SegControl
              label="Topic"
              options={freeTopics.map((t) => t.name)}
              value={selectedTopic}
              onChange={setTopic}
            />
          </div>
          <div className={styles.ctl}>
            <label htmlFor={rateId}>
              Rate <b>{rate}</b>/s
            </label>
            <input
              id={rateId}
              type="range"
              min={0}
              max={20}
              step={1}
              value={rate}
              onChange={(e) => setRate(Number(e.target.value))}
            />
          </div>
          <div className={styles.ctl}>
            <div className={styles.lbl}>acks</div>
            <SegControl<Acks>
              label="acks"
              options={["0", "1", "all"]}
              value={acks}
              onChange={setAcks}
            />
          </div>
          <div className={styles.ctl}>
            <div className={styles.lbl}>Keys</div>
            <SegControl<KeyMode>
              label="Keys"
              options={["spread", "hot", "none"]}
              value={keys}
              onChange={setKeys}
            />
          </div>
          {err ? <p className={styles.errMsg}>{err}</p> : null}
          <div className="btn-row">
            <button type="submit" className="btn primary">
              Start producer
            </button>
          </div>
        </form>
      )}
    </>
  );
}

function NewGroupForm({
  snapshot,
  actions,
}: {
  snapshot: LabSnapshot;
  actions: LabActions;
}) {
  const [name, setName] = useState(() => `group-${snapshot.groups.length + 1}`);
  const [topic, setTopic] = useState(() => snapshot.topics[0]?.name ?? "");
  const [consumers, setConsumers] = useState(2);
  const [rate, setRate] = useState(2);
  const [reset, setReset] = useState<OffsetReset>("latest");
  const [err, setErr] = useState<string | null>(null);

  const nameId = useId();
  const consumersId = useId();
  const rateId = useId();
  const selectedTopic = snapshot.topics.some((t) => t.name === topic)
    ? topic
    : (snapshot.topics[0]?.name ?? "");

  return (
    <>
      <h3>New consumer group</h3>
      {snapshot.topics.length === 0 ? (
        <p className="note">Create a topic first.</p>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const nextErr = actions.createGroup({
              name,
              topic: selectedTopic,
              consumers,
              rate,
              reset,
            });
            setErr(nextErr);
          }}
        >
          <div className={styles.ctl}>
            <label htmlFor={nameId}>Name</label>
            <input
              id={nameId}
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className={styles.ctl}>
            <div className={styles.lbl}>Topic</div>
            <SegControl
              label="Topic"
              options={snapshot.topics.map((t) => t.name)}
              value={selectedTopic}
              onChange={setTopic}
            />
          </div>
          <div className={styles.ctl}>
            <label htmlFor={consumersId}>
              Consumers <b>{consumers}</b>
            </label>
            <input
              id={consumersId}
              type="range"
              min={1}
              max={8}
              step={1}
              value={consumers}
              onChange={(e) => setConsumers(Number(e.target.value))}
            />
          </div>
          <div className={styles.ctl}>
            <label htmlFor={rateId}>
              Each processes <b>{rate}</b>/s
            </label>
            <input
              id={rateId}
              type="range"
              min={1}
              max={10}
              step={1}
              value={rate}
              onChange={(e) => setRate(Number(e.target.value))}
            />
          </div>
          <div className={styles.ctl}>
            <div className={styles.lbl}>Start from (auto.offset.reset)</div>
            <SegControl<OffsetReset>
              label="Start from (auto.offset.reset)"
              options={["latest", "earliest"]}
              value={reset}
              onChange={setReset}
            />
          </div>
          {err ? <p className={styles.errMsg}>{err}</p> : null}
          <div className="btn-row">
            <button type="submit" className="btn primary">
              Create group
            </button>
          </div>
        </form>
      )}
    </>
  );
}

function ClusterOverview({
  snapshot,
  actions,
  onOpenChallenges,
}: {
  snapshot: LabSnapshot;
  actions: LabActions;
  onOpenChallenges: () => void;
}) {
  const brokersUp = snapshot.brokers.filter((b) => b.up).length;
  const parts = snapshot.topics.reduce((a, t) => a + t.partitions.length, 0);

  return (
    <>
      <h3>Cluster</h3>
      <p className="note">
        Click any broker, topic, producer or consumer group to inspect and change it.
      </p>
      <div className={styles.stat}>
        <div>
          brokers up<b>{brokersUp} / {snapshot.brokers.length}</b>
        </div>
        <div>
          topics<b>{snapshot.topics.length}</b>
        </div>
        <div>
          partitions<b>{parts}</b>
        </div>
        <div>
          consumer groups<b>{snapshot.groups.length}</b>
        </div>
      </div>

      <h4>Start from</h4>
      <div className="btn-row">
        {SCENARIOS.map((s) => (
          <button
            key={s.id}
            type="button"
            className="btn"
            onClick={() => actions.loadScenario(s.id)}
          >
            {s.title}
          </button>
        ))}
      </div>

      <h4>Things to try</h4>
      <ul>
        <li>Kill the broker that leads the most partitions and read the event log.</li>
        <li>
          Set the producer to <code>acks=1</code>, then kill a leader.
        </li>
        <li>Make a broker slow and watch it fall out of the ISR.</li>
        <li>
          Add a consumer group starting from <em>earliest</em> to replay history.
        </li>
        <li>Add more consumers than partitions.</li>
      </ul>

      <div className="btn-row" style={{ marginTop: 12 }}>
        <button type="button" className="btn" onClick={onOpenChallenges}>
          Open challenges →
        </button>
      </div>
    </>
  );
}

const InspectorBody = memo(function InspectorBody({
  snapshot,
  selection,
  metricsStore,
  actions,
  onOpenChallenges,
}: {
  snapshot: LabSnapshot;
  selection: Selection;
  metricsStore: MetricsStore;
  actions: LabActions;
  onOpenChallenges: () => void;
}) {
  if (selection?.kind === "broker") {
    const b = snapshot.brokers.find((x) => x.id === selection.id);
    if (b) {
      return (
        <BrokerInspector
          key={`broker-${b.id}`}
          broker={b}
          topics={snapshot.topics}
          actions={actions}
        />
      );
    }
  } else if (selection?.kind === "topic") {
    const t = snapshot.topics.find((x) => x.name === selection.name);
    if (t) {
      return (
        <TopicInspector
          key={`topic-${t.name}`}
          topic={t}
          metricsStore={metricsStore}
          actions={actions}
        />
      );
    }
  } else if (selection?.kind === "producer") {
    const p = snapshot.producers.find((x) => x.id === selection.id);
    if (p) {
      return (
        <ProducerInspector
          key={`producer-${p.id}`}
          producer={p}
          metricsStore={metricsStore}
          actions={actions}
        />
      );
    }
  } else if (selection?.kind === "group") {
    const g = snapshot.groups.find((x) => x.name === selection.name);
    if (g) {
      return (
        <GroupInspector
          key={`group-${g.name}`}
          group={g}
          metricsStore={metricsStore}
          actions={actions}
        />
      );
    }
  } else if (selection?.kind === "new-topic") {
    return (
      <NewTopicForm
        key={`new-topic-${selection.seq}`}
        snapshot={snapshot}
        actions={actions}
      />
    );
  } else if (selection?.kind === "new-producer") {
    return (
      <NewProducerForm
        key={`new-producer-${selection.seq}`}
        snapshot={snapshot}
        actions={actions}
      />
    );
  } else if (selection?.kind === "new-group") {
    return (
      <NewGroupForm
        key={`new-group-${selection.seq}`}
        snapshot={snapshot}
        actions={actions}
      />
    );
  }

  return (
    <ClusterOverview
      snapshot={snapshot}
      actions={actions}
      onOpenChallenges={onOpenChallenges}
    />
  );
});

const ChallengesBody = memo(function ChallengesBody({
  metricsStore,
  onStartChallenge,
}: {
  metricsStore: MetricsStore;
  onStartChallenge: (id: string) => void;
}) {
  const snap = useLabMetrics(metricsStore);
  const completed = new Set(snap.completed);

  return (
    <>
      <p className="note" style={{ marginTop: 0 }}>
        Each challenge loads a setup with a goal. The lab checks your solution as it runs.
      </p>
      {CHALLENGES.map((c) => {
        const isCurrent = snap.challenge?.id === c.id;
        return (
          <div key={c.id} className={styles.chal}>
            <h5>
              {c.title}
              <span>{completed.has(c.id) ? "✓ done" : ""}</span>
            </h5>
            <p>{c.goal}</p>
            <button
              type="button"
              className="btn"
              onClick={() => onStartChallenge(c.id)}
            >
              {isCurrent ? "Restart" : "Start"}
            </button>
          </div>
        );
      })}
    </>
  );
});

export function LabSidebar({
  snapshot,
  selection,
  sideTab,
  showHint,
  metricsStore,
  actions,
  onChangeTab,
  onToggleHint,
}: {
  snapshot: LabSnapshot;
  selection: Selection;
  sideTab: SideTab;
  showHint: boolean;
  metricsStore: MetricsStore;
  actions: LabActions;
  onChangeTab: (tab: SideTab) => void;
  onToggleHint: () => void;
}) {
  const inspectTabId = useId();
  const challengesTabId = useId();
  const inspectBtnRef = useRef<HTMLButtonElement>(null);
  const challengesBtnRef = useRef<HTMLButtonElement>(null);

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, current: SideTab) => {
    let next: SideTab | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      next = current === "inspect" ? "challenges" : "inspect";
    } else if (e.key === "Home") {
      next = "inspect";
    } else if (e.key === "End") {
      next = "challenges";
    }
    if (!next) return;
    e.preventDefault();
    onChangeTab(next);
    (next === "inspect" ? inspectBtnRef.current : challengesBtnRef.current)?.focus();
  };

  return (
    <aside className={styles.labSide}>
      <ActiveChallenge
        metricsStore={metricsStore}
        showHint={showHint}
        onToggleHint={onToggleHint}
        onRestart={actions.restartChallenge}
        onClose={actions.stopChallenge}
      />

      <div className={styles.sideTabs} role="tablist" aria-label="Lab sidebar">
        <button
          ref={inspectBtnRef}
          id={inspectTabId}
          type="button"
          role="tab"
          aria-selected={sideTab === "inspect"}
          tabIndex={sideTab === "inspect" ? 0 : -1}
          onClick={() => onChangeTab("inspect")}
          onKeyDown={(e) => handleTabKeyDown(e, "inspect")}
        >
          Inspector
        </button>
        <button
          ref={challengesBtnRef}
          id={challengesTabId}
          type="button"
          role="tab"
          aria-selected={sideTab === "challenges"}
          tabIndex={sideTab === "challenges" ? 0 : -1}
          onClick={() => onChangeTab("challenges")}
          onKeyDown={(e) => handleTabKeyDown(e, "challenges")}
        >
          Challenges
        </button>
      </div>

      <div
        className={styles.sidePanel}
        role="tabpanel"
        aria-labelledby={inspectTabId}
        hidden={sideTab !== "inspect"}
      >
        <div className={styles.sideBody}>
          <InspectorBody
            snapshot={snapshot}
            selection={selection}
            metricsStore={metricsStore}
            actions={actions}
            onOpenChallenges={() => onChangeTab("challenges")}
          />
        </div>
      </div>

      <div
        className={styles.sidePanel}
        role="tabpanel"
        aria-labelledby={challengesTabId}
        hidden={sideTab !== "challenges"}
      >
        <div className={styles.sideBody}>
          <ChallengesBody
            metricsStore={metricsStore}
            onStartChallenge={actions.startChallenge}
          />
        </div>
      </div>
    </aside>
  );
}
