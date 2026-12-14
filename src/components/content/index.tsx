import type { ReactNode } from "react";
import styles from "./content.module.css";

/**
 * Building blocks for topic content (src/topics/<slug>/content.tsx).
 * Plain HTML is fine for everything else: <p>, <strong>, <em>, <code>, <table>, <ul>, <dl>, <pre>, <figure>.
 * Inside <pre>, use <span className="c"> for comments and <span className="k"> for keywords.
 * In tables, use <td className="yes"> / <td className="no"> for verdict cells.
 */

/** An inline term with a hover/focus definition. */
export function Term({ def, children }: { def: string; children: ReactNode }) {
  return (
    <em className={styles.term} tabIndex={0} data-def={def}>
      {children}
    </em>
  );
}

/** A boxed aside. `insight` = the practical takeaway; `pitfall` = a common mistake; `note` = anything else. */
export function Callout({ kind = "note", title, children }: { kind?: "insight" | "pitfall" | "note"; title: string; children: ReactNode }) {
  return (
    <div className={`${styles.callout} ${kind === "insight" ? styles.insight : ""}`}>
      <div className={styles.k}>{title}</div>
      {children}
    </div>
  );
}

/** Wrapper that styles tables, glossaries, code and figures in reference sections. */
export function Prose({ children }: { children: ReactNode }) {
  return <div className={styles.prose}>{children}</div>;
}
