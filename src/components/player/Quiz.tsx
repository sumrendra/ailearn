"use client";

import { useState } from "react";
import type { QuizQuestion } from "@/topics/types";
import styles from "./Questions.module.css";

/** Scenario questions. Every option explains itself; a wrong pick can be retried. Nothing is stored. */
export function Quiz({ questions }: { questions: QuizQuestion[] }) {
  return (
    <div className={styles.grid}>
      {questions.map((q, i) => (
        <Question key={i} q={q} />
      ))}
    </div>
  );
}

function Question({ q }: { q: QuizQuestion }) {
  const [tried, setTried] = useState<number[]>([]);
  const last = tried.length ? tried[tried.length - 1] : null;
  const solved = last !== null && q.options[last].right;
  return (
    <div className={styles.q}>
      <div className={styles.ql}>{q.label}</div>
      <div className={styles.qq}>{q.question}</div>
      <div className={styles.opts}>
        {q.options.map((o, i) => (
          <button
            key={i}
            type="button"
            disabled={solved}
            className={`${styles.opt} ${tried.includes(i) ? (o.right ? styles.right : styles.wrong) : ""}`}
            onClick={() => setTried((t) => [...t, i])}
          >
            {o.text}
          </button>
        ))}
      </div>
      {last !== null ? (
        <div className={styles.why} role="status">
          <b>{q.options[last].right ? "Right." : "Not quite."}</b>
          {q.options[last].why}
        </div>
      ) : null}
    </div>
  );
}
