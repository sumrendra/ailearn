# AILearn redesign: plan

> Status: **approved 2026-12-14**: decisions D1–D7 confirmed as recommended; Phase 0 done (Gemini pilot passed, see §5). Builds on [CONTENT-DESIGN.md](./CONTENT-DESIGN.md) and the samples in [`explainers/`](../explainers/).

## 1. Goal

Replace today's AILearn (dashboard, 14 paths, tutor, interview, quizzes, flashcards, XP) with a **lean, public, search-indexed site of visual explainers**. Launch with two topics built to the new standard: **Kafka** and **LLM internals**. Each topic gets Overview · Explain · Lab · Reference · Quiz, exactly as in the samples, rebuilt properly inside the app.

**Done means:**
- `/kafka` and `/llm-internals` live in production, matching the samples and readable on phones.
- Old URLs redirect sensibly and nothing 404s.
- Lighthouse ≥ 95 for performance, accessibility and SEO.
- TCF sign-up and login still work.

## 2. Key decisions (confirmed 2026-12-14)

| # | Decision | Recommendation | Why |
|---|---|---|---|
| D1 | Framework | **Keep Next.js 16, same repo, same Docker/Portainer deploy.** Topic pages are statically generated inside it. | The pipeline already works. TCF depends on this app's auth (D3). Static generation gives full HTML for SEO. |
| D2 | Old 14 paths / 92 lessons | **Retire them from the site.** Redirect old URLs (Kafka and LLM lessons → new topics, everything else → home). Source stays in git history as raw material for future topics. | Half-old, half-new would recreate the "nothing adds up" problem. |
| D3 | Accounts | **No accounts for learners.** Keep `/login`, `/signup` and `/api/auth/*` working but unlinked, because **tcf.sumrendra.com sends new users to `ailearn.sumrendra.com/signup`** and shares the login cookie and secret. | Removing them would break TCF sign-up. Moving account creation into TCF can be a separate task later. |
| D4 | Database | **No schema changes now.** Only the auth tables stay in use. Drop unused tables later, after a backup, as a separate step. | Avoids any risk to TCF users during the redesign. |
| D5 | URLs | `/kafka` (overview), `/kafka/explain`, `/kafka/lab`, `/kafka/reference/<section>`, `/kafka/quiz`. Same pattern per topic. | Real routes instead of hash tabs: every reference section is its own indexable page ("Kafka acks explained"). |
| D6 | Styling | Port the samples' design tokens to a global stylesheet + CSS modules. No Tailwind in new code. | The samples already *are* the design system. |
| D7 | Theme | Light default, dark toggle, speed setting (0.75× default), both stored on the device. | As agreed. |

## 3. Architecture

```
src/
  app/
    layout.tsx                 root: fonts, tokens, theme script (no flash), header
    page.tsx                   home: intro + topic cards
    [topic]/
      layout.tsx               topic header + tabs (Overview · Explain · Lab · Reference · Quiz)
      page.tsx                 Overview (generated from the topic's content)
      explain/page.tsx         step player
      lab/page.tsx             the topic's lab
      reference/[section]/page.tsx
      quiz/page.tsx
    (auth)/login, (auth)/signup, api/auth/*      kept for TCF, not linked
    sitemap.ts, robots.ts, opengraph-image per topic
  topics/
    kafka/      topic.ts (meta + one-sentence model) · explain.mdx · reference/*.mdx · quiz.ts
    llm-internals/   same shape
  engines/                     framework-free TypeScript, unit-tested
    kafka/flow.ts · kafka/replication.ts · kafka/cluster-lab.ts · llm/generation.ts
  components/
    player/  (StepPlayer, Timeline, Outline, Step, Predict)
    scene/   (SceneCard: mounts an engine, speed/pause, caption)
    lab/     (KafkaClusterLab UI, LlmPlayground UI)
    content/ (Term, Callout, Table, Quiz, Glossary)
  styles/tokens.css, globals.css
```

- **Topic registry:** adding a topic means adding a folder under `src/topics/` and its engines. Home, sitemap, Overview maps and redirects read from the registry.
- **Engines** keep the sample design: `setState` / `update(dt)` / `render()` / `describe()`. They become typed classes with no DOM or React imports except the SVG target. React only mounts them. This makes them testable, and lab challenge logic can be checked in unit tests.
- **Steps** are written in MDX: `<Part title scene="flow"><Step state={{…}}>…</Step></Part>`. Step text, captions, reference and quiz are server-rendered HTML; only the diagrams hydrate.

