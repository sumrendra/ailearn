# Topic 14: "Low-level design"

> Status: built 2026-12-28. Slug `low-level-design`, engine `src/engines/design`, lab "Design Lab". After Java concurrency in the menu.
> Why: the machine coding round had nothing on the site. See `GAPS-2026-12.md`.

**One-sentence model:** a good design is one where the next wish means a new class or a new line, not a search through old ones, and where a rule has one owner that nobody can go around.

## What the round judges

Understanding the problem, class design, code quality, extensibility, communication ([Hello Interview](https://www.hellointerview.com/learn/low-level-design/in-a-hurry/introduction), [delivery](https://www.hellointerview.com/learn/low-level-design/in-a-hurry/delivery)); working code first ([workat.tech](https://workat.tech/machine-coding/practice)). The most common mistake: patterns forced in where they add nothing. So the course also shows when *not* to use one.

Interview reports from Indian product companies name the round often, but they are anonymous posts and were read as search excerpts only. Treat them as a hint, not as a count.

## The lab

Fourteen problems, each a page of real Java that you can build in several ways. Two views:

- **Today:** 240 cases run through the code. Which go wrong, and why?
- **With the next wish:** what the wish changes. How many old classes have to be opened, how many lines, how many new classes.

`fee`, `split`, `status`, `rule`, `key`, `extras`, `tell`, `clock`, `win`, `gate`, `settle`, `single`, `plan`, `ship-it`.

**The code shown is real.** `scripts/check-design-java.mjs <empty folder>` writes every version the lab can show (1,136) and compiles it, and runs the finished car park. Run it after any change to `problems.ts` or `car-park.ts`. It needs a JDK.

## Explain (31 steps in 7 parts)

The round; from the text to classes; the next wish; states and events; tests, and two at once; patterns, used with care; the classics (states first, splitting a trip, one number per person, who has won, and the finished car park).

**Diagrams:** cards (who knows what), stories (two threads at one spot, a mail server that's down), and the plan of the round (90 minutes).

## Assumptions

- Lines and classes are counted from the code shown. A real project has more of both; the direction is the point.
- The plan problem's minutes are round numbers, not measurements.
- Compiled with Java 17 rules (records, switch expressions, sealed types).

## Left out on purpose

All 23 patterns, UML notation, frameworks in the solution, databases. Locks in depth are in Java concurrency.
