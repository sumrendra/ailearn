/** Explain diagram for two transactions at once: scripted stories, each one exact order of events. */
import type { EngineOptions } from "../types.ts";
import type { SeqStep } from "../sequence.ts";
import { StoryPlayer, type Story } from "../story.ts";

export type StoryId =
  | "mvcc"
  | "lost"
  | "lost-atomic"
  | "report"
  | "report-snapshot"
  | "skew"
  | "skew-lock"
  | "skew-serializable"
  | "conflict"
  | "conflict-retry"
  | "mysql"
  | "hot"
  | "hot-append"
  | "queue"
  | "queue-skip"
  | "alter"
  | "alter-timeout"
  | "crash";

type Lane = "a" | "b" | "db" | "reader" | "writer" | "report" | "payment" | "w1" | "w2" | "jobs" | "long" | "table" | "alter" | "customer" | "app" | "memory" | "wal" | "files";
const LABELS: Readonly<Record<Lane, string>> = {
  a: "Transaction A",
  b: "Transaction B",
  db: "Database",
  reader: "Reader",
  writer: "Writer",
  report: "Report",
  payment: "Payment",
  w1: "Worker 1",
  w2: "Worker 2",
  jobs: "Table jobs",
  long: "Long query",
  table: "Table payments",
  alter: "ALTER TABLE",
  customer: "Customer",
  app: "Your code",
  memory: "Memory",
  wal: "WAL on disk",
  files: "Table files",
};

const s = (from: Lane, to: Lane, label: string, kind: SeqStep["kind"] = "call"): SeqStep => ({ from, to, label, kind });

