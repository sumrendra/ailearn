"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { mapColumns, moveId, moveNote, toggleMove, verdict, type CaseState, type CaseTopic, type Chart, type StoryStep, type Strip, type Verdict } from "@/engines/cases/cases";
import { saveWins } from "@/lib/progress";
import { CodePanel } from "../shell/CodePanel";
import styles from "./case.module.css";

const SAID: Record<Verdict, string> = {
  won: "Solved",
  better: "Better, but not there yet",
  mixed: "One thing improved, another got worse",
  same: "That didn’t help",
  worse: "That made it worse",
};

const num = (n: number) => n.toLocaleString("en-US");

/** One challenge, one screen: the problem and your moves on the left, what happens on the right. */
export function CaseScreen({ topic, cases, id, index, nextId }: { topic: string; cases: CaseTopic; id: string; index: number; nextId: string | null }) {
  const c = cases.challenges[index];
  const spec = cases.specs[id];
  const [applied, setApplied] = useState<string[]>([]);
  const [last, setLast] = useState<{ move: string; on: boolean; verdict: Verdict; before: CaseState } | null>(null);
  const [hint, setHint] = useState(0);
  const [who, setWho] = useState<number | null>(null);
  const state = useMemo(() => cases.run(id, applied), [cases, id, applied]);

  useEffect(() => {
    if (state.won) saveWins(topic, [id]);
  }, [state.won, topic, id]);

  const press = (m: string) => {
    const next = toggleMove(cases.moves, applied, m);
    setLast({ move: m, on: next.includes(m), verdict: verdict(state, cases.run(id, next)), before: state });
    setApplied(next);
    setHint(0);
    setWho(null);
  };
  const reset = () => {
    setApplied([]);
    setLast(null);
    setHint(0);
    setWho(null);
  };

  // with many moves, what you read must not sit below all of them
  const long = spec.moves.length > 6;
  const said = <Said state={state} last={last} note={last?.on ? moveNote(spec, last.move) : null} win={c.win} left={spec.left} nextId={nextId} hint={hint} hintText={c.hint} always={long} />;

  return (
    <div className={styles.case}>
      <div className={styles.nav}>
        <a className={styles.link} href="#">
          ‹ All challenges
        </a>
        <span className={styles.count}>
          {index + 1} of {cases.challenges.length}
        </span>
      </div>

      <div className={styles.left}>
        <div>
          <h2>{c.title}</h2>
          <p className={styles.goal}>{c.goal}</p>
        </div>
        <div className={styles.answer}>
          <h3 className={styles.ask}>{state.won ? "Your fix" : applied.length ? "What else would you change?" : "What would you change?"}</h3>
          {long ? said : null}
          <div className={`${styles.moves}${long ? ` ${styles.many}` : ""}`}>
            {spec.moves.map(moveId).map((m) => (
              <button key={m} type="button" className={`${styles.move}${hint === 2 && state.advice?.move === m ? ` ${styles.suggested}` : ""}`} aria-pressed={applied.includes(m)} onClick={() => press(m)}>
                <i aria-hidden="true">✓</i>
                {cases.moves[m].label}
              </button>
            ))}
          </div>
          {long ? null : said}
          <div className={styles.foot}>
            {!state.won && state.advice ? (
              <button type="button" className={styles.link} onClick={() => setHint((h) => (h === 2 ? 0 : h + 1))}>
                {hint === 0 ? "Give me a hint" : hint === 1 ? "Show me the move" : "Hide the hint"}
              </button>
            ) : null}
            {applied.length ? (
              <button type="button" className={styles.link} onClick={reset}>
                Start over
              </button>
            ) : null}
          </div>
          <a className={styles.byHand} href={`#free&do=${id}`}>
            <b>Do it by hand →</b>
            <span>Same problem in the full lab, with every setting yours to change.</span>
          </a>
        </div>
      </div>

      <div className={styles.right}>
        {state.code ? (
          <div className={styles.codeBox}>
            <CodePanel rows={state.code} />
          </div>
        ) : (
          <SystemMap cases={cases} id={id} applied={applied} won={state.won} />
        )}
        {state.strips.map((s) => (
          <Results key={s.label} strip={s} picked={who} onPick={setWho} />
        ))}
        {state.chart ? <LineChart c={state.chart} /> : null}
        <ul className={styles.checks} aria-label="Goals">
          {state.checks.map((x) => (
            <li key={x.label} className={x.ok ? styles.met : ""}>
              <span aria-hidden="true">{x.ok ? "✓" : "○"}</span>
              {x.label}
              {x.now ? <em>now {x.now}</em> : null}
              <span className={styles.srOnly}>{x.ok ? "(reached)" : "(not yet)"}</span>
            </li>
          ))}
        </ul>
        <Look cases={cases} id={id} applied={applied} who={who} example={state.example} onPick={setWho} />
      </div>
    </div>
  );
}