## 4. Phases

Each phase ends with a working build. Sizes are relative effort (S/M/L).

| Phase | Work | Size | Done when |
|---|---|---|---|
| **0. Decisions + Gemini pilot** | You confirm §2. One bounded task goes to Gemini via Antigravity (§5) and I review it. | S | Decisions confirmed. We know whether delegation is reliable. |
| **1. Foundation** | `redesign` branch. New root layout, tokens, header, theme + speed, home page. Remove old routes and UI (dashboard, learn, lessons, tutor, interview, quiz, flashcards, notes, challenge, map, search, settings, their APIs). Keep auth for TCF. Redirects from old URLs. | M | App builds; home renders; old URLs redirect; TCF login still works locally. |
| **2. Topic framework** | Topic registry, topic layout with tabs, Overview generator, StepPlayer (timeline, outline, keys, `#step` links), Predict and Quiz blocks, reference routes, MDX pipeline (`@next/mdx`). | L | A test topic with dummy steps works end to end. |
| **3. Engines in TypeScript** | Port flow, replication, cluster lab and LLM generation from the samples; add unit tests (e.g. Black Friday needs exactly 4 partitions and 4 consumers; `acks=1` + leader kill can lose acknowledged writes; `acks=all` never does). | L | `tsc` clean, tests green, behaviour matches the samples. |
| **4. Content** | Kafka and LLM content into MDX/TS, unchanged from the samples. Fact re-check of all defaults and numbers. | M | Both topics complete in the app, text identical to the samples. |
| **5. Phones + accessibility** | A compact portrait layout for each diagram (bigger labels, fewer columns). Keyboard paths, focus order, reduced motion, screen-reader captions. | M | Readable at 375px; keyboard-only walkthrough works. |
| **6. SEO + performance** | Per-page metadata, `LearningResource` JSON-LD, sitemap, robots, OG images from the diagrams, lazy-hydrated scenes. | S | Lighthouse ≥ 95; every page has unique title/description. |
| **7. Cleanup + deploy** | Remove unused dependencies (AI SDKs, pglite, hyperformula, recharts, d3-force…), update CODEBASE.md, Docker build. Deploy via Portainer **with your go-ahead**, keeping the previous image as rollback. | S | Live at ailearn.sumrendra.com; TCF sign-up/login verified on production; rollback tag recorded. |
| **8. Next topics** | Authoring guide and checklist. New topics drafted from old lesson material, then reviewed against the quality bar. | ongoing | Third topic follows the guide without framework changes. |

Phases 2 and 3 can run in parallel: the framework here, the engine ports with Gemini (§5).

**Progress (2026-12-14):**
- **Phase 1 done** on branch `redesign`. The old app is removed; auth is kept for TCF. New tokens, header, theme, home page and 404. Old URLs redirect; the redirect guard only allows sumrendra.com. Build, tsc and lint are clean, and it was checked in the browser.
- **Phase 3 engines done** by Gemini, all accepted: replication (pilot), flow, LLM generation, and the cluster lab simulation (headless, with a snapshot API for the React UI).
  - Each matches the sample frame by frame in differential tests with seeded randomness, apart from documented bug fixes.
  - 62 unit tests (`node --test "src/engines/**/*.test.ts"`).
  - Gemini found and fixed 13 sample bugs; see `docs/delegated/*-NOTES.md`.
- **Phase 2 done** (with most of Phase 4 and the lab UI):
  - Topic routes: overview, explain, lab, reference/[section] and quiz, all statically generated (31 pages), plus the sitemap and robots.txt.
  - Step player, scene card (server-rendered first frame), Predict and Quiz blocks, and the LLM playground.
  - Delegated to Gemini: verbatim Kafka and LLM content modules (`src/topics/*/content.tsx`) and the Kafka Cluster Lab React UI. Both were verified in the browser, including a Black Friday challenge won through the UI.
  - Content authoring note: Next's JSX compiler drops a space next to an inline tag when the text also contains an HTML entity (e.g. `</strong> alice&apos;s`). Write spaces around inline tags explicitly as `{" "}`; the content files now do.
- **Deployed 2026-12-14** (`main` = `089ab75`, live at ailearn.sumrendra.com; rollback tag `pre-redesign`).
- **Topic 3: System design ("How systems scale")** built the same day:
  - **Built here:** the scaling engine (fluid queueing model + 5 lab challenges, all proven solvable in tests) and 17 explainer steps whose numbers are checked against the model.
  - **Gemini:** the SVG renderer, the Capacity Lab UI, and the reference + quiz (fact-checked).
