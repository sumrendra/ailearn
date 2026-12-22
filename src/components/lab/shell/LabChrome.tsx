"use client";

import { memo, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { SpeedButton } from "@/components/scene/SpeedButton";
import { useSavedWins } from "@/lib/progress";
import { pressMarked, togglePanel, useLabKeys, usePanelOpen, type LabKey } from "./labKeys";
import type { LabChallengeStatus, LogEntry } from "./store";
import shell from "./lab.module.css";

export type SideTab = "inspect" | "challenges";

/**
 * The page frame every lab shares: a toolbar (title, add buttons, speed, pause, reset), the board
 * area with the event log under it, and the sidebar on the right (stacked under on narrow screens).
 */
export function LabFrame({
  rootRef,
  title,
  addButtons,
  extraTools,
  paused,
  onTogglePause,
  onReset,
  board,
  logs,
  logTitle = "Event log · newest first",
  bottom,
  bottomHeight,
  bottomName = "log",
  sidebar,
  onChallenges,
  hasNext = true,
}: {
  rootRef: RefObject<HTMLDivElement | null>;
  title: string;
  addButtons: ReactNode;
  extraTools?: ReactNode;
  paused: boolean;
  onTogglePause: () => void;
  onReset: () => void;
  board: ReactNode;
  logs: LogEntry[];
  logTitle?: string;
  /** Replaces the event log under the board (e.g. a tabbed log + terminal). */
  bottom?: ReactNode;
  /** Height of the area under the board, px (default 168). */
  bottomHeight?: number;
  /** What the area under the board is called on its show/hide button, e.g. "trace". */
  bottomName?: string;
  sidebar: ReactNode;
  /** Opens the challenge list (the C key). */
  onChallenges: () => void;
  /** The lab has a "Next incident" button, so N does something outside a won challenge too. */
  hasNext?: boolean;
}) {
  const open = usePanelOpen();
  const panelId = useId();
  const [help, setHelp] = useState(false);
  // The handlers change on every render; the key list only needs the current ones when a key is pressed.
  const keys = useMemo<LabKey[]>(
    () => [
      { key: " ", label: paused ? "Resume" : "Pause", run: onTogglePause },
      { key: "f", label: "Do what the box above the board suggests", run: () => pressMarked(rootRef, "data-lab-fix") },
      { key: "n", label: hasNext ? "Next incident, or next challenge once you win" : "Next challenge, once you win", run: () => pressMarked(rootRef, "data-next-challenge", "data-lab-next") },
      { key: "c", label: "Open the challenge list", run: onChallenges },
      { key: "l", label: `Show or hide the ${bottomName}`, run: togglePanel },
      { key: "r", shift: true, label: "Reset, or restart the challenge", run: onReset },
      { key: "?", label: "Show these shortcuts", run: () => setHelp((h) => !h) },
      { key: "escape", label: "", run: () => setHelp(false) },
    ],
    [paused, onTogglePause, rootRef, hasNext, onChallenges, bottomName, onReset],
  );
  useLabKeys(keys);
  return (
    <div
      className={`${shell.lab}${open ? "" : ` ${shell.panelClosed}`}`}
      ref={rootRef}
      style={bottomHeight ? ({ "--lab-bottom": `${bottomHeight}px` } as CSSProperties) : undefined}
    >
      <div className={shell.labBar}>
        <span className={shell.title}>{title}</span>
        {addButtons}
        <span className={shell.sp} />
        {extraTools}
        <SpeedButton className={shell.iconBtn} />
        <button type="button" className="btn" onClick={onTogglePause}>
          {paused ? "Resume" : "Pause"}
        </button>
        <button type="button" className="btn" onClick={onReset}>
          Reset
        </button>
        <span className={shell.keysWrap}>
          <button type="button" className={shell.iconBtn} aria-expanded={help} aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)" onClick={() => setHelp((h) => !h)}>
            ?
          </button>
          {help ? <KeyHelp keys={keys} /> : null}
        </span>
      </div>
      <div className={shell.labMain}>
        <div className={shell.labStage}>
          {board}
          <div className={shell.panel}>
            <button type="button" className={shell.panelToggle} aria-expanded={open} aria-controls={panelId} onClick={togglePanel}>
              {open ? "Hide" : "Show"} {bottomName} <span aria-hidden="true">{open ? "▾" : "▴"}</span>
            </button>
            <div id={panelId} className={shell.panelBody} hidden={!open}>
              {bottom ?? <EventLog logs={logs} title={logTitle} />}
            </div>
          </div>
        </div>
        {sidebar}
      </div>
    </div>
  );
}

