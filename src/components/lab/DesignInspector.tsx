"use client";

import type { Cfg, DesignProblem } from "@/engines/design/kit";
import { costOf } from "@/engines/design/lab";
import { Spot } from "./shell/Controls";
import styles from "./DesignLab.module.css";

/** The ways to write this design, one list for each decision, with what the next wish would cost in each. */
export function DesignInspector({ p, cfg, focusKey, onSet }: { p: DesignProblem; cfg: Cfg; focusKey: string | null; onSet: (key: string, value: string) => void }) {
  return (
    <>
      <h3>Change the design</h3>
      {p.settings.map((x) => (
        <Spot key={x.key} on={focusKey === x.key}>
          <fieldset className={styles.options}>
            <legend>{x.label}</legend>
            {x.options.map(([value, label]) => {
              const n = costOf(p.id, { ...cfg, [x.key]: value }).opened.length;
              return (
                <label key={value}>
                  <input type="radio" name={`${p.id}-${x.key}`} checked={cfg[x.key] === value} onChange={() => onSet(x.key, value)} />
                  {label}
                  {p.id === "plan" ? null : <small>wish opens {n}</small>}
                </label>
              );
            })}
          </fieldset>
        </Spot>
      ))}
    </>
  );
}
