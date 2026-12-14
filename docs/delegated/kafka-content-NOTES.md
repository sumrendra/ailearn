# Notes: Kafka Topic Content Module

## What was done

- Created [`src/topics/kafka/content.tsx`](../../src/topics/kafka/content.tsx) as a server module (no `"use client"`) exporting `content: TopicContent`, populated verbatim from [`explainers/kafka/index.html`](../../explainers/kafka/index.html) against [`src/topics/types.ts`](../../src/topics/types.ts), [`src/topics/registry.ts`](../../src/topics/registry.ts) (`getTopic("kafka")!`), and [`src/components/content/index.tsx`](../../src/components/content/index.tsx).
- Mapped part scene IDs (`flowA` → `"kafka-flow"`, `replA` → `"kafka-replication"`), parsed `data-state` and `data-reveal` JSON payloads, converted `<em class="term" data-def="…">` to `<Term def="…">`, converted `.callout` blocks to `<Callout kind="insight" | "pitfall" title="…">`, wrapped reference section bodies in `<Prose>`, converted SVG attributes to JSX (`fontSize`, `fontFamily`, `textAnchor`, `strokeDasharray`), decoded `&amp;` → `&` in `"Retention & compaction"`, and rewrote `#lab` to `/kafka/lab`.
- Authored one-sentence search `description` strings (all ≤ 155 characters) for all 6 reference sections:
  - `guarantees` (128 chars)
  - `retention` (117 chars)
  - `when` (136 chars)
  - `configs` (127 chars)
  - `ops` (126 chars)
  - `glossary` (138 chars)
- Adapted HTML/JSX syntax without altering rendered text or structure:
  - Added `<thead>` and `<tbody>` wrappers inside `<table>` elements to satisfy React 19 / Next.js SSR DOM nesting (`.prose table` / `th` / `td` styles in `content.module.css` do not rely on direct-child selectors).
  - Omitted `class="fig"` on `<figure>` and `class="gloss"` on `<dl>` since `src/components/content/content.module.css` styles `.prose figure` and `.prose dl` directly (and `src/components/content/index.tsx` specifies the allowed class names).
  - Wrapped `// ...` comment strings in JSX string expressions inside `<pre><code>` to satisfy `react/jsx-no-comment-textnodes` while preserving exact whitespace and newlines.
  - Used `&apos;` and `&quot;` in JSX text nodes where needed for `react/no-unescaped-entities`.
  - Omitted `body` on the two prediction-only steps (Part 1 step 7 and Part 2 step 4), matching `StepDef.body?: ReactNode`.

## `scripts/check-kafka-content.ts` & Counts

- **Skipped `scripts/check-kafka-content.ts`:** Running `node` and `node --experimental-strip-types` on Node `v25.9.0` fails to import `.tsx` files (`ERR_UNKNOWN_FILE_EXTENSION Unknown file extension ".tsx"`), and `src/components/content/index.tsx` also imports `./content.module.css` which plain Node cannot resolve natively.
- **Count comparison (`src/topics/kafka/content.tsx` vs `explainers/kafka/index.html`):**

| Item | `src/topics/kafka/content.tsx` | `explainers/kafka/index.html` |
|---|---:|---:|
| Parts | 2 | 2 |
| Steps | 18 (9 + 9) | 18 (9 + 9) |
| Predict blocks | 2 (1 in Part 1, 1 in Part 2) | 2 |
| Reference sections | 6 | 6 |
| Quiz questions | 6 (18 options, 6 `right: true`) | 6 (18 options, 6 `data-right`) |
| Hero facts | 3 | 3 |
| Lab challenge items | 5 | 5 |
| Glossary entries | 16 | 16 |

- **Verification run:**
  - `npx tsc --noEmit` — passed (exit code 0).
  - `npx eslint src/topics/kafka` — passed (exit code 0, 0 errors, 0 warnings).
  - Transpiled and rendered `content.tsx` with `typescript.transpileModule` + `react-dom/server` (`renderToStaticMarkup`) in Node and diffed every step, predict, reference section (including `<pre><code>` byte-for-byte whitespace and inline SVG), quiz question/option, hero promise/facts, lab blurb/items, and footnote against `explainers/kafka/index.html` — all matched verbatim.

## Uncertainties

- **`footnote` with two `·` separators:** `explainers/kafka/index.html` line 495 reads `AILearn · Apache Kafka, explained visually · Diagrams and the lab are simplified simulations: rates and timeouts are scaled down so effects show in seconds.`. Following the brief literally ("The footer text after the first `·` separator"), `footnote` was set to `"Apache Kafka, explained visually · Diagrams and the lab are simplified simulations: rates and timeouts are scaled down so effects show in seconds."`. Note that `src/topics/types.ts` describes `footnote` as `"Small print in the footer, e.g. that simulations are simplified."`; if the app's footer template already supplies the topic subtitle, only the second clause might be desired.
- **`QuizQuestion.question` wrapper:** `QuizQuestion.question` is typed as `ReactNode` and the source uses `<p class="qq">...</p>`. Stored the question text directly as plain strings (valid `ReactNode`) without an outer `<p>` so the eventual Quiz renderer can wrap it in `<p>` without producing nested `<p>` elements.
- **`getTopic("kafka")!`:** Used the non-null assertion specified by the brief; both `tsc` and `eslint` accept it cleanly.
- **`<a href="/kafka/lab">`:** Kept `<a>` as instructed (`eslint` passed with no `@next/next/no-html-link-for-pages` diagnostic, though Next.js app-router pages may later decide whether `<Prose>`/step links stay plain `<a>` or enhance navigation).

## Source observations (kept verbatim, not fixed)

- **Lag formula phrasing (Part 1 Step 3 & Glossary):** Step 3's `<Term>` defines lag as `"the newest offset minus the group's committed offset, per partition"`, and the Glossary defines it as `"Latest offset minus committed offset: how far behind a group is."` In Kafka, consumer lag is `log-end-offset - committed-offset` where the log-end offset is the *next* offset to be written (newest message offset + 1), rather than the newest message's offset itself. Left verbatim as an intuitive shorthand.
- **Identical `data-state` in Part 2 Steps 1 & 2:** Both `"Every partition is stored three times"` and `"In-sync replicas and the high watermark"` use `{"acks":"all","rate":2}` (both narrate the same 3-replica steady-state scene). Left verbatim.
- **`linger.ms` default & throughput note (`configs`):** Lists `linger.ms / batch.size` default as `small / 16 KB` (`"Wait briefly to batch writes; 5–20 ms often multiplies throughput."`). In Kafka 3.x the default `linger.ms` was `0`, whereas Kafka 4.0 raised it to `5 ms`; `"small"` accommodates both, though `5–20 ms` multiplying throughput reflects a `0 ms` baseline more than `5 ms`. Left verbatim.
