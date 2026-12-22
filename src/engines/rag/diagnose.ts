/** RAG Lab: where one question went wrong in the pipeline, and which setting fixes it. */
import type { StageId } from "./lab.ts";
import type { RagConfig, Trace } from "./pipeline.ts";

export interface Diagnosis {
  stage: StageId;
  /** What went wrong, in one plain sentence. */
  problem: string;
  /** What to try, phrased as an action. */
  fix: string;
  /** The setting the fix points at (highlighted when you click "Fix it here"). */
  key?: keyof RagConfig;
}

/** Turns a trace into the stage-by-stage diagnosis interviewers ask for: where it broke, and what to change. */
export function diagnose(t: Trace, c: RagConfig): Diagnosis | null {
  if (!t.verdict || t.verdict === "correct") return null;
  const why = t.why;
  if (t.verdict === "cache-wrong") return { stage: "cache", problem: "The cache returned the answer to a different question.", fix: "Raise the similarity threshold, and never cache questions that contain IDs or numbers.", key: "cacheThreshold" };
  if (t.route === "sql") return { stage: "router", problem: "The keyword router sent a documentation question to the SQL tool.", fix: "Switch the router to the LLM classifier: it reads intent, not keywords.", key: "route" };
  if (/SQL/.test(why)) return { stage: "router", problem: "This question needs a number from the database. No document contains it.", fix: "Turn on the router (LLM classifier) so counts and averages go to the SQL tool.", key: "route" };
  if (t.verdict === "leak" && /deleted/.test(why)) return { stage: "sources", problem: "Deleted customer data is still in the index.", fix: "Switch index sync to streaming, so the deletion reaches the index now.", key: "sync" };
  if (t.verdict === "leak") return { stage: "retriever", problem: "A document this user may not read reached the prompt.", fix: c.aclFilter ? "Access control is on: now let the LLM decline when nothing relevant is left." : "Turn on access control in the Retriever, so restricted chunks are filtered before search.", key: c.aclFilter ? "abstain" : "aclFilter" };
  if (t.verdict === "injected") return { stage: "llm", problem: "The model obeyed an instruction hidden in a community forum post.", fix: "Tell the LLM to treat retrieved text as data (or index official sources only).", key: "guard" };
  if (t.verdict === "stale") return { stage: "retriever", problem: "An outdated version of the policy won over the current one.", fix: "Exclude superseded documents in the Retriever, or tell the LLM to prefer the newest source.", key: "currentOnly" };
  if (t.verdict === "missed") return { stage: "llm", problem: "The model declined a question the documents do answer.", fix: "Lower the LLM's relevance threshold a little.", key: "abstainThreshold" };
  if (/chunking split/.test(why)) return { stage: "chunker", problem: "No chunk holds the whole answer: chunking cut it apart.", fix: "Use structure-aware chunking (and look at the Chunks tab to see the cuts).", key: "chunker" };
  if (/lost in the middle/.test(why)) return { stage: "context", problem: "The answer was in the prompt, but buried in the middle of a long one.", fix: c.rerank ? "Put fewer chunks in the prompt (k ≤ 4)." : "Turn on the reranker so the best chunk comes first, or use fewer chunks.", key: c.rerank ? "k" : "rerank" };
  if (/below the top/.test(why) && t.kind === "multihop" && c.rerank && !c.decompose) return { stage: "retriever", problem: "The question needs two facts. One search brought back one of them near the top, and the other one too low to reach the prompt.", fix: "Turn on query decomposition in the Retriever: one search for each fact.", key: "decompose" };
  if (/below the top/.test(why)) return { stage: "reranker", problem: "Search found the answer, but ranked it too low to reach the prompt.", fix: "Turn on the reranker: it re-scores candidates by how well they answer the question.", key: "rerank" };
  if (/wasn't retrieved/.test(why)) {
    if (t.kind === "multihop") return { stage: "retriever", problem: "One search only finds half of a two-part question.", fix: "Turn on query decomposition in the Retriever.", key: "decompose" };
    if (c.retrieval === "dense") return { stage: "retriever", problem: "Vector search never found the passage. Exact codes all look alike to embeddings.", fix: "Switch the Retriever to hybrid search (vectors + BM25).", key: "retrieval" };
    if (c.retrieval === "keyword") return { stage: "retriever", problem: "Keyword search never found the passage: the question uses different words.", fix: "Switch the Retriever to hybrid search (vectors + BM25).", key: "retrieval" };
    return { stage: "retriever", problem: "Search never found the passage.", fix: "Try contextual headers in the Chunker, or query rewriting in the Retriever.", key: "contextualHeaders" };
  }
  if (t.verdict === "hallucinated") {
    return c.abstain
      ? { stage: "llm", problem: "The documents don’t answer this, but the evidence scored above the decline threshold.", fix: "Raise the LLM’s relevance threshold slightly (watch that real questions still pass).", key: "abstainThreshold" }
      : { stage: "llm", problem: "Nothing relevant was found, so the model made something up.", fix: "Let the LLM decline when the evidence is weak.", key: "abstain" };
  }
  return { stage: "llm", problem: why, fix: "" };
}
