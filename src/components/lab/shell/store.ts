import { useSyncExternalStore } from "react";

/** One line in a lab's event log, as every lab engine emits it. */
export interface LabEvent {
  t: number;
  msg: string;
  level: "" | "info" | "ok" | "warn" | "bad";
}

export interface LogEntry extends LabEvent {
  id: number;
}

/** A message travelling between two board elements (by anchor id), drawn as a moving dot. */
export interface LabFlow {
  from: string;
  to: string;
  color: string;
}

/**
 * What a lab engine must offer to run in the shared shell. Kafka's ClusterLab, the architecture
 * model and the Kubernetes model all implement this.
 */
export interface LabModel<S> {
  update(dt: number): void;
  snapshot(): S;
  /** Changes only when the board's layout changes (objects added/removed), not on every tick. */
  structureKey(): string;
  drainEvents(): LabEvent[];
  drainFlows(): LabFlow[];
}

/** Challenge status in the shape the shared challenge card shows. */
export interface LabChallengeStatus {
  id: string;
  title: string;
  goal: string;
  hint: string;
  win: string;
  instant: boolean;
  won: boolean;
  hold: number;
  /** Seconds the goal must hold; defaults to 5. */
  holdS?: number;
  failMsg: string | null;
}

export interface AnchorBox {
  l: number;
  r: number;
  y: number;
  /** Optional top/bottom edges: when given, links between boxes stacked in one column run vertically. */
  t?: number;
  b?: number;
  /** Always join this box vertically (top/bottom edges), e.g. a service above the pods it feeds. */
  vertical?: boolean;
}

export type AnchorMap = Record<string, AnchorBox>;

export interface LiveDot extends LabFlow {
  k: number;
}

export interface MetricsStore<S> {
  getSnapshot: () => S;
  subscribe: (listener: () => void) => () => void;
  publish: (snapshot: S) => void;
}

/** Lightweight store pushing ~5 Hz simulation numbers without re-rendering structural layout. */
export function createMetricsStore<S>(initial: S): MetricsStore<S> {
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
    publish: (snapshot: S) => {
      current = snapshot;
      listeners.forEach((listener) => listener());
    },
  };
}

/** Subscribes a leaf component to live simulation metrics from the store. */
export function useLabMetrics<S>(store: MetricsStore<S>): S {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}

/**
 * Cubic Bezier control points [x0, y0, x1, y1, x2, y2, x3, y3] from the right edge of a to the left edge of b.
 * Boxes that overlap horizontally (one column) and carry t/b are joined bottom-to-top instead; a box to the
 * left of its source is reached by a curve from a's left edge to b's right edge.
 */
export function curve(
  a: AnchorBox,
  b: AnchorBox,
): [number, number, number, number, number, number, number, number] {
  const overlap = Math.min(a.r, b.r) - Math.max(a.l, b.l);
  if ((overlap > 0 || a.vertical || b.vertical) && a.t != null && a.b != null && b.t != null && b.b != null) {
    const ax = (a.l + a.r) / 2;
    const bx = (b.l + b.r) / 2;
    const down = b.t >= a.b;
    const y0 = down ? a.b : a.t;
    const y3 = down ? b.t : b.b;
    const dy = Math.max(14, Math.abs(y3 - y0) * 0.45) * (down ? 1 : -1);
    return [ax, y0, ax, y0 + dy, bx, y3 - dy, bx, y3];
  }
  if (b.r <= a.l) {
    const dx = Math.max(30, (a.l - b.r) * 0.5);
    return [a.l, a.y, a.l - dx, a.y, b.r + dx, b.y, b.r, b.y];
  }
  const x1 = a.r;
  const y1 = a.y;
  const x2 = b.l;
  const y2 = b.y;
  const dx = Math.max(30, (x2 - x1) * 0.5);
  return [x1, y1, x1 + dx, y1, x2 - dx, y2, x2, y2];
}

/** Redraws the moving dots into an overlay <svg>, reusing circle elements. */
export function drawDotsToSvg(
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
    const x = u * u * u * x0 + 3 * u * u * k * x1 + 3 * u * k * k * x2 + k * k * k * x3;
    const y = u * u * u * y0 + 3 * u * u * k * y1 + 3 * u * k * k * y2 + k * k * k * y3;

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
