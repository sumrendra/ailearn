/**
 * The first half of the On-Call Lab: seeing that something is wrong, and where. One app that sells cinema tickets.
 * A setting changes both the set-up on screen and what the 240 cases run into, so the two always say the same.
 * The first option of every setting is how the problem starts out. The alert numbers are from the SRE workbook
 * (docs/PRODUCTION-TOPIC.md); loads, times and prices are examples.
 */
import { dice } from "../design/kit.ts";
import { BUDGET_MIN, budgetUsed, clockAt, good, mins, opts, pct1, text, wrong, type Cfg, type ProdProblem, type Setting, type Step } from "./kit.ts";

export const W = {
  value: { key: "value", label: "The number on the dashboard", options: [["mean", "the average response time"], ["avg99", "the average of all servers’ p99"], ["hist", "p99, from the buckets of all servers"]] },
  where: { key: "where", label: "Measured", options: [["app", "inside the app"], ["edge", "at the load balancer"]] },
  by: { key: "by", label: "Lines on the graph", options: [["all", "one for everything"], ["route", "one for each endpoint"]] },
  total: { key: "total", label: "Which requests count", options: [["all", "all, health checks too"], ["real", "only those from customers"]] },
  good: { key: "good", label: "A request was good if", options: [["2xx", "the answer was 2xx"], ["no5", "it wasn’t a 5xx"], ["fast", "it wasn’t a 5xx, and took under 800 ms"]] },
  on: { key: "on", label: "Alert on", options: [["cpu", "CPU over 80%"], ["errs", "any error in the log"], ["felt", "too many failed or slow requests"]] },
  soon: { key: "soon", label: "The disk is full in four days", options: [["page", "wakes somebody"], ["ticket", "opens a ticket"]] },
  note: { key: "note", label: "The alert says", options: [["bare", "only its name"], ["book", "who is hit, a graph, first steps"]] },
  rule: { key: "rule", label: "It pages when errors are", options: [["five", "over 0.1% for 5 minutes"], ["wait", "over 0.1% for a whole hour"], ["burn", "using the budget 14.4 times too fast"]] },
  short: { key: "short", label: "A second, short window", options: [["no", "none"], ["yes", "also true for the last 5 minutes"]] },
  slow: { key: "slow", label: "For small failures that last for days", options: [["none", "nothing"], ["ticket", "6 hours at 6×, 3 days at 1×"]] },
  label: { key: "label", label: "Labels on the metric", options: [["none", "none"], ["user", "endpoint, status and customer"], ["route", "endpoint and status"]] },
  uri: { key: "uri", label: "The endpoint is written as", options: [["raw", "the address: /bookings/7714"], ["pattern", "the pattern: /bookings/{id}"]] },
  detail: { key: "detail", label: "The customer’s id goes into", options: [["no", "nothing"], ["log", "the log line, with the trace id"]] },
  pass: { key: "pass", label: "The trace id is passed on", options: [["no", "not at all"], ["http", "in HTTP calls"], ["all", "in HTTP calls and Kafka messages"]] },
  keep: { key: "keep", label: "Traces that are kept", options: [["ten", "10%, chosen at the start"], ["every", "all"], ["tail", "slow and failed ones, 5% of the rest"]] },
  logs: { key: "logs", label: "Log lines", options: [["no", "don’t have the trace id"], ["yes", "have the trace id"]] },
} satisfies Record<string, Setting>;

