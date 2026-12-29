import { Drill, Prose } from "@/components/content";
import type { RefSection } from "../types";

export const drill: RefSection = {
  id: "interview-drill",
  title: "Interview drill",
  description: "Production questions from backend and SRE interviews: tell me about an incident, p99 has tripled, SLI, SLO and SLA, burn rate, what to alert on, canary or blue-green, rollback after a migration and retry storms, each with a 30-second answer and a follow-up.",
  body: (
    <Prose>
      <p>Answer out loud first, then open the answer. Each question links to the step or lab challenge where you can see it happen.</p>

      <Drill
        q="Tell me about a production incident that you handled."
        tests="Whether you stop the harm before you look for the cause, and what you changed afterwards."
        follow="Why could it happen at all? (Name something in the system: no comparison between versions, no limit, no check. Not a person.)"
        href="/production/explain#32"
        where="Explain: “Tell me about a production incident”"
      >
        Take your own story, in five parts: what broke and for how many customers, how I noticed, what I did first and why, what the cause was, and what we changed so that it can’t happen again. Two and a half minutes, with numbers. The last part gets the most time. And I say what I did myself, and where I was wrong at first.
      </Drill>

      <Drill
        q="p99 has tripled since yesterday, p50 is the same. Where do you start?"
        tests="An order: who, what changed, where in the trace, working or waiting."
        follow="The CPU is at 10%. What does that tell you? (It’s waiting: for a connection, a lock or another service. More servers won’t help.)"
        href="/production/explain#33"
        where="Explain: “p99 has tripled since yesterday. Go.”"
      >
        First: who is hit? One endpoint, one server, a few heavy customers? p50 is fine, so most requests are. Then: what changed since yesterday, also flags, settings and the amount of data. If something fits, I undo it. If not, I put a slow trace beside a fast one and look for the difference. A long query, a long call, or a gap, which means waiting.
      </Drill>

      <Drill
        q="What’s the difference between SLI, SLO and SLA?"
        tests="Precise words, and an example for each."
        follow="How do you choose the SLO? (From what customers need and from what you reach today. Not 100%, and not more than your dependencies allow.)"
        href="/production/explain#7"
        where="Explain: SLI, SLO, SLA"
      >
        The SLI is what I measure: the share of bookings that worked and took less than 800 ms, say 99.93%. The SLO is the goal we set for it: 99.9% in 30 days. The SLA is a contract with customers, usually lower, and it says what we pay if we miss it.
      </Drill>

      <Drill
        q="What’s an error budget good for?"
        tests="Whether you see it as a tool for decisions, not as a number."
        follow="How much is it for 99.9%? (43 minutes of full outage in 30 days, or 1% of errors for three days.)"
        href="/production/explain#9"
        where="Explain: What happens when the budget is gone"
      >
        It’s the part that may go wrong: 0.1% if we promise 99.9%. As long as there’s some left, we release as fast as we like. When it’s used up, only repairs go out. So nobody has to argue about speed or safety each time. And if we never use any, we’re too careful.
      </Drill>

      <Drill
        q="What would you alert on for a payment or booking service?"
        tests="Symptoms, not causes. And that not everything wakes somebody."
        follow="And CPU at 95%? (On the dashboard. It may be a nightly report, and in the worst outage the CPU was idle.)"
        href="/production/lab#c=page"
        where="Lab: Woken at three for nothing"
      >
        On what customers feel: the share of failed or slow bookings, measured at the load balancer, and how fast that eats the budget. And bookings per minute compared with a usual day, because some faults write no errors. What will break in a few days is a ticket. CPU and memory are for finding the reason.
      </Drill>

      <Drill
        q="How do you alert on an SLO? Isn’t “more than 0.1% errors” enough?"
        tests="Burn rate, and why there are two windows."
        follow="Why 14.4? (2% of the budget for 30 days in one hour: 0.02 × 720.)"
        href="/production/lab#c=burn"
        where="Lab: Too late, or all the time"
      >
        That rings for every hiccup. I look at how fast the budget is going. At 14.4 times the normal speed, one hour takes 2% of the month, so I page. Six times over six hours pages too, and one time over three days makes a ticket. Each rule also asks a short window, so that it stops ringing soon after the repair.
      </Drill>

      <Drill
        q="Why not look at the average response time? And how do you get p99 over twelve servers?"
        tests="Percentiles, and that you can’t average them."
        follow="How exact is it? (As exact as the buckets are narrow. Put an edge at your limit, and the share above it is exact.)"
        href="/production/explain#3"
        where="Explain: You can’t average a p99"
      >
        An average hides a few very slow requests among many fast ones. p99 shows them. But a p99 for each server can’t be combined into one. So every server counts its requests in buckets, I add up the buckets, and work out p99 from the sum. In Prometheus that’s histogram_quantile over the sum of the rates.
      </Drill>

      <Drill
        q="Metrics, logs, traces: when do you use which?"
        tests="Whether you can walk from an alert to a line of code."
        follow="Why not put the user id on the metric? (Each value makes a new series in memory. 100,000 customers make 100,000 times as many.)"
        href="/production/explain#15"
        where="Explain: Metrics, traces, logs"
      >
        A metric tells me that something is wrong and since when. A trace of one bad request tells me in which service the time went. The logs of that service, found by the trace id, tell me what exactly happened. Ids of customers and bookings belong in logs and traces, never on metrics.
      </Drill>

      <Drill
        q="You keep 10% of all traces. A customer complains about one slow booking. Can you find it?"
        tests="Head and tail sampling, and getting from a booking number to a trace."
        follow="What does tail sampling cost? (Memory in the collector, and all parts of a trace have to reach the same one.)"
        href="/production/lab#c=trace"
        where="Lab: Where did three seconds go?"
      >
        Probably not: with a decision at the start, nine in ten are gone. So I let a collector decide at the end. It keeps all that failed or were slow, and a few of the others. The log line has the booking number and the trace id, so support can get from one to the other.
      </Drill>

      <Drill
        q="Errors go up right after a release. What do you do?"
        tests="Undo first. Many begin to read the logs."
        follow="And if there was no release? (Then settings and flags. If nothing changed at all: take out a bad server, switch off a feature, turn traffic away.)"
        href="/production/lab#c=rollback"
        where="Lab: Errors since 20:04"
      >
        I go back to the version before. That takes a few minutes, and I don’t need the cause for it. Before that, I save some logs and one trace. If the errors stay, it wasn’t the release, and I’ve lost four minutes. Somebody tells customers in the meantime. When they’re fine again, I look for the reason in peace.
      </Drill>

      <Drill
        q="The database was down for a minute. It’s back, but your service isn’t. Why?"
        tests="Retry storms, and that a system can keep itself down."
        follow="How do you get out? (Turn nearly everybody away, let the servers recover, then open bit by bit. For good: a budget for repeats, and an early 503.)"
        href="/production/lab#c=storm"
        where="Lab: Repaired, and still down"
      >
        The repeats keep it down. If every failed request is tried three more times, 800 customers a second make 3,200 requests, and the servers can do 1,000. So everything fails and is tried again. Also, the queue is full of requests whose customers have left long ago.
      </Drill>

      <Drill
        q="Rolling update, blue-green or canary?"
        tests="Who gets a mistake, how fast you go back, and what it costs."
        follow="Does Kubernetes go back by itself if the new version fails? (No. A Deployment only looks at readiness. Argo Rollouts or Flagger can do it.)"
        href="/production/lab#c=canary"
        where="Lab: One in ten first"
      >
        Rolling is the default: no extra servers, but in the end everybody gets the mistake. Blue-green switches all at once and goes back in seconds, for twice the servers. A canary gives one request in ten to the new version and compares it with the old one at the same moment. With much traffic I take a canary, and flags for risky features.
      </Drill>

      <Drill
        q="How do you rename a column without downtime, and still keep a way back?"
        tests="Expand and contract, and that a rollback doesn’t touch the data."
        follow="When do you drop the old one? (In a later release, when nobody reads or writes it, and nobody wants to go back.)"
        href="/production/lab#c=schema"
        where="Lab: No way back"
      >
        In small releases. First add the new column, optional. Then write both and copy the old rows in batches. Then read the new one, and still write both. Much later, stop writing the old one and drop it. At each point, the version before can still work with the table. That’s needed anyway, because during a rollout both run side by side.
      </Drill>

      <Drill
        q="What’s a blameless postmortem? Isn’t that just being nice?"
        tests="Whether you look for causes in the system, and end with real changes."
        follow="What makes a good action? (It makes the mistake impossible or small, and it has an owner and a date. “Be more careful” isn’t one.)"
        href="/production/lab#c=again"
        where="Lab: The same outage, three months later"
      >
        No, it’s useful. If I write “Ana made a mistake”, nothing changes, and next time it’s somebody else. If I ask what let that mistake reach all servers, I find a missing check and a release to everybody at once, and I can repair both. And people who aren’t afraid report the next near miss.
      </Drill>

      <Drill
        q="How many servers do you need for 1,000 requests a second?"
        tests="Little’s law, and room for a lost zone."
        follow="Payment gets ten times slower. What happens? (Ten times as many requests are in the house at once. So threads run out with the same traffic.)"
        href="/production/explain#31"
        where="Explain: Room for a crowd, and for a lost zone"
      >
        Requests at once = requests a second times seconds each. With 0.12 seconds that’s 120. If I’ve measured that one server handles 20 at once, six are full. I want them half empty, and I want to survive the loss of one of three zones. So twelve, and after losing a zone eight are left at 75%.
      </Drill>
    </Prose>
  ),
};
