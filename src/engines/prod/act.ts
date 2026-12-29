/**
 * The second half of the On-Call Lab: getting customers back, and releasing without hurting them. Same cinema app as in
 * watch.ts. Times, loads and shares are examples; the rules behind them are in docs/PRODUCTION-TOPIC.md.
 */
import { dice } from "../design/kit.ts";
import { budgetUsed, clockAt, good, mins, opts, pct1, text, wrong, type Cfg, type ProdProblem, type Setting, type Step } from "./kit.ts";

export const A = {
  first: { key: "first", label: "The first move", options: [["why", "find out why"], ["restart", "restart all servers"], ["undo", "undo the last change, if there was one"]] },
  other: { key: "other", label: "If nothing was changed", options: [["why", "look for the cause"], ["menu", "go down a list of quick remedies"]] },
  tell: { key: "tell", label: "Who does what", options: [["all", "everybody tries things"], ["roles", "one leads, one changes, one informs"]] },
  tries: { key: "tries", label: "After an error, the app tries again", options: [["three", "at once, up to three times"], ["wait", "up to three times, with growing random waits"], ["budget", "with waits, one extra per ten requests at most"]] },
  queue: { key: "queue", label: "When too many wait, the server", options: [["all", "takes them all into the queue"], ["drop", "answers 503 to the ones it can’t serve in time"]] },
  move: { key: "move", label: "The person on call", options: [["none", "waits. It’s repaired, after all"], ["restart", "restarts all servers at once"], ["slow", "restarts, and lets customers in bit by bit"]] },
  how: { key: "how", label: "The new version goes to", options: [["roll", "all servers, one after another"], ["canary", "one request in ten first"]] },
  compare: { key: "compare", label: "It’s compared with", options: [["before", "the same time yesterday"], ["old", "the old version, right now"]] },
  bake: { key: "bake", label: "Before it goes to all", options: [["five", "5 minutes pass"], ["hour", "an hour and 1,000 requests pass"]] },
  back: { key: "back", label: "If it’s worse", options: [["hand", "somebody looks at it and decides"], ["auto", "it goes back by itself"]] },
  show: { key: "show", label: "Customers get the new seat map", options: [["deploy", "with the deployment"], ["flag", "by a flag: 5% first, then more"]] },
  who: { key: "who", label: "Who is in the 5%", options: [["dice", "decided by chance at each request"], ["id", "decided by the customer’s id"]] },
  dead: { key: "dead", label: "The flag service doesn’t answer", options: [["wait", "the page waits for it"], ["last", "the last known value counts"]] },
  end: { key: "end", label: "When all customers have it", options: [["stay", "the flag stays in the code"], ["date", "the flag goes, by a fixed date"]] },
  column: { key: "column", label: "The new release", options: [["rename", "renames the column"], ["add", "adds a new column, and keeps the old one"]] },
  write: { key: "write", label: "The new version writes", options: [["new", "only the new column"], ["both", "both columns"]] },
  fill: { key: "fill", label: "Rows from before", options: [["no", "stay as they are"], ["batch", "are copied over, in small batches"]] },
  drop: { key: "drop", label: "The old column goes", options: [["now", "at the end of this release"], ["later", "in a later one, when nobody uses it"]] },
  cause: { key: "cause", label: "The cause, as written down", options: [["person", "Ana sent out a wrong setting"], ["system", "a wrong setting reaches all servers unchecked"]] },
  act: { key: "act", label: "What will be done", options: [["careful", "everybody will be more careful"], ["many", "14 good ideas, for the backlog"], ["owned", "two changes, each with an owner and a date"]] },
  when: { key: "when", label: "It’s written after", options: [["big", "large outages only"], ["near", "near misses, too"]] },
} satisfies Record<string, Setting>;