/* ------------------------------------------------------------------ 1. the average hides them */
const LINE_MS = 500;
type Spell = "calm" | "idle" | "tail" | "queue" | "route";
function spell(n: number): { kind: Spell; share: number } {
  const d = dice(n);
  const x = d.next();
  const y = d.next();
  if (x < 0.4) return { kind: "calm", share: y };
  if (x < 0.52) return { kind: "idle", share: y };
  if (x < 0.72) return { kind: "tail", share: 0.02 + y * 0.03 };
  if (x < 0.85) return { kind: "queue", share: 0.2 + y * 0.2 };
  return { kind: "route", share: 0.3 + y * 0.2 };
}
/** What the dashboard shows in such five minutes, in ms. Normal: 140 ms on average, p99 380 ms. */
function reading(c: Cfg, { kind, share }: { kind: Spell; share: number }): number {
  const wobble = kind === "calm" ? 0.92 + share * 0.16 : 1;
  const mean = c.value === "mean";
  if (kind === "idle") return c.value === "avg99" ? (7 * 380 + 3000) / 8 : mean ? 140 : 380;
  if (kind === "tail") return mean ? 140 + share * 2860 : 3000;
  if (kind === "queue") return c.where === "app" ? (mean ? 140 : 380) : mean ? 140 + share * 2000 : 2380;
  // booking is 1% of all requests, and this share of it hangs for 3 seconds
  if (kind === "route") return c.by === "route" ? (mean ? 140 + share * 2860 : 3000) : mean ? 140 + 0.01 * share * 2860 : 380;
  return (mean ? 140 : 380) * wobble;
}
const FELT: Record<Spell, string> = {
  calm: "Everything is quiet",
  idle: "One server is nearly idle. It had 20 requests, and one of them took 3 s",
  tail: "A few customers in a hundred wait 3 s for their answer",
  queue: "All threads are busy. New requests wait 2 s in line before the app starts with them",
  route: "Booking hangs for 3 s. The seat map, 50 times as many requests, is fast",
};
export const average: ProdProblem = {
  id: "average",
  title: "The dashboard is green",
  pattern: "Latency · “customers say it’s slow, your graph says 140 ms”",
  goal: "When customers wait, the graph goes over its line. When nobody waits, it stays below.",
  hint: "If 97 customers get an answer in 100 ms and three wait 3 seconds, what’s the average? And what does a clock inside the app know about the time before the app starts?",
  win: "p99 is what one in a hundred gets, and that’s where trouble shows first. Every server counts its requests in buckets. Buckets can be added up over all servers, a finished p99 can’t be averaged. Measured at the door, one line for each endpoint.",
  cases: "times five minutes, on Friday",
  settings: [W.value, W.where, W.by],
  goals: [
    { label: "Every slow spell is seen", types: ["tail", "queue", "route"] },
    { label: "No alarm when nobody waits", types: ["idle"] },
  ],
  fixes: () => ({
    tail: { fix: "take p99 from buckets, not the average", key: "value" },
    idle: { fix: "add up the buckets of all servers first, then take p99", key: "value" },
    queue: { fix: "measure at the load balancer, where the customer’s wait begins", key: "where" },
    route: { fix: "draw one line for each endpoint", key: "by" },
  }),
  setup: (c) =>
    text(
      `
# Spring Boot: count each request in a bucket
?hist|management.metrics.distribution
?hist|  .percentiles-histogram.http.server.requests: true
?avg99|management.metrics.distribution
?avg99|  .percentiles.http.server.requests: 0.99
?mean|# nothing to set, sum and count are always there

# Prometheus: the line on the dashboard
?mean|sum${c.by === "route" ? " by (uri)" : ""} (
?mean|  rate(${METRIC(c)}_sum[5m]))
?mean|/ sum${c.by === "route" ? " by (uri)" : ""} (
?mean|  rate(${METRIC(c)}_count[5m]))
?avg99|avg${c.by === "route" ? " by (uri)" : ""} (
?avg99|  ${METRIC(c)}{quantile="0.99"}
?avg99|)
?hist|histogram_quantile(0.99,
?hist|  sum by (le${c.by === "route" ? ", uri" : ""}) (
?hist|    rate(${METRIC(c)}_bucket[5m])))

# the line that wakes somebody
> 0.5     # seconds`,
      { mean: c.value === "mean", avg99: c.value === "avg99", hist: c.value === "hist" },
    ),
  run: (c, n) => {
    const s = spell(n);
    const ms = Math.round(reading(c, s) / 10) * 10;
    const seen = ms > LINE_MS;
    const steps: Step[] = [
      { who: `Friday, ${clockAt("06:00", (n - 1) * 5)}`, what: FELT[s.kind] },
      { who: "Dashboard", what: `Shows ${ms.toLocaleString("en-US")} ms. The line is at ${LINE_MS}`, tone: seen === !["calm", "idle"].includes(s.kind) ? (seen ? "fix" : undefined) : "bad" },
    ];
    if (s.kind === "calm") return good(steps);
    if (s.kind === "idle") return seen ? wrong("idle", "One nearly idle server had one slow request, so its own p99 is 3 s. In an average of all servers it counts as much as the busy ones, and the alarm rings for nobody.", steps) : good(steps);
    if (seen) return good(steps);
    const why = {
      tail: "Three customers in a hundred wait 3 seconds. In the average they disappear among the other 97.",
      queue: "The requests wait in line before the app starts its clock. For the app, each of them was fast.",
      route: "Booking hangs, but it’s only one request in a hundred. The fast seat map covers it up.",
    }[s.kind];
    return wrong(s.kind, why, steps);
  },
  kpis: (c) => [
    { label: "Shown when all is well", value: `${reading(c, { kind: "calm", share: 0.5 })} ms` },
    ...(["tail", "queue", "route"] as const).map((kind) => {
      const ms = Math.round(reading(c, { kind, share: kind === "tail" ? 0.03 : 0.3 }) / 10) * 10;
      return { label: { tail: "3% wait 3 s", queue: "A line at the door", route: "Booking hangs" }[kind], value: `${ms.toLocaleString("en-US")} ms`, tone: ms > LINE_MS ? ("ok" as const) : ("bad" as const) };
    }),
  ],
  chart: (c) => {
    const values = Array.from({ length: 240 }, (_, i) => reading(c, spell(i + 1)));
    return { label: "What your dashboard shows, in ms", values, max: 3200, line: LINE_MS, maxLabel: "500 ms, the alert", now: `up to ${Math.round(Math.max(...values)).toLocaleString("en-US")} ms`, axis: ["Friday 06:00", "Saturday 02:00"] };
  },
  tool: "Micrometer sends http_server_requests_seconds with uri, method and status. Buckets need percentiles-histogram: true. With distribution.slo you add a bucket edge exactly at your limit, and that makes the number exact there.",
};
function METRIC(c: Cfg): string {
  return c.where === "edge" ? "gateway_request_seconds" : "http_server_requests_seconds";
}

