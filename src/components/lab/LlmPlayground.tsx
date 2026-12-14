"use client";

import { useCallback, useRef, useState } from "react";
import { SceneCard } from "@/components/scene/SceneCard";
import type { AnyEngine } from "@/components/scene/scenes";
import { LlmEngine, PROMPTS, nextDist, sample, shape } from "@/engines/llm/generation";
import styles from "./LlmPlayground.module.css";

const INITIAL = { prompt: 0, temp: 0.8, topP: 1, play: false, showDist: true };

/** The LLM topic's lab: pick a prompt, turn the dials, generate token by token. */
export function LlmPlayground() {
  const engineRef = useRef<LlmEngine | null>(null);
  const [prompt, setPrompt] = useState(0);
  const [temp, setTemp] = useState(INITIAL.temp);
  const [topP, setTopP] = useState(INITIAL.topP);
  const [auto, setAuto] = useState(false);
  const [text, setText] = useState({ prompt: PROMPTS[0].toks.join(""), gen: "" });
  const [counts, setCounts] = useState<{ tok: string; n: number }[]>([]);

  const syncText = useCallback(() => {
    const e = engineRef.current;
    if (!e) return;
    const toks = e.tokens;
    setText({ prompt: toks.slice(0, e.promptLength).join(""), gen: toks.slice(e.promptLength).join("") });
  }, []);

  const onEngine = useCallback(
    (a: AnyEngine) => {
      const e = a as unknown as LlmEngine;
      engineRef.current = e;
      e.onToken = syncText;
    },
    [syncText],
  );

  function restart(next: { prompt?: number; temp?: number; topP?: number }) {
    const e = engineRef.current;
    if (!e) return;
    e.setState({ ...INITIAL, prompt: next.prompt ?? prompt, temp: next.temp ?? temp, topP: next.topP ?? topP, play: false });
    setAuto(false);
    setCounts([]);
    syncText();
  }

  function roll() {
    const e = engineRef.current;
    if (!e) return;
    const sh = shape(nextDist(e.tokens), temp, topP);
    const c: Record<string, number> = {};
    for (let i = 0; i < 100; i++) {
      const t = sample(sh, Math.random);
      c[t] = (c[t] ?? 0) + 1;
    }
    setCounts(sh.filter((d) => !d.cut).map((d) => ({ tok: d.tok, n: c[d.tok] ?? 0 })));
  }

  return (
    <div className={`wrap ${styles.page}`}>
      <div className="eyebrow">Playground</div>
      <h1 className={styles.h1}>Drive the model</h1>
      <p className="lede">
        Pick a prompt, set the dials, generate. Compare &ldquo;Capital&rdquo;, where the model is very sure, with &ldquo;Story&rdquo;, where it
        isn&rsquo;t, and see how much temperature matters in each.
      </p>
      <div className={styles.grid}>
        <div className={styles.stage}>
          <SceneCard scene="llm-generation" state={INITIAL} onEngine={onEngine} showLegend={false} />
          <div className={styles.outbox} aria-live="polite">
            {text.prompt}
            <span className={styles.gen}>{text.gen}</span>
          </div>
        </div>
        <div className={styles.controls}>
          <div>
            <div className={styles.lbl}>Prompt</div>
            <div className={styles.seg}>
              {PROMPTS.map((p, i) => (
                <button key={p.name} type="button" aria-pressed={prompt === i} onClick={() => { setPrompt(i); restart({ prompt: i }); }}>
                  {p.name}
                </button>
              ))}
            </div>
          </div>
          <label className={styles.ctl}>
            <span className={styles.lbl}>Temperature <b>{temp.toFixed(1)}</b></span>
            <input type="range" min={0} max={2} step={0.1} value={temp} onChange={(e) => { const v = Number(e.target.value); setTemp(v); engineRef.current?.configure({ temp: v }); }} />
          </label>
          <label className={styles.ctl}>
            <span className={styles.lbl}>Top-p <b>{topP.toFixed(2)}</b></span>
            <input type="range" min={0.1} max={1} step={0.05} value={topP} onChange={(e) => { const v = Number(e.target.value); setTopP(v); engineRef.current?.configure({ topP: v }); }} />
          </label>
          <div className="btn-row">
            <button type="button" className="btn primary" onClick={() => engineRef.current?.stepOnce()}>Next token</button>
            <button type="button" className="btn" aria-pressed={auto} onClick={() => { const on = !auto; setAuto(on); engineRef.current?.configure({ play: on }); }}>
              {auto ? "Stop" : "Auto"}
            </button>
            <button type="button" className="btn" onClick={() => restart({})}>Reset</button>
          </div>
          <div className={styles.panel}>
            <div className="eyebrow">Experiment</div>
            <p>Roll the dice 100 times for the <em>current</em> next token and compare the counts with the bars.</p>
            <button type="button" className="btn" onClick={roll}>Sample 100 times</button>
            {counts.length ? (
              <div className={styles.samples}>
                {counts.map((c) => (
                  <div key={c.tok}>
                    <span>{c.tok.replace(/^ /, "·")}</span>
                    <i style={{ width: `${c.n}%` }} />
                    <span>{c.n}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
          <p className="note">This playground&rsquo;s probabilities are hand-written to illustrate the mechanics. They don&rsquo;t come from a real model.</p>
        </div>
      </div>
    </div>
  );
}
