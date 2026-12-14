import Link from "next/link";
import { Header } from "@/components/site/Header";
import { Footer } from "@/components/site/Footer";
import { TOPIC_ART } from "@/components/home/topic-art";
import { TOPICS } from "@/topics/registry";
import styles from "./page.module.css";

export default function Home() {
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
                <span className="note">≈ {t.minutes} min · explainer · {t.labName.toLowerCase()} · reference · quiz</span>
              </div>
            </Link>
          ))}
        </div>
      </main>
      <Footer />
    </>
  );
}