/* ------------------------------------------------------------------ 2. what counts as good */
type Req = "health" | "ok" | "typo" | "slow" | "down";
const reqOf = (n: number): Req => {
  const x = dice(n).next();
  return x < 0.3 ? "health" : x < 0.78 ? "ok" : x < 0.87 ? "typo" : x < 0.95 ? "slow" : "down";
};
const countsGood = (c: Cfg, k: Req): boolean => (k === "health" || k === "ok" ? true : k === "typo" ? c.good !== "2xx" : k === "slow" ? c.good !== "fast" : false);
const share = (c: Cfg): number => {
  const all = Array.from({ length: 240 }, (_, i) => reqOf(i + 1)).filter((k) => c.total === "all" || k !== "health");
  return all.filter((k) => countsGood(c, k)).length / all.length;
};
const BEST: Cfg = { total: "real", good: "fast" };
export const sli: ProdProblem = {
  id: "sli",
  title: "What counts as good?",
  pattern: "SLI and SLO · “99.9% of what?”",
  goal: "On a bad evening, your number says exactly what the customers felt: every failure counts, and nothing else does.",
  hint: "Go through the requests one at a time, and ask: was this customer served well? A wrong card number, an answer after 6 seconds, a health check: what does each one say about you?",
  win: "Good requests divided by all requests, and both seen from the customer’s side. A 4xx is mostly their mistake, a 5xx is yours, and an answer that comes too late is a failure as well. That share is the SLI. The SLO is the number you promise for it.",
  cases: "requests on a bad evening",
  settings: [W.total, W.good],
  goals: [
    { label: "Every failure is counted", types: ["slow"] },
    { label: "No good request counts as a failure", types: ["typo"] },
    { label: "Only customers count", types: ["pad"] },
  ],
  fixes: () => ({
    slow: { fix: "count an answer after 800 ms as a failure", key: "good" },
    typo: { fix: "leave 4xx out of the failures", key: "good" },
    pad: { fix: "leave health checks out", key: "total" },
  }),
  setup: (c) =>
    text(
      `
# the share of good requests
?2xx|  sum(rate(requests{${c.total === "real" ? 'uri!="/health",' : ""}status=~"2.."}[30d]))
?no5|  sum(rate(requests{${c.total === "real" ? 'uri!="/health",' : ""}status!~"5.."}[30d]))
?fast|  sum(rate(request_seconds_bucket{${c.total === "real" ? 'uri!="/health", ' : ""}
?fast|      status!~"5..", le="0.8"}[30d]))
/
  sum(rate(${c.good === "fast" ? "request_seconds_count" : "requests"}${c.total === "real" ? '{uri!="/health"}' : ""}[30d]))

# the promise
slo: 99.9%`,
      { "2xx": c.good === "2xx", no5: c.good === "no5", fast: c.good === "fast" },
    ),
  run: (c, n) => {
    const k = reqOf(n);
    const counted = c.total === "all" || k !== "health";
    const g = countsGood(c, k);
    const what = {
      health: "The load balancer asks /health. 200, in 2 ms",
      ok: "A customer opens the seat map. 200, in 90 ms",
      typo: "A customer mistypes the card number. 422, in 60 ms, with a clear message",
      slow: "A customer books two seats. 200, after 6 seconds",
      down: "A customer books two seats. 503",
    }[k];
    const steps: Step[] = [{ who: k === "health" ? "Load balancer" : "Customer", what }, { who: "Your number", what: !counted ? "Leaves it out" : g ? "Counts it as good" : "Counts it as a failure" }];
    if (k === "health" && counted) return wrong("pad", "Health checks are always fast and always fine. Thousands of them make a bad evening look like a good one.", [steps[0], { ...steps[1], tone: "bad" }]);
    if (k === "typo" && !g) return wrong("typo", "The customer made a typo, and you answered correctly. If that uses up your budget, you’ll be woken for other people’s typos.", [steps[0], { ...steps[1], tone: "bad" }]);
    if (k === "slow" && g) return wrong("slow", "After 6 seconds this customer has given up, or tapped again. For them it failed. Your number calls it a success.", [steps[0], { ...steps[1], tone: "bad" }]);
    return good(steps);
  },
  kpis: (c) => [
    { label: "Your number says", value: pct1(share(c)), tone: share(c) === share(BEST) ? "ok" : "bad" },
    { label: "Customers were served well", value: pct1(share(BEST)) },
  ],
  tool: "In Micrometer, management.metrics.distribution.slo.http.server.requests: 800ms gives you a bucket with exactly that edge. Measure at the gateway if you can: a request that never reached your app is missing from the app’s own numbers.",
};

