/**
 * The incident drill: the pager rings, and every look and every move costs minutes. Five evenings, one set of buttons.
 * Pure: what is on screen follows from the incident and the list of things done so far.
 */
import type { Chart } from "../cases/cases.ts";
import { budgetUsed, clockAt } from "./kit.ts";

export type LookId = "changes" | "where" | "trace" | "logs";
export type DoId = "rollback" | "restart" | "scale" | "shed" | "points" | "paypage" | "takeout" | "tell";
export type ActId = LookId | DoId;

/** What it costs, in minutes. */
export const ACTS: Readonly<Record<ActId, { label: string; min: number }>> = {
  changes: { label: "What was changed today?", min: 1 },
  where: { label: "Which endpoints and servers are hit?", min: 1 },
  trace: { label: "Follow one bad request, step by step", min: 2 },
  logs: { label: "Read the error log", min: 4 },
  rollback: { label: "Go back to the version before", min: 4 },
  restart: { label: "Restart all servers", min: 3 },
  scale: { label: "Add twelve servers", min: 5 },
  shed: { label: "Turn away half of the traffic", min: 1 },
  points: { label: "Switch bonus points off", min: 1 },
  paypage: { label: "Switch the new pay page off", min: 1 },
  takeout: { label: "Take the worst server out", min: 2 },
  tell: { label: "Tell customers what’s going on", min: 1 },
};
export const LOOKS: readonly LookId[] = ["changes", "where", "trace", "logs"];
export const DOES: readonly DoId[] = ["rollback", "restart", "takeout", "points", "paypage", "shed", "scale", "tell"];

/** One minute of the service. `lost`: share of customers who can’t book. */
export interface Level {
  lost: number;
  /** Failed requests, in percent. */
  errors: number;
  /** p99 in seconds. */
  slow: number;
  /** Requests a second. */
  load: number;
}
const CALM: Level = { lost: 0, errors: 0.02, slow: 0.4, load: 1000 };
export interface Incident {
  id: string;
  title: string;
  page: string;
  level: (done: ReadonlySet<ActId>) => Level;
  says: Readonly<Record<ActId, string>>;
  best: readonly ActId[];
  /** Why that was the way. */
  why: string;
  question: { options: ReadonlyArray<{ text: string; right?: boolean; why: string }> };
}

