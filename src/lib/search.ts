/** Site search: a small index built at build time (see src/app/search-index.json) and matched in the browser. */

export type SearchKind = "step" | "challenge" | "term" | "reference" | "question" | "topic";

export interface SearchEntry {
  kind: SearchKind;
  title: string;
  /** Topic short name, e.g. "Kafka". */
  topic: string;
  href: string;
  /** Extra text that is searched and shown under the title. */
  text: string;
}

export const KIND_LABEL: Record<SearchKind, string> = {
  topic: "Topic",
  step: "Step",
  challenge: "Lab challenge",
  term: "Glossary",
  reference: "Reference",
  question: "Interview question",
};

/** Lower case, no accents, and one kind of quote, dash and space, so "don't" finds "don’t". */
export function normalise(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’‘]/g, "'")
    .replace(/[\u2010-\u2015-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

const KIND_BOOST: Record<SearchKind, number> = { topic: 6, term: 4, step: 3, challenge: 3, question: 2, reference: 2 };

function score(e: SearchEntry, words: ReadonlyArray<string>, phrase: string): number {
  const title = normalise(e.title);
  const topic = normalise(e.topic);
  const text = normalise(e.text);
  let total = KIND_BOOST[e.kind];
  if (title === phrase) total += 60;
  else if (title.startsWith(phrase)) total += 25;
  else if (title.includes(phrase)) total += 12;
  for (const w of words) {
    const at = title.indexOf(w);
    if (at >= 0) total += at === 0 || title[at - 1] === " " ? 12 : 5;
    else if (topic.includes(w)) total += 5;
    else if (text.includes(w)) total += 2;
    else return 0;
  }
  return total;
}

/** Entries that contain every word of the query, best first; ties lean to the topic being read (its path, e.g. "/kafka"). */
export function search(index: ReadonlyArray<SearchEntry>, query: string, limit = 12, near = ""): SearchEntry[] {
  const phrase = normalise(query);
  if (!phrase) return [];
  const words = phrase.split(" ");
  return index
    .map((e, i) => {
      const s = score(e, words, phrase);
      return { e, i, s: s > 0 && near && e.href.startsWith(near) ? s + 8 : s };
    })
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.e);
}
