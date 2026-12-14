import { notFound, redirect } from "next/navigation";
import { getContent } from "@/topics";

/** /<topic>/reference opens the first section. */
export default async function ReferenceIndex({ params }: PageProps<"/[topic]/reference">) {
  const { topic } = await params;
  const c = await getContent(topic);
  if (!c || !c.reference.length) notFound();
  redirect(`/${topic}/reference/${c.reference[0].id}`);
}