const TOLD = "“We’re having trouble with bookings, and we’re working on it. Next update in 30 minutes.” Support stops asking you.";
export const INCIDENTS: readonly Incident[] = [
  {
    id: "errors",
    title: "One booking in twelve fails",
    page: "8% of bookings fail. The month’s budget goes 80 times too fast.",
    level: (d) => (d.has("rollback") ? CALM : { lost: 0.08, errors: 8, slow: 0.5, load: 1000 }),
    says: {
      changes: "20:01 Booking, version 42. 17:30 a new text in the mail. Nothing else today.",
      where: "Only POST /bookings. All twelve servers, about 8% on each.",
      trace: "Booking answers 500 after 40 ms. It never got as far as Payment.",
      logs: "4,000 lines: “cannot read seat type SOFA”. The new version doesn’t know sofas. Good to know, but the customers are still waiting.",
      rollback: "Version 41 is back on all servers. The errors stop.",
      restart: "Version 42 starts again on all servers, with the same mistake in it.",
      scale: "Now 24 servers have version 42. Still 8%.",
      shed: "Half of the customers see “one moment please”, and 8% of the others still fail.",
      points: "Bonus points are off. It makes no difference.",
      paypage: "The old pay page is back. It makes no difference.",
      takeout: "All servers are equally bad. One less changes nothing.",
      tell: TOLD,
    },
    best: ["changes", "rollback"],
    why: "Errors that begin three minutes after a release, on all servers: that’s reason enough to go back. You don’t need to know about sofas for that.",
    question: {
      options: [
        { text: "A test for bookings with sofas", why: "Write it, by all means. It only catches this one mistake again." },
        { text: "Releases go to one request in ten first, and go back by themselves", right: true, why: "Then the next mistake of this kind hits 0.8% of bookings for a few minutes, whatever it is." },
        { text: "The developer has to test more carefully", why: "That changes nothing in the system. The next person in a hurry will be somebody else." },
      ],
    },
  },
  {
    id: "slow",
    title: "Everything takes six seconds",
    page: "Bookings are slow: p99 is 6.2 s. 40% of customers give up.",
    level: (d) => (d.has("points") ? CALM : { lost: 0.4, errors: 3, slow: 6.2, load: 1000 }),
    says: {
      changes: "Nothing today. The last release was on Tuesday.",
      where: "Every endpoint of Booking, on all twelve servers. The CPU is at 9%.",
      trace: "6.1 of 6.2 seconds: waiting for “GET /points” from the bonus points service.",
      logs: "“Timeout” and “no thread free”, thousands of times, from everywhere in the code. It takes a while to see what came first.",
      rollback: "Tuesday’s version is gone, last week’s is back. It waits just as long.",
      restart: "For half a minute it’s fast. Then all threads are waiting again.",
      scale: "Twelve more servers, and all of them wait, too.",
      shed: "Half of the customers are turned away. The others still wait six seconds.",
      points: "Booking no longer asks for points. Customers can book, only their points come later.",
      paypage: "The old pay page is back. It makes no difference.",
      takeout: "All servers are equally slow. One less changes nothing.",
      tell: TOLD,
    },
    best: ["trace", "points"],
    why: "Slow with an idle CPU means: it waits for somebody. One trace shows for whom. Points aren’t needed to sell a ticket, so switch them off.",
    question: {
      options: [
        { text: "An alert for when the points service is slow", why: "You’d know a little sooner, and bookings would stop just the same." },
        { text: "More threads for the Booking service", why: "They fill up as well, only a minute later." },
        { text: "Points get a timeout of 200 ms, and booking goes on without them", right: true, why: "Now a slow points service costs a few points, not all bookings. No human is needed." },
      ],
    },
  },
  {
    id: "crowd",
    title: "The film everybody wants to see",
    page: "Bookings are slow and fail: p99 is 9 s, 80% of customers can’t book.",
    level: (d) => {
      const load = 4200;
      if (d.has("scale")) return { ...CALM, load };
      if (d.has("shed")) return { lost: 0.5, errors: 0.1, slow: 0.8, load: 2100 };
      if (d.has("restart") || d.has("takeout")) return { lost: 0.95, errors: 60, slow: 10, load };
      return { lost: 0.8, errors: 45, slow: 9, load };
    },
    says: {
      changes: "Nothing of ours. At 20:00 a film with a big star went on sale.",
      where: "Every endpoint, all twelve servers. CPU at 98%, four times the usual requests.",
      trace: "A little of everything: each step takes ten times as long as usual. Nothing stands out.",
      logs: "“Queue full”, “timeout”, “queue full”. It only says that there’s too much of everything.",
      rollback: "The version before takes over, server after server, with empty caches. It can’t handle the crowd either.",
      restart: "All customers land on servers with empty caches. Now it’s 95% who can’t book.",
      scale: "24 servers share the work. All customers can book.",
      shed: "Half of them see “one moment please”. The other half can book again, and fast.",
      points: "A little less work for each booking. Nobody notices a difference.",
      paypage: "The old pay page is back. It makes no difference.",
      takeout: "Eleven servers now do the work of twelve. It gets worse.",
      tell: TOLD,
    },
    best: ["where", "shed", "scale"],
    why: "Four times the traffic on busy servers. New servers take five minutes, so turn half of the customers away first. Then the other half can book at once.",
    question: {
      options: [
        { text: "A waiting room that opens by itself, and more servers before a big sale", right: true, why: "The start of a sale is known days before. And if it’s ever more than expected, the waiting room protects those who are in." },
        { text: "Autoscaling will do it", why: "It helps with slow growth. Here the traffic was four times as high within a minute, and new servers need five." },
        { text: "Always run 48 servers", why: "It works, and costs four times as much on every quiet day of the year." },
      ],
    },
  },
  {
    id: "one",
    title: "It fails, and then it works",
    page: "6% of bookings fail or are slow. Many work on the second try.",
    level: (d) => (["takeout", "restart", "rollback"].some((x) => d.has(x as ActId)) ? CALM : { lost: 0.06, errors: 5, slow: 7, load: 1000 }),
    says: {
      changes: "Nothing today. The last release was twelve days ago.",
      where: "All endpoints, but only on one server: number 7. The other eleven are fine.",
      trace: "This request stood still for 7 seconds inside server 7. The one after it, on server 3, took 90 ms.",
      logs: "All errors are from server 7: “GC overhead limit exceeded”. Its memory is full.",
      rollback: "All servers started again with last month’s version, server 7 too. The errors stop. The leak comes back in twelve days, and what was in its memory is gone.",
      restart: "Server 7 has empty memory again, and the errors stop. The leak comes back in twelve days, and what was in its memory is gone.",
      scale: "Server 7 now gets half as many requests. 3% still fail there.",
      shed: "Half of the customers are turned away, and server 7 still breaks some of the others.",
      points: "Bonus points are off. It makes no difference.",
      paypage: "The old pay page is back. It makes no difference.",
      takeout: "Server 7 gets no more requests. The errors stop, and its full memory is still there for you to look at.",
      tell: TOLD,
    },
    best: ["where", "takeout"],
    why: "“It works on the second try” often means: one of many is bad. Take it out, don’t kill it. Its memory is the only thing that can tell you what leaks.",
    question: {
      options: [
        { text: "Restart all servers every night", why: "It hides the leak until the day it gets faster." },
        { text: "Give each server twice the memory", why: "Then it takes 24 days, not twelve." },
        { text: "The health check notices a server like this, and the leak is repaired", right: true, why: "The first keeps customers away from the next bad server, whatever is wrong with it. The second takes away this cause." },
      ],
    },
  },
  {
    id: "silent",
    title: "No errors, and no bookings",
    page: "Bookings are 35% below a usual Friday. Errors and response times are normal.",
    level: (d) => (d.has("paypage") ? CALM : { ...CALM, lost: 0.35, load: 900 }),
    says: {
      changes: "20:00 the flag “new pay page” went from 5% to 100%. No release today.",
      where: "All servers are fine. POST /payments has a third fewer requests than usual. Nearly all missing ones are from phones.",
      trace: "There is no bad request to follow. Everything that arrives is answered in 90 ms.",
      logs: "Nothing. A button that can’t be seen doesn’t write a log line.",
      rollback: "The version before is back. The flag is still on, and so is the new pay page.",
      restart: "All servers are fresh, and still have nothing to complain about.",
      scale: "24 bored servers.",
      shed: "Now half of the customers can’t even get in.",
      points: "Bonus points are off. It makes no difference.",
      paypage: "The old pay page is back within 20 seconds. On small phones, the button of the new one was below the edge of the screen.",
      takeout: "All servers are fine. One less changes nothing.",
      tell: TOLD,
    },
    best: ["changes", "paypage"],
    why: "No errors doesn’t mean no problem. Customers who can’t press the button never reach your servers. A flag is a change like a release, so it belongs on the same list.",
    question: {
      options: [
        { text: "An alert for errors in the browser", why: "Useful, but there was no error here. The button was only out of sight." },
        { text: "Flags go up in steps, and bookings per minute are compared at each step", right: true, why: "At 25% it would have been visible: fewer bookings in the group with the new page. That’s a canary for the business number." },
        { text: "Change flags only by day", why: "Then it’s the same loss, with better light." },
      ],
    },
  },
];

