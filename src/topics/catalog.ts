import { getContent, stepCount } from "./index";
import { LAB_CHALLENGES } from "./challenges";
import { GROUPS, getTopic } from "./registry";

export interface Course {
  slug: string;
  name: string;
  summary: string;
  minutes: number;
  steps: number;
  challenges: number;
}
export interface CourseGroup {
  title: string;
  courses: Course[];
}

let cached: Promise<CourseGroup[]> | null = null;

/** The course list behind the menu and the home page. Server-side only: it reads every topic's content. */
export function getCatalog(): Promise<CourseGroup[]> {
  cached ??= Promise.all(
    GROUPS.map(async (g) => ({
      title: g.title,
      courses: await Promise.all(
        g.slugs.map(async (slug) => {
          const [t, c] = [getTopic(slug)!, await getContent(slug)];
          return { slug, name: t.short, summary: t.summary, minutes: t.minutes, steps: c ? stepCount(c) : 0, challenges: LAB_CHALLENGES[slug]?.length ?? 0 };
        }),
      ),
    })),
  );
  return cached;
}
