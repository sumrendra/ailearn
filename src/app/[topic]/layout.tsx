import { notFound } from "next/navigation";
import { Header } from "@/components/site/Header";
import { TopicTabs } from "@/components/topic/TopicTabs";
import { TOPICS, getTopic } from "@/topics/registry";

export const dynamicParams = false;

export function generateStaticParams() {
  return TOPICS.map((t) => ({ topic: t.slug }));
}

export default async function TopicLayout({ children, params }: LayoutProps<"/[topic]">) {
  const { topic } = await params;
  const meta = getTopic(topic);
  if (!meta) notFound();
  return (
    <>
      <Header crumb={<>/ <b style={{ color: "var(--ink)", fontWeight: 500 }}>{meta.title}</b></>} nav={<TopicTabs slug={meta.slug} labName={meta.labName} />} />
      {children}
    </>
  );
}
