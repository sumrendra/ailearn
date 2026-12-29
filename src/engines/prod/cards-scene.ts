/** The maps of the production course: what belongs together, and what to do when. */
import { CardsPlayer, b, uses, type Diagram } from "../cards.ts";
import type { EngineOptions } from "../types.ts";

const ALL = {
  loop: {
    title: "“It works” is where it starts",
    boxes: [
      b("measure", 40, 66, 180, "1 Measure", ["what customers feel"]),
      b("promise", 270, 66, 180, "2 Promise", ["99.9% go well"]),
      b("alert", 500, 66, 180, "3 Alert", ["when that’s in danger"]),
      b("act", 390, 230, 200, "4 Stop the harm", ["first undo, then ask why"]),
      b("learn", 120, 230, 200, "5 Learn", ["change the system"]),
    ],
    links: [uses("measure", "promise"), uses("promise", "alert"), uses("alert", "act"), uses("act", "learn"), uses("learn", "measure")],
    verdict: "Each part needs the one before it. Without a number you can’t promise anything, and without a promise every alert is a matter of taste.",
  },
  signals: {
    title: "Four numbers for any service",
    boxes: [
      b("lat", 30, 50, 215, "Latency", ["how long it takes", "p99, failed ones apart"]),
      b("traffic", 475, 50, 215, "Traffic", ["how much is asked of it", "1,000 requests a second"]),
      b("svc", 270, 158, 180, "Booking service", ["twelve servers"]),
      b("err", 30, 256, 215, "Errors", ["how much goes wrong", "also: too slow, wrong text"]),
      b("sat", 475, 256, 215, "Saturation", ["how full it is", "connections: 18 of 20"]),
    ],
    links: [uses("svc", "lat"), uses("svc", "traffic"), uses("svc", "err"), uses("svc", "sat")],
    verdict: "The first three say how customers are doing. The fourth says how much longer it will go well: something fills up before it breaks.",
  },
  sli: {
    title: "Go through the requests one by one: was this customer served well?",
    boxes: [
      b("ok", 24, 62, 212, "Good", ["200 in 90 ms", "402 card was refused", "404 no such film"], { tone: "ok", tag: "counts" }),
      b("bad", 254, 62, 212, "Bad", ["500 after 40 ms", "200, but after 6 seconds", "504 from the gateway"], { tone: "bad", tag: "counts" }),
      b("not", 484, 62, 212, "Left out", ["health checks", "our own tests"], { tone: "dim", tag: "doesn’t count" }),
      b("sum", 170, 226, 380, "good ÷ (good + bad) = 99.93%", ["measured at the load balancer", "one number for booking, one for browsing"], { tone: "new" }),
    ],
    links: [uses("ok", "sum"), uses("bad", "sum")],
    verdict: "This share is the SLI. A refused card is an honest answer. A page after six seconds isn’t, even with 200 on it.",
  },
  letters: {
    title: "Three names that sound alike",
    boxes: [
      b("sli", 24, 140, 205, "SLI: what we measure", ["99.93% went well", "in the last 30 days"], { tone: "ok" }),
      b("slo", 258, 140, 205, "SLO: what we aim for", ["99.9%", "our own goal"], { tone: "new" }),
      b("sla", 492, 140, 205, "SLA: what we owe", ["99.5%, or money back", "a contract"]),
    ],
    links: [uses("sli", "slo"), uses("slo", "sla")],
    verdict: "Your own goal is stricter than the contract. So you notice that something is wrong before you have to pay for it.",
  },
  chain: {
    title: "One booking needs five others, and each keeps its 99.9%",
    boxes: [
      b("book", 260, 60, 200, "Booking", ["99.5% at best"], { tone: "bad", tag: "all five, or nothing" }),
      ...["Login", "Films", "Seats", "Payment", "Tickets"].map((x, i) => b(`d${i}`, 22 + i * 137, 230, 128, x, ["99.9%"])),
    ],
    links: [0, 1, 2, 3, 4].map((i) => uses("book", `d${i}`)),
    verdict: "0.999 five times over is 0.995. So one more nine doesn’t come from working harder. It comes from needing fewer others.",
  },
  page: {
    title: "The same trouble, on two phones at 20:06",
    boxes: [
      b("bare", 24, 125, 270, "HighErrorRate", ["value 0.081", "instance 10.2.4.7", "severity critical"], { tone: "bad", tag: "now what?" }),
      b("full", 330, 110, 366, "8% of bookings fail, since 20:04", ["Hit:     everybody who pays, all cities", "Budget:  gone in 9 hours at this speed", "Changed: 20:02 Booking, version 42", "Graph:   failed bookings by version", "First:   runbook, step 2: undo it"], { tone: "ok", tag: "ready to act" }),
    ],
    verdict: "Whoever reads it has just woken up. Who is hit, how bad is it, what was changed, and what do I try first?",
  },
  tools: {
    title: "Three tools, three questions",
    boxes: [
      b("m", 24, 130, 205, "Metrics", ["failed: 8%, since 20:04", "numbers over time", "cheap, kept for months"], { kind: "Is something wrong?" }),
      b("t", 258, 130, 205, "Traces", ["1.9 of 2.4 s: waiting", "one request, all services", "kept for some requests"], { kind: "Where is it?" }),
      b("l", 492, 130, 205, "Logs", ["“cannot read type SOFA”", "what the code said", "dear in large amounts"], { kind: "What exactly happened?" }),
    ],
    links: [uses("m", "t"), uses("t", "l")],
    verdict: "Go from left to right. The trace id is in every log line, so one bad request leads you to exactly its lines.",
  },
  "labels-first": {
    title: "A metric with three labels",
    boxes: [
      b("metric", 180, 60, 360, "http_server_requests_seconds_count", ["uri      40 different values", "status    5", "server   12"]),
      b("prom", 180, 226, 360, "Prometheus keeps 40 × 5 × 12", ["2,400 series in memory"], { tone: "ok" }),
    ],
    links: [uses("metric", "prom")],
    verdict: "Each mix of values is a series of its own. A developer wants to add one more label: the customer’s id.",
  },
  labels: {
    title: "One more label, and 2,400 become 240 million",
    boxes: [
      b("metric", 24, 60, 330, "http_server_requests_seconds_count", ["uri      40", "status    5", "server   12", "user_id  100,000"], { tone: "bad", tag: "don’t" }),
      b("prom", 24, 240, 330, "Prometheus runs out of memory", ["240,000,000 series"], { tone: "bad" }),
      b("log", 400, 60, 296, "The log line", ["user=88 trace=4f1c", "booking failed: card refused"], { tone: "ok", tag: "here it’s fine" }),
      b("trace", 400, 226, 296, "The trace 4f1c", ["user.id = 88", "every step of this one request"], { tone: "ok", tag: "and here" }),
    ],
    links: [uses("metric", "prom"), uses("log", "trace")],
    verdict: "Metrics say how many, logs and traces say which one. Labels are for things with few values.",
  },
  menu: {
    title: "Get customers back first. You don’t need the cause for any of these",
    boxes: [
      ...[
        ["Something was changed", "Undo it: version, setting or flag"],
        ["One server is worse than the rest", "Take it out, and keep it to look at"],
        ["A partner doesn’t answer", "Switch off the feature that needs it"],
        ["More requests than we can serve", "Turn some away, then add servers"],
        ["A whole zone is down", "Send the traffic to the others"],
      ].flatMap(([see, act], i) => [b(`s${i}`, 24, 42 + i * 61, 290, see), b(`d${i}`, 400, 42 + i * 61, 296, act, [], { tone: "ok" })]),
    ],
    links: [0, 1, 2, 3, 4].map((i) => uses(`s${i}`, `d${i}`)),
    verdict: "Each of these takes minutes. Each has to be built and tried out before the evening on which you need it.",
  },
  report: {
    title: "The same outage, written down in two ways",
    boxes: [
      b("p", 24, 64, 280, "Ana sent out a wrong setting", ["so Ana has to be careful"], { tone: "bad", tag: "about a person" }),
      b("p2", 24, 220, 280, "Three months later", ["somebody else does the same"], { tone: "bad" }),
      b("s", 400, 64, 296, "A wrong setting could go out", ["nobody checked its form", "all servers got it at once"], { tone: "ok", tag: "about the system" }),
      b("s2", 400, 220, 296, "Two changes", ["check in the build: Ben, 12 March", "one server first: Mia, 20 March"], { tone: "ok" }),
    ],
    links: [uses("p", "p2"), uses("s", "s2")],
    verdict: "If somebody new could make the same mistake tomorrow, the report isn’t finished. Each change has a name and a date.",
  },
  dora: {
    title: "Five numbers for how well a team releases",
    boxes: [
      b("lead", 24, 72, 212, "Lead time", ["from commit to customers"]),
      b("freq", 254, 72, 212, "Frequency", ["how often you release"]),
      b("back", 484, 72, 212, "Recovery time", ["after a failed release"]),
      b("fail", 120, 226, 226, "Fail rate", ["releases that need a repair"]),
      b("rework", 374, 226, 226, "Rework rate", ["unplanned releases for bugs"]),
    ],
    verdict: "Above: how fast changes flow. Below: how often they go wrong. Good teams are good at both, because small releases are easy to check and to undo.",
  },
  capacity: {
    title: "How many servers for Friday evening?",
    boxes: [
      b("load", 24, 76, 205, "Requests at once", ["1,000/s × 0.12 s = 120"]),
      b("one", 258, 76, 205, "One server", ["20 at once: 6 servers", "and all of them full"]),
      b("safe", 492, 76, 205, "Half empty", ["12 servers, 50% busy"], { tone: "ok" }),
      b("zone", 258, 226, 205, "One zone of three goes", ["8 are left: 75% busy", "still fine"], { tone: "ok" }),
    ],
    links: [uses("load", "one"), uses("one", "safe"), uses("safe", "zone")],
    verdict: "Requests at once = requests a second × seconds each. Then leave room for the loss of a zone, because above 80% the waiting starts.",
  },
  story: {
    title: "Two and a half minutes for “tell me about an incident”",
    boxes: [
      b("a", 24, 66, 205, "What broke, for whom", ["one sentence, one number", "15 seconds"]),
      b("bb", 258, 66, 205, "How you noticed", ["an alert, or a customer?", "15 seconds"]),
      b("c", 492, 66, 205, "How you stopped it", ["what you did first, and why", "30 seconds"]),
      b("d", 370, 220, 220, "What the cause was", ["and how you found it", "30 seconds"]),
      b("e", 110, 220, 220, "What you changed", ["in the system, and does it work?", "60 seconds"], { tone: "ok", tag: "most of the points" }),
    ],
    links: [uses("a", "bb"), uses("bb", "c"), uses("c", "d"), uses("d", "e")],
    verdict: "Most people spend two minutes on the cause. The last box is the one that shows how senior you are.",
  },
  worked: {
    title: "“p99 has tripled since yesterday. Go.”",
    boxes: [
      b("a", 24, 60, 205, "1 Who is hit?", ["one endpoint? one server?", "one city? new customers?"]),
      b("bb", 258, 60, 205, "2 What changed?", ["releases, flags, settings,", "traffic, amount of data"]),
      b("c", 492, 60, 205, "3 Stop it, if you can", ["undo, take out, switch off"], { tone: "ok" }),
      b("d", 492, 216, 205, "4 Where is the time?", ["one slow trace beside", "one fast one"]),
      b("e", 258, 216, 205, "5 Working or waiting?", ["CPU full, or waiting for a", "lock, connection, partner"]),
      b("f", 24, 216, 205, "6 Prove it", ["change one thing,", "look at the same graph"], { tone: "ok" }),
    ],
    links: [uses("a", "bb"), uses("bb", "c"), uses("c", "d"), uses("d", "e"), uses("e", "f")],
    verdict: "Say the step, then what you’d see, then what that rules out. The interviewer will play the system and answer you.",
  },
} satisfies Record<string, Diagram>;

export type DiagramId = keyof typeof ALL;
export const DIAGRAM_IDS = Object.keys(ALL) as DiagramId[];
export const DIAGRAMS: Readonly<Record<DiagramId, Diagram>> = ALL;

export class ProdCardsScene extends CardsPlayer<DiagramId> {
  constructor(options?: EngineOptions) {
    super(ALL, "loop", options);
  }
}
