"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { usePathname, useRouter } from "next/navigation";
import { KIND_LABEL, search, type SearchEntry } from "@/lib/search";
import styles from "./Search.module.css";

let cached: Promise<SearchEntry[]> | null = null;

function loadIndex(): Promise<SearchEntry[]> {
  cached ??= fetch("/search-index.json")
    .then((r) => {
      if (!r.ok) throw new Error(`search index: ${r.status}`);
      return r.json() as Promise<SearchEntry[]>;
    })
    .catch((e: unknown) => {
      cached = null; // try again next time it opens
      throw e;
    });
  return cached;
}

const TRY = ["consumer group", "idempotency", "circuit breaker", "readiness probe"];

/** The header's search button and its dialog. "/" or Cmd/Ctrl-K opens it from anywhere. */
export function Search() {
  const router = useRouter();
  const path = usePathname();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [index, setIndex] = useState<SearchEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);

  const open = useCallback(() => {
    const d = dialogRef.current;
    if (!d || d.open) return;
    d.showModal();
    inputRef.current?.select();
    setFailed(false);
    loadIndex().then(setIndex, () => setFailed(true));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const cmdK = (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k";
      const typing = e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable='true']");
      const slash = e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey && !typing;
      if (!cmdK && !slash) return;
      e.preventDefault();
      open();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const results = useMemo(() => (index ? search(index, q, 12, path === "/" ? "" : `/${path.split("/")[1]}`) : []), [index, q, path]);

  const go = (r: SearchEntry) => {
    dialogRef.current?.close();
    const [to, hash] = r.href.split("#");
    // On the same page only the hash changes, and the step player, labs and reference pages listen for that.
    if (to === path && hash) {
      if (window.location.hash === `#${hash}`) window.dispatchEvent(new HashChangeEvent("hashchange"));
      else window.location.hash = hash;
    } else router.push(r.href);
  };

  const onInputKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (!results.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = (at + (e.key === "ArrowDown" ? 1 : results.length - 1)) % results.length;
      setAt(next);
      document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter" && results[at]) {
      e.preventDefault();
      go(results[at]);
    }
  };

  const query = q.trim();
  return (
    <>
      <button type="button" className={styles.open} onClick={open} aria-label="Search" title="Search (/)">
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
          <circle cx="7" cy="7" r="4.5" />
          <path d="M10.5 10.5 14 14" />
        </svg>
        <kbd>/</kbd>
      </button>
      <dialog
        ref={dialogRef}
        className={styles.dialog}
        aria-label="Search AILearn"
        onClick={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
      >
        <div className={styles.box}>
          <input
            ref={inputRef}
            className={styles.input}
            type="text"
            role="combobox"
            aria-expanded={results.length > 0}
            aria-controls={listId}
            aria-activedescendant={results.length ? `${listId}-${at}` : undefined}
            aria-label="Search steps, challenges, reference and glossary"
            placeholder="Search steps, challenges, reference, glossary"
            autoComplete="off"
            spellCheck={false}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setAt(0);
            }}
            onKeyDown={onInputKey}
          />
          <ul id={listId} role="listbox" aria-label="Results" className={styles.list}>
            {results.map((r, i) => (
              <li
                key={`${r.href}-${i}`}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === at}
                className={i === at ? styles.on : undefined}
                onMouseMove={() => i !== at && setAt(i)}
                onClick={() => go(r)}
              >
                <span className={styles.title}>{r.title}</span>
                <span className={styles.meta}>
                  {r.topic} · {KIND_LABEL[r.kind]}
                </span>
                {r.text ? <span className={styles.text}>{r.text}</span> : null}
              </li>
            ))}
          </ul>
          {failed ? (
            <p className={styles.note}>Search couldn’t load. Close this and try again.</p>
          ) : query && index && !results.length ? (
            <p className={styles.note}>Nothing matches “{query}”. Try fewer words.</p>
          ) : !query ? (
            <p className={styles.note}>
              Try{" "}
              {TRY.map((t) => (
                <button key={t} type="button" onClick={() => { setQ(t); setAt(0); inputRef.current?.focus(); }}>
                  {t}
                </button>
              ))}
            </p>
          ) : null}
        </div>
      </dialog>
    </>
  );
}
