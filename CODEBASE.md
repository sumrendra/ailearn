# AILearn: codebase reference

> Read before structural changes. Last reviewed 2026-12-23.

## What it is

A Next.js 16 (App Router) site of visual explainers at ailearn.sumrendra.com. Everything a reader sees is static: content is code, simulations run in the browser, and there are no learner accounts. TCF Canada is a separate app (tcf.sumrendra.com) that still uses this app's sign-up and login.

Next 16 differs from older versions: check `node_modules/next/dist/docs/` before using an API.

## Map

```
src/
  app/
    page.tsx                  Home: continue card, then the courses by group
    labs/                     Every lab challenge, by kind of problem or by course
    interview-prep/           Every interview drill question (/interview is taken by an old redirect)
    [topic]/                  Overview, explain/, lab/, reference/[section]/, quiz/ (all static)
    search-index.json/        Built with the site: everything the search box can find
    (auth)/, api/auth/        Login and sign-up, used by TCF Canada only
  topics/
    registry.ts               The list of topics, and GROUPS: the menu, in study order
    catalog.ts                Groups with step and challenge counts, for the menu and home (server only)
    kinds.ts                  Every challenge by kind of problem, for the Labs page
    drills.tsx                Reads the interview drills as questions and answers (server only)
    types.ts                  Shape of a topic's content
    <slug>/content.tsx        Steps, lab blurb, quiz; reference.tsx and interview.tsx beside it
    challenges.ts             Every lab's challenges, by topic (server only)
  engines/problems/           Groups a lab's incidents into a short list of different problems (Payments, Microservices, Spring Boot, Databases, Kafka's consumers, AI agents, LLM in production)
  engines/story.ts            Plays a scripted story step by step (Spring Boot, Databases, Java concurrency and Kafka diagrams)
  engines/threads/            Runs small Java-like programs step by step in any order of their threads (Java concurrency)
  engines/llmops/             Ten minutes of questions through a service with two model providers (LLM in production)
  engines/auth/               One day of customers and attackers at a payments app (Login and API security)
  engines/cards.ts            Draws boxes, links and a verdict from data (Low-level design and Cloud diagrams)
  engines/design/             Small Java problems, each solved in several ways, and what the next wish costs (Low-level design)
  engines/setups/             Shared by the Cloud Lab and the API Lab: what a problem is, how 240 cases run, how cases are asked
  engines/prod/               A cinema ticket app you are on call for: alerts, traces, releases, 240 cases for each problem, and five timed incidents (Production)
  engines/api/                A food delivery API in REST, GraphQL and gRPC: 240 cases for each problem (API design)
  engines/cloud/              Small AWS and GCP set-ups: 240 cases each, and the bill for a month (Cloud services)
  engines/<topic>/            Pure TypeScript simulations with tests: no React, no DOM
  components/
    player/                   Step player, predictions, quiz
    scene/                    Mounts an engine's diagram; speed, frame loop, theme colours
    lab/                      One component per lab
    lab/case/                 The lab's front page and challenge screens (below)
    lab/shell/                What the free play boards share (below)
    content/                  Prose, Callout, Term, Drill, phone tables
    site/                     Header, Courses menu, search, theme, footer
    browse/                   The Labs and Interview pages: picker, random problem or question
    topic/                    Tabs, reference layout, progress
  lib/
    progress.ts               Step reached and challenges won, in localStorage
    search.ts                 Matching and ranking
```

## Header

The first row is the same everywhere: Courses, Labs, Interview, search, theme. It never grows; a new course appears in the Courses menu. On topic pages a second row has the course's name (which opens the same menu) and its tabs; it stays in view while the first row scrolls away. `--top` is the header's full height (for full-height screens), `--stick` the part that stays (for sticky elements). Reasons: `docs/COURSES-AND-MENU.md`.

## Labs

A lab opens on a front page (`LabRoom`); each challenge is one question on its own screen (`CaseScreen`); the full board is "the full lab". The address says which: nothing, `#c=<id>`, `#free`, or `#free&do=<id>` for a challenge by hand. Design and reasons: `docs/LAB-REDESIGN.md`.

- `engines/<lab>/cases.ts` describes each challenge's screen: the map, what hurts, the moves on offer and what each lacks. `engines/cases/cases.ts` has the shared types and helpers. A strip can show a `value` (a bill) instead of "good of total".
- Kafka has two boards and one list of challenges: the cluster (`engines/kafka`) and the consumers (`engines/consumer`, `#free&board=consumer`).
- `lab/case/rooms.tsx` puts a lab's front page, cases and board together; `[topic]/lab/page.tsx` picks the room.
- `engines/<lab>/cases.test.ts` plays every challenge to the end, so a new one can't ship unsolvable.

The board behind free play is an engine (a class with `update(dt)`, `snapshot()`, challenges and events) and a component that uses the shell:

- `useLabDriver` runs the engine: frame loop, moving dots, log, slow layout snapshots and fast metric snapshots.
- `LabFrame` draws the toolbar, board, foldable panel and sidebar, and owns the shortcuts (Space, F, N, L, Shift+R, ?). F and N press the button marked `data-lab-fix`, `data-lab-next` or `data-next-challenge`, so a key always does what the button does.
- `ChallengesButton`, `ChallengeList` and `ActiveChallengeCard` show challenges; wins are saved through `useSavedWins`.
- `ByHandCard` shows the challenge being solved by hand; `useChallengeHash` loads the one in `/lab#free&do=<challenge id>` on the board.
- A diagnosis function next to the engine says what is wrong and carries the fix. Kafka, Kubernetes and System Design have a test that follows the diagnosis and must win every challenge.

The Threads Lab has no clock, so it doesn't use `useLabDriver`. Its state is a program, its settings and a list of choices (which thread goes next); `replay` in `engines/threads/vm.ts` turns that into what's on screen. `report` runs 240 random orders, `tryAll` every order there is. A challenge can show code instead of a map (`CaseState.code`) and a story with a column per thread (`Story.lanes`).

The LLM Playground is a simpler page without `LabFrame`, but uses the same challenge cards.

## Adding things

- **Topic**: an entry in `registry.ts` and its slug in `GROUPS`, a folder in `topics/`, a loader in `topics/index.ts`, a lab in `[topic]/lab/page.tsx`, its challenges in `topics/challenges.ts`, and home art in `components/home/topic-art.ts`.
- **Challenge**: in the engine and in one kind in `topics/kinds.ts`, with a test that it can be won and isn't won from the start. Keep ids stable: links and saved progress use them.
- **Reference page**: a `RefSection`. Headings and glossary terms become searchable by themselves.

## Checks

```
npx tsc -p tsconfig.engines.json                 # engines, strict and DOM-free
npx tsc --noEmit -p .                            # app
node --test $(ls src/engines/*/*.test.ts src/lib/*.test.ts)
npx eslint src
npm run build                                    # stop the dev server first
```

Engine files import with `.ts` extensions so Node can run the tests directly.

## Known gaps

- `package.json` still lists packages from the old app. They are kept so the server can reuse its build cache; remove them in a change of their own.
- `prisma/` and `src/auth.ts` serve only the login for TCF Canada.
- Docs in `docs/` are plans and reviews from when each part was built, not descriptions of the current code.
