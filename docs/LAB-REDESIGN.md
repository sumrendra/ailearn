# Lab redesign (2026-12-23)

The labs were right but too busy: the first screen had 12 to 45 controls and up to 446 words. This change starts from what a learner does, not from what the engine can show.

## What a lab is now

1. **Front page** (`/lab`): the lab's name, one sentence, one "Start here" card, the list of challenges, and a link to the full lab.
2. **Challenge** (`#c=<id>`): one question on its own screen. What is wrong, a small map with the trouble in red, and 3 to 5 changes to choose from, some right and some tempting. Each choice changes real settings and replays the real simulation. Hints come in two stages.
3. **Full lab** (`#free`): the full control room, with every setting. Every challenge in every lab also opens there with "Do it by hand" (`#free&do=<id>`). (Until 2026-12-23 five labs lacked this; the owner missed it.)

First screen, live site before against front page after, at 1280 × 800:

| Lab | Controls | Words |
|---|---|---|
| AI agents | 44 → 7 | 446 → 116 |
| RAG | 45 → 7 | 425 → 125 |
| Payments | 41 → 8 | 373 → 90 |
| Kubernetes | 33 → 8 | 330 → 99 |
| Kafka | 30 → 8 | 227 → 107 |
| Microservices | 30 → 8 | 410 → 131 |
| Spring Boot | 27 → 8 | 408 → 122 |
| System design | 21 → 8 | 221 → 110 |
| LLM | 12 → 7 | 177 → 110 |

## Why

- Show the few things needed now and keep the rest one click away: [progressive disclosure, NN/g](https://www.nngroup.com/articles/progressive-disclosure/).
- A simple opening screen, one obvious action, and limits that make every try informative: [implicit scaffolding, PhET](https://arxiv.org/pdf/1306.6544).
- Beginners learn more from guided problems; experts are slowed down by the guidance, so the full lab stays: [expertise reversal](https://en.wikipedia.org/wiki/Expertise_reversal_effect).

## Rules for a challenge

- A wrong move says why it isn't enough, from what the simulation did.
- "Show me the move" must always lead to the solution.
- It is solved exactly when every goal is ticked.
- At most about 5 moves, except the "ship it" and "design it" ones, which are checklists.
- `cases.test.ts` in each engine plays every challenge and checks these.
