import Link from "next/link";
import { Header } from "@/components/site/Header";

export default function NotFound() {
  return (
    <>
      <Header />
      <main className="wrap" style={{ padding: "96px 24px" }}>
        <div className="eyebrow">404</div>
        <h1>That page doesn&apos;t exist</h1>
        <p className="lede">It may have moved. Try one of these, or search with the button at the top.</p>
        <div className="btn-row">
          <Link className="btn big" href="/">All courses</Link>
          <Link className="btn big" href="/labs">Labs</Link>
          <Link className="btn big" href="/interview-prep">Interview questions</Link>
        </div>
      </main>
    </>
  );
}