/* ------------------------------------------------------------------ 3. woken for nothing */
type Night = "batch" | "retry" | "quiet-out" | "busy-out" | "disk" | "still";
const nightOf = (n: number): Night => {
  const x = dice(n).next();
  return x < 0.28 ? "batch" : x < 0.48 ? "retry" : x < 0.66 ? "quiet-out" : x < 0.76 ? "busy-out" : x < 0.88 ? "disk" : "still";
};
export const page: ProdProblem = {
  id: "page",
  title: "Woken at three for nothing",
  pattern: "Alerts · “what do you alert on?”",
  goal: "Somebody is woken when customers can’t book, and only then. And whoever is woken knows what to do.",
  hint: "At 03:00 the CPU is at 95% because of the nightly report, and no customer notices. Next night, Payment is down: every booking fails, and the CPU has never been so bored. What do both nights tell you about CPU?",
  win: "Alert on what customers feel: failed and slow requests. That catches every cause, also the ones nobody thought of. CPU, memory and log lines belong on the dashboard, where you look for the reason. What breaks in four days is a ticket. And each page says who is hit and what to try first.",
  cases: "nights",
  settings: [W.on, W.soon, W.note],
  goals: [
    { label: "Nobody is woken for nothing", types: ["woken", "disk"] },
    { label: "No outage is missed", types: ["missed"] },
    { label: "Whoever is woken knows where to start", types: ["lost"] },
  ],
  fixes: () => ({
    woken: { fix: "alert on what customers feel, not on what the machine does", key: "on" },
    missed: { fix: "alert on failed and slow requests, whatever the reason", key: "on" },
    disk: { fix: "make it a ticket. Four days are enough for working hours", key: "soon" },
    lost: { fix: "put the damage, a graph and the first steps into the alert", key: "note" },
  }),
  setup: (c) =>
    text(
      `
groups:
- name: booking
  rules:
?cpu|  - alert: HighCpu
?cpu|    expr: cpu_usage_ratio > 0.8
?errs|  - alert: ErrorInLog
?errs|    expr: increase(log_errors_total[1m]) > 0
?felt|  - alert: BookingsFailOrAreSlow
?felt|    expr: job:bad_requests:ratio1h > 14.4 * 0.001
    for: 2m
    labels: { severity: page }
?note-book|    annotations:
?note-book|      summary: "{{ $value }} of bookings fail or are slow"
?note-book|      dashboard: https://graphs/booking
?note-book|      runbook: https://wiki/booking-fails

  - alert: DiskFullInFourDays
    expr: predict_linear(disk_free_bytes[6h], 4 * 86400) < 0
    labels: { severity: ${c.soon} }`,
      { cpu: c.on === "cpu", errs: c.on === "errs", felt: c.on === "felt", ...opts(c) },
    ),
  run: (c, n) => {
    const k = nightOf(n);
    const steps: Step[] = [
      {
        who: `Night ${n}`,
        what: {
          batch: "The nightly report runs. CPU at 95%, bookings are fine",
          retry: "One call to Payment fails, the second try works. One error line in the log",
          "quiet-out": "Payment doesn’t answer. Every booking fails, and the CPU is at 6%",
          "busy-out": "A bug sends the CPU to 100%, and bookings take 9 seconds",
          disk: "The disk of the reporting server is filling up. It’s full in four days",
          still: "Nothing happens",
        }[k],
      },
    ];
    const harm = k === "quiet-out" || k === "busy-out";
    const pages = k === "disk" ? c.soon === "page" : k === "still" ? false : c.on === "cpu" ? k === "batch" || k === "busy-out" : c.on === "errs" ? k !== "batch" : harm;
    if (k === "disk") return pages ? wrong("disk", "It’s real, but it has time until Monday. If such things wake people, they learn to sleep through the pager.", [...steps, { who: "Pager", what: "Rings at 03:12", tone: "bad" }]) : good([...steps, { who: "Ticket", what: "Waits for the morning", tone: "fix" }]);
    if (!harm) {
      if (!pages) return good([...steps, { who: "Pager", what: "Stays quiet" }]);
      return wrong("woken", c.on === "cpu" ? "The CPU was busy, and that’s what it’s for. No customer noticed anything." : "One error that repaired itself. No customer noticed anything.", [...steps, { who: "Pager", what: "Rings at 03:12", tone: "bad" }, { who: "On call", what: "Looks around for 20 minutes, finds nothing, lies awake", tone: "bad" }]);
    }
    if (!pages) return wrong("missed", "Nobody can book, and the CPU is bored: all requests are waiting for somebody else. The alert looks at the wrong thing.", [...steps, { who: "Pager", what: "Stays quiet", tone: "bad" }, { who: "Customers", what: "Tell you at 08:00", tone: "bad" }]);
    steps.push({ who: "Pager", what: c.on === "cpu" ? "“HighCpu”" : c.on === "errs" ? "“ErrorInLog”" : "“BookingsFailOrAreSlow”", tone: "fix" });
    if (c.note === "bare") return wrong("lost", "The page has a name and nothing else. Finding out who is hit, and where the graphs are, takes the first 20 minutes.", [...steps, { who: "On call", what: "Looks for the right dashboard, half asleep", tone: "bad" }]);
    return good([...steps, { who: "On call", what: "Reads who is hit, opens the graph, starts with the first step of the runbook", tone: "fix" }]);
  },
  kpis: (c) => {
    const nights = Array.from({ length: 240 }, (_, i) => page.run(c, i + 1).bad?.type);
    const of = (...t: string[]) => nights.filter((x) => x && t.includes(x)).length;
    return [
      { label: "Woken for nothing", value: `${of("woken", "disk")} nights`, tone: of("woken", "disk") ? "bad" : "ok" },
      { label: "Outages nobody heard about", value: String(of("missed")), tone: of("missed") ? "bad" : "ok" },
    ];
  },
  tool: "Prometheus: “for” waits until it has been true that long, “keep_firing_for” stops it from flickering. Alertmanager sends severity: page to the pager and severity: ticket to the tracker, and groups alerts that belong together.",
};

