import Link from "next/link";
import type { ReactNode } from "react";
import { Callout, Prose } from "@/components/content";
import type { QuizQuestion, RefSection } from "../types";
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

const c = (s: string) => <code>{s}</code>;
const b = (s: string) => <strong>{s}</strong>;

export const reference: RefSection[] = [
  drill,
  {
    id: "indexes",
    title: "Which index?",
    description: "Which index a query needs: column order, sorting, covering, partial and expression indexes, and the other index types in PostgreSQL.",
    body: (
      <Prose>
        <h3>From the query to the index</h3>
        <Table
          head={["The query", "The index", "Why"]}
          rows={[
            [c("WHERE shop_id = ?"), c("(shop_id)"), "Goes straight to the shop"],
            [c("WHERE shop_id = ? ORDER BY created_at DESC LIMIT 20"), c("(shop_id, created_at)"), "Already sorted, so it stops after 20. An index can be read in both directions"],
            [c("WHERE shop_id = ? AND status = ? AND created_at > ?"), c("(shop_id, status, created_at)"), "All columns with = first, the range last"],
            [<>The same, but you only read {c("amount")}</>, <>… {c("INCLUDE (amount)")}</>, "Never touches the table"],
            [<>{c("WHERE status = 'NEW'")}, and 1 row in 1,000 is NEW</>, <>{c("(created_at) WHERE status = 'NEW'")}</>, "A partial index: small, and cheap for all other rows. Not in MySQL"],
            [c("WHERE lower(email) = ?"), c("(lower(email))"), "The index holds the value the query asks for"],
            [c("WHERE a = ? OR b = ?"), <>{c("(a)")} and {c("(b)")}</>, "PostgreSQL combines two indexes with a bitmap"],
          ]}
        />
        <h3>When no index will help</h3>
        <ul>
          <li>The query needs a large part of the table. Reading it in one go is cheaper than thousands of single trips.</li>
          <li>The column has few values and you want a common one, such as {c("status = 'DONE'")}.</li>
          <li>The table is small. A few hundred rows fit on a handful of pages.</li>
        </ul>
        <h3>Other types in PostgreSQL</h3>
        <Table
          head={["Type", "For"]}
          rows={[
            [b("B-tree"), <>The default: =, {"<"}, {">"}, sorting, {c("LIKE 'abc%'")} (needs the C collation or {c("text_pattern_ops")})</>],
            [b("GIN"), "Many values per row: JSONB, arrays, full text, trigrams for text inside text"],
            [b("GiST"), "Ranges and geometry. Also “no two bookings may overlap” (exclusion constraint)"],
            [b("BRIN"), "Huge tables in order of time. Tiny, because it only notes the lowest and highest value per block of pages"],
            [b("Hash"), "Only =. Rarely worth it over a B-tree"],
          ]}
        />
        <Callout kind="pitfall" title="Foreign keys have no index">
          A foreign key doesn’t create an index in PostgreSQL. Without one on {c("payments.customer_id")}, deleting a customer reads the whole payments table. MySQL creates it for you.
        </Callout>
        <h3>Random keys</h3>
        <p>
          With a random UUID (version 4) as the primary key, each insert goes to a different page of the index, so the whole index has to stay in memory. Use one that grows with time, UUID version 7, built in since PostgreSQL 18 as{" "}
          {c("uuidv7()")}, or a {c("bigint")} identity. In MySQL it matters even more, because the table itself is sorted by the primary key.
        </p>
      </Prose>
    ),
  },
  {
    id: "explain",
    title: "Reading EXPLAIN",
    description: "What each line of EXPLAIN ANALYZE means, the signs of a bad plan and their fixes, and the same words in MySQL.",
    body: (
      <Prose>
        <pre>{`EXPLAIN (ANALYZE, BUFFERS)   -- since version 18, ANALYZE shows the buffers anyway
SELECT created_at, amount, status FROM payments
WHERE shop_id = 42 ORDER BY created_at DESC LIMIT 20;

Limit  (cost=… rows=20) (actual time=303.1..303.1 rows=20 loops=1)
  ->  Sort  (cost=… rows=10000) (actual … rows=20 loops=1)
        Sort Key: created_at DESC
        ->  Index Scan using payments_shop_idx on payments
              (cost=… rows=10000) (actual … rows=10000 loops=1)
              Index Cond: (shop_id = 42)
              Buffers: shared hit=812 read=9192`}</pre>
        <h3>The words</h3>
        <Table
          head={["PostgreSQL", "What it does", "MySQL"]}
          rows={[
            [b("Seq Scan"), "Reads the whole table", <>type: {c("ALL")}</>],
            [b("Index Scan"), "Finds entries in the index, fetches each row from the table", <>type: {c("ref")} or {c("range")}</>],
            [b("Index Only Scan"), "Everything comes from the index", <>Extra: {c("Using index")}</>],
            [b("Bitmap Heap Scan"), "Collects all hits first, then reads each page once, in order. For a medium number of rows", "—"],
            [b("Nested Loop"), "For each row on the outside, one lookup on the inside. Good for few rows", "The usual join"],
            [b("Hash Join"), "Puts the smaller side into a hash table. Good for many rows", c("hash join")],
            [b("Merge Join"), "Walks through two sorted inputs side by side", "—"],
            [b("Sort"), <>Sorts. “external merge Disk” means {c("work_mem")} was too small</>, <>Extra: {c("Using filesort")}</>],
          ]}
        />
        <h3>What’s wrong here?</h3>
        <Table
          head={["You see", "It means", "Try"]}
          rows={[
            [<>{c("rows=1")} expected, {c("rows=80000")} real</>, "The planner was misinformed", <>{c("ANALYZE")}, then {c("CREATE STATISTICS")} for columns that depend on each other</>],
            [<>{c("Rows Removed by Filter: 9999980")}</>, "It read far too much", "An index for that filter"],
            ["A Sort that reads 10,000 rows and passes on 20", "The index lacks the order", "Add the sort column to the index"],
            [<>{c("Heap Fetches: 48210")} in an Index Only Scan</>, "Vacuum hasn’t been there for a while", "VACUUM the table, and make autovacuum run more often"],
            [<>{c("loops=80000")} on the inside of a Nested Loop</>, "Time and rows are per loop: multiply", "A hash join, usually by fixing the estimate"],
            [<>{c("read=")} is high, {c("hit=")} is low</>, "The data comes from disk, not from memory", "Read less. Or more memory"],
            ["The plan is fine, and it’s still slow", "It waits: for a lock, a core or the network", <>{c("pg_stat_activity.wait_event")}</>],
          ]}
        />
        <Callout title="Catch the slow run itself">
          Turn on {c("auto_explain")} with a threshold such as 500 ms. It logs the plan of the run that was slow, with its real parameters. That’s the one you can’t reproduce later.
        </Callout>
      </Prose>
    ),
  },
  {
    id: "isolation",
    title: "Isolation levels",
    description: "Which anomalies each isolation level lets through in PostgreSQL and in MySQL, and what to use for which problem.",
    body: (
      <Prose>
        <h3>PostgreSQL</h3>
        <Table
          head={["Can this happen?", "Read committed (default)", "Repeatable read", "Serializable"]}
          rows={[
            [<>{b("Dirty read")}: you see what isn’t committed</>, "No", "No", "No"],
            [<>{b("Non-repeatable read")}: the same row changes between two reads</>, "Yes", "No", "No"],
            [<>{b("Phantom")}: new rows appear between two reads</>, "Yes", "No (the standard would allow it)", "No"],
            [<>{b("Lost update")}: read, then write over someone’s change</>, "Yes", "No: error 40001", "No: error 40001"],
            [<>{b("Write skew")}: both check, each changes another row</>, "Yes", b("Yes"), "No: error 40001"],
            ["What you have to do", "Lock, or one UPDATE", "Retry", "Retry"],
          ]}
        />
        <p>{c("READ UNCOMMITTED")} exists as a word, but behaves like read committed.</p>
        <h3>MySQL (InnoDB)</h3>
        <Table
          head={["Level", "What’s different"]}
          rows={[
            [<>{b("Repeatable read")} (default)</>, "Plain reads use a snapshot, but UPDATE and FOR UPDATE work on the newest version. A lost update is possible, without an error. FOR UPDATE on a range also locks the gaps, so nobody can insert there"],
            [b("Read committed"), "Close to PostgreSQL’s. Fewer gap locks, so fewer deadlocks. Many teams switch to it"],
            [b("Serializable"), "Every plain read becomes FOR SHARE inside a transaction. It waits and deadlocks where PostgreSQL would cancel at commit"],
          ]}
        />
        <h3>What to use for what</h3>
        <Table
          head={["Problem", "Do this"]}
          rows={[
            ["A counter, a balance, a stock", <>One statement: {c("SET x = x - ? WHERE id = ? AND x >= ?")}. Check the number of changed rows</>],
            ["Logic in your code decides about one row", <>{c("SELECT … FOR UPDATE")}, or a version column if conflicts are rare</>],
            ["A decision depends on several rows", <>{c("FOR UPDATE")} on all of them, in a fixed order. Or SERIALIZABLE with a retry</>],
            ["A decision depends on rows that don’t exist yet", "A unique or exclusion constraint, or lock the parent row, or SERIALIZABLE"],
            ["Create it once, even if called twice", <>A unique constraint and {c("INSERT … ON CONFLICT")}. See <Link href="/payments/reference">Payments</Link></>],
            ["A report from several queries", <>{c("REPEATABLE READ READ ONLY")}</>],
          ]}
        />
        <h3>Retry in Spring</h3>
        <pre>{`@Service
class TransferFacade {
  // outside: each try gets a new transaction and a new snapshot
  @Retryable(includes = ConcurrencyFailureException.class, maxRetries = 4, delay = 20, jitter = 20)
  void transfer(Transfer t) { transfers.execute(t); }
}

@Service
class Transfers {
  @Transactional(isolation = Isolation.SERIALIZABLE)
  void execute(Transfer t) { … }   // no e-mail, no HTTP call in here
}`}</pre>
        <p>This is the annotation from Spring Framework 7. In older versions it comes from the Spring Retry library, with other parameter names.</p>
      </Prose>
    ),
  },
  {
    id: "locks",
    title: "Locks and safe migrations",
    description: "Which statement blocks which, how to find who blocks whom, and how to change a big table without stopping the site.",
    body: (
      <Prose>
        <h3>Who blocks whom</h3>
        <Table
          head={["Statement", "Reads", "Writes", "How long"]}
          rows={[
            [<>{c("UPDATE")}, {c("DELETE")}, {c("FOR UPDATE")}</>, "go on", "wait only for the same row", "until COMMIT"],
            [<>{c("CREATE INDEX")}</>, "go on", b("blocked"), "the whole build"],
            [<>{c("CREATE INDEX CONCURRENTLY")}</>, "go on", "go on", "takes longer. Not inside a transaction"],
            [<>{c("ALTER TABLE … ADD COLUMN")}</>, b("blocked"), b("blocked"), "a moment, plus the wait for the lock"],
            [<>{c("ALTER TABLE … ALTER TYPE")}</>, b("blocked"), b("blocked"), "usually rewrites the whole table"],
            [<>{c("VACUUM")}, {c("ANALYZE")}</>, "go on", "go on", "—"],
            [<>{c("VACUUM FULL")}, plain {c("REPACK")}</>, b("blocked"), b("blocked"), "rewrites the whole table"],
          ]}
        />
        <Callout kind="pitfall" title="The queue behind ALTER TABLE">
          Even the quick ones are dangerous. While ALTER TABLE waits for one long query, everybody else waits behind it. {c("lock_timeout")} is off by default.
        </Callout>
        <h3>A migration that nobody notices</h3>
        <pre>{`-- 1. a new column: quick, but give up if you can't have the lock
SET lock_timeout = '2s';
ALTER TABLE payments ADD COLUMN fee_cents bigint;

-- 2. fill it, in batches, each with its own COMMIT
UPDATE payments SET fee_cents = 0
WHERE id BETWEEN ? AND ? AND fee_cents IS NULL;

-- 3. the rule, without a long lock
ALTER TABLE payments ADD CONSTRAINT fee_set CHECK (fee_cents IS NOT NULL) NOT VALID;
ALTER TABLE payments VALIDATE CONSTRAINT fee_set;

-- 4. an index, in a migration of its own, outside a transaction
CREATE INDEX CONCURRENTLY payments_fee_idx ON payments (fee_cents);`}</pre>
        <p>
          If the concurrent build fails, an invalid index stays behind. It’s written to, but never used. Drop it and start again. In MySQL, ask for {c("ALGORITHM=INSTANT")} or {c("ALGORITHM=INPLACE, LOCK=NONE")}: the statement then fails
          if it can’t do it that way, and set {c("lock_wait_timeout")}, because its default is a year.
        </p>
        <h3>Everything stands still. Who’s blocking?</h3>
        <pre>{`SELECT a.pid, now() - a.xact_start AS open_for, a.state,
       pg_blocking_pids(a.pid) AS blocked_by, left(a.query, 60)
FROM pg_stat_activity a
WHERE a.wait_event_type = 'Lock' OR a.state = 'idle in transaction'
ORDER BY a.xact_start;

SELECT pg_cancel_backend(4711);      -- stops its query
SELECT pg_terminate_backend(4711);   -- ends the session, and its transaction`}</pre>
        <h3>Deadlocks</h3>
        <p>
          Two transactions hold what the other one wants. PostgreSQL looks after 1 s and cancels one of them (40P01). MySQL looks at once. Lock in a fixed order, keep transactions short, and retry. See{" "}
          <Link href="/spring-boot/lab#c=deadlock">Two carts, opposite order</Link>.
        </p>
      </Prose>
    ),
  },
  {
    id: "health",
    title: "Settings and health checks",
    description: "PostgreSQL settings that are off or too high by default, and the queries that show slow statements, unused indexes, bloat and old transactions.",
    body: (
      <Prose>
        <h3>Defaults worth changing</h3>
        <Table
          head={["Setting", "Default", "Common choice"]}
          rows={[
            [c("statement_timeout"), "off", "a few seconds for the app’s user, more for reports"],
            [c("lock_timeout"), "off", "1 to 5 s, and always in migrations"],
            [c("idle_in_transaction_session_timeout"), "off", "10 to 60 s"],
            [c("autovacuum_vacuum_scale_factor"), "0.2 (20% of the table)", "0.01 to 0.05 for big, busy tables"],
            [c("autovacuum_analyze_scale_factor"), "0.1", "0.02 for big tables"],
            [c("shared_buffers"), "128 MB", "about a quarter of the memory"],
            [c("work_mem"), "4 MB", "16 to 64 MB. Counts per sort, not per connection"],
            [c("random_page_cost"), "4", "1.1 on SSDs. Otherwise the planner avoids indexes"],
          ]}
        />
        <h3>Three queries to know</h3>
        <pre>{`-- where the time goes (needs pg_stat_statements)
SELECT round(total_exec_time) AS ms, calls, round(mean_exec_time, 1) AS avg, left(query, 80)
FROM pg_stat_statements ORDER BY total_exec_time DESC LIMIT 10;

-- indexes nobody uses
SELECT relname, indexrelname, pg_size_pretty(pg_relation_size(indexrelid))
FROM pg_stat_user_indexes WHERE idx_scan = 0
ORDER BY pg_relation_size(indexrelid) DESC;

-- dead rows, and when vacuum was last there
SELECT relname, n_live_tup, n_dead_tup, last_autovacuum
FROM pg_stat_user_tables ORDER BY n_dead_tup DESC LIMIT 10;`}</pre>
        <h3>What to alert on</h3>
        <ul>
          <li>The oldest open transaction: over 5 minutes, someone should look.</li>
          <li>Sessions waiting for a lock, and cores in use.</li>
          <li>Replication lag, and the size of WAL kept for replication slots. An abandoned slot fills the disk.</li>
          <li>The age of the oldest transaction ID. Long before it gets critical, PostgreSQL vacuums by force.</li>
          <li>Free disk space. A full disk stops a database completely.</li>
        </ul>
        <p>
          The number of connections is a subject of its own: see <Link href="/spring-boot/lab#c=bigger-pool">A bigger pool made it slower</Link>. Replicas and shards are in <Link href="/system-design/explain">How systems scale</Link>.
        </p>
      </Prose>
    ),
  },
  {
    id: "engines",
    title: "PostgreSQL, MySQL, B-tree and LSM",
    description: "How PostgreSQL and MySQL store rows, how B-tree and LSM storage engines differ, and which one fits which workload.",
    body: (
      <Prose>
        <h3>PostgreSQL and MySQL</h3>
        <Table
          head={["", "PostgreSQL", "MySQL (InnoDB)"]}
          rows={[
            ["Where the rows are", "In a pile. Every index points to the row’s place", "In the primary key’s tree. Other indexes hold the primary key and look it up there"],
            ["So", "All indexes are equal", "Reads by primary key are very fast. A long primary key makes every index bigger"],
            ["Old versions", "In the table. Vacuum removes them", "In the undo log. Purge removes them. A long transaction holds that back as well"],
            ["Default isolation", "Read committed", "Repeatable read"],
            ["Conflicts", "Reported as error 40001 from repeatable read upwards", "Mostly by waiting. Gap locks on ranges"],
            ["Stronger at", "Index types, JSONB, extensions, DDL inside a transaction", "Simple replication, many short lookups by key"],
          ]}
        />
        <h3>B-tree and LSM</h3>
        <p>
          A B-tree changes a page in its place. An LSM tree (log-structured merge tree) never does: it collects writes in memory, writes them out as sorted files, and merges those files later. Cassandra, RocksDB and ScyllaDB work like this.
        </p>
        <Table
          head={["", "B-tree", "LSM"]}
          rows={[
            ["Used by", "PostgreSQL, MySQL, Oracle", "Cassandra, RocksDB, ScyllaDB, HBase"],
            ["A write", "Finds the page and changes it: random access", "Goes to memory and a log: always at the end"],
            ["A read", "One path down the tree", "May look into several files. A Bloom filter says which ones to skip"],
            ["Price", "Pages half full, random writes", "Merging in the background (compaction) uses disk and CPU"],
            ["Range queries", "Good", "Good within one partition"],
            ["Deleting", "Marks the row, cleans up later", "Writes a tombstone. Many of them make reads slow"],
            ["Choose it for", "Most services: reads, updates, transactions", "Very many writes: events, metrics, chat messages"],
          ]}
        />
        <Callout kind="insight" title="What they share">
          Both put a log in front, so a commit is one write at the end of a file. The difference is what happens afterwards: a B-tree tidies up at once, an LSM tree later and in bulk.
        </Callout>
      </Prose>
    ),
  },
  {
    id: "glossary",
    title: "Glossary",
    description: "The words of this topic, each in one or two plain sentences.",
    body: (
      <Prose>
        <dl>
          <dt>Bloat</dt>
          <dd>Space in a table or an index taken up by dead rows, or left empty after them.</dd>
          <dt>B-tree</dt>
          <dd>A wide, flat, sorted tree. The standard index.</dd>
          <dt>Covering index</dt>
          <dd>An index that holds all columns a query needs.</dd>
          <dt>Dead row</dt>
          <dd>An old version that no transaction needs any more.</dd>
          <dt>Gap lock</dt>
          <dd>MySQL: a lock on the space between two index entries, so nobody can insert there.</dd>
          <dt>Hash join</dt>
          <dd>Puts one side of the join into a hash table and looks up the other side in it.</dd>
          <dt>Isolation level</dt>
          <dd>How much a transaction may notice of others that run at the same time.</dd>
          <dt>Keyset paging</dt>
          <dd>Asks for the rows after the last one seen, instead of skipping a number of rows.</dd>
          <dt>Lost update</dt>
          <dd>Two transactions read the same value, and the second overwrites the first one’s change.</dd>
          <dt>MVCC</dt>
          <dd>Several versions of a row at once, so readers and writers don’t wait for each other.</dd>
          <dt>Page</dt>
          <dd>The unit a database reads and writes: 8 KB in PostgreSQL, 16 KB in MySQL.</dd>
          <dt>Planner</dt>
          <dd>The part that decides how to run a query, also called the optimizer.</dd>
          <dt>Serialization failure</dt>
          <dd>Error 40001. The transaction was cancelled to keep the data right. Run it again.</dd>
          <dt>Snapshot</dt>
          <dd>The committed data as of one moment. A transaction or a statement reads from it.</dd>
          <dt>Vacuum</dt>
          <dd>Frees the space of dead rows, and keeps the visibility map up to date.</dd>
          <dt>WAL</dt>
          <dd>Write-ahead log. A change is safe once it’s in here.</dd>
          <dt>Write skew</dt>
          <dd>Two transactions check the same rule, change different rows, and together break it.</dd>
        </dl>
      </Prose>
    ),
  },
];

