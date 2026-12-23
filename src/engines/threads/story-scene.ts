/** Explain diagram for visibility, futures, scopes and thread-bound data: scripted stories, each one exact order of events. */
import type { SeqStep } from "../sequence.ts";
import { StoryPlayer, type Story } from "../story.ts";
import type { EngineOptions } from "../types.ts";

export type StoryId = "hb-none" | "hb-volatile" | "one-by-one" | "all-at-once" | "timeout" | "timeout-real" | "futures-fail" | "scope-fail" | "local-leak" | "local-scoped" | "timer-dies" | "timer-safe";

type Lane = "w" | "price" | "ready" | "r" | "main" | "fraud" | "limits" | "rates" | "a" | "b" | "pool" | "user" | "timer" | "job" | "db";
const LABELS: Readonly<Record<Lane, string>> = {
  w: "Writer",
  price: "price",
  ready: "ready",
  r: "Reader",
  main: "Request",
  fraud: "Fraud check",
  limits: "Limits",
  rates: "Rates",
  a: "Anna’s request",
  b: "Ben’s request",
  pool: "Thread 7",
  user: "currentUser",
  timer: "Scheduler",
  job: "Your job",
  db: "Database",
};
const s = (from: Lane, to: Lane, label: string, kind: SeqStep["kind"] = "call"): SeqStep => ({ from, to, label, kind });