function Said({ state, last, note, win, left, nextId, hint, hintText, always }: { state: CaseState; last: { verdict: Verdict; on: boolean; before: CaseState } | null; note: string | null; win: string; left?: string; nextId: string | null; hint: number; hintText: string; always: boolean }) {
  if (state.won) {
    return (
      <div className={`${styles.said} ${styles.saidOk}`} role="status">
        <b>✓ Solved</b>
        <Delta from={last?.before} to={state} />
        <p>{win}</p>
        {left ? <p>{left}</p> : null}
        <a className={styles.go} href={nextId ? `#c=${nextId}` : "#"}>
          {nextId ? "Next challenge →" : "All challenges →"}
        </a>
      </div>
    );
  }
  if (hint) {
    return (
      <div className={styles.said} role="status">
        <b>Hint</b>
        <p>{hintText}</p>
        {hint === 2 && state.advice?.text ? <p>{state.advice.text}</p> : null}
      </div>
    );
  }
  if (!last) {
    return always ? (
      <div className={styles.said}>
        <b>What goes wrong first</b>
        <p>{state.why}</p>
      </div>
    ) : null;
  }
  // a move without a note is part of the answer, even when it changes nothing by itself
  const part = last.on && !note && last.verdict !== "better";
  const bad = last.on && !part && (last.verdict === "worse" || last.verdict === "same");
  return (
    <div className={`${styles.said}${bad ? ` ${styles.saidBad}` : ""}`} role="status">
      <b>{!last.on ? "Taken back" : part ? "Not enough on its own" : SAID[last.verdict]}</b>
      <Delta from={last.before} to={state} />
      <p>{note ?? (always ? `Next: ${state.why}` : state.why)}</p>
    </div>
  );
}

/** What your last change did to the numbers. */
function Delta({ from, to }: { from?: CaseState; to: CaseState }) {
  const changed = to.strips.filter((s, i) => from && (s.value ? from.strips[i]?.value !== s.value : from.strips[i]?.good !== s.good));
  if (!from || !changed.length) return null;
  const before = (s: Strip) => from.strips[to.strips.indexOf(s)];
  return (
    <p className={styles.delta}>
      {changed.map((s) => (
        <span key={s.label}>
          {s.value ? (
            <>
              {s.label}: {before(s).value} → <strong>{s.value}</strong>
            </>
          ) : (
            <>
              {s.label}: {num(before(s).good)}
              {before(s).total === s.total ? "" : ` of ${num(before(s).total)}`} → <strong>{num(s.good)}</strong> of {num(s.total)}
            </>
          )}
        </span>
      ))}
    </p>
  );
}

