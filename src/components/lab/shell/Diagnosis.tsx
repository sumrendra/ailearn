"use client";

import type { ReactNode } from "react";
import shell from "./lab.module.css";
import pipe from "./pipeline-lab.module.css";

export interface DiagnosisView {
  level: "ok" | "warn" | "bad";
  title: string;
  why: string;
}

/**
 * The box above a lab's board: what is wrong right now, why, and one thing to do.
 * `direct` fixes act at once and their label is the button; others light up a setting ("Fix it here").
 */
export function DiagnosisBox({ d, fixLabel, direct, onFix }: { d: DiagnosisView; fixLabel?: string | null; direct?: boolean; onFix?: () => void }) {
  const tone = d.level === "bad" ? pipe.diagBad : d.level === "ok" ? pipe.diagOk : pipe.diagNeutral;
  const pill = d.level === "bad" ? pipe.vBad : d.level === "ok" ? pipe.vOk : pipe.vWarn;
  return (
    <div className={`${pipe.diag} ${tone} ${shell.diagBox}`} role="status">
      <span className={`${pipe.pill} ${pill}`}>{d.level === "bad" ? "Problem" : d.level === "ok" ? "✓ OK" : "Weak spot"}</span>
      <div className={pipe.diagMain}>
        <span>
          <b>{d.title}.</b> {d.why}
        </span>
        {fixLabel && !direct ? (
          <span className={pipe.diagFix}>
            <b>Try:</b> {fixLabel.charAt(0).toLowerCase() + fixLabel.slice(1)}.
          </span>
        ) : null}
      </div>
      {fixLabel && onFix ? (
        <button type="button" className="btn primary" data-lab-fix="" onClick={onFix}>
          {direct ? `${fixLabel} ›` : "Fix it here ›"}
        </button>
      ) : null}
    </div>
  );
}

/** A board with something above it (the diagnosis box), filling the lab's board area. */
export function BoardWithHead({ head, children }: { head: ReactNode; children: ReactNode }) {
  return (
    <div className={shell.boardWrap}>
      <div className={shell.boardHead}>{head}</div>
      {children}
    </div>
  );
}

/** "How to use this lab": the same three steps in every lab, plus the first challenge. */
export function HowToUse({ steps, onStart }: { steps: ReadonlyArray<ReactNode>; onStart: () => void }) {
  return (
    <>
      <h3>How to use this lab</h3>
      <ol>
        {steps.map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ol>
      <div className="btn-row">
        <button type="button" className="btn primary" onClick={onStart}>
          Start the first challenge
        </button>
      </div>
    </>
  );
}