export const quiz: QuizQuestion[] = [
  {
    label: "Column order",
    question: "The query: WHERE tenant_id = ? AND status = ? AND due_date < ? ORDER BY due_date. Which index?",
    options: [
      { text: "(due_date, tenant_id, status)", why: "The date is a range, so everything after it is scattered. It would walk through the due items of all tenants." },
      { text: "(tenant_id, status, due_date)", why: "Both = columns first, then the range, which is also the order you want.", right: true },
      { text: "Three indexes, one per column", why: "PostgreSQL can combine them, but it reads far more, and the result isn’t in order." },
    ],
  },
  {
    label: "Plans",
    question: "In a plan you see: Nested Loop, expected rows=3, actual rows=250,000. The query takes a minute. What do you try first?",
    options: [
      { text: "Add an index to the inner table", why: "The inner side probably has one. The trouble is that it’s used 250,000 times." },
      { text: "ANALYZE the tables", why: "The planner believed in 3 rows. With the right number it would choose a hash join.", right: true },
      { text: "Give the database more memory", why: "It would do the same 250,000 lookups, slightly faster." },
    ],
  },
  {
    label: "Unused index",
    question: "There’s an index on created_at. WHERE date(created_at) = '2026-12-23' reads the whole table. What’s the best fix?",
    options: [
      { text: "created_at >= '2026-12-23' AND created_at < '2026-12-24'", why: "The column stands alone, so the existing index works.", right: true },
      { text: "Run ANALYZE", why: "The planner isn’t misinformed. The index doesn’t contain date(created_at)." },
      { text: "Create the index again", why: "A new one would hold the same values: full timestamps, not dates." },
    ],
  },
  {
    label: "Isolation",
    question: "PostgreSQL, REPEATABLE READ. Two doctors are on call, and at least one has to stay. Both click “go off call” at once. Each transaction counts 2 doctors, then updates its own row. Result?",
    options: [
      { text: "One gets a serialization error", why: "Only if both changed the same row. They change different ones." },
      { text: "The second waits for the first", why: "Different rows, so there’s no lock to wait for." },
      { text: "Nobody is on call", why: "That’s write skew. SERIALIZABLE, or FOR UPDATE on all rows of the shift, prevents it.", right: true },
    ],
  },
  {
    label: "Retry",
    question: "You catch error 40001 and want to try again. What do you repeat?",
    options: [
      { text: "The last UPDATE", why: "The transaction is already cancelled, and the UPDATE used a value from the old snapshot." },
      { text: "The whole transaction, with all its reads", why: "Only a new snapshot has the other one’s change in it.", right: true },
      { text: "Nothing: the database repeats it", why: "It can’t. It doesn’t know what your code worked out between the statements." },
    ],
  },
  {
    label: "Locks",
    question: "During a deployment, all queries on one table hang, plain SELECTs too. The CPU is idle. What’s most likely?",
    options: [
      { text: "An ALTER TABLE waits for a long query, and everyone else waits behind it", why: "It needs the table for itself. The wait is long, the change is not. lock_timeout prevents it.", right: true },
      { text: "The new column needs an index", why: "A missing index makes the CPU busy. This one is idle." },
      { text: "Readers are blocked by an UPDATE", why: "With MVCC, readers never wait for an UPDATE." },
    ],
  },
  {
    label: "Vacuum",
    question: "A table has 5,000 live rows and is 40 GB. Autovacuum ran a minute ago. What do you look for?",
    options: [
      { text: "A transaction that has been open for hours", why: "Vacuum ran, but it may only remove what no open transaction could still see.", right: true },
      { text: "A missing index", why: "An index doesn’t change the size of the table." },
      { text: "A bigger autovacuum_naptime", why: "That would make it run less often." },
    ],
  },
  {
    label: "Queue",
    question: "20 workers take jobs with SELECT … FOR UPDATE SKIP LOCKED LIMIT 1. One worker crashes in the middle of a job. What happens to it?",
    options: [
      { text: "It’s lost", why: "It was never marked as done. The row is still there." },
      { text: "It stays locked until someone cleans up", why: "A lock ends with its transaction, and that ends when the connection breaks." },
      { text: "Another worker takes it, so the job may run twice", why: "The lock is gone and the state is still NEW. What the first worker already did outside the database stays done, so make jobs idempotent.", right: true },
    ],
  },
];
