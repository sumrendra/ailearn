"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useProgress } from "@/lib/progress";
import { Picker, pick, useHash } from "./Picker";
import styles from "./browse.module.css";

export interface LabCourse {
  slug: string;
  name: string;
  labName: string;
  challenges: ReadonlyArray<{ id: string; title: string }>;
}
export interface LabKind {
  id: string;
  title: string;
  note: string;
  items: Readonly<Record<string, readonly string[]>>;
}
interface Row {
  href: string;
  title: string;
  course: string;
  solved: boolean;
}

const count = (rows: ReadonlyArray<Row>) => {
  const done = rows.filter((r) => r.solved).length;
  return done ? `${done} of ${rows.length} solved` : `${rows.length}`;
};

function Rows({ rows, showCourse }: { rows: ReadonlyArray<Row>; showCourse?: boolean }) {
  return (
    <ul className={styles.rows}>
      {rows.map((r) => (
        <li key={r.href}>
          <Link href={r.href}>
            <i className={r.solved ? styles.solved : undefined} role="img" aria-label={r.solved ? "Solved" : "Not solved yet"}>{r.solved ? "✓" : ""}</i>
            {r.title}
            {showCourse ? <small>{r.course}</small> : null}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Every lab challenge in one place, by kind of problem or by course, with what's solved on this device. */
export function LabsBoard({ courses, kinds }: { courses: ReadonlyArray<LabCourse>; kinds: ReadonlyArray<LabKind> }) {
  const progress = useProgress();
  const router = useRouter();
  const hash = useHash();
  const byCourse = courses.some((c) => c.slug === hash);

  const rowsOf = (c: LabCourse, ids?: readonly string[]): Row[] =>
    c.challenges
      .filter((x) => !ids || ids.includes(x.id))
      .map((x) => ({ href: `/${c.slug}/lab#c=${x.id}`, title: x.title, course: c.name, solved: progress[c.slug]?.wins?.includes(x.id) ?? false }));
  const all = courses.flatMap((c) => rowsOf(c));
  const open = all.filter((r) => !r.solved);
  const done = all.length - open.length;

  const surprise = () => {
    const from = open.length ? open : all;
    router.push(from[Math.floor(Math.random() * from.length)].href);
  };

  return (
    <>
      <div className={styles.lead}>
        <p>
          <b>{done ? `${done} of ${all.length} solved` : `${all.length} problems to solve`}</b>
          <span>In an interview nobody tells you the topic first. Practise that with a random one.</span>
        </p>
        <button type="button" className="btn primary big" onClick={surprise}>Give me a problem →</button>
      </div>

      <div className={styles.views} role="group" aria-label="Sort the problems">
        <button type="button" aria-pressed={!byCourse} onClick={() => pick(kinds[0].id)}>By kind of problem</button>
        <button type="button" aria-pressed={byCourse} onClick={() => pick(courses[0].slug)}>By course</button>
      </div>

      {byCourse ? (
        <Picker
          key="course"
          label="Courses"
          items={courses.map((c) => ({
            id: c.slug,
            title: c.name,
            count: count(rowsOf(c)),
            body: (
              <>
                <p className={styles.note}>
                  To try things without a problem, <Link href={`/${c.slug}/lab#free`}>open the full {c.labName}</Link>.
                </p>
                <Rows rows={rowsOf(c)} />
              </>
            ),
          }))}
        />
      ) : (
        <Picker
          key="kind"
          label="Kinds of problem"
          items={kinds.map((k) => {
            const rows = courses.flatMap((c) => (k.items[c.slug] ? rowsOf(c, k.items[c.slug]) : []));
            return {
              id: k.id,
              title: k.title,
              count: count(rows),
              body: (
                <>
                  <p className={styles.note}>{k.note}</p>
                  <Rows rows={rows} showCourse />
                </>
              ),
            };
          })}
        />
      )}
    </>
  );
}
