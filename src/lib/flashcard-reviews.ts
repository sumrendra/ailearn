import { prisma } from "@/lib/prisma";

export interface UserCardReview {
  nextReview: Date;
  interval: number;
  rating: number;
}

/** Latest review per card for a user, keyed by cardKey. */
export async function loadUserCardReviews(userId: string): Promise<Map<string, UserCardReview>> {
  const rows = await prisma.flashcardReview.findMany({
    where: { userId },
    orderBy: { reviewedAt: "desc" },
    select: { cardKey: true, nextReview: true, interval: true, rating: true },
  });
  const map = new Map<string, UserCardReview>();
  for (const r of rows) {
    if (!map.has(r.cardKey)) map.set(r.cardKey, { nextReview: r.nextReview, interval: r.interval, rating: r.rating });
  }
  return map;
}