function KeyHelp({ keys }: { keys: ReadonlyArray<LabKey> }) {
  return (
    <div className={shell.keysPop} role="region" aria-label="Keyboard shortcuts">
      <dl>
        {keys.map((k) =>
          k.label ? (
            <div key={k.key}>
              <dt>
                <kbd>{k.key === " " ? "Space" : `${k.shift ? "Shift " : ""}${k.key.toUpperCase()}`}</kbd>
              </dt>
              <dd>{k.label}</dd>
            </div>
          ) : null,
        )}
      </dl>
    </div>
  );
}

export const EventLog = memo(function EventLog({ logs, title }: { logs: LogEntry[]; title: string }) {
  return (
    <div className={shell.labLog}>
      <div className="eyebrow">{title}</div>
      {logs.map((ev) => {
        const levelCls =
          ev.level === "warn" ? shell.warn : ev.level === "bad" ? shell.bad : ev.level === "ok" ? shell.ok : "";
        return (
          <div key={ev.id} className={`${shell.labLogItem}${levelCls ? ` ${levelCls}` : ""}`}>
            <time>{`${ev.t.toFixed(1).padStart(5, " ")}s`}</time>
            {ev.msg}
          </div>
        );
      })}
    </div>
  );
});

/** Sidebar with the active challenge card on top and two tabs: Inspector and Challenges. */
export function LabSidebar({
  activeChallenge,
  sideTab,
  onChangeTab,
  inspector,
  challenges,
}: {
  activeChallenge: ReactNode;
  sideTab: SideTab;
  onChangeTab: (tab: SideTab) => void;
  inspector: ReactNode;
  challenges: ReactNode;
}) {
  const inspectTabId = useId();
  const challengesTabId = useId();
  const inspectBtnRef = useRef<HTMLButtonElement>(null);
  const challengesBtnRef = useRef<HTMLButtonElement>(null);

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, current: SideTab) => {
    let next: SideTab | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      next = current === "inspect" ? "challenges" : "inspect";
    } else if (e.key === "Home") {
      next = "inspect";
    } else if (e.key === "End") {
      next = "challenges";
    }
    if (!next) return;
    e.preventDefault();
    onChangeTab(next);
    (next === "inspect" ? inspectBtnRef.current : challengesBtnRef.current)?.focus();
  };

  return (
    <aside className={shell.labSide}>
      {activeChallenge}
      <div className={shell.sideTabs} role="tablist" aria-label="Lab sidebar">
        <button
          ref={inspectBtnRef}
          id={inspectTabId}
          type="button"
          role="tab"
          aria-selected={sideTab === "inspect"}
          tabIndex={sideTab === "inspect" ? 0 : -1}
          onClick={() => onChangeTab("inspect")}
          onKeyDown={(e) => handleTabKeyDown(e, "inspect")}
        >
          Inspector
        </button>
        <button
          ref={challengesBtnRef}
          id={challengesTabId}
          type="button"
          role="tab"
          aria-selected={sideTab === "challenges"}
          tabIndex={sideTab === "challenges" ? 0 : -1}
          onClick={() => onChangeTab("challenges")}
          onKeyDown={(e) => handleTabKeyDown(e, "challenges")}
        >
          Challenges
        </button>
      </div>
      <div
        className={shell.sidePanel}
        role="tabpanel"
        aria-labelledby={inspectTabId}
        hidden={sideTab !== "inspect"}
      >
        <div className={shell.sideBody}>{inspector}</div>
      </div>
      <div
        className={shell.sidePanel}
        role="tabpanel"
        aria-labelledby={challengesTabId}
        hidden={sideTab !== "challenges"}
      >
        <div className={shell.sideBody}>{challenges}</div>
      </div>
    </aside>
  );
}

