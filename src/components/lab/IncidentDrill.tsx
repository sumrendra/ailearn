"use client";

/** The incident drill: the pager rings, every look and every move costs minutes. Engine: src/engines/prod/drill.ts. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ACTS, DOES, INCIDENTS, LIMIT, LOOKS, incident, play, reportOf, type ActId, type Incident } from "@/engines/prod/drill";
import { LineChart } from "./case/CaseScreen";
import { useHash } from "./case/LabRoom";
import room from "./case/case.module.css";
import styles from "./IncidentDrill.module.css";

export const DRILL_HREF = "#free&board=drill";
const num = (n: number) => n.toLocaleString("en-US");
const lost = (share: number) => `${Math.round(share * 100)}%`;

export function IncidentDrill({ tools }: { tools?: ReactNode }) {
  const x = incident(new URLSearchParams(useHash()).get("i") ?? "");
  return <Evening key={x.id} x={x} tools={tools} />;
}

function Evening({ x, tools }: { x: Incident; tools?: ReactNode }) {
  const [acts, setActs] = useState<ActId[]>([]);
  const d = play(x, acts);
  const at = INCIDENTS.indexOf(x);
  const next = INCIDENTS[at + 1];
  const press = (a: ActId) => setActs((was) => [...was, a]);

  const group = (label: string, ids: readonly ActId[]) => (
    <fieldset className={styles.group} disabled={d.over !== null}>
      <legend>{label}</legend>
      {ids.map((a) => (
        <button key={a} type="button" className={styles.act} disabled={acts.includes(a)} onClick={() => press(a)}>
          <span>
            {ACTS[a].label}
            {/* On a phone the log is far below, so the answer also stands here. Screen readers get it from the log. */}
            {acts.includes(a) ? (
              <span className={styles.here} aria-hidden="true">
                {d.log.find((e) => e.act === a)?.text}
                {a === acts.at(-1) ? <b>{` It’s ${d.clock}. ${lost(d.now.lost)} can’t book.`}</b> : null}
              </span>
            ) : null}
          </span>
          <small>{acts.includes(a) ? "done" : `${ACTS[a].min} min`}</small>
        </button>
      ))}
    </fieldset>
  );

  return (
    <div className={room.case}>
      <div className={`${room.nav} ${styles.nav}`}>
        <a className={room.link} href="#">
          ‹ All challenges
        </a>
        {tools}
        <span className={room.count}>
          Incident {at + 1} of {INCIDENTS.length}
        </span>
      </div>

      <div className={room.left}>
        <h2>{x.title}</h2>
        <div className={styles.page}>
          <b>Pager, 20:04</b>
          <p>{x.page}</p>
        </div>
        {d.over ? (
          <End x={x} acts={acts} again={() => setActs([])} next={next?.id ?? null} />
        ) : (
          <>
            <p className={styles.task}>Get customers back to booking. The clock only moves when you do something.</p>
            {group("Look", LOOKS)}
            {group("Do", DOES)}
          </>
        )}
      </div>

      <div className={room.right}>
        <dl className={styles.top}>
          <div>
            <dt>Time</dt>
            <dd>{d.clock}</dd>
          </div>
          <div>
            <dt>Can’t book</dt>
            <dd className={d.now.lost ? styles.bad : styles.ok}>{d.now.lost ? lost(d.now.lost) : "nobody"}</dd>
          </div>
          <div>
            <dt>Bookings lost</dt>
            <dd>{num(d.lost)}</dd>
          </div>
          <div>
            <dt>Budget used</dt>
            <dd>{Math.max(1, Math.round(d.budget * 100))}%</dd>
          </div>
        </dl>
        <div className={styles.charts}>
          {d.charts.map((c) => (
            <LineChart key={c.label} c={c} />
          ))}
        </div>
        <div role="log" aria-label="What happened so far">
          <h3 className={styles.sub}>What you know</h3>
          {d.log.length ? (
            <ol className={styles.log}>
              {[...d.log].reverse().map((e) => (
                <li key={e.act}>
                  <span>{e.at}</span>
                  <p>
                    <b>{ACTS[e.act].label}</b> {e.text}
                  </p>
                </li>
              ))}
            </ol>
          ) : (
            <p className={styles.quiet}>Only what the pager says, and these four graphs. What do you want to know first?</p>
          )}
        </div>
      </div>
    </div>
  );
}

/** Afterwards: how it went, a better way, and the one question that is left. */
function End({ x, acts, again, next }: { x: Incident; acts: readonly ActId[]; again: () => void; next: string | null }) {
  const [pick, setPick] = useState<number | null>(null);
  const r = reportOf(x, acts);
  const options = x.question.options;
  const fast = r.verdict === "As fast as it gets";
  const right = pick !== null && options[pick].right;
  // The buttons are gone now. On a phone the result would be above the screen.
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    top.current?.scrollIntoView({ block: "nearest" }); // returns a promise in new browsers, so don't hand it to React
  }, []);
  return (
    <>
      <div ref={top} className={`${room.said} ${styles.result} ${r.minutes < LIMIT ? room.saidOk : room.saidBad}`} role="status">
        <b>{r.verdict}</b>
        <p>
          {r.minutes} minutes, {num(r.lost)} bookings lost.
        </p>
        {r.notes.map((n) => (
          <p key={n}>{n}</p>
        ))}
      </div>
      <div className={styles.better}>
        <h3 className={styles.sub}>{fast ? "Why this way was right" : `A faster way: ${r.best.minutes} minutes, ${num(r.best.lost)} bookings`}</h3>
        {fast ? null : (
          <ol>
            {r.best.acts.map((a) => (
              <li key={a}>{ACTS[a].label}</li>
            ))}
          </ol>
        )}
        <p>{x.why}</p>
      </div>
      <fieldset className={styles.group}>
        <legend>The next morning: which change goes into the report?</legend>
        {options.map((o, i) => (
          <button key={o.text} type="button" className={styles.act} aria-pressed={pick === i} onClick={() => setPick(i)}>
            <span>{o.text}</span>
          </button>
        ))}
      </fieldset>
      {pick === null ? null : (
        <div className={`${room.said} ${right ? room.saidOk : room.saidBad}`} role="status">
          <b>{right ? "✓ That’s the one" : "Not enough"}</b>
          <p>{options[pick].why}</p>
        </div>
      )}
      <div className={room.foot}>
        <button type="button" className={room.link} onClick={again}>
          Play this evening again
        </button>
        <a className={room.link} href={next ? `${DRILL_HREF}&i=${next}` : "#"}>
          {next ? "Next incident →" : "All challenges →"}
        </a>
      </div>
    </>
  );
}
