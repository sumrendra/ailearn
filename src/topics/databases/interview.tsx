import { Drill, Prose } from "@/components/content";
import type { RefSection } from "../types";

export const drill: RefSection = {
  id: "interview-drill",
  title: "Interview drill",
  description: "The database questions senior backend interviews ask most: indexes, EXPLAIN, isolation levels, locks, vacuum and migrations, each with a 30-second answer and a follow-up.",
  body: (
    <Prose>
      <p>Answer out loud first, then open the answer. Each question links to the step or lab challenge where you can see it happen.</p>

      <Drill
        q="A query is slow in production. What do you do?"
        tests="Whether you measure before you change something."
        follow="It’s fast when you run it yourself. Why? (Other parameters: a big customer, a small one. Or the cores were busy with something else, or it waited for a lock. auto_explain logs the plan of the slow run itself.)"
        href="/databases/lab#c=missing-index"
        where="Lab: Ten million rows to show twenty"
      >
        First I ask whether it’s working or waiting: pg_stat_activity shows if it waits for a lock. If it works, I run EXPLAIN with ANALYZE and BUFFERS, with the parameters of the slow case. I look for the line that takes the time, for estimates
        far from reality, and for rows that are read and thrown away. Then I change one thing, usually an index, and measure again. pg_stat_statements tells me whether this is even the query worth fixing.
      </Drill>

      <Drill
        q="How do you choose the order of columns in an index?"
        tests="Whether you understand that an index is sorted."
        follow="Can (a, b) serve a query on b alone? (Usually not well. PostgreSQL 18 can skip through a if it has only a few different values. MySQL 8 has a similar skip scan. Don’t design for it.)"
        href="/databases/lab#c=column-order"
        where="Lab: Slow only for small shops"
      >
        Columns compared with equals first, then the one I sort by or compare with a range. For “newest payments of a shop” that’s shop_id, then created_at: all rows of the shop lie together, already in order. The other way round, the
        shop’s rows are spread over the whole index. It still looks fast for a big shop, and that’s why such mistakes survive testing.
      </Drill>

      <Drill
        q="Why does the database ignore my index?"
        tests="Knowing more than one reason."
        follow="Can you force it? (In MySQL with FORCE INDEX. PostgreSQL has no hints built in; enable_seqscan = off is for testing only. Better find out why the planner disagrees.)"
        href="/databases/lab#c=function"
        where="Lab: The index nobody uses"
      >
        Three groups. The query doesn’t ask for what’s in the index: a function on the column, a leading wildcard, another type, or the first column is missing. Or the index wouldn’t help: the query needs a large part of the table, so
        reading all of it is cheaper. Or the planner is misinformed: old statistics, or columns that depend on each other.
      </Drill>

      <Drill
        q="What does an index cost?"
        tests="The other half of the index question."
        follow="How do you find the useless ones? (idx_scan = 0 in pg_stat_user_indexes, over a long enough time, on the replicas too.)"
        href="/databases/lab#c=too-many"
        where="Lab: An index for every wish"
      >
        Every insert writes to every index, and an update does too, unless PostgreSQL can keep the new version on the same page and no indexed column changed. Indexes take disk space, compete for memory and give vacuum more to do. So I add one for a
        query that matters, and I look for unused and doubled ones from time to time.
      </Drill>

      <Drill
        q="Explain the isolation levels."
        tests="Anomalies instead of definitions. And that you name the database."
        follow="What does your current system use, and why is that enough? (Have an answer: “Read committed, and wherever a decision depends on a read, we lock or use one UPDATE.”)"
        href="/databases/reference/isolation"
        where="Reference: Isolation levels"
      >
        In PostgreSQL: read committed gives each statement the newest committed data, so two reads can differ, and read-then-write can lose an update. Repeatable read gives the whole transaction one snapshot, and it cancels me if I change a row
        that someone changed since. Write skew is still possible. Serializable stops that as well, at the price of cancelled transactions I have to retry. MySQL’s default is repeatable read, but it doesn’t report a lost update.
      </Drill>

      <Drill
        q="What is write skew? Give an example."
        tests="The question that separates senior answers from the rest."
        follow="What if there’s no row to lock, because the booking doesn’t exist yet? (Lock the parent row, use a unique or exclusion constraint, or SERIALIZABLE.)"
        href="/databases/lab#c=write-skew"
        where="Lab: Two checks passed, one rule broken"
      >
        Two transactions read the same data, each decides correctly, and each changes a different row. Together they break a rule that both had checked. For example, two withdrawals from two accounts that share one limit. No row is written
        twice, so repeatable read doesn’t notice. I lock everything the decision depends on with FOR UPDATE, or use SERIALIZABLE with a retry.
      </Drill>

      <Drill
        q="Optimistic or pessimistic locking?"
        tests="Whether you decide by how often there’s a conflict."
        follow="What does the user see on a conflict? (With optimistic locking, either a silent retry or “someone else changed this, please check”. That’s a product decision.)"
        href="/databases/explain#14"
        where="Explain: 30 for free"
      >
        Conflicts are rare, or a person thinks between reading and saving: optimistic, with a version column, and retry or ask. Conflicts are common, or the work is expensive to repeat: pessimistic, FOR UPDATE, short and always in the same
        order. If it’s just a counter or a balance, neither: one UPDATE that does the sum.
      </Drill>

      <Drill
        q="The app gets “could not serialize access” or “deadlock detected”. What do you do?"
        tests="Whether you know that some errors are normal."
        follow="Where does the retry go in Spring? (Outside @Transactional. Inside, it would repeat in a transaction that’s already cancelled.)"
        href="/databases/lab#c=retry"
        where="Lab: The safe setting that shows errors"
      >
        Both mean that the database cancelled one transaction to keep the data right, so the app runs it again from the start: codes 40001 and 40P01. A few tries with a random pause. For deadlocks I also fix the cause: lock rows in the same
        order everywhere. And I watch the rate. If one in ten needs a retry, the transactions are too long or fight over one row.
      </Drill>

      <Drill
        q="Would you build a queue in a database table?"
        tests="Pragmatism, and SKIP LOCKED."
        follow="When does it stop being enough? (Many consumers of the same event, replay, or tens of thousands of messages a second. Then Kafka.)"
        href="/databases/lab#c=queue"
        where="Lab: Ten workers, one works"
      >
        Often, yes. With FOR UPDATE SKIP LOCKED, each worker takes a different job. The job and the business data commit together, and a crash gives the job back. Jobs can run twice, so they have to be idempotent. I keep the table small, move finished
        jobs away, and watch for long transactions, because dead rows make such a table slow.
      </Drill>

      <Drill
        q="How do you change a table with 500 million rows without downtime?"
        tests="Real production experience."
        follow="And if the new column must be NOT NULL? (Add it with a default, which is instant since PostgreSQL 11. Or fill it in batches, add a CHECK … NOT VALID, validate it, then set NOT NULL.)"
        href="/databases/lab#c=release"
        where="Lab: A 5 ms change that stopped the site"
      >
        In small steps that old and new code can both live with: add, fill, switch, remove. Every step has a lock_timeout and is tried again, because a waiting ALTER TABLE blocks everyone behind it. Indexes are built CONCURRENTLY. Filling a
        column happens in batches of a few thousand rows with a commit in between, so locks stay short and replicas keep up.
      </Drill>

      <Drill
        q="What is vacuum, and when does it become a problem?"
        tests="Whether you’ve run PostgreSQL, not only used it."
        follow="What is transaction ID wraparound? (IDs have 32 bits. Vacuum has to freeze old rows before they’re used up. If it can’t for too long, the database stops taking writes. So alert on the age of the oldest transaction.)"
        href="/databases/lab#c=bloat"
        where="Lab: The table full of nothing"
      >
        An update leaves the old version in the table. Vacuum frees that space once no transaction can still see it. It becomes a problem when something holds it back: a session idle in transaction, an old replication slot, a report that runs for
        hours. Then tables and indexes grow, and queries step over dead rows. I set a timeout for idle transactions and tune autovacuum for the busiest tables.
      </Drill>

      <Drill
        q="How do you page through a million rows?"
        tests="A small question that shows habits."
        follow="Users want page numbers. (Allow the first 50 or so with OFFSET, and offer filters. Nobody reads page 4,000. An exact total is slow too: show an estimate.)"
        href="/databases/lab#c=deep-page"
        where="Lab: Page 900"
      >
        With keyset paging: remember the last row’s date and id, and ask for the rows after it, with an index in the same order. Every page costs the same, and new rows don’t shift the pages. OFFSET reads everything it skips.
      </Drill>

      <Drill
        q="SQL or NoSQL for this service? Why MySQL, why PostgreSQL?"
        tests="Reasons from your data, not fashion."
        follow="When is an LSM database such as Cassandra better? (Far more writes than one machine takes, reads by a known key, no transactions across rows.)"
        href="/databases/reference/engines"
        where="Reference: PostgreSQL, MySQL, B-tree and LSM"
      >
        For money and orders I start with a relational database: transactions, constraints, and queries I don’t know yet. One good machine takes thousands of transactions a second. PostgreSQL or MySQL is mostly a matter of what the team can run.
        PostgreSQL gives more index types and stricter isolation, MySQL has simple replication and a clustered primary key. I leave that path when one key pattern with huge write volume dominates.
      </Drill>

      <Drill
        q="You have “zero data loss” on your CV. How?"
        tests="Whether you know what COMMIT promises, and what it doesn’t."
        follow="What does it cost? (Each commit waits for the slowest replica that must answer. With two replicas and “any one of them”, one can fail without stopping you.)"
        href="/databases/explain#12"
        where="Explain: What COMMIT promises"
      >
        A commit is safe on one machine, because the WAL is on disk before the client gets its answer. If that machine is lost, what matters is whether a replica had it. So for money, commits wait for at least one synchronous replica in another
        zone. Backups plus the archived WAL protect against mistakes such as a wrong DELETE, because a replica copies those too. And we test the restore.
      </Drill>
    </Prose>
  ),
};
