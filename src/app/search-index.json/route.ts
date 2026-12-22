import { isValidElement, type ReactNode } from "react";
import type { SearchEntry } from "@/lib/search";
import { getContent } from "@/topics";
import { LAB_CHALLENGES } from "@/topics/challenges";
import { TOPICS } from "@/topics/registry";

/** Built once with the site: everything the search box can find. */
export const dynamic = "force-static";

const kids = (n: ReactNode): ReactNode => (isValidElement<{ children?: ReactNode }>(n) ? n.props.children : null);

function textOf(n: ReactNode): string {
  if (typeof n === "string" || typeof n === "number") return String(n);
  if (Array.isArray(n)) return n.map(textOf).join("");
  return isValidElement(n) ? textOf(kids(n)) : "";
}

const clip = (s: string) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > 160 ? `${t.slice(0, 157).trimEnd()}…` : t;
};

/** Headings (h3, h4) and glossary terms (dt + dd) in a reference page, in order. */
function headings(n: ReactNode, out: { tag: "h" | "dt"; title: string; text: string }[] = []) {
  if (Array.isArray(n)) for (const x of n) headings(x, out);
  else if (isValidElement(n)) {
    // a <Drill q="…"> draws its question as a heading
    const q = (n.props as { q?: unknown }).q;
    const title = () => textOf(n).replace(/\s+/g, " ").trim();
    if (typeof q === "string") out.push({ tag: "h", title: q, text: "" });
    else if (n.type === "h3" || n.type === "h4") out.push({ tag: "h", title: title(), text: "" });
    else if (n.type === "dt") out.push({ tag: "dt", title: title(), text: "" });
    else if (n.type === "dd" && out.length) out[out.length - 1].text = clip(textOf(n));
    else headings(kids(n), out);
  }
  return out;
}

export async function GET() {
  const index: SearchEntry[] = [];
  for (const t of TOPICS) {
    const c = await getContent(t.slug);
    if (!c) continue;
    const add = (kind: SearchEntry["kind"], title: string, href: string, text = "") => index.push({ kind, title, topic: t.short, href: `/${t.slug}${href}`, text });
    add("topic", t.title, "", t.summary);
    c.parts
      .flatMap((p) => p.steps)
      .forEach((s, i) => add("step", s.title, `/explain#${i + 1}`, s.label));
    for (const ch of LAB_CHALLENGES[t.slug] ?? []) add("challenge", ch.title, `/lab#c=${ch.id}`, clip(ch.goal));
    for (const r of c.reference) {
      add("reference", r.title, `/reference/${r.id}`, clip(r.description));
      for (const h of headings(r.body)) {
        const kind = h.tag === "dt" ? "term" : r.id.includes("interview") ? "question" : "reference";
        add(kind, h.title, `/reference/${r.id}#find=${encodeURIComponent(h.title)}`, h.text || r.title);
      }
    }
  }
  return Response.json(index);
}
