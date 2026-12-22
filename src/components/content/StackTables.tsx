"use client";

import { useEffect, useRef } from "react";

/**
 * On a phone, a table with three or more columns is too narrow to read. This labels every cell with
 * its column heading (data-label), so CSS can show each row as a small stacked block instead.
 * Without JavaScript the table simply stays a table.
 */
export function StackTables() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const root = ref.current?.parentElement;
    if (!root) return;
    for (const table of root.querySelectorAll("table")) {
      const heads = [...table.querySelectorAll("thead th")].map((th) => th.textContent?.trim() ?? "");
      if (heads.length < 3) continue;
      table.dataset.stack = "";
      for (const row of table.querySelectorAll("tbody tr")) {
        [...row.children].forEach((cell, i) => {
          if (heads[i]) (cell as HTMLElement).dataset.label = heads[i];
        });
      }
    }
  }, []);
  return <span ref={ref} hidden />;
}
