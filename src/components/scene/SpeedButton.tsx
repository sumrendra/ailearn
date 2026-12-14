"use client";

import { cycleSpeed, useSpeed } from "./runtime";

/** Cycles the site-wide animation speed. Every diagram and lab on the site shares it. */
export function SpeedButton({ className }: { className?: string }) {
  const speed = useSpeed();
  return (
    <button type="button" className={className} onClick={cycleSpeed} title="Animation speed" aria-label={`Animation speed ${speed}×. Click to change.`}>
      {speed}×
    </button>
  );
}
