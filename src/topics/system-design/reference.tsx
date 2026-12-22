import Link from "next/link";
import { Callout, Prose } from "@/components/content";
import type { QuizQuestion, RefSection } from "../types";
import { availability, cases, cloud, consistency, drill, method, rateLimits } from "./interview";

export const reference: RefSection[] = [
  drill,
  method,
  cases,
  {
    id: "numbers",
    title: "Numbers worth knowing",
    description:
      "Latency orders of magnitude from RAM to cross-continent round trips, plus back-of-the-envelope QPS, peak, and annual storage estimation.",
    body: (
      <Prose>
        <p>
          You don&apos;t need exact benchmarks to spot a bottleneck. Knowing rough orders of magnitude tells you whether
          a design hits a wall by 2× or by 1,000×.
        </p>
        <h4>Latency orders of magnitude</h4>
        <table>
          <thead>
            <tr>
              <th>Operation</th>
              <th>Order of magnitude</th>
              <th>Why it matters</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Main memory (RAM) read</td>
              <td>~100 ns (0.0001 ms)</td>
              <td>Why in-process caches are nearly free</td>
            </tr>
            <tr>
              <td>Local NVMe SSD read (4 KB)</td>
              <td>~20–100 µs (0.02–0.1 ms)</td>
              <td>Hundreds of times slower than RAM; still fast</td>
            </tr>
            <tr>
              <td>Same-datacenter round trip</td>
              <td>~0.5 ms</td>
              <td>Typical Redis or service-to-service hop</td>
            </tr>
            <tr>
              <td>Cross-continent round trip</td>
              <td>~50–150 ms</td>
              <td>Set by light in fibre; forces edge caching or replicas</td>
            </tr>
          </tbody>
        </table>
        <Callout kind="note" title="Orders of magnitude, not benchmarks">
          <p>
            Treat these as powers-of-10 guides, not hardware specs. Real request times also include serialisation, TLS,
            query planning, and queueing—always measure your own workload.
          </p>
        </Callout>
        <h4>Back-of-the-envelope capacity</h4>
        <ul>
          <li>
            <strong>Requests per second:</strong>{" "}divide daily requests by 86,400 (or ~100,000 for quick mental
            maths).
          </li>
          <li>
            <strong>Peak factor:</strong>{" "}multiply average load by 2–5× for daily peaks, or 5–10× for sharp bursts,
            then leave headroom.
          </li>
          <li>
            <strong>Annual storage:</strong>{" "}writes/day × average record size × 365 (plus space for indexes and
            replicas).
          </li>
        </ul>
        <p>
          <strong>Worked example:</strong>{" "}100M reads/day and 1M writes/day at 1 KB per record. Reads average 100M ÷
          86,400 ≈ 1,160 req/s (~3,500 req/s at a 3× peak); writes average ~12 req/s (~35 req/s peak). Raw storage grows
          by 1M × 1 KB × 365 ≈ 365 GB/year (~1–2 TB with indexes and three copies). The design follows straight from
          the maths: cache the reads, and one well-sized database handles the writes without sharding.
        </p>
      </Prose>
    ),
  },
  {
    id: "building-blocks",
    title: "Building blocks",
    description:
      "The components every web system is built from: what each one does, when to add it, and the failure it brings with it.",
    body: (
      <Prose>
        <p>
          Almost every web architecture is assembled from the same ten parts. The skill is knowing which bottleneck or
          failure each one removes, and what new problem it adds. All of them are in the{" "}
          <Link href="/system-design/lab">Architecture Lab</Link>.
        </p>
        <table>
          <thead>
            <tr>
              <th>Component</th>
              <th>What it does</th>
              <th>Add it when</th>
              <th>Watch out for</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>CDN</td>
              <td>Caches static files (images, video, scripts) in data centres near users</td>
              <td>Files are a large share of traffic or users are far away</td>
              <td>Stale files after a deploy: version file names or purge</td>
            </tr>
            <tr>
              <td>API gateway</td>
              <td>One front door: authentication, routing, rate limiting</td>
              <td>Several services, public APIs, or abusive clients</td>
              <td>Another hop and another single point of failure</td>
            </tr>
            <tr>
              <td>Load balancer</td>
              <td>Spreads requests over healthy servers; health checks remove dead ones</td>
              <td>You run more than one app server</td>
              <td>It sits in front of everything: run a standby pair</td>
            </tr>
            <tr>
              <td>App servers (service)</td>
              <td>Run your code; keep no state between requests</td>
              <td>Always. Add more when CPU is the bottleneck</td>
              <td>Session state on one server breaks when it dies</td>
            </tr>
            <tr>
              <td>Cache</td>
              <td>In-memory copies of hot data; a hit skips the database</td>
              <td>Reads dominate and the same data is read often</td>
              <td>Stale data, and a stampede when it restarts empty</td>
            </tr>
            <tr>
              <td>Database primary</td>
              <td>The source of truth; every write lands here</td>
              <td>Always (or a managed equivalent)</td>
              <td>Writes can&apos;t be spread without sharding</td>
            </tr>
            <tr>
              <td>Read replica</td>
              <td>A copy that serves reads and can be promoted if the primary dies</td>
              <td>Reads outgrow one machine, or you need failover</td>
              <td>Replication lag: a replica may be a little behind</td>
            </tr>
            <tr>
              <td>Shards</td>
              <td>Split the data so each primary owns part of it</td>
              <td>Writes outgrow one primary</td>
              <td>Hot keys, cross-shard queries, resharding</td>
            </tr>
            <tr>
              <td>Object storage</td>
              <td>Cheap, durable storage for files of any size</td>
              <td>Users upload files, or you serve media</td>
              <td>Slower than a disk: put a CDN in front</td>
            </tr>
            <tr>
              <td>Queue + workers</td>
              <td>Hold slow jobs so they run outside the request</td>
              <td>Emails, image processing, anything the user needn&apos;t wait for</td>
              <td>Workers must keep up, and jobs must be safe to retry</td>
            </tr>
          </tbody>
        </table>
        <h4>Single points of failure</h4>
        <p>
          A component is a single point of failure when the system stops working if that one machine dies. For each
          box in a design, ask: <em>if this disappears now, what happens?</em>{" "}The usual answers are a standby pair
          (load balancers, gateways, queues), two or more instances (app servers), and a replica that can be promoted
          (databases).
        </p>
        <Callout kind="note" title="The lab's numbers">
          <p>
            In the lab, a small app server handles 200 requests a second, a database node 500 operations, a worker 25
            jobs. Real capacity depends entirely on your code and queries: these are round numbers chosen to show the
            shape of scaling.
          </p>
        </Callout>
      </Prose>
    ),
  },
  {
    id: "caching",
    title: "Caching patterns",
    description:
      "Compare cache-aside, read-through, write-through, and write-behind, cache layers, TTL invalidation, and stampede prevention.",
    body: (
      <Prose>
        <p>
          A cache trades cheap memory for fewer database trips. Its leverage comes from misses, not hits: raising{" "}
          <strong>hit ratio</strong>{" "}from 80% to 95% cuts misses from 20% to 5%—a{" "}<strong>4× drop</strong>{" "}in
          database read load.
        </p>
        <h4>Where to cache</h4>
        <table>
          <thead>
            <tr>
              <th>Layer</th>
              <th>Holds</th>
              <th>Tradeoff</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Browser</td>
              <td>Static assets, private GETs</td>
              <td>Zero network hop; hard to revoke early without versioned URLs</td>
            </tr>
            <tr>
              <td>CDN (edge)</td>
              <td>Assets and short-TTL public APIs</td>
              <td>Absorbs global spikes near users; poor fit for per-user state</td>
            </tr>
            <tr>
              <td>App / distributed</td>
              <td>Hot queries, sessions in RAM or Redis</td>
              <td>In-process (ns) or shared Redis (~0.5 ms); must track DB changes</td>
            </tr>
            <tr>
              <td>Database buffer pool</td>
              <td>Hot index and table pages in RAM</td>
              <td>Automatic; queries still pay DB CPU and connection cost</td>
            </tr>
          </tbody>
        </table>
        <h4>Read and write patterns</h4>
        <table>
          <thead>
            <tr>
              <th>Pattern</th>
              <th>How it works</th>
              <th>Tradeoff</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Cache-aside</td>
              <td>App checks cache; on miss, reads DB and populates cache</td>
              <td>Caches only read keys; survives cache loss; stale until expired or deleted</td>
            </tr>
            <tr>
              <td>Read-through</td>
              <td>Cache itself loads from DB on a miss</td>
              <td>Simpler app code; same cold-start and staleness limits</td>
            </tr>
            <tr>
              <td>Write-through</td>
              <td>Writes update cache and DB synchronously</td>
              <td>Cache stays fresh; slower writes and caches unread keys</td>
            </tr>
            <tr>
              <td>Write-behind</td>
              <td>Writes hit cache first, flush to DB async</td>
              <td>Fastest writes and absorbs bursts; cache crash can lose unflushed writes</td>
            </tr>
          </tbody>
        </table>
        <h4>Invalidation and stampedes</h4>
        <p>
          Manage freshness with a{" "}<strong>TTL</strong>{" "}(bounded staleness) or{" "}
          <strong>explicit invalidation</strong>{" "}(delete the key on write). Both break down during a{" "}
          <strong>cache stampede</strong>: a hot key expires, or the cache starts cold, and thousands of concurrent
          misses hit the database together.
        </p>
        <ul>
          <li>
            <strong>Request coalescing:</strong>{" "}let one request fetch a missing key while concurrent callers wait for
            its result (single-flight).
          </li>
          <li>
            <strong>Jittered TTLs:</strong>{" "}add random spread to expiry times so keys written together don&apos;t
            expire together.
          </li>
          <li>
            <strong>Cache warming:</strong>{" "}pre-populate hot keys before taking traffic, or refresh slightly before
            expiry.
          </li>
        </ul>
      </Prose>
    ),
  },
  {
    id: "load-balancing",
    title: "Load balancing",
    description:
      "L4 vs L7 load balancers, routing algorithms, health check timing, stateless servers vs sticky sessions, and N+1 headroom.",
    body: (
      <Prose>
        <p>
          A load balancer distributes requests across a server pool so adding machines raises capacity—and losing one
          doesn&apos;t drop the site.
        </p>
        <h4>L4 vs L7</h4>
        <table>
          <thead>
            <tr>
              <th>Layer</th>
              <th>Inspects</th>
              <th>Strengths and limits</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>L4 (transport)</td>
              <td>IP address and TCP/UDP port</td>
              <td>Lowest overhead, protocol-agnostic; cannot route by URL path or headers</td>
            </tr>
            <tr>
              <td>L7 (application)</td>
              <td>HTTP path, headers, cookies, TLS</td>
              <td>Routes by endpoint, terminates TLS, checks HTTP health; higher CPU cost</td>
            </tr>
          </tbody>
        </table>
        <h4>Routing algorithms</h4>
        <table>
          <thead>
            <tr>
              <th>Algorithm</th>
              <th>Picks</th>
              <th>Best when</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Round robin</td>
              <td>Next healthy server in rotation</td>
              <td>Servers match in size and requests cost roughly the same</td>
            </tr>
            <tr>
              <td>Least connections</td>
              <td>Server with fewest active requests</td>
              <td>Request costs vary or connections stay open</td>
            </tr>
            <tr>
              <td>Consistent hashing</td>
              <td>Server mapped from a key</td>
              <td>Per-node caches need key affinity; resizing moves only ~1/N keys</td>
            </tr>
          </tbody>
        </table>
        <h4>Health checks, state, and N+1 capacity</h4>
        <ul>
          <li>
            <strong>Health checks:</strong>{" "}periodic probes remove crashed servers after repeated failures. Shorter
            intervals catch crashes sooner, while tight timeouts risk ejecting slow-but-healthy nodes under load.
          </li>
          <li>
            <strong>Stateless vs sticky sessions:</strong>{" "}keep app servers{" "}<strong>stateless</strong>{" "}by storing
            sessions in Redis, a database, or signed tokens so any node serves any request.{" "}
            <strong>Sticky sessions</strong>{" "}pin users to one server, causing uneven load and lost state on crashes.
          </li>
          <li>
            <strong>N+1 capacity:</strong>{" "}running N servers near 100% utilisation leaves no headroom. Provision
            enough servers that losing one leaves the remaining N − 1 below saturation and the latency knee.
          </li>
        </ul>
      </Prose>
    ),
  },
  rateLimits,
  {
    id: "databases",
    title: "Scaling databases",
    description:
      "Read replicas and replication lag, range vs hash vs directory sharding, shard keys, hot keys, resharding, and SQL vs NoSQL tradeoffs.",
    body: (
      <Prose>
        <p>
          Caches shield the database, yet growing traffic eventually saturates it. Reads and writes scale differently.
        </p>
        <h4>Read replicas</h4>
        <p>
          A{" "}<strong>primary</strong>{" "}handles all writes and streams changes to{" "}<strong>read replicas</strong>.
          Replicas scale reads, not writes: every replica still applies every write. Under load,{" "}
          <strong>replication lag</strong>{" "}grows, so a write followed by a replica read can look stale unless recent
          reads route to the primary.
        </p>
        <h4>Sharding (scaling writes)</h4>
        <p>
          <strong>Sharding</strong>{" "}splits data across independent primaries to scale writes and storage. Because
          cross-shard joins and transactions become costly, scale vertically, tune indexes, and cache before sharding.
        </p>
        <table>
          <thead>
            <tr>
              <th>Strategy</th>
              <th>How keys map</th>
              <th>Tradeoff</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Hash</td>
              <td>
                <code>hash(key) % N</code>{" "}or consistent ring
              </td>
              <td>Even writes; breaks range scans; modulo forces big moves when N changes</td>
            </tr>
            <tr>
              <td>Range</td>
              <td>Contiguous key or time ranges</td>
              <td>Fast range queries and easy new shards; sequential keys create hot shards</td>
            </tr>
            <tr>
              <td>Directory</td>
              <td>Lookup service maps key to shard</td>
              <td>Flexible per-tenant placement; adds a lookup hop and critical dependency</td>
            </tr>
          </tbody>
        </table>
        <ul>
          <li>
            <strong>Shard key:</strong>{" "}pick a high-cardinality field matching main queries (<code>user_id</code>,{" "}
            <code>tenant_id</code>) so single lookups hit one shard.
          </li>
          <li>
            <strong>Hot keys:</strong>{" "}one viral user or huge tenant saturates its shard. Cache hot reads, salt hot
            write keys, or isolate large tenants.
          </li>
          <li>
            <strong>Resharding:</strong>{" "}moving live data needs dual-writes and backfill; creating extra logical
            shards up front eases later splits.
          </li>
        </ul>
        <h4>SQL vs NoSQL</h4>
        <p>
          Most apps fit relational SQL with good indexes and replicas; pick NoSQL when access patterns or write scale
          demand it.
        </p>
        <table>
          <thead>
            <tr>
              <th>Family</th>
              <th>Use when</th>
              <th>Watch out for</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>SQL (Postgres, MySQL)</td>
              <td>Relational data, joins, ACID transactions, varied queries</td>
              <td>Write scaling beyond one box needs sharding or distributed SQL</td>
            </tr>
            <tr>
              <td>Key-value / wide-column</td>
              <td>Predictable key lookups and massive sustained writes</td>
              <td>No ad-hoc joins; schema follows fixed access paths</td>
            </tr>
            <tr>
              <td>Document</td>
              <td>Self-contained nested records with flexible schemas</td>
              <td>Cross-document joins and multi-record transactions scale poorly</td>
            </tr>
          </tbody>
        </table>
      </Prose>
    ),
  },
  consistency,
  {
    id: "async",
    title: "Queues and async work",
    description:
      "When to move slow work off the request path, at-least-once delivery and idempotency, backpressure, dead-letter queues, and queues vs logs.",
    body: (
      <Prose>
        <p>
          Slow tasks in the request path—sending email, resizing images, calling third-party APIs—inflate p99 latency and
          tie up app threads. Enqueue them onto a{" "}<strong>queue</strong>{" "}so requests return fast while{" "}
          <strong>workers</strong>{" "}finish the work asynchronously.
        </p>
        <Callout kind="insight" title="When to keep work synchronous">
          <p>
            Only defer work the caller does not need right now. Auth checks, payment capture, and data needed on the
            immediate response belong in the request path.
          </p>
        </Callout>
        <h4>Reliability and flow control</h4>
        <ul>
          <li>
            <strong>At-least-once delivery:</strong>{" "}if a worker crashes before acknowledging a job, the queue
            redelivers it. Make handlers{" "}<strong>idempotent</strong>{" "}(using an idempotency key or unique database
            constraint) so running a job twice produces the same state as once.
          </li>
          <li>
            <strong>Backpressure:</strong>{" "}queues buffer brief bursts, not sustained overload. When arrivals exceed
            worker capacity, backlog and delay grow without bound—scale workers, throttle producers, or shed load with{" "}
            <code>429</code>/<code>503</code>.
          </li>
          <li>
            <strong>Dead-letter queues (DLQ):</strong>{" "}move jobs that fail after N retries to a DLQ so one poison
            message cannot stall healthy work.
          </li>
        </ul>
        <h4>Queue vs append-only log</h4>
        <table>
          <thead>
            <tr>
              <th></th>
              <th>Work queue (SQS, RabbitMQ, Redis)</th>
              <th>
                Event log (<Link href="/kafka">Kafka</Link>)
              </th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>After reading</td>
              <td>Message is deleted once acknowledged</td>
              <td>Events remain until retention expires</td>
            </tr>
            <tr>
              <td>Consumers</td>
              <td>Competing workers share one pool</td>
              <td>Independent consumer groups read the full stream</td>
            </tr>
            <tr>
              <td>Best for</td>
              <td>Background jobs, per-message retries, delays</td>
              <td>Multi-service event fan-out, audit logs, replay</td>
            </tr>
          </tbody>
        </table>
      </Prose>
    ),
  },
  cloud,
  availability,
  {
    id: "glossary",
    title: "Glossary",
    description:
      "Concise definitions of core system scaling terms: p50/p99, utilisation, bottleneck, load balancer, hit ratio, replicas, shards, queues, and N+1.",
    body: (
      <Prose>
        <dl>
          <dt>p50 / p99</dt>
          <dd>Median latency (half of requests are faster) and 99th-percentile tail latency (1% are slower).</dd>
          <dt>Throughput</dt>
          <dd>Work completed per unit time, measured in requests or operations per second.</dd>
          <dt>Utilisation</dt>
          <dd>
            Ratio of load to capacity (<code>load ÷ capacity</code>); latency climbs steeply near 1.0.
          </dd>
          <dt>Bottleneck</dt>
          <dd>The most loaded component in the request path; it caps throughput and drives latency.</dd>
          <dt>Horizontal / vertical scaling</dt>
          <dd>Adding more machines versus upgrading one machine with faster CPU, RAM, or disk.</dd>
          <dt>Load balancer</dt>
          <dd>Proxy that distributes traffic across healthy backend servers.</dd>
          <dt>Cache hit ratio</dt>
          <dd>Fraction of reads served from cache without touching the database.</dd>
          <dt>Replica</dt>
          <dd>Read-only copy of a primary database that applies its writes and offloads read queries.</dd>
          <dt>Replication lag</dt>
          <dd>Delay before a primary&apos;s write appears on a replica, risking stale post-write reads.</dd>
          <dt>Shard</dt>
          <dd>Independent database partition owning part of the key space, with its own primary to scale writes.</dd>
          <dt>Shard key</dt>
          <dd>Field used to route each record to a shard; governs balance and query locality.</dd>
          <dt>Hot key</dt>
          <dd>Single key getting disproportionate traffic, overloading the shard or cache node that owns it.</dd>
          <dt>Queue</dt>
          <dd>Buffer holding deferred jobs between request handlers and background workers.</dd>
          <dt>Worker</dt>
          <dd>Background process pulling jobs from a queue to keep slow work off the request path.</dd>
          <dt>Backpressure</dt>
          <dd>Pushing overload upstream—by throttling or rejecting callers—when queues or workers saturate.</dd>
          <dt>Idempotency</dt>
          <dd>Property that repeating an operation yields the same final state as running it once.</dd>
          <dt>N+1 capacity</dt>
          <dd>Running enough servers that losing one machine leaves survivors below peak saturation.</dd>
          <dt>Availability zone</dt>
          <dd>One or more data centres with their own power and network. A region has several, close enough to copy data on every write.</dd>
          <dt>Region</dt>
          <dd>A geographic area with several availability zones.</dd>
          <dt>VPC and subnet</dt>
          <dd>Your private network in a region, and a range of addresses in it that belongs to one zone.</dd>
          <dt>Infrastructure as code</dt>
          <dd>Servers, networks and databases described in files that are reviewed and applied by a tool such as Terraform.</dd>
          <dt>Autoscaling</dt>
          <dd>Adding and removing servers to keep them near a target load. Always a minute or more late.</dd>
          <dt>Draining</dt>
          <dd>Sending a server no new requests and letting the running ones finish before it stops.</dd>
          <dt>Token bucket</dt>
          <dd>A rate limit where requests spend tokens that refill at a steady rate, up to a maximum burst.</dd>
          <dt>Quorum</dt>
          <dd>Enough copies that any two groups share at least one: with 3 copies, 2 for writing and 2 for reading.</dd>
          <dt>CAP theorem</dt>
          <dd>When copies can&apos;t reach each other, a request must either be refused or may get old data.</dd>
          <dt>Consistent hashing</dt>
          <dd>Placing keys so that a new shard takes over only its own share of them.</dd>
          <dt>Fan-out</dt>
          <dd>One action that causes many: a post copied to every follower&apos;s feed.</dd>
          <dt>RTO and RPO</dt>
          <dd>How long you may be down after a disaster, and how much data you may lose.</dd>
        </dl>
      </Prose>
    ),
  },
];

