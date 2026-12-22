import Link from "next/link";
import { Header } from "@/components/site/Header";
import { Footer } from "@/components/site/Footer";
import { TOPIC_ART } from "@/components/home/topic-art";
import { CardProgress, ContinueCard, ProgressNote } from "@/components/topic/Progress";
import { getCatalog } from "@/topics/catalog";
import styles from "./page.module.css";

/** Where a new reader begins: the map that the other courses fill in. */
const START = "system-design";

export default async function Home() {
  const groups = await getCatalog();
  return (
    <>
      <Header />
      <main className={styles.page}>
        <section className={styles.hero}>
          <h1>Understand it once, properly.</h1>
          <p>Each course is a step-by-step explainer around a live diagram, a lab with real problems, and a reference to come back to.</p>
        </section>

        <ContinueCard courses={groups.flatMap((g) => g.courses)} start={START} />

        {groups.map((g) => (
          <section key={g.title} className={styles.group}>
            <h2>{g.title}</h2>
            <ul>
              {g.courses.map((c) => (
                <li key={c.slug}>
                  <Link href={`/${c.slug}`} className={styles.course}>
                    <svg className={styles.art} viewBox="0 0 400 170" aria-hidden="true" dangerouslySetInnerHTML={{ __html: TOPIC_ART[c.slug] ?? "" }} />
                    <span className={styles.text}>
                      <b>{c.name}</b>
                      <span>{c.summary}</span>
                    </span>
                    <span className={styles.meta}>
                      <span>≈ {c.minutes} min · {c.challenges} challenges</span>
                      <CardProgress slug={c.slug} steps={c.steps} challenges={c.challenges} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <ProgressNote />
      </main>
      <Footer />
    </>
  );
}
