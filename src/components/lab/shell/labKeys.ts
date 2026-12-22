"use client";

import { useEffect, useRef, useSyncExternalStore, type RefObject } from "react";

/** One key and what it does, for the handler and the help list alike. */
export interface LabKey {
  /** KeyboardEvent.key, lower case ("n", "?", " "). */
  key: string;
  label: string;
  /** Needs Shift: for keys that throw work away, so a stray press can't. */
  shift?: boolean;
  run: () => void;
}

/**
 * Page-wide lab shortcuts. They stay out of the way while the reader types, uses a slider or a menu,
 * or presses Space on a focused button (which presses that button, as everywhere else).
 */
export function useLabKeys(keys: ReadonlyArray<LabKey>): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const el = e.target instanceof Element ? e.target : null;
      if (el?.closest("input, textarea, select, dialog, [contenteditable='true']")) return;
      if (e.key === " " && el?.closest("button, a, summary")) return;
      const k = keys.find((x) => x.key === e.key.toLowerCase() && (!x.shift || e.shiftKey));
      if (!k) return;
      e.preventDefault();
      k.run();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [keys]);
}

/**
 * Presses the first enabled button marked with `attr` inside the lab, so a shortcut always does
 * exactly what the button on screen does.
 */
export function pressMarked(root: RefObject<HTMLElement | null>, ...attrs: string[]): void {
  for (const attr of attrs) {
    const b = root.current?.querySelector<HTMLButtonElement>(`button[${attr}]:not(:disabled)`);
    if (b) return b.click();
  }
}

/* ---------------- the panel under the board: open or closed, remembered on this device ---------------- */
const PANEL_KEY = "ailearn:lab-panel";
const panelListeners = new Set<() => void>();
let panelOpen: boolean | null = null;

function getPanel(): boolean {
  if (panelOpen === null) {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(PANEL_KEY);
    } catch {
      /* storage unavailable */
    }
    // On a short screen the board needs the room, so the panel starts closed there.
    panelOpen = saved ? saved === "open" : window.innerHeight >= 720;
  }
  return panelOpen;
}

export function togglePanel(): void {
  panelOpen = !getPanel();
  try {
    localStorage.setItem(PANEL_KEY, panelOpen ? "open" : "closed");
  } catch {
    /* storage unavailable */
  }
  panelListeners.forEach((l) => l());
}

export function usePanelOpen(): boolean {
  return useSyncExternalStore(
    (cb) => {
      panelListeners.add(cb);
      return () => panelListeners.delete(cb);
    },
    getPanel,
    () => true,
  );
}

/** Sets the board up for the challenge named in the URL (`#free&do=<id>`): on load when `onMount`, and when the hash changes. */
export function useChallengeHash(challenges: ReadonlyArray<{ id: string }>, start: (id: string) => void, onMount = true): void {
  const startRef = useRef(start);
  useEffect(() => {
    startRef.current = start;
  });
  useEffect(() => {
    const fromHash = () => {
      const id = new URLSearchParams(window.location.hash.slice(1)).get("do");
      if (id && challenges.some((c) => c.id === id)) startRef.current(id);
    };
    if (onMount) fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, [challenges, onMount]);
}
