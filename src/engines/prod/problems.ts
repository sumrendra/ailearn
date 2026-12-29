/** All problems of the On-Call Lab, and the last one, which has five of them in one. */
import { A, again, canary, flag, rollback, schema, storm } from "./act.ts";
import type { Cfg, Outcome, ProdProblem } from "./kit.ts";
import { W, average, burn, labels, page, sli, trace } from "./watch.ts";

interface Part {
  p: ProdProblem;
  /** What is already right in this part. */
  fixed: Cfg;
}
const PARTS: readonly Part[] = [
  { p: sli, fixed: { total: "real" } },
  { p: burn, fixed: { short: "yes", slow: "ticket" } },
  { p: trace, fixed: { keep: "tail", logs: "yes" } },
  { p: canary, fixed: { compare: "old", bake: "hour", back: "auto" } },
  { p: schema, fixed: { column: "add", fill: "batch", drop: "later" } },
];
const shipIt: ProdProblem = {
  id: "ship-it",
  title: "Ready for production?",
  pattern: "Readiness review · “what do you check before it goes live?”",
  goal: "The booking service goes live on Monday, and you’ll be on call for it. Five weak spots. Fix them all.",
  hint: "Go through the five questions: how do I know that customers are served well, when am I woken, how do I find the reason, how many customers does a bad release reach, and can I go back?",
  win: "These five questions are a good answer to “how do you know that your service is healthy?”, and a good end for every design round: how it’s measured, when it calls somebody, how you look inside, how it’s released, and how you get back.",
  cases: "things that happen in the first month",
  settings: [W.good, W.rule, W.pass, A.how, A.write],
  goals: [
    { label: "The number says what customers feel", types: ["slow", "typo", "pad"] },
    { label: "The pager rings early, and not for hiccups", types: ["noise", "late", "unseen", "rings"] },
    { label: "Every slow booking can be explained", types: ["cut", "topic", "dropped", "search", "plain"] },
    { label: "A bad version reaches few customers", types: ["all", "hidden", "soon", "false"] },
    { label: "There’s always a way back", types: ["crash", "blind", "gone", "empty"] },
  ],
  fixes: (c) => Object.assign({}, ...[...PARTS].reverse().map(({ p, fixed }) => p.fixes({ ...c, ...fixed }))),
  setup: (c) => PARTS.map(({ p, fixed }) => p.setup({ ...c, ...fixed })).join("\n\n"),
  run: (c, n): Outcome => {
    const { p, fixed } = PARTS[(n - 1) % PARTS.length];
    return p.run({ ...c, ...fixed }, n);
  },
  kpis: (c) => [
    { label: "Slow answers count as", value: c.good === "fast" ? "failures" : "good", tone: c.good === "fast" ? "ok" : "bad" },
    { label: "A bad version reaches", value: c.how === "canary" ? "one in ten" : "all customers", tone: c.how === "canary" ? "ok" : "bad" },
    { label: "Going back", value: c.write === "both" ? "always works" : "loses seats", tone: c.write === "both" ? "ok" : "bad" },
  ],
  tool: "Keep this as a short list in the repository, and go through it before each launch. Google calls it a production readiness review.",
};
export const PROBLEMS: readonly ProdProblem[] = [average, sli, page, burn, labels, trace, rollback, storm, canary, flag, schema, again, shipIt];
