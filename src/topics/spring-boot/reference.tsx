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
    id: "transactional",
    title: "@Transactional cheat sheet",
    description: "When @Transactional does nothing, when it commits by surprise, what each propagation and isolation level does, and where to put it.",
    body: (
      <Prose>
        <h3>When it silently does nothing</h3>
        <Table
          head={["Situation", "Why", "Do this"]}
          rows={[
            [<>Called with {c("this.")} from the same class</>, "The proxy isn’t involved", <>Move it to another bean, or use {c("TransactionTemplate")}</>],
            ["The method is private or final", "The proxy can’t override it", "Make it public, or at least visible to the package"],
            [<>The object was made with {c("new")}</>, "It isn’t a Spring bean", "Inject it"],
            [<>Work handed to another thread ({c("@Async")}, {c("CompletableFuture")})</>, "A transaction belongs to one thread", "Start a new transaction over there, after the first has committed"],
          ]}
        />
        <h3>When it commits, and you expected a rollback</h3>
        <Table
          head={["Situation", "Do this"]}
          rows={[
            ["A checked exception was thrown", <>{c("rollbackFor = Exception.class")}, or the global setting below</>],
            ["You caught the exception inside the method", <>Throw it again, or call {c("setRollbackOnly()")}</>],
            ["The method had already called another service", "Nothing can roll that back. You need an undo step: see Microservices, sagas"],
          ]}
        />
        <pre>{`@Configuration
@EnableTransactionManagement(rollbackOn = RollbackOn.ALL_EXCEPTIONS)   // Spring 6.2 and later
class TransactionConfig {}`}</pre>
        <h3>Propagation: what if a transaction is already running?</h3>
        <Table
          head={["Value", "One is running", "None is running", "Used for"]}
          rows={[
            [<>{b("REQUIRED")} (default)</>, "Joins it", "Starts one", "Nearly everything"],
            [b("REQUIRES_NEW"), "Pauses it, starts another on a second connection", "Starts one", "A row that must survive a rollback. Watch the pool size"],
            [b("NESTED"), "Sets a savepoint in it", "Starts one", "Undoing only a part. Works with plain JDBC, usually not with JPA"],
            [b("SUPPORTS"), "Joins it", "Runs without", "Rare"],
            [b("MANDATORY"), "Joins it", "Throws", "“Never call this on its own”"],
            [b("NOT_SUPPORTED"), "Pauses it, runs without", "Runs without", "Rare. The paused one keeps its connection"],
            [b("NEVER"), "Throws", "Runs without", "Rare"],
          ]}
        />
        <Callout title="UnexpectedRollbackException">
          <p>
            An inner method with REQUIRED threw, you caught it, and the commit failed anyway. Both shared one transaction, and the inner proxy had marked it rollback-only. See{" "}
            <Link href="/spring-boot/explain#15">You caught it, and it still failed</Link>.
          </p>
        </Callout>
        <h3>Isolation: what can I see of others?</h3>
        <Table
          head={["Level", "Still possible", "Notes"]}
          rows={[
            [b("READ COMMITTED"), "A row changes between two reads; lost updates", "Default in PostgreSQL, Oracle and SQL Server"],
            [b("REPEATABLE READ"), "Depends on the database", "Default in MySQL. In PostgreSQL a conflicting update fails, and you retry"],
            [b("SERIALIZABLE"), "Nothing: as if one after another", "Transactions may fail, so a retry is part of the design"],
          ]}
        />
        <p>
          What each level lets through, step by step: <Link href="/databases/explain#13">Two transactions at once</Link>.
        </p>
        <h3>Good habits</h3>
        <ul>
          <li>Put it on service methods: one business action is one transaction. Not on controllers.</li>
          <li>No HTTP calls, no sending of emails, no waiting inside.</li>
          <li>
            {c("readOnly = true")} for reads: Hibernate skips checking for changes, and it can be used to route to a read replica.
          </li>
          <li>
            Do things that must happen only after success in {c("@TransactionalEventListener")}, which runs after the commit by default.
          </li>
        </ul>
      </Prose>
    ),
  },
  {
    id: "jpa-and-pool",
    title: "JPA and the connection pool",
    description: "How Hibernate’s session works, ways to fix N+1 queries, optimistic and pessimistic locking, and the HikariCP settings that matter.",
    body: (
      <Prose>
        <h3>What Hibernate does behind your back</h3>
        <ul>
          <li>
            <strong>Persistence context:</strong> within one transaction, each row is one Java object. Load it twice, and you get the same object.
          </li>
          <li>
            <strong>Dirty checking:</strong> change a loaded entity, and the UPDATE is sent at the end by itself. You don’t need {c("save()")}.
          </li>
          <li>
            <strong>Flush:</strong> SQL is sent late, at the commit or before a query that needs it. So a broken constraint may show up on a line that looks innocent.
          </li>
          <li>
            <strong>Lazy loading:</strong> works only while the session is open. After that: {c("LazyInitializationException")}.
          </li>
        </ul>
        <h3>Fixing N+1</h3>
        <Table
          head={["Way", "Good for", "Watch out"]}
          rows={[
            [c("JOIN FETCH"), "One list per parent", "Not together with paging: the page is cut in memory. Two lists at once multiply the rows"],
            [c("@EntityGraph"), "The same, on a repository method", "The same"],
            [c("hibernate.default_batch_fetch_size"), "Paging, or several lists", "A few queries instead of one. Fine in practice"],
            ["DTO projection", "Read-only pages", "You can’t change and save what you loaded. It’s the fastest"],
            [c("FetchType.EAGER"), "Hardly ever", "Loads always, and a JPQL query still runs N+1"],
          ]}
        />
        <p>
          Many-to-one relations are EAGER by default in JPA. Set them to {c("LAZY")}, and fetch on purpose.
        </p>
        <h3>Two people edit the same row</h3>
        <Table
          head={["", "Optimistic", "Pessimistic"]}
          rows={[
            [b("How"), <>{c("@Version")} column, checked in the UPDATE</>, <>{c("@Lock(PESSIMISTIC_WRITE)")}, which is {c("SELECT … FOR UPDATE")}</>],
            [b("The second one"), "fails, and has to retry", "waits"],
            [b("Good when"), "conflicts are rare, or a person edits for minutes", "conflicts are common, and the work is short"],
            [b("Risk"), "many retries under load", "waiting, and deadlocks"],
          ]}
        />
        <h3>HikariCP settings</h3>
        <Table
          head={["Setting", "Default", "Advice"]}
          rows={[
            [c("maximum-pool-size"), "10", "Start with (database cores × 2) + 1. Multiply by the number of pods, and compare with the database’s limit"],
            [c("connection-timeout"), "30 s", "2 to 3 s. Nobody waits 30 s for a page"],
            [c("leak-detection-threshold"), "0 (off)", "2 s or more while you search. It logs who took the connection"],
            [c("max-lifetime"), "30 min", "A bit shorter than the limit of the database or firewall"],
          ]}
        />
        <pre>{`spring:
  jpa:
    open-in-view: false
    properties:
      hibernate.default_batch_fetch_size: 50
  datasource:
    hikari:
      maximum-pool-size: 10
      connection-timeout: 3000
      leak-detection-threshold: 5000`}</pre>
        <p>
          <strong>Metrics to watch:</strong> {c("hikaricp.connections.pending")} should be 0 nearly always. {c("hikaricp.connections.usage")} shows how long each request keeps one.
        </p>
      </Prose>
    ),
  },
  {
    id: "threads",
    title: "Threads and virtual threads",
    description: "Tomcat’s limits, Little’s law, platform against virtual threads, pinning, @Async and its executor, and the right tool for shared data in Java.",
    body: (
      <Prose>
        <h3>What happens to request number 201</h3>
        <Table
          head={["Setting", "Default", "Meaning"]}
          rows={[
            [c("server.tomcat.threads.max"), "200", "Requests worked on at once. No effect with virtual threads"],
            [c("server.tomcat.max-connections"), "8192", "Open connections. Those without a thread wait here"],
            [c("server.tomcat.accept-count"), "100", "Queue after that. When it’s full, new clients are refused or time out"],
          ]}
        />
        <p>
          <strong>Little’s law:</strong> threads in use = requests per second × seconds per request. 100 per second at 0.5 s is 50 threads. If the time goes up to 3 s, it’s 300.
        </p>
        <h3>Platform or virtual?</h3>
        <Table
          head={["", "Platform thread", "Virtual thread"]}
          rows={[
            [b("Is"), "a thread of the operating system", "a Java object, run by a few carrier threads"],
            [b("Memory"), "its own stack outside the heap, up to 1 MB by default", "a small stack on the heap that grows when needed"],
            [b("While it waits"), "blocked, and unavailable", "steps off, so its carrier runs another one"],
            [b("Good for"), "calculating", "waiting: databases, HTTP calls, files"],
            [b("Pool them?"), "yes", "no. Create one per task, and limit with a semaphore instead"],
          ]}
        />
        <h3>Before you turn on virtual threads</h3>
        <ul>
          <li>Java 25 if you can. On Java 21, {c("synchronized")} around a blocking call pins the carrier.</li>
          <li>Set limits on what you call: {c("@ConcurrencyLimit")} (Spring Framework 7) or a bulkhead. The thread pool no longer does it for you.</li>
          <li>Large objects in a {c("ThreadLocal")} now exist once per request, not 200 times. Remove them.</li>
          <li>Test with a slow dependency, not only with a high request rate.</li>
        </ul>
        <h3>@Async</h3>
        <ul>
          <li>It needs {c("@EnableAsync")}, and works through a proxy: no calls with {c("this.")}.</li>
          <li>
            Spring Boot’s default executor has 8 core threads and an <strong>unlimited queue</strong>, so work can pile up in memory unseen. Set {c("spring.task.execution.pool.queue-capacity")}. With virtual threads on, each task
            gets its own.
          </li>
          <li>An exception in a {c("void")} method is only logged. Return a {c("CompletableFuture")} if you care.</li>
          <li>The transaction doesn’t come along. If the task is lost in a crash, it’s gone: use an outbox for work that matters.</li>
        </ul>
        <h3>Shared data inside one JVM</h3>
        <Table
          head={["Tool", "Gives you", "Example"]}
          rows={[
            [c("volatile"), "Everyone sees the latest value. Not safe for count++", "a stop flag"],
            [c("AtomicInteger"), "One safe read-change-write", "a counter"],
            [c("ConcurrentHashMap"), <>A map for many threads. Use {c("computeIfAbsent")}, not get then put</>, "a small cache"],
            [c("synchronized"), "One thread at a time, for a block", "two fields that belong together"],
            [c("ReentrantLock"), <>The same, plus {c("tryLock")} with a timeout</>, "when you’d rather give up than wait"],
          ]}
        />
        <p>With more than one pod, none of these protect data in the database.</p>
      </Prose>
    ),
  },
  {
    id: "memory",
    title: "Memory and finding the problem",
    description: "What’s in a Java container’s memory, the flags worth setting, choosing a garbage collector, and the tools for slow, stuck and dying services.",
    body: (
      <Prose>
        <h3>What fills the container</h3>
        <Table
          head={["Part", "Grows with", "Limit it with"]}
          rows={[
            [b("Heap"), "your objects", c("-XX:MaxRAMPercentage")],
            [b("Thread stacks"), "platform threads", <>fewer threads, or {c("-Xss")}</>],
            [b("Metaspace"), "loaded classes", c("-XX:MaxMetaspaceSize")],
            [b("Code cache"), "compiled methods", c("-XX:ReservedCodeCacheSize")],
            [b("Direct buffers"), "network libraries such as Netty", c("-XX:MaxDirectMemorySize")],
          ]}
        />
        <h3>A sensible start for a 1 GB container</h3>
        <pre>{`-XX:MaxRAMPercentage=75              # the default is 25
-XX:+UseG1GC                         # before Java 27, a small container may get Serial GC
-XX:+HeapDumpOnOutOfMemoryError
-XX:HeapDumpPath=/dumps              # a volume that survives the restart
-XX:+ExitOnOutOfMemoryError          # die, and let Kubernetes restart it`}</pre>
        <p>
          Before Java 27, the JVM picked the Serial collector if it saw fewer than 2 CPUs or less than 1792 MB of memory. Its long pauses surprise people in small pods.
        </p>
        <h3>Which garbage collector?</h3>
        <Table
          head={["GC", "Pauses", "Choose it for"]}
          rows={[
            [b("G1"), "usually tens of ms, up to a target of 200 ms", "most services"],
            [b("ZGC"), "under 1 ms", "large heaps, or a strict p99. Costs some CPU and memory"],
            [b("Parallel"), "long", "batch jobs: the most work done in total"],
            [b("Serial"), "long", "very small containers and command-line tools"],
          ]}
        />
        <h3>Symptom to tool</h3>
        <Table
          head={["You see", "Use", "Look for"]}
          rows={[
            ["Slow, low CPU", <>{c("jcmd <pid> Thread.print")}, three times</>, "many threads on the same line"],
            ["Slow, high CPU", "Flight Recorder or async-profiler, as a flame graph", "the widest bar; GC threads"],
            ["Memory climbs after each GC", "Heap dump, opened in Eclipse MAT", "the dominator tree"],
            ["OutOfMemoryError", "The same, from the automatic dump", "a map, list or cache that’s too large"],
            ["OOMKilled, exit code 137", <>{c("jcmd <pid> VM.native_memory")}</>, "what’s outside the heap. Start with -XX:NativeMemoryTracking=summary"],
            ["Pauses", <>{c("-Xlog:gc*")}</>, "how often, how long, and how much is left"],
          ]}
        />
        <Callout title="Careful in production">
          <p>A heap dump stops the app while it’s written, and it contains everything in memory: passwords, tokens and customer data. Take the pod out of traffic first, and treat the file as secret.</p>
        </Callout>
      </Prose>
    ),
  },
  {
    id: "spring-basics",
    title: "Spring basics they still ask",
    description: "Beans and their life, dependency injection, auto-configuration, filters and interceptors, configuration order, error handling and test slices.",
    body: (
      <Prose>
        <h3>What does Spring Boot add to Spring?</h3>
        <p>
          <strong>Spring</strong> creates your objects and connects them. <strong>Spring Boot</strong> adds a web server inside the jar, starters with versions that fit together, sensible defaults through auto-configuration, and health and metrics with Actuator.
        </p>
        <h3>How auto-configuration works</h3>
        <ol>
          <li>
            {c("@SpringBootApplication")} is three annotations: {c("@Configuration")}, {c("@ComponentScan")} and {c("@EnableAutoConfiguration")}.
          </li>
          <li>The last one reads a list of configuration classes from every jar.</li>
          <li>
            Each has conditions: {c("@ConditionalOnClass")} (is Hibernate there?), {c("@ConditionalOnMissingBean")} (did you define your own?).
          </li>
          <li>So your own bean always wins. Start with {c("--debug")} to see what was chosen and why.</li>
        </ol>
        <h3>The life of a bean</h3>
        <p>
          Created → dependencies injected → {c("@PostConstruct")} → wrapped in a proxy if needed → in use → {c("@PreDestroy")} at shutdown. So {c("@Transactional")} doesn’t work inside {c("@PostConstruct")}: the proxy isn’t there yet. Use an{" "}
          {c("ApplicationReadyEvent")} listener.
        </p>
        <h3>Short answers</h3>
        <Table
          head={["Question", "Answer"]}
          rows={[
            ["Why constructor injection?", "Fields can be final, a missing dependency fails at startup, and a test can just call new"],
            ["Two beans of the same type?", <>{c("@Primary")} for the usual one, {c("@Qualifier")} to pick by name, or inject a {c("List")} of all</>],
            ["Circular dependency?", "Forbidden by default in Spring Boot. Move the shared part into a third bean"],
            ["Bean scopes?", "singleton (default), prototype, and for the web: request and session"],
            [<>{c("@Component")}, {c("@Service")}, {c("@Repository")}?</>, "The same thing with different names. @Repository also translates database exceptions into Spring’s"],
            ["Filter, interceptor or aspect?", "Filter: before Spring MVC, for every request (security). Interceptor: knows the controller. Aspect: around any bean method"],
            ["Which configuration wins?", "Command line, then environment variables, then application-prod.yml, then application.yml"],
            ["Errors in one place?", <>{c("@RestControllerAdvice")} with {c("@ExceptionHandler")}, returning a {c("ProblemDetail")}</>],
          ]}
        />
        <h3>Tests: as small as possible</h3>
        <Table
          head={["What", "Starts", "For"]}
          rows={[
            ["Plain JUnit", "nothing", "business rules. Most of your tests"],
            [c("@WebMvcTest"), "the web layer", "JSON, validation, status codes, security rules"],
            [c("@DataJpaTest"), "JPA and a database", "queries. Use Testcontainers with your real database, not H2"],
            [c("@SpringBootTest"), "everything", "a few complete flows"],
          ]}
        />
        <p>
          {c("@DataJpaTest")} wraps each test in a transaction and rolls it back, so it hides exactly the transaction bugs of this topic. Test those with {c("@SpringBootTest")} and without {c("@Transactional")} on the test.
        </p>
      </Prose>
    ),
  },
  {
    id: "java-questions",
    title: "Java questions they still ask",
    description: "HashMap, equals and hashCode, immutability, String, exceptions, streams, and what Java 17, 21 and 25 added, in short answers.",
    body: (
      <Prose>
        <h3>How does a HashMap work?</h3>
        <p>
          It’s an array of buckets. The key’s {c("hashCode()")} picks the bucket, and {c("equals()")} finds the entry in it. Entries in the same bucket form a list, which turns into a tree when it gets long (8 entries, in a table of at least 64). At 75% full
          the array doubles. So a lookup takes constant time, unless many keys share a hash. It isn’t safe for several threads: use {c("ConcurrentHashMap")}, which locks one bucket at a time.
        </p>
        <h3>equals and hashCode</h3>
        <p>
          Equal objects must have equal hash codes. Override one without the other, and a {c("HashSet")} holds “the same” object twice. Changing a field that’s part of the hash after you’ve put the object in a map means you won’t find it again. A {c("record")} gets both right. For JPA entities, compare by ID, and
          remember that a new entity has none yet.
        </p>
        <h3>Why make objects immutable?</h3>
        <p>
          Nobody can change them behind your back, so they’re safe to share between threads, to cache and to use as map keys. That’s why {c("String")} is immutable. A {c("record")} is the short way, but it’s shallow: copy a list you receive with {c("List.copyOf()")}.
        </p>
        <h3>Short answers</h3>
        <Table
          head={["Question", "Answer"]}
          rows={[
            [<>{c("==")} or {c("equals()")}?</>, "Same object, or same content"],
            ["Checked or unchecked exception?", "Checked: the caller has to deal with it. Unchecked: a bug, or nothing the caller can do. Spring rolls back only on the second kind by default"],
            [<>{c("ArrayList")} or {c("LinkedList")}?</>, "ArrayList, practically always: its elements lie next to each other in memory"],
            [<>{c("Optional")}?</>, "As a return type for “maybe nothing”. Not for fields or parameters"],
            [<>{c("map")} or {c("flatMap")}?</>, "One result per element, or a stream per element, joined into one"],
            ["Parallel streams in a web app?", "Better not. All requests share one small pool, so one blocking task slows the rest"],
            [<>{c("StringBuilder")} or {c("+")}?</>, "+ is fine on one line. StringBuilder in a loop"],
          ]}
        />
        <h3>What’s new, by long-term release</h3>
        <Table
          head={["Version", "Know these"]}
          rows={[
            [b("17"), <>Records, sealed classes, text blocks, {c("switch")} as an expression, pattern matching for {c("instanceof")}. The minimum for Spring Boot 3 and 4</>],
            [b("21"), <>Virtual threads, pattern matching in {c("switch")}, record patterns, {c("getFirst()")} and {c("getLast()")} on lists</>],
            [b("25"), <>No more pinning in {c("synchronized")} (since 24), scoped values as a safer {c("ThreadLocal")}, stream gatherers, smaller object headers (opt-in)</>],
          ]}
        />
        <pre>{`sealed interface Result permits Paid, Declined {}
record Paid(String chargeId) implements Result {}
record Declined(String reason) implements Result {}

String message = switch (result) {              // the compiler checks that no case is missing
    case Paid(var id)         -> "Paid: " + id;
    case Declined(var reason) -> "Declined: " + reason;
};`}</pre>
      </Prose>
    ),
  },
  {
    id: "glossary",
    title: "Glossary",
    description: "Short definitions of the Spring Boot and Java terms that come up in interviews, from auto-configuration and carrier thread to pinning, propagation and proxy.",
    body: (
      <Prose>
        <dl>
          <dt>Auto-configuration</dt>
          <dd>Spring Boot creates beans for what it finds on the classpath, unless you’ve defined your own.</dd>
          <dt>Bean</dt>
          <dd>An object that Spring creates and manages. One per application by default.</dd>
          <dt>Carrier thread</dt>
          <dd>The operating system thread that currently runs a virtual thread. About one per CPU core.</dd>
          <dt>Connection pool</dt>
          <dd>Open database connections that are lent out and returned. HikariCP is Spring Boot’s default.</dd>
          <dt>Deadlock</dt>
          <dd>Two or more transactions or threads wait for each other in a circle.</dd>
          <dt>Dirty checking</dt>
          <dd>Hibernate compares loaded entities with their original state and sends an UPDATE for what changed.</dd>
          <dt>Garbage collection (GC)</dt>
          <dd>Freeing the memory of objects that nothing refers to any more.</dd>
          <dt>Heap</dt>
          <dd>The memory for your objects. Thread stacks, class data and buffers are outside it.</dd>
          <dt>Isolation level</dt>
          <dd>How much a transaction sees of others that run at the same time.</dd>
          <dt>Lazy loading</dt>
          <dd>Related data is loaded only when the code touches it.</dd>
          <dt>Little’s law</dt>
          <dd>Things inside = arrivals per second × seconds each one stays.</dd>
          <dt>Lost update</dt>
          <dd>Two transactions read the same value, and the second write overwrites the first.</dd>
          <dt>Memory leak</dt>
          <dd>In Java: objects you no longer need, but something still refers to them.</dd>
          <dt>N+1 queries</dt>
          <dd>One query for a list, plus one more for each element.</dd>
          <dt>OOMKilled</dt>
          <dd>Linux killed the process because the container went over its memory limit. Exit code 137.</dd>
          <dt>Open-in-view</dt>
          <dd>Keeps the Hibernate session, and its connection, until the response is sent. On by default.</dd>
          <dt>Optimistic locking</dt>
          <dd>No lock. A version number shows at the end whether someone else was faster.</dd>
          <dt>Pessimistic locking</dt>
          <dd>Lock the row first, so others wait.</dd>
          <dt>Pinning</dt>
          <dd>A virtual thread that blocks and can’t leave its carrier.</dd>
          <dt>Propagation</dt>
          <dd>What {c("@Transactional")} does when a transaction is already running.</dd>
          <dt>Proxy</dt>
          <dd>The object around your bean that adds transactions, caching or retries to its methods.</dd>
          <dt>Rollback-only</dt>
          <dd>A mark on a transaction: it can only end in a rollback.</dd>
          <dt>Self-invocation</dt>
          <dd>A bean calls its own method, past the proxy, so the annotations on it do nothing.</dd>
          <dt>Thread dump</dt>
          <dd>A list of all threads and the line each one is on right now.</dd>
          <dt>Virtual thread</dt>
          <dd>A lightweight Java thread that frees its carrier while it waits. Since Java 21.</dd>
        </dl>
      </Prose>
    ),
  },
];