/* ------------------------------------------------------------------ 7. undo first */
type Trouble = "release" | "config" | "partner" | "crowd" | "stuck";
const QUICK = 15;
const DETECT = 4;
const troubleOf = (n: number): { kind: Trouble; find: number; y: number } => {
  const d = dice(n);
  const x = d.next();
  return { kind: x < 0.45 ? "release" : x < 0.57 ? "config" : x < 0.71 ? "partner" : x < 0.85 ? "crowd" : "stuck", find: 25 + Math.round(d.next() * 45), y: d.next() };
};
const SIGN: Record<Trouble, string> = {
  release: "8% of bookings fail since 20:04. A new version went out at 20:02",
  config: "Bookings take 6 seconds since 20:04. A pool size was changed at 20:01",
  partner: "Bookings fail since 20:04. The bonus points service doesn’t answer. Nothing of ours was changed",
  crowd: "Everything is slow since 20:04. A film with a big star went on sale, five times the usual traffic",
  stuck: "One request in twelve fails since 20:04. One of twelve servers has run out of memory",
};
const REMEDY: Partial<Record<Trouble, { what: string; min: number }>> = {
  partner: { what: "Switches bonus points off. Bookings work without them", min: 5 },
  crowd: { what: "Turns away what’s too much, and adds servers", min: 7 },
  stuck: { what: "Takes the broken server out of rotation", min: 4 },
};
/** Minutes until customers can book again, and what happened on the way. */
function rescue(c: Cfg, n: number): { min: number; steps: Step[]; type: string | null } {
  const { kind, find } = troubleOf(n);
  const steps: Step[] = [{ who: `Incident ${n}`, what: SIGN[kind] }];
  let min = DETECT;
  if (c.first === "why") {
    steps.push({ who: "On call", what: `Reads logs and code for ${find} minutes, then knows why`, tone: "bad" });
    return { min: min + find + 5, steps, type: "search" };
  }
  if (c.first === "restart") {
    if (kind === "stuck") return { min: min + 6, steps: [...steps, { who: "On call", what: "Restarts everything. The broken server comes back healthy", tone: "fix" }], type: null };
    steps.push({ who: "On call", what: kind === "crowd" ? "Restarts everything. The servers start with empty caches, and fall over" : "Restarts everything. The servers come back, and it’s the same as before", tone: "bad" });
    return { min: min + 10 + find, steps, type: "restart" };
  }
  if (kind === "release" || kind === "config") return { min: min + (kind === "release" ? 5 : 2), steps: [...steps, { who: "On call", what: kind === "release" ? "Goes back to the last version. The reason can wait" : "Sets the old pool size again. The reason can wait", tone: "fix" }], type: null };
  steps.push({ who: "On call", what: "Looks at the list of changes: nothing today" });
  min += 1;
  if (c.other === "why") return { min: min + find + 5, steps: [...steps, { who: "On call", what: `Looks for the cause for ${find} minutes`, tone: "bad" }], type: "nochange" };
  const r = REMEDY[kind]!;
  return { min: min + r.min, steps: [...steps, { who: "On call", what: r.what, tone: "fix" }], type: null };
}
const CROSSED = 0.25;
export const rollback: ProdProblem = {
  id: "rollback",
  title: "Errors since 20:04",
  pattern: "Incident response · “errors are up, what do you do first?”",
  goal: "240 incidents, and each minute costs bookings. Decide what to do first, so that customers can book again within 15 minutes.",
  hint: "What do customers need at this moment: the reason, or a working app? Over half of these incidents started with something that you changed. What takes five minutes, and what takes an hour?",
  win: "First stop the harm, then look for the cause. Most incidents start with a change, so undo it: that works before anybody knows why. If nothing was changed, go down the list: take out the broken server, switch off what isn’t needed, turn away what’s too much. One person leads, and only one changes things.",
  cases: "incidents",
  settings: [A.first, A.other, A.tell],
  goals: [
    { label: `Customers can book again within ${QUICK} minutes`, types: ["search", "restart", "nochange"] },
    { label: "Nobody undoes what somebody else just did", types: ["crossed"] },
  ],
  fixes: () => ({
    search: { fix: "undo the last change first, and look for the reason later", key: "first" },
    restart: { fix: "look at what was changed, and undo that", key: "first" },
    nochange: { fix: "have a list of quick remedies ready", key: "other" },
    crossed: { fix: "give the roles to people", key: "tell" },
  }),
  setup: (c) =>
    text(
      `
# Runbook: bookings fail or are slow

1. Open an incident
?tell-all|   Everybody joins the call and helps.
?tell-roles|   Lead: decides, and touches nothing.
?tell-roles|   Operations: the only one who changes things.
?tell-roles|   Updates: tells customers, every 30 minutes.

2. First move
?first-why|   Read the logs until you know why.
?first-restart|   kubectl rollout restart deployment/booking
?first-undo|   What changed in the last hour? Undo it:
?first-undo|   kubectl rollout undo deployment/booking

3. If nothing was changed
?other-why|   Look for the cause, and repair it.
?other-menu|   One server bad?       take it out of rotation
?other-menu|   A partner is down?    switch that feature off
?other-menu|   Too much traffic?     turn some away, add servers
?other-menu|   A data centre down?   send traffic to the other

4. When customers can book again
   Now find out why. Keep logs and one heap dump.`,
      opts(c),
    ),
  run: (c, n) => {
    const { min, steps, type } = rescue(c, n);
    const end: Step = { who: "Customers", what: `Can book again after ${min} minutes`, tone: min > QUICK ? "bad" : "fix" };
    if (type) {
      const why = {
        search: `It’s good to know why. But for ${min} minutes customers couldn’t book, and undoing the change would have taken five.`,
        restart: "A restart brings back the same version with the same settings, and with empty caches. It only helps when a server is stuck.",
        nochange: "Nothing to undo, so the search begins. Customers wait for as long as it takes.",
      }[type]!;
      return wrong(type, why, [...steps, end]);
    }
    if (c.tell === "all" && troubleOf(n).y < CROSSED) return wrong("crossed", "Two people changed things at the same moment. Now nobody knows which of the two helped, or made it worse.", [...steps, { who: "A colleague", what: "Changes the timeouts at the same time, and tells nobody", tone: "bad" }]);
    return good([...steps, end]);
  },
  kpis: (c) => {
    const all = Array.from({ length: 240 }, (_, i) => rescue(c, i + 1).min).sort((a, b) => a - b);
    return [
      { label: "Half of them are over after", value: mins(all[120]), tone: all[120] > QUICK ? "bad" : "ok" },
      { label: "The longest one takes", value: mins(all[239]), tone: all[239] > QUICK ? "bad" : "ok" },
    ];
  },
  tool: "Kubernetes keeps the last ten versions of a Deployment, and kubectl rollout undo goes back to the one before. It never does that by itself. Write all changes, settings and flags as well, to one list with the time, so that “what changed?” takes ten seconds.",
};

