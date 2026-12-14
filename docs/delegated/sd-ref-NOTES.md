# Notes: System Design Reference & Quiz (`src/topics/system-design/reference.tsx`)

## What was built

- Created [`src/topics/system-design/reference.tsx`](../../src/topics/system-design/reference.tsx) as a server module (no `"use client"`), exporting:
  - `reference: RefSection[]` — 6 sections in the exact requested order, each wrapped in `<Prose>` with a one-sentence search `description` (`<= 155` chars):
    1. `numbers` — `"Numbers worth knowing"` (244 words; description 136 chars)
    2. `caching` — `"Caching patterns"` (287 words; description 124 chars)
    3. `load-balancing` — `"Load balancing"` (215 words; description 121 chars)
    4. `databases` — `"Scaling databases"` (291 words; description 133 chars)
    5. `async` — `"Queues and async work"` (208 words; description 138 chars; links to `/kafka`)
    6. `glossary` — `"Glossary"` (248 words; description 144 chars; 17 `<dt>`/`<dd>` terms)
  - `quiz: QuizQuestion[]` — 6 scenario questions (`Bottleneck`, `Caching`, `Write scaling`, `Headroom`, `Async work`, `Cold cache`), 3 options each (18 total), each with a `why` explanation and exactly one `right: true`.

## Decisions

- **Format and components:** Followed [`src/topics/kafka/content.tsx`](../../src/topics/kafka/content.tsx) and [`src/components/content/index.tsx`](../../src/components/content/index.tsx), favouring scannable tables and bullet lists over long paragraphs, and keeping all 6 sections under ~300 words (`208–291` words).
- **Vocabulary alignment with `ScalingEngine`:** Used the simulator's terms (`p50`/`p99`, `utilisation`, `bottleneck`, `hit ratio`, `cold cache`, `replicas`, `replication lag`, `shards`, `hot key`, `queue`, `workers`, `headroom`, `N+1`).
- **Glossary phrasing:** Combined `p50 / p99` and `Horizontal / vertical scaling` into single `<dt>` entries (matching `Leader / follower` in Kafka and `Prefill / decode` in LLM internals), and titled `N+1` as `N+1 capacity` to avoid confusion with ORM N+1 queries.
- **Spelling consistency:** Used British forms (`utilisation`, `maths`, `serialisation`, `fibre`) consistent with [`src/engines/system/scaling.ts`](../../src/engines/system/scaling.ts) and the existing topics, while keeping `Same-datacenter round trip` as phrased in the brief.
- **Plain string quiz questions:** Stored `QuizQuestion.question` as plain strings (matching Kafka) rather than `<p>` wrappers so `Quiz.tsx`'s `.qq` container styles them directly without nested `<p>` tags.
- **Explicit JSX spaces:** Added `{" "}` around all inline tags (`<strong>`, `<code>`, `<Link>`) and verified via `renderToStaticMarkup` that no words run together in rendered HTML.
- **Next.js typegen for `tsc`:** In this fresh worktree, neither `.next/` nor `next-env.d.ts` existed, so `npx tsc --noEmit` initially failed on `PageProps`/`LayoutProps` in existing `src/app/[topic]/**` files. Ran `npx next typegen` (creating only gitignored `.next/` and `next-env.d.ts`) so `npx tsc --noEmit` checks the full project cleanly.

## Numbers and claims that are approximations or context-dependent

- **Main memory (RAM) read (`~100 ns` / `0.0001 ms`):** Classic order-of-magnitude figure for DRAM access on CPU cache miss; actual DRAM latency varies (~50–100+ ns across DDR4/DDR5 and NUMA topologies), and application allocations add runtime overhead.
- **Local NVMe SSD read (`~20–100 µs` / `0.02–0.1 ms` for 4 KB):** Order of magnitude for *local* NVMe flash at low queue depth; SATA SSDs (~0.1–0.5 ms), network-attached cloud block volumes (which add a datacenter network hop), and heavily queued drives are slower.
- **Same-datacenter round trip (`~0.5 ms`):** Representative intra-AZ / same-rack TCP/RPC round trip; cross-AZ round trips (~0.5–2 ms), TLS handshakes, and request processing make real service calls slower.
- **Cross-continent round trip (`~50–150 ms`):** Covers typical continental spans (e.g. US coast-to-coast ~60–80 ms) through transoceanic routes (~100–180 ms, such as Virginia–Tokyo ~150 ms noted in `old-system-design-lessons.ts`), governed by fiber propagation (~200,000 km/s) and routing hops.
- **Peak factor (`2–5×` daily, `5–10×` bursts):** Rule-of-thumb multipliers; real peak-to-average ratios depend heavily on timezone spread and event bursts (e.g. `old-system-design-lessons.ts` cites 5–10× for social bursts).
- **Worked example storage (`~365 GB/year` raw → `~1–2 TB` with indexes and three copies):** Raw calculation (`10⁶ writes/day × 1,000 B × 365 = 365 GB/year` decimal, ~340 GiB) is exact for 1 KB records, whereas `~1–2 TB` is an illustrative ballpark since index size varies widely with row layout and secondary index count.
- **Consistent hashing remap (`~1/N` keys):** Exact expected key movement is `1/(N+1)` on adding a node and `1/N` on removing one (assuming well-balanced virtual nodes); `~1/N` is used as a compact shorthand.
- **SQL vs NoSQL table scope:** Covers the three primary operational families (`SQL`, `Key-value / wide-column`, `Document`) and leaves out specialised engines (search, time-series, graph) and distributed SQL systems to keep the section concise.

## What could not be verified

- **Live route rendering (`/[topic]/reference/[section]` and `/[topic]/quiz`):** Because `src/topics/system-design/content.tsx`, `src/topics/registry.ts`, and `src/topics/index.ts` are outside this brief's scope (and untouched), the Next.js page routes and browser visual layout/table wrapping for `system-design` could not be rendered in a running app.
- **Checks run after the final edit:**
  - `npx tsc --noEmit` — passed (exit code `0`).
  - `npx eslint src/topics/system-design` — passed (exit code `0`, 0 errors, 0 warnings).
  - Node verification script (TypeScript `transpileModule` + React `renderToStaticMarkup`) — verified 6 reference sections (`208–291` words each, descriptions `121–144` chars, 17 glossary terms, 0 inline spacing defects) and 6 quiz questions (18 options, 1 `right: true` and 3 `why` explanations per question).
