import Link from "next/link";
import type { ReactNode } from "react";
import { Callout, Prose } from "@/components/content";
import type { RefSection } from "../types";

/** One drill question: what it tests, an answer to say out loud, and where to see it happen. */
function Drill({ q, tests, children, follow, href, where }: { q: string; tests: string; children: ReactNode; follow?: string; href: string; where: string }) {
  return (
    <>
      <h4>{q}</h4>
      <p>
        <em>What they’re testing:</em> {tests}
      </p>
      <details>
        <summary>A 30-second answer</summary>
        <p>{children}</p>
        {follow ? <p>Follow-up: {follow}</p> : null}
      </details>
      <p>
        Practise: <Link href={href}>{where}</Link>
      </p>
    </>
  );
}

export const drill: RefSection = {
  id: "interview-drill",
  title: "Interview drill",
  description:
    "The system design questions that come up most, each with what’s being tested, a 30-second answer, a follow-up and where to practise it.",
  body: (
    <Prose>
      <p>
        Answer out loud first, then open the answer. These are the deep-dive questions interviewers ask once your boxes are on the board. For
        the full hour, see <Link href="/system-design/reference/interview-method">How to run the interview</Link>.
      </p>

      <Drill
        q="Traffic will be ten times higher next month. What do you do?"
        tests="Whether you find the bottleneck first, or list technologies."
        follow="Which part is hardest to scale? (The primary database: servers are copies of each other, but writes must go to one place per key.)"
        href="/system-design/lab#c=ten-x"
        where="Lab: Ten times the traffic"
      >
        I’d first ask which resource is closest to its limit, and whether the growth is reads or writes. App servers are stateless, so more of them
        behind a load balancer is easy. Then the database becomes the limit: a cache for the popular reads, replicas for the rest, and shards only
        if the writes themselves don’t fit. After each change I’d look for the next bottleneck, and stop when the goal is met.
      </Drill>

      <Drill
        q="One of four servers is slow, but its health check passes. What do users see?"
        tests="That “up” and “healthy” are different, and that the balancing method matters."
        follow="Why not remove every slow server automatically? (If the database is the slow part, all servers look slow, and you’d remove them all.)"
        href="/system-design/lab#c=one-slow"
        where="Lab: One slow server"
      >
        With round robin, about a quarter of requests go to the slow server, queue there and time out. Least connections sends it less, because its
        requests stay open longer. I’d also have the load balancer look at real error rates and response times, and alert on p99 per server, not only on
        the average.
      </Drill>

      <Drill
        q="A server crashes. How long do users get errors?"
        tests="Arithmetic, not a definition."
        follow="And when you shut one down on purpose? (No errors: stop sending new requests, let the running ones finish, then stop it.)"
        href="/system-design/explain#16"
        where="Explain: How long is a dead server missed?"
      >
        Roughly the check interval times the failures needed. AWS’s load balancer defaults to every 30 seconds and 2 failures, so up to about a
        minute. I’d check every 5 to 10 seconds and let the load balancer retry safe requests on another server. The survivors must have room for the
        extra share, or they fail next.
      </Drill>

      <Drill
        q="Design a rate limiter."
        tests="The algorithm, where the counter lives, and what happens when it’s gone."
        follow="Redis is down. Let everything through, or nothing? (Usually let it through and alert, because the limiter protects the service. For login attempts, block.)"
        href="/system-design/lab#c=noisy"
        where="Lab: One noisy client"
      >
        At the gateway, one token bucket per API key: tokens come in at the allowed rate, and the bucket size is the burst. No token means a fast 429
        with Retry-After. With several gateways the count lives in Redis, updated in one atomic step, so two gateways can’t both spend the last token.
      </Drill>

      <Drill
        q="A user posts a comment, reloads, and it’s gone. Why?"
        tests="Replication lag, and a fix that doesn’t throw the replicas away."
        follow="And on their phone, a second later? (Remember the write per user, not per browser session: for example the log position, stored with the user.)"
        href="/system-design/lab#c=missing-comment"
        where="Lab: The missing comment"
      >
        The write went to the primary and the reload read a replica that hadn’t copied it yet. Nothing is lost. For a few seconds after someone writes, I’d
        send that person’s reads to the primary, or to a replica that has already passed their write. Everyone else keeps reading from replicas.
      </Drill>

      <Drill
        q="Explain CAP with a real example."
        tests="That the choice only exists during a network split, and is made per feature."
        follow="And when the network is fine? (Then you trade speed against consistency: waiting for more copies takes longer.)"
        href="/system-design/explain#23"
        where="Explain: Ask more than one copy"
      >
        When two copies can’t reach each other, each request has to choose: refuse, or answer with data that may be old. For a bank balance I refuse. For a
        like counter I answer and fix it later. Partitions do happen, so “CA” isn’t something you can pick for a system spread over machines.
      </Drill>

      <Drill
        q="Your shards are 80% full. Add one without downtime."
        tests="Consistent hashing, and that moving data costs capacity too."
        follow="How do you move a key safely? (Copy it, keep sending new writes to both places, compare, then switch reads over.)"
        href="/system-design/lab#c=add-shard"
        where="Lab: Add a shard to a live system"
      >
        With hash % N, going from 3 to 4 shards moves about three quarters of the keys, and the databases have to copy them while serving users. With
        consistent hashing, or a fixed number of small slots as in Redis Cluster, only about a quarter moves. I’d also copy slowly, and start well
        before 80%.
      </Drill>

      <Drill
        q="What happens when a whole availability zone goes down?"
        tests="Capacity math, and every component, not only the servers."
        follow="Why not let autoscaling replace them? (It takes minutes, and everyone else in that region asks for servers at the same moment.)"
        href="/system-design/lab#c=lose-zone"
        where="Lab: Lose a whole zone"
      >
        The load balancer stops sending traffic there, and the database standby in another zone is promoted: one to two minutes without writes on a
        classic managed setup. The other zones must already have enough servers running. With three zones that means 50% extra; with two, double.
      </Drill>

      <Drill
        q="Traffic triples every day at 9:00. Autoscaling is on, and it still fails. Why?"
        tests="Whether you know that autoscaling is always late."
        follow="The queue of waiting requests keeps growing meanwhile. What else helps? (A rate limit, so that some succeed instead of all timing out.)"
        href="/system-design/lab#c=morning-rush"
        where="Lab: The morning rush"
      >
        The metric takes a minute to show it, and a new server takes another minute or more to start. For a rush you can predict, add servers on a
        schedule. For the rest, aim for 50 to 60% busy so there’s room while new ones start, and scale on requests per server instead of CPU.
      </Drill>

      <Drill
        q="The cache restarts empty at peak time. What happens?"
        tests="That the cache isn’t only a speed-up: the database may depend on it."
        follow="One very popular key expires. Same problem? (Yes, a small one: let one request refill it while the others wait or get the old value.)"
        href="/system-design/explain#20"
        where="Explain: A cold cache"
      >
        With a 95% hit ratio, the database suddenly gets twenty times its reads and falls over, and then the cache can’t refill. I’d warm it before it takes
        traffic, let only one request per key go to the database, and run a standby.
      </Drill>

      <Drill
        q="Do you need a second region?"
        tests="Whether you ask for RTO and RPO before spending the money."
        follow="Isn’t active/active simply better? (Two regions accepting writes to the same row need a way to settle conflicts. Many teams avoid that by giving each user a home region.)"
        href="/system-design/explain#29"
        where="Explain: A second region"
      >
        I’d ask how long we may be down and how much data we may lose. If hours are fine, tested backups in another region are enough. If minutes, a warm
        standby with an asynchronous copy of the database. Only if neither is acceptable, both regions active, at about twice the cost.
      </Drill>

      <Drill
        q="SQL or NoSQL?"
        tests="That you start from the queries, not from fashion."
        follow="When does it become too big for one SQL database? (When the writes or the data no longer fit on one large machine. That’s further away than most people think.)"
        href="/system-design/reference/databases"
        where="Reference: Scaling databases"
      >
        I start with a relational database: transactions, joins, and any query later. I’d switch for a specific reason: huge write volume with simple
        lookups by key, a shape that really varies, or text search. And I’d say which query forces the choice.
      </Drill>

      <Drill
        q="One order touches Payment, Stock and Shipping. How do you keep them consistent?"
        tests="Saga, in a design round. It’s a microservices topic, but it’s asked here."
        follow="How does the event get out if the service dies after the commit? (An outbox: save the event in the same transaction, send it afterwards.)"
        href="/microservices/explain#11"
        where="Microservices: Charged, then Shipping says no"
      >
        Each service has its own database, so there’s no shared rollback. I’d use a saga: a chain of local transactions, each with an undo step. If shipping
        fails, refund the card and release the stock. Every step must be safe to repeat.
      </Drill>
    </Prose>
  ),
};

