import { useSyncExternalStore } from "react";
import type { LabSnapshot, LogEvent } from "@/engines/kafka/cluster-lab";

export type Selection =
  | { kind: "broker"; id: number }
  | { kind: "topic"; name: string }
  | { kind: "producer"; id: number }
  | { kind: "group"; name: string }
  | { kind: "new-topic"; seq: number }
  | { kind: "new-producer"; seq: number }
  | { kind: "new-group"; seq: number }
  | null;

export type SideTab = "inspect" | "challenges";

export interface LogEntry extends LogEvent {
  id: number;
}

export interface AnchorBox {
  l: number;
  r: number;
  y: number;
}

export type AnchorMap = Record<string, AnchorBox>;

export interface LiveDot {
  from: string;
  to: string;
  color: string;
  k: number;
}

export interface MetricsStore {
  getSnapshot: () => LabSnapshot;
  subscribe: (listener: () => void) => () => void;
  publish: (snapshot: LabSnapshot) => void;
}

/** Lightweight store pushing ~5 Hz simulation numbers without re-rendering structural layout. */
export function createMetricsStore(initial: LabSnapshot): MetricsStore {
  let current = initial;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => current,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    publish: (snapshot: LabSnapshot) => {
      current = snapshot;
      listeners.forEach((listener) => listener());
    },
  };
}

/** Subscribes a leaf component to live simulation metrics from the store. */
export function useLabMetrics(store: MetricsStore): LabSnapshot {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}

/** Computes a cubic Bezier control points tuple [x0, y0, x1, y1, x2, y2, x3, y3] between two anchors. */
export function curve(
  a: AnchorBox,
  b: AnchorBox,
): [number, number, number, number, number, number, number, number] {
  const x1 = a.r;
  const y1 = a.y;
  const x2 = b.l;
  const y2 = b.y;
  const dx = Math.max(30, (x2 - x1) * 0.5);
  return [x1, y1, x1 + dx, y1, x2 - dx, y2, x2, y2];
}

export function selectionKey(sel: Selection): string | null {
  if (!sel) return null;
  switch (sel.kind) {
    case "broker":
      return `broker:${sel.id}`;
    case "topic":
      return `topic:${sel.name}`;
    case "producer":
      return `producer:${sel.id}`;
    case "group":
      return `group:${sel.name}`;
    case "new-topic":
      return "new-topic";
    case "new-producer":
      return "new-producer";
    case "new-group":
      return "new-group";
  }
}
