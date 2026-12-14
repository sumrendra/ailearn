import Link from "next/link";
import type { TopicContent } from "@/topics/types";
import styles from "./topic.module.css";

/** Reference tab: an index of sections on the side, one section shown, previous/next at the bottom. */
export function ReferenceView({ content, sectionId }: { content: TopicContent; sectionId: string }) {
  const base = `/${content.meta.slug}/reference`;
  const i = Math.max(0, content.reference.findIndex((s) => s.id === sectionId));
  const s = content.reference[i];
  const prev = content.reference[i - 1];
  const next = content.reference[i + 1];
  return (
    <div className={`wrap ${styles.ref}`}>
      <nav className={styles.toc} aria-label="Reference sections">
        <div className="eyebrow">Reference</div>
        {content.reference.map((r) => (
          <Link key={r.id} href={`${base}/${r.id}`} className={r.id === s.id ? styles.on : undefined} aria-current={r.id === s.id ? "page" : undefined}>
            {r.title}
          </Link>
        ))}
      </nav>
      <article className={styles.refBody}>
        <h1 style={{ fontSize: "clamp(26px, 3vw, 34px)", marginTop: 0 }}>{s.title}</h1>
        {s.body}
        <div className={styles.pn}>
          {prev ? <Link href={`${base}/${prev.id}`}>← {prev.title}</Link> : <span />}
          {next ? <Link href={`${base}/${next.id}`}>{next.title} →</Link> : null}
        </div>
      </article>
    </div>
  );
}
