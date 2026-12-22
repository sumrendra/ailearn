"use client";

import { useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import styles from "./browse.module.css";

export interface PickerItem {
  /** Also the link: /labs#traffic opens that item. */
  id: string;
  title: string;
  count: ReactNode;
  body: ReactNode;
}

export function useHash(): string {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener("hashchange", cb);
      return () => window.removeEventListener("hashchange", cb);
    },
    () => window.location.hash.slice(1),
    () => "",
  );
}

/** Opens an item without adding a browser history entry for each look. */
export const pick = (id: string) => window.location.replace(`#${id}`);

/** A list on the left and the picked item on the right; on a phone the picked item opens under its name. */
export function Picker({ label, items }: { label: string; items: ReadonlyArray<PickerItem> }) {
  const hash = useHash();
  const active = items.find((x) => x.id === hash) ?? items[0];
  const clicked = useRef<HTMLButtonElement | null>(null);
  // on a phone, closing a long item above moves the page: keep the name that was tapped in view
  useEffect(() => {
    clicked.current?.scrollIntoView({ block: "nearest" });
    clicked.current = null;
  }, [active.id]);
  return (
    <div className={styles.picker} role="group" aria-label={label} style={{ gridTemplateRows: `repeat(${items.length}, auto) 1fr` }}>
      {items.map((x) => {
        const on = x === active;
        return [
          <button
            key={x.id}
            type="button"
            className={styles.item}
            aria-expanded={on}
            onClick={(e) => {
              clicked.current = e.currentTarget;
              pick(x.id);
            }}
          >
            {x.title}
            <small>{x.count}</small>
          </button>,
          on ? (
            <section key={`${x.id}-body`} className={styles.body} aria-label={x.title} style={{ "--rows": items.length + 1 } as React.CSSProperties}>
              {x.body}
            </section>
          ) : null,
        ];
      })}
    </div>
  );
}
