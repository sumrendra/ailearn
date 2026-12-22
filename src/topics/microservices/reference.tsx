import Link from "next/link";
import { Callout, Prose } from "@/components/content";
import type { QuizQuestion, RefSection } from "../types";

export const reference: RefSection[] = [
  {
    id: "interview-drill",
    title: "Interview drill",
    description:
      "The microservices questions backend interviews ask most, each with what’s being tested, a 30-second answer, follow-ups and where to practise.",
    body: (
      <Prose>
        <p>
          Interviewers rarely ask for definitions. They describe an incident and ask what you’d do. Answer out loud first, then open the
          answer. Each one links to the step or lab challenge where you can see it happen.
        </p>

        <h4>Payment is slow and now the whole site is down. Why, and what do you change?</h4>
        <p>
          <em>What they’re testing:</em> Whether you know the mechanism (threads), not just the word “circuit breaker”.
        </p>
        <details>
          <summary>A 30-second answer</summary>
          <p>
            The callers wait. Each waiting request holds a thread, the pool runs out, and then requests that don’t need Payment wait too.
            First I’d add a timeout just above Payment’s normal p99. Then a breaker, so we stop calling while it’s failing, and a bulkhead,
            so Payment can never take more than, say, 12 of our 30 threads. Last: does checkout need the answer now, or can we accept the
            order and charge in the background?
          </p>
          <p>Follow-up: Don’t virtual threads fix this? (They make waiting cheap, so you don’t run out of threads. But you then send unlimited calls to a service that’s already struggling, and run out of connections instead. You still need the limits. See <Link href="/spring-boot/explain#6">Waiting without a thread</Link>.)</p>
        </details>
        <p>
          Practise: <Link href="/microservices/lab#c=cascade">Lab: One slow service takes everything down</Link>
        </p>

        <h4>The order is saved, the card is charged, and shipping fails. Now what?</h4>
        <p>
          <em>What they’re testing:</em> That there’s no shared rollback, and that you can name the undo steps.
        </p>
        <details>
          <summary>A 30-second answer</summary>
          <p>
            Each service has its own database, so nothing rolls back by itself. I’d run checkout as a saga: local transactions, each with a
            compensation. Shipping fails, so we refund the card, release the stock and mark the order cancelled. Compensations must be
            idempotent and retried until they work, and after a few tries they go to a dead-letter queue with an alert.
          </p>
          <p>Follow-up: What does the customer see meanwhile? (We answer 202 with the order as PENDING, and tell them when it’s confirmed or cancelled.)</p>
        </details>
        <p>
          Practise: <Link href="/microservices/lab#c=no-parcel">Lab: Charged, but no parcel</Link>
        </p>

        <h4>Why not just use two-phase commit?</h4>
        <p>
          <em>What they’re testing:</em> The trade-off, not a slogan.
        </p>
        <details>
          <summary>A 30-second answer</summary>
          <p>
            2PC gives you atomicity, but it blocks: every participant holds locks until the slowest has answered, and if the coordinator dies
            after the “prepare”, they stay locked. All services must be up at once, and brokers, payment providers and most HTTP APIs can’t
            take part. It’s fine inside one company’s databases at low volume. Across services, a saga gives up isolation to stay available.
          </p>
        </details>
        <p>
          Practise: <Link href="/microservices/explain#11">Explain: Charged, then Shipping says no</Link>
        </p>

        <h4>Orchestration or choreography?</h4>
        <p>
          <em>What they’re testing:</em> Judgement. “It depends” needs a rule.
        </p>
        <details>
          <summary>A 30-second answer</summary>
          <p>
            Choreography for 2 or 3 steps that rarely change: services react to events, with no central part. Orchestration once there are more steps,
            branches, timeouts or people asking “where is this order?”, because one component holds the state and notices silence. I’d use
            orchestration for checkout and events for what follows, such as email or analytics.
          </p>
          <p>Follow-up: Isn’t the orchestrator a single point of failure? (No: its state is in a database, and several copies of it can run.)</p>
        </details>
        <p>
          Practise: <Link href="/microservices/explain#13">Explain: Choreography or orchestration?</Link>
        </p>

        <h4>The compensation itself fails. What then?</h4>
        <p>
          <em>What they’re testing:</em> Whether you’ve thought past the diagram.
        </p>
        <details>
          <summary>A 30-second answer</summary>
          <p>
            There’s nothing to fall back to, so it has to succeed in the end: idempotent, retried with backoff, then a dead-letter queue, an
            alert, and a screen where a person can finish it. I also order the steps so that the ones I can’t undo come last.
          </p>
        </details>
        <p>
          Practise: <Link href="/microservices/lab#c=refund-failed">Lab: The refund that failed</Link>
        </p>

        <h4>You save to the database, then send to Kafka, and the app dies in between. How do you prevent it?</h4>
        <p>
          <em>What they’re testing:</em> The dual-write problem and the outbox.
        </p>
        <details>
          <summary>A 30-second answer</summary>
          <p>
            Two systems can’t be written atomically. I write the event to an outbox table in the same transaction as the data, and a relay
            publishes it: a poller, or Debezium reading the database log. It’s at-least-once, so consumers must be idempotent: store the event ID
            in the same transaction as the work, with a unique constraint.
          </p>
          <p>
            Follow-up: Isn’t <code>@TransactionalEventListener(AFTER_COMMIT)</code> enough? (No: if the app dies after the commit and before the
            send, the event is gone.)
          </p>
        </details>
        <p>
          Practise: <Link href="/microservices/lab#c=half-way">Lab: Stuck half-way</Link>
        </p>

        <h4>Retry or circuit breaker? Can you use both?</h4>
        <p>
          <em>What they’re testing:</em> That they solve opposite problems, and that retries can cause outages.
        </p>
        <details>
          <summary>A 30-second answer</summary>
          <p>
            A retry helps with a blip: one lost call. A breaker helps with an outage: it stops calling. Use both, with the retry outside, so every
            try goes through the breaker (that’s Resilience4j’s default order). Retry in one layer, 2 or 3 times, with backoff and jitter, and only
            idempotent calls and temporary errors.
          </p>
          <p>Follow-up: How do retries cause an outage? (Three layers with 3 tries each make 27 calls per request, just when the service is weakest.)</p>
        </details>
        <p>
          Practise: <Link href="/microservices/lab#c=storm">Lab: The outage that outlives its cause</Link>
        </p>

        <h4>A customer cancels while the order is being processed. What can go wrong?</h4>
        <p>
          <em>What they’re testing:</em> That sagas have no isolation.
        </p>
        <details>
          <summary>A 30-second answer</summary>
          <p>
            The cancel and the saga both change the order: we refund, and the saga ships anyway. I’d treat PENDING as a lock: the cancel is noted and
            handled when the saga is done. And every step re-checks the status and a version number in its UPDATE.
          </p>
        </details>
        <p>
          Practise: <Link href="/microservices/lab#c=cancelled">Lab: Cancelled, then shipped</Link>
        </p>

        <h4>Checkout takes 2 seconds. How do you find out why?</h4>
        <p>
          <em>What they’re testing:</em> A method: metrics to notice, traces to locate, logs to explain.
        </p>
        <details>
          <summary>A 30-second answer</summary>
          <p>
            I’d open a trace of a slow checkout and look at the longest span, and whether calls run one after another that could run in
            parallel. Then I’d check that service’s metrics for the same time (is it slow for everyone, or only here?) and its logs, filtered by the trace ID.
          </p>
          <p>Follow-up: The trace stops at Kafka. Why? (The trace ID wasn’t put in the message headers: switch on observation for the Kafka template and listener.)</p>
        </details>
        <p>
          Practise: <Link href="/microservices/lab#c=which-service">Lab: Which service is slow?</Link>
        </p>

        <h4>When would you not use microservices?</h4>
        <p>
          <em>What they’re testing:</em> Whether you follow fashion. This is the question that shows seniority.
        </p>
        <details>
          <summary>A 30-second answer</summary>
          <p>
            With a small team, an unclear domain, or no automated deploys and tracing yet. You’d pay for the network, the sagas and six
            pipelines without gaining anything. I’d build a modular monolith and split out a part when there’s a reason: a team that’s blocked
            by others’ releases, a part that needs ten times the machines, or one that must keep working when the rest is down.
          </p>
        </details>
        <p>
          Practise: <Link href="/microservices/explain#1">Explain: One app, or six services?</Link>
        </p>
      </Prose>
    ),
  },
  {
    id: "talking",
    title: "How services talk",
    description: "REST, gRPC or events: when to use each, how services find each other, and the Spring clients to use today.",
    body: (
      <Prose>
        <table>
          <thead>
            <tr>
              <th></th>
              <th>REST</th>
              <th>gRPC</th>
              <th>Events (Kafka)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <strong>Use it when</strong>
              </td>
              <td>You need the answer to reply; browsers and partners call it</td>
              <td>You need the answer, internally, at high volume</td>
              <td>Others should know, and you don’t need their answer</td>
            </tr>
            <tr>
              <td>
                <strong>If the other side is down</strong>
              </td>
              <td className="no">You fail too, or fall back</td>
              <td className="no">You fail too, or fall back</td>
              <td className="yes">The message waits</td>
            </tr>
            <tr>
              <td>
                <strong>Contract</strong>
              </td>
              <td>OpenAPI</td>
              <td>.proto file, generated code</td>
              <td>Avro, Protobuf or JSON Schema in a registry</td>
            </tr>
            <tr>
              <td>
                <strong>Watch out for</strong>
              </td>
              <td>Long chains of calls</td>
              <td>Long-lived connections need client-side or L7 load balancing</td>
              <td>Duplicates, order only per key, harder to follow</td>
            </tr>
          </tbody>
        </table>
        <Callout kind="insight" title="One question decides most cases">
          <p>Do I need the answer before I can reply to my caller? Yes: call. No: publish an event.</p>
        </Callout>
        <h3>Calling a service from Spring</h3>
        <ul>
          <li>
            <strong>RestClient</strong> is the default blocking client. <strong>WebClient</strong> is for reactive code. RestTemplate is for old
            code only.
          </li>
          <li>
            <strong>HTTP interfaces:</strong> write a Java interface with <code>@GetExchange</code>, and Spring implements it. Spring Cloud
            OpenFeign is feature-complete, and its docs suggest moving to these.
          </li>
          <li>Set a connect and a read timeout on each. Don’t count on the client library’s default.</li>
        </ul>
        <pre>{`interface InventoryClient {
  @PostExchange("/reservations")
  Reservation reserve(@RequestBody ReserveStock cmd);
}`}</pre>
        <h3>Finding the other service</h3>
        <p>
          On Kubernetes, call the Service’s name (<code>http://inventory</code>): DNS and kube-proxy do the rest. Without Kubernetes, services register in
          something like Eureka or Consul, and the client picks an address. More in <Link href="/kubernetes">Kubernetes</Link>.
        </p>
        <h3>Reading data that others own</h3>
        <ul>
          <li>
            <strong>API composition:</strong> call the services and join in memory. Simple; as slow as the slowest one.
          </li>
          <li>
            <strong>Keep a copy:</strong> listen to their events and store what you need. Fast, and works when they’re down; a little out of date.
          </li>
          <li>
            <strong>CQRS:</strong> a separate read model, built from events, for screens that need data from many services, such as order history.
          </li>
        </ul>
      </Prose>
    ),
  },
  {
    id: "resilience-spring",
    title: "Resilience with Spring",
    description: "Timeouts, retries, circuit breakers, bulkheads and fallbacks in Spring Framework 7 and Resilience4j, with the defaults worth changing.",
    body: (
      <Prose>
        <table>
          <thead>
            <tr>
              <th>Pattern</th>
              <th>Protects against</th>
              <th>Spring Framework 7</th>
              <th>Resilience4j</th>
              <th>Common mistake</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <strong>Timeout</strong>
              </td>
              <td>Waiting forever</td>
              <td>
                <code>spring.http.clients.read-timeout</code>
              </td>
              <td>
                <code>@TimeLimiter</code> (async calls)
              </td>
              <td>Inner timeout longer than the caller’s</td>
            </tr>
            <tr>
              <td>
                <strong>Retry</strong>
              </td>
              <td>A blip</td>
              <td>
                <code>@Retryable</code>
              </td>
              <td>
                <code>@Retry</code>
              </td>
              <td>Retrying in every layer; retrying a 400</td>
            </tr>
            <tr>
              <td>
                <strong>Circuit breaker</strong>
              </td>
              <td>An outage</td>
              <td className="no">none</td>
              <td>
                <code>@CircuitBreaker</code>
              </td>
              <td>Counting business errors as failures</td>
            </tr>
            <tr>
              <td>
                <strong>Bulkhead</strong>
              </td>
              <td>One service taking every thread</td>
              <td>
                <code>@ConcurrencyLimit</code>
              </td>
              <td>
                <code>@Bulkhead</code>
              </td>
              <td>No limit because “we have virtual threads”</td>
            </tr>
            <tr>
              <td>
                <strong>Fallback</strong>
              </td>
              <td>Losing the sale over something optional</td>
              <td>your own try/catch</td>
              <td>
                <code>fallbackMethod</code>
              </td>
              <td>Hiding a failure that matters</td>
            </tr>
          </tbody>
        </table>
        <h3>Built into Spring Framework 7</h3>
        <pre>{`@Configuration
@EnableResilientMethods          // without this, the annotations do nothing
class ResilienceConfig {}

@Retryable(maxRetries = 2, delay = 200, jitter = 100, multiplier = 2,
           includes = ResourceAccessException.class)
@ConcurrencyLimit(12)
public PaymentResult charge(Order order) { … }`}</pre>
        <p>
          <code>maxRetries</code> counts the tries <em>after</em> the first one (default 3, so up to 4 calls). Spring Retry’s{" "}
          <code>maxAttempts</code> counted them all.
        </p>
        <h3>Resilience4j: defaults worth changing</h3>
        <table>
          <thead>
            <tr>
              <th>Setting</th>
              <th>Default</th>
              <th>Why change it</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <code>minimumNumberOfCalls</code>
              </td>
              <td>100</td>
              <td>With little traffic the breaker never opens. Try 10 to 20.</td>
            </tr>
            <tr>
              <td>
                <code>slidingWindowSize</code>
              </td>
              <td>100 calls</td>
              <td>Smaller reacts faster</td>
            </tr>
            <tr>
              <td>
                <code>waitDurationInOpenState</code>
              </td>
              <td>60 s</td>
              <td>A long time to refuse customers after a short problem</td>
            </tr>
            <tr>
              <td>
                <code>slowCallDurationThreshold</code>
              </td>
              <td>60 s</td>
              <td>Slow calls are never counted. Set it near your timeout.</td>
            </tr>
            <tr>
              <td>
                <code>ignoreExceptions</code>
              </td>
              <td>none</td>
              <td>Add business errors, such as a declined card</td>
            </tr>
          </tbody>
        </table>
        <Callout title="Which one wraps which">
          <p>
            Retry ( CircuitBreaker ( RateLimiter ( TimeLimiter ( Bulkhead ( your method ) ) ) ) ). The order you write the annotations in doesn’t matter. All of
            them work through a proxy, so a call from inside the same class <Link href="/spring-boot/explain#13">skips them</Link>.
          </p>
        </Callout>
        <h3>Timeouts along a chain</h3>
        <p>
          Each caller must wait longer than everything below it, retries included. If the gateway gives up after 5 s, the Order service has less than 5 s for
          all its calls and retries together. Otherwise it works on answers nobody is waiting for.
        </p>
      </Prose>
    ),
  },
  {
    id: "sagas",
    title: "Sagas and consistency",
    description: "2PC vs saga, choreography vs orchestration, compensations, the outbox and the missing isolation, with the checks to make for each step.",
    body: (
      <Prose>
        <table>
          <thead>
            <tr>
              <th></th>
              <th>One transaction</th>
              <th>Two-phase commit</th>
              <th>Saga</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>All or nothing</td>
              <td className="yes">yes</td>
              <td className="yes">yes</td>
              <td>in the end, through undo steps</td>
            </tr>
            <tr>
              <td>Half-done work is hidden</td>
              <td className="yes">yes</td>
              <td className="yes">yes</td>
              <td className="no">no</td>
            </tr>
            <tr>
              <td>Works if one service is down</td>
              <td>nothing to call</td>
              <td className="no">no, it blocks</td>
              <td className="yes">yes, it waits and goes on</td>
            </tr>
            <tr>
              <td>Works with Kafka, REST and PSPs</td>
              <td className="no">no</td>
              <td className="no">hardly</td>
              <td className="yes">yes</td>
            </tr>
          </tbody>
        </table>
        <Callout kind="insight" title="First ask whether you need one">
          <p>If two things must always change together, maybe they belong in one service, with one transaction. That’s the cheapest saga.</p>
        </Callout>
        <h3>Choreography vs orchestration</h3>
        <table>
          <thead>
            <tr>
              <th></th>
              <th>Choreography</th>
              <th>Orchestration</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>How it works</td>
              <td>Services react to each other’s events</td>
              <td>One component sends commands and waits for replies</td>
            </tr>
            <tr>
              <td>Where is order 4711?</td>
              <td className="no">Spread over all services</td>
              <td className="yes">One row in one table</td>
            </tr>
            <tr>
              <td>A reply never comes</td>
              <td className="no">Nobody notices</td>
              <td className="yes">A timeout per step</td>
            </tr>
            <tr>
              <td>Adding a step</td>
              <td>Change several services</td>
              <td>Change the orchestrator</td>
            </tr>
            <tr>
              <td>Risk</td>
              <td>Event loops that nobody understands</td>
              <td>All the business logic ends up in it</td>
            </tr>
            <tr>
              <td>Good for</td>
              <td>2 or 3 steps</td>
              <td>More steps, branches, deadlines</td>
            </tr>
          </tbody>
        </table>
        <p>
          For orchestration in Java: a state table and a scheduled job for simple cases, or a workflow engine such as Temporal or Camunda, which saves progress and
          retries for you.
        </p>
        <h3>Check every step</h3>
        <ol>
          <li>
            <strong>Can it be undone?</strong> If not, do it last. The step after which there’s no way back is called the <em>pivot</em>: everything after it must be
            retried until it works.
          </li>
          <li>
            <strong>Is it safe to run twice?</strong> Store the order ID and the result under a UNIQUE constraint, in the same transaction as the work.
          </li>
          <li>
            <strong>Can its message get lost?</strong> Use an outbox.
          </li>
          <li>
            <strong>What if the undo arrives first?</strong> Remember it, so the late original is ignored.
          </li>
          <li>
            <strong>Who notices if it hangs?</strong> A deadline per step, and an alert on orders that are PENDING for too long.
          </li>
        </ol>
        <h3>The outbox with Spring</h3>
        <pre>{`@Transactional
public void charge(ChargeCard cmd) {
  payments.save(Payment.charged(cmd.orderId(), cmd.amount()));
  outbox.save(OutboxEvent.of("PaymentCompleted", cmd.orderId()));
}                       // both rows, or neither`}</pre>
        <p>
          A relay then publishes the rows: a <code>@Scheduled</code> poller with <code>FOR UPDATE SKIP LOCKED</code>, or Debezium reading the database’s log. Spring
          Modulith keeps a similar log of events inside the business transaction, and its docs point to dedicated outbox libraries for the full pattern. The{" "}
          <Link href="/payments">Payments</Link> topic follows one payment through all of this.
        </p>
      </Prose>
    ),
  },
  {
    id: "tracing-contracts",
    title: "Tracing and contracts",
    description: "Finding the slow service with traces, metrics and logs in Spring Boot, and changing an API or event without breaking its readers.",
    body: (
      <Prose>
        <h3>Three signals, three questions</h3>
        <table>
          <thead>
            <tr>
              <th>Signal</th>
              <th>Answers</th>
              <th>In Spring Boot</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <strong>Metrics</strong>
              </td>
              <td>Is something wrong, and since when?</td>
              <td>Micrometer, through Actuator</td>
            </tr>
            <tr>
              <td>
                <strong>Traces</strong>
              </td>
              <td>Where is the time going?</td>
              <td>
                <code>spring-boot-starter-opentelemetry</code> (Boot 4)
              </td>
            </tr>
            <tr>
              <td>
                <strong>Logs</strong>
              </td>
              <td>Why did it happen?</td>
              <td>Structured logs, with the trace ID in each line</td>
            </tr>
          </tbody>
        </table>
        <p>
          The trace ID travels in the <code>traceparent</code> header. Spring adds it to calls made with a <code>RestClient</code> you got from the injected builder; with{" "}
          <code>RestClient.create()</code> the trace breaks. Kafka needs switching on:
        </p>
        <pre>{`spring.kafka.template.observation-enabled=true
spring.kafka.listener.observation-enabled=true
management.tracing.sampling.probability=0.1   # default: 1 in 10`}</pre>
        <h3>Changing an API or event</h3>
        <table>
          <thead>
            <tr>
              <th>Change</th>
              <th>Safe?</th>
              <th>How</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Add an optional field</td>
              <td className="yes">yes</td>
              <td>Readers must ignore fields they don’t know</td>
            </tr>
            <tr>
              <td>Rename or remove a field</td>
              <td className="no">no</td>
              <td>Expand: send both. Move every reader. Contract: drop the old one.</td>
            </tr>
            <tr>
              <td>Change what a field means</td>
              <td className="no">no, and nothing fails loudly</td>
              <td>New field with a new name</td>
            </tr>
            <tr>
              <td>A different shape altogether</td>
              <td className="no">no</td>
              <td>A new version next to the old one: /v2, or a new topic</td>
            </tr>
          </tbody>
        </table>
        <ul>
          <li>
            <strong>Contract tests</strong> (Pact, Spring Cloud Contract): the reader writes down what it needs, and the sender’s build fails if that breaks.
          </li>
          <li>
            <strong>Schema registry:</strong> rejects an incompatible event schema when it’s registered, before anyone reads it.
          </li>
          <li>
            Spring Framework 7 can route by API version (path, header, query parameter or media type), so you no longer have to build that yourself.
          </li>
        </ul>
      </Prose>
    ),
  },
  {
    id: "when-not-to-split",
    title: "When (not) to split",
    description: "Good and bad reasons to split a monolith, how to find the cut lines, and how to move one part out safely.",
    body: (
      <Prose>
        <table>
          <thead>
            <tr>
              <th>Good reason to split</th>
              <th>Not a good reason</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Teams wait for each other’s releases</td>
              <td>“The code is messy”: it will be messy with a network in between</td>
            </tr>
            <tr>
              <td>One part needs far more machines, or GPUs</td>
              <td>“We need to scale”: run more copies of the monolith first</td>
            </tr>
            <tr>
              <td>One part must stay up when others fail</td>
              <td>“Big companies do it”: they have hundreds of teams</td>
            </tr>
            <tr>
              <td>Stricter rules for one part, such as card data</td>
              <td>“We want to use another language”</td>
            </tr>
          </tbody>
        </table>
        <h3>Signs that you cut in the wrong place</h3>
        <ul>
          <li>One feature means releasing three services together.</li>
          <li>Two services call each other all the time, or in a circle.</li>
          <li>Two services write to the same table.</li>
        </ul>
        <h3>Moving one part out (the strangler fig)</h3>
        <ol>
          <li>Make it a clean module first: no one reaches into its tables or classes.</li>
          <li>Put a gateway in front, so you can send one route somewhere else.</li>
          <li>Build the new service, copy its data, and keep the copy in sync (change data capture).</li>
          <li>Send 1% of traffic, compare the results, then more. Going back is a routing change.</li>
          <li>Delete the old code and tables. A move that stops before this step leaves you with both.</li>
        </ol>
        <p>
          How to scale each piece afterwards, with load balancers, caches and shards, is in <Link href="/system-design">System design</Link>.
        </p>
      </Prose>
    ),
  },
  {
    id: "glossary",
    title: "Glossary",
    description: "Short definitions of the microservices terms that come up in interviews, from bounded context and bulkhead to saga, outbox and semantic lock.",
    body: (
      <Prose>
        <dl>
          <dt>API gateway</dt>
          <dd>The one address clients call. It routes requests and handles logins, rate limits and TLS.</dd>
          <dt>Backend for frontend (BFF)</dt>
          <dd>A gateway made for one client, such as the mobile app, that combines calls into one answer.</dd>
          <dt>Backoff and jitter</dt>
          <dd>Waiting longer before each retry, plus a random bit, so clients don’t all come back at the same moment.</dd>
          <dt>Backpressure</dt>
          <dd>Telling the sender to slow down, or refusing work, instead of queueing without limit.</dd>
          <dt>Bounded context</dt>
          <dd>A part of the business with its own words and rules. A good first cut for a service.</dd>
          <dt>Bulkhead</dt>
          <dd>A cap on how many threads or calls one dependency can use, so the rest keep working.</dd>
          <dt>Cascading failure</dt>
          <dd>One service’s failure spreads to its callers because they run out of threads or connections.</dd>
          <dt>Choreography</dt>
          <dd>A saga in which services react to each other’s events, with no one in charge.</dd>
          <dt>Circuit breaker</dt>
          <dd>Stops calls to a failing service for a while. Closed: calls pass. Open: they fail at once. Half-open: a few test calls decide.</dd>
          <dt>Compensation</dt>
          <dd>The step that undoes an earlier one in a saga, such as a refund.</dd>
          <dt>Contract test</dt>
          <dd>A test that checks a service still sends what its readers rely on.</dd>
          <dt>CQRS</dt>
          <dd>Separate models for writing and reading, with the read side usually built from events.</dd>
          <dt>Dead-letter queue</dt>
          <dd>Where messages go that keep failing, so a person can look at them and the others can pass.</dd>
          <dt>Distributed monolith</dt>
          <dd>Services that can only be released or run together: the cost of both styles, the benefits of neither.</dd>
          <dt>Dual write</dt>
          <dd>Writing to two systems, such as a database and Kafka, without one transaction. One can succeed alone.</dd>
          <dt>Eventual consistency</dt>
          <dd>Services may disagree for a moment, but end up with the same answer.</dd>
          <dt>Expand and contract</dt>
          <dd>Changing a contract in two steps: add the new form, move everyone, then remove the old one.</dd>
          <dt>Fallback</dt>
          <dd>A simpler answer for when a call fails: a cached value, a default, or nothing.</dd>
          <dt>Idempotent</dt>
          <dd>Doing it twice has the same effect as doing it once.</dd>
          <dt>Modular monolith</dt>
          <dd>One app, with strict borders between its modules.</dd>
          <dt>Orchestration</dt>
          <dd>A saga in which one component sends the commands and keeps the state.</dd>
          <dt>Outbox</dt>
          <dd>Events saved in the same transaction as the data, and published by a relay.</dd>
          <dt>Pivot step</dt>
          <dd>The step in a saga after which you no longer undo, only finish.</dd>
          <dt>Retry storm</dt>
          <dd>Retries that keep a service overloaded after the original problem is gone.</dd>
          <dt>Saga</dt>
          <dd>A series of local transactions across services, with undo steps for when one fails.</dd>
          <dt>Semantic lock</dt>
          <dd>A status such as PENDING that tells others “I’m in the middle of something”.</dd>
          <dt>Service discovery</dt>
          <dd>How a service finds the current addresses of another one.</dd>
          <dt>Service mesh</dt>
          <dd>Proxies next to each service (Istio, Linkerd) that handle timeouts, retries, encryption and metrics outside your code.</dd>
          <dt>Sidecar</dt>
          <dd>A helper container that runs next to your app in the same pod.</dd>
          <dt>Strangler fig</dt>
          <dd>Replacing a monolith piece by piece behind a gateway, until nothing of it is left.</dd>
          <dt>Trace and span</dt>
          <dd>A trace is everything done for one request. A span is one piece of it, with a start and an end.</dd>
          <dt>Two-phase commit (2PC)</dt>
          <dd>One transaction across several databases: all prepare, then all commit. It blocks if one doesn’t answer.</dd>
        </dl>
      </Prose>
    ),
  },
];

export const quiz: QuizQuestion[] = [
  {
    label: "Cascade",
    question: "A report service that your API calls starts taking 20 s instead of 200 ms. Soon endpoints that never use it are timing out too. What’s the first change you make?",
    options: [
      { text: "Add more API servers", why: "They fill up with waiting threads as well, only a little later." },
      { text: "Put a timeout of about 500 ms on calls to the report service", why: "Waiting threads are the problem. A timeout just above the normal response time frees them again, so the other endpoints keep working.", right: true },
      { text: "Retry the slow calls", why: "Three tries hold a thread three times as long, and add load to a service that’s already struggling." },
    ],
  },
  {
    label: "Retries",
    question: "The gateway, the Order service and the Payment client each try a failed call 3 times. Payment is overloaded. How many calls can one click produce, and what would you change?",
    options: [
      { text: "9 calls; add a fourth layer with backoff", why: "Layers multiply, they don’t add up: 3 × 3 × 3 is 27. Another layer makes it worse." },
      { text: "27 calls; retry in one layer only, with backoff, behind a breaker", why: "One layer keeps it at 3, backoff spreads the tries out, and the breaker stops them in a real outage.", right: true },
      { text: "3 calls; nothing, that’s normal", why: "Each layer repeats everything below it, so the tries multiply." },
    ],
  },
  {
    label: "Breaker",
    question: "During a fraud attack most cards are declined. Your breaker for Payment opens and honest customers can’t pay. What’s wrong?",
    options: [
      { text: "The breaker’s threshold is too low", why: "A higher threshold only moves the problem. Declines still shouldn’t count." },
      { text: "Declines are counted as failures, though Payment is healthy", why: "“Declined” is a correct answer. Count only timeouts, connection errors and 5xx, for example with ignoreExceptions.", right: true },
      { text: "The breaker should wrap the retry", why: "The order doesn’t matter here: what it counts does." },
    ],
  },
  {
    label: "Saga",
    question: "Checkout reserves stock, charges the card and then books a parcel. Booking fails. What does a saga do?",
    options: [
      { text: "Rolls back all three databases", why: "They’ve already committed, each on its own. There’s no shared rollback." },
      { text: "Runs the undo steps: refund the card, then release the stock", why: "Each finished step gets its compensation, in reverse order. The customer’s statement shows a charge and a refund.", right: true },
      { text: "Keeps everything locked until Shipping is back", why: "That’s what two-phase commit does, and why it’s rarely used between services." },
    ],
  },
  {
    label: "Outbox",
    question: "A service saves an order, then calls kafkaTemplate.send(). Once in a while an order exists that no other service has heard of. Why, and what fixes it?",
    options: [
      { text: "Kafka loses messages; set acks=all", why: "acks=all helps once Kafka has the message. Here it was never sent." },
      { text: "The app can die between the two writes; save the event in an outbox in the same transaction", why: "Both rows are saved or neither is, and a relay publishes the event later, even after a crash.", right: true },
      { text: "Send to Kafka first, then save", why: "Then a crash in between announces an order that doesn’t exist." },
    ],
  },
  {
    label: "Isolation",
    question: "A customer changes the delivery address while the checkout saga is running. The parcel goes to the old address. Which property is missing, and what helps?",
    options: [
      { text: "Durability; write the address to disk first", why: "Nothing was lost. Two processes changed the same order at the same time." },
      { text: "Isolation; while the order is PENDING, refuse or delay the change", why: "Sagas show their half-finished work. The status works as a lock until the saga is done.", right: true },
      { text: "Atomicity; use choreography", why: "Both saga styles lack isolation in the same way." },
    ],
  },
  {
    label: "Contracts",
    question: "You need to rename a field in an event that four services read. What’s the safe order?",
    options: [
      { text: "Deploy all five services at the same time", why: "There’s always a moment with both versions running, and old messages are still in the topic." },
      { text: "Send both fields, move the four readers, then remove the old field", why: "Expand, then contract. At every moment each reader finds a field it knows.", right: true },
      { text: "Rename it, and let the readers retry until they’re updated", why: "Until then nothing is processed, and messages that run out of retries end up in the dead-letter queue." },
    ],
  },
  {
    label: "Splitting",
    question: "Six services, but every release needs three of them deployed together, and two write to the same table. What is this, and what would you do?",
    options: [
      { text: "Normal for microservices; automate the joint release", why: "If they can’t be released alone, you have the cost of splitting without the benefit." },
      { text: "A distributed monolith; merge what changes together, and give each table one owner", why: "Services should be cut along things that change independently. Merging two of them is a valid fix.", right: true },
      { text: "Too few services; split them further", why: "Smaller pieces of the same wrong cut need even more coordination." },
    ],
  },
];