/* ------------------------------------------------------------------ 8. repaired, and still down */
const TICK_S = 5;
const ASK = 800;
const CAN = 1000;
const PATIENCE_S = 3;
/** Saying no costs a third of what serving costs. */
const NO_COST = 1 / 3;
const HIT1 = 180;
const HIT2 = 720;
const HIT_S = 60;
const BACK1 = HIT1 + HIT_S + 300;
const BACK2 = HIT2 + HIT_S + 180;
export interface Moment {
  /** Share of the customers who got their booking, 0 to 1. */
  served: number;
  /** Requests a second that arrive, repeats included. */
  load: number;
  /** Seconds that a new request has to wait. */
  wait: number;
}
const storms = new Map<string, Moment[]>();
/** 20 minutes in steps of a second: customers, their repeats, the queue and the servers. */
export function evening(c: Cfg): Moment[] {
  const key = `${c.tries}|${c.queue}|${c.move}`;
  const had = storms.get(key);
  if (had) return had;
  const total = 240 * TICK_S;
  /** Attempts that arrive at a second, by how often they were tried before. */
  const due = Array.from({ length: total + 10 }, () => [0, 0, 0, 0]);
  const secs: Moment[] = [];
  let queue = 0;
  let restarted = -1;
  let ramp = false;
  for (let t = 0; t < total; t++) {
    const hit = (t >= HIT1 && t < HIT1 + HIT_S) || (t >= HIT2 && t < HIT2 + HIT_S);
    if (t === HIT1 + HIT_S + 60 && c.move !== "none" && secs[t - 1].served < 0.95) {
      restarted = t;
      queue = 0;
      ramp = c.move === "slow";
    }
    const warm = restarted < 0 ? 1 : 0.3 + 0.7 * Math.min(1, (t - restarted) / 120);
    const can = (hit ? 0.1 : 1) * warm * CAN;
    const open = ramp ? [0.1, 0.4, 0.7, 1][Math.min(3, Math.floor((t - restarted) / 60))] : 1;
    const come = due[t].map((x, k) => (k === 0 ? ASK * open : x * open));
    const load = come.reduce((a, b) => a + b, 0);
    let ok: number;
    if (c.queue === "drop") {
      queue = 0;
      ok = load <= can ? load : Math.max(0, (can - NO_COST * load) / (1 - NO_COST));
    } else {
      queue += load;
      ok = queue / can > PATIENCE_S ? 0 : load;
      queue = Math.max(0, queue - can);
    }
    const lost = load ? 1 - ok / load : 0;
    let extra = c.tries === "budget" ? ASK * open * 0.1 : Infinity;
    for (let k = 0; k < 3; k++) {
      const again = Math.min(come[k] * lost, extra);
      extra -= again;
      due[t + (c.tries === "three" ? 1 : 2 ** k)][k + 1] += again;
    }
    secs.push({ served: Math.min(1, ok / ASK), load, wait: c.queue === "drop" ? Math.min(1, load / can) : queue / can });
  }
  const out = Array.from({ length: 240 }, (_, i) => {
    const s = secs.slice(i * TICK_S, (i + 1) * TICK_S);
    const mean = (f: (m: Moment) => number) => s.reduce((a, m) => a + f(m), 0) / s.length;
    return { served: mean((m) => m.served), load: mean((m) => m.load), wait: mean((m) => m.wait) };
  });
  storms.set(key, out);
  return out;
}
const at = (s: number): string => `${clockAt("20:00", Math.floor(s / 60))}:${String(s % 60).padStart(2, "0")}`;
export const storm: ProdProblem = {
  id: "storm",
  title: "Repaired, and still down",
  pattern: "Cascading failure · “the database is back, why is the site still down?”",
  goal: "The database hangs from 20:03 to 20:04, then it’s perfectly healthy. Get bookings back within five minutes. At 20:12 it hangs for another minute. This time nobody helps.",
  hint: "800 customers a second, and the servers can serve 1,000. If each of them tries four times, how many requests is that? And who is still waiting for an answer that lies in the queue for a minute?",
  win: "The repeats keep it down, not the database. Four tries make 3,200 requests a second out of 800. Letting customers in bit by bit gets you out once. So that it gets up by itself, limit the repeats for the whole app, not per request, and turn away early what you can’t serve in time.",
  cases: "times five seconds, from 20:00 to 20:20",
  settings: [A.tries, A.queue, A.move],
  goals: [
    { label: "From 20:09 on, everybody can book again", types: ["stuck"] },
    { label: "After the second hiccup, it gets up by itself", types: ["again"] },
    { label: "Down for at most four minutes on the way", types: ["down"], allow: 48 },
  ],
  fixes: (c) => {
    const f = c.tries === "budget" ? { fix: "don’t take in more than you can serve in time", key: "queue" } : { fix: "limit the repeats for the whole app: one extra per ten requests", key: "tries" };
    return { stuck: f, again: f, down: f };
  },
  setup: (c) =>
    text(
      `
# in the app that calls Booking
retry:
  attempts: 4
?tries-three|  wait: 0ms
?later|  wait: 1s, 2s, 4s     # and a random part
?tries-budget|  budget: 10%          # of all requests, for all users

# in the Booking service
?queue-all|server.tomcat.accept-count: 100000   # everybody may wait
?queue-drop|server.tomcat.threads.max: 200
?queue-drop|server.tomcat.accept-count: 50      # about a second of work
?queue-drop|# more than that: 503, Retry-After: 5

# 20:05, on call
?move-none|# “The database is back. Give it a minute.”
?move-restart|kubectl rollout restart deployment/booking
?move-slow|kubectl rollout restart deployment/booking
?move-slow|gateway: let in 10%      # the others see “one moment”
?move-slow|gateway: 40%, 70%, 100%  # one step per minute`,
      { ...opts(c), later: c.tries !== "three" },
    ),
  run: (c, n) => {
    const s = (n - 1) * TICK_S;
    const m = evening(c)[n - 1];
    const steps: Step[] = [
      { who: at(s), what: (s >= HIT1 && s < HIT1 + HIT_S) || (s >= HIT2 && s < HIT2 + HIT_S) ? "The database hangs" : s < HIT1 ? "A normal Friday evening" : "The database is healthy" },
      { who: "Requests", what: `${Math.round(m.load).toLocaleString("en-US")} a second, from ${ASK} customers a second` },
      { who: "Queue", what: m.wait < 1 ? "Short" : `A new request would wait ${mins(m.wait / 60) === "under a minute" ? `${Math.round(m.wait)} seconds` : mins(m.wait / 60)}. After ${PATIENCE_S} seconds the customer is gone`, tone: m.wait > PATIENCE_S ? "bad" : undefined },
      { who: "Customers", what: `${pct1(m.served)} can book`, tone: m.served < 0.95 ? "bad" : "fix" },
    ];
    if (m.served >= 0.95) return good(steps);
    const hangs = (s >= HIT1 && s < HIT1 + HIT_S) || (s >= HIT2 && s < HIT2 + HIT_S);
    if (hangs) return wrong("down", "The database hangs. Nobody can prevent that now, only keep it short.", [...steps, { who: "On call", what: "Waits for the database" }]);
    const gated = c.move === "slow" && s >= HIT1 + HIT_S + 60 && s < BACK1;
    const why = gated
      ? "Customers are let in bit by bit. It works, and it takes a few minutes in which many still see “one moment please”."
      : m.load > CAN * 1.2
        ? "The database is healthy again. But the repeats alone are more than the servers can handle, and each failure makes new ones."
        : "The servers work hard, on old requests from the queue. The customers who sent them are long gone.";
    return wrong(s < BACK1 ? "down" : s < HIT2 ? "stuck" : s < BACK2 ? "down" : "again", why, steps);
  },
  kpis: (c) => {
    const e = evening(c);
    const down = e.filter((m) => m.served < 0.95).length / 12;
    const peak = Math.max(...e.map((m) => m.load));
    return [
      { label: "Down, of 20 minutes", value: mins(down), tone: down > 4 ? "bad" : "ok" },
      { label: "Most requests a second", value: Math.round(peak).toLocaleString("en-US"), tone: peak > CAN ? "bad" : "ok" },
    ];
  },
  chart: (c) => {
    const values = evening(c).map((m) => m.served * 100);
    return { label: "Customers who can book, in %", values, max: 105, now: `${Math.round(values.at(-1)!)}% at 20:20`, axis: ["20:00", "20:20"] };
  },
  tool: "Resilience4j limits the tries of one request. A budget for all of them is built into gRPC (retryThrottling) and into Envoy and Linkerd. To let customers in slowly, use a rate limit at the gateway or a waiting room at the CDN. Have it ready before you need it.",
};

