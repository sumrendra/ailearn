"use client";

import { problemOf, type Problem } from "@/engines/problems/problems";
import shell from "./lab.module.css";
import styles from "./pipeline-lab.module.css";

/** The bar on top of a replay lab: which order you see, and the short list of different problems. */
export function IncidentPicker<T extends string, S extends string>({ noun, plural, id, problems, typeLabel, stageTitle, fine, cleanLabel, onPick }: {
  noun: string;
  plural: string;
  /** The order, request, checkout or ticket on screen. */
  id: number;
  problems: ReadonlyArray<Problem<T, S>>;
  typeLabel: Record<T, string>;
  stageTitle: Record<S, string>;
  /** Shown while the one on screen had no incident. */
  fine: string;
  cleanLabel: string;
  onPick: (id: number | "next" | "clean") => void;
}) {
  const now = problemOf(problems, id);
  return (
    <div className={styles.ask}>
      <span className={styles.askLabel}>
        {noun} #{id + 1}
      </span>
      <select
        className={styles.select}
        aria-label="Problem"
        value={now?.key ?? ""}
        onChange={(e) => {
          const p = problems.find((x) => x.key === e.target.value);
          if (p) onPick(p.examples[0]);
        }}
      >
        {!now ? <option value="">{fine}</option> : null}
        {problems.map((p) => (
          <option key={p.key} value={p.key}>
            {typeLabel[p.type]} · {stageTitle[p.stage]} · {p.ids.length} {p.ids.length === 1 ? noun.toLowerCase() : plural}
          </option>
        ))}
      </select>
      <button type="button" className="btn primary" data-lab-next="" disabled={!problems.length} onClick={() => onPick("next")}>
        Next incident ›
      </button>
      <button type="button" className={shell.iconBtn} onClick={() => onPick("clean")}>
        {cleanLabel}
      </button>
    </div>
  );
}