const START = "20:04";
/** Bookings a minute on a Friday evening. */
export const PER_MIN = 600;
const BEFORE = 20;
/** After so many minutes, somebody else takes over. */
export const LIMIT = 45;

export interface Entry {
  at: string;
  act: ActId;
  text: string;
}
export interface Drill {
  minute: number;
  clock: string;
  now: Level;
  over: "solved" | "late" | null;
  log: Entry[];
  /** Bookings lost up to now. */
  lost: number;
  /** Share of the month’s error budget. */
  budget: number;
  charts: Chart[];
}
export const incident = (id: string): Incident => INCIDENTS.find((x) => x.id === id) ?? INCIDENTS[0];

export function play(x: Incident, acts: readonly ActId[]): Drill {
  const done = new Set<ActId>();
  const levels: Level[] = Array.from({ length: BEFORE }, (_, i) => ({ ...CALM, slow: 0.38 + (i % 3) * 0.02, load: 980 + ((i * 7) % 5) * 10 }));
  const log: Entry[] = [];
  let now = x.level(done);
  // it began two minutes before the pager rang
  let minute = 0;
  let sum = now.lost * 2;
  levels.push(now, now);
  let over: Drill["over"] = null;
  for (const a of acts) {
    if (over) break;
    for (let i = 0; i < ACTS[a].min; i++) {
      levels.push(now);
      sum += now.lost;
    }
    minute += ACTS[a].min;
    done.add(a);
    now = x.level(done);
    log.push({ at: clockAt(START, minute), act: a, text: x.says[a] });
    if (now.lost === 0) over = "solved";
    else if (minute >= LIMIT) over = "late";
  }
  levels.push(now, ...(over === "solved" ? [now, now, now] : []));
  const from = clockAt(START, minute - 23);
  const to = clockAt(START, minute);
  const last = levels.slice(-24);
  const chart = (label: string, f: (l: Level) => number, max: number, unit: string): Chart => ({ label, values: last.map(f), max, now: `${f(now).toLocaleString("en-US", { maximumFractionDigits: 1 })}${unit}`, axis: [from, to] });
  return {
    minute,
    clock: to,
    now,
    over,
    log,
    lost: Math.round(sum * PER_MIN),
    budget: budgetUsed(1, sum),
    charts: [
      chart("Failed requests", (l) => l.errors, 65, " %"),
      chart("p99", (l) => l.slow, 10, " s"),
      chart("Requests a second", (l) => l.load, 4400, ""),
      chart("Bookings a minute", (l) => Math.round((1 - l.lost) * PER_MIN), 660, ""),
    ],
  };
}

