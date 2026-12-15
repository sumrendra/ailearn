# Notes: RAG Reference & Quiz (`src/topics/rag/reference.tsx`)

## What was built

- Created [`src/topics/rag/reference.tsx`](../../src/topics/rag/reference.tsx) as a server module (no `"use client"`), exporting:
  - `reference: RefSection[]` — 11 sections in exact requested order, each wrapped in `<Prose>` with a one-sentence search `description` (`<= 155` chars):
    1. `pipeline` — `"The RAG pipeline, stage by stage"` (`278` words; description `150` chars; all 5 offline + 8 online stages in one table; links to `/rag/lab`)
    2. `chunking` — `"Chunking"` (`305` words; description `148` chars; 4 strategies table, size/overlap, tables/code, parent-child, contextual headers, 3-step guide; links to `/rag/lab`)
    3. `retrieval` — `"Dense, sparse and hybrid retrieval"` (`287` words; description `146` chars; dense vs BM25, RRF formula with `k ≈ 60`, pre- vs post-filtering, HNSW/IVF/quantization table; links to `/rag/lab`)
    4. `reranking` — `"Reranking and context assembly"` (`251` words; description `149` chars; bi-encoder vs cross-encoder, retrieve-many-rerank-few, chunk count, lost in the middle, deduplication, compression, token budgets, citations; links to `/rag/lab`)
    5. `failures` — `"Failure modes and fixes"` (`390` words; description `134` chars; 12 symptom rows + 4-step debugging order; links to `/rag/lab`)
    6. `security` — `"Permissions, deletion and injection"` (`273` words; description `153` chars; retrieval ACLs, per-tenant vs shared index, revocations/deletes/caches, prompt injection layers, PII; links to `/rag/lab` and `/llm-internals`)
    7. `freshness` — `"Freshness and indexing at scale"` (`250` words; description `140` chars; batch vs CDC, versioning/current flags, dual-index embedding migrations, worked vector memory example, sharding; links to `/rag/lab`)
    8. `evaluation` — `"Evaluating RAG"` (`244` words; description `141` chars; retrieval/generation/system metrics table, golden set, LLM-as-judge biases, offline vs online evals, CI regression gates; links to `/rag/lab`)
    9. `latency-cost` — `"Latency and cost"` (`267` words; description `140` chars; labelled illustrative latency breakdown table + 8 levers; links to `/rag/lab` and `/llm-internals`)
    10. `beyond` — `"Beyond basic RAG"` (`250` words; description `149` chars; query rewriting & HyDE, multi-query & decomposition, routing, agentic RAG, single-paragraph GraphRAG, long-context & fine-tuning vs RAG; links to `/rag/lab`)
    11. `glossary` — `"Glossary"` (`602` words; description `153` chars; all 40 requested `<dt>`/`<dd>` terms)
  - `quiz: QuizQuestion[]` — 8 scenario questions (`Hybrid search`, `Diagnostics`, `Context budget`, `Permissions`, `Freshness`, `Routing`, `Caching`, `Injection`), 3 options each (`24` total), every option with a `why` explanation and exactly one `right: true`.

## Decisions

- **Format and tone:** Followed [`src/topics/kubernetes/reference.tsx`](../../src/topics/kubernetes/reference.tsx) and [`src/topics/system-design/reference.tsx`](../../src/topics/system-design/reference.tsx), favouring scannable tables and concise lists so sections 1–4 and 6–10 stay comfortably within the `~400`-word budget (`244–305` words) and `failures` stays compact (`390` words).
- **Lab and cross-topic links:** Linked sections 1–10 to `/rag/lab` (`RAG Lab`) aligned with the 13 challenges in [`docs/RAG-TOPIC.md`](../RAG-TOPIC.md), and cross-linked `/llm-internals` (`LLM internals`) on shared token-stream prompt injection (`security`) and autoregressive decode latency (`latency-cost`).
- **JSX whitespace and typography:** Used typographic apostrophes (`’`) and quotes (`“...”`) instead of `&apos;`/`&quot;` and placed explicit `{" "}` around all inline elements (`<code>`, `<strong>`, `<em>`, `<Link>`). Checked rendered markup via `react-dom/server` `renderToStaticMarkup` (`0` inline tag spacing collisions).
- **Spelling consistency:** Used British prose spelling (`normalisation`, `normalised`, `neighbours`, `serialise`, `behaviour`, `maths`, `unauthorised`, `parameterised`) matching existing topics, while preserving standard technical terms from `BRIEF.md` (`quantization`, `deduplication`, `allowlist`).
- **Plain string quiz questions:** Stored `QuizQuestion.question` as plain strings (matching `kubernetes`, `system-design`, and `kafka`) because `Quiz.tsx` wraps each question directly in `.qq`.
- **Single-table subheaders in `pipeline`:** Used `<th colSpan={5}>` rows for `Offline (indexing)` and `Online (per query)` inside a single `<table>` so phase separation stays clear within 5 columns.

