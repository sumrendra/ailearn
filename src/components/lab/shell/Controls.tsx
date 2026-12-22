"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import shell from "./lab.module.css";
import styles from "./controls.module.css";

/** Scrolls a highlighted control into view once, when it becomes highlighted. */
function useHighlight(on: boolean | undefined) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (on) ref.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [on]);
  return ref;
}

/**
 * Small inspector controls shared by the labs. `locked` greys a control out with a reason;
 * `highlight` outlines it and scrolls it into view (used by "fix it here" links).
 */
export function Toggle({ label, on, onChange, note, locked, highlight }: { label: ReactNode; on: boolean; onChange: (v: boolean) => void; note?: ReactNode; locked?: string; highlight?: boolean }) {
  const ref = useHighlight(highlight);
  return (
    <div className={`${shell.ctl}${highlight ? ` ${styles.hl}` : ""}`} ref={ref}>
      <button type="button" className={styles.toggle} aria-pressed={on} disabled={Boolean(locked)} title={locked} onClick={() => onChange(!on)}>
        <i aria-hidden="true" />
        {label}
      </button>
      {note ? <p className={styles.note}>{note}</p> : null}
    </div>
  );
}

export function Field({ label, children, note, locked, highlight }: { label: ReactNode; children: ReactNode; note?: ReactNode; locked?: string; highlight?: boolean }) {
  const ref = useHighlight(highlight);
  return (
    <div className={`${shell.ctl}${locked ? ` ${styles.locked}` : ""}${highlight ? ` ${styles.hl}` : ""}`} title={locked} ref={ref}>
      <div className={shell.lbl}>
        {label}
        {locked ? <span className={styles.lockTag}> · fixed in this challenge</span> : null}
      </div>
      <fieldset className={styles.fieldset} disabled={Boolean(locked)}>
        {children}
      </fieldset>
      {note ? <p className={styles.note}>{note}</p> : null}
    </div>
  );
}

export function Range({ label, value, min, max, step, format, onChange, note, locked, highlight }: { label: ReactNode; value: number; min: number; max: number; step: number; format: (v: number) => string; onChange: (v: number) => void; note?: ReactNode; locked?: string; highlight?: boolean }) {
  const id = useId();
  const ref = useHighlight(highlight);
  return (
    <div className={`${shell.ctl}${highlight ? ` ${styles.hl}` : ""}`} ref={ref}>
      <label htmlFor={id}>
        {label} <b>{format(value)}</b>
      </label>
      <input id={id} type="range" min={min} max={max} step={step} value={value} disabled={Boolean(locked)} onChange={(e) => onChange(Number(e.target.value))} />
      {note ? <p className={styles.note}>{note}</p> : null}
    </div>
  );
}

/** An inspector control block that a "Fix it here" can light up and scroll to. */
export function Spot({ on, children }: { on?: boolean; children: ReactNode }) {
  const ref = useHighlight(on);
  return (
    <div className={`${shell.ctl}${on ? ` ${styles.hl}` : ""}`} ref={ref}>
      {children}
    </div>
  );
}