export const method: RefSection = {
  id: "interview-method",
  title: "How to run the interview",
  description:
    "A 45-minute plan for a system design interview: requirements, estimates, API, data, design and deep dives, with what to say in each part.",
  body: (
    <Prose>
      <p>
        The question is vague on purpose. You’re judged on how you get from a vague sentence to a design with reasons, so keep to a plan and say where you
        are in it.
      </p>
      <table>
        <thead>
          <tr>
            <th>Minutes</th>
            <th>Do</th>
            <th>Say something like</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>0–5</td>
            <td>
              <strong>Requirements.</strong> Three features, and the numbers that shape the design
            </td>
            <td>“Shorten a link and follow a link. I’ll leave out custom names. Following must be fast and almost never down.”</td>
          </tr>
          <tr>
            <td>5–8</td>
            <td>
              <strong>Things you store.</strong> Nouns, with their key
            </td>
            <td>“A link: code, long URL, owner, created at. Looked up by code.”</td>
          </tr>
          <tr>
            <td>8–12</td>
            <td>
              <strong>API.</strong> One call per feature
            </td>
            <td>
              “<code>POST /links</code> returns the code. <code>GET /:code</code> redirects.”
            </td>
          </tr>
          <tr>
            <td>12–25</td>
            <td>
              <strong>Simple design.</strong> Draw it one feature at a time, and follow one request through it
            </td>
            <td>“A redirect goes to the load balancer, a server, then the cache. On a miss, the database.”</td>
          </tr>
          <tr>
            <td>25–40</td>
            <td>
              <strong>Deep dives.</strong> Find the weak spot yourself, and fix it
            </td>
            <td>“At 4,000 reads a second the database is the limit. Links never change, so a cache takes nearly all of it.”</td>
          </tr>
          <tr>
            <td>40–45</td>
            <td>
              <strong>Wrap up.</strong> What fails, what you’d watch, what you left out
            </td>
            <td>“If the cache is lost we’re slow, not down. I’d alert on p99 and on the hit ratio.”</td>
          </tr>
        </tbody>
      </table>

      <h4>Estimates: only the ones that decide something</h4>
      <ul>
        <li>
          <strong>Requests per second:</strong> a day has about 100,000 seconds. 10 million a day is about 100 a second on average, and perhaps 300 to 500 at
          peak.
        </li>
        <li>
          <strong>Storage:</strong> items a day × size × days you keep them. 1 million × 1 KB × 365 is about 365 GB a year. One database is fine.
        </li>
        <li>
          <strong>Reads against writes:</strong> this decides between a cache and shards.
        </li>
      </ul>
      <p>Say what each number means for the design. A number that changes nothing isn’t worth your minutes.</p>

      <h4>What separates a senior answer</h4>
      <ul>
        <li>
          <strong>Trade-offs out loud:</strong> “I’d take X. It costs us Y, which is fine here because Z.”
        </li>
        <li>
          <strong>Failure first:</strong> for every box, what happens when it’s gone, and who notices.
        </li>
        <li>
          <strong>Cost:</strong> know which part of your design is the expensive one.
        </li>
        <li>
          <strong>Simple first:</strong> one database until a number says otherwise.
        </li>
      </ul>

      <Callout kind="note" title="Common ways to lose the hour">
        <p>
          Drawing Kafka before the requirements are clear. Naming products without saying what problem they solve. Staying silent while you think. Spending
          ten minutes on estimates. Defending a choice after the interviewer has hinted twice that something is wrong with it.
        </p>
      </Callout>
      <p>
        Now try it: <Link href="/system-design/reference/case-studies">three worked designs</Link>, or build one from an empty board in the{" "}
        <Link href="/system-design/lab#c=url-shortener">Architecture Lab</Link>.
      </p>
    </Prose>
  ),
};

