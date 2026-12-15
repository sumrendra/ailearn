# Topic 5: "How RAG works" (retrieval-augmented generation)

> Status: building, 2026-12-15. Ranked #1 in ROADMAP §5.

**One-sentence model:** an LLM only knows what's in its prompt, so RAG finds the few passages of your data most likely to contain the answer and puts them in the prompt. Every quality problem is either the right passage not being found, or the model not using it properly.

## What interviews actually ask (research, 2026)

Interviews are production-first and failure-first:
- **Diagnose by stage:** is the gold passage retrieved (recall)? Ranked high enough? Used by the model (faithfulness)?
- **Exact identifiers:** dense search misses error codes and SKUs, so you need hybrid BM25 + vectors with fusion.
- **Ranking:** rerank the union with a cross-encoder.
- **Chunking:** answers split across chunk boundaries; tables broken mid-row.
- **Contradictions:** stale versions of a document.
- **Freshness:** incremental indexing, and deletions propagating through the index.
- **Permissions:** multi-tenant access control applied at retrieval time, not after generation.
- **Prompt injection** through retrieved documents.
- **Abstention:** refuse instead of hallucinating when nothing relevant is found.
- **Multi-hop questions:** decompose them.
- **Aggregations:** "how many…" needs SQL, not RAG.
- **Latency and cost:** a breakdown and budget per stage; semantic caching and its false hits.
- **Evaluation:** recall@k, MRR, context precision, faithfulness, answer accuracy, abstention.

Sources: aiengineeringinsider "50 RAG questions from real loops", PracHub RAG guide 2026, gitgood.dev, buildml case studies, the RECTIFY paper (arXiv 2609.16764).

## The simulation (honest about what it is)

- **Corpus.** A fictional payments company, "Fernhill Pay", with about 9 documents and 40 sections of real text:
  - refund policy v1 (stale) and v2 (current);
  - API error codes;
  - card disputes;
  - KYC limits (a table);
  - onboarding guide;
  - HR salary bands (restricted);
  - incident runbook (engineering only);
  - a community forum post carrying a prompt injection.
- **Keyword search is real:** BM25 over the actual tokens.
- **Embeddings are a toy model:** each word maps to a concept (refund ≈ reimbursement ≈ money back), and a chunk's vector is its normalised bag of concepts. Cosine similarity is real maths on those vectors.
  - So dense search finds paraphrases but treats every error code alike (exactly the real failure mode).
  - The 2-D "vector space" picture places concepts at fixed positions.
- **ANN index:** exact ranking, minus a deterministic share of true neighbours that depends on `efSearch`. That gives the recall/latency trade-off.
- **Reranker:** a cross-encoder stand-in that scores how well a chunk covers *all* the query's concepts and exact terms.
- **The "LLM" is a deterministic model of known behaviour.** The test questions carry gold facts. An answer is correct only if the gold facts are in context and the model "uses" them:
  - a long context hurts the middle positions (lost in the middle), and the large model is less sensitive;
  - with stale and current versions both present, it picks the first one unless told to prefer the newest;
  - injection text in context hijacks the answer unless guarded;
  - with no relevant passage it hallucinates, unless abstention is on and top relevance is below the threshold.
  - Free-text questions get a real extractive answer from the top chunks, with citations.
- **Latency and cost per stage** come from round, plausible numbers.

## Lab: "RAG Lab"

- **Board (modular pipeline):**
  - Indexing row (offline): Sources → Chunker → Embedder → Indexes (vector ANN + keyword).
  - Query row (online): Question → Router/Rewriter → Retriever (dense/sparse/hybrid + filters) → Reranker → Context builder → LLM → Answer, with a Semantic cache beside it.
  - Every card is clickable and shows live stats (chunks, index size, recall, p95, cost).
- **Ask:** pick one of 26 test questions, or type your own. A request animates through the stages.
- **Bottom tabs:**
  - **Trace:** each stage's output for the current question (rewritten query, dense/BM25/fused/reranked lists with scores, the assembled context, the answer, a verdict and why).
  - **Eval:** all test questions by category, pass/fail, and aggregate metrics.
  - **Vector space:** the 2-D scatter with the query and its top-k.
- **Events:** publish refund policy v3, delete a document (deletion request), run the nightly rebuild.
- **Challenges (13), each a starting config plus a goal on eval metrics under a cost/latency budget:**

| # | Challenge | Pattern |
|---|---|---|
| 1 | Error codes return the wrong page | Hybrid search for exact IDs |
| 2 | The answer is cut in half | Chunk boundaries: overlap or heading-aware |
| 3 | It's in there somewhere | Rank 8 isn't retrieved: reranker vs bigger k (cost, lost in the middle) |
| 4 | Too much context | Lost in the middle: smaller k, ordering |
| 5 | Stop making things up | Abstention threshold vs in-scope accuracy |
| 6 | Two versions of the truth | Stale documents: metadata filter, prefer newest |
| 7 | The intern can read salaries | ACL filter at retrieval |
| 8 | A poisoned document | Prompt injection: treat context as data, source allowlist |
| 9 | Two hops | Query decomposition |
| 10 | "How many…?" | Route aggregations to SQL (text-to-SQL) |
| 11 | Same question, wrong answer | Semantic-cache threshold |
| 12 | The policy changed this morning | Incremental indexing + delete propagation |
| 13 | Ship it | Every category passing under 1.2 s p95 and $X per 1,000 queries |

## Explain (about 15 steps, 3 parts)

The Explain tab uses one scene: docs → chunks → vector space → context window → answer.

1. **Why retrieval:**
   - the model only knows its prompt;
   - chunking;
   - embeddings and similarity;
   - nearest neighbours and ANN.
2. **Finding the right passages:**
   - keyword vs vector search and hybrid fusion;
   - reranking;
   - assembling the prompt with citations;
   - lost in the middle.
3. **When it goes wrong:**
   - hallucination and abstention;
   - stale versions;
   - permissions;
   - injection;
   - how to evaluate (one metric per stage).

## Work split

- **Claude:** the engine (corpus, chunkers, BM25, toy embeddings, ANN, reranker, generation model, eval harness, challenges, tests), the lab UI, and the Explain text.
- **Gemini (delegated):** the Explain scene renderer (on the engine), and the Reference + quiz.
