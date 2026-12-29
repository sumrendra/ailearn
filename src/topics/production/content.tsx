import Link from "next/link";
import { Term } from "@/components/content";
import { getTopic } from "@/topics/registry";
import type { TopicContent } from "@/topics/types";
import { quiz } from "./quiz";
import { reference } from "./reference";

/*
 * All diagrams are one scene (src/engines/prod/scene.ts): maps, timelines, graphs and bars. The graphs compute their values.
 * Alert numbers, roles, postmortem rules and release rules were read in December 2026: see docs/PRODUCTION-TOPIC.md.
 * Typographic apostrophes (’) avoid the JSX entity/space quirk.
 */
export const content: TopicContent = {
  meta: getTopic("production")!,
  promise:
    "You’ve built it, it’s tested, it’s live. And then an interviewer asks: how do you know that it’s healthy? When does it wake you, and what do you do in the first five minutes? How do you release on a Friday without fear? This course answers that with the booking service of a cinema ticket app, on the evening when everybody wants the same film.",
  facts: ["33 steps", "On-Call Lab with 13 challenges and 5 timed incidents", "Alert numbers and rules from Google’s SRE books, Prometheus, Spring, Kubernetes and AWS, December 2026"],
  parts: [
    {
      title: "What to measure",
      scene: "prod",
      steps: [
        {
          label: "The loop",
          title: "“It works” is where it starts",
          state: { diagram: "loop" },
          body: (
            <>
              <p>
                Our app sells cinema tickets. On a Friday evening the booking service gets 1,000 requests a second. It passed all tests, and that says little about tonight. Running a service means going around in this circle:
              </p>
              <ol>
                <li>
                  <strong>Measure</strong> what customers feel, not what the servers feel.
                </li>
                <li>
                  <strong>Promise</strong> a number for it, such as 99.9%.
                </li>
                <li>
                  <strong>Alert</strong> somebody when the promise is in danger, and only then.
                </li>
                <li>
                  <strong>Stop the harm.</strong> The reason can wait.
                </li>
                <li>
                  <strong>Learn</strong> from it, so that the same thing can’t happen again.
                </li>
              </ol>
              <p>
                In interviews this comes up in three places: the incident story (“tell me about an outage”), the debugging round (“p99 has tripled, go”), and the last ten minutes of a design round (“how would you run this?”).
              </p>
            </>
          ),
        },
        {
          label: "The average",
          title: "120 ms, and 40 angry mails",
          state: { bars: "mean-first" },
          predict: {
            question: "The average response time is 120 ms, as always. 40 people write that they waited for two seconds. Who’s right?",
            options: ["The dashboard: those people have slow phones", "Both", "The customers: the dashboard is broken", "Nobody can tell from an average of one hour"],
            answer: 1,
            whyTitle: "Both. The average hides them.",
            why: (
              <>
                965 of 1,000 bookings are fast, and 35 take one or two seconds. The average only moves from 70 to 120 ms. Look at <strong>p99</strong> instead: the time that 99 in 100 stay below. Here it’s 1.8 seconds. And one in 100 isn’t rare: somebody who loads 20 things on a page
                meets it on nearly every fifth page.
              </>
            ),
            reveal: { bars: "mean" },
          },
          fix: (
            <>
              <p>
                <strong>Now:</strong> put p50 and p99 on the dashboard, one line for each endpoint. If only one goes up, you already know where to look.
              </p>
              <p>
                <strong>For good:</strong> collect response times in buckets (a histogram). In Spring Boot, that’s <code>management.metrics.distribution.percentiles-histogram.http.server.requests=true</code>. <Link href="/production/lab#c=average">Try it on a bad Friday →</Link>
              </p>
            </>
          ),
        },
        {
          label: "Twelve servers",
          title: "You can’t average a p99",
          state: { bars: "servers" },
          body: (
            <>
              <p>Every server can work out its own p99. It’s tempting to take the average of all of them. The picture shows why the result is a number about nobody.</p>
              <p>
                So don’t send finished percentiles. Each server only counts: so many requests up to 100 ms, so many up to 500 ms. Counts can be added up over all servers, and then you ask for the p99 of the sum. In Prometheus:
              </p>
              <pre>{`histogram_quantile(0.99,
  sum by (le) (rate(
    http_server_requests_seconds_bucket
    [5m])))`}</pre>
              <p>
                The answer is an estimate, as exact as the buckets are narrow. If your limit is 800 ms, put the edge of a bucket at 800 ms. Then the most important number is exact: how many were slower than that. <Term def="A newer kind of histogram in Prometheus. It picks its own, very narrow buckets, so you don’t have to choose edges. Prometheus recommends it where your tools support it.">Native histograms</Term> do without fixed edges.
              </p>
            </>
          ),
        },
        {
          label: "Golden signals",
          title: "Four numbers for any service",
          state: { diagram: "signals" },
          body: (
            <>
              <p>“What would you put on the dashboard?” Google’s SRE book has a short answer that works for any service, the four golden signals:</p>
              <ul>
                <li>
                  <strong>Latency.</strong> How long it takes. Look at failed requests separately: a quick error makes the graph look better.
                </li>
                <li>
                  <strong>Traffic.</strong> How much is asked of it. Without it you can’t tell a disaster from a holiday.
                </li>
                <li>
                  <strong>Errors.</strong> Also those that hide behind a 200, and answers that came too late to be of use.
                </li>
                <li>
                  <strong>Saturation.</strong> How full the scarcest thing is: connections, threads, memory, disk. It’s the only one of the four that looks ahead.
                </li>
              </ul>
              <p>
                And add one number that the business understands, here bookings per minute. If a button disappears from the screen, all four signals stay green, and only this one falls. <Link href="/production/lab#free&board=drill&i=silent">See that evening →</Link>
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "The promise",
      scene: "prod",
      steps: [
        {
          label: "SLI",
          title: "99.9% of what?",
          state: { diagram: "sli" },
          body: (
            <>
              <p>
                An <Term def="Service level indicator: the measured share of events that went well, for example 99.93% of bookings in the last 30 days.">SLI</Term> is good events divided by all events. The work is in the word “good”, and there are three questions to answer:
              </p>
              <ul>
                <li>
                  <strong>What does the customer call good?</strong> It worked, and within 800 ms. A 500 is bad. A 200 after six seconds is bad as well.
                </li>
                <li>
                  <strong>Which ones count?</strong> A refused card is an honest answer, so it’s good. Health checks aren’t customers. They always go well, and would make your number prettier.
                </li>
                <li>
                  <strong>Where do you measure?</strong> At the load balancer. A request that never reached your app is missing from the app’s own numbers.
                </li>
              </ul>
              <p>
                Use one SLI for each thing that customers do: booking, browsing, paying. Two to four are enough. <Link href="/production/lab#c=sli">Decide request by request →</Link>
              </p>
            </>
          ),
        },
        {
          label: "Error budget",
          title: "How much may go wrong?",
          state: { graph: "budget-first" },
          predict: {
            question: "You promise that 99.9% of requests go well in 30 days. For how long could the whole service be down, if everything else goes perfectly?",
            options: ["Not at all", "About 4 minutes", "About 43 minutes", "About 7 hours"],
            answer: 2,
            whyTitle: "About 43 minutes. That’s your error budget.",
            why: (
              <>
                30 days have 43,200 minutes, and 0.1% of them is 43. You can also spend it slowly: 1% of errors for three days takes the same. 99% would be the 7 hours, and 99.99% the 4 minutes. Learn 43 by heart. It comes up again and again.
              </>
            ),
            reveal: { graph: "budget" },
          },
        },
        {
          label: "Three letters",
          title: "SLI, SLO, SLA",
          state: { diagram: "letters" },
          body: (
            <>
              <p>A classic short question, and easy to mix up:</p>
              <ul>
                <li>
                  The <strong>SLI</strong> is what you measure: 99.93%.
                </li>
                <li>
                  The <strong>SLO</strong> is what you aim for: 99.9% in 30 days. The O is for objective.
                </li>
                <li>
                  The <strong>SLA</strong> is a contract: below 99.5%, the customer gets money back. The A is for agreement.
                </li>
              </ul>
              <p>
                Most services inside a company have an SLO and no SLA. How do you choose the number? Look at how it was in the last weeks, ask from which point on customers complain, and start a little below what you already reach. Then change it every few months. A number that nobody can keep is ignored within a week.
              </p>
            </>
          ),
        },
        {
          label: "Not 100%",
          title: "Why not promise 100%?",
          state: { diagram: "chain" },
          body: (
            <>
              <p>Because nobody would notice, and you’d pay for it with everything else.</p>
              <ul>
                <li>The customer’s phone and network fail more often than you do. With 99% on their side, they can’t tell your 99.99% from your 99.999%.</li>
                <li>Each further nine can cost many times as much as the one before.</li>
                <li>100% means that you may never change anything, because most outages start with a change.</li>
              </ul>
              <p>
                And look at the picture: a booking that needs five services with 99.9% each gets 99.5% at best. So you can’t promise more than the ones you depend on, unless you can do without them for a while. That’s why “what happens if the bonus points are down?” is such a useful question. <Link href="/microservices">How to live without a neighbour →</Link>
              </p>
            </>
          ),
        },
        {
          label: "Used up",
          title: "What happens when the budget is gone",
          state: { graph: "spent" },
          body: (
            <>
              <p>
                The budget ends an old quarrel. One side wants to release, the other wants peace. Now there’s a rule: as long as there’s budget, release as often as you like. When it’s used up, only repairs and security fixes go out until the last 30 days look good again.
              </p>
              <p>
                That only works if it was agreed <strong>before</strong> the bad month, and also by those who want the features. Google’s example rule adds: a single incident that takes more than 20% of the budget gets a written report with at least one change that is really made.
              </p>
              <p>
                It works in the other direction, too. If you never use any of the budget, you’re too careful. Release more often, or lower the cost.
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "Alerts",
      scene: "prod",
      steps: [
        {
          label: "Alert on what?",
          title: "The CPU alert",
          state: { graph: "cpu-first" },
          predict: {
            question: "There’s one alert: CPU above 80%. At 16:00 the payment service goes down, and every booking fails. What does the alert do?",
            options: ["It rings at once", "It rings a few minutes later, when the queue is full", "It rings for the payment service only", "Nothing. The CPU goes down"],
            answer: 3,
            whyTitle: "Nothing. Waiting isn’t work.",
            why: (
              <>
                The servers wait for Payment, and a server that waits needs no CPU. So the alert was wrong twice: it woke somebody for nothing at 03:00, and slept through the outage.
              </>
            ),
            reveal: { graph: "cpu" },
          },
          fix: (
            <>
              <p>
                <strong>Now:</strong> alert on what customers feel: too many failed or slow bookings. That catches every cause, also the ones nobody has thought of.
              </p>
              <p>
                <strong>For good:</strong> wake people only if it’s urgent and they can do something. A disk that’s full in four days is a ticket. CPU and memory go on the dashboard, where you look for the reason. <Link href="/production/lab#c=page">Sleep through the right nights →</Link>
              </p>
            </>
          ),
        },
        {
          label: "Noise",
          title: "Ring as soon as it’s above 0.1%?",
          state: { graph: "noise-first" },
          predict: {
            question: "The promise is 99.9%. So the alert rings when more than 0.1% fail within five minutes. This was a normal night. How often does it ring?",
            options: ["Not at all", "Once", "Seven times", "All night"],
            answer: 2,
            whyTitle: "Seven times, and nothing was wrong.",
            why: (
              <>
                All seven hiccups together took 0.2% of the month’s budget. After a week of this, people switch the sound off, and then they miss the real one. That has a name: alert fatigue. Waiting longer doesn’t solve it. With “for one hour”, a full outage would ring after an hour, when more than the whole budget is gone.
              </>
            ),
            reveal: { graph: "noise" },
          },
          fix: (
            <p>
              Don’t ask “is it above the line right now?”. Ask “at this speed, when is the budget gone?”. The next step shows how.
            </p>
          ),
        },
        {
          label: "Burn rate",
          title: "How fast is the budget going?",
          state: { graph: "burn" },
          body: (
            <>
              <p>
                The <strong>burn rate</strong> is the share of errors divided by the share that you allow. If you allow 0.1% and 1.44% fail, that’s 14.4 times too fast. A full outage is 1,000 times.
              </p>
              <p>Google’s workbook recommends three rules for a promise of 99.9%:</p>
              <ul>
                <li>
                  <strong>14.4×</strong> over one hour: 2% of the month’s budget is gone. Wake somebody.
                </li>
                <li>
                  <strong>6×</strong> over six hours: 5% is gone. Wake somebody.
                </li>
                <li>
                  <strong>1×</strong> over three days: 10% is gone. Open a ticket.
                </li>
              </ul>
              <p>
                You don’t have to remember where 14.4 comes from, but it’s quick to work out: 2% of 720 hours is 14.4 hours’ worth of budget, used in one hour. A big failure rings within minutes, a small one after hours, and a hiccup never does. That’s exactly what you want.
              </p>
            </>
          ),
        },
        {
          label: "Two windows",
          title: "And it stops ringing, too",
          state: { graph: "windows" },
          body: (
            <>
              <p>An hour is a long memory. At 20:40 everything is repaired, but the last hour still looks bad until 21:22. So the alert would go on for 42 minutes, and a new failure in that time would go unnoticed.</p>
              <p>
                That’s why each rule has a second, short window, one twelfth of the long one. For one hour, that’s five minutes. Both must be above the line:
              </p>
              <pre>{`  job:failed:ratio1h > 14.4 * 0.001
and
  job:failed:ratio5m > 14.4 * 0.001`}</pre>
              <p>
                The long one says that it matters. The short one says that it’s still going on. Tools such as Sloth and Pyrra write these rules for you. In an interview it’s enough to explain why there are two. <Link href="/production/lab#c=burn">Set the alert yourself →</Link>
              </p>
            </>
          ),
        },
        {
          label: "A good page",
          title: "What it should say at 3 am",
          state: { diagram: "page" },
          body: (
            <>
              <p>
                Whoever is woken needs to know four things at once: who is hit, how bad it is, what was changed, and what to try first. The last one links to a <Term def="A short page for one alert: how to check that it’s real, what to try first, how to undo it, and whom to call. Written on a quiet day, and corrected after each use.">runbook</Term>.
              </p>
              <p>
                A test for every alert that wakes people: when it rang last time, did somebody have to do something? If the answer is “I looked, and it went away”, delete it or make it a ticket. If the answer is always the same command, let a script run it.
              </p>
              <p>
                One trap is <strong>low traffic</strong>. With ten bookings an hour at night, a single failure is 10%, a burn rate of 100. Count a longer time, put several small services together, or send test bookings around the clock.
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "Finding the reason",
      scene: "prod",
      steps: [
        {
          label: "Three tools",
          title: "Metrics, traces, logs",
          state: { diagram: "tools" },
          body: (
            <>
              <p>Each of them answers one question, and none can replace the others:</p>
              <ul>
                <li>
                  <strong>Metrics</strong> are numbers over time. They say that something is wrong, since when, and for whom. An alert needs a metric.
                </li>
                <li>
                  A <strong>trace</strong> follows one request through all services and says where the time went.
                </li>
                <li>
                  <strong>Logs</strong> are what the code wrote down. They say what exactly happened.
                </li>
              </ul>
              <p>
                Go from left to right. If you start with the logs, you get 4,000 lines a minute and no idea which of them matter. What ties the three together is the <strong>trace id</strong>: it travels along with every call, and it’s printed in each log line.
              </p>
            </>
          ),
        },
        {
          label: "A trace",
          title: "Where did 2.4 seconds go?",
          state: { bars: "trace-first" },
          predict: {
            question: "One slow booking as a trace. Booking took 2.4 seconds, the queries 70 ms, Payment 380 ms. Where was the rest?",
            options: ["In a slow query", "Waiting for a free database connection", "In the network between the services", "In the garbage collector"],
            answer: 1,
            whyTitle: "In line for a connection.",
            why: (
              <>
                All 20 connections of the pool were taken, so this booking had to wait before it could send its first query. The database isn’t slow, and on its own dashboard everything looks fine. A gap in a trace nearly always means waiting: for a connection, a lock, a thread. A busy garbage collector can leave a gap like that, too, so check the pool’s own numbers next.
              </>
            ),
            reveal: { bars: "trace" },
          },
          fix: (
            <>
              <p>
                <strong>Now:</strong> find out who holds the connections for so long. Look at one of the other traces from the same minute.
              </p>
              <p>
                <strong>For good:</strong> don’t hold a connection while you wait for Payment. A bigger pool rarely helps. <Link href="/spring-boot/lab#c=payment-in-tx">Repair exactly this case →</Link>
              </p>
            </>
          ),
        },
        {
          label: "Labels",
          title: "One more label",
          state: { diagram: "labels-first" },
          predict: {
            question: "A developer wants to see the failures of each customer, and adds the label user_id to the metric. There are 100,000 customers. What happens?",
            options: ["Nothing much, it’s just a string", "Prometheus runs out of memory", "Queries get a little slower", "The app sends less, because it’s sampled"],
            answer: 1,
            whyTitle: "Prometheus runs out of memory.",
            why: (
              <>
                Each mix of label values is a series of its own, and it’s kept in memory. 2,400 series times 100,000 customers is 240 million. That’s called <strong>high cardinality</strong>, and it takes the monitoring down, usually on the day you need it.
              </>
            ),
            reveal: { diagram: "labels" },
          },
          fix: (
            <>
              <p>
                <strong>Now:</strong> take the label off again. The id belongs in the log line and in the trace, where it costs nothing extra.
              </p>
              <p>
                <strong>For good:</strong> only use labels with few values. Prometheus advises fewer than ten for most, and to look for another way above a hundred. And use the pattern <code>/bookings/{"{id}"}</code>, never the address with the number in it. <Link href="/production/lab#c=labels">Find the right place for each →</Link>
              </p>
            </>
          ),
        },
        {
          label: "Sampling",
          title: "Which traces do you keep?",
          state: { story: "sampling" },
          body: (
            <>
              <p>Keeping all traces of 1,000 requests a second is expensive, and nearly all of them are boring. So you keep some of them:</p>
              <ul>
                <li>
                  <strong>Decide at the start</strong> (head sampling): one in ten, by chance. Simple and cheap, and Spring Boot’s default. Of the bad ones, nine in ten are lost.
                </li>
                <li>
                  <strong>Decide at the end</strong> (tail sampling): a collector waits until the trace is complete. It keeps all that failed or were slow, and a few of the others. It needs memory, and all parts of a trace must reach the same collector.
                </li>
              </ul>
              <p>
                For both, the id has to go along everywhere. HTTP clients do that by themselves if you let Spring build them. What gets forgotten: messages in Kafka, and work that you hand to another thread. <Link href="/production/lab#c=trace">Follow a booking to its end →</Link>
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "The incident",
      scene: "prod",
      steps: [
        {
          label: "The first move",
          title: "Errors since 20:04",
          state: { story: "undo-first" },
          predict: {
            question: "8% of bookings fail. The log is full of an error that you’ve never seen. What do you do first?",
            options: ["Find out what the error means", "Restart all servers", "Call the developer who wrote it", "Go back to version 41"],
            answer: 3,
            whyTitle: "Go back to version 41. The reason can wait.",
            why: (
              <>
                The errors began two minutes after a release. That’s reason enough. It takes four minutes, and it works before anybody knows why. A restart brings back version 42 with the same mistake in it. And finding the cause takes an hour, in which 50 bookings a minute are lost.
              </>
            ),
            reveal: { story: "undo" },
          },
          fix: (
            <>
              <p>
                <strong>Now:</strong> ask “what was changed?”, and undo the last thing. Before you do, save what you’ll need later: a few logs, one trace, one thread dump.
              </p>
              <p>
                <strong>For good:</strong> keep one list of all changes with their times. Not only releases, but settings and flags as well. <Link href="/production/lab#c=rollback">240 incidents, one first move →</Link>
              </p>
            </>
          ),
        },
        {
          label: "Quick remedies",
          title: "And if nothing was changed?",
          state: { diagram: "menu" },
          body: (
            <>
              <p>
                Then go through a short list. None of these needs the cause, only a look at <strong>who is hit</strong>: all servers or one, all endpoints or one, all customers or those in one city.
              </p>
              <p>
                Engineers like to understand things, and that’s the trap here. The SRE book puts it like this: stop the bleeding, restore the service, and keep the evidence. So take a bad server <strong>out of rotation</strong> instead of restarting it. Customers are fine again, and its full memory is still there to look at.
              </p>
              <p>
                All of this must exist before the evening on which you need it: a switch for bonus points, a page that says “one moment please”, a second zone with enough room. Try it out on a quiet day. <Link href="/production/lab#free&board=drill">Take the pager for five evenings →</Link>
              </p>
            </>
          ),
        },
        {
          label: "Roles",
          title: "Who does what",
          state: { story: "roles" },
          body: (
            <>
              <p>When five people help at once, two of them undo each other’s work, and nobody tells the customers. So an incident has roles:</p>
              <ul>
                <li>
                  The <strong>lead</strong> (incident commander) decides and keeps the overview, and doesn’t type commands.
                </li>
                <li>
                  <strong>Operations</strong> is the only role that changes the system.
                </li>
                <li>
                  <strong>Updates</strong> (communications) tells customers and the rest of the company, at fixed times, even if there’s nothing new.
                </li>
              </ul>
              <p>
                When do you call it an incident? If customers notice it, if you need a second team, or if you haven’t solved it after an hour. Rather too early than too late: it’s easy to call it off. And if you aren’t sure how severe it is, take the higher level.
              </p>
            </>
          ),
        },
        {
          label: "Retry storm",
          title: "The database is healthy again",
          state: { graph: "storm-first" },
          predict: {
            question: "The database hung for one minute, and now it’s perfectly fine. When a booking fails, the app tries again, up to three times. What happens at 20:05?",
            options: ["Nobody can book, and it stays like that", "Everything is back to normal", "It takes a minute until the queue is empty", "Half of the customers can book"],
            answer: 0,
            whyTitle: "It stays down, although nothing is broken any more.",
            why: (
              <>
                800 customers a second send up to four requests each, so 3,200 a second come in. The servers can do 1,000. So everything takes too long, fails, and is tried again. The system now keeps itself down. And if three services in a row do this, 4 × 4 × 4 makes 64 calls out of one.
              </>
            ),
            reveal: { graph: "storm" },
          },
          fix: (
            <>
              <p>
                <strong>Now:</strong> take the load off. Turn nearly all customers away for a moment, let the servers get up, then let people in bit by bit. A restart of everything at once makes it worse, because the caches are empty.
              </p>
              <p>
                <strong>For good:</strong> the next step.
              </p>
            </>
          ),
        },
        {
          label: "Out of the storm",
          title: "Fewer repeats, and an early no",
          state: { graph: "calm" },
          body: (
            <>
              <p>Four rules, and with the first and the last this evening gets better without anybody’s help:</p>
              <ul>
                <li>
                  <strong>A budget for repeats</strong> for the whole app, for example one extra request per ten. “Three tries” per request isn’t a limit when everything fails.
                </li>
                <li>
                  <strong>Growing, random waits</strong> between the tries (backoff with jitter), so that not all come back in the same second.
                </li>
                <li>
                  <strong>Only one layer</strong> tries again, usually the one nearest to the customer.
                </li>
                <li>
                  <strong>Say no early.</strong> If a request can’t be served in time, answer 503 at once. A quick no costs almost nothing. A slow yes that nobody waits for any more costs as much as a real one.
                </li>
              </ul>
              <p>
                The last one is called <Term def="Turning away part of the requests on purpose, so that the others can be served well.">load shedding</Term>. <Link href="/production/lab#c=storm">Get the evening back →</Link>
              </p>
            </>
          ),
        },
        {
          label: "Postmortem",
          title: "What you write down afterwards",
          state: { diagram: "report" },
          body: (
            <>
              <p>
                A <strong>postmortem</strong> has five parts: what customers noticed, a timeline, what made it possible, what went well, and what will be changed. Write one after each outage that customers saw, after any loss of data, and also after a near miss.
              </p>
              <p>
                <strong>Blameless</strong> doesn’t mean soft. It means to ask what in the system made the mistake possible. “Ana sent out a wrong setting” leads to nothing, because the next one will be Ben. “A wrong setting can reach all servers unchecked” leads to two changes. And people who don’t have to be afraid tell you about the next near miss.
              </p>
              <p>
                Two changes with a name and a date are worth more than 14 ideas. The best ones make the mistake impossible, or small. An additional alert only tells you sooner. <Link href="/production/lab#c=again">Write the report →</Link>
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "Releases",
      scene: "prod",
      steps: [
        {
          label: "Rolling update",
          title: "Who stops a bad release?",
          state: { story: "rolling-first" },
          predict: {
            question: "Version 42 starts, and its health check is green. But 3% of the bookings on it fail. What does a normal Kubernetes Deployment do?",
            options: ["It stops and goes back to 41", "It goes on until all twelve servers have version 42", "It stops and waits for you", "It sends fewer requests to version 42"],
            answer: 1,
            whyTitle: "It goes on. “Ready” is all it asks for.",
            why: (
              <>
                The readiness check says that the server can take requests, not that the answers are right. And if a new version never gets ready, the rollout only stands still, and after ten minutes that’s reported. It never goes back by itself. That’s a favourite question, and most people say “it rolls back”.
              </>
            ),
            reveal: { story: "rolling" },
          },
          fix: (
            <>
              <p>
                <strong>Now:</strong> <code>kubectl rollout undo deployment/booking</code>
              </p>
              <p>
                <strong>For good:</strong> let the number that customers feel decide, not the health check. The next step shows how. <Link href="/kubernetes">More about rollouts →</Link>
              </p>
            </>
          ),
        },
        {
          label: "Canary",
          title: "One request in ten first",
          state: { graph: "canary" },
          body: (
            <>
              <p>
                A <strong>canary</strong> is a new version that gets a small part of the real traffic, for a limited time, and is then judged. Three things decide whether it’s worth anything:
              </p>
              <ul>
                <li>
                  <strong>Compare it with the old version, now.</strong> Not with yesterday: on a Friday evening, every version has more errors.
                </li>
                <li>
                  <strong>Wait for enough.</strong> Enough requests, or two unlucky ones decide. And enough time: a memory leak needs an hour to show. AWS waits at least an hour after the first servers.
                </li>
                <li>
                  <strong>Let a machine go back.</strong> It doesn’t go for lunch.
                </li>
              </ul>
              <p>
                If 20% fail on a canary with 5% of the traffic, only 1% of all requests are hurt. <strong>Blue-green</strong> is different: a complete second set of servers, and all traffic moves at once. Going back is quick, but everybody gets the mistake, and for a while you pay for twice the servers. <Link href="/production/lab#c=canary">240 releases, some of them bad →</Link>
              </p>
            </>
          ),
        },
        {
          label: "Feature flags",
          title: "Deployed isn’t released",
          state: { story: "flag" },
          body: (
            <>
              <p>
                <strong>Deploying</strong> brings code to the servers. <strong>Releasing</strong> shows it to customers. With a flag, these are two different moments: the code arrives on Wednesday and sleeps, and on Friday somebody switches it on, for 5% first. Switching it off takes seconds and takes nobody else’s work along.
              </p>
              <p>What people forget:</p>
              <ul>
                <li>
                  Choose <strong>by customer id</strong>, not by chance for each request. Otherwise the seat map changes with every click.
                </li>
                <li>
                  What if the flag service is down? Keep the last known value, and have a safe default.
                </li>
                <li>
                  A flag is a change like any other. It belongs on the list of changes, and it can cause an outage.
                </li>
                <li>
                  Remove it after a week or two. Only a few switches for emergencies may stay.
                </li>
              </ul>
              <p>
                <Link href="/production/lab#c=flag">Friday at six →</Link>
              </p>
            </>
          ),
        },
        {
          label: "No way back",
          title: "The renamed column",
          state: { story: "rename-first" },
          predict: {
            question: "Version 42 renamed the column seat to seat_no. At 20:10 you go back to version 41. What happens?",
            options: ["Every booking fails: 41 looks for the column seat", "All is as before", "Kubernetes undoes the change to the table as well", "Only new bookings from the last minutes are missing"],
            answer: 0,
            whyTitle: "Every booking fails. The table didn’t go back.",
            why: (
              <>
                Undoing a release changes the program, never the data. It’s the most common way to lose the way back. And it breaks earlier than that: during a rolling update, both versions run side by side for minutes, on the same table.
              </>
            ),
            reveal: { story: "rename" },
          },
          fix: (
            <>
              <p>
                <strong>Now:</strong> add the column <code>seat</code> again and copy the values over. Or go forward, with a small repair of 42.
              </p>
              <p>
                <strong>For good:</strong> never change a column and the code that uses it in one step. The next step has the safe order.
              </p>
            </>
          ),
        },
        {
          label: "Expand and contract",
          title: "Three small releases instead of one",
          state: { story: "expand" },
          body: (
            <>
              <p>The rule: the version before must be able to live with the table as it is now. So you go in small steps:</p>
              <ol>
                <li>
                  <strong>Expand.</strong> Add the new column, empty and optional. Version 41 doesn’t notice.
                </li>
                <li>
                  <strong>Move.</strong> The new version writes both, and still reads the old one. Copy the old rows in small batches. Then a release that reads the new one.
                </li>
                <li>
                  <strong>Contract.</strong> When nobody reads or writes the old column any more, and nobody wants to go back, remove it.
                </li>
              </ol>
              <p>
                The same goes for JSON fields, for messages in Kafka and for values in a cache: first all readers learn the new form, and only then may somebody write it. AWS calls the two halves <em>prepare</em> and <em>activate</em>. <Link href="/production/lab#c=schema">Rename the column without a scratch →</Link>
              </p>
            </>
          ),
        },
        {
          label: "DORA",
          title: "Fast or safe? Both",
          state: { diagram: "dora" },
          body: (
            <>
              <p>
                “How do you know that your team releases well?” The usual answer is the metrics from <Term def="DevOps Research and Assessment, a research programme that has asked thousands of teams every year since 2014 how they build and run software. It’s part of Google Cloud.">DORA</Term>. Today there are five: three for how fast changes flow, and two for how often they go wrong.
              </p>
              <p>
                The surprising result: teams that release often don’t have more failures. A release with one change is easy to check, and if it breaks, you know what it was. A release with 60 changes is neither.
              </p>
              <p>So if somebody says “we had an outage, let’s release only once a month”, that makes the next release bigger and the next outage harder to find.</p>
            </>
          ),
        },
      ],
    },
    {
      title: "In the interview",
      scene: "prod",
      steps: [
        {
          label: "How many servers?",
          title: "Room for a crowd, and for a lost zone",
          state: { diagram: "capacity" },
          body: (
            <>
              <p>
                Two lines of arithmetic are enough, and they’re expected in a design round. <Term def="The average number of things in a system is how many arrive per second, times how long each one stays.">Little’s law</Term> says how many requests are in the house at once: 1,000 a second times 0.12 seconds is 120. If a server handles 20 at once, that’s six servers.
              </p>
              <p>
                Six is wrong, of course, because they’d be completely full. Above about 80%, waiting times shoot up. And one zone of three may go down. With twelve servers, eight are left then, at 75%.
              </p>
              <p>
                Notice what the law also says: if Payment gets slow and a booking takes 1.2 seconds, there are 1,200 requests in the house. The traffic is the same, and you need ten times the threads. That’s how a slow neighbour takes you down.
              </p>
              <p>
                For a crowd that comes within a minute, autoscaling is too late. If you know the date, add servers before. If you don’t, have a waiting room ready. <Link href="/system-design">More about scaling →</Link>
              </p>
            </>
          ),
        },
        {
          label: "The incident story",
          title: "“Tell me about a production incident”",
          state: { diagram: "story" },
          body: (
            <>
              <p>This is the most common question of this whole course. Prepare one story of your own, and tell it in two and a half minutes:</p>
              <ol>
                <li>
                  <strong>What broke, for whom.</strong> “For 25 minutes, one customer in twelve couldn’t pay.” A number, not “it was very bad”.
                </li>
                <li>
                  <strong>How you noticed.</strong> If a customer told you, say so. It leads to something you changed.
                </li>
                <li>
                  <strong>How you stopped it.</strong> What did you do first, and why that? It’s fine that you didn’t know the cause yet.
                </li>
                <li>
                  <strong>What the cause was,</strong> and what led you to it.
                </li>
                <li>
                  <strong>What you changed.</strong> In the system, not in people. And how you know that it works.
                </li>
              </ol>
              <p>
                Say what <em>you</em> did, and also where you were wrong. An honest detour is worth more than a perfect story. Then the follow-ups come: “Why did no test catch it?”, “Why did it take you ten minutes to see it?”, “What if it happens in another service?”
              </p>
            </>
          ),
        },
        {
          label: "All together",
          title: "“p99 has tripled since yesterday. Go.”",
          state: { diagram: "worked" },
          body: (
            <>
              <p>The interviewer plays the system, and you ask. They want to hear an order, not a lucky guess:</p>
              <ol>
                <li>
                  <strong>Who is hit?</strong> “Only POST /bookings, on all servers.” So it isn’t one bad server, and not the network.
                </li>
                <li>
                  <strong>What changed?</strong> “No release. A flag went to 100% yesterday at noon.”
                </li>
                <li>
                  <strong>Can I stop it?</strong> Switch the flag off, and look at the graph. If it falls, customers are fine and you have time.
                </li>
                <li>
                  <strong>Where is the time?</strong> One slow trace beside a fast one. The slow one has a gap before the first query.
                </li>
                <li>
                  <strong>Working or waiting?</strong> CPU 12%, and all connections are taken. So waiting. Who holds them? The new code calls another service inside a transaction.
                </li>
                <li>
                  <strong>Prove it.</strong> Move the call out of the transaction, switch the flag on for 5%, and compare.
                </li>
              </ol>
              <p>
                Now fix five weak spots of one service in <Link href="/production/lab#c=ship-it">the readiness review</Link>, and take <Link href="/production/lab#free&board=drill">the pager</Link> for an evening. The <Link href="/production/reference/first-minutes">first five minutes</Link> are on one page.
              </p>
            </>
          ),
        },
      ],
    },
  ],
  lab: {
    blurb:
      "You’re on call for the booking service. Thirteen set-ups with something wrong in them: an average that hides slow customers, an alert that rings for nothing, a release with no way back. Change the real config, and 240 cases run again. Then take the pager for five evenings, where every look and every move costs minutes.",
    items: ["The dashboard is green", "Woken at three for nothing", "Where did three seconds go?", "Repaired, and still down", "One in ten first", "No way back", "Five incidents against the clock"],
  },
  reference,
  quiz,
  footnote:
    "Running it in production, explained visually · Alert rules, roles, postmortems and canaries were read in Google’s SRE book and workbook, the rest in the official documentation of Prometheus, Spring Boot, Kubernetes, OpenTelemetry, Argo Rollouts, DORA, PagerDuty and AWS in December 2026. The cinema, its traffic and its incidents are made up. They run in a small model, not on real servers.",
};
