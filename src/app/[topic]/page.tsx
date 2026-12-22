import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Footer } from "@/components/site/Footer";
import { getContent, stepCount } from "@/topics";
import { SITE_URL } from "@/lib/site";
import { LabCount, StartButton } from "@/components/topic/Progress";
import { LAB_CHALLENGES } from "@/topics/challenges";
import styles from "@/components/topic/topic.module.css";

type Props = PageProps<"/[topic]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const c = await getContent((await params).topic);
  if (!c) return {};
  return {
    title: { absolute: `${c.meta.title}, explained visually · AILearn` },
    description: c.meta.summary,
    alternates: { canonical: `/${c.meta.slug}` },
    openGraph: { title: `${c.meta.title}, explained visually`, description: c.meta.summary, url: `/${c.meta.slug}` },
  };
}

export default async function OverviewPage({ params }: Props) {
  const c = await getContent((await params).topic);
  if (!c) notFound();
  const { meta } = c;
  const base = `/${meta.slug}`;
  const steps = stepCount(c);
  // Step numbers are global across parts: part 2 continues where part 1 ends.
  const starts = c.parts.map((_, pi) => c.parts.slice(0, pi).reduce((n, p) => n + p.steps.length, 0));
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "LearningResource",
    name: `${meta.title}, explained visually`,
    description: meta.summary,
    url: `${SITE_URL}${base}`,
    learningResourceType: "Interactive explainer",
    educationalLevel: "Intermediate",
    timeRequired: `PT${meta.minutes}M`,
    inLanguage: "en",
    isAccessibleForFree: true,
    teaches: c.parts.flatMap((p) => p.steps.map((s) => s.title)),
  };

  return (
    <>
      <main className="wrap">
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
        <section className={styles.hero}>
          <div>
            <div className="eyebrow">Visual explainer · ≈ {meta.minutes} min</div>
            <h1>{meta.title}</h1>
            <p className={styles.promise}>{c.promise}</p>
            <div className={styles.facts}>{c.facts.map((f) => <span key={f}>{f}</span>)}</div>
            <div className="btn-row">
              <StartButton slug={meta.slug} steps={steps} />
              <Link className="btn big" href={`${base}/lab`}>Open the {meta.labName}</Link>
            </div>
          </div>
          <aside className={styles.model}>
            <div className="eyebrow">The whole idea in one sentence</div>
            <p>{meta.model}</p>
          </aside>
        </section>

        <div className={styles.map}>
          <div className={`${styles.card} ${styles.explainCard}`}>
            <Link className={styles.cardHead} href={`${base}/explain`}>
              <b>Explain</b>
              <span>{steps} steps</span>
            </Link>
            <div className={styles.parts}>
              {c.parts.map((p, pi) => (
                <div key={pi}>
                  <h2 className={styles.partTitle}>{pi + 1}. {p.title}</h2>
                  <ol start={starts[pi] + 1}>
                    {p.steps.map((s, si) => (
                      <li key={si}><Link href={`${base}/explain#${starts[pi] + si + 1}`}>{s.title}</Link></li>
                    ))}
                  </ol>
                </div>
              ))}
            </div>
          </div>
          <div className={styles.card}>
            <Link className={styles.cardHead} href={`${base}/lab`}>
              <b>{meta.labName}</b>
              <LabCount slug={meta.slug} total={LAB_CHALLENGES[meta.slug]?.length ?? 0} />
            </Link>
            <p>{c.lab.blurb}</p>
            <ul>{c.lab.items.map((i) => <li key={i}>{i}</li>)}</ul>
          </div>
          <div className={styles.card}>
            <Link className={styles.cardHead} href={`${base}/reference`}>
              <b>Reference</b>
              <span>look things up</span>
            </Link>
            <ul>
              {c.reference.map((r) => <li key={r.id}><Link href={`${base}/reference/${r.id}`}>{r.title}</Link></li>)}
            </ul>
            <Link className={`${styles.cardHead} ${styles.quizHead}`} href={`${base}/quiz`}>
              <b>Quiz</b>
              <span>{c.quiz.length} questions</span>
            </Link>
          </div>
        </div>
      </main>
      <Footer>AILearn · {c.footnote}</Footer>
    </>
  );
}
