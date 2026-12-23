"use client";

import type { Cfg, Scenario } from "@/engines/threads/programs";
import { Spot } from "./shell/Controls";
import styles from "./ThreadsLab.module.css";

/** The ways to write this class, one list for each thing you can change. */
export function ThreadsInspector({ scenario: s, cfg, focusKey, onSet }: { scenario: Scenario; cfg: Cfg; focusKey: string | null; onSet: (key: string, value: string) => void }) {
  return (
    <>
      <h3>Change the class</h3>
      {s.settings.map((x) => (
        <Spot key={x.key} on={focusKey === x.key}>
          <fieldset className={styles.options}>
            <legend>{x.label}</legend>
            {x.options.map(([value, label], i) => (
              <label key={value}>
                <input type="radio" name={`${s.id}-${x.key}`} checked={cfg[x.key] === value} onChange={() => onSet(x.key, value)} />
                {label}
                {i === 0 ? <small>at the start</small> : null}
              </label>
            ))}
          </fieldset>
        </Spot>
      ))}
    </>
  );
}
