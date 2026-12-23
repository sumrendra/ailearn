"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { useWins } from "@/lib/progress";
import { LabBack } from "../shell/LabChrome";
import styles from "./case.module.css";

/** Where you are in a lab, kept in the address: its front page, one challenge (#c=<id>) or the full lab (#free). */
export function useHash(): string {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener("hashchange", cb);
      return () => window.removeEventListener("hashchange", cb);
    },
    () => window.location.hash.slice(1),
    () => "",
  );
}

export interface RoomChallenge {
  id: string;
  title: string;
  goal: string;
  pattern?: string;
}

/**
 * A lab opens on a short list of real problems. Each opens as one question on its own screen; the full
 * control room is one click away as the full lab.
 */
export function LabRoom({ topic, name, intro, freeText, boards, sections, challenges, challenge, free }: {
  topic: string;
  name: string;
  intro: string;
  /** What the full lab offers, in one sentence. */
  freeText: string;
  /** For a lab with more than one board: a link to each, instead of the one full lab. */
  boards?: ReadonlyArray<{ href: string; label: string; text: string }>;
  /** Headings in the list, by the challenge they come before. */
  sections?: Readonly<Record<string, string>>;
  challenges: ReadonlyArray<RoomChallenge>;
  challenge: (p: { id: string; index: number; nextId: string | null }) => ReactNode;
  free: ReactNode;
}) {
  const params = new URLSearchParams(useHash());
  const wins = new Set(useWins(topic));
  const id = params.get("c");
  const index = challenges.findIndex((c) => c.id === id);
  if (index >= 0) {
    // the next one not solved yet, looking forward first
    const rest = [...challenges.slice(index + 1), ...challenges.slice(0, index)];
    const next = rest.find((c) => !wins.has(c.id)) ?? null;
    return <div key={id}>{challenge({ id: challenges[index].id, index, nextId: next?.id ?? null })}</div>;
  }
  // designs, templates and setups shared by link open on the board too
  if (["free", "d", "t", "s"].some((k) => params.has(k))) {
    // the board opened from a challenge leads back to that challenge
    const from = challenges.find((c) => c.id === params.get("do"));
    return <LabBack.Provider value={from ? { href: `#c=${from.id}`, label: "Back to the challenge" } : { href: "#", label: "All challenges" }}>{free}</LabBack.Provider>;
  }

  const done = challenges.filter((c) => wins.has(c.id)).length;
  const first = challenges.find((c) => !wins.has(c.id)) ?? challenges[0];
  return (
    <div className={styles.home}>
      <h2>{name}</h2>
      <p className={styles.intro}>{intro}</p>
      <a className={styles.first} href={`#c=${first.id}`}>
        <small>{done === 0 ? "Start here" : done === challenges.length ? "All solved. Play one again" : `${done} of ${challenges.length} solved. Next`}</small>
        <b>{first.title}</b>
        <p>{first.goal}</p>
        <span className={styles.go}>{done === 0 ? "Start" : "Continue"} →</span>
      </a>
      {(boards ?? [{ href: "#free", label: "Open the full lab", text: `No challenge, just ${freeText}` }]).map((b) => (
        <a key={b.href} className={styles.byHand} href={b.href}>
          <b>{b.label} →</b>
          <span>{b.text}</span>
        </a>
      ))}
      <ol className={styles.list}>
        {challenges.map((c, i) => (
          <li key={c.id}>
            {sections?.[c.id] ? <h3 className={styles.section}>{sections[c.id]}</h3> : null}
            <a className={styles.row} href={`#c=${c.id}`}>
              {wins.has(c.id) ? (
                <i className={styles.tick} aria-label="Solved">
                  ✓
                </i>
              ) : (
                <i>{i + 1}</i>
              )}
              {c.title}
              {c.pattern ? <small>{c.pattern}</small> : null}
            </a>
          </li>
        ))}
      </ol>
    </div>
  );
}
