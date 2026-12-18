import Link from "next/link";
import { Term } from "@/components/content";
import { getTopic } from "@/topics/registry";
import type { TopicContent } from "@/topics/types";
import { quiz, reference } from "./reference";

/*
 * Numbers in the step text are what the diagram shows for each step's state
 * (checked against src/engines/system/scaling.ts). Change a state, re-check the text.
 * Spaces next to inline tags are written as {" "} on purpose (see docs/REDESIGN-PLAN.md).
 */

const base = { cache: true, hitRatio: 0.8 } as const;

export const content: TopicContent = {
  meta: getTopic("system-design")!,
  promise:
    "Why load balancers, caches, replicas, shards and queues exist, which bottleneck each one removes, and what breaks when traffic grows or a server dies. One live diagram, built up step by step.",
  facts: ["20 steps", "Architecture lab", "For backend engineers"],
  parts: [
    {
      title: "Find the bottleneck",
      scene: "system-scaling",
      steps: [
        {
          label: "One server",
          title: "Every request takes a path",
          state: { rps: 100 },
          body: (
            <>
              <p>
                Users send 100 requests a second to one app server, which reads from or writes to one database. Each dot is a request:
                blue for reads, orange for writes.
              </p>
              <p>
                Every component has a{" "}
                <Term def="The most work a component can do per second. Here: about 200 requests a second for an app server, 500 operations for a database.">capacity</Term>.
                This app server handles about 200 requests a second, so it’s half busy, and a typical request takes about 40 ms.
              </p>
            </>
          ),
        },
        {
          label: "Utilisation",
          title: "The knee",
          state: { rps: 170, highlight: "app" },
          body: (
            <>
              <p>
                Traffic grows to 170 a second. The server is now 85% busy, and the slowest requests went from about 80 ms to over
                400 ms. Watch the{" "}
                <Term def="The latency that 99% of requests beat. The slowest 1% take longer. It’s what your unluckiest users feel.">p99</Term>{" "}
                in the bar below.
              </p>
              <p>
                Requests queue for a busy server, and queues grow fast near the limit: at 50% busy a request barely waits; at 90% it
                waits several times its own processing time. That’s why systems are planned to run at 60–70%, not 100%.
              </p>
            </>
          ),
        },
        {
          label: "Utilisation",
          title: "Past 100%, things fail",
          state: { rps: 300, highlight: "app" },
          body: (
            <>
              <p>
                At 300 a second, demand exceeds capacity. The queue grows without limit, requests wait past the one-second timeout,
                and fail (red dots). Most requests are now errors.
              </p>
              <p>Nothing degrades gracefully past 100%. The bottleneck needs more capacity, or less work.</p>
            </>
          ),
        },
        {
          label: "Scaling up",
          title: "A bigger server",
          state: { rps: 300, appSize: "large", highlight: "app" },
          body: (
            <>
              <p>
                <Term def="Making one machine bigger: more CPU, memory or faster disks.">Vertical scaling</Term>: swap in a server
                twice the size. No code changes, and it works: 75% busy, no errors.
              </p>
              <p>
                But capacity gets more expensive per unit (here 2× the capacity costs 2.5× the price), there’s a biggest machine you
                can buy, and it’s still one machine. If it dies, everything is down.
              </p>
            </>
          ),
        },
        {
          label: "Scaling out",
          title: "More servers, and a new bottleneck",
          state: { rps: 600, appServers: 4 },
          body: (
            <>
              <p>
                <Term def="Adding more machines of the same kind and spreading the work across them.">Horizontal scaling</Term>: four
                ordinary servers behind a{" "}
                <Term def="A component that spreads incoming requests across a pool of servers and stops sending to ones that fail health checks.">load balancer</Term>.
                It only works if the servers are <em>stateless</em>: any server can handle any request, because sessions live in a
                shared store.
              </p>
              <p>
                The app tier is fine at 75%. Now look at the database: 132%, and errors are back. Fixing one bottleneck reveals the
                next. That’s the whole job.
              </p>
            </>
          ),
        },
        {
          label: "Caching",
          title: "Skip the database",
          state: { rps: 600, appServers: 4, ...base, highlight: "cache" },
          body: (
            <>
              <p>
                A <Term def="A fast in-memory store of recently used data, checked before the database.">cache</Term> keeps hot data in
                memory. With an 80%{" "}
                <Term def="The share of reads the cache can answer without asking the database.">hit ratio</Term>, eight in ten reads
                are answered in about a millisecond and never reach the database.
              </p>
              <p>
                Database load falls from 132% to 46%, and the errors disappear. A cache is often the single cheapest scaling move,
                as long as the data can be slightly stale.
              </p>
            </>
          ),
        },
        {
          label: "Caching",
          title: "Hit ratio at the top end",
          state: { rps: 1200, appServers: 8, ...base, highlight: "db" },
          predict: {
            question:
              "Traffic doubles to 1,200 a second and the database is at 91%. You raise the cache hit ratio from 80% to 90%. How much do the reads reaching the database drop?",
            options: ["By about 10%", "By about half", "Not at all; only latency improves", "To zero"],
            answer: 1,
            whyTitle: "By half. Watch the database fall to 70%.",
            why: (
              <>
                Only misses reach the database. Going from 80% to 90% hits takes misses from 20% of reads to 10%: half as many. Small
                gains at the top end of the hit ratio are worth a lot.
              </>
            ),
            reveal: { rps: 1200, appServers: 8, cache: true, hitRatio: 0.9, highlight: "db" },
          },
        },
        {
          label: "Replicas",
          title: "Copies for reading",
          state: { rps: 1200, appServers: 8, cache: true, hitRatio: 0.5, replicas: 2, highlight: "db" },
          body: (
            <>
              <p>
                Some reads can’t be cached well: search, feeds, anything personal. At a 50% hit ratio a single database would be at
                156%. <Term def="A copy of the database that applies the primary’s writes and serves reads.">Read replicas</Term> are
                copies that serve reads, while the primary takes every write and streams it to them.
              </p>
              <p>
                Reads now spread over two replicas at 78%. The catch is{" "}
                <Term def="How far a replica is behind the primary. A read from a lagging replica can miss a write that just happened.">replication lag</Term>:
                a read right after a write may not see it yet.
              </p>
            </>
          ),
        },
        {
          label: "Sharding",
          title: "Writes are different",
          state: { rps: 1200, writeRatio: 0.3, appServers: 8, cache: true, hitRatio: 0.9, replicas: 2, highlight: "db" },
          body: (
            <>
              <p>
                Now 30% of requests are writes. Every write must go to the primary, and replicas have to apply it too, so the cache
                and the replicas don’t help. The primary is at 144% and failing.
              </p>
              <p>Caches and replicas scale reads. Nothing so far scales writes.</p>
            </>
          ),
        },
        {
          label: "Sharding",
          title: "Split the data",
          state: { rps: 1200, writeRatio: 0.3, appServers: 8, cache: true, hitRatio: 0.9, shards: 3, highlight: "db" },
          body: (
            <>
              <p>
                <Term def="Splitting one dataset across several databases by key, so each holds and writes only its part.">Sharding</Term>{" "}
                splits the data by a{" "}
                <Term def="The field that decides which shard a row lives on, for example the user ID.">shard key</Term> (say, user
                ID) across three primaries. Each owns a third of the users and takes a third of the writes: 54% each.
              </p>
              <p>
                The price: queries that span shards get hard, and moving data between shards is painful. That’s why sharding usually
                comes last.
              </p>
            </>
          ),
        },
        {
          label: "Async work",
          title: "Slow work in the request",
          state: { rps: 600, appServers: 4, ...base, slowWork: true, highlight: "app" },
          body: (
            <>
              <p>
                Each write now also sends a confirmation email: a 300 ms call to an email service, made inside the request. Every
                write takes over 300 ms more; the typical write went from about 70 ms to almost 400 ms.
              </p>
              <p>The user is waiting for something they don’t need to wait for.</p>
            </>
          ),
        },
        {
          label: "Async work",
          title: "Defer it to a queue",
          state: { rps: 600, appServers: 4, ...base, slowWork: true, queue: true, workers: 7, highlight: "queue" },
          body: (
            <>
              <p>
                Put the email on a{" "}
                <Term def="A buffer of jobs waiting to be processed. Producers add jobs; workers take them off and process them.">queue</Term>{" "}
                and reply straight away. Workers send the emails in the background (green dots). Writes are back to about 70 ms.
              </p>
              <p>
                The queue also absorbs bursts, but it only helps if workers keep up on average. Too few, and the backlog grows and
                emails arrive later and later. Try it in the lab.
              </p>
            </>
          ),
        },
        {
          label: "Summary",
          title: "Spread, skip, split, defer",
          state: { rps: 700, appServers: 6, cache: true, hitRatio: 0.9, replicas: 1, shards: 2, slowWork: true, queue: true, workers: 8 },
          body: (
            <>
              <p>
                Four moves, each aimed at a bottleneck: <strong>spread</strong> requests over more servers; <strong>skip</strong>{" "}
                work with a cache; <strong>split</strong> the data across shards; <strong>defer</strong> slow work to a queue.
              </p>
              <p>
                The method is always the same: measure, find the most loaded component, move work away from it, and repeat. Stop when
                the numbers meet the goal at the lowest cost.
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "When things go wrong",
      scene: "system-scaling",
      steps: [
        {
          label: "Failure",
          title: "A server dies",
          state: { rps: 600, appServers: 4, ...base, highlight: "app" },
          predict: {
            question:
              "Four app servers each run at 75%. One crashes, and the load balancer removes it a few seconds later. What happens next?",
            options: [
              "Nothing much: the other three absorb its traffic",
              "The other three run at 100% and requests keep failing",
              "The load balancer starts a new server automatically",
              "Only the crashed server’s users see errors, then everything recovers",
            ],
            answer: 1,
            whyTitle: "The survivors hit 100%. Watch the errors.",
            why: (
              <>
                Until the health check notices, a quarter of requests go to the dead server and fail. After that, the remaining three
                carry 600 requests a second: exactly their capacity, so queues build and requests time out. Four servers at 75% have
                no room to lose one.
              </>
            ),
            reveal: { rps: 600, appServers: 4, cache: true, hitRatio: 0.8, killApp: 1, highlight: "app" },
          },
        },
        {
          label: "Failure",
          title: "Headroom makes failure boring",
          state: { rps: 600, appServers: 5, ...base, killApp: 1, highlight: "app" },
          body: (
            <>
              <p>
                With five servers at 60%, losing one leaves four at 75%. You see a brief burst of errors before the{" "}
                <Term def="A periodic check the load balancer makes to each server; failing servers stop getting traffic.">health check</Term>{" "}
                removes the dead server, then nothing.
              </p>
              <p>
                That’s <Term def="Enough capacity to carry peak load with one component lost.">N+1</Term> capacity planning: enough
                servers that the load still fits with one gone.
              </p>
            </>
          ),
        },
        {
          label: "Failure",
          title: "A cold cache",
          state: { rps: 600, appServers: 4, ...base, coldCache: true, highlight: "db" },
          body: (
            <>
              <p>
                The cache restarts empty. Every read misses and goes to the database, which jumps past 100% until the cache refills,
                about 15 seconds here. This is a{" "}
                <Term def="Many requests missing the cache at once and overwhelming the database behind it.">cache stampede</Term>.
              </p>
              <p>
                If the system can’t survive without its cache, the cache is a single point of failure. Fixes: warm it before taking
                traffic, collapse duplicate misses into one database query, or give the database enough capacity to ride it out.
              </p>
            </>
          ),
        },
        {
          label: "Failure",
          title: "A hot shard",
          state: { rps: 1200, writeRatio: 0.3, appServers: 8, cache: true, hitRatio: 0.9, shards: 3, hotShard: true, highlight: "db" },
          body: (
            <>
              <p>
                Sharding assumes keys spread evenly. Here one shard owns a very busy range (a celebrity account, a huge customer) and
                gets two thirds of the writes. It’s at 107% and failing while the other two idle at 27%.
              </p>
              <p>
                Choose a shard key with many, evenly used values, and give known{" "}
                <Term def="A single key (user, product, tenant) that gets a large share of all traffic.">hot keys</Term> special
                treatment, such as splitting them further.
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "Design it",
      scene: "system-scaling",
      steps: [
        {
          label: "Design",
          title: "Single points of failure",
          state: { rps: 240, appServers: 2, cache: true, hitRatio: 0.8, highlight: "db" },
          body: (
            <>
              <p>
                A design isn&apos;t finished when it&apos;s fast enough. For every box, ask:{" "}<em>if this one machine dies now, what
                happens?</em>{" "}Here there are two app servers, so losing one is survivable. But there&apos;s one load balancer and one
                database with no replica: either failing takes the whole site down.
              </p>
              <p>
                Those are{" "}
                <Term def="A component whose failure alone stops the system working.">single points of failure</Term>. The usual fixes:
                a standby pair for load balancers and gateways, two or more app servers, and a replica that can be promoted when the
                primary dies.
              </p>
              <p>
                <Link href="/system-design/lab#c=no-spof">Try it: remove every single point of failure in the Architecture Lab →</Link>
              </p>
            </>
          ),
        },
        {
          label: "Design",
          title: "Keep files off your servers",
          state: { rps: 600, appServers: 4, ...base, highlight: "app" },
          body: (
            <>
              <p>
                This diagram only shows page and API requests. In a real product, most requests are often for files: images, video,
                scripts. Serving them from app servers spends capacity on copying bytes.
              </p>
              <p>
                A <Term def="Content delivery network: caches files in data centres close to users.">CDN</Term> caches files near users,
                and <Term def="Cheap, durable storage for files of any size, such as Amazon S3.">object storage</Term> keeps the
                originals. Most file requests never reach your servers, and the ones that do are much faster.
              </p>
              <p>
                <Link href="/system-design/lab#c=images">Try it: serve 3,000 requests a second, mostly images, for under $900 a month →</Link>
              </p>
            </>
          ),
        },
        {
          label: "Design",
          title: "A checklist for any design",
          state: { rps: 700, appServers: 6, cache: true, hitRatio: 0.9, replicas: 1, shards: 2, slowWork: true, queue: true, workers: 8 },
          body: (
            <>
              <ol>
                <li>
                  <strong>Estimate the load:</strong>{" "}requests a second at peak, the share of writes and of files.
                </li>
                <li>
                  <strong>Draw the request path</strong>{" "}for a read, a write and a file.
                </li>
                <li>
                  <strong>Find the busiest component</strong>{" "}and move work away from it: spread, skip, split or defer.
                </li>
                <li>
                  <strong>Remove single points of failure</strong>{" "}on the request path.
                </li>
                <li>
                  <strong>Break each component</strong>{" "}in your head: what happens in the seconds before anything notices?
                </li>
                <li>
                  <strong>Does one action change data in several services?</strong>{" "}Then it needs a saga and an outbox: see{" "}
                  <Link href="/microservices/explain#11">Microservices</Link>.
                </li>
                <li>
                  <strong>Check the cost</strong>{" "}and remove what the numbers don&apos;t need.
                </li>
              </ol>
              <p>
                <Link href="/system-design/lab#t=blank">Build your own from a blank board in the Architecture Lab →</Link>
              </p>
            </>
          ),
        },
      ],
    },
  ],
  lab: {
    blurb: "Build a system from load balancers, services, caches, databases, CDNs and queues. Send traffic through it, break parts of it, and fix what fails.",
    items: ["Ten times the traffic", "Lose a server, keep serving", "Survive a database failure", "Serve the images cheaply", "No single point of failure"],
  },
  reference,
  quiz,
  footnote: "How systems scale, explained visually · The simulator uses a simplified queueing model with round numbers: it teaches the shape of scaling, not benchmarks.",
};
