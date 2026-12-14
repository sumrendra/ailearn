/**
 * Shared contract for every diagram engine (Kafka flow, Kafka replication, Kafka cluster lab, LLM generation…).
 *
 * Engines are plain TypeScript: no DOM, no React, no browser globals. The app mounts an engine in a
 * <SceneCard>, calls update(dt) every animation frame and writes render()'s markup into an <svg>.
 * Keeping engines pure makes them unit-testable in Node and reusable across pages.
 */

/** Colours resolved from the site's CSS variables, passed in so engines never read the DOM. */
export interface Theme {
  ink: string;
  muted: string;
  line: string;
  lane: string;
  surface: string;
  accent: string;
  accent2: string;
  accentSoft: string;
  warn: string;
  bad: string;
  ok: string;
}

export interface EngineOptions {
  /** When true, skip easing/fly-in animations and jump straight to final positions. */
  reducedMotion?: boolean;
}

export interface Engine<S> {
  /** SVG viewBox that render()'s markup is drawn for, e.g. "0 0 720 330". */
  readonly viewBox: string;
  /** Jump to a walkthrough step's state. Resets the simulation so every step starts the same way. */
  setState(state: Partial<S>): void;
  /** Advance the simulation by dt simulated seconds (callers pass dt ≤ 0.1). */
  update(dt: number): void;
  /** SVG inner markup (no <svg> wrapper) for the current moment. Must not change simulation state. */
  render(theme: Theme): string;
  /** Plain-English description of what the diagram shows right now (visible caption + accessibility). */
  describe(): string;
}