const STORIES: Record<StoryId, Story<Lane>> = {
  mvcc: {
    title: "One row, two versions",
    lanes: ["reader", "db", "writer"],
    steps: [
      s("reader", "db", "BEGIN; SELECT balance"),
      s("db", "reader", "100 (version 1)", "reply"),
      s("writer", "db", "UPDATE balance = 70"),
      s("db", "db", "writes version 2, keeps version 1", "event"),
      s("reader", "db", "SELECT balance"),
      s("db", "reader", "still 100: B hasn’t committed", "reply"),
      s("writer", "db", "COMMIT", "fix"),
      s("db", "db", "version 2 counts from now on", "event"),
      s("reader", "db", "SELECT balance"),
      s("db", "reader", "70 (version 2)", "reply"),
      s("db", "db", "version 1 is dead: vacuum’s job", "note"),
    ],
    end: { ok: true, label: "Nobody waited", db: "balance 70 · 1 dead version", text: "A reader never blocks a writer, and a writer never blocks a reader. Each sees the version that’s right for it." },
  },
  lost: {
    title: "READ COMMITTED: SELECT, subtract in the app, UPDATE",
    lanes: ["a", "db", "b"],
    steps: [
      s("a", "db", "SELECT balance"),
      s("db", "a", "100", "reply"),
      s("b", "db", "SELECT balance"),
      s("db", "b", "100", "reply"),
      s("a", "a", "100 − 30 = 70", "note"),
      s("b", "b", "100 − 50 = 50", "note"),
      s("a", "db", "UPDATE SET balance = 70"),
      s("a", "db", "COMMIT", "fix"),
      s("b", "db", "UPDATE SET balance = 50", "fail"),
      s("b", "db", "COMMIT", "fix"),
    ],
    end: { ok: false, label: "30 for free", db: "balance 50 · it should be 20", text: "B wrote a number it had worked out from an old balance. A’s change is gone, and nobody got an error." },
  },
  "lost-atomic": {
    title: "UPDATE wallets SET balance = balance - ? WHERE id = ? AND balance >= ?",
    lanes: ["a", "db", "b"],
    steps: [
      s("a", "db", "UPDATE balance = balance − 30"),
      s("db", "db", "70, row locked by A", "event"),
      s("b", "db", "UPDATE balance = balance − 50"),
      s("b", "b", "waits for the row", "note"),
      s("a", "db", "COMMIT", "fix"),
      s("db", "db", "reads the row again: 70", "event"),
      s("db", "b", "70 − 50 = 20", "reply"),
      s("b", "db", "COMMIT", "fix"),
    ],
    end: { ok: true, label: "Both count", db: "balance 20", text: "The database subtracts, from the newest version, under the row’s lock. SELECT … FOR UPDATE does the same for logic in your code." },
  },
  report: {
    title: "READ COMMITTED: every query sees a newer moment",
    lanes: ["report", "db", "payment"],
    steps: [
      s("report", "db", "SELECT sum(balance) FROM wallets"),
      s("db", "report", "5,000", "reply"),
      s("payment", "db", "UPDATE a wallet: − 40"),
      s("payment", "db", "INSERT payment: + 40"),
      s("payment", "db", "COMMIT", "fix"),
      s("report", "db", "SELECT sum(amount) FROM payments"),
      s("db", "report", "3,040: with the new payment", "reply"),
      s("report", "report", "5,000 + 3,040 = 8,040", "fail"),
    ],
    end: { ok: false, label: "Off by 40", db: "right all the time: 8,000", text: "The first sum is from before the payment, the second from after it. Together they describe a moment that never was." },
  },
  "report-snapshot": {
    title: "REPEATABLE READ: one snapshot for the whole transaction",
    lanes: ["report", "db", "payment"],
    steps: [
      s("report", "db", "SELECT sum(balance) FROM wallets"),
      s("db", "report", "5,000", "reply"),
      s("report", "report", "my snapshot is taken", "note"),
      s("payment", "db", "UPDATE a wallet: − 40"),
      s("payment", "db", "INSERT payment: + 40"),
      s("payment", "db", "COMMIT", "fix"),
      s("report", "db", "SELECT sum(amount) FROM payments"),
      s("db", "report", "3,000: as of my snapshot", "reply"),
      s("report", "report", "5,000 + 3,000 = 8,000", "fix"),
    ],
    end: { ok: true, label: "It adds up", db: "unchanged by the report", text: "Both queries look at the same moment. The payment didn’t have to wait, and the report will see it next time." },
  },
  skew: {
    title: "REPEATABLE READ: rule: both accounts together stay at 0 or more",
    lanes: ["a", "db", "b"],
    steps: [
      s("a", "db", "SELECT both balances"),
      s("db", "a", "60 + 40 = 100", "reply"),
      s("b", "db", "SELECT both balances"),
      s("db", "b", "60 + 40 = 100", "reply"),
      s("a", "a", "80 is fine", "note"),
      s("b", "b", "80 is fine", "note"),
      s("a", "db", "UPDATE account 1: 60 − 80"),
      s("b", "db", "UPDATE account 2: 40 − 80"),
      s("a", "db", "COMMIT", "fix"),
      s("b", "db", "COMMIT", "fail"),
    ],
    end: { ok: false, label: "Rule broken", db: "−20 and −40: together −60", text: "They changed different rows, so there was no conflict to see. Each was right alone. Together they broke the rule." },
  },
  "skew-lock": {
    title: "SELECT … WHERE family = ? FOR UPDATE",
    lanes: ["a", "db", "b"],
    steps: [
      s("a", "db", "SELECT both FOR UPDATE"),
      s("db", "a", "100, both rows locked", "reply"),
      s("b", "db", "SELECT both FOR UPDATE"),
      s("b", "b", "waits for A", "note"),
      s("a", "db", "UPDATE account 1: 60 − 80"),
      s("a", "db", "COMMIT", "fix"),
      s("db", "b", "−20 + 40 = 20", "reply"),
      s("b", "b", "80 is too much: declined", "fix"),
    ],
    end: { ok: true, label: "Rule kept", db: "−20 and 40: together 20", text: "Lock everything the decision depends on, not only what you change. B waits a few milliseconds and then sees the truth." },
  },
  "skew-serializable": {
    title: "SERIALIZABLE, with a retry in the app",
    lanes: ["a", "db", "b"],
    steps: [
      s("a", "db", "SELECT both: 100"),
      s("b", "db", "SELECT both: 100"),
      s("db", "db", "notes who read what", "event"),
      s("a", "db", "UPDATE account 1: 60 − 80"),
      s("b", "db", "UPDATE account 2: 40 − 80"),
      s("a", "db", "COMMIT", "fix"),
      s("b", "db", "COMMIT"),
      s("db", "b", "ERROR 40001: try again", "fail"),
      s("b", "db", "SELECT both: 20"),
      s("b", "b", "80 is too much: declined", "fix"),
    ],
    end: { ok: true, label: "Rule kept", db: "−20 and 40: together 20", text: "Nobody waits. The database notices that no order of the two gives this result, and cancels one. The app has to run it again." },
  },
  conflict: {
    title: "REPEATABLE READ: two changes to the same row",
    lanes: ["a", "db", "b"],
    steps: [
      s("a", "db", "SELECT balance: 100"),
      s("b", "db", "SELECT balance: 100"),
      s("a", "db", "UPDATE balance = 70"),
      s("b", "db", "UPDATE balance = 50"),
      s("b", "b", "waits for the row", "note"),
      s("a", "db", "COMMIT", "fix"),
      s("db", "b", "ERROR 40001: could not serialize", "fail"),
      s("b", "b", "shows an error page", "fail"),
    ],
    end: { ok: false, label: "Right, but failed", db: "balance 70", text: "The row changed after B’s snapshot, so B’s 50 would be wrong. PostgreSQL cancels B. The data is safe, and the customer sees an error." },
  },
  "conflict-retry": {
    title: "REPEATABLE READ, and the app runs it again",
    lanes: ["a", "db", "b"],
    steps: [
      s("a", "db", "SELECT balance: 100"),
      s("b", "db", "SELECT balance: 100"),
      s("a", "db", "UPDATE balance = 70"),
      s("a", "db", "COMMIT", "fix"),
      s("b", "db", "UPDATE balance = 50"),
      s("db", "b", "ERROR 40001", "fail"),
      s("b", "b", "ROLLBACK, short pause, again", "event"),
      s("b", "db", "BEGIN; SELECT balance: 70"),
      s("b", "db", "UPDATE balance = 20"),
      s("b", "db", "COMMIT", "fix"),
    ],
    end: { ok: true, label: "Both count", db: "balance 20", text: "40001 means “try again”. Run the whole transaction again, with the read: repeating only the UPDATE would write the same wrong number." },
  },
  mysql: {
    title: "The same code on MySQL, REPEATABLE READ (its default)",
    lanes: ["a", "db", "b"],
    steps: [
      s("a", "db", "SELECT balance: 100"),
      s("b", "db", "SELECT balance: 100"),
      s("a", "db", "UPDATE SET balance = 70"),
      s("a", "db", "COMMIT", "fix"),
      s("b", "db", "SELECT balance: still 100", "reply"),
      s("b", "db", "UPDATE SET balance = 50", "fail"),
      s("b", "db", "COMMIT: no error", "fix"),
    ],
    end: { ok: false, label: "30 for free", db: "balance 50 · it should be 20", text: "Same name, other promise. MySQL reads from a snapshot but writes to the newest version, with no error. Use FOR UPDATE, or one UPDATE." },
  },
  hot: {
    title: "Every payment changes the shop’s total first",
    lanes: ["a", "db", "b"],
    steps: [
      s("a", "db", "UPDATE shop: total + 30"),
      s("db", "db", "shop’s row locked by A", "event"),
      s("b", "db", "UPDATE shop: total + 50"),
      s("b", "b", "waits for A", "note"),
      s("a", "a", "checks its rules: 15 ms", "note"),
      s("a", "db", "UPDATE wallet, INSERT payment"),
      s("a", "db", "COMMIT, 20 ms after the lock", "fix"),
      s("db", "b", "your turn", "reply"),
      s("b", "b", "and the next one waits for B", "note"),
    ],
    end: { ok: false, label: "One at a time", db: "at most 50 payments a second", text: "1 second ÷ 20 ms = 50. More cores don’t help: the row is the queue." },
  },
  "hot-append": {
    title: "Every payment writes its own ledger row",
    lanes: ["a", "db", "b"],
    steps: [
      s("a", "a", "checks its rules: 15 ms", "note"),
      s("b", "b", "checks its rules: 15 ms", "note"),
      s("a", "db", "UPDATE wallet, INSERT payment"),
      s("b", "db", "UPDATE wallet, INSERT payment"),
      s("a", "db", "INSERT shop_ledger: + 30"),
      s("b", "db", "INSERT shop_ledger: + 50"),
      s("a", "db", "COMMIT", "fix"),
      s("b", "db", "COMMIT", "fix"),
      s("db", "db", "a job adds up the ledger later", "event"),
    ],
    end: { ok: true, label: "Side by side", db: "two rows, + 30 and + 50", text: "Inserts don’t wait for each other. The total is a sum you work out when you need it, or a job keeps it a few seconds behind." },
  },
  queue: {
    title: "SELECT … WHERE state = 'NEW' ORDER BY id LIMIT 1 FOR UPDATE",
    lanes: ["w1", "jobs", "w2"],
    steps: [
      s("w1", "jobs", "first NEW job, FOR UPDATE"),
      s("jobs", "w1", "job 1, locked", "reply"),
      s("w2", "jobs", "first NEW job, FOR UPDATE"),
      s("w2", "w2", "job 1 is locked: waits", "note"),
      s("w1", "w1", "does job 1: 40 ms", "note"),
      s("w1", "jobs", "job 1 DONE, COMMIT", "fix"),
      s("jobs", "w2", "job 1 is done: nothing for you", "fail"),
      s("w2", "jobs", "asks again, from the start"),
    ],
    end: { ok: false, label: "One worker works", db: "about 23 jobs a second", text: "Jobs 2 to 500 were free all the time. But everybody asks for the first one." },
  },
  "queue-skip": {
    title: "… LIMIT 1 FOR UPDATE SKIP LOCKED",
    lanes: ["w1", "jobs", "w2"],
    steps: [
      s("w1", "jobs", "first NEW job, SKIP LOCKED"),
      s("jobs", "w1", "job 1, locked", "reply"),
      s("w2", "jobs", "first NEW job, SKIP LOCKED"),
      s("jobs", "w2", "job 2, locked", "reply"),
      s("w1", "w1", "does job 1", "note"),
      s("w2", "w2", "does job 2", "note"),
      s("w1", "jobs", "job 1 DONE, COMMIT", "fix"),
      s("w2", "jobs", "job 2 DONE, COMMIT", "fix"),
    ],
    end: { ok: true, label: "All workers work", db: "about 230 jobs a second with 10", text: "If a worker crashes, its transaction rolls back, the lock is gone, and another worker takes the job. It may run twice: make it idempotent." },
  },
  alter: {
    title: "ALTER TABLE payments ADD COLUMN note text",
    lanes: ["long", "table", "alter", "customer"],
    steps: [
      s("long", "table", "SELECT …: takes 17 s"),
      s("alter", "table", "I need the table for myself"),
      s("alter", "alter", "waits for the long query", "note"),
      s("customer", "table", "SELECT my payments"),
      s("customer", "customer", "waits behind ALTER TABLE", "note"),
      s("customer", "customer", "cancelled after 2 s", "fail"),
      s("long", "table", "done", "reply"),
      s("table", "alter", "your turn", "reply"),
      s("alter", "table", "column added: 5 ms", "fix"),
    ],
    end: { ok: false, label: "12 s of standstill", db: "every query on payments waited", text: "The long query and the customer could have run side by side. The waiting ALTER TABLE stood between them." },
  },
  "alter-timeout": {
    title: "SET lock_timeout = '300ms'; ALTER TABLE payments …",
    lanes: ["long", "table", "alter", "customer"],
    steps: [
      s("long", "table", "SELECT …: takes 17 s"),
      s("alter", "table", "I need the table for myself"),
      s("customer", "table", "SELECT my payments"),
      s("table", "alter", "300 ms are over", "event"),
      s("alter", "alter", "gives up, tries again in 4 s", "note"),
      s("table", "customer", "your payments", "reply"),
      s("long", "table", "done", "reply"),
      s("alter", "table", "tries again"),
      s("alter", "table", "column added: 5 ms", "fix"),
    ],
    end: { ok: true, label: "Hardly noticed", db: "nobody waited over 300 ms", text: "A release can wait, customers can’t. The change goes in as soon as the table is free for a moment." },
  },
  crash: {
    title: "COMMIT, and one second later the power fails",
    lanes: ["app", "memory", "wal", "files"],
    steps: [
      s("app", "memory", "UPDATE balance = 70"),
      s("memory", "memory", "page changed in memory", "note"),
      s("app", "memory", "COMMIT"),
      s("memory", "wal", "“balance 70”, fsync", "event"),
      s("wal", "app", "committed", "reply"),
      s("memory", "memory", "power failure: memory is empty", "fail"),
      s("files", "files", "still says 100", "note"),
      s("wal", "files", "restart: replays the log", "fix"),
      s("files", "app", "balance 70", "reply"),
    ],
    end: { ok: true, label: "Nothing lost", db: "balance 70", text: "COMMIT waits for one short write at the end of the log. The table files follow later, at a checkpoint." },
  },
};

export const STORY_IDS = Object.keys(STORIES) as StoryId[];

export class DbStoryScene extends StoryPlayer<StoryId, Lane> {
  constructor(options?: EngineOptions) {
    super(STORIES, LABELS, "mvcc", options);
  }
}
