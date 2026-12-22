import Link from "next/link";
import { Header } from "@/components/site/Header";
import { Footer } from "@/components/site/Footer";
import { TOPIC_ART } from "@/components/home/topic-art";
import { CardProgress, ProgressNote } from "@/components/topic/Progress";
import { getContent, stepCount } from "@/topics";
import { LAB_CHALLENGES } from "@/topics/challenges";
import { TOPICS } from "@/topics/registry";
import styles from "./page.module.css";

export default async function Home() {
  const steps = Object.fromEntries(await Promise.all(TOPICS.map(async (t) => {
    const c = await getContent(t.slug);
    return [t.slug, c ? stepCount(c) : 0] as const;
  })));
  return (
    <>
      <Header
        crumb="Visual explainers"
        nav={TOPICS.map((t) => (
          <Link key={t.slug} href={`/${t.slug}`}>{t.short}</Link>
        ))}
      />
      <main className="wrap">
        <section className={styles.hero}>
          <div className="eyebrow">AILearn</div>
          <h1>Understand it once, properly.</h1>
          <p className={styles.promise}>
            Concise explainers for engineers. Each topic is one page: a step-by-step explainer around a live diagram,
            a lab to experiment in, and a reference to come back to.
          </p>
        </section>

        <div className={styles.topics}>
          {TOPICS.map((t) => (
            <Link key={t.slug} href={`/${t.slug}`} className={styles.topic}>
              <div className={styles.art}>
                <svg viewBox="0 0 400 170" aria-hidden="true" dangerouslySetInnerHTML={{ __html: TOPIC_ART[t.slug] ?? "" }} />
              </div>
              <div className={styles.body}>
                <div className="eyebrow">
                  {t.area} · {t.diagrams} diagram{t.diagrams > 1 ? "s" : ""}
                </div>
                <h2>{t.title}</h2>
                <p>{t.summary}</p>
                <span className="note">≈ {t.minutes} min · {steps[t.slug]} steps · {LAB_CHALLENGES[t.slug]?.length ?? 0} lab challenges</span>
                <CardProgress slug={t.slug} steps={steps[t.slug]} challenges={LAB_CHALLENGES[t.slug]?.length ?? 0} />
              </div>
            </Link>
          ))}
        </div>
        <ProgressNote />
      </main>
      <Footer />
    </>
  );
}