export const cases: RefSection = {
  id: "case-studies",
  title: "Three worked designs",
  description:
    "A URL shortener, a news feed and a notification service, each as requirements, numbers, design, the deep dive interviewers want, and a lab to build it.",
  body: (
    <Prose>
      <p>
        These three cover most of what other questions need: a read-heavy lookup, a fan-out, and slow work behind a queue. Try each in the lab before you read
        it.
      </p>

      <h4>1. URL shortener</h4>
      <table>
        <tbody>
          <tr>
            <th>Must do</th>
            <td>Make a short link, follow it. Following must be fast and nearly always work</td>
          </tr>
          <tr>
            <th>Numbers</th>
            <td>100 million new links a month is about 40 a second. With 100 reads per write, 4,000 redirects a second. At 500 bytes each, 3 TB in five years</td>
          </tr>
          <tr>
            <th>Data</th>
            <td>
              <code>code → long URL, owner, created</code>. Only ever looked up by code
            </td>
          </tr>
          <tr>
            <th>Design</th>
            <td>Load balancer → stateless servers → cache → database with a replica in another zone</td>
          </tr>
        </tbody>
      </table>
      <p>
        <strong>The deep dive: how do you make the code?</strong>
      </p>
      <ul>
        <li>
          <strong>A counter in base 62</strong> (a–z, A–Z, 0–9): never collides, and 7 characters give 3.5 trillion codes. Give each server a block of, say, 1,000
          numbers, so they don’t ask for every link. The codes can be guessed, so scramble them if that matters.
        </li>
        <li>
          <strong>Random, or a hash of the URL:</strong> can’t be guessed, but can collide. Put a unique index on the code and try again when the insert fails.
        </li>
      </ul>
      <p>
        <strong>301 or 302?</strong> Browsers may remember a 301 and skip you next time: less load, but you no longer see the clicks. Use a 302 if you count them.
      </p>
      <p>
        Build it: <Link href="/system-design/lab#c=url-shortener">Lab: a URL shortener</Link>
      </p>

      <h4>2. News feed</h4>
      <table>
        <tbody>
          <tr>
            <th>Must do</th>
            <td>Post, follow people, read a feed with the newest first. A post may take some seconds to appear</td>
          </tr>
          <tr>
            <th>Numbers</th>
            <td>120 posts a second with 200 followers each is 24,000 feed entries a second. Reading is far more frequent than posting</td>
          </tr>
          <tr>
            <th>Data</th>
            <td>Posts, follows, and per user a list of post IDs (the ready-made feed)</td>
          </tr>
          <tr>
            <th>Design</th>
            <td>Photos: CDN and object storage. Posting: save, put on a queue, answer. Workers add the post ID to the followers’ feeds in a cache</td>
          </tr>
        </tbody>
      </table>
      <p>
        <strong>The deep dive: when do you do the work?</strong>
      </p>
      <table>
        <thead>
          <tr>
            <th></th>
            <th>When someone posts (push)</th>
            <th>When someone reads (pull)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Reading a feed</td>
            <td>Fast: the list is ready</td>
            <td>Slow: ask for the posts of everyone you follow</td>
          </tr>
          <tr>
            <td>Posting</td>
            <td>One write per follower</td>
            <td>One write</td>
          </tr>
          <tr>
            <td>Breaks when</td>
            <td>Someone has 50 million followers</td>
            <td>You follow thousands of people</td>
          </tr>
        </tbody>
      </table>
      <p>
        <strong>The usual answer is both:</strong> push for normal people, and for celebrities fetch their newest posts when the feed is read. Skip the feeds of people who
        haven’t logged in for weeks.
      </p>
      <p>
        Build it: <Link href="/system-design/lab#c=news-feed">Lab: a news feed</Link>
      </p>

      <h4>3. Notification service</h4>
      <table>
        <tbody>
          <tr>
            <th>Must do</th>
            <td>Other teams call you to send email, SMS or push. Never lose one, and don’t send it twice</td>
          </tr>
          <tr>
            <th>Numbers</th>
            <td>160 a second, 300 ms each at the provider: about 48 sends in progress at any moment. Too slow to do inside the request</td>
          </tr>
          <tr>
            <th>Data</th>
            <td>
              <code>notification id, user, channel, status, attempts</code>, and each user’s preferences
            </td>
          </tr>
          <tr>
            <th>Design</th>
            <td>API saves it and answers 202 → a queue per channel → workers → the provider → save the result</td>
          </tr>
        </tbody>
      </table>
      <p>
        <strong>The deep dive: the provider is down, or slow, or answers twice.</strong>
      </p>
      <ul>
        <li>
          <strong>Retries:</strong> wait longer each time, with some randomness. After a few tries, move it to a dead-letter queue and alert someone.
        </li>
        <li>
          <strong>No duplicates:</strong> the caller sends an idempotency key. Workers check the status before sending, and pass the ID on if the provider supports it.
          Exactly once isn’t possible when you crash right after sending: choose “maybe twice” for a receipt.
        </li>
        <li>
          <strong>Important ones first:</strong> a login code must not wait behind a million marketing emails. Separate queues, with their own workers.
        </li>
        <li>
          <strong>A queue per channel:</strong> when SMS is down, email carries on.
        </li>
      </ul>
      <p>
        Build it: <Link href="/system-design/lab#c=notifications">Lab: a notification service</Link>. For the queue itself, see{" "}
        <Link href="/kafka">Kafka</Link>.
      </p>
    </Prose>
  ),
};

