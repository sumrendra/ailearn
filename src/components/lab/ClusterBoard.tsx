"use client";

import { memo, useLayoutEffect, useEffect, useRef, type CSSProperties, type RefObject } from "react";
import type { LabSnapshot } from "@/engines/kafka/cluster-lab";
import {
  curve,
  selectionKey,
  useLabMetrics,
  type AnchorBox,
  type AnchorMap,
  type MetricsStore,
  type Selection,
} from "./lab-types";
import styles from "./KafkaClusterLab.module.css";
import shell from "./shell/lab.module.css";

interface ClusterBoardProps {
  snapshot: LabSnapshot;
  selection: Selection;
  metricsStore: MetricsStore;
  dotsSvgRef: RefObject<SVGSVGElement | null>;
  onSelect: (sel: Selection) => void;
  onOpenNew: (kind: "topic" | "producer" | "group") => void;
  onAnchorsMeasured: (anchors: AnchorMap) => void;
}

function ProducerMetrics({
  metricsStore,
  producerId,
}: {
  metricsStore: MetricsStore;
  producerId: number;
}) {
  const snap = useLabMetrics(metricsStore);
  const pr = snap.producers.find((p) => p.id === producerId);
  if (!pr) return null;
  return (
    <span className={shell.kv}>
      <span>
        acked <b>{pr.stats.acked}</b>
      </span>
      <span>
        lost <b className={shell.bad}>{pr.stats.lost}</b>
      </span>
      <span>
        rejected <b className={shell.warn}>{pr.stats.rejected}</b>
      </span>
    </span>
  );
}

function BehindBadge({
  metricsStore,
  topicName,
  partIndex,
  brokerId,
}: {
  metricsStore: MetricsStore;
  topicName: string;
  partIndex: number;
  brokerId: number;
}) {
  const snap = useLabMetrics(metricsStore);
  const topic = snap.topics.find((t) => t.name === topicName);
  const part = topic?.partitions[partIndex];
  const behind = part?.behind[brokerId] ?? 0;
  return behind > 0 ? <em>−{behind}</em> : null;
}

function GroupLag({
  metricsStore,
  groupName,
}: {
  metricsStore: MetricsStore;
  groupName: string;
}) {
  const snap = useLabMetrics(metricsStore);
  const g = snap.groups.find((x) => x.name === groupName);
  if (!g) return null;
  return <b>{g.lag}</b>;
}

function drawLinksAndMeasure(
  board: HTMLDivElement,
  linksSvg: SVGSVGElement,
  dotsSvg: SVGSVGElement | null,
  snapshot: LabSnapshot,
): AnchorMap {
  const br = board.getBoundingClientRect();
  const sx = board.scrollLeft;
  const sy = board.scrollTop;
  const anchors: AnchorMap = {};

  board.querySelectorAll<HTMLElement>("[data-anchor]").forEach((el) => {
    const key = el.dataset.anchor;
    if (!key) return;
    const r = el.getBoundingClientRect();
    anchors[key] = {
      l: r.left - br.left + sx,
      r: r.right - br.left + sx,
      y: r.top - br.top + sy + r.height / 2,
    };
  });

  const w = String(board.scrollWidth);
  const h = String(board.scrollHeight);
  linksSvg.setAttribute("width", w);
  linksSvg.setAttribute("height", h);
  if (dotsSvg) {
    dotsSvg.setAttribute("width", w);
    dotsSvg.setAttribute("height", h);
  }

  const paths: SVGPathElement[] = [];
  const appendCurve = (
    a: AnchorBox,
    b: AnchorBox,
    color: string,
    opacity: string,
    width: string,
    dash?: string,
  ) => {
    const [x0, y0, x1, y1, x2, y2, x3, y3] = curve(a, b);
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", `M${x0} ${y0} C ${x1} ${y1}, ${x2} ${y2}, ${x3} ${y3}`);
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", color);
    path.setAttribute("stroke-opacity", opacity);
    path.setAttribute("stroke-width", width);
    if (dash) path.setAttribute("stroke-dasharray", dash);
    paths.push(path);
  };

  const topicMap = new Map(snapshot.topics.map((t) => [t.name, t]));

  for (const pr of snapshot.producers) {
    const t = topicMap.get(pr.topic);
    const a = anchors[`prod:${pr.id}`];
    if (!t || !a) continue;
    for (const p of t.partitions) {
      if (p.leader === null) continue;
      const b = anchors[`rep:${t.name}:${p.index}:${p.leader}`];
      if (b) appendCurve(a, b, t.color, "0.28", "1.5");
    }
  }

  for (const g of snapshot.groups) {
    const t = topicMap.get(g.topic);
    if (!t) continue;
    for (const m of g.members) {
      for (const i of m.assigned) {
        const p = t.partitions[i];
        if (!p || p.leader === null) continue;
        const a = anchors[`rep:${t.name}:${i}:${p.leader}`];
        const b = anchors[`cons:${g.name}:${m.id}`];
        if (a && b) appendCurve(a, b, t.color, "0.22", "1.3", "4 3");
      }
    }
  }

  linksSvg.replaceChildren(...paths);
  return anchors;
}

