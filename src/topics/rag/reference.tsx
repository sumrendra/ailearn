import Link from "next/link";
import { Callout, Prose } from "@/components/content";
import type { QuizQuestion, RefSection } from "../types";
import { drill } from "./interview";

export const reference: RefSection[] = [
  drill,
  {
    id: "pipeline",
    title: "The RAG pipeline, stage by stage",
    description:
      "All 13 offline indexing and online query stages of a RAG pipeline: what each does, its main knob, its typical failure, and the metric that catches it.",
    body: (
      <Prose>
        <p>
          An LLM only knows what sits in its prompt. RAG splits into an offline indexing pipeline and an online query
          path; trace every stage live in the{" "}<Link href="/rag/lab">RAG Lab</Link>.
        </p>
        <table>
          <thead>
            <tr>
              <th>Stage</th>
              <th>What it does</th>
              <th>Main knob</th>
              <th>Typical failure</th>
              <th>Metric</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th colSpan={5}>Offline (indexing)</th>
            </tr>
            <tr>
              <td>
                <strong>Ingest</strong>
              </td>
              <td>Syncs docs, ACLs, and deletes from sources</td>
              <td>Batch vs CDC cadence</td>
              <td>Stale or deleted docs stay live</td>
              <td>Freshness lag</td>
            </tr>
            <tr>
              <td>
                <strong>Parse</strong>
              </td>
              <td>Extracts text, headings, and tables</td>
              <td>Parser &amp; OCR mode</td>
              <td>Garbled tables, broken columns</td>
              <td>Extraction audit</td>
            </tr>
            <tr>
              <td>
                <strong>Chunk</strong>
              </td>
              <td>Splits text into passages with metadata</td>
              <td>Strategy, size, overlap</td>
              <td>Answer or table cut in half</td>
              <td>Context recall</td>
            </tr>
            <tr>
              <td>
                <strong>Embed</strong>
              </td>
              <td>Encodes chunks into dense vectors</td>
              <td>Model &amp; dimensions</td>
              <td>Domain jargon collapses; truncated tails</td>
              <td>
                <code>recall@k</code>
              </td>
            </tr>
            <tr>
              <td>
                <strong>Index</strong>
              </td>
              <td>Builds vector ANN and BM25 indexes</td>
              <td>
                <code>M</code>,{" "}<code>efConstruction</code>
              </td>
              <td>Low ANN recall vs exact; OOM</td>
              <td>ANN vs exact recall</td>
            </tr>
            <tr>
              <th colSpan={5}>Online (per query)</th>
            </tr>
            <tr>
              <td>
                <strong>Query</strong>
              </td>
              <td>Captures question and caller auth claims</td>
              <td>Session &amp; ACL extraction</td>
              <td>Missing tenant/role claims or pronouns</td>
              <td>Auth coverage</td>
            </tr>
            <tr>
              <td>
                <strong>Rewrite / route</strong>
              </td>
              <td>Rewrites, splits, or routes to SQL/cache</td>
              <td>Router &amp; cache thresholds</td>
              <td>Counts sent to vectors; false cache hit</td>
              <td>Route precision</td>
            </tr>
            <tr>
              <td>
                <strong>Retrieve</strong>
              </td>
              <td>Runs dense + BM25 search and fuses hits</td>
              <td>
                <code>top_k</code>,{" "}<code>efSearch</code>, RRF{" "}<code>k</code>
              </td>
              <td>Exact IDs or synonyms missed</td>
              <td>
                <code>recall@k</code>
              </td>
            </tr>
            <tr>
              <td>
                <strong>Filter</strong>
              </td>
              <td>Applies tenant, ACL, and current flags</td>
              <td>Pre/inline vs post-filter</td>
              <td>Data leak or zero results left</td>
              <td>Leak rate (0%)</td>
            </tr>
            <tr>
              <td>
                <strong>Rerank</strong>
              </td>
              <td>Scores query–chunk pairs with cross-encoder</td>
              <td>Pool size &amp; kept{" "}<code>k</code></td>
              <td>Right chunk ranked below prompt cut-off</td>
              <td>
                <code>MRR</code>,{" "}<code>nDCG</code>
              </td>
            </tr>
            <tr>
              <td>
                <strong>Assemble</strong>
              </td>
              <td>Deduplicates, orders, budgets, and delimits</td>
              <td>Token budget &amp; ordering</td>
              <td>Lost in the middle; prompt injection</td>
              <td>Context precision</td>
            </tr>
            <tr>
              <td>
                <strong>Generate</strong>
              </td>
              <td>Answers from context or abstains</td>
              <td>Model tier, abstention bar</td>
              <td>Hallucination when context lacks fact</td>
              <td>Faithfulness</td>
            </tr>
            <tr>
              <td>
                <strong>Cite</strong>
              </td>
              <td>Links claims to source passage IDs</td>
              <td>Citation verifier</td>
              <td>Invented or mismatched source IDs</td>
              <td>Citation accuracy</td>
            </tr>
          </tbody>
        </table>
      </Prose>
    ),
  },
  {
    id: "chunking",
    title: "Chunking",
    description:
      "Compare fixed-size, sentence, heading-aware, and semantic chunking, plus size/overlap trade-offs, tables, code, parent-child retrieval, and headers.",
    body: (
      <Prose>
        <p>
          An embedding compresses an entire passage into one vector. Split too large and unrelated topics blur the
          signal; split too small and facts lose their context—see boundary breaks in the{" "}
          <Link href="/rag/lab">RAG Lab</Link>.
        </p>
        <table>
          <thead>
            <tr>
              <th>Strategy</th>
              <th>How it splits</th>
              <th>Strength</th>
              <th>Failure risk</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <strong>Fixed-size</strong>
              </td>
              <td>Every N tokens + overlap</td>
              <td>Predictable sizes, zero format assumptions</td>
              <td>Cuts mid-sentence, mid-row, or mid-function</td>
            </tr>
            <tr>
              <td>
                <strong>Sentence / recursive</strong>
              </td>
              <td>Paragraphs → sentences → tokens</td>
              <td>Clean sentences within a hard token ceiling</td>
              <td>Splits logical sections or bulleted lists</td>
            </tr>
            <tr>
              <td>
                <strong>Heading-aware</strong>
              </td>
              <td>Markdown headings, HTML, AST blocks</td>
              <td>Keeps sections, tables, and functions intact</td>
              <td>Uneven sizes; huge sections still need splitting</td>
            </tr>
            <tr>
              <td>
                <strong>Semantic</strong>
              </td>
              <td>Embedding similarity drops between sentences</td>
              <td>Groups topic shifts without explicit headings</td>
              <td>Extra ingest embedding cost; brittle thresholds</td>
            </tr>
          </tbody>
        </table>
        <h4>Size, overlap, and hard formats</h4>
        <ul>
          <li>
            <strong>Chunk size:</strong>{" "}small chunks (roughly 200–400 tokens) sharpen matching and pack more distinct
            hits into one prompt; larger chunks (500–1,000 tokens) preserve surrounding qualifiers at the cost of noisier
            vectors. Always stay below your embedding model’s token limit so chunk tails aren’t silently truncated.
          </li>
          <li>
            <strong>Overlap:</strong>{" "}repeating 10–20% across adjacent boundaries rescues facts that sit on a seam, but
            inflates index size and duplicates hits unless you merge neighbours before generation.
          </li>
          <li>
            <strong>Tables and code:</strong>{" "}never split a table mid-row or a function mid-body. Repeat column headers
            on every table slice (or serialise rows as self-contained records), and split code by AST/symbol boundaries.
          </li>
          <li>
            <strong>Parent-child (small-to-big):</strong>{" "}embed small child chunks (150–250 tokens) for precise
            matching, then fetch the larger parent section (800–1,500 tokens) for the LLM.
          </li>
          <li>
            <strong>Contextual chunk headers:</strong>{" "}prepend document title, heading breadcrumb, and effective date
            (or a brief contextual note) before embedding so terse chunks keep their subject.
          </li>
        </ul>
        <h4>How to choose</h4>
        <ol>
          <li>Start with heading-aware recursive splitting (~300–500 tokens, 10–15% overlap) plus title headers.</li>
          <li>Switch to parent-child retrieval when queries match short clauses that need wider context to answer.</li>
          <li>Handle tables, PDFs, and code explicitly before tuning chunk size.</li>
        </ol>
      </Prose>
    ),
  },
  {
    id: "retrieval",
    title: "Dense, sparse and hybrid retrieval",
    description:
      "Dense embeddings vs BM25 sparse search, Reciprocal Rank Fusion (RRF), metadata pre- vs post-filtering, and HNSW, IVF, and quantization trade-offs.",
    body: (
      <Prose>
        <p>
          Vector search finds meaning; keyword search finds exact strings. Production RAG runs both—compare them on
          error codes and paraphrases in the{" "}<Link href="/rag/lab">RAG Lab</Link>.
        </p>
        <ul>
          <li>
            <strong>Dense retrieval:</strong>{" "}compares query and chunk vectors with cosine similarity or dot product.
            Strong on paraphrases (“money back” ≈ “refund”), weak on exact error codes (<code>E-4031</code>), SKUs,
            numbers, and rare names.
          </li>
          <li>
            <strong>Sparse retrieval (BM25):</strong>{" "}scores exact tokens in an inverted index, weighting rare words
            high (IDF) with diminishing returns for term repeats and document-length normalisation. Nails exact codes,
            misses paraphrases with zero shared words.
          </li>
        </ul>
        <h4>Hybrid search with Reciprocal Rank Fusion (RRF)</h4>
        <p>
          Cosine and BM25 scores live on incompatible scales. RRF merges ranked lists across retrievers using rank
          positions only:
        </p>
        <pre>
          <code>{"score(d) = Σ 1 / (k + rank_i(d))   // sum over retrievers i; k ≈ 60"}</code>
        </pre>
        <p>
          Chunks appearing near the top of both lists win; strong single-list hits still survive without tuning raw
          score weights.
        </p>
        <h4>Metadata filtering: pre-filter vs post-filter</h4>
        <p>
          <strong>Post-filtering</strong>{" "}runs ANN search first and drops disallowed hits afterwards; selective
          filters can shrink results to zero.{" "}<strong>Pre-filtering</strong>{" "}checks predicates inline during ANN
          traversal (or scopes candidates first). In HNSW, strict inline filters break graph connectivity as neighbours
          fail the predicate, hurting recall unless you raise{" "}<code>efSearch</code>{" "}or fall back to scanning the
          filtered subset.
        </p>
        <h4>ANN indexes and quantization</h4>
        <table>
          <thead>
            <tr>
              <th>Index / method</th>
              <th>Key knobs</th>
              <th>Recall / latency / memory trade-off</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <strong>HNSW</strong>
              </td>
              <td>
                <code>M</code>{" "}(links/node),{" "}<code>efConstruction</code>{" "}(build width),{" "}
                <code>efSearch</code>{" "}(query width)
              </td>
              <td>High recall and single-digit ms search; highest RAM (vectors + graph links)</td>
            </tr>
            <tr>
              <td>
                <strong>IVF</strong>
              </td>
              <td>
                <code>nlist</code>{" "}clusters,{" "}<code>nprobe</code>{" "}cells
              </td>
              <td>Lower RAM and faster builds; recall drops if{" "}<code>nprobe</code>{" "}is small or clusters skew</td>
            </tr>
            <tr>
              <td>
                <strong>Quantization</strong>{" "}(SQ8 / PQ / binary)
              </td>
              <td>Bits per dim, oversample + rescore</td>
              <td>Cuts RAM 4–32× and speeds distance maths; minor recall drop recovered by rescoring</td>
            </tr>
          </tbody>
        </table>
      </Prose>
    ),
  },
  {
    id: "reranking",
    title: "Reranking and context assembly",
    description:
      "Bi-encoders vs cross-encoders, retrieve-many-rerank-few, lost-in-the-middle chunk ordering, deduplication, compression, token budgets, and citations.",
    body: (
      <Prose>
        <p>
          Retrieval pulls a wide net fast; reranking and assembly decide what the LLM actually sees. Tune{" "}
          <code>top_k</code>{" "}and the reranker in the{" "}<Link href="/rag/lab">RAG Lab</Link>.
        </p>
        <h4>Bi-encoder vs cross-encoder</h4>
        <ul>
          <li>
            <strong>Bi-encoder (retrieval):</strong>{" "}encodes query and chunk separately into fixed vectors. Chunk
            vectors are precomputed offline so searching millions takes milliseconds, but tokens never cross-attend.
          </li>
          <li>
            <strong>Cross-encoder (reranker):</strong>{" "}feeds{" "}<code>[query, chunk]</code>{" "}together through full
            self-attention. Far sharper relevance ordering, yet requires one neural forward pass per candidate at query
            time—too slow for the whole corpus.
          </li>
        </ul>
        <p>
          <strong>Retrieve-many, rerank-few:</strong>{" "}fetch ~50–100 candidates from hybrid search, deduplicate,
          cross-encode that pool, and keep only the top{" "}<strong>3–8 chunks</strong>{" "}for the prompt.
        </p>
        <h4>Context assembly checklist</h4>
        <ul>
          <li>
            <strong>Chunk count:</strong>{" "}adding chunks past rank 8–10 rarely improves recall and raises latency, cost,
            and distraction.
          </li>
          <li>
            <strong>Lost in the middle:</strong>{" "}models recall facts at the start and end of context better than
            passages buried in the middle. Place highest-scoring chunks at the edges (best first, second-best last),
            rather than letting quality decay at the tail.
          </li>
          <li>
            <strong>Deduplication:</strong>{" "}collapse identical chunks and merge adjacent overlapping slices from the
            same document so one file doesn’t consume every slot.
          </li>
          <li>
            <strong>Context compression:</strong>{" "}strip navigation chrome and boilerplate (or extract only
            query-relevant sentences from verbose docs) while keeping exact numbers, error codes, and qualifiers intact.
          </li>
          <li>
            <strong>Token budgets:</strong>{" "}reserve tokens for system instructions, conversation history, and max
            output <em>before</em>{" "}packing chunks—never silently cut off the prompt mid-chunk.
          </li>
          <li>
            <strong>Citations:</strong>{" "}label every chunk with an explicit ID (e.g.{" "}<code>[doc_4#2]</code>), ask
            the model to cite inline, and verify cited IDs exist in the prompt before displaying.
          </li>
        </ul>
      </Prose>
    ),
  },
  {
    id: "failures",
    title: "Failure modes and fixes",
    description:
      "Diagnose 12 RAG failures—missing codes, split answers, stale docs, ACL leaks, injections, and cache errors—plus the 4-step debug loop.",
    body: (
      <Prose>
        <p>
          Every RAG bug comes from either failing to retrieve the right passage or failing to use it cleanly in
          generation. Rehearse these incidents in the{" "}<Link href="/rag/lab">RAG Lab</Link>.
        </p>
        <table>
          <thead>
            <tr>
              <th>Symptom</th>
              <th>Likely stage</th>
              <th>First check</th>
              <th>Fix</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Right doc never retrieved</td>
              <td>Parse / Embed / Retrieve</td>
              <td>Verify chunk exists in index and passes filters</td>
              <td>Fix parsing, raise candidate{" "}<code>k</code>, tune{" "}<code>efSearch</code>, add BM25</td>
            </tr>
            <tr>
              <td>Retrieved in top-50, ranked low</td>
              <td>Retrieve / Rerank</td>
              <td>Compare pre-rerank vs post-rerank rank</td>
              <td>Add a cross-encoder reranker, use RRF, add chunk headers</td>
            </tr>
            <tr>
              <td>In prompt, yet ignored or misread</td>
              <td>Assemble / Generate</td>
              <td>Inspect prompt order and chunk position</td>
              <td>Reduce{" "}<code>k</code>, put top chunks at start/end, use stronger model</td>
            </tr>
            <tr>
              <td>Answer split across chunks</td>
              <td>Chunk</td>
              <td>Check boundary around gold fact in source</td>
              <td>Use heading-aware chunks, 10–20% overlap, or parent-child</td>
            </tr>
            <tr>
              <td>Exact error code or ID missed</td>
              <td>Retrieve (dense-only)</td>
              <td>Compare dense vs BM25 hits for exact string</td>
              <td>Enable hybrid search (BM25 + vectors with RRF)</td>
            </tr>
            <tr>
              <td>Stale or conflicting policy versions</td>
              <td>Ingest / Filter / Generate</td>
              <td>Check if both v1 and v2 chunks are retrieved</td>
              <td>Delete/tombstone old versions; filter{" "}<code>is_current=true</code></td>
            </tr>
            <tr>
              <td>Hallucination when nothing matches</td>
              <td>Generate (abstention)</td>
              <td>Check top rerank score on out-of-scope query</td>
              <td>Add relevance abstention gate and explicit “don’t know” rule</td>
            </tr>
            <tr>
              <td>Leaked restricted or tenant doc</td>
              <td>Filter (ACL)</td>
              <td>Inspect chunk ACL metadata and filter order</td>
              <td>Enforce tenant/role ACL filters inside retrieval, not after</td>
            </tr>
            <tr>
              <td>Bot obeys text inside a document</td>
              <td>Assemble / Generate</td>
              <td>Inspect retrieved chunks for imperative text</td>
              <td>Delimit context as untrusted data, allowlist sources, check outputs</td>
            </tr>
            <tr>
              <td>Multi-hop question misses half</td>
              <td>Rewrite / Retrieve</td>
              <td>Check if one query matches both entities</td>
              <td>Decompose into sub-queries or run iterative retrieval</td>
            </tr>
            <tr>
              <td>Aggregation (“how many…?”) wrong</td>
              <td>Route</td>
              <td>Inspect top-k: vectors only sample N rows</td>
              <td>Route counting and filtering queries to SQL / analytics tools</td>
            </tr>
            <tr>
              <td>Semantic cache returns wrong answer</td>
              <td>Cache / Route</td>
              <td>Compare cached vs new query entities and ACLs</td>
              <td>Raise similarity bar, partition by tenant/entities, or bypass</td>
            </tr>
          </tbody>
        </table>
        <h4>Four-step debugging order</h4>
        <ol>
          <li>
            <strong>Is the gold passage in the retrieved set?</strong>{" "}Check top-50/100 before reranking. If no, fix
            parsing, chunking, filters, query rewriting, or hybrid recall.
          </li>
          <li>
            <strong>Is it in the top-k after rerank?</strong>{" "}If retrieval found it but reranking dropped it, add or
            tune a cross-encoder, RRF, or contextual headers.
          </li>
          <li>
            <strong>Is it in the prompt?</strong>{" "}Check token-budget truncation, deduplication, and ACL filters.
          </li>
          <li>
            <strong>Is it used accurately in the answer?</strong>{" "}If present yet misread, shrink{" "}<code>k</code>,
            fix lost-in-the-middle placement, or resolve stale versions.
          </li>
        </ol>
      </Prose>
    ),
  },
  {
    id: "security",
    title: "Permissions, deletion and injection",
    description:
      "Enforce retrieval-time ACLs, choose per-tenant vs shared indexes, propagate revocations and deletes across caches, stop prompt injection, and redact PII.",
    body: (
      <Prose>
        <p>
          RAG touches private files and untrusted inputs in the same prompt. Test ACL filtering and poisoned documents
          in the{" "}<Link href="/rag/lab">RAG Lab</Link>.
        </p>
        <h4>Enforce ACLs at retrieval—never after generation</h4>
        <p>
          Tag every chunk with{" "}<code>tenant_id</code>{" "}plus document-level and chunk-level principals (
          <code>allowed_roles</code>,{" "}<code>allowed_users</code>). Filtering citations after the LLM answers is too
          late: restricted numbers and facts have already shaped the response text, and even post-retrieval filtering lets
          disallowed docs crowd out allowed{" "}<code>top_k</code>{" "}slots.
        </p>
        <ul>
          <li>
            <strong>Per-tenant indexes / namespaces:</strong>{" "}strong physical isolation, fast tenant deletion, and clean
            ANN recall—best for large B2B tenants.
          </li>
          <li>
            <strong>Shared index with metadata filters:</strong>{" "}cheaper for thousands of small tenants, provided
            every query path enforces the tenant filter and handles sparse subsets cleanly.
          </li>
        </ul>
        <h4>Propagating revocations and deletions</h4>
        <p>
          When access is revoked or a file is deleted, every derived copy must update together: delete or tombstone all
          chunks for that{" "}<code>doc_id</code>{" "}across both vector and BM25 indexes, drop parent-doc store entries,
          and purge or ACL-partition semantic and response caches. Use deterministic chunk IDs (or delete by{" "}
          <code>doc_id</code>{" "}before upsert) so re-embedding never leaves orphaned old chunks behind.
        </p>
        <h4>Prompt injection and PII</h4>
        <p>
          Because LLMs read instructions and context as one token stream (see{" "}
          <Link href="/llm-internals">LLM internals</Link>), malicious text inside a retrieved email or forum post can
          hijack behaviour. Defend in layers:
        </p>
        <ul>
          <li>
            <strong>Treat context as data:</strong>{" "}wrap chunks in explicit delimiters (
            <code>&lt;context&gt;...&lt;/context&gt;</code>) and anchor system instructions above retrieved text.
          </li>
          <li>
            <strong>Source allowlists &amp; output checks:</strong>{" "}keep untrusted public text out of authoritative
            indexes, validate policy limits on replies, and gate sensitive tool calls.
          </li>
          <li>
            <strong>PII redaction:</strong>{" "}scrub secrets, card numbers, and personal IDs at parse time{" "}
            <em>before</em>{" "}embedding—raw PII in vectors, logs, or eval sets is hard to purge later.
          </li>
        </ul>
      </Prose>
    ),
  },
  {
    id: "freshness",
    title: "Freshness and indexing at scale",
    description:
      "Batch rebuilds vs CDC incremental indexing, document versioning, zero-downtime embedding migrations, vector memory math, and index sharding.",
    body: (
      <Prose>
        <p>
          Stale indexes erode user trust faster than missing features. Watch live document updates and deletes propagate
          in the{" "}<Link href="/rag/lab">RAG Lab</Link>.
        </p>
        <h4>Batch rebuild vs incremental (CDC) indexing</h4>
        <ul>
          <li>
            <strong>Batch rebuild:</strong>{" "}simple and self-healing, yet leaves hours of staleness between runs and
            wastes compute re-embedding unchanged docs.
          </li>
          <li>
            <strong>Incremental (CDC / webhooks):</strong>{" "}re-parses and upserts only modified{" "}<code>doc_id</code>{" "}
            entries within seconds or minutes, pairing deletes with tombstones. Keep a periodic reconciliation sweep so
            missed events cannot drift forever.
          </li>
        </ul>
        <h4>Versioning and model migrations</h4>
        <ul>
          <li>
            <strong>Current flags &amp; versions:</strong>{" "}replace old chunks atomically per{" "}<code>doc_id</code>, or
            stamp chunks with{" "}<code>version</code>,{" "}<code>effective_date</code>, and{" "}<code>is_current=true</code>{" "}
            and filter to current by default.
          </li>
          <li>
            <strong>Changing embedding models:</strong>{" "}vectors from two models are incompatible—you cannot mix them
            in one space. Run{" "}<strong>dual indexes</strong>, backfill the corpus with the new model offline, verify on
            your eval suite, cut over query traffic, and then drop the old index.
          </li>
        </ul>
        <h4>Index size, cost math, and sharding</h4>
        <p>Raw vector memory follows{" "}<code>vectors × dimensions × bytes_per_value</code>:</p>
        <pre>
          <code>{"10,000,000 chunks × 768 dims × 4 bytes (float32) ≈ 30.7 GB (≈ 30 GB raw)"}</code>
        </pre>
        <p>
          Graph links (HNSW), metadata payloads, BM25 terms, and replicas add substantial overhead on top—often pushing
          total RAM to 1.3–2× raw vector size (worked example figures only; half-precision{" "}<code>float16</code>{" "}
          halves raw storage to ~15 GB, and{" "}<code>int8</code>{" "}cuts it to ~7.7 GB).
        </p>
        <p>
          Once vectors exceed one machine’s RAM or QPS,{" "}<strong>shard</strong>{" "}across nodes: shard by{" "}
          <code>tenant_id</code>{" "}when workloads isolate per tenant (hitting one shard per query), or by hash of{" "}
          <code>doc_id</code>{" "}for balanced fan-out/scatter-gather across shared corpora.
        </p>
      </Prose>
    ),
  },
  {
    id: "evaluation",
    title: "Evaluating RAG",
    description:
      "Retrieval, generation, and system metrics for RAG, building a golden set, LLM-as-judge biases, offline vs online evals, and regression gates.",
    body: (
      <Prose>
        <p>
          Never tune chunking, prompts, or models by eyeballing five examples. Run category evals under a latency/cost
          budget in the{" "}<Link href="/rag/lab">RAG Lab</Link>.
        </p>
        <table>
          <thead>
            <tr>
              <th>Group</th>
              <th>Metric</th>
              <th>What it measures</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Retrieval</td>
              <td>
                <code>recall@k</code>{" "}/{" "}<code>precision@k</code>
              </td>
              <td>Share of gold chunks found in top k / share of top k that are relevant</td>
            </tr>
            <tr>
              <td>Retrieval</td>
              <td>
                <code>MRR</code>{" "}/{" "}<code>nDCG</code>
              </td>
              <td>How early the first hit lands / graded ranking quality across positions</td>
            </tr>
            <tr>
              <td>Retrieval</td>
              <td>Context precision &amp; recall</td>
              <td>Whether prompt context covers gold facts without noisy fillers first</td>
            </tr>
            <tr>
              <td>Generation</td>
              <td>Faithfulness (groundedness)</td>
              <td>Every answer claim is supported by retrieved context (catches hallucinations)</td>
            </tr>
            <tr>
              <td>Generation</td>
              <td>Answer relevance &amp; correctness</td>
              <td>Answer addresses the question and matches reference facts</td>
            </tr>
            <tr>
              <td>Generation</td>
              <td>Citation accuracy</td>
              <td>Cited IDs exist and actually support the attached claims</td>
            </tr>
            <tr>
              <td>System</td>
              <td>Abstention / refusal accuracy</td>
              <td>Refuses out-of-scope traps without over-refusing valid queries</td>
            </tr>
            <tr>
              <td>System</td>
              <td>Latency p50/p95 &amp; cost/query</td>
              <td>Median/tail speed and total embed + rerank + LLM + cache spend</td>
            </tr>
          </tbody>
        </table>
        <ul>
          <li>
            <strong>Golden set:</strong>{" "}curate ~100–300 real questions across lookups, exact IDs, tables, multi-hop,
            stale conflicts, and out-of-scope traps, tagged with gold passages and expected facts (avoid relying only on
            synthetic single-chunk questions, which inflate recall).
          </li>
          <li>
            <strong>LLM-as-judge &amp; biases:</strong>{" "}scales faithfulness and correctness scoring, but exhibits{" "}
            <strong>verbosity bias</strong>{" "}(prefers longer answers),{" "}<strong>position bias</strong>, and{" "}
            <strong>self-preference</strong>. Calibrate judges against human labels and swap pairs in A/B runs.
          </li>
          <li>
            <strong>Offline vs online &amp; regression gates:</strong>{" "}gate every chunking, embedding, prompt, or
            model change in CI on offline retrieval + generation floors, then track online citation clicks, user
            feedback, abstention rate, and sampled live faithfulness audits.
          </li>
        </ul>
      </Prose>
    ),
  },
  {
    id: "latency-cost",
    title: "Latency and cost",
    description:
      "Illustrative per-stage latency breakdown from query embedding to LLM generation, plus eight engineering levers to cut p95 latency and spend.",
    body: (
      <Prose>
        <p>
          In most RAG requests, the LLM dominates both time and money. Measure end-to-end p95 budgets in the{" "}
          <Link href="/rag/lab">RAG Lab</Link>.
        </p>
        <table>
          <thead>
            <tr>
              <th>Online stage</th>
              <th>Example latency</th>
              <th>Drives cost / delay</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Embed query</td>
              <td>~20 ms</td>
              <td>Network hop + encoder call (skip on cache hit)</td>
            </tr>
            <tr>
              <td>ANN vector search</td>
              <td>~15 ms</td>
              <td>
                <code>efSearch</code>, shard fan-out (parallel with BM25)
              </td>
            </tr>
            <tr>
              <td>BM25 keyword search</td>
              <td>~10 ms</td>
              <td>Inverted-index scan (overlaps ANN when parallel)</td>
            </tr>
            <tr>
              <td>Cross-encoder rerank</td>
              <td>~60 ms</td>
              <td>Number of candidates × chunk length</td>
            </tr>
            <tr>
              <td>LLM time-to-first-token (prefill)</td>
              <td>~250 ms</td>
              <td>Total prompt + chunk input tokens</td>
            </tr>
            <tr>
              <td>LLM generation (decode)</td>
              <td>~700 ms</td>
              <td>Sequential output tokens (see{" "}<Link href="/llm-internals">LLM internals</Link>)</td>
            </tr>
          </tbody>
        </table>
        <Callout kind="note" title="Example budget only">
          <p>
            These round numbers (~345 ms to first token with parallel ANN/BM25, ~1.05 s total for a short answer) are
            illustrative examples only—actual timings vary widely by model tier, prompt size, concurrency, and region. In
            both time and cost, LLM input and output tokens usually dominate vector and keyword search.
          </p>
        </Callout>
        <h4>Eight levers to cut latency and cost</h4>
        <ul>
          <li>
            <strong>Smaller/faster model:</strong>{" "}cuts TTFT, decode time, and per-token price most directly.
          </li>
          <li>
            <strong>Model routing:</strong>{" "}handle straightforward lookups on a small model; escalate only multi-doc
            reasoning to a flagship tier.
          </li>
          <li>
            <strong>Streaming:</strong>{" "}delivers tokens at TTFT instead of waiting for full decode.
          </li>
          <li>
            <strong>Semantic caching:</strong>{" "}reuses answers for near-duplicate queries in ~20–40 ms.{" "}
            <strong>False-hit risk:</strong>{" "}“EU refund fee” vs “US refund fee” embed nearly identically—partition
            caches by tenant/ACL and set a strict similarity bar.
          </li>
          <li>
            <strong>Fewer, tighter chunks:</strong>{" "}lowering{" "}<code>k</code>{" "}shrinks input tokens, cutting cost
            and TTFT.
          </li>
          <li>
            <strong>Rerank fewer candidates:</strong>{" "}cross-encode top 20–40 rather than 200.
          </li>
          <li>
            <strong>Batch embedding:</strong>{" "}groups chunks during ingest (and multi-queries online) for higher
            throughput.
          </li>
          <li>
            <strong>Async / parallel prefetch:</strong>{" "}run ANN, BM25, and permission lookups concurrently.
          </li>
        </ul>
      </Prose>
    ),
  },
  {
    id: "beyond",
    title: "Beyond basic RAG",
    description:
      "Query rewriting, HyDE, decomposition, intent routing (SQL, tools, no retrieval), agentic RAG, GraphRAG, long-context prompts, and fine-tuning vs RAG.",
    body: (
      <Prose>
        <p>
          Plain retrieve-and-generate fails on multi-hop logic, counts, and ambiguous questions. Test query decomposition
          and SQL routing in the{" "}<Link href="/rag/lab">RAG Lab</Link>.
        </p>
        <ul>
          <li>
            <strong>Query rewriting &amp; HyDE:</strong>{" "}rewriting expands pronouns and chat history into standalone
            queries.{" "}<strong>HyDE</strong>{" "}prompts an LLM for a hypothetical answer and embeds that draft so it
            matches document style, at the cost of an extra LLM call and hallucinated jargon risk.
          </li>
          <li>
            <strong>Multi-query &amp; decomposition:</strong>{" "}multi-query generates paraphrases to widen recall;{" "}
            <strong>query decomposition</strong>{" "}splits multi-hop questions into sequential sub-queries so bridge
            facts are retrieved separately.
          </li>
          <li>
            <strong>Routing:</strong>{" "}route queries across{" "}<strong>vector search</strong>{" "}(prose),{" "}
            <strong>SQL / text-to-SQL</strong>{" "}(counts, sums, filters),{" "}<strong>live tools/APIs</strong>{" "}
            (real-time state), or{" "}<strong>no retrieval</strong>{" "}(greetings, pure formatting).
          </li>
          <li>
            <strong>Agentic RAG:</strong>{" "}lets the model iterate—search, inspect results, reformulate, or call tools
            until evidence suffices. Better on hard investigations; slower, costlier, and needs strict step caps.
          </li>
        </ul>
        <h4>GraphRAG</h4>
        <p>
          <strong>GraphRAG</strong>{" "}extracts entities and relationships into a knowledge graph plus hierarchical
          community summaries at ingest time. It shines on global corpus questions (“what themes span 500 incident
          reports?”) and multi-hop entity links, at high indexing cost—use standard hybrid RAG unless graph traversal or
          corpus-wide summaries are genuinely needed.
        </p>
        <h4>Long-context models and fine-tuning vs RAG</h4>
        <table>
          <thead>
            <tr>
              <th>Approach</th>
              <th>Choose when</th>
              <th>Watch out for</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <strong>Long-context prompt</strong>
              </td>
              <td>
                Working set fits easily in context (e.g. one contract or small repo under ~100K tokens) and benefits
                from prompt prefix caching
              </td>
              <td>Fails past millions of tokens, slow/costly per call, no per-query ACLs</td>
            </tr>
            <tr>
              <td>
                <strong>Fine-tuning</strong>
              </td>
              <td>Teaching style, tone, domain terminology, or strict output formatting</td>
              <td>Poor for volatile facts, cannot cite sources, cannot delete or ACL-scope</td>
            </tr>
          </tbody>
        </table>
      </Prose>
    ),
  },
  {
    id: "glossary",
    title: "Glossary",
    description:
      "Concise definitions of 40 essential RAG terms covering embeddings, BM25, RRF, HNSW, reranking, evaluation metrics, freshness, ACLs, and advanced routing.",
    body: (
      <Prose>
        <dl>
          <dt>Vector</dt>
          <dd>An ordered array of numbers representing text semantics or features as a point in space.</dd>
          <dt>Embedding</dt>
          <dd>A learned dense vector capturing the meaning of a query or chunk so similar ideas land nearby.</dd>
          <dt>Cosine similarity</dt>
          <dd>Similarity metric measuring the angle between two vectors (−1 to 1), independent of vector length.</dd>
          <dt>Chunk</dt>
          <dd>A bounded slice of a parsed document indexed and retrieved as one unit.</dd>
          <dt>Overlap</dt>
          <dd>Tokens repeated across adjacent chunks so facts near a boundary aren’t cut in half.</dd>
          <dt>BM25</dt>
          <dd>Classic lexical ranking formula weighting rare exact term matches (IDF) with length normalisation.</dd>
          <dt>Inverted index</dt>
          <dd>Lookup table mapping every token to the documents or chunks containing it for fast keyword search.</dd>
          <dt>Dense retrieval</dt>
          <dd>Finding chunks by embedding vector similarity rather than exact word overlap.</dd>
          <dt>Sparse retrieval</dt>
          <dd>Finding chunks by exact token matches in an inverted index (such as BM25).</dd>
          <dt>Hybrid search</dt>
          <dd>Running dense vector and sparse keyword search together and merging their results.</dd>
          <dt>RRF</dt>
          <dd>Reciprocal Rank Fusion: combines ranked lists via Σ 1 / (k + rank) without calibrating raw scores.</dd>
          <dt>ANN</dt>
          <dd>Approximate Nearest Neighbour search: trades tiny recall loss for millisecond latency at scale.</dd>
          <dt>HNSW</dt>
          <dd>Hierarchical Navigable Small World: multi-layer proximity graph for fast, high-recall ANN search.</dd>
          <dt>efSearch</dt>
          <dd>HNSW query-time search width; higher values inspect more candidates, raising recall and latency.</dd>
          <dt>Quantization</dt>
          <dd>Compressing vector components (e.g. float32 to int8 or binary) to cut memory and speed scoring.</dd>
          <dt>Metadata filter</dt>
          <dd>Structured predicate (tenant, role, date, status) restricting which chunks are eligible for retrieval.</dd>
          <dt>Bi-encoder</dt>
          <dd>Model encoding queries and chunks separately so chunk vectors can be precomputed and indexed.</dd>
          <dt>Cross-encoder</dt>
          <dd>Model scoring a query–chunk pair jointly with full attention; higher accuracy, higher query latency.</dd>
          <dt>Reranker</dt>
          <dd>Second-stage scorer (typically a cross-encoder) reordering the top candidate pool before prompt assembly.</dd>
          <dt>top-k</dt>
          <dd>The maximum number of ranked chunks returned from retrieval or kept for the LLM prompt.</dd>
          <dt>Context window</dt>
          <dd>Maximum prompt plus output tokens an LLM can attend to in one inference call.</dd>
          <dt>Lost in the middle</dt>
          <dd>Tendency of LLMs to under-use information placed in the middle of a long context compared with edges.</dd>
          <dt>Citation</dt>
          <dd>Reference tag linking an answer claim back to a specific retrieved passage and source document.</dd>
          <dt>Grounding</dt>
          <dd>Anchoring model responses in verified retrieved passages rather than parametric memory alone.</dd>
          <dt>Faithfulness</dt>
          <dd>Degree to which every claim in an answer is directly supported by the retrieved context.</dd>
          <dt>Hallucination</dt>
          <dd>Fluent, plausible-sounding claim invented by the model without support in context or fact.</dd>
          <dt>Abstention</dt>
          <dd>Refusing to answer when retrieved evidence falls below a relevance threshold instead of guessing.</dd>
          <dt>recall@k</dt>
          <dd>Fraction of relevant gold passages present within the top k retrieved results.</dd>
          <dt>MRR</dt>
          <dd>Mean Reciprocal Rank: average 1 / rank of the first relevant passage across evaluation queries.</dd>
          <dt>nDCG</dt>
          <dd>Normalised Discounted Cumulative Gain: graded ranking metric weighting top positions most heavily.</dd>
          <dt>Golden set</dt>
          <dd>Curated evaluation suite of representative queries paired with gold passages and expected answers.</dd>
          <dt>LLM-as-judge</dt>
          <dd>Using a rubric-prompted LLM to grade faithfulness, relevance, or correctness at scale.</dd>
          <dt>Semantic cache</dt>
          <dd>Query cache matching incoming requests by embedding similarity to skip retrieval and generation.</dd>
          <dt>HyDE</dt>
          <dd>Hypothetical Document Embeddings: generating a draft answer first and embedding it to improve search.</dd>
          <dt>Query decomposition</dt>
          <dd>Breaking a multi-hop question into simpler sub-queries retrieved independently before synthesis.</dd>
          <dt>CDC</dt>
          <dd>Change Data Capture: streaming source document edits and deletes incrementally into the index.</dd>
          <dt>Tombstone</dt>
          <dd>Deletion marker telling downstream indexes and caches to purge or ignore a removed document.</dd>
          <dt>ACL</dt>
          <dd>Access Control List defining which users, groups, or roles may read a document or chunk.</dd>
          <dt>Prompt injection</dt>
          <dd>Malicious instructions hidden in retrieved content that hijack the LLM when treated as commands.</dd>
          <dt>text-to-SQL</dt>
          <dd>Translating natural-language questions into database queries for counts, sums, and structured filters.</dd>
        </dl>
      </Prose>
    ),
  },
];

export const quiz: QuizQuestion[] = [
  {
    label: "Hybrid search",
    question:
      "Users ask “How do I handle error code E-4031?” against a dense vector RAG pipeline, and search keeps returning the page for E-4032. Why, and what fixes it?",
    options: [
      {
        text: "Upgrade to a 3,072-dimension embedding model so it separates error codes cleanly",
        why: "Larger dense embeddings still map identical surrounding phrasing (“API error code”) and rare numeric tokens into nearly the same neighbourhood.",
      },
      {
        text: "Add sparse keyword search (BM25) and combine dense + BM25 results with Reciprocal Rank Fusion",
        why: "Dense embeddings capture meaning well but blur exact identifiers like SKUs and error codes. Hybrid retrieval with RRF gives exact BM25 token matches top weight alongside semantic hits.",
        right: true,
      },
      {
        text: "Shrink chunk size to 100 tokens so every error code sits in its own chunk",
        why: "Smaller chunks isolate entries, yet dense vectors alone still treat E-4031 and E-4032 as near-identical neighbours.",
      },
    ],
  },
  {
    label: "Diagnostics",
    question:
      "Offline evaluation shows recall@10 is 95%, yet end-to-end answer correctness is only 58%. Raising retrieval top_k from 10 to 25 barely helps. Where should you look next?",
    options: [
      {
        text: "Raise HNSW efSearch and rebuild the vector index with a larger M",
        why: "Initial retrieval already finds the gold passage 95% of the time in the top 10. Tuning ANN recall cannot fix why already-retrieved passages fail downstream.",
      },
      {
        text: "Trace whether the gold passage survives into the prompt and whether the LLM uses it faithfully",
        why: "At 95% recall@10, the failure happens after initial retrieval: reranking may drop the gold chunk, token budgeting may clip it, or surrounding noise may cause the LLM to ignore it.",
        right: true,
      },
      {
        text: "Switch vector distance from cosine similarity to dot product on unit-normalised vectors",
        why: "On normalised vectors, cosine similarity and dot product yield the exact same ranking order.",
      },
    ],
  },
  {
    label: "Context budget",
    question:
      "To stop missing edge-case facts, an engineer increases chunks sent to the LLM from k = 5 to k = 20. Retrieval recall rises, yet answer quality gets worse and latency spikes. Why?",
    options: [
      {
        text: "The LLM skips extra chunks after its attention fills, adding prefill time only",
        why: "Attention runs across all context tokens; extra irrelevant chunks actively compete with and dilute the right evidence rather than being ignored.",
      },
      {
        text: "Extra chunks bloat prefill latency and bury key facts in noisy middle context where the model misses them",
        why: "Packing 20 chunks inflates prompt tokens and introduces distractors or contradictions, triggering lost-in-the-middle errors. Retrieve many (e.g. 50), rerank, and keep only the top 3–8.",
        right: true,
      },
      {
        text: "Raising k causes the cross-encoder reranker to drop exact keyword hits",
        why: "Choosing how many chunks enter the prompt happens after reranking; the quality drop comes from overloading the generator.",
      },
    ],
  },
  {
    label: "Permissions",
    question:
      "A sales rep asks about quarterly commissions and the bot quotes numbers from a restricted HR salary spreadsheet. Where must the access check live so this cannot happen?",
    options: [
      {
        text: "Strip restricted citations and sentences after the LLM finishes generating",
        why: "Filtering after generation is too late: once restricted passages enter the prompt, their figures leak into the answer prose even if the citation is hidden.",
      },
      {
        text: "Enforce tenant and user ACL filters inside retrieval before chunks enter the prompt",
        why: "Stamp every chunk with tenant and ACL metadata (roles/groups) and filter during retrieval so restricted docs never enter the context or displace allowed top-k results.",
        right: true,
      },
      {
        text: "Instruct the LLM in the system prompt never to reveal HR data to sales roles",
        why: "System prompts are behavioural instructions, not hard access boundaries—rephrased queries or document injections can still leak data present in the prompt.",
      },
    ],
  },
  {
    label: "Freshness",
    question:
      "Legal updates the refund policy from 30 days to 14 days and the pipeline upserts the new chunks. Users still get answers quoting 30 days. What is the real fix?",
    options: [
      {
        text: "Delete or tombstone superseded v1 chunks on update and filter retrieval to is_current=true",
        why: "Appending new chunks leaves old chunks indexed with nearly identical similarity scores; the LLM often picks the older version if it appears first. Propagate deletes and purge caches too.",
        right: true,
      },
      {
        text: "Set LLM temperature to 0 so the model stops inventing outdated numbers",
        why: "Temperature governs token sampling, not document selection; at 0, the model still quotes whichever stale chunk ranks in the prompt.",
      },
      {
        text: "Switch to a newer embedding model so v2 chunks separate from v1",
        why: "Re-embedding both versions in a new model still leaves the stale 30-day chunks active and searchable alongside the 14-day ones.",
      },
    ],
  },
  {
    label: "Routing",
    question:
      "Your support RAG bot handles policy questions well, but when an ops lead asks “How many card disputes did we open last month?” it answers “12” from 5 retrieved dispute tickets. What fixes this?",
    options: [
      {
        text: "Raise top_k from 5 to 100 so retrieval captures more dispute tickets",
        why: "Vector search always caps at top_k and estimates similarity, not exact filters—it can never reliably count an entire database table.",
      },
      {
        text: "Route counting, filtering, and aggregation questions to SQL or a structured analytics tool",
        why: "Semantic retrieval samples top matches; aggregations like counts and sums belong in a database or read-only text-to-SQL route selected before vector retrieval.",
        right: true,
      },
      {
        text: "Split each dispute ticket into smaller 50-token chunks so more fit in the prompt",
        why: "Smaller chunks still hit the top_k retrieval ceiling and leave the LLM summing an incomplete, deduplication-prone sample.",
      },
    ],
  },
  {
    label: "Caching",
    question:
      "A semantic cache sits in front of your RAG pipeline. A caller asks “What is the refund fee for EU accounts?” and immediately gets the cached answer for “What is the refund fee for US accounts?”. What went wrong?",
    options: [
      {
        text: "High embedding similarity masked the EU vs US difference, and the cache wasn’t keyed on region/ACL context",
        why: "Embedding similarity between “EU accounts” and “US accounts” is very high. Semantic caches require strict similarity thresholds, tenant/entity partitioning, or bypasses on parameterised queries.",
        right: true,
      },
      {
        text: "BM25 ignored “EU” because two-letter tokens fall below minimum index length",
        why: "A semantic cache hit short-circuits before retrieval runs, so neither BM25 nor the vector index ever saw the second request.",
      },
      {
        text: "HNSW efSearch was too low, causing an approximate cache miss to fall back to US chunks",
        why: "efSearch tunes the corpus ANN index, whereas the wrong answer came directly from a false-positive hit in the semantic cache.",
      },
    ],
  },
  {
    label: "Injection",
    question:
      "Your bot indexes public community forum posts alongside internal docs. When asked about late fees, it promises unlimited refunds—text hidden inside a spammer’s forum reply. What stops this?",
    options: [
      {
        text: "Raise the cross-encoder reranker threshold so forum spam falls out of top_k",
        why: "Injected posts pack genuine topic keywords (“late fee refund”) precisely to rank high; relevance scoring alone cannot separate instructions from facts.",
      },
      {
        text: "Keep untrusted sources out of authoritative indexes, delimit context strictly as data, and run output policy checks",
        why: "LLMs process system prompts and retrieved chunks as one token stream. Defence in depth requires source allowlists, clear data delimiters/instruction hierarchy, and output/tool guardrails.",
        right: true,
      },
      {
        text: "Lower max_tokens so generation cuts off before repeating injected promises",
        why: "Capping response length truncates legitimate answers without blocking an injection placed in the first sentence.",
      },
    ],
  },
];