export const cloud: RefSection = {
  id: "cloud",
  title: "Cloud provisioning",
  description:
    "Regions, zones, VPCs and subnets, what goes where, infrastructure as code, autoscaling groups, and managed services against running it yourself.",
  body: (
    <Prose>
      <p>
        Provisioning is creating everything your design needs: networks, servers, databases, load balancers, permissions. The names below are AWS’s. Other
        clouds have the same parts.
      </p>
      <h4>From big to small</h4>
      <table>
        <thead>
          <tr>
            <th>Part</th>
            <th>What it is</th>
            <th>What it’s for</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Region</td>
            <td>A geographic area, such as Mumbai or Montreal</td>
            <td>Close to users; keeps data in a country</td>
          </tr>
          <tr>
            <td>Availability zone</td>
            <td>One or more data centres with their own power and network. At least three per AWS region, within 100 km</td>
            <td>Fails alone. Near enough to copy data on every write</td>
          </tr>
          <tr>
            <td>VPC</td>
            <td>Your private network in a region</td>
            <td>Nothing gets in unless you allow it</td>
          </tr>
          <tr>
            <td>Subnet</td>
            <td>A range of addresses in exactly one zone</td>
            <td>Public if it has a route to an internet gateway, otherwise private</td>
          </tr>
          <tr>
            <td>Security group</td>
            <td>A firewall around each machine</td>
            <td>“The database accepts port 5432 from the app servers, and from nobody else”</td>
          </tr>
          <tr>
            <td>NAT gateway</td>
            <td>A way out for private servers</td>
            <td>They can download updates; nobody outside can open a connection to them</td>
          </tr>
        </tbody>
      </table>
      <p>
        <strong>What goes where:</strong> the load balancer in public subnets, servers and databases in private ones, each in two or three zones. See it drawn in{" "}
        <Link href="/system-design/explain#25">Where it all runs</Link>.
      </p>

      <h4>Infrastructure as code</h4>
      <p>You describe the result, and a tool such as Terraform works out what to create, change or delete.</p>
      <pre>
        <code>{`resource "aws_autoscaling_group" "api" {
  min_size            = 3
  max_size            = 12
  vpc_zone_identifier = var.private_subnets   # one per zone
  health_check_type   = "ELB"

  launch_template {
    id      = aws_launch_template.api.id
    version = "$Latest"
  }
}`}</code>
      </pre>
      <ol>
        <li>
          <strong>Write</strong> the change and open a pull request.
        </li>
        <li>
          <strong>Plan:</strong> the tool compares your code with what exists and lists the differences. Read the deletions twice.
        </li>
        <li>
          <strong>Apply</strong> it to a test environment, then the same code to production.
        </li>
      </ol>
      <ul>
        <li>
          <strong>State:</strong> Terraform remembers which real resource belongs to which line of code. Keep that file in shared storage with locking, not in git: it
          can contain secrets, and two people applying at once can damage it.
        </li>
        <li>
          <strong>Drift:</strong> someone changed something by hand in the console. The next plan shows it. The cure is to stop making changes by hand.
        </li>
        <li>
          <strong>Secrets</strong> come from a secrets manager when the server starts, never from the code or the image.
        </li>
      </ul>

      <h4>Servers that replace themselves</h4>
      <ul>
        <li>
          <strong>Image:</strong> everything installed beforehand, so a new server is ready in a minute and not in ten.
        </li>
        <li>
          <strong>Autoscaling group:</strong> keeps at least this many running, spread over the zones, and replaces the ones that fail their health check.
        </li>
        <li>
          <strong>Scaling rule:</strong> keep CPU or requests per server near a target. Use one-minute metrics: EC2’s default is every five minutes.
        </li>
        <li>
          <strong>Nothing saved on the server:</strong> sessions in Redis, files in object storage. Then any server can go at any time.
        </li>
      </ul>

      <h4>Managed, or run it yourself?</h4>
      <table>
        <thead>
          <tr>
            <th></th>
            <th>Managed (RDS, ElastiCache, SQS)</th>
            <th>On your own servers</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Backups, patches, failover</td>
            <td className="yes">Included</td>
            <td className="no">Your job, also at 3 a.m.</td>
          </tr>
          <tr>
            <td>Price per hour</td>
            <td className="no">Higher</td>
            <td className="yes">Lower</td>
          </tr>
          <tr>
            <td>Control and special versions</td>
            <td className="no">Limited</td>
            <td className="yes">Everything</td>
          </tr>
        </tbody>
      </table>
      <p>For most teams the engineers’ time costs more than the difference, so start managed. Change when the bill, or a missing feature, gives you a reason.</p>
      <Callout kind="note" title="Costs people forget">
        <p>
          Traffic between zones and out to the internet, NAT gateways, idle load balancers, old snapshots, and test environments that run all night. Put a tag with the
          owner on everything, so that somebody can be asked.
        </p>
      </Callout>
    </Prose>
  ),
};

