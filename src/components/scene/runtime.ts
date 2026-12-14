"use client";

/**
 * Client-side runtime shared by every diagram and lab:
 * - a site-wide animation speed (0.5× / 0.75× / 1× / 1.5×, default 0.75×, remembered on this device)
 * - a frame loop that only runs while its element is on screen and the tab is visible
 * - theme colours read from the CSS variables, for engines' render(theme)
 */
import { useEffect, useRef, useSyncExternalStore, type RefObject } from "react";
import type { Theme } from "@/engines/types";

/* ---------------- speed ---------------- */
export const SPEEDS = [0.5, 0.75, 1, 1.5] as const;
const DEFAULT_SPEED = 0.75;
const speedListeners = new Set<() => void>();
let speed: number = DEFAULT_SPEED;
let speedLoaded = false;

function loadSpeed() {
  if (speedLoaded || typeof window === "undefined") return;
  speedLoaded = true;
  try {
    const v = Number(localStorage.getItem("speed"));
    if ((SPEEDS as readonly number[]).includes(v)) speed = v;
  } catch {
    /* storage unavailable */
  }
}

export function getSpeed(): number {
  loadSpeed();
  return speed;
}

export function cycleSpeed(): void {
  const i = SPEEDS.indexOf(getSpeed() as (typeof SPEEDS)[number]);
  speed = SPEEDS[(i + 1) % SPEEDS.length];
  try {
    localStorage.setItem("speed", String(speed));
  } catch {
    /* storage unavailable */
  }
  speedListeners.forEach((l) => l());
}

/** Current speed; re-renders when any speed button changes it. */
export function useSpeed(): number {
  return useSyncExternalStore(
    (cb) => {
      speedListeners.add(cb);
      return () => speedListeners.delete(cb);
    },
    getSpeed,
    () => DEFAULT_SPEED,
  );
}

/* ---------------- frame loop ---------------- */
/**
 * Calls onFrame(dt) every animation frame while `ref`'s element is visible, with dt in simulated
 * seconds (real time × speed, capped at 0.1 s per frame). Pass `paused` to stop advancing.
 */
export function useSimLoop(ref: RefObject<Element | null>, onFrame: (dt: number) => void, paused = false): void {
  const cb = useRef(onFrame);
  const pausedRef = useRef(paused);
  useEffect(() => {
    cb.current = onFrame;
    pausedRef.current = paused;
  });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let visible = false;
    let last = performance.now();
    let raf = 0;
    const io = new IntersectionObserver((es) => es.forEach((e) => (visible = e.isIntersecting)));
    io.observe(el);
    const tick = (now: number) => {
      const real = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (visible && !document.hidden && !pausedRef.current) cb.current(real * getSpeed());
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
    };
  }, [ref]);
}

/* ---------------- theme ---------------- */
let themeCache: { key: string; theme: Theme } | null = null;

/** Theme colours from the CSS variables. Cached per data-theme value, so it's cheap to call every frame. */
export function readTheme(): Theme {
  const key = document.documentElement.dataset.theme ?? "light";
  if (themeCache && themeCache.key === key) return themeCache.theme;
  const cs = getComputedStyle(document.documentElement);
  const v = (name: string) => cs.getPropertyValue(name).trim();
  const theme: Theme = {
    ink: v("--ink"), muted: v("--muted"), line: v("--line"), lane: v("--lane"), surface: v("--surface"),
    accent: v("--accent"), accent2: v("--accent-2"), accentSoft: v("--accent-soft"),
    warn: v("--warn"), bad: v("--bad"), ok: v("--ok"),
  };
  themeCache = { key, theme };
  return theme;
}

/** Whether the reader asked for reduced motion. */
export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
