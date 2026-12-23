import type { ReactNode } from "react";
import styles from "./code-panel.module.css";

export interface CodeRow {
  text: string;
  /** Not how it was at the start. */
  changed?: boolean;
  /** Someone is about to run this line. */
  active?: boolean;
  /** Shown in front of the line, such as who is there. */
  marks?: ReactNode;
}

/** A short class on screen, with the lines you changed marked. */
export function CodePanel({ rows, gutter = false, label = "The class" }: { rows: readonly CodeRow[]; gutter?: boolean; label?: string }) {
  return (
    <div className={`${styles.code}${gutter ? ` ${styles.withGutter}` : ""}`} role="region" aria-label={label} tabIndex={0}>
      <ol>
        {rows.map((r, i) => (
          <li key={i} className={`${r.changed ? styles.changed : ""}${r.active ? ` ${styles.active}` : ""}`}>
            {gutter ? <span className={styles.marks}>{r.marks}</span> : null}
            <span className={styles.text}>
              <Line text={r.text} />
            </span>
            {r.changed ? <span className={styles.srOnly}> (changed)</span> : null}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Comments step back, the rest stays plain. */
function Line({ text }: { text: string }) {
  const at = text.indexOf("//");
  if (at < 0) return text || " ";
  return (
    <>
      {text.slice(0, at)}
      <i>{text.slice(at)}</i>
    </>
  );
}