export const availability: RefSection = {
  id: "availability",
  title: "Availability and recovery",
  description:
    "What 99.9% means in minutes, how components in series and in parallel add up, capacity for losing a zone, database failover, and RTO and RPO.",
  body: (
    <Prose>
      <h4>What the nines mean</h4>
      <table>
        <thead>
          <tr>
            <th>Available</th>
            <th>Down per year</th>
            <th>Down per month</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>99%</td>
            <td>3.7 days</td>
            <td>7.3 hours</td>
          </tr>
          <tr>
            <td>99.9%</td>
            <td>8.8 hours</td>
            <td>44 minutes</td>
          </tr>
          <tr>
            <td>99.95%</td>
            <td>4.4 hours</td>
            <td>22 minutes</td>
          </tr>
          <tr>
            <td>99.99%</td>
            <td>53 minutes</td>
            <td>4.4 minutes</td>
          </tr>
        </tbody>
      </table>
      <ul>
        <li>
          <strong>In a row, they multiply:</strong> five parts at 99.9% that are all needed give 99.5%. Fewer required parts is the cheapest improvement.
        </li>
        <li>
          <strong>Side by side, failures multiply:</strong> two servers at 99% where one is enough give 99.99%. That is only true if they don’t fail for the same reason,
          such as the same bad deploy.
        </li>
      </ul>

      <h4>Room to lose a zone</h4>
      <table>
        <thead>
          <tr>
            <th>Zones</th>
            <th>If you need 6 servers</th>
            <th>Extra</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>2</td>
            <td>6 + 6 = 12</td>
            <td>100%</td>
          </tr>
          <tr>
            <td>3</td>
            <td>3 + 3 + 3 = 9</td>
            <td>50%</td>
          </tr>
        </tbody>
      </table>
      <p>
        They must already be running. Starting servers during an outage depends on a cloud service that everyone else in the region is using at that moment. Amazon calls this{" "}
        <strong>static stability</strong>. <Link href="/system-design/explain#27">See it happen</Link>.
      </p>

      <h4>When the database fails</h4>
      <table>
        <thead>
          <tr>
            <th>Setup</th>
            <th>Back in</th>
            <th>Data lost</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>A standby in another zone, copied on every write (RDS Multi-AZ)</td>
            <td>Typically 1–2 minutes</td>
            <td>None</td>
          </tr>
          <tr>
            <td>Multi-AZ cluster with two readable standbys</td>
            <td>Typically under 35 seconds</td>
            <td>None</td>
          </tr>
          <tr>
            <td>Promote an asynchronous replica by hand</td>
            <td>Minutes, once somebody decides</td>
            <td>The last seconds</td>
          </tr>
          <tr>
            <td>Restore a backup</td>
            <td>Hours for a large database</td>
            <td>Since the last backup or log</td>
          </tr>
        </tbody>
      </table>
      <p>
        The classic Multi-AZ standby doesn’t serve reads. It’s there for failover only. Your app must reconnect by itself, so keep connection lifetimes and DNS caching short.
      </p>

      <h4>RTO, RPO and the price</h4>
      <p>
        <strong>RTO:</strong> how long may we be down? <strong>RPO:</strong> how much data may we lose? Both are business decisions, so ask.
      </p>
      <table>
        <thead>
          <tr>
            <th>In the second region</th>
            <th>RPO</th>
            <th>RTO</th>
            <th>Cost</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Backups only</td>
            <td>Hours</td>
            <td>Up to a day</td>
            <td>Lowest</td>
          </tr>
          <tr>
            <td>Pilot light: the data is live, the servers are off</td>
            <td>Minutes</td>
            <td>Tens of minutes</td>
            <td>Low</td>
          </tr>
          <tr>
            <td>Warm standby: a small copy is running</td>
            <td>Seconds</td>
            <td>Minutes</td>
            <td>Medium</td>
          </tr>
          <tr>
            <td>Active/active</td>
            <td>Near zero</td>
            <td>Near zero</td>
            <td>About double, and harder to build</td>
          </tr>
        </tbody>
      </table>
      <Callout kind="note" title="Copies are not backups">
        <p>
          A wrong <code>DELETE</code> reaches every replica and every region within seconds. You still need backups, and you only have one if you’ve restored it and it
          worked.
        </p>
      </Callout>
    </Prose>
  ),
};