/** The card shown above the sidebar tabs while a challenge runs. */
export function ActiveChallengeCard({
  challenge: c,
  showHint,
  onToggleHint,
  onRestart,
  onClose,
  checks,
  onNext,
}: {
  challenge: LabChallengeStatus | null;
  showHint: boolean;
  onToggleHint: () => void;
  onRestart: () => void;
  onClose: () => void;
  /** Optional per-goal progress (instant challenges). */
  checks?: ReadonlyArray<{ label: string; ok: boolean }>;
  /** Shown once the challenge is won. */
  onNext?: () => void;
}) {
  if (!c) return null;
  const holdS = c.holdS ?? 5;
  const msg = c.won ? c.win : (c.failMsg ?? "");
  const holdTxt = !c.won && !c.failMsg && c.hold > 0 ? `Holding… ${c.hold.toFixed(1)}s of ${holdS}` : "";
  const pct = c.won ? 100 : Math.min(100, (c.hold / holdS) * 100);

  return (
    <div className={`${shell.activeChal}${c.won ? ` ${shell.won}` : ""}`}>
      <b>
        {c.won ? "✓ " : ""}
        {c.title}
      </b>
      <div className={shell.msg}>{c.goal}</div>
      {checks?.length ? (
        <ul className={shell.checks}>
          {checks.map((x) => (
            <li key={x.label} className={x.ok ? shell.checkOk : ""}>
              <span aria-hidden="true">{x.ok ? "✓" : "○"}</span> {x.label}
              <span className={shell.srOnly}>{x.ok ? " (done)" : " (not yet)"}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {!c.instant ? (
        <div className={shell.meter}>
          <i style={{ width: `${pct}%` }} />
        </div>
      ) : null}
      {holdTxt ? (
        <div className={shell.msg} style={{ marginTop: 4 }}>
          {holdTxt}
        </div>
      ) : null}
      {msg ? (
        <div
          className={shell.msg}
          style={{ marginTop: 6, ...(c.failMsg && !c.won ? { color: "var(--bad)" } : {}) }}
        >
          {msg}
        </div>
      ) : null}
      <div className="btn-row" style={{ marginTop: 8 }}>
        {c.won && onNext ? (
          <button type="button" className="btn primary" data-next-challenge="" onClick={onNext}>
            Next challenge ›
          </button>
        ) : null}
        {!c.won ? (
          <button type="button" className={shell.iconBtn} onClick={onToggleHint}>
            {showHint ? "Hide hint" : "Hint"}
          </button>
        ) : null}
        <button type="button" className={shell.iconBtn} onClick={onRestart}>
          Restart
        </button>
        <button type="button" className={shell.iconBtn} onClick={onClose}>
          Close
        </button>
      </div>
      {showHint && !c.won ? (
        <div className={shell.msg} style={{ marginTop: 6 }}>
          {c.hint}
        </div>
      ) : null}
    </div>
  );
}

/** The Challenges tab: every challenge with Start/Restart and a done mark. */
export function ChallengeList({
  topic,
  challenges,
  completed,
  currentId,
  onStart,
}: {
  /** Topic slug: wins saved on this device are ticked too. */
  topic: string;
  challenges: ReadonlyArray<{ id: string; title: string; goal: string; group?: string }>;
  completed: ReadonlyArray<string>;
  currentId: string | null;
  onStart: (id: string) => void;
}) {
  const done = new Set(useSavedWins(topic, completed));
  return (
    <>
      <p className="note" style={{ marginTop: 0 }}>
        Each challenge loads a setup with a goal. The lab checks your solution as it runs.
      </p>
      {challenges.map((c, i) => (
        <div key={c.id}>
        {c.group && c.group !== challenges[i - 1]?.group ? <h4>{c.group}</h4> : null}
        <div className={shell.chal}>
          <h5>
            {c.title}
            <span>{done.has(c.id) ? "✓ done" : ""}</span>
          </h5>
          <p>{c.goal}</p>
          <button type="button" className="btn" onClick={() => onStart(c.id)}>
            {currentId === c.id ? "Restart" : "Start"}
          </button>
        </div>
        </div>
      ))}
    </>
  );
}

/** Segmented control (e.g. acks 0 | 1 | all). */
export function SegControl<T extends string | number>({
  options,
  value,
  onChange,
  label,
  format,
}: {
  options: ReadonlyArray<T>;
  value: T;
  onChange: (next: T) => void;
  label: string;
  format?: (v: T) => string;
}) {
  return (
    <div className={shell.seg} role="group" aria-label={label}>
      {options.map((opt) => (
        <button
          key={String(opt)}
          type="button"
          aria-pressed={String(opt) === String(value)}
          onClick={() => onChange(opt)}
        >
          {format ? format(opt) : String(opt)}
        </button>
      ))}
    </div>
  );
}

/** The header's challenge counter: how many are won, and a way into the list. */
export function ChallengesButton({ topic, completed, total, onOpen }: { topic: string; completed: ReadonlyArray<string>; total: number; onOpen: () => void }) {
  const done = useSavedWins(topic, completed).length;
  return (
    <button type="button" className="btn" onClick={onOpen}>
      Challenges ({done}/{total})
    </button>
  );
}
