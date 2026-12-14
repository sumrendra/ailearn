"use client";

import { useSyncExternalStore } from "react";
import styles from "./Header.module.css";

/** The theme lives on <html data-theme> (set before paint by the root layout's script); this reads and flips it. */
function subscribe(onChange: () => void) {
  const obs = new MutationObserver(onChange);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => obs.disconnect();
}
const isDark = () => document.documentElement.dataset.theme === "dark";

/** Light by default; dark on request, remembered on this device. */
export function ThemeToggle() {
  const dark = useSyncExternalStore(subscribe, isDark, () => false);

  function toggle() {
    const next = dark ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("theme", next);
    } catch {
      /* storage unavailable: the choice lasts for this page only */
    }
  }

  return (
    <button type="button" className={styles.theme} onClick={toggle} aria-label={dark ? "Switch to light mode" : "Switch to dark mode"} title={dark ? "Light mode" : "Dark mode"}>
      <span aria-hidden="true">{dark ? "☀" : "☾"}</span>
    </button>
  );
}
