"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { CHALLENGES, ORDERS, codeOf, diagnose, orderOf, report, tryAll, type Proof } from "@/engines/threads/lab";
import { SCENARIOS, scenario, startCfg, type Cfg } from "@/engines/threads/programs";
import { replay, rng, show, type Choice, type Status, type ThreadView } from "@/engines/threads/vm";
import { useSimLoop } from "@/components/scene/runtime";
import { useSavedWins } from "@/lib/progress";
import { CodePanel } from "./shell/CodePanel";
import { BoardWithHead, DiagnosisBox, HowToUse } from "./shell/Diagnosis";
import { ActiveChallengeCard, LabFrame, LabSidebar } from "./shell/LabChrome";
import { useChallengeHash, type LabKey } from "./shell/labKeys";
import pipe from "./shell/pipeline-lab.module.css";
import shell from "./shell/lab.module.css";
import styles from "./ThreadsLab.module.css";
import { ThreadsInspector } from "./ThreadsInspector";

const TOPIC = "java-concurrency";
/** Seconds between two steps while it plays, at speed 1×. */
const BEAT = 0.6;
const STATUS: Record<Status, string> = { ready: "can go", idle: "idle", blocked: "blocked", waiting: "waiting", sleeping: "asleep", done: "finished", failed: "exception" };
const PLAY = ["Stop", "Play"] as const;
const isRun = (c: Choice): c is { t: number; pick?: number } => !("flush" in c) && !("refresh" in c);

interface Board {
  id: string;
  cfg: Cfg;
  /** The order so far, and what came after it before you went back. */
  order: Choice[];
  at: number;
  /** Which numbered order this is; null once you chose a step yourself. */
  seed: number | null;
}
const fresh = (id: string, cfg: Cfg = startCfg(scenario(id))): Board => ({ id, cfg, order: [], at: 0, seed: null });