/** The few parts this problem is about, with what's wrong and what you changed. */
function SystemMap({ cases, id, applied, won }: { cases: CaseTopic; id: string; applied: readonly string[]; won: boolean }) {
  const spec = cases.specs[id];
  const cols = mapColumns(spec.map);
  const shown = cols.flat();
  const chips = (n: string) => applied.map((m) => cases.moves[m]).filter((m) => m.on === n || (!shown.includes(m.on) && n === cols[Math.min(1, cols.length - 1)][0]));
  return (
    <div className={styles.map}>
      {cols.map((col, i) => (
        <MapColumn key={i} from={cols[i - 1]?.length ?? 0} to={col.map((n) => !won && n in spec.hurt)}>
          {col.map((n) => (
            <div key={n} className={styles.slot}>
              <div className={`${styles.node}${!won && spec.hurt[n] ? ` ${styles.hurt}` : ""}`}>
                <b>{cases.nodes[n]}</b>
                {spec.hurt[n] && !(won && chips(n).length) ? <span>{spec.hurt[n]}</span> : null}
                {chips(n).map((m) => (
                  <span key={m.chip} className={styles.chip}>
                    ✓ {m.chip}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </MapColumn>
      ))}
    </div>
  );
}

/** The wires from the column before, then the column itself. */
function MapColumn({ from, to, children }: { from: number; to: boolean[]; children: React.ReactNode }) {
  const y = (k: number, n: number) => ((k + 0.5) / n) * 100;
  return (
    <>
      {from ? (
        <svg className={styles.wires} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {to.flatMap((bad, b) =>
            Array.from({ length: from }, (_, a) => <path key={`${a}-${b}`} className={bad ? styles.wireBad : ""} d={`M0 ${y(a, from)} C50 ${y(a, from)} 50 ${y(b, to.length)} 100 ${y(b, to.length)}`} />),
          )}
        </svg>
      ) : null}
      <div className={styles.col}>{children}</div>
    </>
  );
}

function Results(p: { strip: Strip; picked: number | null; onPick: (id: number) => void }) {
  const s = p.strip;
  if (!s.rows) return <Dots {...p} />;
  return (
    <div className={styles.strip}>
      <div className={styles.stripHead}>
        {s.label}
        <b>{s.value ?? `${num(s.good)} of ${num(s.total)}`}</b>
      </div>
      <ul className={styles.rows}>
        {s.rows.map((r) => (
          <li key={r.id}>
            {s.pick === false ? (
              <div className={`${styles.line}${r.ok ? "" : ` ${styles.rowBad}`}`}>
                <RowText ok={r.ok} text={r.text} note={r.note} />
              </div>
            ) : (
              <button type="button" className={`${styles.line}${r.ok ? "" : ` ${styles.rowBad}`}`} aria-pressed={p.picked === r.id} onClick={() => p.onPick(r.id)}>
                <RowText ok={r.ok} text={r.text} note={r.note} />
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function RowText({ ok, text, note }: { ok: boolean; text: string; note: string }) {
  return (
    <>
      <i aria-hidden="true">{ok ? "✓" : "✕"}</i>
      <span>{text}</span>
      <small>{note}</small>
    </>
  );
}

export function LineChart({ c }: { c: Chart }) {
  const y = (v: number) => 40 - Math.min(1, v / c.max) * 36;
  const pts = c.values.map((v, i) => `${(i / Math.max(1, c.values.length - 1)) * 100},${y(v)}`);
  return (
    <figure className={styles.chart}>
      <figcaption className={styles.stripHead}>
        {c.label}
        <b>{c.now}</b>
      </figcaption>
      <svg viewBox="0 0 100 40" preserveAspectRatio="none" role="img" aria-label={`${c.label}: ${c.now}${c.maxLabel ? `, ${c.maxLabel}` : ""}`}>
        <path className={styles.chartFill} d={`M0,40 L${pts.join(" L")} L100,40 Z`} />
        <path className={styles.chartLine} d={`M${pts.join(" L")}`} />
        {c.maxLabel ? <path className={styles.chartMax} d={`M0,${y(c.line ?? c.max)} H100`} /> : null}
      </svg>
      <div className={styles.axis}>
        <span>{c.axis?.[0] ?? "0 s"}</span>
        {c.maxLabel ? <span>{c.maxLabel} (dashed line)</span> : null}
        <span>{c.axis?.[1] ?? `${c.seconds ?? 60} s`}</span>
      </div>
    </figure>
  );
}

function Dots({ strip: s, picked, onPick }: { strip: Strip; picked: number | null; onPick: (id: number) => void }) {
  const rows = s.cells.length > 60 ? Math.ceil(s.cells.length / 60) : 1;
  const clickable = s.pick !== false;
  return (
    <div className={styles.strip}>
      <div className={styles.stripHead}>
        {s.label}
        <b>
          {num(s.good)} of {num(s.total)}
        </b>
      </div>
      <div
        className={styles.dots}
        style={{ gridTemplateRows: `repeat(${rows}, auto)`, gridAutoColumns: "minmax(0, 1fr)", maxWidth: s.cells.length < 40 ? s.cells.length * 20 : undefined }}
        role="img"
        aria-label={`${s.label}: ${s.good} of ${s.total}`}
        onClick={(e) => {
          const id = (e.target as HTMLElement).dataset.id;
          if (clickable && id) onPick(Number(id));
        }}
      >
        {s.cells.map((c, i) => (
          <i key={i} data-id={c.id ?? undefined} className={`${c.bad ? styles.red : ""}${clickable && picked !== null && c.id === picked ? ` ${styles.picked}` : ""}`} style={{ "--c": Math.floor(i / rows) } as CSSProperties} />
        ))}
      </div>
      {s.axis ? (
        <div className={styles.axis}>
          <span>{s.axis[0]}</span>
          <span>{s.axis[1]}</span>
        </div>
      ) : null}
    </div>
  );
}

/** Closed until you want it: what happened to one of them, step by step. */
function Look({ cases, id, applied, who, example, onPick }: { cases: CaseTopic; id: string; applied: readonly string[]; who: number | null; example: number | null; onPick: (id: number | null) => void }) {
  const story = useMemo(() => (who === null ? null : cases.story(id, applied, who)), [cases, id, applied, who]);
  if (!story) {
    return example === null ? null : (
      <div className={styles.look}>
        <button type="button" className={styles.link} onClick={() => onPick(example)}>
          {cases.log ? "What happened, second by second?" : `What happened to one of the failed ${cases.plural}?`}
        </button>
      </div>
    );
  }
  return (
    <div className={styles.look}>
      <div className={styles.stripHead}>
        <b>{story.title}</b>
        <button type="button" className={styles.link} onClick={() => onPick(null)}>
          Close
        </button>
      </div>
      {story.missing ? <p className={styles.quiet}>{story.missing}</p> : null}
      {story.lanes ? (
        <Lanes names={story.lanes} steps={story.steps} />
      ) : (
        <ol className={styles.story}>
          {story.steps.map((x, i) => (
            <li key={i} className={x.tone === "bad" ? styles.sBad : x.tone === "fix" ? styles.sFix : ""}>
              <span>{x.who}</span>
              <span>{x.what}</span>
              <span>{x.when}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** Things that happen side by side: a column for each, time runs down. A plain list on a phone. */
function Lanes({ names, steps }: { names: readonly string[]; steps: readonly StoryStep[] }) {
  return (
    <div className={styles.lanes} style={{ "--lanes": names.length } as CSSProperties}>
      <div className={styles.laneHead} aria-hidden="true">
        {names.map((n) => (
          <b key={n}>{n}</b>
        ))}
      </div>
      <ol>
        {steps.map((x, i) => (
          <li key={i} className={`${x.lane === undefined ? styles.between : ""}${x.tone === "bad" ? ` ${styles.sBad}` : x.tone === "fix" ? ` ${styles.sFix}` : ""}`}>
            <div style={x.lane === undefined ? undefined : ({ "--lane-at": x.lane + 1 } as CSSProperties)}>
              <small>{x.who}</small>
              {x.what}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
