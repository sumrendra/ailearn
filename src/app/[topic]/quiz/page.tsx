import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Quiz } from "@/components/player/Quiz";
import { Footer } from "@/components/site/Footer";
import { getContent } from "@/topics";
import styles from "@/components/topic/topic.module.css";

type Props = PageProps<"/[topic]/quiz">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const c = await getContent((await params).topic);
  if (!c) return {};
  return {
    title: `${c.meta.short} quiz`,
    description: `${c.quiz.length} scenario questions on ${c.meta.short}, each option explained.`,
    alternates: { canonical: `/${c.meta.slug}/quiz` },
  };
}

export default async function QuizPage({ params }: Props) {
  const c = await getContent((await params).topic);
  if (!c) notFound();
  return (
    <>
      <main className={`wrap ${styles.quiz}`}>
        <div className="eyebrow">Quiz</div>
        <h1 style={{ fontSize: "clamp(26px, 3vw, 34px)" }}>{c.quiz.length} situations</h1>
        <p className="lede">None of these are word for word from the explainer. Every answer explains every option.</p>
        <Quiz questions={c.quiz} />
      </main>
      <Footer>AILearn · {c.footnote}</Footer>
    </>
  );
}