## Numbers and claims that are illustrative or less certain

- **Chunk and pool sizing rules of thumb:** Typical sizes (`200–400` / `500–1,000` tokens, `10–20%` and `10–15%` overlap, `150–250` child / `800–1,500` parent tokens, `50–100` retrieved candidates, `3–8` reranked chunks kept, `~100–300` golden set queries, `20–40` reranked candidates vs `200`) are practical production starting points, not universal optima; optimal values depend on document density, embedding context limits, and query complexity.
- **RRF constant (`k ≈ 60`):** Standard literature default (Cormack et al., 2009); some production setups tune `k` or add per-retriever weights when dense and sparse quality differ sharply.
- **ANN index and quantization trade-offs (`4–32×` RAM reduction):** `float32` (`4 bytes/dim`) → `int8` (`1 byte/dim`, `4×`) → `binary` (`1 bit/dim`, `32×`) reflects raw vector compression; product quantization (PQ) ratios depend on subquantizer count (`m`) and codebook bit-width, and actual recall/latency depends heavily on dataset distribution and `efSearch`/`nprobe` tuning.
- **Worked vector memory math (`10,000,000 × 768 × 4 bytes ≈ 30.7 GB`):** Raw float32 size (`30.72 × 10⁹` bytes decimal, `~28.6 GiB` binary) is exact. The `1.3–2×` total RAM multiplier for HNSW graph links, metadata payloads, BM25 structures, and replicas is an illustrative ballpark—pure graph pointer overhead on 768d float32 (`M=16`) can be smaller (~10–20%) while storing full chunk text, rich payloads, or multiple replicas pushes total memory much higher. `float16` halves raw vectors (`~15.4 GB`, written `~15 GB`) and `int8` quarters them (`~7.68 GB`, written `~7.7 GB`).
- **Per-stage latency example (`~20 / ~15 / ~10 / ~60 / ~250 / ~700 ms`; `~345 ms` TTFT, `~1.05 s` total; `~20–40 ms` semantic cache):** Labelled explicitly in `<Callout>` as illustrative example numbers assuming parallel ANN + BM25 and a short streamed answer. Real latency varies dramatically by cloud region, embedding API vs self-hosted GPU, model size, prompt length, output length, and load.
- **Long-context threshold (`~100K tokens`):** Heuristic boundary for keeping a working set directly in prompt (with prefix caching) vs indexing for RAG; larger 1M+ token windows exist, though cost, TTFT, and needle-in-haystack attention degradation still favour RAG for large or fast-changing corpora.
- **Live route rendering:** Because `src/topics/rag/content.tsx`, `src/topics/registry.ts`, and `src/topics/index.ts` are outside this brief’s scope and untouched, live Next.js rendering and narrow-screen table wrapping under `/rag/reference/*` and `/rag/quiz` could not be checked in a browser.

## Checks

Ran after the final edit to [`src/topics/rag/reference.tsx`](../../src/topics/rag/reference.tsx):

- `npx next typegen && npx tsc --noEmit` — passed (`exit code 0`, `✓ Types generated successfully`, `0` TypeScript errors).
- `npx eslint src/topics/rag` — passed (`exit code 0`, `0` errors, `0` warnings).
- Node markup & content verification (`typescript.transpileModule` + `react-dom/server` `renderToStaticMarkup`) — verified all 11 sections in order, `134–153` char descriptions (`<= 155`), `244–305` words in sections 1–4 and 6–10, `390` words in `failures`, `602` words and all `40` requested `<dt>` terms in `glossary`, `0` inline tag spacing collisions, and all `8` quiz questions (`3` options each, `1` `right: true`, all `why` explanations non-empty).
- Removed generated `.next` and `next-env.d.ts` afterwards so only [`src/topics/rag/reference.tsx`](../../src/topics/rag/reference.tsx) and `docs/delegated/NOTES.md` remain created.
