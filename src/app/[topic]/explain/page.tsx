import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StepPlayer } from "@/components/player/StepPlayer";
import { getContent, stepCount } from "@/topics";

type Props = PageProps<"/[topic]/explain">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const c = await getContent((await params).topic);
  if (!c) return {};
  return {
    title: `${c.meta.short} explained step by step`,
    description: `${stepCount(c)} short steps with a live diagram: ${c.parts.map((p) => p.title.toLowerCase()).join(", ")}. ${c.meta.summary}`,
    alternates: { canonical: `/${c.meta.slug}/explain` },
  };
}

export default async function ExplainPage({ params }: Props) {
  const c = await getContent((await params).topic);
  if (!c) notFound();
  return (
    <main>
      <h1 className="srOnlyTitle">{c.meta.title}: explained step by step</h1>
      <StepPlayer topic={c.meta.slug} parts={c.parts} finishHref={`/${c.meta.slug}/lab`} finishLabel={`Open the ${c.meta.labName}`} />
    </main>
  );
}
