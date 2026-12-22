import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";
import { TOPICS } from "@/topics/registry";
import { getContent } from "@/topics";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const entries: MetadataRoute.Sitemap = [
    { url: SITE_URL, changeFrequency: "monthly", priority: 1 },
    { url: `${SITE_URL}/labs`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/interview-prep`, changeFrequency: "monthly", priority: 0.8 },
  ];
  for (const t of TOPICS) {
    const c = await getContent(t.slug);
    const base = `${SITE_URL}/${t.slug}`;
    entries.push(
      { url: base, changeFrequency: "monthly", priority: 0.9 },
      { url: `${base}/explain`, changeFrequency: "monthly", priority: 0.8 },
      { url: `${base}/lab`, changeFrequency: "monthly", priority: 0.6 },
      { url: `${base}/quiz`, changeFrequency: "monthly", priority: 0.5 },
      ...(c?.reference ?? []).map((r) => ({ url: `${base}/reference/${r.id}`, changeFrequency: "monthly" as const, priority: 0.7 })),
    );
  }
  return entries;
}