/* ------------------------------------------------------------------ 9. canary */
type Rel = "fine" | "friday" | "broken" | "sunday" | "leak";
const relOf = (n: number): { kind: Rel; e: number; min: number } => {
  const d = dice(n);
  const x = d.next();
  const y = d.next();
  const kind: Rel = x < 0.42 ? "fine" : x < 0.56 ? "friday" : x < 0.78 ? "broken" : x < 0.87 ? "sunday" : "leak";
  return { kind, e: kind === "sunday" ? 0.03 : 0.3 + y * 0.3, min: 20 + Math.round(d.next() * 25) };
};
export const canary: ProdProblem = {
  id: "canary",
  title: "One in ten first",
  pattern: "Canary · “how do you release without hurting all customers?”",
  goal: "240 releases, and some of them are bad. A bad one may reach only a few customers, and only for a short time. A good one isn’t stopped.",
  hint: "Every Friday evening there are more errors than on Thursday, with any version. How would you know that the new one is to blame? And what would you miss if you look for only five minutes?",
  win: "Give the new version a small share of real traffic, and compare it with the old one in the same minutes. Then the day of the week and the crowd are the same for both. Wait for enough requests and enough time. A leak needs an hour to show. And let the machine go back, because it doesn’t go for lunch.",
  cases: "releases",
  settings: [A.how, A.compare, A.bake, A.back],
  goals: [
    { label: "A bad version never reaches all customers", types: ["all", "hidden", "soon"] },
    { label: "It’s gone before 2% of the budget is", types: ["late"] },
    { label: "Good versions aren’t stopped", types: ["false"] },
  ],
  fixes: () => ({
    all: { fix: "give it one request in ten first", key: "how" },
    hidden: { fix: "compare it with the old version at the same moment", key: "compare" },
    false: { fix: "compare it with the old version at the same moment", key: "compare" },
    soon: { fix: "wait longer. Some faults need time to show", key: "bake" },
    late: { fix: "let it go back by itself", key: "back" },
  }),
  setup: (c) =>
    text(
      `
?how-roll|kind: Deployment
?how-roll|spec:
?how-roll|  strategy:
?how-roll|    rollingUpdate: { maxSurge: 25%, maxUnavailable: 0 }
?how-roll|    # healthy means: the pod answers /ready
?how-canary|kind: Rollout                  # Argo Rollouts
?how-canary|spec:
?how-canary|  strategy:
?how-canary|    canary:
?how-canary|      steps:
?how-canary|      - setWeight: 10
?how-canary|      - pause: { duration: ${c.bake === "five" ? "5m }" : "1h }   # and 1,000 requests"}
?manual|      - pause: {}              # until somebody says go
?how-canary|      - setWeight: 100
---
kind: AnalysisTemplate
spec:
  metrics:
  - name: failed-or-slow
    interval: 1m
    failureLimit: ${c.back === "auto" ? "2            # then back to the old one" : "1000         # only shows it, doesn’t act"}
?compare-before|    # yesterday at this time, plus a bit
?compare-old|    # the old version, in the same minutes, plus a bit
    successCondition: >
?compare-before|      bad(new) <= bad(new offset 1d) + 0.01
?compare-old|      bad(new) <= bad(old) + 0.01`,
      { ...opts(c), manual: c.how === "canary" && c.back === "hand" },
    ),
  run: (c, n) => {
    const { kind, e, min } = relOf(n);
    const steps: Step[] = [
      {
        who: `Release ${n}`,
        what: {
          fine: "A good version, on an ordinary day",
          friday: "A good version, on Friday evening. There are always more errors then",
          broken: `${pct1(e)} of bookings fail with the new version`,
          sunday: "3% fail with the new version. It’s Sunday morning, and yesterday was a bad day",
          leak: `Looks fine. After ${min} minutes its memory is full, and ${pct1(e)} of bookings fail`,
        }[kind],
      },
    ];
    const isBad = !["fine", "friday"].includes(kind);
    if (c.how === "roll") {
      if (isBad) return wrong("all", "All pods are healthy, so the update went on until every server had the new version. “Healthy” only means that the pod answers. Nobody looked at the bookings.", [...steps, { who: "Kubernetes", what: "Replaces server after server. All pods are ready", tone: "bad" }]);
      return good([...steps, { who: "Kubernetes", what: "Replaces server after server" }]);
    }
    steps.push({ who: "Canary", what: "One request in ten goes to the new version" });
    if (c.compare === "before") {
      if (kind === "friday") return wrong("false", "The new version is fine. It was compared with a quiet Thursday, and lost.", [...steps, { who: "Check", what: "More errors than yesterday at this time. Stopped", tone: "bad" }]);
      if (kind === "sunday") return wrong("hidden", "Yesterday was worse, so the new version looked good next to it. Now everybody has it.", [...steps, { who: "Check", what: "Fewer errors than yesterday. Go on to 100%", tone: "bad" }]);
    }
    if (!isBad) return good([...steps, { who: "Check", what: "As good as the old version. Go on to 100%", tone: "fix" }]);
    if (kind === "leak" && c.bake === "five") return wrong("soon", `After five minutes it looked perfect. The leak shows after ${min}, and by then everybody has the new version.`, [...steps, { who: "Check", what: "Fine after 5 minutes. Go on to 100%", tone: "bad" }]);
    const hand = 45;
    const lost = (m: number) => pct1(budgetUsed(e * 0.1, m));
    if (c.back === "hand" && kind !== "sunday") return wrong("late", `The graph was red at once. Somebody looked after ${hand} minutes, and ${lost(hand)} of the month’s budget was gone.`, [...steps, { who: "Check", what: "Worse than the old version", tone: "bad" }, { who: "The team", what: "Is at lunch", tone: "bad" }]);
    return good([...steps, { who: "Check", what: `Worse than the old version. ${c.back === "auto" ? `Back after 3 minutes, ${lost(3)} of the budget is gone` : "Somebody stops it. With 3% errors that was still early enough"}`, tone: "fix" }]);
  },
  kpis: (c) => [
    { label: "A bad version reaches", value: c.how === "roll" ? "all customers" : "one in ten", tone: c.how === "roll" ? "bad" : "ok" },
    { label: "A good release takes", value: c.how === "roll" ? "10 minutes" : c.bake === "five" ? "15 minutes" : "70 minutes" },
  ],
  tool: "Argo Rollouts or Flagger do this on Kubernetes, and the cloud has it too (CodeDeploy, Cloud Deploy). A Deployment on its own only checks that pods are ready, and never goes back by itself. Test two canaries one after the other, or you won’t know which one is to blame.",
};

