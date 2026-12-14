import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Footer } from "@/components/site/Footer";
import { ReferenceView } from "@/components/topic/ReferenceView";
import { getContent } from "@/topics";

type Props = PageProps<"/[topic]/reference/[section]">;

export const dynamicParams = false;

export async function generateStaticParams({ params }: { params: { topic: string } }) {
  const c = await getContent(params.topic);
  return c ? c.reference.map((r) => ({ section: r.id })) : [];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { topic, section } = await params;
  const c = await getContent(topic);
  const s = c?.reference.find((r) => r.id === section);
  if (!c || !s) return {};
  return {
    title: `${s.title}: ${c.meta.short} reference`,
    description: s.description,
    alternates: { canonical: `/${topic}/reference/${section}` },
  };
}

export default async function ReferenceSectionPage({ params }: Props) {
  const { topic, section } = await params;
  const c = await getContent(topic);
  if (!c || !c.reference.some((r) => r.id === section)) notFound();
  return (
    <>
      <main>
        <ReferenceView content={c} sectionId={section} />
      </main>
      <Footer>AILearn · {c.footnote}</Footer>
    </>
  );
}
