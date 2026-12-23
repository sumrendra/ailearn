"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import type { PartDef, SceneId, SceneState } from "@/topics/types";
import { saveStep } from "@/lib/progress";
import { SceneCard } from "@/components/scene/SceneCard";
import { Predict } from "./Predict";
import styles from "./StepPlayer.module.css";

interface Props {
  /** Topic slug, to remember the step on this device. */
  topic: string;
  parts: PartDef[];
  /** Where "Finish" goes after the last step, e.g. "/kafka/lab". */
  finishHref: string;
  finishLabel: string;
}

interface FlatStep {
  partIndex: number;
  label: string;
  title: string;
  state: SceneState;
  body?: ReactNode;
  predict?: PartDef["steps"][number]["predict"];
  fix?: ReactNode;
}

/**
 * The Explain tab: one short step at a time beside a large live diagram.
 * All steps are in the HTML (hidden except the current one) so the text is indexable.
 */
export function StepPlayer({ topic, parts, finishHref, finishLabel }: Props) {
  const steps = useMemo<FlatStep[]>(() => parts.flatMap((p, partIndex) => p.steps.map((s) => ({ partIndex, ...s }))), [parts]);
  const [n, setN] = useState(0);
  const [revealed, setRevealed] = useState<Record<number, boolean>>({});
  const [outline, setOutline] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const go = useCallback((i: number) => setN(Math.max(0, Math.min(steps.length - 1, i))), [steps.length]);

  // Deep links: /topic/explain#7 opens step 7.
  useEffect(() => {
    const fromHash = () => {
      const m = /^#(\d+)$/.exec(window.location.hash);
      if (m) go(Number(m[1]) - 1);
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, [go]);
  useEffect(() => {
    history.replaceState(null, "", `#${n + 1}`);
    scrollRef.current?.scrollTo({ top: 0 });
    // Step 1 isn't saved: opening the tab again must not lose the place you had reached.
    if (n > 0) saveStep(topic, n + 1);
  }, [n, topic]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest("input, textarea, select")) return;
      if (e.key === "ArrowRight" || e.key === "j") { go(n + 1); e.preventDefault(); }
      if (e.key === "ArrowLeft" || e.key === "k") { go(n - 1); e.preventDefault(); }
      if (e.key === "Escape") setOutline(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [n, go]);

  const cur = steps[n];
  const scenes = useMemo(() => [...new Set(parts.map((p) => p.scene))], [parts]);
  const sceneOf = (i: number): SceneId => parts[steps[i].partIndex].scene;
  // A scene shows the current step's state when it's on screen; while hidden it keeps the state of its
  // latest step before the current one (or its first step), so it doesn't reset as the reader moves on.
  const stateFor = (scene: SceneId): SceneState => {
    let i = n;
    while (i >= 0 && sceneOf(i) !== scene) i--;
    if (i < 0) i = steps.findIndex((_, k) => sceneOf(k) === scene);
    const s = steps[i];
    return revealed[i] && s.predict ? s.predict.reveal : s.state;
  };
  const last = n === steps.length - 1;

  return (
    <div className={`${styles.player} ${outline ? styles.outlineOpen : ""}`}>
      <div className={styles.timelineBar}>
        <div className={styles.timeline} aria-label="Steps">
          {parts.map((p, pi) => (
            <div key={pi} className={styles.tlPart}>
              <span title={p.title}>{pi + 1} · {p.title}</span>
              <div className={styles.tlSteps}>
                {steps.map((s, i) =>
                  s.partIndex === pi ? (
                    <button
                      key={i}
                      type="button"
                      className={`${styles.tl} ${i === n ? styles.on : i < n ? styles.done : ""}`}
                      aria-label={`Step ${i + 1}: ${s.title}`}
                      aria-current={i === n ? "step" : undefined}
                      title={`${i + 1}. ${s.title}`}
                      onClick={() => go(i)}
                    />
                  ) : null,
                )}
              </div>
            </div>
          ))}
        </div>
        <button type="button" className="btn" onClick={() => setOutline((o) => !o)} aria-expanded={outline}>
          ☰ All steps
        </button>
      </div>

      <div className={styles.body}>
        <div className={styles.stepPane}>
          <div className={styles.stepHead}>
            <span className={styles.stepPart}>Part {cur.partIndex + 1} · {parts[cur.partIndex].title}</span>
            <span>{n + 1} / {steps.length}</span>
          </div>
          <div className={styles.stepScroll} ref={scrollRef}>
            {steps.map((s, i) => (
              <article key={i} className={styles.step} hidden={i !== n} aria-hidden={i !== n}>
                <div className={styles.label}>{s.label}</div>
                <h2 className={styles.title}>{s.title}</h2>
                {/* The fragments: on a long page these arrive as lazy chunks, and React would ask for a key. */}
                <>{s.body}</>
                {s.predict ? <Predict def={s.predict} onAnswer={() => setRevealed((r) => ({ ...r, [i]: true }))} /> : null}
                {s.fix && (!s.predict || revealed[i]) ? (
                  <aside className={styles.fix} aria-label="How to fix it">
                    <div className={styles.fixHead}>How to fix it</div>
                    <>{s.fix}</>
                  </aside>
                ) : null}
              </article>
            ))}
          </div>
          <div className={styles.stepNav}>
            <button type="button" className="btn" onClick={() => go(n - 1)} disabled={n === 0}>← Back</button>
            <span className={styles.hint}>← → keys</span>
            <span className={styles.sp} />
            {last ? (
              <Link className="btn primary" href={finishHref}>{finishLabel} →</Link>
            ) : (
              <button type="button" className="btn primary" onClick={() => go(n + 1)}>Next →</button>
            )}
          </div>
        </div>

        <div className={styles.scenePane}>
          {scenes.map((sc) => (
            <SceneCard key={sc} scene={sc} state={stateFor(sc)} hidden={sceneOf(n) !== sc} />
          ))}
        </div>
      </div>

      <aside className={styles.outline} aria-label="All steps" hidden={!outline}>
        <div className={styles.outlineHead}>
          <span className="eyebrow">All steps</span>
          <button type="button" className={styles.close} onClick={() => setOutline(false)}>close</button>
        </div>
        {parts.map((p, pi) => (
          <div key={pi}>
            <div className="eyebrow" style={{ marginTop: 10 }}>Part {pi + 1}</div>
            <h3 className={styles.olTitle}>{p.title}</h3>
            <ol className={styles.olList}>
              {steps.map((s, i) =>
                s.partIndex === pi ? (
                  <li key={i}>
                    <button type="button" className={i === n ? styles.olOn : undefined} onClick={() => { go(i); setOutline(false); }}>
                      <span>{String(i + 1).padStart(2, "0")}</span>
                      {s.title}
                    </button>
                  </li>
                ) : null,
              )}
            </ol>
          </div>
        ))}
      </aside>
    </div>
  );
}
