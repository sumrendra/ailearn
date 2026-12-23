/** The Database Lab challenges as questions with a few moves. The notes were read off the simulation. */
import { pct, replayTopic, stripOf, type CaseSpec, type Move, type StoryStep } from "../cases/cases.ts";
import { CHALLENGES, DbLab, type DbSnapshot } from "./lab.ts";
import { big, fmtMs } from "./plan.ts";
import type { DbConfig, Kind, Who } from "./sim.ts";

const MOVES: Record<string, Move<DbConfig>> = {
  shop: { label: "Create an index on (shop_id)", patch: { main: "shop" }, on: "index", chip: "(shop_id)" },
  dateShop: { label: "Create an index on (created_at, shop_id)", patch: { main: "date-shop" }, on: "index", chip: "(created_at, shop_id)" },
  shopDate: { label: "Create an index on (shop_id, created_at)", patch: { main: "shop-date" }, on: "index", chip: "(shop_id, created_at)" },
  covering: { label: "Add the amount to the index with INCLUDE", patch: { main: "covering" }, on: "index", chip: "INCLUDE (amount)" },
  lower: { label: "Create the index on lower(email)", patch: { email: "lower" }, on: "index", chip: "lower(email)" },
  analyze: { label: "Run ANALYZE after the import", patch: { stats: "fresh" }, on: "planner", chip: "fresh statistics" },
  keyset: { label: "Ask for the rows after the last one seen", patch: { paging: "keyset" }, on: "app", chip: "keyset paging" },
  drop: { label: "Drop the indexes that no query uses", patch: { extra: false }, on: "index", chip: "10 dropped" },
  retry: { label: "Run a cancelled transaction again", patch: { retry: true }, on: "app", chip: "retry on 40001" },
  rc: { label: "Go back to READ COMMITTED", patch: { isolation: "read committed" }, on: "app", chip: "READ COMMITTED" },
  rr: { label: "Use REPEATABLE READ", patch: { isolation: "repeatable read" }, on: "app", chip: "REPEATABLE READ" },
  serializable: { label: "Use SERIALIZABLE", patch: { isolation: "serializable" }, on: "app", chip: "SERIALIZABLE" },
  atomic: { label: "Check and subtract in one UPDATE", patch: { write: "atomic" }, on: "app", chip: "one UPDATE" },
  forUpdate: { label: "Lock the rows when you read them (FOR UPDATE)", patch: { write: "for-update" }, on: "app", chip: "FOR UPDATE" },
  snapshot: { label: "Run the report in REPEATABLE READ", patch: { report: "repeatable read" }, on: "app", chip: "one snapshot" },
  skip: { label: "Add SKIP LOCKED", patch: { queue: "skip-locked" }, on: "workers", chip: "SKIP LOCKED" },
  workers: { label: "Start 40 workers instead of 10", patch: { workers: 40 }, on: "workers", chip: "40 workers" },
  late: { label: "Change the shop’s total last, just before COMMIT", patch: { hotRow: "late" }, on: "lock", chip: "locked for 3 ms" },
  append: { label: "Write one row per payment and add them up later", patch: { hotRow: "append" }, on: "lock", chip: "no shared row" },
  idle: { label: "End transactions that sit idle for 10 s", patch: { idleTimeout: true }, on: "vacuum", chip: "idle timeout 10 s" },
  vacuum: { label: "Run vacuum every 2 s", patch: { vacuumEvery: 2 }, on: "vacuum", chip: "every 2 s" },
  lockTimeout: { label: "Give the release a lock_timeout, and try again", patch: { lockTimeout: true }, on: "release", chip: "lock_timeout" },
  concurrently: { label: "Build the index CONCURRENTLY", patch: { concurrently: true }, on: "release", chip: "CONCURRENTLY" },
};

