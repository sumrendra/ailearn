import Link from "next/link";
import { TopicTabs } from "@/components/topic/TopicTabs";
import { getCatalog } from "@/topics/catalog";
import type { TopicMeta } from "@/topics/registry";
import { CoursesMenu } from "./CoursesMenu";
import { Search } from "./Search";
import { SiteLinks } from "./SiteLinks";
import { ThemeToggle } from "./ThemeToggle";
import styles from "./Header.module.css";

/**
 * Site header. The first row is the same on every page: Courses, Labs, Interview, search, theme.
 * On a topic page a second row has the course's name (which switches course) and its tabs; that row
 * stays in view while the first one scrolls away. Topic pages set --top and --stick (.topicPage).
 */
export async function Header({ topic }: { topic?: TopicMeta }) {
  const groups = (await getCatalog()).map((g) => ({ title: g.title, courses: g.courses.map(({ slug, name, challenges }) => ({ slug, name, challenges })) }));
  return (
    <header className={topic ? `${styles.top} ${styles.two}` : styles.top}>
      <div className={styles.inner}>
        <Link href="/" className={styles.brand}>AILearn</Link>
        <CoursesMenu label="Courses" groups={groups} />
        <SiteLinks />
        <div className={styles.tools}>
          <Search />
          <ThemeToggle />
        </div>
      </div>
      {topic ? (
        <div className={`${styles.inner} ${styles.course}`}>
          <CoursesMenu label={topic.short} groups={groups} current={topic.slug} />
          <TopicTabs slug={topic.slug} labName={topic.labName} />
        </div>
      ) : null}
    </header>
  );
}