export interface Report {
  minutes: number;
  lost: number;
  best: { minutes: number; lost: number; acts: readonly ActId[] };
  verdict: string;
  /** What cost time without helping, and what was missing. */
  notes: string[];
}
export function reportOf(x: Incident, acts: readonly ActId[]): Report {
  const me = play(x, acts);
  const top = play(x, x.best);
  const notes: string[] = [];
  const did = me.log.map((e) => e.act);
  const useless = did.filter((a) => (DOES as readonly string[]).includes(a) && a !== "tell" && !x.best.includes(a) && !(me.over === "solved" && a === did.at(-1)));
  if (useless.length) notes.push(`${useless.map((a) => `“${ACTS[a].label}”`).join(" and ")} cost ${useless.reduce((n, a) => n + ACTS[a].min, 0)} minutes and didn’t help.`);
  const firstDo = did.findIndex((a) => (DOES as readonly string[]).includes(a) && a !== "tell");
  if (firstDo === 0) notes.push("You acted before you looked. One minute with the list of changes or the servers usually pays off.");
  if (did.includes("logs")) notes.push("Reading the log took four minutes. It tells you the cause, and that’s for afterwards.");
  if (me.over === "solved" && !x.best.includes(did.at(-1)!)) notes.push("It worked, and it also threw away the traces. See below for a better move.");
  if (me.minute > 10 && !did.includes("tell")) notes.push("It took over ten minutes, and customers heard nothing from you.");
  if (me.over === "late") notes.push(`After ${LIMIT} minutes a colleague took over. Asking for help earlier is not a weakness, it’s the rule.`);
  const verdict = me.over === "late" ? "Somebody else had to end it" : me.lost <= top.lost * 1.05 ? "As fast as it gets" : me.lost <= top.lost * 2 ? "Well done, with a small detour" : "Solved, and it took a while";
  return { minutes: me.minute, lost: me.lost, best: { minutes: top.minute, lost: top.lost, acts: x.best }, verdict, notes };
}
