# Content Design

> Status: **direction agreed, samples built** (2026-12-14). This covers the content layer: what one topic is and how it's written. The app UI/UX redesign is the next phase and builds on this.
>
> Samples: [`explainers/`](../explainers/), a static site with two topics, [Kafka](../explainers/kafka/index.html) and [LLM internals](../explainers/llm-internals/index.html). Run it locally with `node explainers/serve.mjs` and open http://localhost:4310.

---

## 1. Why the old app didn't add up

| Old app | Effect on the learner |
|---|---|
| A lesson was a 22–26 min markdown article with ASCII diagrams | Read like a blog post. Nothing moved, so the learner had to build the mental model alone. |
| Practice lived elsewhere (`/flashcards`, `/quiz`, `/tutor`, `/interview`, `/challenge`) | Learning and checking happened in different places, so neither led anywhere. |
| 14 paths, ~92 lessons, one template | Breadth over depth. No topic got the care that makes it memorable. |
| Progress, XP, streaks, accounts | Complexity that measured scrolling, not understanding. |

## 2. Decisions

| Decision | Choice |
|---|---|
| Unit of content | **One topic = one page.** No course tree of chapters and lessons. |
| Spine of a topic | **One live diagram** (two or three only where the topic needs a different picture, e.g. Kafka's data flow vs replication). |
| Below the diagram | Reference sections that complete the topic: guarantees, configs, numbers, failure modes, test yourself, glossary. |
| Progress tracking | **None.** A topic is finished when you've read it. |
| Accounts | **None** for now. Can be added later if a real need appears. |
| AI tutor / interview / XP / streaks | **Removed.** |
| Theme | **Light by default**, dark as a toggle (remembered on the device). |
| Topics now | Kafka and LLM internals. |
| Distribution | Public, static, indexable by search engines. |

## 3. Principles

1. **One topic, one mental model.** Write the model in one sentence before anything else. It's shown at the top of the page.
2. **The diagram is the spine; the prose explains it.** Prose steps set diagram states; they never draw. The same picture grows across the page.
3. **Show, then name.** A behaviour is seen before its term is introduced.
4. **Predict before reveal.** At key moments the reader commits to an answer, then the diagram plays it out.
5. **Explain, then reference.** The walkthrough is read once; the reference sections are for coming back to. They live on the same page but are visually separate.
6. **Respect a professional.** No mascots, confetti, points. Concise, opinionated, accurate.
7. **Every page stands alone** for someone arriving from a search engine.

## 4. Anatomy of a topic page

A topic is one URL with five tabs, so nothing is a long scroll (revised 2026-12-14 after the first samples):

| Tab | What it is | Why |
|---|---|---|
| **Overview** | Title, promise, the one-sentence model, and a map of everything in the topic: every step title, the lab's challenges, every reference section | The bird's-eye view. Everything is one click away. |
| **Explain** | A step player: a short step card beside a large live diagram. ←/→ keys, a timeline grouped by part, an "All steps" outline, deep links (`#explain/7`) | Reading stays the size of one screen; the diagram never scrolls away. |
| **Lab** | A free-form master simulation of the whole system with controls on every component, an event log explaining every reaction, and auto-checked challenges | The "build and break it yourself" layer. Kafka: the Cluster Lab. LLM: the model playground. |
| **Reference** | Side index + one section at a time (`#reference/configs`) with prev/next | Look things up without scrolling past everything else. |
| **Quiz** | Scenario questions; every option explains itself | Check understanding. No scores stored. |

Explain budget: 8–12 steps per diagram, at most about 90 words a step, 1–3 diagrams per topic. If a topic needs more, split it.

Diagram speed is a site-wide setting (0.5× / 0.75× / 1× / 1.5×), default 0.75×. All simulations run on simulated time, so speed never changes behaviour.

## 5. Content building blocks

| Block | Purpose |
|---|---|
| `Hero` + `Model` | Title, promise, and the one-sentence mental model |
| `Part` + `Step` | Steps grouped into parts; each step sets its part's diagram state (`data-state` JSON) |
| `Scene` | A topic's diagram: simulation + SVG renderer + plain-English caption |
| `Predict` | Commit-then-reveal question that changes the step's diagram state |
| `Lab` | A master simulation with controls on every component, an event log, and auto-checked `Challenge`s |
| `Term` | Inline term with a hover/focus definition |
| `Callout` | Three kinds only: insight, pitfall, in production / misconception |
| `Table`, `Code`, `Figure` | Reference material |
| `Check` | Scenario question; every option has a "why" |
| `Glossary` | Definition list |

### How a scene works

Each scene is a class with three responsibilities and no lesson text:

1. **Simulate**: `update(dt)` advances a small model (Kafka partitions and consumers; brokers and ISR; the token loop).
2. **Render**: `render()` draws SVG from the model, reading theme colours from CSS variables.
3. **Describe**: `describe()` writes a caption in words: the accessible and indexable equivalent of the picture.

Steps only call `setState({...})`. That keeps the picture consistent across the page and makes new steps cheap to write.

## 6. Quality bar (a topic ships only if all hold)

- [ ] The one-sentence model is at the top and everything on the page serves it.
- [ ] Each diagram is **necessary**: without it the explanation stops working.
- [ ] At least one predict block targets a known misconception.
- [ ] Every check option has a "why", including the wrong ones.
- [ ] Facts and defaults are checked against current docs or model cards. Simulations say they're simplified, and where values are illustrative.
- [ ] Every diagram state has a caption that makes sense without the picture.
- [ ] Works with keyboard only and with reduced motion; light and dark both designed.
- [ ] The first screen makes sense to a stranger from search.

## 7. Search engines

- One clean URL per topic: `/kafka/`, `/llm-internals/`.
- Prose, tables and captions are real HTML; diagrams enhance them.
- `<title>` written for search ("…explained visually: …"); `LearningResource` structured data; canonical URL.
- No login wall. Static files, fast first paint.

## 8. What the samples taught us (inputs for the app redesign)

- **Phones need their own diagram layouts.** A 720-unit-wide SVG shrunk to ~340px has unreadable labels. The redesign should give each scene a compact portrait layout (fewer columns, larger text) rather than scaling it down.
- **Scenes are the expensive part; prose is cheap.** Building a topic is mostly building its scene. A small shared toolkit (lanes, cells, boxes, arcs, bars, banners) would make the third topic much faster.
- **Long scrolling pages tire readers.** Replaced with tabs plus a step player (see §4).
- **Readers want to experiment beyond the guided story.** Hence a separate Lab with a master simulation; the guided diagrams stay simple.
- **The app is now mostly static.** Next.js static export, Astro, or plain static files all fit; the database, auth and AI routes aren't needed for this experience.

## 9. Open questions for the redesign

1. Keep Next.js (static export) for the new site, or move to a lighter static setup?
2. Home page: just a list of topics, or a richer landing page?
3. What happens to the old paths and lessons? Retire them, or keep them unlisted until each is rewritten in this format?
4. Where it's deployed: replace the current AILearn app, or a new subdomain first?
