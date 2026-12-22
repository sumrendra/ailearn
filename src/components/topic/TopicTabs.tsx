"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import styles from "./TopicTabs.module.css";

/** Overview · Explain · Lab · Reference · Quiz, shown in the header's second row on every topic page. */
export function TopicTabs({ slug, labName }: { slug: string; labName: string }) {
  const path = usePathname();
  const base = `/${slug}`;
  const tabs = [
    { href: base, label: "Overview", active: path === base },
    { href: `${base}/explain`, label: "Explain", active: path.startsWith(`${base}/explain`) },
    { href: `${base}/lab`, label: labName, short: "Lab", active: path.startsWith(`${base}/lab`) },
    { href: `${base}/reference`, label: "Reference", active: path.startsWith(`${base}/reference`) },
    { href: `${base}/quiz`, label: "Quiz", active: path.startsWith(`${base}/quiz`) },
  ];
  return (
    <nav className={styles.tabs} aria-label="Topic sections">
      {tabs.map((t) => (
        <Link key={t.href} href={t.href} aria-current={t.active ? "page" : undefined} className={t.active ? styles.on : undefined}>
          {"short" in t ? (
            <>
              <span className={styles.long}>{t.label}</span>
              <span className={styles.short}>{t.short}</span>
            </>
          ) : (
            t.label
          )}
        </Link>
      ))}
    </nav>
  );
}
