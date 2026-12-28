/** All problems of the API Lab, and the last one, which has five of them in one. */
import type { ApiProblem, Cfg, Outcome } from "./kit.ts";
import { S, change, errors, lost, pages, twice } from "./rest.ts";
import { T, balance, deadline, deep, exportJob, live, nplus, proto, screen } from "./styles.ts";

interface Part {
  p: ApiProblem;
  /** What is already right in this part. */
  fixed: Cfg;
}
const PARTS: readonly Part[] = [
  { p: twice, fixed: { retry: "again", save: "with" } },
  { p: pages, fixed: { size: "max" } },
  { p: lost, fixed: { send: "part", old: "stop" } },
  { p: change, fixed: { value: "known", off: "zero" } },
  { p: deep, fixed: { first: "must" } },
];
const shipIt: ApiProblem = {
  id: "ship-it",
  title: "Ship it: the API review",
  pattern: "API design round · “what would you change before partners get it?”",
  goal: "Five weak spots in one API. Fix them all before the first partner builds on it.",
  hint: "Go through it like an interviewer: what if a call comes twice, what if the list changes while I read it, what if two people edit, what happens to old apps, and what’s the most one call can cost?",
  win: "Those five questions are most of an API design round. The endpoints are written down in ten minutes. The rest of the hour is about what happens when things repeat, change or grow.",
  cases: "calls from all five parts",
  settings: [S.key, S.page, S.check, S.field, T.cap],
  goals: [
    { label: "Nobody gets an order twice", types: ["double", "race", "dark"] },
    { label: "The list shows each order once", types: ["again", "skipped", "tie", "deep", "huge"] },
    { label: "No change is overwritten unseen", types: ["lost", "same", "locked", "blind"] },
    { label: "Old apps keep working", types: ["gone", "unknown", "cut"] },
    { label: "No query reads over 10,000 rows", types: ["flood"] },
    { label: "Partners can write their own queries", types: ["blocked"] },
  ],
  fixes: (c) => Object.assign({}, ...PARTS.map(({ p, fixed }) => p.fixes({ ...c, ...fixed }))),
  setup: (c) => PARTS.map(({ p, fixed }) => p.setup({ ...c, ...fixed })).join("\n\n"),
  run: (c, n): Outcome => {
    const { p, fixed } = PARTS[(n - 1) % PARTS.length];
    return p.run({ ...c, ...fixed }, n);
  },
  kpis: (c) => [
    { label: "A repeated order", value: c.key === "tap" ? "is recognised" : "is a new order", tone: c.key === "tap" ? "ok" : "bad" },
    { label: "Two edits at once", value: { none: "the later one wins", lock: "one has to wait", etag: "the later one looks first" }[c.check]! },
    { label: "Old apps", value: c.field === "rename" ? "crash" : "keep working", tone: c.field === "rename" ? "bad" : "ok" },
    { label: "The largest query", value: c.cap === "cost" ? "10,000 rows" : c.cap === "known" ? "only our own" : "a million rows", tone: c.cap === "cost" ? "ok" : "bad" },
  ],
  spring: "Ask the same five questions in every code review of a new endpoint. An OpenAPI file or a schema in the repository helps, because a tool can then compare it with the last version.",
};
export const PROBLEMS: readonly ApiProblem[] = [twice, pages, lost, errors, change, exportJob, live, screen, nplus, deep, proto, deadline, balance, shipIt];