- **Next:** Phase 5 (portrait diagram layouts for phones, accessibility pass), more topics (interview framework, real-time systems, case studies, RAG, …).

## 5. Using Gemini (Antigravity) for code generation

**What's available:** Antigravity has a local command, `~/.gemini/antigravity/bin/agentapi`, that starts an agent conversation (`new-conversation --model=pro "<brief>"`) and reports its status. That lets me hand a task to Gemini from here, running in your Antigravity on your plan.

**Unknowns, settled by the pilot:** which folder the agent works in, how reliably it follows a precise brief, and how good the TypeScript it produces is.

**How delegation works:**
1. **Isolation.** Each task gets its own git worktree and branch (`gemini/<task>`). Gemini never touches my working copy, never commits to `redesign`, never deploys.
2. **Briefs.** Each brief is self-contained: the files to read, the files it may create, the exact interface to implement, tests that must pass, and what is out of scope.
3. **Review.** I review every diff, run typecheck, tests and the browser, then merge or fix. Nothing merges unreviewed.
4. **Fallback.** If the pilot or any task comes back poor, I do that work here and stop delegating that kind of task.

| Good fit for Gemini (well-specified, checkable) | Stays here (judgement, integration, risk) |
|---|---|
| Porting each engine from the sample JS to typed TS against an interface I write | Framework: layout, routing, player, design system |
| Unit tests for engines, from scenarios I list | Engine interfaces and the lab's UX |
| Converting sample HTML content to MDX/TS **verbatim** | Fact-checking content; reviewing all Gemini output |
| Portrait layouts for diagrams, to a spec | Auth/TCF safety, redirects, deployment |
| First drafts of future topics from old lessons | Final edit of any content |

**Pilot (Phase 0):** port `ReplicationScene` (sample `assets/kafka.js`) to `src/engines/kafka/replication.ts` with typed state and unit tests for the three durability rules (`acks=1` can lose, `acks=all` can't, `min.insync` rejects). It's small, self-contained and fully checkable. It should take Gemini one session and me a quick review.

### Pilot result (2026-12-14): passed

Gemini (via `agentapi`, model "pro") ported `ReplicationScene` in about 5 minutes, in worktree `../ailearn-wt-replication`, branch `gemini/replication-engine` (uncommitted).

- **Followed the brief:** only permitted files touched; no installs or commits.
- **Tests and types:** 14 tests (10 required + 4 of its own) pass; `tsc` strict is clean, with no `any`.
- **Differential check against the original sample:** 8 of 9 scenarios are identical frame by frame (stats, leader, ISR, high watermark, caption, SVG). The 9th differs only because of a genuine bug fix.
- **Found and fixed 2 real bugs** in the sample (HW only refreshed during render; writes stranded after an offline partition recovered) and documented them.

**Decision:** delegate the remaining engine ports (flow, LLM generation, cluster lab) and verbatim content conversion. The workflow that worked:
1. Worktree + branch per task.
2. Interface file and brief written by me.
3. `agentapi new-conversation` with `ANTIGRAVITY_LS_ADDRESS` / `ANTIGRAVITY_CSRF_TOKEN` read from `~/.gemini/antigravity/daemon/hub_*.json`.
4. Wait for its notes file.
5. Gemini's tests + `tsc` + a differential test against the sample.
6. Review, then merge.

Note: `node --test` needs a file glob (`"src/engines/kafka/*.test.ts"`), not a directory, on Node 25.

## 6. Risks

| Risk | Mitigation |
|---|---|
| Breaking TCF sign-up/login | Auth routes untouched; a local check in Phase 1, a production check in Phase 7. |
| Next.js 16 differs from familiar APIs | Read `node_modules/next/dist/docs` per feature (MDX, metadata, static params) before using it. |
| Delegated code subtly wrong | Isolated worktrees, tests that encode behaviour, review before merge, pilot first. |
| Losing what made the samples good during the port | Samples stay as the visual and behavioural reference; side-by-side check per topic. |
| Old bookmarks / search results break | Redirect map in Phase 1; verified in Phase 7. |

## 7. What I need from you

1. Confirm or change decisions **D1–D7**.
2. OK to run the **Gemini pilot**: I start one Antigravity conversation via `agentapi`, working only in a separate git worktree. Antigravity needs to be running.
3. The new site replaces the current one at **ailearn.sumrendra.com** (TCF already links there). Say if you'd rather launch on a different address first.
