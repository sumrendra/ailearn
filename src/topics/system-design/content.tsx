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
    "Why load balancers, caches, replicas, shards and queues exist, which bottleneck each one removes, and what breaks when traffic grows, a server dies or a whole zone goes dark. Then you use it all to design real systems.",
  facts: ["32 steps", "Architecture Lab with 16 challenges", "For backend engineers"],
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
      title: "The front door",
      scene: "system-edge",
      steps: [
        {
          label: "Load balancers",
          title: "One address, many servers",
          state: {
            rps: 60,
            table: {
              head: ["", "Layer 4 (TCP)", "Layer 7 (HTTP)"],
              rows: [
                ["It sees", "addresses and ports", "the URL, headers and cookies"],
                ["It can", "pass on any kind of traffic, fast", "route /api and /images differently, end TLS"],
                ["Pick it for", "databases, games, huge volumes", "web pages and APIs (the usual choice)"],
              ],
            },
          },
          body: (
            <>
              <p>
                DNS turns your domain name into the load balancer’s address. Servers can then come and go without any user noticing,
                because nobody outside knows their addresses.
              </p>
              <p>
                Load balancers come in two kinds. <strong>Layer 4</strong> forwards connections without looking inside.{" "}
                <strong>Layer 7</strong> reads each HTTP request, so it can route by path, retry and check a health page.
              </p>
            </>
          ),
        },
        {
          label: "Load balancers",
          title: "Who gets the next request?",
          state: { rps: 80 },
          predict: {
            question:
              "Four servers, 80 requests a second, and the load balancer takes turns (round robin). One server becomes ten times slower, but still answers its health check. What happens?",
            options: [
              "The load balancer sends it fewer requests",
              "About a quarter of all requests fail",
              "Only p99 gets worse",
              "The other three servers get overloaded",
            ],
            answer: 1,
            whyTitle: "A quarter fail, while three servers sit almost idle.",
            why: (
              <>
                Round robin counts turns, not work. The slow server still gets 20 requests a second and finishes 5, so its queue grows
                past the timeout.
              </>
            ),
            reveal: { rps: 80, slow: 2 },
          },
          fix: (
            <>
              <p>
                <strong>Switch to least connections</strong> (AWS calls it “least outstanding requests”): the next request goes to the
                server with the fewest in flight. The slow server stays full, so it gets 5% of the requests instead of 25%, and 98%
                succeed.
              </p>
              <p>
                <strong>Watch out:</strong> a server that fails instantly always looks the least busy. Let health checks catch that one.{" "}
                <Link href="/system-design/lab#c=one-slow">Try it in the lab →</Link>
              </p>
            </>
          ),
        },
        {
          label: "Health checks",
          title: "How long is a dead server missed?",
          state: { rps: 80, kill: 2, checkS: 5, checks: 2 },
          body: (
            <>
              <p>
                Server 3 crashes at 5 s. The load balancer asks each server “are you healthy?” every 5 s and removes one after 2 failed
                answers. Until then, a quarter of requests go to a dead machine.
              </p>
              <p>
                Detection time is roughly{" "}<strong>interval × failures needed</strong>. AWS’s default is every 30 s and 2 failures: up to a
                minute of errors.
              </p>
            </>
          ),
          fix: (
            <>
              <p>
                <strong>Now:</strong> check more often (every 5–10 s) and let the load balancer retry a failed GET on another server.
              </p>
              <p>
                <strong>Keep the check shallow.</strong> If it also tests the database, one slow database makes every server look dead.
              </p>
              <p>
                <strong>Planned shutdowns</strong> need no errors at all: stop sending new requests, let the running ones finish (
                <Term def="Letting a server finish the requests it already has before it stops. AWS calls the wait the deregistration delay: 300 s by default.">draining</Term>
                ), then stop the server.
              </p>
            </>
          ),
        },
        {
          label: "Rate limiting",
          title: "One noisy client",
          state: { rps: 80, noisy: 300, limit: 20, burst: 40 },
          body: (
            <>
              <p>
                One client’s broken script sends 300 requests a second. The servers can do 200 in total, so without a limit 95% of{" "}
                <em>everyone’s</em>{" "}requests would fail.
              </p>
              <p>
                A <Term def="A bucket that refills at a fixed rate. Each request takes one token; with no token left, the request is refused. The bucket’s size is the burst it allows.">token bucket</Term>{" "}
                per client stops it: 20 tokens a second, 40 at most. The first burst gets through, then the bucket is empty and the rest
                get a fast <code>429 Too Many Requests</code>. Customers notice nothing.
              </p>
              <p>
                Count per API key or user, not for the whole site: one shared limit would turn away your customers too.{" "}
                <Link href="/system-design/lab#c=noisy">Try it in the lab →</Link>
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
              <p>If the system can’t survive without its cache, the cache is a single point of failure.</p>
            </>
          ),
          fix: (
            <>
              <p>
                <strong>Now:</strong> let only part of the traffic in until the cache is warm.
              </p>
              <p>
                <strong>For good:</strong> collapse duplicate misses into one database query, fill the cache before a server takes traffic,
                spread expiry times, and run the cache as a pair so that it never restarts empty.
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
            </>
          ),
          fix: (
            <>
              <p>
                <strong>Now:</strong> cache the{" "}
                <Term def="A single key (user, product, tenant) that gets a large share of all traffic.">hot key</Term>, or move it to a shard
                of its own.
              </p>
              <p>
                <strong>For good:</strong> choose a shard key with many, evenly used values. If one key is still too hot for writes, split it
                (<code>user42#0</code> … <code>user42#9</code>) and add the parts up when reading.
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "Copies and splits",
      scene: "system-data",
      steps: [
        {
          label: "Replication lag",
          title: "You posted it. Where is it?",
          state: { mode: "lag", readFrom: "replica" },
          body: (
            <>
              <p>
                Replicas copy the primary’s writes a moment later. You post a comment, the page reloads at once, and the read goes to a
                replica that doesn’t have it yet. To you, the comment is gone, so you post it again.
              </p>
            </>
          ),
          fix: (
            <>
              <p>
                <strong>Read your own writes:</strong> for a few seconds after someone writes, send <em>that user’s</em> reads to the
                primary. Everyone else keeps using the replicas.
              </p>
              <p>
                <strong>Or</strong> remember the position of the write (its log position) and only use a replica that has passed it.{" "}
                <Link href="/system-design/lab#c=missing-comment">Try it in the lab →</Link>
              </p>
            </>
          ),
        },
        {
          label: "Quorums",
          title: "Ask more than one copy",
          state: { mode: "quorum", w: 2, r: 2, cut: true },
          body: (
            <>
              <p>
                Some databases (Cassandra, DynamoDB’s design) have no single primary. Every value has N copies; a write waits for W of
                them and a read asks R. Here copy C missed the write, but the read still finds it.
              </p>
              <p>
                <strong>If W + R is more than N, every read meets the latest write.</strong> With N = 3, that’s 2 + 2. With 1 + 1 it’s
                faster, and sometimes old.
              </p>
              <p>
                When copies can’t reach each other, you must choose: refuse the request (consistent) or answer with what you have
                (available). That choice is the{" "}
                <Term def="During a network partition, a system can stay consistent or stay available, not both. PACELC adds: else (no partition), it still trades latency against consistency.">CAP theorem</Term>.
                Money picks the first, a like counter the second.
              </p>
            </>
          ),
        },
        {
          label: "Resharding",
          title: "Add a shard without moving everything",
          state: { mode: "keys", method: "ring" },
          predict: {
            question: "Three shards, and the shard is hash(user ID) % 3. You add a fourth, so it becomes % 4. How many keys have to move?",
            options: ["About a quarter", "About half", "About three quarters", "None"],
            answer: 2,
            whyTitle: "About three quarters. Watch the keys.",
            why: (
              <>
                The divisor is part of every key’s answer. Change it and most answers change, even between the old shards. For a cache,
                that means most reads suddenly miss.
              </>
            ),
            reveal: { mode: "keys", method: "mod" },
          },
          fix: (
            <>
              <p>
                <strong><Term def="Servers and keys are both hashed onto a circle. A key belongs to the next server clockwise, so adding a server only takes over the stretch just before it.">Consistent hashing</Term>:</strong>{" "}
                only the keys the new shard takes over move, about 1 in 4. That’s what this diagram showed before you answered.
              </p>
              <p>
                <strong>Or use many fixed slots:</strong> Redis Cluster has 16,384, and adding a node moves whole slots to it. The key’s slot
                never changes. <Link href="/system-design/lab#c=add-shard">Add a shard to a live system →</Link>
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "Zones and regions",
      scene: "system-zones",
      steps: [
        {
          label: "Cloud layout",
          title: "Where it all runs",
          state: { layout: true, zones: 2, perZone: 2, rps: 400 },
          body: (
            <>
              <p>
                A cloud <strong>region</strong> is a city-sized area. Inside it are <strong>zones</strong>: separate buildings with their
                own power and network, close enough to copy data on every write.
              </p>
              <p>
                Inside your private network (VPC), each <strong>subnet</strong> lives in one zone. Only the load balancer sits in a public
                subnet. Servers and databases stay private.
              </p>
              <p>
                None of this is clicked together by hand. It’s written as code (Terraform, CloudFormation), reviewed, and applied the same
                way to test and production.{" "}
                <Link href="/system-design/reference/cloud">How provisioning works →</Link>
              </p>
            </>
          ),
        },
        {
          label: "Zone failure",
          title: "A zone goes dark",
          state: { zones: 2, perZone: 3, rps: 840, target: 0.7 },
          predict: {
            question:
              "Six servers in two zones run at a comfortable 70%, with autoscaling on. Zone A loses power. What happens in zone B?",
            options: [
              "It carries on: the load balancer moves the traffic",
              "It gets 140% of what it can do until new servers start",
              "Nothing works until zone A is back",
              "Only logged-in users are affected",
            ],
            answer: 1,
            whyTitle: "140%, for about three minutes.",
            why: (
              <>
                Three servers now get the traffic of six. Autoscaling needs a minute to notice and two to start servers. Writes also fail
                for the first minute, while the standby database takes over.
              </>
            ),
            reveal: { zones: 2, perZone: 3, rps: 840, target: 0.7, event: "zone" },
          },
        },
        {
          label: "Zone failure",
          title: "Room to lose a zone",
          state: { zones: 3, perZone: 3, rps: 840, event: "zone" },
          body: (
            <>
              <p>
                Same traffic, nine servers in three zones. When zone A goes, the other six run at 70%. Only writes fail, for about a minute,
                while the standby database is promoted.
              </p>
              <p>
                <strong>The survivors must already be able to carry the peak.</strong> With two zones that means twice the servers you need.
                With three it’s 50% extra, which is why three zones are the usual choice.
              </p>
              <p>
                <Link href="/system-design/lab#c=lose-zone">Make a design survive it →</Link>
              </p>
            </>
          ),
        },
        {
          label: "Autoscaling",
          title: "New servers are always late",
          state: { zones: 3, perZone: 1, rps: 400, target: 0.7, event: "rush" },
          body: (
            <>
              <p>
                At 2 min traffic triples within 90 seconds. Autoscaling aims for 70% busy, but the metric takes a minute to show it and a
                new server takes two more to start. Follow the black capacity line: it rises after the traffic does.
              </p>
            </>
          ),
          fix: (
            <>
              <p>
                <strong>A rush you can predict:</strong> add the servers before it, on a schedule.
              </p>
              <p>
                <strong>One you can’t:</strong> keep more room (aim for 50–60% busy), scale on requests per server rather than CPU, and make
                servers start faster.
              </p>
              <p>
                <strong>While you wait for servers:</strong> a queue for the writes, and a rate limit so that some requests succeed instead of
                all failing. <Link href="/system-design/lab#c=morning-rush">Try it in the lab →</Link>
              </p>
            </>
          ),
        },
        {
          label: "Regions",
          title: "A second region",
          state: { view: "two-regions", perZone: 6, rps: 800, event: "region", standby: "warm" },
          body: (
            <>
              <p>
                Whole regions fail rarely, but they do. Here region 2 is a <strong>warm standby</strong>: one server and a copy of the
                database. Someone has to decide, promote the copy, point DNS at it and add servers: about four minutes of errors, and the
                last two seconds of writes are gone.
              </p>
              <p>
                Those two numbers have names: <Term def="Recovery time objective: how long you may be down.">RTO</Term>, how long you may be
                down, and <Term def="Recovery point objective: how much recent data you may lose, measured in time.">RPO</Term>, how much data
                you may lose. Ask for both before you design.
              </p>
              <p>
                Running both regions at full size (active-active) cuts it to about a minute, for half the users. You pay for everything twice,
                and two regions writing the same row is a hard problem.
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
    blurb: "Build a system from load balancers, services, caches, databases, CDNs and queues. Send traffic through it, take out a server or a whole zone, and fix what fails. The lab says what’s wrong and why.",
    items: ["Ten times the traffic", "One slow server", "Lose a whole zone", "Add a shard to a live system", "The morning rush", "Design: a news feed"],
  },
  reference,
  quiz,
  footnote: "How systems scale, explained visually · The simulator uses a simplified queueing model with round numbers: it teaches the shape of scaling, not benchmarks.",
};
