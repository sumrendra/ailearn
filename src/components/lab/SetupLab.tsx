"use client";

import { useMemo, useRef, useState, type ReactNode } from "react";
import { startCfg, usd, type Cfg, type SetupProblem } from "@/engines/setups/kit";
import { RUNS, type SetupLabOf } from "@/engines/setups/lab";
import { useSavedWins } from "@/lib/progress";
import { LineChart } from "./case/CaseScreen";
import { CodePanel } from "./shell/CodePanel";
import { Spot } from "./shell/Controls";
import { BoardWithHead, DiagnosisBox, HowToUse } from "./shell/Diagnosis";
import { ActiveChallengeCard, LabFrame, LabSidebar } from "./shell/LabChrome";
import { useChallengeHash } from "./shell/labKeys";
import pipe from "./shell/pipeline-lab.module.css";
import shell from "./shell/lab.module.css";
import styles from "./DesignLab.module.css";
import own from "./SetupLab.module.css";

interface Board {
  id: string;
  cfg: Cfg;
  /** The case whose steps are shown. */
  pick: number | null;
}

interface Props<P extends SetupProblem> {
  topic: string;
  title: string;
  lab: SetupLabOf<P>;
  /** A short note beside the settings, such as the same thing in the other cloud. */
  note: (p: P) => { title: string; text: string };
  /** The last line of “how to use”: what to look at. */
  lookAt: string;
  /** For a lab with a second board: the switch between them. */
  tools?: ReactNode;
}

/** A set-up as text beside 240 cases, with its bill if it has one. Uses the look of the Design Lab. */
export function SetupLab<P extends SetupProblem>({ topic, title, lab, note, lookAt, tools }: Props<P>) {
  const { problems, problem, challenges, diagnose, report, rowsOf, stepsOf } = lab;
  const fresh = (id: string, cfg: Cfg = startCfg(problem(id))): Board => ({ id, cfg, pick: diagnose(id, cfg).n });
  const [b, setB] = useState<Board>(() => fresh(problems[0].id));
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [challenge, setChallenge] = useState<string | null>(null);
  const [hint, setHint] = useState(false);
  const [won, setWon] = useState<string[]>([]);
  const rootRef = useRef<HTMLDivElement>(null);

  const p = problem(b.id);
  const aside = note(p);
  const r = report(b.id, b.cfg);
  const d = diagnose(b.id, b.cfg);
  const bill = p.bill?.(b.cfg);
  const chart = p.chart?.(b.cfg);
  const rows = useMemo(() => rowsOf(b.id, b.cfg), [rowsOf, b.id, b.cfg]);
  const shown = b.pick === null ? null : stepsOf(b.id, b.cfg, b.pick);
  useSavedWins(topic, won);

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
    start(fresh(id));
  };
  useChallengeHash(challenges, startChallenge);
  const nextBad = () => {
    const bad = r.cases.flatMap((x, i) => (x ? [i + 1] : []));
    if (bad.length) setB({ ...b, pick: bad.find((n) => n > (b.pick ?? 0)) ?? bad[0] });
  };

  const at = challenges.findIndex((c) => c.id === challenge);
  const next = at >= 0 ? challenges[at + 1] : undefined;
  const fine = d.level === "ok";

  return (
    <LabFrame
      rootRef={rootRef}
      title={title}
      onReset={() => start(fresh(b.id))}
      nextLabel="Show the next case that goes wrong"
      extraTools={
        <>
          {tools}
          {challenge ? null : (
            <select className={pipe.select} aria-label="Which set-up" value={b.id} onChange={(e) => start(fresh(e.target.value))}>
              {problems.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.title}
                </option>
              ))}
            </select>
          )}
        </>
      }
      board={
        <BoardWithHead head={<DiagnosisBox d={d} fixLabel={d.fix} onFix={d.key ? () => setFocusKey(d.key) : undefined} />}>
          <div className={`${shell.labBoard} ${styles.board}`}>
            <div className={styles.kpis}>
              <Kpi label="Cases that go wrong" value={`${r.broken} of ${RUNS}`} tone={fine ? "ok" : r.broken ? "bad" : undefined} />
              {p.kpis(b.cfg).map((k) => (
                <Kpi key={k.label} {...k} />
              ))}
              {r.bill === null ? null : <Kpi label="A month costs" value={usd(r.bill)} tone={r.bill > (p.maxBill ?? Infinity) ? "bad" : "ok"} />}
            </div>
            <div className={styles.main}>
              <div>
                <h3 className={styles.sub}>The set-up{rows.some((x) => x.changed) ? ". Marked: what you changed" : ""}</h3>
                <CodePanel rows={rows} label="The set-up" />
                {chart ? (
                  <div className={own.chart}>
                    <LineChart c={chart} />
                  </div>
                ) : null}
              </div>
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
                {bill?.length ? (
                  <table className={own.bill}>
                    <caption>The bill for a month</caption>
                    <tbody>
                      {bill.map((l) => (
                        <tr key={l.what}>
                          <th scope="row">{l.what}</th>
                          <td>{l.usd ? usd(l.usd) : "free"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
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
                challenge={{ ...challenges[at], instant: true, won: r.won, hold: 0, failMsg: null }}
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
              <h3>Change the set-up</h3>
              {p.settings.map((x) => (
                <Spot key={x.key} on={focusKey === x.key}>
                  <fieldset className={styles.options}>
                    <legend>{x.label}</legend>
                    {x.options.map(([value, label]) => (
                      <label key={value}>
                        <input type="radio" name={`${p.id}-${x.key}`} checked={b.cfg[x.key] === value} onChange={() => setting(x.key, value)} />
                        {label}
                      </label>
                    ))}
                  </fieldset>
                </Spot>
              ))}
              <div className={own.note}>
                <h4>{aside.title}</h4>
                <p>{aside.text}</p>
              </div>
              <div className={styles.how}>
                <HowToUse
                  steps={[
                    <>Read the set-up, and click a red case to see what goes wrong in it.</>,
                    <>Change a setting above. All {RUNS} cases run again at once.</>,
                    <>{lookAt}</>,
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
