import Link from "next/link";
import type { ReactNode } from "react";
import { ThemeToggle } from "./ThemeToggle";
import styles from "./Header.module.css";

/**
 * Site header. `crumb` and `nav` let topic pages show their title and tabs (Phase 2);
 * the home page passes topic links.
 */
export function Header({ crumb, nav }: { crumb?: ReactNode; nav?: ReactNode }) {
  return (
    <header className={styles.top}>
      <div className={styles.inner}>
        <Link href="/" className={styles.brand}>AILearn</Link>
        {crumb ? <span className={styles.crumb}>{crumb}</span> : null}
        <div className={styles.nav}>{nav}</div>
        <ThemeToggle />
      </div>
    </header>
  );
}
