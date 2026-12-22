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

/** "3 of 7 solved" in the menu and on the lab card; the number of challenges before the first one. */
export function LabCount({ slug, total }: { slug: string; total: number }) {
  const won = Math.min(total, useTopicProgress(slug).wins?.length ?? 0);
  return <span>{won ? `${won} of ${total} solved` : `${total} challenges`}</span>;
}

/** A home row's progress line. Renders nothing until there is something to show. */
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
        {[step ? `Step ${step} of ${steps}` : "", won ? `${won} solved` : ""].filter(Boolean).join(" · ")}
      </span>
    </span>
  );
}

interface ContinueCourse {
  slug: string;
  name: string;
  summary: string;
  steps: number;
  challenges: number;
}

/** The home page's first card: where you stopped last, or where to begin. */
export function ContinueCard({ courses, start }: { courses: ReadonlyArray<ContinueCourse>; start: string }) {
  const progress = useProgress();
  const state = (c: ContinueCourse) => {
    const p = progress[c.slug];
    return { step: Math.min(c.steps, p?.step ?? 0), won: Math.min(c.challenges, p?.wins?.length ?? 0), at: p?.at ?? 0 };
  };
  const isDone = (c: ContinueCourse) => state(c).step === c.steps && state(c).won === c.challenges;
  const last = courses.filter((c) => state(c).step || state(c).won).sort((a, b) => state(b).at - state(a).at)[0];

  let c = last ?? courses.find((x) => x.slug === start) ?? courses[0];
  let label = last ? "Continue where you stopped" : "Start here";
  if (last && isDone(last)) {
    const i = courses.indexOf(last);
    const next = [...courses.slice(i + 1), ...courses.slice(0, i)].find((x) => !isDone(x));
    label = next ? `${last.name} is done. Next` : "Every course is done. Go through one again";
    c = next ?? last;
  }
  const { step, won } = state(c);
  const [href, go] =
    step === c.steps && won < c.challenges
      ? [`/${c.slug}/lab`, "Continue in the lab"]
      : step && step < c.steps
        ? [`/${c.slug}/explain#${step}`, `Continue at step ${step}`]
        : [`/${c.slug}/explain`, "Start"];
  return (
    <Link href={href} className={styles.continue}>
      <small>{label}</small>
      <b>{c.name}</b>
      <span className={styles.what}>{step || won ? `Step ${step} of ${c.steps} · ${won} of ${c.challenges} challenges solved` : c.summary}</span>
      <span className="btn primary big">{go} →</span>
    </Link>
  );
}

/** Says where progress is kept and lets you erase it. Shown only once there is some. */
export function ProgressNote() {
  const any = Object.values(useProgress()).some((t) => t.step || t.wins?.length);
  const [asking, setAsking] = useState(false);
  if (!any) return null;
  return (
    <p className={`note ${styles.note}`}>
      {asking ? "Erase your place and solved challenges in every course?" : "Your progress is saved in this browser only."}{" "}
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
