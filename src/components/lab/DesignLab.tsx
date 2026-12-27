"use client";

import { useMemo, useRef, useState } from "react";
import type { Cfg } from "@/engines/design/kit";
import { CHALLENGES, RUNS, diagnose, report, rowsOf, startCfg, stepsOf } from "@/engines/design/lab";
import { PROBLEMS, problem } from "@/engines/design/problems";
import { useSavedWins } from "@/lib/progress";
import { DesignInspector } from "./DesignInspector";
import { CodePanel } from "./shell/CodePanel";
import { BoardWithHead, DiagnosisBox, HowToUse } from "./shell/Diagnosis";
import { ActiveChallengeCard, LabFrame, LabSidebar } from "./shell/LabChrome";
import { useChallengeHash } from "./shell/labKeys";
import pipe from "./shell/pipeline-lab.module.css";
import shell from "./shell/lab.module.css";
import styles from "./DesignLab.module.css";

const TOPIC = "low-level-design";

interface Board {
  id: string;
  cfg: Cfg;
  /** The case whose steps are shown. */
  pick: number | null;
}
const fresh = (id: string, cfg: Cfg = startCfg(problem(id))): Board => ({ id, cfg, pick: diagnose(id, cfg).n });

export function DesignLab() {
  const [b, setB] = useState<Board>(() => fresh("fee"));
  const [wish, setWish] = useState(false);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [challenge, setChallenge] = useState<string | null>(null);
  const [hint, setHint] = useState(false);
  const [won, setWon] = useState<string[]>([]);
  const rootRef = useRef<HTMLDivElement>(null);

  const p = problem(b.id);
  const r = report(b.id, b.cfg);
  const d = diagnose(b.id, b.cfg);
  const { opened, added, changed, classes } = r.cost;
  /** With the wish: what the wish changes. Without: what you changed since the start. */
  const rows = useMemo(() => rowsOf(b.id, b.cfg, wish, wish ? { cfg: b.cfg, wish: false } : { cfg: startCfg(problem(b.id)), wish: false }), [b.id, b.cfg, wish]);
  const shown = b.pick === null ? null : stepsOf(b.id, b.cfg, b.pick);
  useSavedWins(TOPIC, won);

  const start = (next: Board) => {
    setB(next);
    setFocusKey(null);
  };
  const setting = (key: string, value: string) => {
    const cfg = { ...b.cfg, [key]: value };
    setB({ ...b, cfg, pick: b.pick ?? diagnose(b.id, cfg).n });
    setFocusKey(null);
    if (challenge && report(b.id, cfg).won) setWon((w) => (w.includes(challenge) ? w : [...w, challenge]));
  };
  const startChallenge = (id: string) => {
    setChallenge(id);
    setHint(false);
    setWish(false);
    start(fresh(id));
  };
  useChallengeHash(CHALLENGES, startChallenge);
  const nextBad = () => {
    const bad = r.cases.flatMap((x, i) => (x ? [i + 1] : []));
    if (bad.length) setB({ ...b, pick: bad.find((n) => n > (b.pick ?? 0)) ?? bad[0] });
  };

  const at = CHALLENGES.findIndex((c) => c.id === challenge);
  const next = at >= 0 ? CHALLENGES[at + 1] : undefined;

  return (
    <LabFrame
      rootRef={rootRef}
      title="Design Lab"
      onReset={() => start(fresh(b.id))}
      nextLabel="Show the next case that goes wrong"
      extraTools={
        challenge ? null : (
          <select className={pipe.select} aria-label="Which design" value={b.id} onChange={(e) => start(fresh(e.target.value))}>
            {PROBLEMS.map((x) => (
              <option key={x.id} value={x.id}>
                {x.title}
              </option>
            ))}
          </select>
        )
      }
      board={
        <BoardWithHead head={<DiagnosisBox d={d} fixLabel={d.fix} onFix={d.key ? () => setFocusKey(d.key) : undefined} />}>
          <div className={`${shell.labBoard} ${styles.board}`}>
            <div className={styles.kpis}>
              <Kpi label="Cases that go wrong" value={`${r.broken} of ${RUNS}`} tone={r.broken ? "bad" : "ok"} />
              <Kpi label={b.id === "plan" ? "Parts now" : "Classes now"} value={String(classes.length - added.length)} />
              <Kpi label="Old classes the wish opens" value={String(opened.length)} tone={opened.length > (p.wish.opens ?? 99) ? "bad" : undefined} />
              <Kpi label="Lines changed in them" value={String(changed)} />
              <Kpi label="New classes for the wish" value={String(added.length)} tone={added.length > (p.wish.adds ?? 99) ? "bad" : undefined} />
            </div>

            <div className={styles.bar}>
              <div className={styles.toggle} role="group" aria-label="Which version of the code">
                <button type="button" aria-pressed={!wish} onClick={() => setWish(false)}>
                  Today
                </button>
                <button type="button" aria-pressed={wish} onClick={() => setWish(true)}>
                  With the next wish
                </button>
              </div>
              <p>
                {wish ? (
                  <>
                    <b>“{p.wish.text}.”</b> Marked: what the wish changes.
                  </>
                ) : (
                  <>Marked: what you changed since the start.</>
                )}
              </p>
            </div>

            <div className={styles.main}>
              <CodePanel rows={rows} label={wish ? "The code, with the next wish" : "The code today"} />
              <div>
                <h3 className={styles.sub}>
                  {RUNS} {p.cases}
                </h3>
                <div className={styles.cases}>
                  {r.cases.map((bad, i) => (
                    <button key={i} type="button" className={bad ? styles.red : ""} aria-pressed={b.pick === i + 1} aria-label={`Case ${i + 1}, ${bad ? "goes wrong" : "right"}`} onClick={() => setB({ ...b, pick: i + 1 })} />
                  ))}
                </div>
                <button type="button" className="btn" data-lab-next="" disabled={!r.broken} onClick={nextBad}>
                  Show the next case that goes wrong
                </button>
              </div>
            </div>
          </div>
        </BoardWithHead>
      }
      logs={[]}
      bottomName="case"
      bottomHeight={190}
      bottom={
        <div className={styles.story}>
          <div className="eyebrow">{b.pick === null ? "One case, step by step" : `Case ${b.pick}, step by step`}</div>
          {shown ? (
            <>
              <ol>
                {shown.steps.map((s, i) => (
                  <li key={i} className={s.tone === "bad" ? styles.bad : s.tone === "fix" ? styles.ok : ""}>
                    <b>{s.who}</b> {s.what}
                  </li>
                ))}
              </ol>
              <p className={shown.bad ? styles.endBad : styles.endOk}>{shown.bad ? shown.bad.text : "Everything is right in this case."}</p>
            </>
          ) : (
            <p>Click on one of the {RUNS} cases to see what happens in it.</p>
          )}
        </div>
      }
      sidebar={
        <LabSidebar
          activeChallenge={
            challenge ? (
              <ActiveChallengeCard
                challenge={{ ...CHALLENGES[at], instant: true, won: r.won, hold: 0, failMsg: null }}
                checks={r.goals}
                showHint={hint}
                onToggleHint={() => setHint((h) => !h)}
                onRestart={() => startChallenge(challenge)}
                onClose={() => setChallenge(null)}
                onNext={next ? () => window.location.assign(`#c=${next.id}`) : undefined}
              />
            ) : null
          }
          inspector={
            <>
              <DesignInspector p={p} cfg={b.cfg} focusKey={focusKey} onSet={setting} />
              <div className={styles.how}>
                <HowToUse
                  steps={[
                    <>Read the code, and click a red case to see what goes wrong in it.</>,
                    <>Change the design above. All {RUNS} cases run again at once.</>,
                    <>Press <b>With the next wish</b>. Good designs leave the old classes alone.</>,
                  ]}
                />
              </div>
            </>
          }
        />
      }
    />
  );
}

function Kpi({ label, value, tone }: { label: string; value: string; tone?: "ok" | "bad" }) {
  return (
    <div className={pipe.kpi}>
      <span>{label}</span>
      <b className={tone === "bad" ? styles.bad : tone === "ok" ? styles.ok : ""}>{value}</b>
    </div>
  );
}
