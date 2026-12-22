"use client";

import { useState, type ReactNode } from "react";
import styles from "./browse.module.css";

/** One interview question at a time, picked at random from every course. The answer stays closed until you ask. */
export function AskMe({ questions }: { questions: ReadonlyArray<{ q: string; course: string; answer: ReactNode }> }) {
  const [at, setAt] = useState<number | null>(null);
  const [shown, setShown] = useState(false);
  const next = () => {
    // any question but this one
    const n = Math.floor(Math.random() * (questions.length - (at === null ? 0 : 1)));
    setAt(at !== null && n >= at ? n + 1 : n);
    setShown(false);
  };
  if (at === null)
    return (
      <div className={styles.lead}>
        <p>
          <b>{questions.length} questions</b>
          <span>Get one at random, answer it out loud, then compare.</span>
        </p>
        <button type="button" className="btn primary big" onClick={next}>Ask me a question →</button>
      </div>
    );
  const cur = questions[at];
  return (
    <div className={styles.ask} aria-live="polite">
      <small>{cur.course}</small>
      <h2>{cur.q}</h2>
      {shown ? <div className={styles.answer}>{cur.answer}</div> : null}
      <div className="btn-row">
        {shown ? null : <button type="button" className="btn primary big" onClick={() => setShown(true)}>Show the answer</button>}
        <button type="button" className={shown ? "btn primary big" : "btn big"} onClick={next}>Another question</button>
      </div>
    </div>
  );
}
