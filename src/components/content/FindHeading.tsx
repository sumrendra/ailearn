"use client";

import { useEffect, useRef } from "react";

/** Search results link to a heading or glossary term as #find=<its text>: scroll to it and mark it briefly. */
export function FindHeading() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let timer = 0;
    const find = () => {
      const want = new URLSearchParams(window.location.hash.slice(1)).get("find");
      const root = ref.current?.parentElement;
      if (!want || !root) return;
      const clean = (s: string | null) => (s ?? "").replace(/\s+/g, " ").trim();
      const el = [...root.querySelectorAll<HTMLElement>("h3, h4, dt")].find((h) => clean(h.textContent) === want);
      if (!el) return;
      el.scrollIntoView({ block: "center" });
      el.dataset.found = "";
      window.clearTimeout(timer);
      timer = window.setTimeout(() => delete el.dataset.found, 2500);
    };
    find();
    window.addEventListener("hashchange", find);
    return () => {
      window.removeEventListener("hashchange", find);
      window.clearTimeout(timer);
    };
  }, []);
  return <span ref={ref} hidden />;
}