export const rateLimits: RefSection = {
  id: "rate-limiting",
  title: "Rate limiting",
  description:
    "Token bucket against fixed and sliding windows, where the counter lives, what to count by, 429 and Retry-After, and what to do when the limiter fails.",
  body: (
    <Prose>
      <p>
        A limit protects everyone from one client, whether it’s an attack, a bug or a very good customer. <Link href="/system-design/explain#17">See one in action</Link>.
      </p>
      <h4>The algorithms</h4>
      <table>
        <thead>
          <tr>
            <th>Algorithm</th>
            <th>How it works</th>
            <th>Good and bad</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Token bucket</td>
            <td>Tokens arrive at a steady rate, up to a maximum. A request takes one</td>
            <td>Allows short bursts, stores two numbers. The usual choice; AWS API Gateway uses it</td>
          </tr>
          <tr>
            <td>Leaky bucket</td>
            <td>Requests wait in a queue that empties at a steady rate</td>
            <td>Smooth output, but requests wait</td>
          </tr>
          <tr>
            <td>Fixed window</td>
            <td>Count per minute, start again at zero</td>
            <td>Simplest. Around the edge of two windows, twice the limit can get through</td>
          </tr>
          <tr>
            <td>Sliding window log</td>
            <td>Remember the time of every request in the last minute</td>
            <td>Exact, but takes a lot of memory</td>
          </tr>
          <tr>
            <td>Sliding window counter</td>
            <td>This window’s count plus a share of the last one’s</td>
            <td>Nearly exact, and stores two numbers</td>
          </tr>
        </tbody>
      </table>
      <h4>Decisions to say out loud</h4>
      <ul>
        <li>
          <strong>Count by what?</strong> API key or user. An IP address can be a whole office behind one router, so use it only for people who aren’t logged in.
        </li>
        <li>
          <strong>Where?</strong> At the gateway, before any expensive work. Limits for single costly operations go into the service itself.
        </li>
        <li>
          <strong>Several gateways?</strong> Keep the count in Redis, and read and update it in one atomic step (a small Lua script). Otherwise two gateways read “1 left” and
          both let a request through.
        </li>
        <li>
          <strong>Too slow?</strong> Give each gateway a share of the limit and compare notes every second. Slightly wrong, much faster.
        </li>
        <li>
          <strong>Limiter down?</strong> Let requests through and alert, unless the limit is there for safety, such as login attempts.
        </li>
      </ul>
      <h4>What the client gets</h4>
      <pre>
        <code>{`HTTP/1.1 429 Too Many Requests
Retry-After: 3`}</code>
      </pre>
      <p>
        A good client waits that long, then tries again with growing pauses and some randomness. Without the randomness they all come back in the same second.
      </p>
      <Callout kind="note" title="A limit isn’t the same as shedding load">
        <p>
          A rate limit is about one client being fair. <strong>Load shedding</strong> is about the server: when it’s full, it refuses the least important requests, whoever sends
          them. Large systems have both.
        </p>
      </Callout>
    </Prose>
  ),
};

