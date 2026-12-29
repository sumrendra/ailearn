import type { ReactNode } from "react";
import type { TopicMeta } from "./registry";

/**
 * The shape of a topic's content. Each topic has a `content.tsx` exporting one `TopicContent`.
 * Content is plain data + JSX, so the Overview map, the step player, the reference index and the
 * sitemap are all generated from the same source.
 */

/** Diagrams the step player can mount (see src/components/scene/scenes.ts). */
export type SceneId = "prod" | "api-cards" | "api-pages" | "api-story" | "kafka-flow" | "kafka-replication" | "llm-generation" | "system-scaling" | "system-edge" | "system-data" | "system-zones" | "k8s-cluster" | "rag-pipeline" | "payments-sequence" | "micro-live" | "micro-saga" | "agents-trace" | "spring-live" | "spring-story" | "db-lookup" | "db-story" | "db-live" | "kafka-group" | "kafka-story" | "threads-run" | "threads-pool" | "threads-story" | "auth-story" | "auth-password" | "auth-token" | "auth-stay" | "cloud-cards" | "cloud-story" | "cloud-cost" | "design-plan" | "design-cards" | "design-story" | "llm-call" | "llm-cache" | "llm-limit" | "llm-eval" | "llm-story";

/** A diagram state passed to the engine's setState(). Keys depend on the scene. */
export type SceneState = Record<string, unknown>;

export interface PredictDef {
  question: string;
  options: string[];
  /** Index into `options` of the right answer. */
  answer: number;
  /** Bold first line of the explanation, e.g. "It sits idle. Watch C4." */
  whyTitle: string;
  why: ReactNode;
  /** Diagram state to show once the reader has answered (the diagram "plays the answer"). */
  reveal: SceneState;
}

export interface StepDef {
  /** Small label above the title, e.g. "Consumer groups". */
  label: string;
  title: string;
  /** Diagram state for this step. */
  state: SceneState;
  /** Step text (short paragraphs). Omit when the step is only a prediction. */
  body?: ReactNode;
  predict?: PredictDef;
  /** For a step that shows a problem: how to confirm it, fix it now, and stop it recurring. Shown in a
   *  "How to fix it" box under the text (after the answer, on a predict step). */
  fix?: ReactNode;
}

export interface PartDef {
  title: string;
  scene: SceneId;
  steps: StepDef[];
}

export interface RefSection {
  /** URL segment: /<topic>/reference/<id> */
  id: string;
  title: string;
  /** One-line description used for the page's meta description. */
  description: string;
  body: ReactNode;
}

export interface QuizOption {
  text: string;
  /** Explanation shown when this option is picked (every option has one). */
  why: string;
  right?: boolean;
}

export interface QuizQuestion {
  /** Short category label, e.g. "Durability". */
  label: string;
  question: ReactNode;
  options: QuizOption[];
}

export interface TopicContent {
  meta: TopicMeta;
  /** Hero paragraph on the Overview tab. */
  promise: string;
  /** Small facts under the hero, e.g. ["18 steps", "Cluster simulator", "For backend engineers"]. */
  facts: string[];
  parts: PartDef[];
  /** Overview card for the Lab tab. */
  lab: { blurb: string; items: string[] };
  reference: RefSection[];
  quiz: QuizQuestion[];
  /** Small print in the footer, e.g. that simulations are simplified. */
  footnote: string;
}
