import Link from "next/link";
import { Header } from "@/components/site/Header";
import { TOPICS } from "@/topics/registry";

export default function NotFound() {
  return (
    <>
      <Header />
      <main className="wrap" style={{ padding: "96px 24px" }}>
        <div className="eyebrow">404</div>
        <h1>That page doesn&apos;t exist</h1>
        <p className="lede">It may have moved when AILearn was redesigned. These are the topics available now:</p>
        <div className="btn-row">
          {TOPICS.map((t) => (
            <Link key={t.slug} className="btn big" href={`/${t.slug}`}>{t.title}</Link>
          ))}
          <Link className="btn big" href="/">Home</Link>
        </div>
      </main>
    </>
  );
}
