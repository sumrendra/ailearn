# AILearn: PRODUCT.md

> Strategic design context. Update when the product changes, not for surface tweaks.

## Register

**Product.** AILearn is a public site of visual explainers. The explainer, the lab and the reference are the product; there is almost no marketing surface (the home page is a list of topics with one sentence above it).

## Users

Working software and AI engineers, mostly preparing for interviews or closing a specific gap ("I need to really understand consumer groups"). They come after work, for 20 to 60 minutes, focused and a little tired. Many use a laptop, some a phone.

They want: one clear answer, a picture that moves, something to break with their own hands, and the questions interviewers really ask.
They don't want: cheerleading, points and streaks, long prose, or an account.

## What a topic is

One topic is one set of pages: **Overview**, **Explain** (short steps beside a live diagram), **Lab** (a simulator with interview-style challenges), **Reference** (look-up pages, an interview drill, a glossary) and **Quiz**. Eight topics are live; `src/topics/registry.ts` is the list.

## Principles

1. **The lab is the main value.** It has an entry point ("Start the first challenge"), a plain diagnosis of what is wrong, one button that does or points at the fix, and nothing important hidden.
2. **Every problem shown comes with a fix.** An Explain step that shows a failure has a "How to fix it" box.
3. **Not too much, not too little.** Prefer one precise sentence over a paragraph.
4. **Honest simulations.** Labs run on tested engines. Where numbers are simplified or invented, the page says so.
5. **No accounts for learners.** Progress (step reached, challenges won) stays in the browser. Accounts exist only for the separate TCF Canada app.
6. **Keyboard works everywhere.** `/` searches, arrows move steps, and every lab shares the same shortcuts (`?` lists them).

## Voice

Quiet, technical, plain. Short words, contractions, no hype. Say what happens, then why.

## Anti-references

Course marketplaces (Udemy, Coursera), gamified learning (Duolingo), generic AI-startup templates.

## Accessibility

WCAG AA contrast in both themes, full keyboard use, visible focus, `prefers-reduced-motion` respected, and usable at 375 px wide without sideways scrolling of the page.
