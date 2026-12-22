"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import styles from "./Header.module.css";

const LINKS = [
  { href: "/labs", label: "Labs" },
  { href: "/interview-prep", label: "Interview" },
];

/** The fixed links of the site row. Keep this list short: new courses go into the Courses menu. */
export function SiteLinks() {
  const path = usePathname();
  return LINKS.map((l) => (
    <Link key={l.href} href={l.href} className={styles.link} aria-current={path === l.href ? "page" : undefined}>
      {l.label}
    </Link>
  ));
}