/* ------------------------------------------------------------------ 4. too late or too often */
interface Bad {
  kind: "blip" | "outage" | "fixed" | "slow";
  /** Share of failed requests. */
  e: number;
  /** How long it lasts if nobody does anything, in minutes. */
  min: number;
}
const badOf = (n: number): Bad => {
  const d = dice(n);
  const x = d.next();
  const y = d.next();
  if (x < 0.35) return { kind: "blip", e: 0.05 + y * 0.25, min: 1 };
  if (x < 0.6) return { kind: "outage", e: 0.1 + y * 0.5, min: 600 };
  if (x < 0.77) return { kind: "fixed", e: 0.35 + y * 0.45, min: 10 + Math.round(d.next() * 5) };
  return { kind: "slow", e: 0.003 + y * 0.006, min: 14 * 1440 };
};
/** When a rule “share over `limit` in the last `window` minutes” becomes true, for a failure that starts at 0. */
export const firesAt = (e: number, min: number, limit: number, window: number): number | null => {
  const t = (limit / e) * window;
  return t <= Math.min(min, window) ? t : null;
};
export function noticed(c: Cfg, { e, min }: Pick<Bad, "e" | "min">): { page: number | null; ticket: number | null } {
  const page = c.rule === "five" ? firesAt(e, min, 0.001, 5) : c.rule === "wait" ? (e > 0.001 && min >= 60 ? 60 : null) : firesAt(e, min, 14.4 * 0.001, 60);
  if (c.slow === "none") return { page, ticket: null };
  const six = firesAt(e, min, 6 * 0.001, 360);
  return { page: page === null ? six : six === null ? page : Math.min(page, six), ticket: firesAt(e, min, 0.001, 3 * 1440) };
}
export const burn: ProdProblem = {
  id: "burn",
  title: "Too late, or all the time",
  pattern: "Burn rate · “how do you alert on an SLO?”",
  goal: "You promise 99.9%. Page for what really hurts that promise, early, and don’t page for a hiccup of one minute.",
  hint: "Don’t ask “is it over 0.1% now?”. Ask “at this speed, when is the budget for the month used up?”. An hour at 14.4 times the normal speed takes 2% of it.",
  win: "Burn rate: how many times too fast the budget goes. 14.4× over an hour has used 2% of the month, so it pages. 6× over six hours pages too, 1× over three days opens a ticket. The short window makes sure that it’s still going on, so the alarm stops soon after the repair.",
  cases: "failures, small and large",
  settings: [W.rule, W.short, W.slow],
  goals: [
    { label: "A hiccup wakes nobody", types: ["noise"] },
    { label: "An outage is known before 5% of the budget is gone", types: ["late"] },
    { label: "Small failures that last don’t stay hidden", types: ["unseen"] },
    { label: "After the repair it stops ringing", types: ["rings"] },
  ],
  fixes: () => ({
    noise: { fix: "look at how fast the budget goes, over an hour", key: "rule" },
    late: { fix: "don’t wait an hour. Look at how fast the budget goes", key: "rule" },
    unseen: { fix: "add longer windows with lower limits", key: "slow" },
    rings: { fix: "ask for the last 5 minutes as well", key: "short" },
  }),
  setup: (c) =>
    text(
      `
# promise: 99.9% good, so 0.1% may fail
- alert: BookingsFail
?rule-five|  expr: job:failed:ratio5m > 0.001
?rule-wait|  expr: job:failed:ratio5m > 0.001
?rule-wait|  for: 1h
?one|  expr: job:failed:ratio1h > 14.4 * 0.001
?two|  expr: |
?two|        job:failed:ratio1h > 14.4 * 0.001
?two|    and job:failed:ratio5m > 14.4 * 0.001
?extra|      and job:failed:ratio5m > 0.001   # no difference
  labels: { severity: page }
?slow-ticket|
?slow-ticket|- alert: BookingsFailSlowly
?slow-ticket|  expr: |
?slow-ticket|        job:failed:ratio6h  > 6 * 0.001
?slow-ticket|    and job:failed:ratio30m > 6 * 0.001
?slow-ticket|  labels: { severity: page }
?slow-ticket|
?slow-ticket|- alert: BudgetIsLeaking
?slow-ticket|  expr: |
?slow-ticket|        job:failed:ratio3d > 0.001
?slow-ticket|    and job:failed:ratio6h > 0.001
?slow-ticket|  labels: { severity: ticket }`,
      { ...opts(c), one: c.rule === "burn" && c.short === "no", two: c.rule === "burn" && c.short === "yes", extra: c.rule !== "burn" && c.short === "yes" },
    ),
  run: (c, n) => {
    const b = badOf(n);
    const { page: p, ticket } = noticed(c, b);
    const first = p ?? ticket;
    const steps: Step[] = [{ who: "What happens", what: `${pct1(b.e)} of all bookings fail${b.kind === "blip" ? ", for one minute" : b.kind === "slow" ? ", day after day" : b.kind === "fixed" ? `. After ${b.min} minutes it’s repaired` : ", until somebody does something"}` }];
    if (first !== null) steps.push({ who: p !== null ? "Pager" : "Ticket", what: `After ${mins(first)}. ${pct1(budgetUsed(b.e, first))} of the month’s budget is gone` });
    if (b.kind === "blip") {
      if (p === null) return good([...steps, { who: "Pager", what: `Stays quiet. It took ${pct1(budgetUsed(b.e, 1))} of the budget`, tone: "fix" }]);
      return wrong("noise", "It lasted one minute and was over before anybody could look. It took less than 1% of the budget.", [steps[0], { who: "Pager", what: "Rings. When somebody looks, all is well", tone: "bad" }]);
    }
    if (b.kind === "slow") {
      if (first !== null) return good([steps[0], { ...steps[1], tone: "fix" }]);
      return wrong("unseen", `Too few errors for the fast rule. But they go on, and after ${mins(BUDGET_MIN / b.e)} the budget for the month is gone. Nobody knew.`, [...steps, { who: "Pager and tickets", what: "Nothing, for days", tone: "bad" }]);
    }
    const gone = budgetUsed(b.e, first ?? b.min);
    if (first === null || gone > 0.05) return wrong("late", `When somebody hears about it, ${pct1(gone)} of the budget for the month is gone.`, [...steps.slice(0, 1), first === null ? { who: "Pager", what: "Was still waiting for the hour to end", tone: "bad" } : { ...steps[1], tone: "bad" }]);
    if (b.kind === "fixed" && c.rule === "burn" && c.short === "no") return wrong("rings", "It’s repaired, but the last hour still looks bad. The pager keeps ringing for most of an hour, and hides whatever comes next.", [...steps, { who: "Pager", what: "Goes on ringing after the repair", tone: "bad" }]);
    return good([steps[0], { ...steps[1], tone: "fix" }]);
  },
  kpis: (c) => {
    const out = noticed(c, { e: 0.2, min: 600 }).page!;
    const rings = Array.from({ length: 240 }, (_, i) => noticed(c, badOf(i + 1))).filter((x) => x.page !== null).length;
    return [
      { label: "20% fail: the pager rings after", value: mins(out), tone: budgetUsed(0.2, out) > 0.05 ? "bad" : "ok" },
      { label: "Budget gone by then", value: pct1(budgetUsed(0.2, out)), tone: budgetUsed(0.2, out) > 0.05 ? "bad" : "ok" },
      { label: "Pages in 240 failures", value: String(rings) },
    ];
  },
  tool: "Google’s table for 99.9% in 30 days: 14.4× in 1 h and 5 min, 6× in 6 h and 30 min, 1× in 3 days and 6 h. Tools like Sloth or Pyrra write these rules for you from one line with the SLO.",
};

