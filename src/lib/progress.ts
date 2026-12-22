"use client";

/**
 * Progress saved on this device only (localStorage, no account): the last Explain step you opened and
 * the lab challenges you won, per topic. Every reader stays in sync, also across browser tabs.
 */
import { useEffect, useMemo, useSyncExternalStore } from "react";

export interface TopicProgress {
  /** Last Explain step opened, counted from 1. */
  step?: number;
  /** Ids of the lab challenges won. */
  wins?: string[];
}
type Progress = Record<string, TopicProgress>;

const KEY = "ailearn:progress:v1";
const EMPTY: Progress = {};
const NONE: TopicProgress = {};
const listeners = new Set<() => void>();
let cache: Progress | null = null;

/** Accepts only the shape above: anything else in storage (old, edited or corrupt) is dropped. */
export function parseProgress(raw: string | null): Progress {
  if (!raw) return {};
  try {
    const data: unknown = JSON.parse(raw);
    if (typeof data !== "object" || data === null || Array.isArray(data)) return {};
    const out: Progress = {};
    for (const [slug, v] of Object.entries(data)) {
      if (typeof v !== "object" || v === null) continue;
      const { step, wins } = v as { step?: unknown; wins?: unknown };
      const t: TopicProgress = {};
      if (typeof step === "number" && Number.isInteger(step) && step >= 1) t.step = step;
      if (Array.isArray(wins)) t.wins = wins.filter((w): w is string => typeof w === "string");
      out[slug] = t;
    }
    return out;
  } catch {
    return {};
  }
}

function read(): Progress {
  if (cache) return cache;
  try {
    cache = parseProgress(localStorage.getItem(KEY));
  } catch {
    cache = {};
  }
  return cache;
}

function write(next: Progress): void {
  cache = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable: progress lasts until the page closes */
  }
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key !== KEY && e.key !== null) return;
    cache = null;
    cb();
  };
  listeners.add(cb);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}

export function saveStep(slug: string, step: number): void {
  const p = read();
  if (p[slug]?.step === step) return;
  write({ ...p, [slug]: { ...p[slug], step } });
}

export function saveWins(slug: string, ids: ReadonlyArray<string>): void {
  const p = read();
  const had = p[slug]?.wins ?? [];
  const fresh = ids.filter((id) => !had.includes(id));
  if (fresh.length) write({ ...p, [slug]: { ...p[slug], wins: [...had, ...fresh] } });
}

export function clearProgress(): void {
  write({});
}

export function useProgress(): Progress {
  return useSyncExternalStore(subscribe, read, () => EMPTY);
}

export function useTopicProgress(slug: string): TopicProgress {
  return useProgress()[slug] ?? NONE;
}

const NO_WINS: ReadonlyArray<string> = [];
/** The lab challenges solved on this device. */
export function useWins(slug: string): ReadonlyArray<string> {
  return useTopicProgress(slug).wins ?? NO_WINS;
}

/** The challenges won in this visit plus those saved on this device; saves new wins as they happen. */
export function useSavedWins(slug: string, completed: ReadonlyArray<string>): ReadonlyArray<string> {
  const saved = useTopicProgress(slug).wins;
  useEffect(() => {
    if (completed.length) saveWins(slug, completed);
  }, [slug, completed]);
  return useMemo(() => [...new Set([...(saved ?? []), ...completed])], [saved, completed]);
}