const SPECS: Record<string, CaseSpec> = {
  "missing-index": {
    map: "client > planner > index, table",
    hurt: { index: "none that fits", table: "10 M rows read" },
    moves: [
      ["shop", "It finds the shop’s payments now, but in no useful order. For a medium shop that means fetching 10,000 rows, sorting them and keeping 20."],
      ["dateShop", "The date comes first, so a small shop’s payments are scattered over the whole index. A big shop is fast, a small one isn’t."],
      "shopDate",
    ],
  },
  "column-order": {
    map: "client > planner > index, table",
    hurt: { index: "sorted by date first", client: "small shops wait" },
    moves: [
      ["shop", "Small shops are fast now, but medium and big ones have to sort thousands of rows. They fill the cores, so everybody waits."],
      ["analyze", "The estimates were right. The planner is using the best index it has."],
      "shopDate",
    ],
  },
  function: {
    map: "client > planner > index, table",
    hurt: { index: "sorted by email", planner: "asks for lower(email)", table: "1 M rows read" },
    moves: [
      ["analyze", "The planner knows the table well. It can’t use an index that doesn’t contain lower(email)."],
      "lower",
      ["drop", "Fewer indexes make writes cheaper. The login still reads the whole table."],
    ],
  },
  covering: {
    map: "client > planner > index > table",
    hurt: { index: "has no amount", table: "a page per payment" },
    moves: [
      ["shop", "Worse: without the date in the index, it also fetches the payments of the other months."],
      "covering",
      ["analyze", "The plan is the right one for this index. Its cost is the trips to the table."],
    ],
  },
  "stale-stats": {
    map: "client > planner > index, table",
    hurt: { planner: "expects 1 row, gets 80,000", table: "80,000 lookups" },
    moves: [
      ["covering", "This query doesn’t use that index. Its own index is fine. What’s wrong is the number of rows the planner expects."],
      ["vacuum", "Vacuum removes dead rows. It’s ANALYZE that counts the living ones."],
      "analyze",
    ],
  },
  "deep-page": {
    map: "client > app > index > table",
    hurt: { app: "OFFSET 89,900", table: "reads what it skips" },
    moves: [
      ["shopDate", "That’s already how the rows are found. Finding the start is quick. Reading 89,900 rows to skip them isn’t."],
      "keyset",
      ["analyze", "The planner knows how many rows there are. It has to count through them anyway."],
    ],
  },
  "too-many": {
    map: "client > app > table > index",
    hurt: { index: "13 to update per row", app: "imports time out" },
    moves: [
      ["shop", "A smaller index in place of a bigger one changes nothing: 13 indexes are still written for every row."],
      "drop",
      ["vacuum", "Dead rows aren’t the problem. Every new row goes to 13 indexes."],
    ],
  },
  retry: {
    map: "client > app > lock > table",
    hurt: { app: "shows the error", lock: "cancels the second" },
    moves: [
      ["rc", "No errors, and wrong balances: the second payment overwrites the first, and nobody is told. That’s what the team wanted to get away from."],
      ["serializable", "Stricter, so it cancels at least as many. The app still doesn’t try again."],
      "retry",
      ["atomic", "The two still change the same row at the same time, and in REPEATABLE READ that’s an error, however the UPDATE is written."],
    ],
  },
  "write-skew": {
    map: "client > app > lock > table",
    hurt: { app: "each sees 100, takes 80", lock: "no row in common", table: "families at −60" },
    moves: [
      ["rr", "Each withdrawal works on its own snapshot, where all is well. They change different rows, so there’s no conflict to notice."],
      ["atomic", "The UPDATE adds up both accounts, but it can’t see the other withdrawal, which isn’t committed yet."],
      "forUpdate",
      "serializable",
    ],
  },
  report: {
    map: "client > app > table",
    hurt: { app: "two queries, two moments", table: "changes in between" },
    moves: [
      ["serializable", "That’s the setting for payments. The report runs in its own transaction, and still sees two moments."],
      "snapshot",
      ["forUpdate", "The payments lock their rows, but the report doesn’t read under those locks. It still sees two moments."],
    ],
  },
  queue: {
    map: "client > table > lock > workers",
    hurt: { lock: "all want the same row", workers: "1 works, 9 wait", table: "jobs pile up" },
    moves: [
      ["workers", "Now 39 wait instead of 9. They all stand in line for the same row."],
      "skip",
      ["vacuum", "Finding the job was quick. Getting its lock wasn’t."],
    ],
  },
  "hot-row": {
    map: "client > app > lock > table",
    hurt: { lock: "one row, 72 payments a second", app: "holds it for 20 ms" },
    moves: [
      ["atomic", "The wallet’s row wasn’t the problem. Everybody waits for the shop’s row."],
      "append",
      ["retry", "Nothing was cancelled because of a conflict. The payments wait in line until their time is up."],
      "late",
    ],
  },
  bloat: {
    map: "client > workers > table > vacuum",
    hurt: { table: "over 85,000 dead rows", vacuum: "may not remove them", workers: "step over all of them" },
    moves: [
      ["vacuum", "It runs five times as often, and each time it finds nothing it may remove. The old transaction could still see those rows."],
      ["workers", "More workers, and each one steps over the same dead rows. The cores fill up sooner."],
      "idle",
    ],
  },
  release: {
    map: "client > lock > table, release",
    hurt: { release: "waits for a lock", lock: "everyone behind it waits" },
    moves: ["lockTimeout", ["shopDate", "Which index the queries use makes no difference while they can’t get into the table."], "concurrently"],
  },
  "ship-it": {
    map: "client > app > planner, lock > index, table > workers, vacuum, release",
    hurt: { app: "wrong data", planner: "wrong estimate", lock: "hot row", index: "missing and useless ones", workers: "1 of 10 works", vacuum: "held back", release: "blocks the table" },
    moves: ["covering", "lower", "keyset", "analyze", "drop", "append", "skip", "lockTimeout", "concurrently", "forUpdate", "snapshot", "idle", "retry"],
  },
};

