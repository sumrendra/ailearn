import type { Metadata } from "next";
import Link from "next/link";
import { AskMe } from "@/components/browse/AskMe";
import { Picker } from "@/components/browse/Picker";
import styles from "@/components/browse/browse.module.css";
import { Footer } from "@/components/site/Footer";
import { Header } from "@/components/site/Header";
import { getQuestions } from "@/topics/drills";
import { GROUPS, getTopic } from "@/topics/registry";

export const metadata: Metadata = {
  title: "Interview questions for backend and AI engineers",
  description: "The questions senior backend and AI interviews ask most, from every course: what each one tests, a 30-second answer, a follow-up and a lab to practise it in.",
  alternates: { canonical: "/interview-prep" },
};

export default async function InterviewPage() {
  const drills = await Promise.all(GROUPS.flatMap((g) => g.slugs).map(async (slug) => ({ slug, name: getTopic(slug)!.short, questions: await getQuestions(slug) })));
  return (
    <>
      <Header />
      <main className={styles.page}>
        <h1>Interview questions</h1>
        <p className={styles.intro}>
          The ones asked most, from every course. Answer out loud first, then open the answer. For a design round, read{" "}
          <Link href="/system-design/reference/interview-method">how to run the interview</Link>.
        </p>
        <AskMe questions={drills.flatMap((d) => d.questions.map((x) => ({ q: x.q, course: d.name, answer: x.answer })))} />
        <Picker
          label="Courses"
          items={drills.map((d) => ({
            id: d.slug,
            title: d.name,
            count: d.questions.length,
            body: (
              <ul className={styles.rows}>
                {d.questions.map((x) => (
                  <li key={x.q}>
                    <details>
                      <summary>{x.q}</summary>
                      <div className={styles.answer}>{x.answer}</div>
                    </details>
                  </li>
                ))}
              </ul>
            ),
          }))}
        />
      </main>
      <Footer />
    </>
  );
}
