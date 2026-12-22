import type { Metadata } from "next";
import { LabsBoard } from "@/components/browse/LabsBoard";
import styles from "@/components/browse/browse.module.css";
import { Footer } from "@/components/site/Footer";
import { Header } from "@/components/site/Header";
import { LAB_CHALLENGES } from "@/topics/challenges";
import { KINDS } from "@/topics/kinds";
import { GROUPS, getTopic } from "@/topics/registry";

export const metadata: Metadata = {
  title: "Labs: production problems to solve",
  description: "Every lab challenge in one place, by kind of problem or by course: traffic spikes, slow services, lost messages, races, releases, wrong AI answers and security.",
  alternates: { canonical: "/labs" },
};

export default function LabsPage() {
  const courses = GROUPS.flatMap((g) => g.slugs).map((slug) => {
    const t = getTopic(slug)!;
    return { slug, name: t.short, labName: t.labName, challenges: LAB_CHALLENGES[slug].map(({ id, title }) => ({ id, title })) };
  });
  return (
    <>
      <Header />
      <main className={styles.page}>
        <h1>Labs</h1>
        <p className={styles.intro}>Real production problems, each in a live simulation. Find the cause, change something, and see if it holds.</p>
        <LabsBoard courses={courses} kinds={KINDS} />
      </main>
      <Footer />
    </>
  );
}
