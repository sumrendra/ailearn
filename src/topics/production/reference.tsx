import Link from "next/link";
import type { ReactNode } from "react";
import { Callout, Prose } from "@/components/content";
import type { RefSection } from "../types";
import { drill } from "./interview";

function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <table>
      <thead>
        <tr>
          {head.map((h) => (
            <th key={h}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            {r.map((c, j) => (
              <td key={j}>{c}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const b = (s: string) => <strong>{s}</strong>;
const c = (s: string) => <code>{s}</code>;

export const reference: RefSection[] = [
  drill,
  {
    id: "first-minutes",
    title: "The first five minutes",
    description: "What to do when the pager rings: who is hit, what changed, undo it or pick a quick remedy, tell customers, and only then look for the cause.",
    body: (
      <Prose>
        <p>Print it, or learn it. At three in the morning nobody thinks clearly.</p>
        <Table
          head={["Minute", "Question", "What you do"]}
          rows={[
            [b("0"), "Is it real?", "One look at the graph that customers feel. Confirm the page, so that nobody else gets up"],
            [b("1"), "Who is hit?", "All servers or one? All endpoints or one? All customers, or those in one city, on one version?"],
            [b("2"), "What changed?", "Releases, settings, flags, database scripts, traffic. If something fits the time: undo it, now"],
            [b("3"), "Nothing changed?", "One bad server: take it out. A partner is down: switch that feature off. Too much traffic: turn some away. A zone is down: use the others"],
            [b("4"), "Who has to know?", "Say that it’s an incident, who leads it, and when the next update comes"],
            [b("5"), "Did it help?", "Look at the same graph as in minute 0. If not, take the next remedy, and call somebody"],
            [b("Later"), "Why?", "Now the logs, the trace, the dump that you saved. Then the written report"],
          ]}
        />
        <Callout title="One change at a time">If you undo the release and restart the servers in the same minute, you’ll never know which of them helped. Write down each step with its time.</Callout>
        <p>
          Practise it: <Link href="/production/lab#free&board=drill">five incidents against the clock →</Link>
        </p>
      </Prose>
    ),
  },
  {
    id: "nines",
    title: "Nines and burn rates",
    description: "How many minutes of downtime 99%, 99.9%, 99.95% and 99.99% allow in 30 days and in a year, and Google’s three alert rules with their burn rates and windows.",
    body: (
      <Prose>
        <Table
          head={["Promise", "In 30 days", "In a year", "How it feels"]}
          rows={[
            [b("99%"), "7.2 hours", "3.7 days", "One bad evening a month"],
            [b("99.5%"), "3.6 hours", "1.8 days", "Fine for a tool inside the company"],
            [b("99.9%"), "43 minutes", "8.8 hours", "A person can still be woken and repair it"],
            [b("99.95%"), "22 minutes", "4.4 hours", "It’s getting tight for people"],
            [b("99.99%"), "4.3 minutes", "53 minutes", "Only machines are fast enough"],
            [b("99.999%"), "26 seconds", "5.3 minutes", "Ask if anybody would notice"],
          ]}
        />
        <p>Needing several services, one after the other: multiply. Five times 99.9% is 99.5%. Having two that can replace each other: multiply what fails. Two times 1% is 0.01%, if they really fail independently.</p>
        <p>The rules from Google’s workbook, for 99.9% in 30 days:</p>
        <Table
          head={["Burn rate", "Long window", "Short window", "Budget gone", "What happens", "Share of errors"]}
          rows={[
            [b("14.4×"), "1 hour", "5 minutes", "2%", "Wake somebody", "1.44%"],
            [b("6×"), "6 hours", "30 minutes", "5%", "Wake somebody", "0.6%"],
            [b("1×"), "3 days", "6 hours", "10%", "Open a ticket", "0.1%"],
          ]}
        />
        <p>Three formulas for the whiteboard:</p>
        <ul>
          <li>Burn rate = share of errors ÷ allowed share. 5% ÷ 0.1% = 50.</li>
          <li>Budget gone = burn rate × window ÷ 30 days. 14.4 × 1 hour ÷ 720 hours = 2%.</li>
          <li>Time until it rings = limit ÷ burn rate × window. At 50× it takes 14.4 ÷ 50 × 60 = 17 minutes. In a full outage, under one minute.</li>
        </ul>
      </Prose>
    ),
  },
  {
    id: "alerts",
    title: "Alert, ticket or dashboard",
    description: "What should wake somebody, what is a ticket and what only belongs on a dashboard, with a Prometheus rule for an SLO and the test each alert has to pass.",
    body: (
      <Prose>
        <Table
          head={["What you see", "Where it goes", "Why"]}
          rows={[
            ["Bookings fail or are slow, and the budget goes fast", b("Wake somebody"), "Customers are hit, and a person can do something"],
            ["Bookings are far below a usual Friday", b("Wake somebody"), "Something is broken that writes no errors"],
            ["The disk is full in four hours", b("Wake somebody"), "Soon customers are hit, and it can still be prevented"],
            ["The disk is full in four days", b("Ticket"), "It can wait until morning"],
            ["A certificate runs out in two weeks", b("Ticket"), "The same, but don’t forget it"],
            ["A small loss, day after day", b("Ticket"), "1× over three days"],
            ["CPU at 95%", b("Dashboard"), "Perhaps it’s good use of the money. You need it when you look for a reason"],
            ["One pod has restarted", b("Dashboard"), "Kubernetes has already repaired it. Many times an hour is a ticket"],
            ["An error in the log", b("Dashboard"), "There are always some. Their share is what counts"],
          ]}
        />
        <pre>{`- alert: BookingsFail
  expr: |
        job:failed:ratio1h > 14.4 * 0.001
    and job:failed:ratio5m > 14.4 * 0.001
  labels:
    severity: page
  annotations:
    summary: "{{ $value | humanizePercentage }} fail"
    runbook: https://wiki.example/booking/fails`}</pre>
        <p>An alert that wakes people has to pass this test:</p>
        <ul>
          <li>Is it urgent? Could it wait until nine o’clock?</li>
          <li>Can the person who is woken do something about it?</li>
          <li>Does it need a person, or could a script do the same?</li>
          <li>Does it say who is hit, and link to the first steps?</li>
        </ul>
        <Callout title="Who watches the watcher?">If Prometheus itself is down, nothing rings, and that looks like a quiet night. So let one alert ring all the time, and have an outside service call you when it stops.</Callout>
      </Prose>
    ),
  },
  {
    id: "spring-prometheus",
    title: "Spring Boot and PromQL",
    description: "The settings for http.server.requests, histograms and tracing in Spring Boot 4, and the PromQL for traffic, error share and p99.",
    body: (
      <Prose>
        <p>
          Spring Boot already measures every request, as <code>http.server.requests</code>, with the tags uri, method, status, outcome and exception. The uri is the pattern, not the address.
        </p>
        <pre>{`# application.yml, shortened
management:
  endpoints.web.exposure.include: health,prometheus
  metrics.distribution:
    percentiles-histogram:
      http.server.requests: true
    slo:                   # a bucket edge at 800 ms
      http.server.requests: 800ms
  tracing.sampling.probability: 0.1   # the default

server.shutdown: graceful            # the default
spring.lifecycle.timeout-per-shutdown-phase: 30s`}</pre>
        <Table
          head={["Question", "PromQL"]}
          rows={[
            ["Traffic, per endpoint", c("sum by (uri) (rate(http_server_requests_seconds_count[5m]))")],
            ["Share of errors", c('sum(rate(http_server_requests_seconds_count{status=~"5.."}[5m])) / sum(rate(http_server_requests_seconds_count[5m]))')],
            ["p99 over all servers", c("histogram_quantile(0.99, sum by (le) (rate(http_server_requests_seconds_bucket[5m])))")],
            ["Share that took over 800 ms", c('1 - sum(rate(http_server_requests_seconds_bucket{le="0.8"}[5m])) / sum(rate(http_server_requests_seconds_count[5m]))')],
            ["Connections: how full", c("hikaricp_connections_active / hikaricp_connections_max")],
            ["Who waits for a connection", c("hikaricp_connections_pending")],
          ]}
        />
        <ul>
          <li>
            <strong>rate before sum.</strong> A counter starts at zero again when a server restarts. <code>rate</code> knows that, and a sum of counters doesn’t.
          </li>
          <li>
            <strong>Count all, and count the failed ones.</strong> Then the share is easy. Two separate counters for good and bad make it harder.
          </li>
          <li>
            <strong>Seconds and _total.</strong> Prometheus names have the base unit in them, and counters end in <code>_total</code>.
          </li>
          <li>
            <strong>Labels:</strong> endpoint, status, region, payment method. Never customer, booking, e-mail or the full address.
          </li>
        </ul>
        <Callout title="Percentiles that the app works out itself">The setting percentiles (without histogram) sends a finished p99 for each server. It’s fine for one server on your laptop. You can’t combine it over twelve of them.</Callout>
      </Prose>
    ),
  },
  {
    id: "releases",
    title: "Ways to release",
    description: "Rolling update, blue-green, canary and feature flags compared: who gets a mistake, how fast you go back, what it costs, and what each needs from your database.",
    body: (
      <Prose>
        <Table
          head={["Way", "Who gets a mistake", "Going back", "Price", "Good for"]}
          rows={[
            [b("Rolling update"), "In the end, everybody", "Minutes: another rollout", "Nothing extra", "The normal case, together with good alerts"],
            [b("Blue-green"), "Everybody, at once", "Seconds, as long as the old set is still there", "Twice the servers for a while", "When both versions can’t run side by side"],
            [b("Canary"), "A few in a hundred", "Seconds, and by itself", "A tool, and good numbers", "Services with a lot of traffic"],
            [b("Feature flag"), "Those you choose", "Seconds, for this one feature", "An if in the code, to be removed again", "Risky features, a start at a fixed hour, tests with customers"],
          ]}
        />
        <p>They go together: the code arrives by canary, and the feature is switched on by flag.</p>
        <p>Before any of them, ask:</p>
        <ul>
          <li>Can the version before live with the table, the messages and the cache as they’ll be afterwards?</li>
          <li>Which number tells me that it’s bad, and who or what is watching it?</li>
          <li>How long does going back take, and when did we last try it?</li>
          <li>Is it one change, or twelve?</li>
        </ul>
        <pre>{`# Argo Rollouts: 10%, wait, then the rest
strategy:
  canary:
    steps:
      - setWeight: 10
      - pause: { duration: 1h }
      - setWeight: 50
      - pause: { duration: 30m }
    analysis:              # goes back if this fails
      templates:
        - templateName: bookings-ok`}</pre>
        <Callout title="A canary of 10% needs a router">Without one, Argo goes by the number of pods. With four pods, the smallest canary gets about a quarter of the traffic. A service mesh or an ingress can split by request.</Callout>
      </Prose>
    ),
  },
  {
    id: "change-a-column",
    title: "Changing a column safely",
    description: "Expand and contract step by step: add a column, write both, copy old rows, read the new one, remove the old one, and what each version sees if you go back.",
    body: (
      <Prose>
        <p>
          Renaming <code>seat</code> to <code>seat_no</code>, without a minute in which bookings fail:
        </p>
        <Table
          head={["Release", "Table", "Code", "If you go back now"]}
          rows={[
            [b("1 Widen"), "ADD COLUMN seat_no, may be null", "As before", "Nothing happens. The old code doesn’t know the column"],
            [b("2 Write both"), "The same", "Writes seat and seat_no, reads seat", "New rows have both, so the old code is happy"],
            [b("  Copy"), "Old rows get seat_no, in batches", "The same", "The same"],
            [b("3 Read the new one"), "The same", "Reads seat_no, still writes both", "seat is still up to date"],
            [b("4 Stop writing the old one"), "The same", "Only seat_no", "Careful: rows from now on have no seat"],
            [b("5 Narrow"), "DROP COLUMN seat", "The same", "Only back to release 4"],
          ]}
        />
        <p>Wait before 4 and 5 until you’re sure that nobody wants to go back. A few days or weeks are normal.</p>
        <ul>
          <li>
            <strong>A new column that must not be null</strong> breaks the old code, which doesn’t fill it. Allow null first, or give it a default.
          </li>
          <li>
            <strong>Copy in batches</strong> of a few thousand rows. One big UPDATE locks them all, and bookings wait. <Link href="/databases/lab#c=release">See what a lock does →</Link>
          </li>
          <li>
            <strong>Messages and caches</strong> work in the same way: first everybody can read the new form, then somebody writes it.
          </li>
        </ul>
      </Prose>
    ),
  },
  {
    id: "incidents",
    title: "Severity, roles and the report",
    description: "Severity levels, incident roles, what a status update says and a template for a blameless postmortem.",
    body: (
      <Prose>
        <p>Severity levels are different in each company. This is roughly how PagerDuty describes them:</p>
        <Table
          head={["Level", "Means", "What you do"]}
          rows={[
            [b("SEV-1"), "Critical: many customers can’t use it at all", "Wake everybody you need, tell the public"],
            [b("SEV-2"), "An important part fails for many", "Call the team at once"],
            [b("SEV-3"), "Small or partly broken, could get worse", "Page the team that owns it"],
            [b("SEV-4"), "Something is wrong, customers don’t notice", "Ticket"],
            [b("SEV-5"), "A flaw in the looks", "Ticket, some day"],
          ]}
        />
        <p>Not sure? Take the higher one. Nobody has ever been angry about calling it off.</p>
        <p>
          <strong>An update for customers</strong> says what doesn’t work, what still does, and when they’ll hear from you again. “Some bookings fail since 20:04. Tickets that you’ve bought are safe. Next update at 20:40.” Leave out guesses about the cause.
        </p>
        <p>
          <strong>The report</strong>, one or two pages, within a few days:
        </p>
        <pre>{`What customers noticed
  For 7 minutes, 8% of bookings failed: about 340
Timeline
  20:02 release   20:04 first errors   20:06 page
  20:07 rollback  20:11 back to normal
What made it possible
  No test had a sofa in it. The release went to all
  servers within three minutes. Nothing compared 42 with 41.
What went well
  The page came after two minutes and said “version 42”.
What we change
  Canary for this service        Ben, 12 March
  Test data from real cinemas    Mia, 20 March`}</pre>
        <Callout title="“Root cause” is seldom one thing">Ask “what made this possible?” several times, and look for more than one answer. The mistake, the missing check, the release to all at once and the late alert each had a part in it.</Callout>
      </Prose>
    ),
  },
  {
    id: "symptoms",
    title: "What you see, what it usually is",
    description: "A lookup table for on-call: slow with idle CPU, one bad server, errors after a release, everything fails after a repair, no errors but fewer bookings, and where to look first.",
    body: (
      <Prose>
        <p>For the debugging round, and for real evenings. These are guesses with good odds, so check before you act on them.</p>
        <Table
          head={["What you see", "What it often is", "Look at", "First remedy"]}
          rows={[
            ["Slow, and the CPU is idle", "Everybody waits for one thing: connection, lock, partner", "One slow trace, the pool’s waiting line", "Switch off the feature that waits"],
            ["Slow, and the CPU is full", "More traffic, or new code that works harder", "Traffic graph, list of changes", "Undo, or turn some away and add servers"],
            ["“It works on the second try”", "One of many servers is bad", "Errors per server", "Take it out, don’t kill it"],
            ["Errors since a clear moment", "A change", "Releases, settings, flags, scripts", "Undo it"],
            ["Errors at each full hour", "A job, or a cache that empties for all at once", "The schedule, expiry times", "Spread it out"],
            ["Slower and slower for days", "A leak, or a table that grows without an index", "Memory after GC, rows read per query", "Restart one by one, to win time"],
            ["Repaired, and still down", "Repeats keep it down", "Requests a second compared with customers", "Turn nearly all away, let them in slowly"],
            ["No errors, and fewer bookings", "Customers don’t reach you: a button, DNS, a certificate", "Bookings per minute, by kind of phone", "Undo the last flag"],
            ["Only p99 is bad, p50 is fine", "A few heavy customers, GC pauses, a cold cache, one server", "Slow traces: what do they have in common?", "Depends on the answer"],
          ]}
        />
      </Prose>
    ),
  },
];