export const KIND_LABEL: Readonly<Record<Kind, string>> = {
  list: "Newest payments",
  total: "Monthly total",
  find: "Login",
  page: "Export page",
  settle: "Settlement",
  pay: "Payment",
  withdraw: "Withdrawal",
  import: "Bank import",
  job: "Job",
  report: "Balance report",
};
const GROUP: Readonly<Record<Kind, string>> = {
  list: "“My newest payments”, in time",
  total: "Monthly totals, in time",
  find: "Logins, in time",
  page: "Export pages, in time",
  settle: "Settlements that finished",
  pay: "Payments that went right",
  withdraw: "Withdrawals that kept the rule",
  import: "Imports, in time",
  job: "Jobs done in time",
  report: "Reports that add up",
};
/** Which kinds of request a challenge is about. The others are not drawn. */
const SHOW: Record<string, readonly Kind[]> = {
  "missing-index": ["list"],
  "column-order": ["list"],
  function: ["find", "pay"],
  covering: ["total"],
  "stale-stats": ["settle"],
  "deep-page": ["page", "pay"],
  "too-many": ["import", "pay"],
  retry: ["pay"],
  "write-skew": ["withdraw"],
  report: ["report"],
  queue: ["job"],
  "hot-row": ["pay"],
  bloat: ["job"],
  release: ["list", "pay"],
  "ship-it": ["pay", "list", "find", "job"],
};
const NODES: Readonly<Record<string, string>> = { client: "Customers", app: "Your code", planner: "Planner", index: "Indexes", table: "Table", lock: "Locks", workers: "Workers", vacuum: "Vacuum", release: "The release" };
const WHO: Readonly<Record<Who, string>> = { app: "Your code", db: "Database", lock: "Locks", core: "Cores" };
const TIME = ["0 s", "60 s"] as const;

export const dbCases = replayTopic<DbSnapshot, DbLab>({
  noun: "request",
  plural: "requests",
  nodes: NODES,
  challenges: CHALLENGES,
  specs: SPECS,
  moves: MOVES,
  make: () => new DbLab(),
  strips(s, id) {
    const bad = new Set(s.incidents.map((i) => i.id));
    const kinds = SHOW[id];
    return kinds.map((k) => stripOf(GROUP[k], s.kinds.flatMap((x, i) => (x === k ? [i] : [])), bad, kinds.length > 1 ? 180 : 240, TIME));
  },
  chart(s, id) {
    if (id === "bloat") return { label: "Dead rows in the job table", values: s.seconds.map((x) => x.dead), max: 90_000, now: `${big(s.metrics.deadMax)} at most` };
    if (id === "queue") return { label: "Jobs that wait", values: s.seconds.map((x) => x.backlog), max: 5000, now: `${big(s.metrics.backlogMax)} at most` };
    return undefined;
  },
  now: [
    [/p99/, (s) => fmtMs(s.metrics.p99)],
    [/in time/, (s) => pct(s.metrics.ok)],
    [/wrong data/, (s) => `${s.metrics.wrongData}`],
    [/cancelled/, (s) => `${s.metrics.failed}`],
    [/report/, (s) => `${s.metrics.reports} wrong`],
    [/lock/, (s) => fmtMs(s.metrics.lockMax)],
  ],
  story(s) {
    const r = s.request;
    const spans = r.spans.filter((x) => x.end - x.start >= 1).map((x) => ({ t: x.start, who: WHO[x.who], what: `${x.name}: ${fmtMs(x.end - x.start)}`, tone: (x.wait && x.end - x.start > 100 ? "bad" : "") as StoryStep["tone"] }));
    const steps = r.steps.map((x) => ({ t: x.t, who: WHO[x.who], what: x.label, tone: (x.kind === "fail" ? "bad" : "") as StoryStep["tone"] }));
    const plan = r.plan?.nodes.filter((n) => n.bad).map((n) => ({ t: 0, who: "Planner", what: `${n.op}: expected ${big(n.est * n.loops)} ${n.est * n.loops === 1 ? "row" : "rows"}, got ${big(n.rows * n.loops)}${n.removed ? `, threw away ${big(n.removed)}` : ""}`, tone: "" as const })) ?? [];
    const what = r.shop && r.kind !== "page" ? ` of a ${r.shop} shop` : r.page ? ` ${r.page}` : "";
    return {
      title: `${KIND_LABEL[r.kind]}${what}, #${r.id + 1}: ${r.outcome === "timeout" ? "cancelled" : r.outcome === "error" ? "failed" : r.outcome === "declined" ? "declined" : r.outcome === "waiting" ? "still waiting" : "done"} after ${fmtMs(r.latencyMs)}`,
      steps: [...plan, ...[...spans, ...steps].sort((a, b) => a.t - b.t)].map(({ t, ...x }) => ({ ...x, when: fmtMs(t) })),
    };
  },
});