/* ------------------------------------------------------------------ 10. feature flag */
type Guest = "fine" | "oldphone" | "twice" | "flagdown" | "spring";
const guestOf = (n: number): Guest => {
  const x = dice(n).next();
  return x < 0.4 ? "fine" : x < 0.6 ? "oldphone" : x < 0.78 ? "twice" : x < 0.89 ? "flagdown" : "spring";
};
export const flag: ProdProblem = {
  id: "flag",
  title: "Live on Friday at six",
  pattern: "Feature flags · “is deployed the same as released?”",
  goal: "The new seat map goes live on Friday at 18:00. If it’s bad, it must be gone in a minute, and nobody may notice the switch.",
  hint: "Undoing a deployment takes ten minutes, and takes along what others put into it. What if the new code were already there on Wednesday, and asleep? Then ask what the switch itself can break.",
  win: "Deploying brings the code to the servers. Releasing shows it to customers. A flag makes these two different moments, and switching off takes seconds. Choose by customer id, so that each one always gets the same. Keep the last value for when the flag service is down. And take the flag out again when you’re done.",
  cases: "customers in the weeks after",
  settings: [A.show, A.who, A.dead, A.end],
  goals: [
    { label: "A bad seat map is gone in a minute", types: ["everyone"] },
    { label: "Each customer always sees the same one", types: ["flip"] },
    { label: "The switch itself breaks nothing", types: ["hang"] },
    { label: "No forgotten switches", types: ["forgotten"] },
  ],
  fixes: () => ({
    everyone: { fix: "put it behind a flag, and start with 5%", key: "show" },
    flip: { fix: "choose by the customer’s id", key: "who" },
    hang: { fix: "go on with the last known value", key: "dead" },
    forgotten: { fix: "give each flag an end date", key: "end" },
  }),
  setup: (c) =>
    text(
      `
?show-deploy|// Friday, 17:50: deploy
?show-deploy|return newSeatMap.show(cinema);
?show-flag|// deployed on Wednesday, asleep until Friday
?show-flag|if (flags.isOn("new-seat-map", customer))
?show-flag|  return newSeatMap.show(cinema);
?show-flag|return oldSeatMap.show(cinema);

# flags.yml
?show-deploy|# no flags yet. If there were one:
new-seat-map:
  owner: seats team
  percent: 5            # then 25, 50, 100
?who-dice|  choose_by: random     # at each request
?who-id|  choose_by: customer   # hash(id) % 100 < percent
?dead-wait|  if_unreachable: wait
?dead-last|  if_unreachable: last_value, else off
?end-stay|  remove_by: null
?end-date|  remove_by: 2027-02-01 # after that, the build fails`,
      opts(c),
    ),
  run: (c, n) => {
    const k = guestOf(n);
    const steps: Step[] = [
      {
        who: "Customer",
        what: {
          fine: "Opens the seat map, picks two seats, books",
          oldphone: "Has an old phone. The new seat map stays white on it",
          twice: "Picks two seats, and opens the page again before paying",
          flagdown: "Opens the seat map while the flag service is down",
          spring: "Opens the page in spring. Somebody is clearing up old settings",
        }[k],
      },
    ];
    const on = c.show === "flag";
    if (k === "oldphone") {
      if (!on) return wrong("everyone", "At 18:00 everybody got it. Going back means a new deployment: ten minutes, and it takes along what three other teams had put in.", [...steps, { who: "Team", what: "Starts the pipeline for the old version. 10 minutes", tone: "bad" }]);
      return good([...steps, { who: "Check", what: "5% have it, and errors go up in this group" }, { who: "Team", what: "Switches the flag off. 20 seconds later the old seat map is back", tone: "fix" }]);
    }
    if (on && k === "twice" && c.who === "dice") return wrong("flip", "The dice are rolled at each request. First the new map, then the old one, and the chosen seats are gone.", [...steps, { who: "Flag", what: "First request: on. Second request: off", tone: "bad" }]);
    if (on && k === "flagdown" && c.dead === "wait") return wrong("hang", "The seat map is fine, and so is the database. The page hangs because a switch can’t be read.", [...steps, { who: "Page", what: "Waits for the flag service until the timeout", tone: "bad" }]);
    if (on && k === "spring" && c.end === "stay") return wrong("forgotten", "The flag was forgotten in the code. Somebody switched it off, and customers got a seat map that nobody has tested for months.", [...steps, { who: "Flag", what: "“new-seat-map”? Sounds old. Off", tone: "bad" }]);
    const ok: Record<Guest, string> = { fine: "Shows the seats", oldphone: "", twice: "Same seat map, same seats", flagdown: on ? "Uses the last value it knew" : "Has no flags to ask for", spring: on ? "The flag is long gone. Everybody has the new map" : "Has no old flags" };
    return good([...steps, { who: "Page", what: ok[k], tone: "fix" }]);
  },
  kpis: (c) => [
    { label: "Taking it back needs", value: c.show === "flag" ? "20 seconds" : "10 minutes", tone: c.show === "flag" ? "ok" : "bad" },
    { label: "A mistake is seen by", value: c.show === "flag" ? "5% at first" : "everybody", tone: c.show === "flag" ? "ok" : "bad" },
  ],
  tool: "Unleash, LaunchDarkly, Flagsmith and others keep the values in the app’s memory, so asking costs nothing. OpenFeature is a common interface for all of them. Release flags should live for a week or two. A few kill switches may stay for good.",
};