export const consistency: RefSection = {
  id: "consistency",
  title: "Consistency and copies",
  description:
    "What a reader may see after a write, synchronous against asynchronous copies, quorums, CAP in practice, and consistent hashing for moving keys.",
  body: (
    <Prose>
      <h4>What may a reader see?</h4>
      <table>
        <thead>
          <tr>
            <th>Promise</th>
            <th>Meaning</th>
            <th>Enough for</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Strong</td>
            <td>Everyone sees the newest value at once</td>
            <td>Balances, stock, seats</td>
          </tr>
          <tr>
            <td>Read your own writes</td>
            <td>You see your own changes; others may be a moment behind</td>
            <td>Profiles, comments, settings</td>
          </tr>
          <tr>
            <td>Never backwards (monotonic reads)</td>
            <td>Once you’ve seen a value, you never see an older one</td>
            <td>Timelines, chats</td>
          </tr>
          <tr>
            <td>Eventual</td>
            <td>All copies agree some time after the writes stop</td>
            <td>Likes, view counts, search</td>
          </tr>
        </tbody>
      </table>
      <p>Choose per feature, not for the whole system. A shop needs strong consistency for the last item in stock, not for its reviews.</p>

      <h4>When is a write done?</h4>
      <ul>
        <li>
          <strong>Synchronous copy:</strong> after the second copy has it. Nothing is lost when the first one dies, and every write is a little slower. Fine between zones,
          painful between continents.
        </li>
        <li>
          <strong>Asynchronous copy:</strong> immediately, and the copies catch up. Fast, but the last moment can be lost and replicas can be behind.
        </li>
      </ul>

      <h4>Quorums</h4>
      <p>
        N copies, a write waits for W of them, a read asks R. If <code>W + R &gt; N</code>, every read asks at least one copy that has the newest write.
      </p>
      <table>
        <thead>
          <tr>
            <th>N = 3</th>
            <th>Sees the newest?</th>
            <th>One copy is down</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>W 1, R 1</td>
            <td className="no">Not always</td>
            <td className="yes">Reads and writes work</td>
          </tr>
          <tr>
            <td>W 2, R 2</td>
            <td className="yes">Yes</td>
            <td className="yes">Reads and writes work</td>
          </tr>
          <tr>
            <td>W 3, R 1</td>
            <td className="yes">Yes</td>
            <td className="no">Writes are refused</td>
          </tr>
        </tbody>
      </table>
      <p>That’s why 2 and 2 is the usual choice. Cassandra calls it QUORUM.</p>

      <h4>CAP, in one sentence</h4>
      <p>
        When the network between copies breaks, each request either fails or may be answered with old data. The rest of the time the trade is between speed and consistency, and
        you make that one on every single request.
      </p>

      <h4>Which machine has the key?</h4>
      <table>
        <thead>
          <tr>
            <th>Method</th>
            <th>From 3 to 4 shards</th>
            <th>Used by</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <code>hash(key) % N</code>
            </td>
            <td>About 75% of the keys move</td>
            <td>Small setups that never grow</td>
          </tr>
          <tr>
            <td>Consistent hashing: machines sit on a ring, each at many points</td>
            <td>About 25%, all to the new one</td>
            <td>Cassandra</td>
          </tr>
          <tr>
            <td>Fixed slots: a key belongs to a slot, a slot to a machine</td>
            <td>About 25%, and you choose which</td>
            <td>Redis Cluster (16,384 slots)</td>
          </tr>
        </tbody>
      </table>
      <p>
        The many points per machine (virtual nodes) keep the shares even. With one point each, a machine could get half the ring.{" "}
        <Link href="/system-design/explain#24">Watch the keys move</Link>.
      </p>
    </Prose>
  ),
};
