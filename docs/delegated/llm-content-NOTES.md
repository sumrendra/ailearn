# Notes: `llm-internals` Content Module

## What was done

- Created [`src/topics/llm-internals/content.tsx`](../../src/topics/llm-internals/content.tsx) as a server module (no `"use client"` directive) exporting `export const content: TopicContent`.
- Mapped all sections verbatim from [`explainers/llm-internals/index.html`](../../explainers/llm-internals/index.html) against [`src/topics/types.ts`](../../src/topics/types.ts), [`src/topics/registry.ts`](../../src/topics/registry.ts), and [`src/components/content/index.tsx`](../../src/components/content/index.tsx):
  - `meta`: `getTopic("llm-internals")!`.
  - `promise` and `facts`: extracted from `.promise` and `.meta span` in the Overview hero.
  - `parts`: mapped both `.part` containers (`"One step"` and `"The loop"`), setting `scene: "llm-generation"` for `data-scene="llmA"`, parsing every `data-state` JSON object, converting `<em class="term" data-def="…">` to `<Term def="…">`, converting Step 7 (`"Temperature"`) to `predict` (with `body` omitted and `data-reveal` parsed), and rewriting `#lab` in Step 12 to `/llm-internals/lab`.
  - `lab`: extracted `blurb` and `items` from the Overview's Playground card.
  - `reference`: converted all 6 `<section>` entries in order (`phases`, `numbers`, `training`, `sampling`, `failures`, `glossary`), wrapping content after `<h2>` in `<Prose>`, converting `.callout.insight` to `<Callout kind="insight" ...>` and `.callout` to `<Callout kind="note" ...>`, and adding a one-sentence `description` (`<= 155` characters; lengths 129–141) to each section.
  - `quiz`: mapped all 6 quiz questions and 18 options with `why` and `right: true`.
  - `footnote`: extracted the footer text after the first `"·"` separator.
- Ran `npx tsc --noEmit` and `npx eslint src/topics/llm-internals` — both exited 0 with no errors or warnings.

## Node check script (`scripts/check-llm-internals-content.ts`)

- Skipped creating `scripts/check-llm-internals-content.ts` because plain Node (`v25.9.0`, both directly and with `node --experimental-strip-types`) cannot import `.tsx` / JSX modules (`ERR_UNKNOWN_FILE_EXTENSION Unknown file extension ".tsx"`), and [`src/components/content/index.tsx`](../../src/components/content/index.tsx) also imports `./content.module.css`.
- Counts verified via in-memory TypeScript (`jsx: ReactJSX`) transpilation and evaluation against [`explainers/llm-internals/index.html`](../../explainers/llm-internals/index.html):

| Item | Source (`explainers/llm-internals/index.html`) | Module (`src/topics/llm-internals/content.tsx`) |
|---|---|---|
| Parts | 2 | 2 |
| Steps | 12 (7 in Part 1, 5 in Part 2) | 12 (7 in Part 1, 5 in Part 2) |
| Predict blocks | 1 (Step 7: `"Temperature"`) | 1 |
| Reference sections | 6 (`phases`, `numbers`, `training`, `sampling`, `failures`, `glossary`) | 6 |
| Quiz questions | 6 (18 options, 6 `data-right`) | 6 (18 options, 6 `right: true`) |

## Conversion choices / uncertainties

- **Table `<thead>` / `<tbody>` wrappers:** The source HTML places `<tr>` directly inside `<table>`. Wrapped header rows (`<th>`) in `<thead>` and body rows (`<td>`) in `<tbody>` (and `<tbody>` alone for the headerless "Rules of thumb" table in `numbers`) to satisfy React 19 DOM nesting rules without altering text or styling.
- **Glossary `<dl>` class:** Dropped `class="gloss"` on `<dl>` in `glossary`, because [`src/components/content/content.module.css`](../../src/components/content/content.module.css) styles `.prose dl` directly and [`src/components/content/index.tsx`](../../src/components/content/index.tsx) specifies plain `<dl>` inside `<Prose>`.
- **JSX entity escaping:** Used `&apos;` and `&quot;` in JSX text nodes (matching [`src/app/not-found.tsx`](../../src/app/not-found.tsx)) to satisfy `react/no-unescaped-entities` under `eslint-config-next`, while keeping decoded `'` and `"` in all TypeScript string values (`def`, `title`, `options`, `why`, `promise`, `facts`, `lab`, `footnote`).
- **Overview `lab` vs `#lab` lede:** Followed the brief (`The Overview's Lab/Playground card`), using the Overview card's `<p>` rather than the `#lab` view's `.lede` paragraph.
- **`footnote` separator:** Followed the brief (`after the first "·" separator`), keeping `"How an LLM writes, explained visually · The diagram's probabilities are hand-written for illustration; architecture numbers are from published model cards."` intact after `"AILearn · "`.

## Observations on the source (left verbatim)

- In `reference` (`sampling`), the `top_p` row writes `<code>top_p</code>` in column 1 and hyphenated `top-p` in column 3 (`0.9–1. Usually tune temperature <em>or</em> top-p, not both`), and the `Frequency / presence penalty` row is plain text rather than `<code>`.
- In Step 7 (`Temperature`) `predict.why`, `"Thin marks show the original probabilities."` holds in [`LlmEngine.render()`](../../src/engines/llm/generation.ts) for all kept tokens (`!d.cut` and `|p - base| > 0.005`), though once `temp: 0` is revealed, all non-top tokens become `cut: true` (`topP = 1`), so only the top token displays a thin original-probability mark.
