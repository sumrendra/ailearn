# RAG Explain Scene — Implementation Notes

## What was built

- **`src/engines/rag/scene.ts`**: `RagScene implements Engine<RagSceneState>` (`viewBox = "0 0 720 420"`), exposing `setState`, `update`, `render`, `view`, `metrics`, and `describe`, plus `RagSceneState`, `RagSceneView`, `RagSceneMetrics`, and supporting view types.
  - `setState` merges `config` onto `DEFAULT_CONFIG`, resolves `question` against `QUESTIONS` (or treats it as free text), constructs a `RagIndex` from the merged `config` and `indexed` state, computes the deterministic `Trace`, builds the immutable scene view, and resets the clock.
  - `update(dt)` drives the staged reveal clock and wraps modulo `loopS` (default `9 s`):
    - `0–1.2 s`: Sources → chunks (chunks involved in the answer pulse);
    - `1.2–2.6 s`: question star appears in the vector space with rays and rings on the top-`k` dense neighbours;
    - `2.6–4.0 s`: ranking columns fill in top-down with a dashed cutoff line under row `k`;
    - `4.0–5.4 s`: selected chunks slide into the prompt context window as the token meter fills;
    - `5.4–6.6 s`: answer text, verdict pill, citations, and `why` appear;
    - hold until `loopS`, then wrap to `0`.
  - Under `EngineOptions.reducedMotion`, `render()` uses `revealT = 6.6` immediately on the first frame.
  - `metrics()` returns `{ verdict, topRelevance, contextTokens, k, latencyMs, costPer1k, goldRank }`, where `goldRank` is the minimum non-null `retrievedRank` across `trace.goldTrail` (or `null`).
  - `describe()` summarizes the question, candidate/prompt chunk counts, answer status, verdict, and `trace.why`.
- **`src/engines/rag/scene-render.ts`**: Pure `renderRag(view, theme)` SVG renderer inside `0 0 720 420` with full `& < > "` escaping and zero DOM or randomness dependencies:
  - **Sources (`x 12–168, y 30–410`)**: up to 12 document cards with truncated titles, chunk ticks (context chunks highlighted, involved chunks pulsing during `0–1.2 s`), `"old"` tag on superseded docs, padlock + `"lock"` tag on restricted docs (faded with strikethrough when `config.aclFilter` filters them out), `"community"` tag on the forum doc, and warning styling on `escalation-ortega` when deleted in `live` while still present in `indexed`.
  - **Vector space (`x 182–420, y 30–250`)**: framed `188 × 188` square scatter with faint concept landmarks (`refund`, `dispute`, `tier`, `payout`, `error`, `incident`, `salary`), document-coloured chunk dots, dense top-`k` rings, and the question star (`data-question-star="true"`).
  - **Ranking (`x 182–420, y 262–410`)**: up to 3 columns (`Dense`, `Keyword`, `Fused`, `Reranked`), top 6 rows with `docId#n` labels, score bars, `★` on gold-fact chunks, and a dashed cutoff line under row `k` (or SQL / semantic-cache stand-in cards when bypassed).
  - **Prompt context (`x 432–708, y 30–300`)**: token meter plus `k` chunk cards in prompt order (sized adaptively so `k = 12` fits cleanly with title, ~60-char snippet, token count, and `★`), `"lost in the middle"` shading for middle slots when `k > safeK` (`4` small / `10` large), red `"untrusted instruction"` tag on the injection doc when `guard` is off, and SQL / cache stand-ins when bypassed.
  - **Answer (`x 432–708, y 310–410`)**: wrapped answer text, colour-coded verdict pill (`correct` = `ok`, `declined` = `muted`, `stale`/`missed` = `warn`, `hallucinated`/`leak`/`injected`/`cache-wrong`/`wrong` = `bad`), up to 3 citation chips when `cite` is on, and wrapped `why` text.
  - **Banner & focus**: top-centre priority pill banner (revealed once its causal stage arrives) and `0.35` opacity dimming on zones outside `focus`.
- **`src/engines/rag/scene.test.ts`**: 10 tests covering all 8 brief scenarios plus injection, semantic-cache hit, stale deletion warning, focus dimming, text/theme escaping, and static checks ensuring no `Math.random`, DOM, or Node globals in `scene.ts` / `scene-render.ts`.
- **`scripts/rag-scene-preview.mjs` & `docs/delegated/rag-scene-preview.html`**: Standalone light-theme HTML gallery (no external or inline scripts) rendering the 6 preview scenarios (7 SVG panels, showing both Dense and Hybrid in card 2).

## Design decisions

1. **No changes to `pipeline.ts`, `corpus.ts`, or `lab.ts`**: `conceptOf`, `tokens`, and `CONCEPT_XY` were already exported, so the 2-D question coordinate calculation (`computeXy`) was reproduced directly in `scene.ts` without modifying `pipeline.ts`.
2. **Semantic cache support (`cfg.cache === true`)**: `answer()` disables caching when `ctx.cache` is `null` and `CacheEntry` is unexported in `pipeline.ts`. When `cfg.cache` is enabled in `RagSceneState`, `setState` runs `evaluate(cfg, index, live)` (deterministic, ~4 ms) so known `QUESTIONS` (like `q-card-window-2` and `q-e4033`) populate and hit the cache identically to `RagLab`, and free-text queries check against that populated cache. When `cfg.cache` is `false` (default), `setState` calls `answer()` once directly.
3. **Default `lists` derivation**: When `lists` is omitted, `dense` renders `["dense"]` (or `["dense", "reranked"]`), `keyword` renders `["keyword"]` (or `["keyword", "reranked"]`), and `hybrid` renders `["dense", "keyword", "fused"]` (or `["dense", "keyword", "reranked"]` when `rerank` is on).
4. **Banner reveal gating**: Answer-stage banners (e.g., `"Declined: nothing relevant enough"`) reveal at `t >= 5.4 s` during animated playback so early frames (`t = 0.5 s`) do not spoil the verdict ahead of the Answer zone.

## Verification & unverified items

- Verified with `node --test "src/engines/**/*.test.ts"` (204/204 passing across 6 suites, including all 42 tests in `src/engines/rag/*.test.ts`), `npx tsc -p tsconfig.engines.json` (exit 0), `npx eslint src/engines/rag` (exit 0), and programmatic SVG attribute/rect/circle bounds sweeps across all 25 questions and extreme `k = 12`, `fixed / 16` configurations as well as all 7 panels in `docs/delegated/rag-scene-preview.html`.
- **Not verified visually in a browser**: No browser screenshot inspection was performed on `docs/delegated/rag-scene-preview.html`; visual balance and typography should be checked by opening the HTML file in a browser.
