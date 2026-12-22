"use client";

import Link from "next/link";
import { useState } from "react";
import { clearProgress, useProgress, useTopicProgress } from "@/lib/progress";
import styles from "./Progress.module.css";

/** The topic page's main button: start, or go on from the step you reached on this device. */
export function StartButton({ slug, steps }: { slug: string; steps: number }) {
  const { step } = useTopicProgress(slug);
  const explain = `/${slug}/explain`;
  if (!step || step > steps) return <Link className="btn primary big" href={explain}>Start the explainer →</Link>;
  if (step === steps) return <Link className="btn primary big" href={`${explain}#1`}>Read it again →</Link>;
  return <Link className="btn primary big" href={`${explain}#${step}`}>Continue at step {step} of {steps} →</Link>;
}

/** "3 of 7 won" on the lab card; the number of challenges before the first win. */
export function LabCount({ slug, total }: { slug: string; total: number }) {
  const won = Math.min(total, useTopicProgress(slug).wins?.length ?? 0);
  return <span>{won ? `${won} of ${total} won` : `${total} challenges`}</span>;
}

/** A home card's progress line. Renders nothing until there is something to show. */
export function CardProgress({ slug, steps, challenges }: { slug: string; steps: number; challenges: number }) {
  const p = useTopicProgress(slug);
  const step = Math.min(steps, p.step ?? 0);
  const won = Math.min(challenges, p.wins?.length ?? 0);
  if (!step && !won) return null;
  const pct = Math.round(((step + won) / (steps + challenges)) * 100);
  return (
    <span className={styles.card}>
      <span className={styles.bar} aria-hidden="true">
        <i style={{ width: `${pct}%` }} />
      </span>
      <span>
        {step ? `Step ${step} of ${steps}` : "Explainer not started"} · {won} of {challenges} challenges
      </span>
    </span>
  );
}

/** Says where progress is kept and lets you erase it. Shown only once there is some. */
export function ProgressNote() {
  const any = Object.values(useProgress()).some((t) => t.step || t.wins?.length);
  const [asking, setAsking] = useState(false);
  if (!any) return null;
  return (
    <p className={`note ${styles.note}`}>
      {asking ? "Erase your place and won challenges in every topic?" : "Your progress is saved in this browser only."}{" "}
      {asking ? (
        <>
          <button type="button" onClick={() => { clearProgress(); setAsking(false); }}>Erase</button>{" "}
          <button type="button" onClick={() => setAsking(false)}>Keep it</button>
        </>
      ) : (
        <button type="button" onClick={() => setAsking(true)}>Erase it</button>
      )}
    </p>
  );
}
