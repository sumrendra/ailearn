import type { Metadata } from "next";
import styles from "./auth.module.css";

/** Account pages exist for TCF Canada (shared accounts). They're not linked from AILearn and not indexed. */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <main className={styles.shell}>{children}</main>;
}