/* ------------------------------------------------------------------ 5. one label too many */
const SERVERS = 12;
const BUCKETS = 14;
const LIMIT = 5e6;
const seriesOf = (c: Cfg): number => {
  const uris = c.label === "none" ? 1 : c.uri === "raw" ? 200_000 : 40;
  return uris * (c.label === "none" ? 1 : 5) * SERVERS * BUCKETS * (c.label === "user" ? 90_000 : 1);
};
const big = (x: number): string => (x >= 1e12 ? `${Math.round(x / 1e12).toLocaleString("en-US")} trillion` : x >= 1e9 ? `${Math.round(x / 1e8) / 10} billion` : x >= 1e6 ? `${Math.round(x / 1e6)} million` : x.toLocaleString("en-US"));
type Ask = "rising" | "which" | "who";
const askOf = (n: number): Ask => {
  const x = dice(n).next();
  return x < 0.25 ? "rising" : x < 0.62 ? "which" : "who";
};
export const labels: ProdProblem = {
  id: "labels",
  title: "The label that stopped the monitoring",
  pattern: "Metrics or logs · “why not put the user id on the metric?”",
  goal: "On call you ask three things: is it getting worse, which endpoint is it, and what happened to this one customer? Get an answer to all of them, without filling up Prometheus.",
  hint: "Prometheus keeps one series in memory for each mix of label values. Multiply: endpoints × statuses × servers × buckets. Then × customers. Where else could the customer’s id go?",
  win: "Metrics answer “how many”, with labels that have few values: the pattern of the address, the status. Logs and traces answer “which one”, and there an id costs nothing extra. With the trace id in the log line, you get from one to the other.",
  cases: "questions asked at night",
  settings: [W.label, W.uri, W.detail],
  goals: [
    { label: "Prometheus keeps running", types: ["full"] },
    { label: "You see which endpoint fails", types: ["which"] },
    { label: "You find one customer’s booking", types: ["who"] },
  ],
  fixes: (c) => ({
    full: c.label === "user" ? { fix: "take the customer off the metric", key: "label" } : { fix: "write the pattern of the address, not the address", key: "uri" },
    which: { fix: "add labels with few values: endpoint and status", key: "label" },
    who: { fix: "write the customer’s id into the log line", key: "detail" },
  }),
  setup: (c) =>
    text(
      `
// the metric
Timer.builder("booking.requests")
?tags|    .tag("uri", ${c.uri === "raw" ? "request.getRequestURI()" : "pattern(request)"})   // ${c.uri === "raw" ? "/bookings/7714" : "/bookings/{id}"}
?tags|    .tag("status", status)
?label-user|    .tag("customer", customerId)
?none|    // no tags${c.uri === "raw" ? "" : ". An address would be a pattern"}
    .register(registry)
    .record(duration);

// the log line
?detail-no|log.info("booking failed");
?detail-log|log.atInfo()
?detail-log|   .addKeyValue("customer", customerId)
?detail-log|   .addKeyValue("booking", bookingId)
?detail-log|   .log("booking failed");   // Spring adds the trace id`,
      { ...opts(c), tags: c.label !== "none", none: c.label === "none" },
    ),
  run: (c, n) => {
    const k = askOf(n);
    const id = 88_000 + ((n * 37) % 900);
    const q = { rising: "“Are there more errors than ten minutes ago?”", which: "“Which endpoint is it?”", who: `“What happened to the booking of customer ${id}?”` }[k];
    const steps: Step[] = [{ who: "On call", what: q }];
    if (seriesOf(c) > LIMIT) return wrong("full", c.label === "user" ? "Each customer makes new series, and Prometheus keeps them all in memory. It runs out, and now no question gets an answer." : "Every booking has its own address, so every booking makes new series. Prometheus runs out of memory, and now no question gets an answer.", [...steps, { who: "Prometheus", what: `${big(seriesOf(c))} series. Out of memory`, tone: "bad" }]);
    if (k === "rising") return good([...steps, { who: "Prometheus", what: "Yes, since 20:04" }]);
    if (k === "which") return c.label === "none" ? wrong("which", "The metric knows that something fails. Nobody told it which endpoint, or with which status.", [...steps, { who: "Prometheus", what: "“booking.requests” went up. That’s all it knows", tone: "bad" }]) : good([...steps, { who: "Prometheus", what: `${c.uri === "raw" ? "/bookings/7714" : "/bookings/{id}"}, status 503`, tone: "fix" }]);
    if (c.detail === "no") return wrong("who", "Thousands of lines say “booking failed”, and none of them says whose.", [...steps, { who: "Logs", what: "“booking failed”, 4,120 times", tone: "bad" }]);
    return good([...steps, { who: "Logs", what: `customer=${id}, booking=7${String(n).padStart(3, "0")}, and the trace id`, tone: "fix" }, { who: "Trace", what: "Shows every service this booking went through" }]);
  },
  kpis: (c) => [
    { label: "Series in Prometheus", value: big(seriesOf(c)), tone: seriesOf(c) > LIMIT ? "bad" : "ok" },
    { label: "One customer can be found", value: c.detail === "log" ? "yes, in the logs" : "no", tone: c.detail === "log" ? "ok" : "bad" },
  ],
  tool: "Spring’s own metric already uses the pattern of the address. The danger is in tags you add yourself. Prometheus advises fewer than ten values for most labels, and to think again above a hundred.",
};

