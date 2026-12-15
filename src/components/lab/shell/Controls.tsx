"use client";

import { useId, type ReactNode } from "react";
import shell from "./lab.module.css";
import styles from "./controls.module.css";

/** Small inspector controls shared by the labs. `locked` greys a control out with a reason. */
export function Toggle({ label, on, onChange, note, locked }: { label: ReactNode; on: boolean; onChange: (v: boolean) => void; note?: ReactNode; locked?: string }) {
  return (
    <div className={shell.ctl}>
      <button type="button" className={styles.toggle} aria-pressed={on} disabled={Boolean(locked)} title={locked} onClick={() => onChange(!on)}>
        <i aria-hidden="true" />
        {label}
      </button>
      {note ? <p className={styles.note}>{note}</p> : null}
    </div>
  );
}

export function Field({ label, children, note, locked }: { label: ReactNode; children: ReactNode; note?: ReactNode; locked?: string }) {
  return (
    <div className={`${shell.ctl}${locked ? ` ${styles.locked}` : ""}`} title={locked}>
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

export function Range({ label, value, min, max, step, format, onChange, note, locked }: { label: ReactNode; value: number; min: number; max: number; step: number; format: (v: number) => string; onChange: (v: number) => void; note?: ReactNode; locked?: string }) {
  const id = useId();
  return (
    <div className={shell.ctl}>
      <label htmlFor={id}>
        {label} <b>{format(value)}</b>
      </label>
      <input id={id} type="range" min={min} max={max} step={step} value={value} disabled={Boolean(locked)} onChange={(e) => onChange(Number(e.target.value))} />
      {note ? <p className={styles.note}>{note}</p> : null}
    </div>
  );
}