export const quiz: QuizQuestion[] = [
  {
    label: "Threads",
    question: "Your service gets 50 requests per second. Each one now waits 6 s for a partner’s API. Tomcat has 200 threads. What happens?",
    options: [
      { text: "All fine: 50 is less than 200", why: "Threads in use depend on the time as well: 50 per second × 6 s is 300." },
      { text: "The threads run out, and pages that don’t use the partner stop too", why: "50 × 6 = 300 threads needed, and there are 200. Everyone else queues outside, while the CPU is idle.", right: true },
      { text: "The CPU goes to 100%", why: "Waiting threads use no CPU. That’s why this is easy to miss on a dashboard." },
    ],
  },
  {
    label: "Transactions",
    question: "A bean’s importAll() calls this.saveOne(), which is @Transactional(rollbackFor = Exception.class). saveOne() writes two rows and throws in between. What’s in the database?",
    options: [
      { text: "Nothing: rollbackFor covers it", why: "The annotation is only read by the proxy, and a call with this never passes it." },
      { text: "The first row", why: "No proxy, no transaction. The first INSERT was committed on its own.", right: true },
      { text: "Both rows", why: "The exception came before the second INSERT." },
    ],
  },
  {
    label: "Rollback",
    question: "Which of these rolls back with Spring’s defaults?",
    options: [
      { text: "An IOException thrown from the method", why: "It’s a checked exception, so Spring commits." },
      { text: "An IllegalStateException that you catch and log inside the method", why: "The proxy never sees it. The method returns normally, so it commits." },
      { text: "An IllegalStateException thrown from the method", why: "A RuntimeException that reaches the proxy rolls back.", right: true },
    ],
  },
  {
    label: "Connections",
    question: "“Connection is not available, request timed out after 30000 ms.” The database’s CPU is at 3%. What’s the most likely cause?",
    options: [
      { text: "The database is too small", why: "It’s idle. Nobody is using the connections that were lent out." },
      { text: "Requests hold their connection while they wait for something else", why: "An HTTP call inside a transaction, open-in-view or REQUIRES_NEW: connections are out, and the database has nothing to do.", right: true },
      { text: "The pool’s timeout is too short", why: "30 s is already far too long. More waiting frees nothing." },
    ],
  },
  {
    label: "N+1",
    question: "A page with 20 customers per page and their orders runs 21 queries. What’s the best fix when it needs paging?",
    options: [
      { text: "JOIN FETCH the orders", why: "With paging, Hibernate loads all rows and cuts the page in memory." },
      { text: "Set the relation to EAGER", why: "A JPQL query still runs one more per customer, and now everywhere." },
      { text: "Set a batch fetch size of 20 or more", why: "One query for the page, and one that loads the orders of all 20 customers.", right: true },
    ],
  },
  {
    label: "Races",
    question: "Two pods run the same code: read the balance, check it, write the new one, inside a synchronized @Transactional method. Is it safe?",
    options: [
      { text: "Yes: synchronized and a transaction together", why: "The lock ends before the commit, and the other pod has its own lock." },
      { text: "No: use one UPDATE with the check in its WHERE, or lock the row", why: "Then the database, the only place both pods share, decides who’s first.", right: true },
      { text: "Yes, if it’s only one pod", why: "Still not: the proxy commits after the synchronized method has returned." },
    ],
  },
  {
    label: "Virtual threads",
    question: "You turn on virtual threads on Java 25. A call to Payment is slow, and now Payment’s team complains. Why?",
    options: [
      { text: "Virtual threads retry failed calls", why: "They don’t retry anything." },
      { text: "Virtual threads are pinned in the HTTP client", why: "Pinning would lead to fewer calls, not more." },
      { text: "The 200 threads were also a limit on calls to Payment, and it’s gone", why: "Waiting is cheap now, so any number of requests can call at once. Set a limit yourself.", right: true },
    ],
  },
  {
    label: "Memory",
    question: "A pod with 1 GB restarts every night with exit code 137. There’s no OutOfMemoryError in the log. MaxRAMPercentage is 90. What do you change?",
    options: [
      { text: "Raise it to 100", why: "The heap isn’t full. Together with everything outside it, the container is." },
      { text: "Lower it to about 75, and check what’s outside the heap", why: "137 without a Java error means the container’s limit was reached. Stacks, metaspace and buffers need room too.", right: true },
      { text: "Take a heap dump and look for a leak", why: "The heap never got full, so a leak in it isn’t the first suspect." },
    ],
  },
];