/* ------------------------------------------------------------------ 11. the way back is closed */
type Around = "mixed" | "before" | "undone" | "plain";
const momentOf = (n: number): Around => {
  const x = dice(n).next();
  return x < 0.28 ? "mixed" : x < 0.52 ? "before" : x < 0.78 ? "undone" : "plain";
};
export const schema: ProdProblem = {
  id: "schema",
  title: "No way back",
  pattern: "Expand and contract · “how do you rename a column without downtime?”",
  goal: "The column seat becomes seat_no. While it’s rolled out, both versions run side by side. And at 20:10 the new one has to be taken back. No booking may break.",
  hint: "Old and new version use the same database. Look at it with the eyes of the old one: during the rollout, and after going back. What does it need to find there?",
  win: "Never change a column and the code that uses it in one step. First widen: add the new column, write both, copy the old rows. When all read the new one and nobody wants to go back, remove the old one in a later release. At each point the version before still works, and that’s what makes “undo” possible.",
  cases: "bookings around the release",
  settings: [A.column, A.write, A.fill, A.drop],
  goals: [
    { label: "Old and new version work side by side", types: ["crash"] },
    { label: "After going back, nothing is missing", types: ["blind", "gone"] },
    { label: "Bookings from before keep their seat", types: ["empty"] },
  ],
  fixes: () => ({
    crash: { fix: "add a new column, and leave the old one alone", key: "column" },
    blind: { fix: "write both columns for a while", key: "write" },
    gone: { fix: "remove the old column in a later release", key: "drop" },
    empty: { fix: "copy the old rows over", key: "fill" },
  }),
  setup: (c) =>
    text(
      `
-- before the new version starts
?rename|ALTER TABLE booking RENAME COLUMN seat TO seat_no;
?add|ALTER TABLE booking ADD COLUMN seat_no text;

-- how the new version saves a booking
?onlynew|INSERT INTO booking (id, seat_no) VALUES (?, ?);
?both|INSERT INTO booking (id, seat, seat_no) VALUES (?, ?, ?);
?bothrename|-- (both? there’s only one column left)

-- rows from before
?fill-no|-- nothing
?fill-batch|UPDATE booking SET seat_no = seat
?fill-batch| WHERE id BETWEEN ? AND ? AND seat_no IS NULL;
?fill-batch|-- 5,000 rows at a time, with a short pause

-- the old column
?drop-now|ALTER TABLE booking DROP COLUMN seat;     -- 20:08
?drop-later|-- stays. Release 43, next week, removes it.`,
      { ...opts(c), rename: c.column === "rename", add: c.column === "add", onlynew: c.write === "new" || c.column === "rename", both: c.write === "both" && c.column === "add", bothrename: c.write === "both" && c.column === "rename" },
    ),
  run: (c, n) => {
    const k = momentOf(n);
    const seat = `${"ABCDEFGH"[n % 8]}${1 + (n % 14)}`;
    const steps: Step[] = [
      {
        who: { mixed: "20:03", before: "20:07", undone: "20:12", plain: "20:06" }[k],
        what: {
          mixed: "Half of the servers have the new version. This booking lands on an old one",
          before: `A customer shows a ticket from last week, seat ${seat}. The new version reads it`,
          undone: `The new version was taken back. The old one reads a booking from 20:06, seat ${seat}`,
          plain: `The new version saves a booking for seat ${seat}, and reads it`,
        }[k],
      },
    ];
    if (c.column === "rename" && (k === "mixed" || k === "undone")) return wrong("crash", "The old version asks for the column seat, and it isn’t there any more. Every booking on an old server fails.", [...steps, { who: "Database", what: "column “seat” does not exist", tone: "bad" }]);
    if (c.column === "add") {
      if (k === "before" && c.fill === "no") return wrong("empty", "The new version looks into the new column. For bookings from before the release, it’s empty.", [...steps, { who: "Database", what: "seat_no is NULL", tone: "bad" }]);
      if (k === "undone" && c.drop === "now") return wrong("gone", "Going back works for code. The column was dropped two minutes earlier, and nobody can undo that.", [...steps, { who: "Database", what: "column “seat” does not exist", tone: "bad" }]);
      if (k === "undone" && c.write === "new") return wrong("blind", "The new version wrote only the new column. The old one doesn’t know that column, so for it the booking has no seat.", [...steps, { who: "Database", what: "seat is NULL", tone: "bad" }]);
    }
    return good([...steps, { who: "Database", what: k === "mixed" ? "The column seat is there, as always" : `Seat ${seat}`, tone: "fix" }]);
  },
  kpis: (c) => {
    const back = c.column === "add" && c.drop === "later" && c.write === "both";
    return [
      { label: "Undo after 20:08", value: back ? "possible" : "loses bookings", tone: back ? "ok" : "bad" },
      { label: "Releases it takes", value: c.column === "add" && c.drop === "later" ? "2" : "1" },
    ];
  },
  tool: "With Flyway or Liquibase these are two scripts in two releases. The same goes for messages in Kafka and for JSON fields: first all readers learn the new form, then somebody may write it. AWS calls these two steps prepare and activate.",
};