export const ClusterBoard = memo(function ClusterBoard({
  snapshot,
  selection,
  metricsStore,
  dotsSvgRef,
  onSelect,
  onOpenNew,
  onAnchorsMeasured,
}: ClusterBoardProps) {
  const boardRef = useRef<HTMLDivElement>(null);
  const linksSvgRef = useRef<SVGSVGElement>(null);
  const latestSnapshotRef = useRef(snapshot);
  const latestOnMeasuredRef = useRef(onAnchorsMeasured);

  useLayoutEffect(() => {
    latestSnapshotRef.current = snapshot;
    latestOnMeasuredRef.current = onAnchorsMeasured;
    const board = boardRef.current;
    const linksSvg = linksSvgRef.current;
    if (!board || !linksSvg) return;
    const anchors = drawLinksAndMeasure(board, linksSvg, dotsSvgRef.current, snapshot);
    onAnchorsMeasured(anchors);
  }, [snapshot, dotsSvgRef, onAnchorsMeasured]);

  useEffect(() => {
    const board = boardRef.current;
    if (!board) return;
    const remeasure = () => {
      const linksSvg = linksSvgRef.current;
      if (!linksSvg) return;
      const anchors = drawLinksAndMeasure(
        board,
        linksSvg,
        dotsSvgRef.current,
        latestSnapshotRef.current,
      );
      latestOnMeasuredRef.current(anchors);
    };
    const ro = new ResizeObserver(remeasure);
    ro.observe(board);
    window.addEventListener("resize", remeasure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", remeasure);
    };
  }, [dotsSvgRef]);

  const selKey = selectionKey(selection);
  const topicByName = new Map(snapshot.topics.map((t) => [t.name, t]));
  const brokerById = new Map(snapshot.brokers.map((b) => [b.id, b]));

  return (
    <div className={`${shell.labBoard} ${styles.board}`} ref={boardRef}>
      <svg className={shell.labLinks} ref={linksSvgRef} aria-hidden="true" />

      <div className={shell.labCol}>
        <div className="eyebrow">Producers</div>
        {snapshot.producers.length > 0 ? (
          snapshot.producers.map((pr) => {
            const topic = topicByName.get(pr.topic);
            const color = topic?.color ?? "var(--accent)";
            const isSel = selKey === `producer:${pr.id}`;
            return (
              <button
                key={pr.id}
                type="button"
                className={`${shell.lcard}${isSel ? ` ${shell.sel}` : ""}`}
                data-anchor={`prod:${pr.id}`}
                style={{ borderLeft: `3px solid ${color}` }}
                onClick={() => onSelect({ kind: "producer", id: pr.id })}
              >
                <span className={shell.lcardH}>
                  <b>Producer</b>
                  <span>→ {pr.topic}</span>
                </span>
                <span className={shell.kv}>
                  <span>
                    <b>{pr.rate}</b>/s
                  </span>
                  <span>
                    acks=<b>{pr.acks}</b>
                  </span>
                  <span>
                    keys <b>{pr.keys}</b>
                  </span>
                </span>
                <ProducerMetrics metricsStore={metricsStore} producerId={pr.id} />
              </button>
            );
          })
        ) : (
          <button type="button" className={shell.empty} onClick={() => onOpenNew("producer")}>
            + Add a producer
          </button>
        )}
      </div>

      <div className={styles.labCluster}>
        <div className="eyebrow">Cluster · topics</div>
        <div className={styles.labTopics}>
          {snapshot.topics.length > 0 ? (
            snapshot.topics.map((t) => {
              const isSel = selKey === `topic:${t.name}`;
              return (
                <button
                  key={t.name}
                  type="button"
                  className={`${styles.tchip}${isSel ? ` ${styles.sel}` : ""}`}
                  style={{ "--c": t.color } as CSSProperties}
                  onClick={() => onSelect({ kind: "topic", name: t.name })}
                >
                  <i aria-hidden="true" />
                  {t.name}{" "}
                  <small>
                    {t.partitions.length}p · RF{t.rf} · min.isr {t.minIsr}
                  </small>
                </button>
              );
            })
          ) : (
            <button type="button" className={shell.empty} onClick={() => onOpenNew("topic")}>
              + Create a topic
            </button>
          )}
        </div>

        <div className={styles.labBrokers}>
          {snapshot.brokers.map((b) => {
            const isSel = selKey === `broker:${b.id}`;
            const statusCls = !b.up ? shell.bad : b.slow ? shell.warn : shell.okc;
            const reps: Array<{
              key: string;
              topicName: string;
              topicColor: string;
              partIndex: number;
              lead: boolean;
              offline: boolean;
              inIsr: boolean;
            }> = [];

            for (const t of snapshot.topics) {
              for (const p of t.partitions) {
                if (!p.replicas.includes(b.id)) continue;
                reps.push({
                  key: `${t.name}:${p.index}:${b.id}`,
                  topicName: t.name,
                  topicColor: t.color,
                  partIndex: p.index,
                  lead: p.leader === b.id,
                  offline: p.offline,
                  inIsr: p.isr.includes(b.id),
                });
              }
            }

            return (
              <div
                key={b.id}
                className={`${shell.lcard}${!b.up ? ` ${shell.down}` : ""}${isSel ? ` ${shell.sel}` : ""}`}
                onClick={() => onSelect({ kind: "broker", id: b.id })}
              >
                <div className={shell.lcardH}>
                  <button
                    type="button"
                    className={styles.brokerTitleBtn}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect({ kind: "broker", id: b.id });
                    }}
                  >
                    Broker {b.id}
                  </button>
                  <span className={statusCls}>
                    {!b.up ? "✕ down" : b.slow ? "slow" : "up"}
                    {b.up ? ` · leads ${b.leads}` : ""}
                  </span>
                </div>
                <div className={styles.reps}>
                  {reps.length > 0 ? (
                    reps.map((r) => {
                      const br = brokerById.get(b.id);
                      const brokerUp = br ? br.up : b.up;
                      const chipStateCls = !brokerUp
                        ? styles.dead
                        : r.offline
                          ? styles.offline
                          : r.lead
                            ? styles.leader
                            : r.inIsr
                              ? ""
                              : styles.osr;
                      const stateLabel = !brokerUp
                        ? "broker down"
                        : r.offline
                          ? "offline"
                          : r.lead
                            ? "leader"
                            : r.inIsr
                              ? "in-sync follower"
                              : "out of sync";

                      return (
                        <button
                          key={r.key}
                          type="button"
                          className={`${styles.rep}${chipStateCls ? ` ${chipStateCls}` : ""}`}
                          style={{ "--c": r.topicColor } as CSSProperties}
                          data-anchor={`rep:${r.topicName}:${r.partIndex}:${b.id}`}
                          title={`${r.topicName} partition ${r.partIndex} on broker ${b.id}: ${stateLabel}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelect({ kind: "topic", name: r.topicName });
                          }}
                        >
                          {r.topicName}-{r.partIndex}
                          {r.lead ? <em> L</em> : null}
                          {!r.lead && brokerUp && !r.offline ? (
                            <BehindBadge
                              metricsStore={metricsStore}
                              topicName={r.topicName}
                              partIndex={r.partIndex}
                              brokerId={b.id}
                            />
                          ) : null}
                        </button>
                      );
                    })
                  ) : (
                    <span className="note">no replicas</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className={shell.labCol}>
        <div className="eyebrow">Consumer groups</div>
        {snapshot.groups.length > 0 ? (
          snapshot.groups.map((g) => {
            const topic = topicByName.get(g.topic);
            const color = topic?.color ?? "var(--accent)";
            const isSel = selKey === `group:${g.name}`;
            return (
              <button
                key={g.name}
                type="button"
                className={`${shell.lcard}${isSel ? ` ${shell.sel}` : ""}`}
                style={{ borderRight: `3px solid ${color}` }}
                onClick={() => onSelect({ kind: "group", name: g.name })}
              >
                <span className={shell.lcardH}>
                  <b>{g.name}</b>
                  <span className={g.rebalancing ? shell.warn : ""}>
                    {g.rebalancing ? "rebalancing…" : `← ${g.topic}`}
                  </span>
                </span>
                {g.members.map((m) => {
                  const isIdle = !m.dead && !g.rebalancing && m.assigned.length === 0;
                  const memberCls = m.dead
                    ? styles.dead
                    : isIdle
                      ? styles.idle
                      : "";
                  return (
                    <span
                      key={m.id}
                      className={`${styles.cm}${memberCls ? ` ${memberCls}` : ""}`}
                      data-anchor={`cons:${g.name}:${m.id}`}
                    >
                      <b>{m.id}</b>
                      <span>
                        {m.dead
                          ? "crashed"
                          : g.rebalancing
                            ? "waiting"
                            : m.assigned.length > 0
                              ? m.assigned.map((i) => `P${i}`).join(" ")
                              : "idle"}
                      </span>
                    </span>
                  );
                })}
                <span className={shell.kv} style={{ marginTop: 6 }}>
                  <span>{g.rate}/s each</span>
                  <span>
                    lag <GroupLag metricsStore={metricsStore} groupName={g.name} />
                  </span>
                </span>
              </button>
            );
          })
        ) : (
          <button type="button" className={shell.empty} onClick={() => onOpenNew("group")}>
            + Add a consumer group
          </button>
        )}
      </div>

      <svg className={shell.labDots} ref={dotsSvgRef} aria-hidden="true" />
    </div>
  );
});