export function ThreadsLab() {
  const [b, setB] = useState<Board>(() => fresh("count"));
  const [playing, setPlaying] = useState(false);
  const [proof, setProof] = useState<Proof | null>(null);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [challenge, setChallenge] = useState<string | null>(null);
  const [hint, setHint] = useState(false);
  const [won, setWon] = useState<string[]>([]);
  const rootRef = useRef<HTMLDivElement>(null);
  const beat = useRef(0);
  const dice = useRef(rng(1));

  const s = scenario(b.id);
  const program = useMemo(() => scenario(b.id).build(b.cfg), [b.id, b.cfg]);
  const m = useMemo(() => replay(program, b.order.slice(0, b.at)), [program, b.order, b.at]);
  const r = report(b.id, b.cfg);
  const d = diagnose(b.id, b.cfg);
  const code = useMemo(() => codeOf(scenario(b.id), b.cfg), [b.id, b.cfg]);
  const threads = m.view();
  const over = m.done;
  const bad = over ? m.result() : null;
  const options = over ? [] : m.options();
  const stuck = threads.filter((t) => t.status === "blocked" || t.status === "waiting").length;
  useSavedWins(TOPIC, won);

  /* ---------------- moving through an order ---------------- */
  const go = useCallback((at: number) => setB((x) => ({ ...x, at: Math.max(0, Math.min(x.order.length, at)) })), []);
  const choose = useCallback((c: Choice) => {
    setPlaying(false);
    setB((x) => ({ ...x, order: [...x.order.slice(0, x.at), c], at: x.at + 1, seed: null }));
  }, []);
  /** Shows a whole order from its start. */
  const load = (order: Choice[], seed: number | null, play = true) => {
    setB((x) => ({ ...x, order, at: 0, seed }));
    beat.current = 0;
    setPlaying(play);
  };
  const showBad = () => {
    const wrong = r.orders.flatMap((o, i) => (o ? [i + 1] : []));
    if (!wrong.length) return;
    const next = b.seed === null || !r.orders[b.seed - 1] ? (d.seed ?? wrong[0]) : (wrong.find((n) => n > b.seed!) ?? wrong[0]);
    load(orderOf(b.id, b.cfg, next), next);
  };
  const random = () => {
    const seed = 1 + Math.floor(dice.current() * ORDERS);
    load(orderOf(b.id, b.cfg, seed), seed);
  };
  const togglePlay = () => {
    if (!playing && over) go(0);
    beat.current = 0;
    setPlaying((p) => !p);
  };
  useSimLoop(
    rootRef,
    (dt) => {
      beat.current += dt;
      if (beat.current < BEAT) return;
      beat.current = 0;
      if (b.at < b.order.length) return go(b.at + 1);
      if (over) return setPlaying(false);
      // nothing recorded any more: the scheduler decides
      const c = options[Math.floor(dice.current() * options.length)];
      setB((x) => ({ ...x, order: [...x.order, c], at: x.at + 1, seed: null }));
    },
    !playing,
  );

  /* ---------------- changing the class ---------------- */
  const start = (next: Board) => {
    setB(next);
    setPlaying(false);
    setProof(null);
    setFocusKey(null);
  };
  const setting = (key: string, value: string) => {
    const cfg = { ...b.cfg, [key]: value };
    start(fresh(b.id, cfg));
    if (challenge && report(b.id, cfg).broken === 0) setWon((w) => (w.includes(challenge) ? w : [...w, challenge]));
  };
  const startChallenge = (id: string) => {
    setChallenge(id);
    setHint(false);
    start(fresh(id));
  };
  useChallengeHash(CHALLENGES, startChallenge);

  const at = CHALLENGES.findIndex((c) => c.id === challenge);
  const next = at >= 0 ? CHALLENGES[at + 1] : undefined;

  const keys: LabKey[] = [
    { key: "arrowleft", label: "One step back", run: () => go(b.at - 1) },
    { key: "arrowright", label: "One step on", run: () => (b.at < b.order.length ? go(b.at + 1) : options.length ? choose(options[0]) : undefined) },
    ...threads.map((t, i) => ({
      key: String(i + 1),
      label: `Let ${t.name} take a step`,
      run: () => {
        const c = options.find((o) => isRun(o) && o.t === i);
        if (c) choose(c);
      },
    })),
  ];

  return (
    <LabFrame
      rootRef={rootRef}
      title="Threads Lab"
      paused={!playing}
      onTogglePause={togglePlay}
      onReset={() => start(fresh(b.id, challenge ? undefined : b.cfg))}
      playLabels={PLAY}
      nextLabel="Show an order that goes wrong"
      moreKeys={keys}
      extraTools={
        challenge ? null : (
          <select className={pipe.select} aria-label="Which class" value={b.id} onChange={(e) => start(fresh(e.target.value))}>
            {SCENARIOS.map((x) => (
              <option key={x.id} value={x.id}>
                {x.title}
              </option>
            ))}
          </select>
        )
      }
      board={
        <BoardWithHead
          head={<DiagnosisBox d={d} fixLabel={d.fix?.replace(/\.$/, "")} onFix={d.key ? () => setFocusKey(d.key) : undefined} />}
        >
          <div className={`${shell.labBoard} ${styles.board}`}>
            <div className={styles.kpis}>
              <Kpi label="Wrong orders" value={`${r.broken} of ${ORDERS}`} tone={r.broken ? "bad" : "ok"} />
              <Kpi label={proof && !proof.complete ? "Wrong, of 5,000 tried" : "Wrong, of all there are"} value={proof ? (proof.complete ? `${num(proof.broken)} of ${num(proof.orders)}` : num(proof.broken)) : "not tried"} tone={proof ? (proof.broken ? "bad" : "ok") : undefined} />
              <Kpi label="Steps in this order" value={String(b.at)} />
              <Kpi label="Threads stuck now" value={`${stuck} of ${threads.length}`} tone={over && stuck ? "bad" : undefined} />
              <Kpi label="This order" value={over ? (bad ? "wrong" : "right") : "not over"} tone={over ? (bad ? "bad" : "ok") : undefined} />
            </div>

            <div className={styles.orderBar}>
              <button type="button" className="btn" data-lab-next="" disabled={!r.broken} onClick={showBad}>
                Show an order that goes wrong
              </button>
              <button type="button" className="btn" onClick={random}>
                Random order
              </button>
              <button type="button" className="btn" onClick={() => setProof(tryAll(b.id, b.cfg))}>
                Try every order
              </button>
              <span className={styles.scrub}>
                <button type="button" className={shell.iconBtn} aria-label="One step back" disabled={!b.at} onClick={() => go(b.at - 1)}>
                  ‹
                </button>
                <input type="range" min={0} max={Math.max(1, b.order.length)} value={b.at} disabled={!b.order.length} aria-label="Step in this order" onChange={(e) => { setPlaying(false); go(Number(e.target.value)); }} />
                <button type="button" className={shell.iconBtn} aria-label="One step on" disabled={b.at >= b.order.length} onClick={() => go(b.at + 1)}>
                  ›
                </button>
              </span>
            </div>
            {proof ? <ProofLine proof={proof} onShow={() => proof.example && load(proof.example, null)} /> : null}

            <h3 className={styles.who}>{over ? "This order is over" : "Who goes next? You decide"}</h3>
            <div className={styles.threads}>
              {threads.map((t, i) => (
                <ThreadCard key={t.name} i={i} t={t} names={threads.map((x) => x.name)} options={options.filter((c) => c.t === i)} onChoose={choose} />
              ))}
            </div>
            {over ? (
              <p className={`${styles.end} ${bad ? styles.endBad : styles.endOk}`} role="status">
                <b>{bad ? "Wrong." : "Right."}</b> {bad ? bad.text : "In this order everything is as it should be."}
              </p>
            ) : null}

            <div className={styles.main}>
              <CodePanel
                gutter
                rows={code.map((l) => {
                  const here = l.id ? threads.flatMap((t, i) => (t.line === l.id ? [i] : [])) : [];
                  return { text: l.text, changed: l.changed, active: here.length > 0, marks: here.map((i) => <Badge key={i} i={i} name={threads[i].name} status={threads[i].status} />) };
                })}
              />
              <Shared m={m} />
            </div>
          </div>
        </BoardWithHead>
      }
      logs={[]}
      bottomName="steps"
      bottomHeight={124}
      bottom={
        <div className={shell.labLog}>
          <div className="eyebrow">What happened{b.seed ? ` · order ${b.seed}` : ""} · newest first</div>
          {m.trace.length ? null : <div className={shell.labLogItem}>Nothing yet. Let a thread take a step, or press Play.</div>}
          {m.trace
            .map((x, i) => (
              <div key={i} className={`${shell.labLogItem}${x.kind === "fail" ? ` ${shell.bad}` : x.who === null ? ` ${shell.warn}` : ""}`}>
                <time>{String(i + 1).padStart(3, " ")}</time>
                {x.who === null ? "Memory" : threads[x.who].name}: {x.text}
              </div>
            ))
            .reverse()}
        </div>
      }
      sidebar={
        <LabSidebar
          activeChallenge={
            challenge ? (
              <ActiveChallengeCard
                challenge={{ ...CHALLENGES[at], instant: true, won: r.broken === 0, hold: 0, failMsg: null }}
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
              <ThreadsInspector scenario={s} cfg={b.cfg} focusKey={focusKey} onSet={setting} />
              <div className={styles.how}>
                <HowToUse
                  steps={[
                    <>Press <b>Show an order that goes wrong</b>, and watch which thread does what.</>,
                    <>Press <b>Reset</b> and do it yourself: you decide which thread takes the next step.</>,
                    <>Change the class above, then <b>Try every order</b> to see if it holds.</>,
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

const num = (n: number) => n.toLocaleString("en-US");

function Kpi({ label, value, tone }: { label: string; value: string; tone?: "ok" | "bad" }) {
  return (
    <div className={pipe.kpi}>
      <span>{label}</span>
      <b className={tone === "bad" ? styles.bad : tone === "ok" ? styles.ok : ""}>{value}</b>
    </div>
  );
}

function Badge({ i, name, status }: { i: number; name?: string; status?: Status }) {
  const off = status && status !== "ready";
  return (
    <span className={`${styles.badge}${off ? ` ${styles.badgeOff}` : ""}`} title={name} aria-label={name}>
      {i + 1}
    </span>
  );
}

/** What all threads share: the fields, the locks and who has them, the permits. */
function Shared({ m }: { m: ReturnType<typeof replay> }) {
  const locks = m.lockTable();
  const permits = m.permits();
  return (
    <div className={styles.shared}>
      <h3>Shared by all threads</h3>
      <dl>
        {m.memory().map((v) => (
          <div key={v.name}>
            <dt>{v.name}</dt>
            <dd className={v.bad ? styles.bad : ""}>{v.value}</dd>
          </div>
        ))}
        {permits.map((p) => (
          <div key={p.name}>
            <dt>permit “{p.name}”</dt>
            <dd>{p.n}</dd>
          </div>
        ))}
        {locks.map((l) => (
          <div key={l.name}>
            <dt>🔒 {l.name}</dt>
            <dd>held by {l.owner}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function ThreadCard({ i, t, names, options, onChoose }: { i: number; t: ThreadView; names: readonly string[]; options: readonly Choice[]; onChoose: (c: Choice) => void }) {
  const runs = options.filter(isRun);
  const locals = Object.entries(t.locals);
  const tone = t.status === "blocked" || t.status === "waiting" ? styles.off : t.status === "failed" ? styles.bad : "";
  return (
    <section className={styles.thread} aria-label={t.name}>
      <header>
        <Badge i={i} />
        <b>{t.name}</b>
        <span className={tone}>{STATUS[t.status]}</span>
      </header>
      {t.why ? <p>{t.why}</p> : null}
      {locals.length ? (
        <p className={styles.locals}>
          {locals.map(([k, v]) => (
            <code key={k}>
              {k} = {show(v)}
            </code>
          ))}
        </p>
      ) : null}
      {t.stale.map((x) => {
        const c = options.find((o) => ("flush" in o && o.flush === x.v) || ("refresh" in o && o.refresh === x.v));
        return (
          <p key={x.v} className={styles.stale}>
            {x.mine ? (
              <>
                wrote <code>{x.v} = {show(x.value)}</code>, but the others can’t see it yet
              </>
            ) : (
              <>
                still sees the old <code>{x.v} = {show(x.value)}</code>
              </>
            )}
            {c ? (
              <button type="button" className={shell.iconBtn} onClick={() => onChoose(c)}>
                {x.mine ? "Let it arrive" : "Look again"}
              </button>
            ) : null}
          </p>
        );
      })}
      <div className={styles.steps}>
        {runs.length ? (
          runs.map((c, k) => (
            <button key={k} type="button" className="btn" onClick={() => onChoose(c)}>
              {c.pick === undefined ? "Step" : `Step, wakes ${names[c.pick]}`}
            </button>
          ))
        ) : (
          <button type="button" className="btn" disabled>
            Step
          </button>
        )}
      </div>
    </section>
  );
}

function ProofLine({ proof, onShow }: { proof: Proof; onShow: () => void }) {
  return (
    <p className={styles.proof} role="status">
      {proof.complete ? (
        <>
          There are <b>{num(proof.orders)}</b> possible orders of these steps. {proof.broken ? <>{num(proof.broken)} of them go wrong.</> : <>All of them end well, so for this small example it’s proven.</>}
        </>
      ) : (
        <>
          Too many orders to try them all, so these are <b>{num(proof.orders)}</b> random ones. {proof.broken ? <>{num(proof.broken)} of them go wrong.</> : <>None goes wrong. That’s a good sign, not a proof.</>}
        </>
      )}
      {proof.example ? (
        <button type="button" className={shell.iconBtn} onClick={onShow}>
          Show one
        </button>
      ) : null}
    </p>
  );
}