/* ------------------------------------------------------------------ 12. the same outage again */
type Year = "same" | "near" | "other" | "quiet";
const yearOf = (n: number): { kind: Year; who: string; y: number } => {
  const d = dice(n);
  const x = d.next();
  return { kind: x < 0.4 ? "same" : x < 0.65 ? "near" : x < 0.8 ? "other" : "quiet", who: d.pick(["Raj", "Mei", "Tom", "Lena"]), y: d.next() };
};
export const again: ProdProblem = {
  id: "again",
  title: "The same outage, three months later",
  pattern: "Postmortem · “what did you change so that it can’t happen again?”",
  goal: "On Friday a wrong setting stopped all servers. Write the report so that the same thing can’t happen to anybody in the next year.",
  hint: "Suppose Ana is on holiday for the whole year. Could it happen again? If yes, then Ana wasn’t the cause. And who will tell you about the next near miss, after reading this report?",
  win: "Ask what made the mistake possible, not who made it. A person who is afraid hides the next near miss, and that’s the cheapest warning you’ll ever get. Two changes with an owner and a date beat 14 ideas. The best ones make the mistake impossible, or small.",
  cases: "days in the year after",
  settings: [A.cause, A.act, A.when],
  goals: [
    { label: "The same mistake can’t stop everything again", types: ["careful", "undone", "next"] },
    { label: "Near misses are known, and used", types: ["hidden", "unused"] },
  ],
  fixes: () => ({
    careful: { fix: "change something in the system. Nobody can be careful all year", key: "act" },
    undone: { fix: "pick the two best, each with an owner and a date", key: "act" },
    next: { fix: "write down what made the mistake possible", key: "cause" },
    hidden: { fix: "leave names out, and ask what made it possible", key: "cause" },
    unused: { fix: "write a short report about near misses as well", key: "when" },
  }),
  setup: (c) =>
    text(
      `
# Postmortem: no bookings from 20:04 to 20:31

Harm:   41,000 bookings failed, 63% of the month’s budget
Found:  by an alert, after 2 minutes
Ended:  the old setting was put back

## Why it happened
?cause-person|Ana sent out a pool size of 0 by mistake.
?cause-system|A setting goes to all servers at the same moment.
?cause-system|Nothing checks it first, and a pool of 0 is accepted.

## What we do
?act-careful|- Everybody checks settings twice from now on.
?act-many|- 14 ideas, see the backlog
?act-many|- No owner yet
?owned-system|- Settings are checked in the build. Mei, 12 March
?owned-system|- They go to one server first. Tom, 26 March
?owned-person|- Ana does a training. Ana, 12 March
?owned-person|- Ana’s changes are checked by Tom. Tom, 26 March

## We write one of these
?when-big|after every large outage
?when-near|after large outages, data loss and near misses`,
      { ...opts(c), "owned-system": c.act === "owned" && c.cause === "system", "owned-person": c.act === "owned" && c.cause === "person" },
    ),
  run: (c, n) => {
    const { kind, who } = yearOf(n);
    const day = `Day ${n}`;
    if (kind === "quiet") return good([{ who: day, what: "Nothing happens" }]);
    if (kind === "other") return good([{ who: day, what: "Something new breaks. That’s normal, and it gets its own report" }]);
    if (kind === "near") {
      const steps: Step[] = [{ who: day, what: `${who} almost sends out a wrong setting, and notices it in time` }];
      if (c.cause === "person") return wrong("hidden", `${who} has read what the last report said about Ana, and tells nobody. The warning is lost.`, [...steps, { who, what: "Says nothing", tone: "bad" }]);
      if (c.when === "big") return wrong("unused", `${who} tells the story at lunch. Nobody writes it down, and nothing is changed.`, [...steps, { who, what: "Tells it at lunch", tone: "bad" }]);
      return good([...steps, { who, what: "Writes half a page. One more check goes into the build", tone: "fix" }]);
    }
    const steps: Step[] = [{ who: day, what: `${who} is in a hurry, and sends out a pool size of 0` }];
    if (c.act === "careful") return wrong("careful", "All were careful for three weeks. Then came a busy day, and the system still let it through.", [...steps, { who: "All servers", what: "Stop, like last time", tone: "bad" }]);
    if (c.act === "many") return wrong("undone", "All 14 ideas were good. They had no owner and no date, so they’re still in the backlog.", [...steps, { who: "All servers", what: "Stop, like last time", tone: "bad" }]);
    if (c.cause === "person") return wrong("next", `Everything was done, for Ana. This time it was ${who}.`, [...steps, { who: "All servers", what: "Stop, like last time", tone: "bad" }]);
    return good([...steps, { who: "Build", what: "“Pool size must be at least 1.” Nothing goes out", tone: "fix" }]);
  },
  kpis: (c) => {
    const bad = Array.from({ length: 240 }, (_, i) => again.run(c, i + 1).bad?.type);
    const same = bad.filter((t) => t && ["careful", "undone", "next"].includes(t)).length;
    return [
      { label: "The same mistake gets through", value: same ? `${same} times` : "never", tone: same ? "bad" : "ok" },
      { label: "Near misses that nobody hears of", value: String(bad.filter((t) => t === "hidden").length), tone: c.cause === "person" ? "bad" : "ok" },
    ];
  },
  tool: "In an interview this is the last quarter of the incident story, and where seniors stand out. Say what you changed in the system, who did it, and how you know that it works. “We added an alert” is the weakest answer: it only tells you sooner.",
};
