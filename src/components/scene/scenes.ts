/**
 * Registry of the diagrams the step player can mount. Each entry says how to create the engine,
 * what its stats bar shows, and its legend. Engines are DOM-free, so this module runs on the server
 * too (for the first frame) and in the browser.
 */
import type { Engine, EngineOptions, Theme } from "@/engines/types";
import { FlowEngine, KEYS } from "@/engines/kafka/flow";
import { ReplicationEngine } from "@/engines/kafka/replication";
import { LlmEngine } from "@/engines/llm/generation";
import type { SceneId, SceneState } from "@/topics/types";

export type AnyEngine = Engine<SceneState>;

export interface BarItem {
  label: string;
  value: string;
  tone?: "up" | "down" | "bad";
}

export interface SceneDef {
  create(options: EngineOptions): AnyEngine;
  /** Stats shown under the diagram. `state` is the last state passed to setState. */
  bar(engine: AnyEngine, state: SceneState): BarItem[];
  legend?: ReadonlyArray<{ label: string; color: string }>;
  /** Handle a click/tap inside the diagram (target = the clicked SVG element). */
  onPointer?(engine: AnyEngine, target: Element): void;
}

export const SCENES: Record<SceneId, SceneDef> = {
  "kafka-flow": {
    create: (o) => new FlowEngine(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as FlowEngine).metrics();
      const items: BarItem[] = [
        { label: "in", value: `${m.rate.toFixed(1)}/s` },
        { label: "capacity", value: `${m.capacity.toFixed(1)}/s` },
        { label: "lag", value: `${m.lag}${m.trend === "up" ? " ↑" : m.trend === "down" ? " ↓" : ""}`, tone: m.trend || undefined },
      ];
      if (m.redelivered) items.push({ label: "redelivered", value: String(m.redelivered), tone: "up" });
      return items;
    },
    legend: KEYS.map((k) => ({ label: k.k, color: k.c })),
  },
  "kafka-replication": {
    create: (o) => new ReplicationEngine(o) as unknown as AnyEngine,
    bar: (e, s) => {
      const st = (e as unknown as ReplicationEngine).stats;
      return [
        { label: "acks", value: String(s.acks ?? "all") },
        { label: "acknowledged", value: String(st.acked) },
        { label: "acked & lost", value: String(st.lost), tone: st.lost ? "bad" : undefined },
      ];
    },
  },
  "llm-generation": {
    create: (o) => new LlmEngine(o) as unknown as AnyEngine,
    bar: (e) => {
      const m = (e as unknown as LlmEngine).metrics();
      return [
        { label: "tokens", value: String(m.tokens) },
        { label: "temperature", value: m.temp.toFixed(1) },
        { label: "top-p", value: m.topP.toFixed(2) },
      ];
    },
    onPointer: (e, target) => {
      const row = target.closest("[data-row]");
      if (row) (e as unknown as LlmEngine).setAttention(Number(row.getAttribute("data-row")));
    },
  },
};

/** Light-theme colours, used for the server-rendered first frame (the browser repaints with the real theme). */
export const LIGHT_THEME: Theme = {
  ink: "#1a1c20", muted: "#767b84", line: "#e2e0d8", lane: "#efede6", surface: "#ffffff",
  accent: "#3451d1", accent2: "#c2410c", accentSoft: "#e9edfb", warn: "#c2410c", bad: "#b42318", ok: "#15803d",
};
