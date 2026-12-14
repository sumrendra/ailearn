import type { LabSnapshot } from "@/engines/kafka/cluster-lab";
import type { MetricsStore as GenericMetricsStore } from "./shell/store";

export { createMetricsStore, curve, useLabMetrics } from "./shell/store";
export type { AnchorBox, AnchorMap, LiveDot, LogEntry } from "./shell/store";
export type { SideTab } from "./shell/LabChrome";

export type MetricsStore = GenericMetricsStore<LabSnapshot>;

export type Selection =
  | { kind: "broker"; id: number }
  | { kind: "topic"; name: string }
  | { kind: "producer"; id: number }
  | { kind: "group"; name: string }
  | { kind: "new-topic"; seq: number }
  | { kind: "new-producer"; seq: number }
  | { kind: "new-group"; seq: number }
  | null;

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