export const quiz: QuizQuestion[] = [
  {
    label: "Bottleneck",
    question:
      "A service serves 600 req/s (10% writes, no cache). Four app servers each handle 200 req/s, and the single database handles 500 ops/s. Requests are timing out. Where should you act first?",
    options: [
      {
        text: "Add two more app servers behind the load balancer",
        why: "The four app servers are at 75% capacity (150 of 200 req/s each). More servers just send the same 600 req/s into an already overloaded database.",
      },
      {
        text: "Move read load off the database with caching or read replicas",
        why: "The database is above its 500 ops/s limit while the app servers still have headroom. Relieving the busiest component fixes the real bottleneck.",
        right: true,
      },
      {
        text: "Upgrade the load balancer",
        why: "Load balancers handle far higher packet and HTTP rates than app or database work; it isn't the bottleneck here.",
      },
    ],
  },
  {
    label: "Caching",
    question:
      "A service serves 10,000 reads/s. After a deploy changes cache keys, its cache hit ratio drops from 95% to 80%. What happens to read traffic reaching the database?",
    options: [
      {
        text: "It rises modestly, by about 15%",
        why: "A 15-point drop in hit ratio raises the miss ratio from 5% to 20%—much larger than a 15% increase.",
      },
      {
        text: "It quadruples, jumping from 500 to 2,000 reads/s",
        why: "Database reads follow the miss ratio (1 − hit ratio). Moving from 95% to 80% raises misses from 5% to 20%: four times the database load.",
        right: true,
      },
      {
        text: "It barely changes, since 80% of reads still hit the cache",
        why: "Even an 80% hit ratio passes 20% of 10,000 reads/s—four times what the 95% cache let through.",
      },
    ],
  },
  {
    label: "Write scaling",
    question:
      "Traffic hits 1,500 req/s with 40% writes. Even with a 90% cache hit ratio and three read replicas, p99 latency spikes and writes time out on the primary database. What scales the writes?",
    options: [
      {
        text: "Add two more read replicas",
        why: "Replicas only offload reads. Every write still lands on the single primary—and every extra replica also has to apply those writes.",
      },
      {
        text: "Raise the cache hit ratio to 95%",
        why: "Read caching only skips reads. All 600 writes/s still have to be committed on the primary database.",
      },
      {
        text: "Shard the database across multiple primaries",
        why: "Sharding splits the key space across independent primaries so each handles only a fraction of the write load.",
        right: true,
      },
    ],
  },
  {
    label: "Headroom",
    question:
      "Four app servers each have capacity for 250 req/s and serve 950 req/s behind a load balancer. One server crashes. After the health check removes it, what happens?",
    options: [
      {
        text: "Errors stop once the health check removes the dead server",
        why: "Removing the dead server stops traffic hitting a dead host, but leaves 3 servers (750 req/s total capacity) facing 950 req/s of demand.",
      },
      {
        text: "The surviving three servers overload and drop requests",
        why: "At 95% utilisation there was no N+1 headroom. Three servers provide 750 req/s for 950 req/s of traffic, so queues build and requests time out.",
        right: true,
      },
      {
        text: "The load balancer buffers the extra 200 req/s with no errors",
        why: "A load balancer doesn't absorb sustained excess demand; overloaded backends build backlogs until requests time out.",
      },
    ],
  },
  {
    label: "Async work",
    question:
      "POST /order saves an order in 15 ms, then waits 350 ms for an external PDF invoice service before replying. Under load, app threads fill up and even fast GETs time out. What fixes the root cause?",
    options: [
      {
        text: "Move the PDF step onto a queue processed by background workers",
        why: "Moving slow work the user doesn't need immediately off the request path lets app servers reply in ~15 ms instead of holding threads open for 350 ms (as long as workers keep up).",
        right: true,
      },
      {
        text: "Add database read replicas so GETs run faster",
        why: "The database isn't slow; app server threads are tied up waiting on the 350 ms external PDF call.",
      },
      {
        text: "Put a cache in front of POST /order",
        why: "Order writes can't be skipped by a read cache, and the 350 ms delay happens after the database write.",
      },
    ],
  },
  {
    label: "Cold cache",
    question:
      "A service handles 2,000 reads/s with a 95% cache hit ratio, sending 100 reads/s to a database rated for 500 reads/s. During maintenance the Redis cache restarts empty. What happens when traffic returns?",
    options: [
      {
        text: "Latency rises slightly while Redis refills over a few minutes",
        why: "An empty cache turns 95% hits into 0% hits immediately, jumping database reads from 100 to 2,000 reads/s—4× its capacity.",
      },
      {
        text: "A cold-cache stampede hits the database with ~2,000 reads/s and causes timeouts",
        why: "At 0% hit ratio the database takes 20× its normal load, plus concurrent duplicate misses on hot keys unless you coalesce requests, warm the cache, or size the DB for misses.",
        right: true,
      },
      {
        text: "Redis pauses incoming reads until keys warm back up",
        why: "A cache only stores values fetched on misses (or pre-warmed); misses fall straight through to the database.",
      },
    ],
  },
  {
    label: "Slow server",
    question:
      "Four servers sit behind a round-robin load balancer. One becomes ten times slower, but still answers its health check. What do users see?",
    options: [
      {
        text: "Almost nothing, because the load balancer sends it fewer requests",
        why: "Round robin counts turns, not work. Least connections would send it less.",
      },
      {
        text: "About a quarter of requests become very slow or time out",
        why: "It keeps getting its full turn, so a quarter of the traffic queues on a server that can't keep up. The health check says “alive”, not “fast”.",
        right: true,
      },
      {
        text: "Everything fails, because requests pile up in the load balancer",
        why: "The other three servers keep answering their share normally.",
      },
    ],
  },
  {
    label: "Losing a zone",
    question: "You need 12 servers at peak, and want to survive losing one of three availability zones without waiting for new servers. How many do you run?",
    options: [
      {
        text: "12, four in each zone, with autoscaling",
        why: "After the failure, 8 servers get the work of 12 until new ones start, and that takes minutes.",
      },
      {
        text: "18, six in each zone",
        why: "Any two zones then still have 12. That's 50% extra with three zones; with two zones it would be 100%.",
        right: true,
      },
      {
        text: "24, twelve in each of two zones",
        why: "It works, but costs six servers more than spreading over three zones.",
      },
    ],
  },
  {
    label: "Read your own writes",
    question: "Users save their profile, reload, and see the old one. Reads go to replicas that are about 300 ms behind. What is the best fix?",
    options: [
      {
        text: "Send every read to the primary",
        why: "It would work, but the primary then carries all the reads again, which is why you added replicas.",
      },
      {
        text: "For a few seconds after a write, send that user's reads to the primary",
        why: "Only the person who wrote notices the lag, so only their reads need the newest copy.",
        right: true,
      },
      {
        text: "Add more replicas",
        why: "Every new replica is behind too. More copies don't make any of them newer.",
      },
    ],
  },
  {
    label: "Resharding",
    question: "Keys are placed with hash(key) % 4, and you add a fifth shard. Roughly how many keys have to move?",
    options: [
      {
        text: "About 20%",
        why: "That's what consistent hashing gives: only the new shard's fair share.",
      },
      {
        text: "About 80%",
        why: "A key stays only if hash % 4 and hash % 5 give the same number, which is true for one key in five.",
        right: true,
      },
      {
        text: "None, only new keys use the new shard",
        why: "Lookups would use % 5 for old keys too, and look for them on the wrong shard.",
      },
    ],
  },
  {
    label: "Autoscaling",
    question: "Traffic triples at 9:00 every day within two minutes. Autoscaling aims for 80% CPU, and requests fail until about 9:05. What helps most?",
    options: [
      {
        text: "Raise the maximum number of servers",
        why: "The limit isn't the problem. The servers arrive, but too late.",
      },
      {
        text: "Add the servers on a schedule, shortly before 9:00",
        why: "You know when it comes. Autoscaling only reacts after the load is there, and then a server still has to start.",
        right: true,
      },
      {
        text: "Raise the target to 90%, so each server does more",
        why: "Then there's even less room while the new servers start.",
      },
    ],
  },
];
