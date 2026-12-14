/**
 * SVG renderer for the scaling diagram. PLACEHOLDER: replaced by the real renderer (see docs/delegated).
 * Contract: a pure function of the view and theme, returning SVG inner markup for viewBox "0 0 720 420".
 */
import type { Theme } from "../types.ts";
import type { ScalingView } from "./scaling.ts";

export function renderScaling(view: ScalingView, theme: Theme): string {
  return `<text x="360" y="210" text-anchor="middle" font-size="14" fill="${theme.muted}">${view.components.length} components</text>`;
}