/* ------------------------------------------------------------------ 6. where did the time go */
type Told = "seats" | "pay" | "mail" | "plain";
const toldOf = (n: number): { kind: Told; dice: number } => {
  const d = dice(n);
  const x = d.next();
  return { kind: x < 0.35 ? "seats" : x < 0.6 ? "pay" : x < 0.75 ? "mail" : "plain", dice: d.next() };
};
export const trace: ProdProblem = {
  id: "trace",
  title: "Where did three seconds go?",
  pattern: "Tracing · “one request, six services”",
  goal: "Customers write in with a booking number. For each slow or failed booking, see which service it was. At most $500 a month.",
  hint: "Follow one booking: how does the third service know that it belongs to it? Which traces do you want to keep, and when do you know that a trace is one of those? And how do you get from a booking number to its trace?",
  win: "One id goes along with every call and every message. At the end you know if it was slow or failed, and keep all of those, but only 5% of the rest. The log line has the booking number and the trace id, so support can find it.",
  cases: "customers who write in",
  settings: [W.pass, W.keep, W.logs],
  goals: [
    { label: "Every slow or failed booking can be explained", types: ["cut", "topic", "dropped", "search"] },
    { label: "Ordinary bookings are at least in the logs", types: ["plain"] },
  ],
  maxBill: 500,
  fixes: (c) => ({
    cut: { fix: "send the trace id along with every call", key: "pass" },
    topic: { fix: "put it into the Kafka message as well", key: "pass" },
    dropped: { fix: "decide at the end, and keep all slow and failed ones", key: "keep" },
    search: { fix: "write the trace id into each log line", key: "logs" },
    plain: { fix: "write the trace id into each log line", key: "logs" },
    bill: { fix: c.keep === "every" ? "keep the slow and failed ones, and only a few of the rest" : "keep fewer of the ordinary ones", key: "keep" },
  }),
  setup: (c) =>
    text(
      `
// Booking calls Payment
POST /payments
?http|traceparent: 00-803b448a0489…-3425f23bb2432450-01
?all|
?all|// Booking writes to the topic “booked”, for Mail
?all|headers: { traceparent: 00-803b448a0489…-01 }

# which traces are kept
?keep-ten|management.tracing.sampling.probability: 0.1   # the default
?keep-every|management.tracing.sampling.probability: 1.0
?keep-tail|management.tracing.sampling.probability: 1.0
?keep-tail|collector:
?keep-tail|  tail_sampling:
?keep-tail|    policies:
?keep-tail|      - { type: status_code, status_codes: [ERROR] }
?keep-tail|      - { type: latency, threshold_ms: 800 }
?keep-tail|      - { type: probabilistic, sampling_percentage: 5 }

# a log line
?logs-no|20:04:11 ERROR booking 7714: timed out
?logs-yes|20:04:11 ERROR [803b448a0489…] booking 7714: timed out`,
      { ...opts(c), http: c.pass !== "no", all: c.pass === "all" },
    ),
  run: (c, n) => {
    const { kind, dice: x } = toldOf(n);
    const steps: Step[] = [
      { who: "Customer", what: { seats: "“My booking took nine seconds”", pay: "“I got an error, and I don’t know if I’ve paid”", mail: "“My tickets never came”", plain: "“Was my booking at 20:04 or 20:05?”" }[kind] },
    ];
    if (kind === "plain") return c.logs === "yes" ? good([...steps, { who: "Logs", what: "Show the booking, its time and its trace id", tone: "fix" }]) : wrong("plain", "An ordinary booking, and the log lines of four services that nothing holds together.", [...steps, { who: "Support", what: "Compares times by hand, in four logs", tone: "bad" }]);
    if (c.pass === "no") return wrong("cut", "Every service has its own trace with its own id. Nobody can see that they belong to the same booking.", [...steps, { who: "Tracing", what: "Six short traces, and none of them looks wrong", tone: "bad" }]);
    if (kind === "mail" && c.pass === "http") return wrong("topic", "The trace ends where Booking writes to Kafka. What Mail did with the message is in a trace of its own.", [...steps, { who: "Tracing", what: "Booking was fine. After that: nothing", tone: "bad" }]);
    if (c.keep === "ten" && x > 0.1) return wrong("dropped", "Whether a trace is kept was decided by chance, before anybody knew that it would be slow. Nine in ten are gone.", [...steps, { who: "Tracing", what: "This one wasn’t kept", tone: "bad" }]);
    if (c.logs === "no") return wrong("search", "The trace is there, among thousands from the same minute. Nothing leads from the booking number to it.", [...steps, { who: "Tracing", what: "Needs an id. Support has a booking number", tone: "bad" }]);
    return good([...steps, { who: "Logs", what: "Booking number → trace id", tone: "fix" }, { who: "Tracing", what: { seats: "8.4 of 9 seconds: waiting for a connection to the seats database", pay: "Payment answered 503 on the second try. No money was taken", mail: "Mail got the message, and the mail server said no" }[kind] }]);
  },
  bill: (c) => [
    { what: "Traces: moved and stored", usd: { ten: 210, every: 2100, tail: 170 }[c.keep]! },
    { what: "Collectors that hold traces until the end", usd: c.keep === "tail" ? 140 : 0 },
  ],
  kpis: (c) => [
    { label: "Slow and failed ones kept", value: c.keep === "ten" ? "10%" : "100%", tone: c.keep === "ten" ? "bad" : "ok" },
    { label: "Ordinary ones kept", value: { ten: "10%", every: "100%", tail: "5%" }[c.keep]! },
  ],
  tool: "Spring Boot with Micrometer Tracing puts the trace id into each log line by itself, and keeps 10% of the traces unless you say otherwise. The default can’t wait for the end of a trace. For that you need a collector, such as the one from OpenTelemetry.",
};
