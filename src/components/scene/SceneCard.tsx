"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { SceneId, SceneState } from "@/topics/types";
import { LIGHT_THEME, SCENES, type AnyEngine, type BarItem } from "./scenes";
import { prefersReducedMotion, readTheme, useSimLoop } from "./runtime";
import { SpeedButton } from "./SpeedButton";
import styles from "./SceneCard.module.css";

const VIEWBOX: Record<SceneId, string> = {
  "kafka-flow": "0 0 720 400",
  "kafka-replication": "0 0 720 330",
  "llm-generation": "0 0 720 420",
  "system-scaling": "0 0 720 420",
  "system-edge": "0 0 720 420",
  "system-data": "0 0 720 420",
  "system-zones": "0 0 720 420",
  "k8s-cluster": "0 0 720 420",
  "rag-pipeline": "0 0 720 420",
  "payments-sequence": "0 0 720 420",
  "micro-live": "0 0 720 420",
  "micro-saga": "0 0 720 420",
  "agents-trace": "0 0 720 420",
  "spring-live": "0 0 720 420",
  "spring-story": "0 0 720 420",
  "db-lookup": "0 0 720 420",
  "db-story": "0 0 720 420",
  "db-live": "0 0 720 420",
  "kafka-group": "0 0 720 420",
  "kafka-story": "0 0 720 420",
  "threads-run": "0 0 720 420",
  prod: "0 0 720 420",
  "api-cards": "0 0 720 420",
  "api-pages": "0 0 720 420",
  "api-story": "0 0 720 420",
  "cloud-cards": "0 0 720 420",
  "cloud-story": "0 0 720 420",
  "cloud-cost": "0 0 720 420",
  "design-plan": "0 0 720 420",
  "design-cards": "0 0 720 420",
  "design-story": "0 0 720 420",
  "threads-pool": "0 0 720 420",
  "threads-story": "0 0 720 420",
  "llm-call": "0 0 720 420",
  "llm-cache": "0 0 720 420",
  "llm-limit": "0 0 720 420",
  "auth-story": "0 0 720 420",
  "auth-password": "0 0 720 420",
  "auth-token": "0 0 720 420",
  "auth-stay": "0 0 720 420",
  "llm-eval": "0 0 720 420",
  "llm-story": "0 0 720 420",
};

interface Props {
  scene: SceneId;
  /** Diagram state. When it changes (by value), the engine's setState() is called. */
  state: SceneState;
  hidden?: boolean;
  showLegend?: boolean;
  showCaption?: boolean;
  /** Receives the engine once created (labs use this to drive it directly). */
  onEngine?: (engine: AnyEngine) => void;
}

/**
 * A live diagram: mounts the scene's engine, advances it every frame while visible, and paints its SVG.
 * The first frame and caption are rendered on the server so the page has a real diagram before any JS runs.
 */
export function SceneCard({ scene, state, hidden, showLegend = true, showCaption = true, onEngine }: Props) {
  const def = SCENES[scene];
  // The engine and its first frame (server-rendered markup), created once. The loop below takes over on the client.
  const [{ engine, initial }] = useState(() => {
    const e: AnyEngine = def.create({ reducedMotion: prefersReducedMotion() });
    e.setState(state);
    // one stable object: React re-applies the first frame whenever this prop's identity changes
    return { engine: e, initial: { html: { __html: e.render(LIGHT_THEME) }, caption: e.describe(), bar: def.bar(e, state) } };
  });
  const [bar, setBar] = useState<BarItem[]>(initial.bar);
  const [caption, setCaption] = useState(initial.caption);
  const [paused, setPaused] = useState(false);
  const figRef = useRef<HTMLElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const stateRef = useRef(state);
  const lastJson = useRef(JSON.stringify(state));
  const lastText = useRef(0);
  const capId = useId();

  useEffect(() => {
    onEngine?.(engine);
  }, [engine, onEngine]);

  useEffect(() => {
    const json = JSON.stringify(state);
    stateRef.current = state;
    if (json === lastJson.current) return;
    lastJson.current = json;
    engine.setState(state);
  }, [state, engine]);

  useSimLoop(figRef, (dt) => {
    engine.update(dt);
    if (svgRef.current) svgRef.current.innerHTML = engine.render(readTheme());
    const now = performance.now();
    if (now - lastText.current > 250) {
      lastText.current = now;
      setBar(def.bar(engine, stateRef.current));
      setCaption(engine.describe());
    }
  }, paused);

  return (
    <figure ref={figRef} className={styles.card} hidden={hidden}>
      <svg
        ref={svgRef}
        viewBox={VIEWBOX[scene]}
        role="img"
        aria-labelledby={capId}
        className={styles.svg}
        onPointerDown={(e) => def.onPointer?.(engine, e.target as Element)}
        dangerouslySetInnerHTML={initial.html}
        suppressHydrationWarning
      />
      <div className={styles.bar}>
        {bar.map((b) => (
          <span key={b.label}>
            {b.label} <b className={b.tone ? styles[b.tone] : undefined}>{b.value}</b>
          </span>
        ))}
        <span className={styles.sp} />
        <SpeedButton className={styles.iconBtn} />
        <button type="button" className={styles.iconBtn} onClick={() => setPaused((p) => !p)} aria-pressed={paused}>
          {paused ? "play" : "pause"}
        </button>
      </div>
      {showLegend && def.legend ? (
        <div className={styles.legend}>
          {def.legend.map((l) => (
            <span key={l.label}>
              <i style={{ background: l.color }} />
              {l.label}
            </span>
          ))}
        </div>
      ) : null}
      <figcaption id={capId} className={showCaption ? styles.cap : styles.srOnly}>
        {caption}
      </figcaption>
    </figure>
  );
}
