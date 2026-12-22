import { Children, Fragment, isValidElement, type ReactElement, type ReactNode } from "react";
import { Drill } from "@/components/content";
import { kids, textOf } from "@/lib/jsx-text";
import { getContent } from "./index";

export interface Question {
  q: string;
  answer: ReactNode;
}

type El = ReactElement<{ children?: ReactNode }>;
const isEl = (n: ReactNode): n is El => isValidElement(n);

/** A drill page as questions: each starts at a heading and runs to the next one, with its answer unfolded. */
function questions(body: ReactNode): Question[] {
  const nodes = Children.toArray(kids(body)).flatMap((n) => (isEl(n) && n.type === Drill ? Children.toArray(kids(Drill(n.props as unknown as Parameters<typeof Drill>[0]))) : [n]));
  const out: { q: string; nodes: ReactNode[] }[] = [];
  for (const n of nodes) {
    if (isEl(n) && n.type === "h4") out.push({ q: textOf(n).replace(/\s+/g, " ").trim(), nodes: [] });
    else if (out.length) {
      const open = isEl(n) && n.type === "details" ? Children.toArray(kids(n)).filter((k) => !(isEl(k) && k.type === "summary")) : [n];
      out[out.length - 1].nodes.push(...open);
    }
  }
  return out.map((x) => ({ q: x.q, answer: x.nodes.map((n, i) => <Fragment key={i}>{n}</Fragment>) }));
}

/** The interview questions of one topic. */
export async function getQuestions(slug: string): Promise<Question[]> {
  const drill = (await getContent(slug))?.reference.find((r) => r.id === "interview-drill");
  return drill ? questions(drill.body) : [];
}