const STORIES: Record<StoryId, Story<Lane>> = {
  "hb-none": {
    title: "Two plain fields: price = 83, then ready = true",
    lanes: ["w", "price", "ready", "r"],
    steps: [
      s("w", "price", "price = 83 (kept back)", "note"),
      s("w", "ready", "ready = true"),
      s("r", "ready", "is it ready?"),
      s("ready", "r", "true", "reply"),
      s("r", "price", "read the price"),
      s("price", "r", "0", "fail"),
      s("w", "price", "83 arrives", "event"),
    ],
    end: { ok: false, label: "Read too early", place: "Reader", db: "price 0", text: "No rule connects the two threads, so the reader may see the second write before the first." },
  },
  "hb-volatile": {
    title: "The same, with volatile boolean ready",
    lanes: ["w", "price", "ready", "r"],
    steps: [
      s("w", "price", "price = 83"),
      s("w", "ready", "volatile write: ready = true", "fix"),
      s("r", "ready", "volatile read: is it ready?", "fix"),
      s("ready", "r", "true", "reply"),
      s("r", "price", "read the price"),
      s("price", "r", "83, guaranteed", "fix"),
    ],
    end: { ok: true, label: "Happens-before", place: "Reader", db: "price 83", text: "Whoever sees the volatile write also sees everything the writer did before it." },
  },
  "one-by-one": {
    title: "Three calls of 200 ms, one after the other",
    lanes: ["main", "fraud", "limits", "rates"],
    steps: [
      s("main", "fraud", "0 ms: check"),
      s("fraud", "main", "200 ms: fine", "reply"),
      s("main", "limits", "200 ms: check"),
      s("limits", "main", "400 ms: fine", "reply"),
      s("main", "rates", "400 ms: get the rate"),
      s("rates", "main", "600 ms: 83", "reply"),
    ],
    end: { ok: true, label: "600 ms", place: "answer after", db: "600 ms", text: "None of them needs the answer of another. Two thirds of the time is waiting in line." },
  },
  "all-at-once": {
    title: "The same three calls with supplyAsync, then join",
    lanes: ["main", "fraud", "limits", "rates"],
    steps: [
      s("main", "fraud", "0 ms: check"),
      s("main", "limits", "0 ms: check"),
      s("main", "rates", "0 ms: get the rate"),
      s("rates", "main", "200 ms: 83", "reply"),
      s("limits", "main", "200 ms: fine", "reply"),
      s("fraud", "main", "200 ms: fine", "reply"),
      s("main", "main", "allOf(…).join()", "fix"),
    ],
    end: { ok: true, label: "200 ms", place: "answer after", db: "200 ms", text: "As slow as the slowest one, not as all of them together. Each call ran on a thread of its own." },
  },
  timeout: {
    title: "supplyAsync(…).orTimeout(1, SECONDS), and the rates service hangs",
    lanes: ["main", "pool", "rates"],
    steps: [
      s("main", "pool", "get the rate"),
      s("pool", "rates", "HTTP call, no timeout"),
      s("main", "main", "1 s: TimeoutException", "fix"),
      s("pool", "pool", "2 s: still waiting", "fail"),
      s("pool", "pool", "30 s: still waiting", "fail"),
      s("rates", "pool", "60 s: an answer nobody wants", "reply"),
    ],
    end: { ok: false, label: "Thread still busy", place: "Thread 7", db: "blocked for 60 s", text: "orTimeout ends the future, not the work. The thread stays busy, and with enough of these the pool is empty." },
  },
  "timeout-real": {
    title: "The timeout is on the HTTP call itself, too",
    lanes: ["main", "pool", "rates"],
    steps: [
      s("main", "pool", "get the rate"),
      s("pool", "rates", "HTTP call, timeout 800 ms"),
      s("pool", "pool", "0.8 s: HttpTimeoutException", "fix"),
      s("pool", "main", "0.8 s: failed", "reply"),
      s("main", "main", "use the last known rate", "fix"),
      s("pool", "pool", "takes the next task", "fix"),
    ],
    end: { ok: true, label: "Thread is free", place: "Thread 7", db: "blocked for 0.8 s", text: "Whoever really waits has to have the time limit: the HTTP client, the database driver." },
  },
  "futures-fail": {
    title: "Three futures, and the first one fails",
    lanes: ["main", "fraud", "limits", "rates"],
    steps: [
      s("main", "fraud", "check"),
      s("main", "limits", "check"),
      s("main", "rates", "get the rate"),
      s("fraud", "main", "20 ms: error", "fail"),
      s("limits", "limits", "works on", "note"),
      s("rates", "rates", "works on", "note"),
      s("rates", "main", "5 s: 83", "reply"),
      s("main", "main", "5 s: allOf reports the error", "fail"),
    ],
    end: { ok: false, label: "Failed after 5 s", place: "answer after", db: "5 s", text: "allOf waits for all of them, even when the result is clear. Nobody tells the others to stop." },
  },
  "scope-fail": {
    title: "The same in a StructuredTaskScope",
    lanes: ["main", "fraud", "limits", "rates"],
    steps: [
      s("main", "main", "open the scope"),
      s("main", "fraud", "fork: check"),
      s("main", "limits", "fork: check"),
      s("main", "rates", "fork: get the rate"),
      s("fraud", "main", "20 ms: error", "fail"),
      s("main", "limits", "interrupt", "fix"),
      s("main", "rates", "interrupt", "fix"),
      s("main", "main", "20 ms: join() throws", "fix"),
    ],
    end: { ok: true, label: "Failed after 20 ms", place: "answer after", db: "20 ms", text: "One fails, the others are interrupted, and nothing goes on after the block. No thread is left behind." },
  },
  "local-leak": {
    title: "A ThreadLocal in a thread pool",
    lanes: ["a", "b", "pool", "user"],
    steps: [
      s("a", "pool", "runs on thread 7"),
      s("pool", "user", "set(Anna)"),
      s("pool", "a", "done, remove() forgotten", "fail"),
      s("b", "pool", "runs on thread 7, too"),
      s("pool", "user", "who is it? (no login)"),
      s("user", "pool", "Anna", "fail"),
      s("pool", "b", "Anna’s account page", "fail"),
    ],
    end: { ok: false, label: "Ben sees Anna’s data", place: "thread 7", db: "currentUser = Anna", text: "The request is over, the thread isn’t. It goes back to the pool with everything still in its pockets." },
  },
  "local-scoped": {
    title: "The same with a ScopedValue",
    lanes: ["a", "b", "pool", "user"],
    steps: [
      s("a", "pool", "runs on thread 7"),
      s("pool", "user", "where(USER, Anna).run(…)", "fix"),
      s("pool", "a", "done, and the value is gone", "reply"),
      s("b", "pool", "runs on thread 7, too"),
      s("pool", "user", "who is it? (no login)"),
      s("user", "pool", "not bound: error", "fix"),
      s("pool", "b", "please log in", "reply"),
    ],
    end: { ok: true, label: "Nothing left behind", place: "thread 7", db: "currentUser not bound", text: "The value lives exactly as long as the block. There’s nothing to clean up, so nobody can forget it." },
  },
  "timer-dies": {
    title: "scheduleAtFixedRate, and one bad night",
    lanes: ["timer", "job", "db"],
    steps: [
      s("timer", "job", "02:00 run"),
      s("job", "db", "settle", "fix"),
      s("timer", "job", "02:01 run"),
      s("job", "db", "settle"),
      s("db", "job", "connection reset", "fail"),
      s("job", "timer", "exception", "fail"),
      s("timer", "timer", "02:02 nothing", "fail"),
      s("timer", "timer", "02:03 nothing, for ever", "fail"),
    ],
    end: { ok: false, label: "Never runs again", place: "log", db: "(nothing)", text: "One exception ends the whole schedule. It’s kept in the ScheduledFuture, where nobody looks." },
  },
  "timer-safe": {
    title: "The same job with a catch around everything",
    lanes: ["timer", "job", "db"],
    steps: [
      s("timer", "job", "02:01 run"),
      s("job", "db", "settle"),
      s("db", "job", "connection reset", "fail"),
      s("job", "job", "catch: log it, count it", "fix"),
      s("job", "timer", "returns normally", "reply"),
      s("timer", "job", "02:02 run", "fix"),
      s("job", "db", "settle", "fix"),
    ],
    end: { ok: true, label: "One run lost", place: "log", db: "1 error, with its cause", text: "The job may fail. The schedule may not. And an alert says when the last good run was." },
  },
};

export const STORY_IDS = Object.keys(STORIES) as StoryId[];

export class ThreadStoryScene extends StoryPlayer<StoryId, Lane> {
  constructor(options?: EngineOptions) {
    super(STORIES, LABELS, "hb-none", options);
  }
}
