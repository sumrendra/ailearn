"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { LabCount } from "@/components/topic/Progress";
import styles from "./Header.module.css";

export interface MenuGroup {
  title: string;
  courses: ReadonlyArray<{ slug: string; name: string; challenges: number }>;
}

/** A button that opens the list of all courses: "Courses" in the site row, the course's own name in the course row. */
export function CoursesMenu({ label, groups, current }: { label: string; groups: ReadonlyArray<MenuGroup>; current?: string }) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      if (e.target instanceof Node && !boxRef.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={boxRef} className={current ? styles.switcher : styles.courses}>
      <button ref={buttonRef} type="button" aria-expanded={open} aria-controls={panelId} aria-label={current ? `${label}: switch course` : undefined} onClick={() => setOpen(!open)}>
        <span>{label}</span>
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 3.5 5 6.5 8 3.5" />
        </svg>
      </button>
      <nav id={panelId} className={styles.panel} aria-label="All courses" hidden={!open}>
        {groups.map((g) => (
          <div key={g.title}>
            <h2>{g.title}</h2>
            <ul>
              {g.courses.map((c) => (
                <li key={c.slug}>
                  <Link href={`/${c.slug}`} aria-current={c.slug === current ? "true" : undefined} onClick={() => setOpen(false)}>
                    {c.name}
                    <LabCount slug={c.slug} total={c.challenges} />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
    </div>
  );
}
