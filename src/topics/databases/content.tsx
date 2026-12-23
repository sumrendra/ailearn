import Link from "next/link";
import { Term } from "@/components/content";
import { getTopic } from "@/topics/registry";
import type { TopicContent } from "@/topics/types";
import { quiz, reference } from "./reference";

/*
 * Parts 1 to 3 draw one query from src/engines/db/plan.ts (lookup-scene.ts). Part 6 and one step of part 2 replay
 * src/engines/db/sim.ts (live-scene.ts). The numbers in the text were read off these: change a state, re-check the text.
 * Parts 4 and 5 play scripted stories (story-scene.ts).
 * Typographic apostrophes (’) avoid the JSX entity/space quirk; spaces next to inline tags are {" "}.
 */
const LIST = { query: "list" } as const;

export const content: TopicContent = {
  meta: getTopic("databases")!,
  promise:
    "One PostgreSQL database with 10 million payments. See which pages a query really reads, why the same index is fast for one shop and slow for another, how to read a plan, and what two transactions can do to each other at every isolation level. Then locks, vacuum, and a release that doesn’t stop the site.",
  facts: ["24 steps", "Database Lab with 15 challenges", "PostgreSQL first, with MySQL’s differences"],
  parts: [
    {
      title: "How a row is found",
      scene: "db-lookup",
      steps: [
        {
          label: "Pages",
          title: "A table is a pile of pages",
          state: { ...LIST, main: "none" },
          body: (
            <>
              <p>
                A table is stored in <strong>pages</strong> of 8 KB, about 50 payments on each. They lie there in the order they came in, not sorted by anything you’d search for. The database can’t read
                a single row, only whole pages.
              </p>
              <p>
                A shop owner wants the newest 20 payments. Nothing says where they are, so the database reads all 200,000 pages. That’s a{" "}
                <Term def="Reading the whole table from the first page to the last. In EXPLAIN it’s called Seq Scan, in MySQL the type is ALL.">sequential scan</Term>: 800 ms for 20 rows, and one core is busy all that time.
              </p>
            </>
          ),
          fix: (
            <p>
              Give the database a way to go straight to the rows: an index. That’s the next step. For a tiny table, or a query that needs most of the rows, a full scan is the right plan and no index will change it.
            </p>
          ),
        },
        {
          label: "B-tree",
          title: "An index is a sorted copy",
          state: { ...LIST, main: "shop-date" },
          body: (
            <>
              <p>
                An index holds a few columns of every row, <strong>sorted</strong>, with a pointer to the row’s page. On top is a small tree that says which part starts where. That’s a{" "}
                <Term def="A wide, flat tree. Each page points to hundreds of pages below it, so even 10 million rows need only about four levels. The bottom level, the leaves, holds the sorted entries.">B-tree</Term>.
              </p>
              <p>
                This one is on <code>(shop_id, created_at)</code>. Four pages down the tree, 20 entries side by side, and 20 pages of the table: <strong>24 pages instead of 200,000</strong>, and 0.65 ms.
              </p>
              <p>It’s sorted by date within each shop, so the newest 20 are simply the last 20. Nothing to sort.</p>
            </>
          ),
        },
        {
          label: "Half an index",
          title: "What if it’s only on shop_id?",
          state: { ...LIST, main: "shop-date" },
          predict: {
            question: "The index is on shop_id alone. A medium shop has 10,000 payments, and the page shows the newest 20. What does the database have to read?",
            options: ["20 rows: the index finds the shop", "All 10,000 rows of the shop", "The whole table", "200 rows, then it can stop"],
            answer: 1,
            whyTitle: "All 10,000. It can’t know which ones are the newest.",
            why: (
              <>
                The index finds the shop at once, but its entries carry no date. So the database fetches every payment, each from a page of its own, sorts them, and throws away 9,980. That takes 303 ms. In a plan you
                recognise it by a <code>Sort</code> above the scan, and many more rows below than above.
              </>
            ),
            reveal: { ...LIST, main: "shop" },
          },
          fix: (
            <p>
              Add the column you sort by, after the one you filter by: <code>(shop_id, created_at)</code>. You can then drop the index on <code>(shop_id)</code>: the longer one does its work too.
            </p>
          ),
        },
      ],
    },
    {
      title: "The right index",
      scene: "db-lookup",
      steps: [
        {
          label: "Column order",
          title: "Which column goes first?",
          state: { ...LIST, shop: "big", main: "date-shop" },
          predict: {
            question: "Someone made the index on (created_at, shop_id). For a big shop it takes 0.76 ms. What about a small shop with 200 payments?",
            options: ["Faster: it has fewer rows", "The same", "About 150 times slower", "The index can’t be used"],
            answer: 2,
            whyTitle: "117 ms. It walks past a million payments of other shops.",
            why: (
              <>
                Sorted by date first, the payments of all shops are mixed. From today backwards, the database looks for ones that belong to this shop. One of a big shop’s is never far. For a small shop it reads{" "}
                <strong>1 million entries</strong> to find 20. That’s why it’s fast in your test and slow for some customers.
              </>
            ),
            reveal: { ...LIST, shop: "small", main: "date-shop" },
          },
          fix: (
            <p>
              <strong>Equality first, then sort or range.</strong> The query says <code>shop_id = ?</code> and orders by <code>created_at</code>, so: <code>(shop_id, created_at)</code>. If there are several columns with =, their
              order among themselves matters little for this query. Pick the one that other queries can use as well.
            </p>
          ),
        },
        {
          label: "Covering",
          title: "The right index, and still 3,000 trips",
          state: { query: "total", main: "shop-date" },
          body: (
            <>
              <p>
                Another query adds up this month’s payments of a shop. The index finds the 3,000 entries at once. But the <strong>amount</strong> isn’t in the index, so for each of them the database goes to the table: 3,016 pages,
                90 ms.
              </p>
              <p>
                These trips are what makes most index scans expensive. When a query needs more than a few percent of a table, the planner often prefers to read all of it, and it’s right.
              </p>
            </>
          ),
          fix: (
            <>
              <p>
                Put the amount into the index: <code>CREATE INDEX … (shop_id, created_at) INCLUDE (amount)</code>. That’s a{" "}
                <Term def="An index that holds every column a query needs, so the table isn’t read. The plan says Index Only Scan. In MySQL it’s “Using index”.">covering index</Term>, and the next step shows it.
              </p>
            </>
          ),
        },
        {
          label: "Index only",
          title: "Never touch the table",
          state: { query: "total", main: "covering" },
          body: (
            <>
              <p>
                The same query now reads <strong>16 pages instead of 3,016</strong>, and takes 0.39 ms. Everything it needs is in the index.
              </p>
              <p>
                There’s a catch. An index entry doesn’t say whether its row is still valid. PostgreSQL looks that up in the <strong>visibility map</strong>, which vacuum keeps up to date. On a table that changes all the time, you’ll see{" "}
                <code>Heap Fetches</code> in the plan: the trips are back.
              </p>
              <p>Don’t put every column into every index. It makes them big, and each change to one of these columns has to update the index too.</p>
            </>
          ),
        },
        {
          label: "Functions",
          title: "The index is there. Why isn’t it used?",
          state: { query: "find", email: "plain" },
          predict: {
            question: "There’s an index on email. Login runs WHERE lower(email) = lower(?), and it reads all million customers. Why?",
            options: ["The table is too small for an index", "The index is sorted by email, not by lower(email)", "The statistics are old", "Text can’t be indexed"],
            answer: 1,
            whyTitle: "The index doesn’t contain what the query asks for.",
            why: (
              <>
                To the database, <code>lower(email)</code> is a new value it has to work out for each row. An index on exactly that expression finds it in 0.07 ms instead of 80. The same trap:{" "}
                <code>date(created_at) = …</code>, <code>amount + fee &gt; …</code>, <code>LIKE &apos;%text&apos;</code>, or comparing a text column with a number.
              </>
            ),
            reveal: { query: "find", email: "lower" },
          },
          fix: (
            <ul>
              <li>
                <strong>Index the expression:</strong> <code>CREATE INDEX … ON customers (lower(email))</code>.
              </li>
              <li>
                <strong>Or turn the condition round,</strong> so the column stands alone: <code>created_at &gt;= &apos;2026-12-23&apos; AND created_at &lt; &apos;2026-12-24&apos;</code>.
              </li>
              <li>
                <strong>For search inside text,</strong> a B-tree is the wrong tool. Use a trigram or full-text index (GIN).
              </li>
            </ul>
          ),
        },
      ],
    },
    {
      title: "Read the plan",
      scene: "db-lookup",
      steps: [
        {
          label: "EXPLAIN",
          title: "How to read a plan in a minute",
          state: { ...LIST, main: "shop" },
          body: (
            <>
              <p>
                <code>EXPLAIN (ANALYZE, BUFFERS)</code> runs the query and shows what it did. Read it <strong>from the inside out</strong>: the deepest line starts, and passes its rows up.
              </p>
              <ol>
                <li>
                  <strong>Which line takes the time?</strong> The time of a line includes the lines below it.
                </li>
                <li>
                  <strong>Expected and real rows:</strong> are they far apart?
                </li>
                <li>
                  <strong>Rows read and thrown away:</strong> “Rows Removed by Filter”, or a Sort that keeps 20 of 10,000.
                </li>
                <li>
                  <strong>Loops:</strong> time and rows are given per loop. Multiply.
                </li>
              </ol>
              <p>Here it’s the scan: 10,000 rows fetched, 20 used. ANALYZE really runs the statement, so put an UPDATE into a transaction and roll it back.</p>
            </>
          ),
        },
        {
          label: "Estimates",
          title: "Fast yesterday, 2.4 seconds today",
          state: { query: "settle", stats: "fresh" },
          predict: {
            question: "Settlement joins today’s payments with their customers, 0.2 s every day. This morning an import added 80,000 payments, and now it takes 2.4 s. The code and the indexes are the same. What changed?",
            options: ["The indexes are damaged", "The planner still thinks there’s 1 new payment today", "The join is too big for any plan", "The disk is full"],
            answer: 1,
            whyTitle: "It planned for 1 row and got 80,000.",
            why: (
              <>
                The planner picks the cheapest plan from <strong>statistics</strong>, and they’re from yesterday. For one payment, a <strong>nested loop</strong> is perfect: look up its customer, done. For 80,000 it’s 80,000 lookups. A{" "}
                <strong>hash join</strong> reads all customers once and needs 204 ms. <code>expected 1, got 80,000</code>: that’s the line to look for.
              </>
            ),
            reveal: { query: "settle", stats: "stale" },
          },
          fix: (
            <ul>
              <li>
                <strong>Now:</strong> <code>ANALYZE payments;</code> takes seconds and blocks nobody.
              </li>
              <li>
                <strong>Always:</strong> run it at the end of every big import. By itself, PostgreSQL does it only when about 10% of a table has changed.
              </li>
              <li>
                <strong>If the estimate stays wrong,</strong> two columns probably depend on each other, such as city and postcode. <code>CREATE STATISTICS</code> tells the planner.
              </li>
            </ul>
          ),
        },
        {
          label: "Paging",
          title: "OFFSET reads what it skips",
          state: { query: "page", shop: "big", main: "shop-date", paging: "offset", page: 1 },
          predict: {
            question: "A big shop exports its payments, 100 per page, with LIMIT and OFFSET. Page 1 takes 3 ms. What about page 200?",
            options: ["3 ms: it’s 100 rows again", "About 10 ms", "About 600 ms", "It depends on the network"],
            answer: 2,
            whyTitle: "602 ms. It reads 20,000 rows and sends 100.",
            why: (
              <>
                <code>OFFSET 19900</code> doesn’t jump. The database finds the first row, counts through 19,900 more, and throws them away. By page 900 it gives up on the index and reads the whole table. And if a payment comes in
                between two calls, everything moves by one: a row appears twice.
              </>
            ),
            reveal: { query: "page", shop: "big", main: "shop-date", paging: "offset", page: 200 },
          },
          fix: (
            <>
              <p>
                <strong>Keyset paging:</strong> remember the last row and ask for the ones after it.{" "}
                <code>WHERE shop_id = ? AND (created_at, id) &lt; (?, ?) ORDER BY created_at DESC, id DESC LIMIT 100</code>. Every page takes 3 ms.
              </p>
              <p>
                The <code>id</code> is there because two payments can have the same time. You give up “go to page 57”. For lists that people scroll and for exports, nobody misses it.
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "The price of an index",
      scene: "db-live",
      steps: [
        {
          label: "Writes",
          title: "Why not index everything?",
          state: { config: { extra: false }, faults: { imports: 17 }, line: "cpu" },
          predict: {
            question: "Payments has 3 indexes, and the bank’s import keeps a third of the cores busy. Over the years people add 10 more, just in case. What happens to the import?",
            options: ["Nothing: indexes are for reads", "Reads get slower", "Each row costs over three times as much, and the cores are full", "The import gets faster"],
            answer: 2,
            whyTitle: "Each new row now goes to the table and to 13 indexes.",
            why: (
              <>
                Orange is work nobody needs. All four cores are busy with it, so imports are cancelled, and payments and logins wait in the same line. An index also takes memory from others and gives vacuum more to clean.
              </>
            ),
            reveal: { config: { extra: true }, faults: { imports: 17 }, line: "cpu" },
          },
          fix: (
            <ul>
              <li>
                <strong>Find them:</strong> <code>pg_stat_user_indexes</code> with <code>idx_scan = 0</code>, since the counters were last reset. Look on the replicas too.
              </li>
              <li>
                <strong>Keep</strong> the ones behind primary keys and unique constraints. They guard the data, even if no query reads them.
              </li>
              <li>
                <strong>Drop</strong> doubles: <code>(a)</code> isn’t needed next to <code>(a, b)</code>. Use <code>DROP INDEX CONCURRENTLY</code>.
              </li>
            </ul>
          ),
        },
      ],
    },
    {
      title: "Two transactions at once",
      scene: "db-story",
      steps: [
        {
          label: "Commit",
          title: "What COMMIT promises",
          state: { story: "crash" },
          body: (
            <>
              <p>
                A transaction is <strong>all or nothing</strong>, and once it’s committed, it survives a power failure. Writing every changed page to its place would be slow, so the database writes one short note at the end of a log
                instead: the <Term def="Write-ahead log. Every change is written here before it reaches the table files. MySQL’s InnoDB calls it the redo log. Replicas are fed from the log too.">WAL</Term>. COMMIT waits only for that.
              </p>
              <p>
                After a crash, it replays the log. That’s also how replicas get their data. And it’s why “committed” means safe on <strong>this</strong> machine: a replica may be a moment behind, unless you make COMMIT wait for it
                with <code>synchronous_standby_names</code>.
              </p>
            </>
          ),
        },
        {
          label: "MVCC",
          title: "Readers don’t wait for writers",
          state: { story: "mvcc" },
          body: (
            <>
              <p>
                An UPDATE doesn’t overwrite the row. It writes a <strong>new version</strong> and keeps the old one. Whoever reads gets the version that was committed when they looked. That’s{" "}
                <Term def="Multi-version concurrency control. PostgreSQL keeps old versions in the table itself, MySQL’s InnoDB in a separate undo log.">MVCC</Term>.
              </p>
              <p>
                So reading never blocks writing, and writing never blocks reading. Only two writers of the <strong>same row</strong> wait for each other.
              </p>
              <p>
                The question that remains is: <strong>as of which moment</strong> do you see the data? The isolation level decides that.
              </p>
            </>
          ),
        },
        {
          label: "Lost update",
          title: "30 for free",
          state: { story: "lost" },
          body: (
            <>
              <p>
                In <strong>READ COMMITTED</strong>, PostgreSQL’s default, each statement sees the newest committed data. That’s fine for one statement. This code uses two: read the balance, then write what the app worked out.
              </p>
              <p>
                Both payments read 100. The second one overwrites the first. Being in a transaction doesn’t help: a transaction means “all or nothing”, not “alone”.
              </p>
            </>
          ),
          fix: (
            <ul>
              <li>
                <strong>Let the database do the sum:</strong> <code>SET balance = balance - ? WHERE id = ? AND balance &gt;= ?</code>, and check that one row changed.
              </li>
              <li>
                <strong>Or lock when you read:</strong> <code>SELECT … FOR UPDATE</code>, when the logic has to stay in your code.
              </li>
              <li>
                <strong>Or notice it:</strong> a version column (<code>@Version</code>), see <Link href="/spring-boot/explain">Inside a Spring Boot service</Link>.
              </li>
            </ul>
          ),
        },
        {
          label: "Snapshots",
          title: "A report that’s off by 40",
          state: { story: "report" },
          predict: {
            question: "A report adds up all wallets, then all payments, in one transaction in READ COMMITTED. The totals should match. Between the two queries, a payment of 40 commits. What does the report say?",
            options: ["It matches: it’s one transaction", "It’s off by 40", "The payment has to wait for the report", "The report fails with an error"],
            answer: 1,
            whyTitle: "Off by 40, although the data is right all the time.",
            why: (
              <>
                Each query took its own look. In <strong>REPEATABLE READ</strong>, the whole transaction uses one snapshot, taken at its first query. Watch it now: the payment commits in between, and the report still sees the
                moment it started with. For a transaction that only reads, that costs nothing.
              </>
            ),
            reveal: { story: "report-snapshot" },
          },
        },
        {
          label: "Write skew",
          title: "Both were right. Together they’re wrong.",
          state: { story: "skew-lock" },
          predict: {
            question: "The rule: a family’s two accounts together never go below 0. They hold 60 and 40. Two withdrawals of 80 arrive at once, one from each account, in REPEATABLE READ. Each checks the sum first. What happens?",
            options: ["One of them waits, then is declined", "One gets a serialization error", "Both go through: together −60", "Both are declined"],
            answer: 2,
            whyTitle: "Both go through. They never touched the same row.",
            why: (
              <>
                Each saw 100 in its snapshot and changed a different account. A database that only watches for two writes to one row sees nothing wrong. This is <strong>write skew</strong>, and it’s everywhere: two doctors who both
                go off call, a room booked twice, a limit across several orders.
              </>
            ),
            reveal: { story: "skew" },
          },
          fix: (
            <ul>
              <li>
                <strong>Lock everything the decision depends on:</strong> <code>SELECT … WHERE family = ? FOR UPDATE</code>.
              </li>
              <li>
                <strong>If there’s no row to lock</strong> (“no booking exists yet”), lock the parent, such as the room. Or let a constraint refuse it: unique, or an exclusion constraint for time ranges.
              </li>
              <li>
                <strong>Or use SERIALIZABLE,</strong> the next step.
              </li>
            </ul>
          ),
        },
        {
          label: "Serializable",
          title: "The level that catches it, and asks you to try again",
          state: { story: "skew-serializable" },
          body: (
            <>
              <p>
                <strong>SERIALIZABLE</strong> promises that the result is as if the transactions had run one after the other. PostgreSQL doesn’t lock for that. It remembers who read what, and when no order fits, it cancels one of them:
                error <code>40001</code>.
              </p>
              <p>
                So the level comes with a duty: <strong>your code must run the transaction again</strong>, from the first read. REPEATABLE READ can cancel you too, when someone changed the row you want to change. Without a retry, you turn
                wrong data into error pages.
              </p>
            </>
          ),
          fix: (
            <ul>
              <li>
                <strong>Retry the whole transaction,</strong> a few times, with a short random pause. In Spring: <code>@Retryable</code> on the outside, <code>@Transactional</code> on the inside.
              </li>
              <li>
                <strong>Nothing outside the database in between.</strong> An e-mail sent in a cancelled transaction has still been sent.
              </li>
              <li>
                <strong>All transactions</strong> that touch the rule have to be SERIALIZABLE. One that isn’t can still break it.
              </li>
            </ul>
          ),
        },
        {
          label: "MySQL",
          title: "Same name, other promise",
          state: { story: "mysql" },
          body: (
            <>
              <p>
                MySQL’s default is <strong>REPEATABLE READ</strong>, so people feel safe. But the lost update from before happens there as well, without an error. Plain reads use the snapshot, while an UPDATE works on the newest version.
              </p>
              <p>
                On the other hand, MySQL locks the <strong>gaps</strong> between rows when you use FOR UPDATE on a range, so nobody can insert into it. PostgreSQL locks only rows that exist.
              </p>
              <p>In an interview, name the database when you talk about a level. The standard’s names don’t tell you what happens.</p>
            </>
          ),
          fix: (
            <p>
              What works on both: change the value in the UPDATE itself, or read with <code>FOR UPDATE</code>. Then the isolation level hardly matters for this problem.
            </p>
          ),
        },
      ],
    },
    {
      title: "Standing in line",
      scene: "db-story",
      steps: [
        {
          label: "Hot row",
          title: "One row that everybody changes",
          state: { story: "hot" },
          body: (
            <>
              <p>
                A changed row stays locked until <strong>COMMIT</strong>. Here every payment first adds to the shop’s running total, then does the rest. That’s about 20 ms with the lock, so this shop can take{" "}
                <strong>50 payments a second</strong>, on any machine.
              </p>
              <p>You notice it by low CPU, long waits, and many sessions waiting for a lock on the same row.</p>
            </>
          ),
          fix: (
            <ul>
              <li>
                <strong>Quick:</strong> change the shared row last, just before COMMIT. Then the lock lasts about 3 ms.
              </li>
              <li>
                <strong>Better:</strong> don’t share it. Insert one row per payment into a ledger and add them up. See <Link href="/payments/explain">How payments stay correct</Link>.
              </li>
              <li>
                <strong>In between:</strong> split the total into 16 rows, pick one at random, and sum them when you read.
              </li>
            </ul>
          ),
        },
        {
          label: "Queues",
          title: "Ten workers, and nine of them wait",
          state: { story: "queue" },
          predict: {
            question: "Jobs are rows in a table. Each worker takes the first NEW one with FOR UPDATE. What does worker 2 do while worker 1 has job 1?",
            options: ["It takes job 2", "It waits for job 1", "It gets an error", "It does job 1 as well"],
            answer: 1,
            whyTitle: "It waits for job 1, although job 2 is free.",
            why: (
              <>
                That’s what FOR UPDATE means: I want this row, and I’ll wait. With <code>SKIP LOCKED</code>, it passes over locked rows and takes the next one. One word more, and ten workers do ten times the work. It’s a real queue: if a
                worker dies, its lock goes, and the job is free again.
              </>
            ),
            reveal: { story: "queue-skip" },
          },
        },
        {
          label: "Migrations",
          title: "5 milliseconds that stop everything",
          state: { story: "alter" },
          body: (
            <>
              <p>
                Adding a column takes 5 ms. But ALTER TABLE needs the table <strong>for itself</strong>, and a long query is still reading it. So it waits. Locks are first come, first served, so everyone who comes later waits{" "}
                <strong>behind ALTER TABLE</strong>, even plain reads.
              </p>
              <p>It works on the test system, because nobody runs long queries there. MySQL has the same trap: “Waiting for table metadata lock”.</p>
            </>
          ),
          fix: (
            <>
              <p>
                <strong>Every migration starts with</strong> <code>SET lock_timeout = &apos;2s&apos;</code> or less, and is tried again until it works.
              </p>
              <ul>
                <li>
                  <strong>Index:</strong> <code>CREATE INDEX CONCURRENTLY</code>. The plain one blocks all writes until it’s done.
                </li>
                <li>
                  <strong>Constraint:</strong> add it as <code>NOT VALID</code>, then <code>VALIDATE</code> it in a second step.
                </li>
                <li>
                  <strong>Rename or change a type:</strong> add a new column, fill it in small batches, switch the code, drop the old one later.
                </li>
              </ul>
            </>
          ),
        },
      ],
    },
    {
      title: "Keep it healthy",
      scene: "db-live",
      steps: [
        {
          label: "Vacuum",
          title: "Who throws away the old versions?",
          state: { config: { idleTimeout: true }, faults: { jobs: 60, churn: 1500 }, line: "dead" },
          body: (
            <>
              <p>
                Every UPDATE and DELETE leaves a dead version behind. <strong>Vacuum</strong> removes them, so the space can be used again. Here it runs every ten seconds, and the curve falls back to zero.
              </p>
              <p>
                By default, <strong>autovacuum</strong> starts when about 20% of a table is dead. For a table with 500 million rows that’s 100 million dead ones. Set a lower share for your biggest and busiest tables.
              </p>
              <p>Vacuum doesn’t block anyone. If it seems to cost too much, let it run more often, not less.</p>
            </>
          ),
        },
        {
          label: "Long transactions",
          title: "One forgotten BEGIN",
          state: { config: { idleTimeout: true }, faults: { jobs: 60, churn: 1500 }, line: "dead" },
          predict: {
            question: "At 5 s someone types BEGIN and a SELECT into a console, and goes to lunch. It holds no important lock. What happens to the job table?",
            options: ["Nothing: it only reads", "Vacuum can’t remove dead rows any more", "The table is locked", "Vacuum ends the session"],
            answer: 1,
            whyTitle: "Dead rows pile up: over 85,000 after a minute.",
            why: (
              <>
                That transaction may still want to see the old versions, so vacuum has to keep everything that died since. For every table, not only the one it read. The live jobs are still only a few, but each search steps over all
                the dead ones, until the cores are full.
              </>
            ),
            reveal: { config: { idleTimeout: false }, faults: { jobs: 60, churn: 1500, idleTx: true }, line: "dead" },
          },
          fix: (
            <ul>
              <li>
                <strong>Find it:</strong> <code>pg_stat_activity</code>, sorted by <code>xact_start</code>. The state “idle in transaction” is the suspect.
              </li>
              <li>
                <strong>Prevent it:</strong> <code>idle_in_transaction_session_timeout</code>. It’s off by default. Never call another service inside a transaction.
              </li>
              <li>
                <strong>Clean up:</strong> plain vacuum doesn’t give the space back to the disk. <code>REPACK (CONCURRENTLY)</code>, new in PostgreSQL 19, does, and so does the older pg_repack. <code>VACUUM FULL</code> does as well,
                but it blocks the table.
              </li>
              <li>
                <strong>Also look at</strong> abandoned replication slots and long queries on a replica with <code>hot_standby_feedback</code>. They hold vacuum back too.
              </li>
            </ul>
          ),
        },
        {
          label: "The whole picture",
          title: "Working, or waiting?",
          state: { config: { main: "shop", email: "plain", hotRow: "early", extra: true, lockTimeout: false, concurrently: false }, faults: { lists: 12, payments: 30, hot: 0.4, release: true }, line: "lock" },
          body: (
            <>
              <p>
                “The database is slow” has two answers. Look at the dots: <strong>orange</strong> sessions work, but on something an index would save. <strong>Red</strong> ones do nothing. They wait for a lock.
              </p>
              <ul>
                <li>
                  <strong>Cores full:</strong> <code>pg_stat_statements</code>, sorted by total time. Then EXPLAIN the first few.
                </li>
                <li>
                  <strong>Cores idle, everyone slow:</strong> <code>pg_stat_activity</code> with <code>wait_event_type = &apos;Lock&apos;</code>, and <code>pg_blocking_pids()</code> to see who holds it.
                </li>
              </ul>
              <p>Ask that first, and you’ve halved the search. In this minute you can find both.</p>
            </>
          ),
          fix: (
            <p>
              It’s all in the lab: open <Link href="/databases/lab#c=ship-it">Ship it</Link> and make this database hold, one change at a time.
            </p>
          ),
        },
      ],
    },
  ],
  lab: {
    blurb: "One PostgreSQL database with 10 million payments, and 60 seconds of traffic. Open any request to see its SQL, its plan and what it waited for. Change one setting, and the same minute replays.",
    items: ["Ten million rows to show twenty", "Slow only for small shops", "Fast yesterday, cancelled today", "Two checks passed, one rule broken", "Ten workers, one works", "The table full of nothing", "A 5 ms change that stopped the site"],
  },
  reference,
  quiz,
  footnote:
    "Inside a database, explained visually · The diagrams and the lab run one simulation with a query planner, row versions, locks and vacuum. Outcomes follow from the mechanics; sizes, costs and traffic are illustrative, and reading a page is counted as work for a core. Checked against the PostgreSQL 19 and MySQL 8.4 docs, December 2026.",
};
