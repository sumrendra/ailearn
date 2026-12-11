import { NextRequest } from "next/server";
import { auth } from "@/auth";
import { getAllFlashcards, getFlashcardsForLesson, getLessonBySlug } from "@/lib/content";
import { loadUserCardReviews } from "@/lib/flashcard-reviews";

export const dynamic = "force-dynamic";

function sortByDue(
  cards: ReturnType<typeof getAllFlashcards>,
  reviews: Map<string, { nextReview: Date }>,
) {
  const now = Date.now();
  return [...cards].sort((a, b) => {
    const ra = reviews.get(a.key);
    const rb = reviews.get(b.key);
    const dueA = !ra || ra.nextReview.getTime() <= now;
    const dueB = !rb || rb.nextReview.getTime() <= now;
    if (dueA !== dueB) return dueA ? -1 : 1;
    return a.key.localeCompare(b.key);
  });
}

export async function GET(req: NextRequest) {
  const lessonSlug = req.nextUrl.searchParams.get("lesson");
  let cards = lessonSlug ? getFlashcardsForLesson(lessonSlug) : getAllFlashcards().slice(0, 50);

  const session = await auth();
  let reviews = new Map<string, { nextReview: Date; interval: number; rating: number }>();
  if (session?.user?.id) {
    reviews = await loadUserCardReviews(session.user.id);
    if (lessonSlug) cards = sortByDue(cards, reviews);
  }

  const limit = lessonSlug ? 400 : 50;
  const result = cards.slice(0, limit).map((c) => {
    const lesson = getLessonBySlug(c.lessonSlug);
    const rev = reviews.get(c.key);
    return {
      id: c.key,
      front: c.front,
      back: c.back,
      tags: c.tags,
      lessonTitle: lesson?.title ?? null,
      lessonSlug: c.lessonSlug,
      nextReview: rev?.nextReview.toISOString() ?? null,
      due: rev ? rev.nextReview.getTime() <= Date.now() : true,
    };
  });

  return new Response(JSON.stringify({ cards: result }), {
    headers: { "Content-Type": "application/json" },
  });
}
