"use client";

import { useState } from "react";
import type { PredictDef } from "@/topics/types";
import styles from "./Questions.module.css";

/** Commit to an answer first; then the explanation appears and the diagram plays the answer. */
export function Predict({ def, onAnswer }: { def: PredictDef; onAnswer: () => void }) {
  const [picked, setPicked] = useState<number | null>(null);
  const done = picked !== null;
  return (
    <div className={`${styles.q} ${styles.inStep}`}>
      <div className={styles.ql}>Predict first</div>
      <p className={styles.qq}>{def.question}</p>
      <div className={styles.opts}>
        {def.options.map((o, i) => (
          <button
            key={i}
            type="button"
            disabled={done}
            className={`${styles.opt} ${done && i === def.answer ? styles.right : ""} ${done && i === picked && i !== def.answer ? styles.wrong : ""}`}
            onClick={() => {
              setPicked(i);
              onAnswer();
            }}
          >
            {o}
          </button>
        ))}
      </div>
      {done ? (
        <div className={styles.why} role="status">
          <b>{def.whyTitle}</b>
          {def.why}
        </div>
      ) : null}
    </div>
  );
}
