import Link from "next/link";
import { Term } from "@/components/content";
import { getTopic } from "@/topics/registry";
import type { TopicContent } from "@/topics/types";
import { quiz, reference } from "./reference";

/*
 * Parts 1 and 2 replay 30 seconds of src/engines/micro/sim.ts (live-scene.ts); part 3 plays single orders from the same
 * simulation (saga-scene.ts). The numbers in the text were read off the simulation: change a state, re-check the text.
 * Typographic apostrophes (’) avoid the JSX entity/space quirk; spaces next to inline tags are {" "}.
 */

/** Every protection on. Part 3 switches single ones off. */
const SAFE = {
  gatewayRetry: false,
  timeout: 1000,
  retry: "backoff",
  breaker: "infra",
  bulkhead: true,
  fallback: true,
  email: "event",
  saga: "orchestration",
  outbox: true,
  idempotent: true,
  compRetry: true,
  pendingLock: true,
  schema: "expand",
  tracing: true,
} as const;

const CHOREO = { ...SAFE, saga: "choreography" } as const;

/** Slow motion, so single requests can be followed. */
const CALM = { speed: 0.5, durationS: 10 } as const;

const ONE_OR_MANY = {
  head: ["", "One app", "Six services"],
  rows: [
    ["A call", "a function call: it works", "a network call: slow, lost or refused"],
    ["An order", "one transaction, rolls back", "several databases, no shared rollback"],
    ["A release", "everything together", "each team on its own"],
    ["Scaling", "copies of the whole app", "only the busy part"],
  ],
} as const;

const OWNERS = {
  head: ["The stock table", "One shared database", "One database per service"],
  rows: [
    ["Read", "everyone, with a JOIN", "Inventory; others ask it"],
    ["Rename a column", "six teams must agree", "Inventory decides alone"],
    ["One heavy query", "slows down everyone", "slows down its own service"],
    ["Price you pay", "coupled releases", "no JOINs or transactions across"],
  ],
} as const;

const ROUTES = {
  head: ["Path", "Goes to", "Done once, at the gateway"],
  rows: [
    ["/orders/**", "Order service", "check the login token"],
    ["/products/**", "Inventory", "rate limits"],
    ["/points/**", "Loyalty", "TLS, CORS, request ID"],
    ["anything else", "404", "routing 5% to a new version"],
  ],
} as const;

const BANK_HANGS = { bankSlowMs: 8000 };
const BROWNOUT = { paymentBrownout: 0.9 };
const BANK_SLOW = { bankSlowMs: 2600 };
const SLOW_WINDOW = [4, 22] as const;

export const content: TopicContent = {
  meta: getTopic("microservices")!,
  promise:
    "What changes when you split an app into services: calls that can hang, one slow service that takes down five healthy ones, and orders that are half-done across four databases. Then the patterns that fix it, with Spring Boot: timeouts, retries, circuit breakers, bulkheads, sagas, the outbox and safe event changes.",
  facts: ["17 steps", "Services Lab with 13 challenges", "For backend engineers"],
  parts: [
    {
      title: "Splitting and talking",
      scene: "micro-live",
      steps: [
        {
          label: "One or many",
          title: "One app, or six services?",
          state: { ...CALM, table: { ...ONE_OR_MANY, on: 2 } },
          predict: {
            question: "Five engineers are starting a new shop. Which do you pick, and what would you say in an interview?",
            options: [
              "Six microservices, because it has to scale",
              "One well-structured app, split later if a part needs it",
              "One service per database table",
              "Serverless functions for every endpoint",
            ],
            answer: 1,
            whyTitle: "Start with one app, cut into clear modules.",
            why: (
              <>
                Inside one process, calls can’t get lost and an order is one transaction. Splitting swaps both away, and what you buy is{" "}
                <strong>independence</strong>: teams that release on their own, and parts that scale or fail on their own. Five people
                don’t need that yet. A{" "}
                <Term def="One deployable app whose code is split into modules with strict boundaries: no module reaches into another’s tables or internals.">modular monolith</Term>{" "}
                keeps the cut lines ready for when they do.
              </>
            ),
            reveal: { ...CALM, layout: "monolith", table: { ...ONE_OR_MANY, on: 1 } },
          },
        },
        {
          label: "Data",
          title: "Each service owns its data",
          state: { ...CALM, dbs: "shared", table: { ...OWNERS, on: 1 } },
          predict: {
            question: "A team splits the code into six services but keeps one database “for now”. What have they built?",
            options: [
              "Microservices: the code is separate",
              "A faster monolith",
              "A distributed monolith: network calls, and still coupled",
              "The recommended first step for every system",
            ],
            answer: 2,
            whyTitle: "They pay for the network and still can’t release alone.",
            why: (
              <>
                If Loyalty reads the <code>stock</code> table, Inventory can’t rename a column without breaking it. So each service owns
                its tables, and others go through its API or its events. To find the cut lines, look for{" "}
                <Term def="A part of the business with its own language and rules, such as ordering or shipping. From domain-driven design. One bounded context is a good first size for a service.">bounded contexts</Term>
                : things that change together stay together.
              </>
            ),
            reveal: { ...CALM, table: { ...OWNERS, on: 2 } },
          },
        },
        {
          label: "Gateway",
          title: "One front door",
          state: { ...CALM, table: ROUTES },
          body: (
            <>
              <p>
                Customers shouldn’t know there are six services. An <strong>API gateway</strong> gives them one address, routes each
                request, and does what every service would otherwise repeat: checks the token, limits abuse, adds a request ID.
              </p>
              <p>
                Keep business rules out of it, or every feature waits for the gateway team. Behind it, services find each other by name:
                on Kubernetes that’s a Service’s DNS name (<code>http://payment</code>), so you rarely need a registry like Eureka there.
                In Spring the gateway is usually Spring Cloud Gateway.
              </p>
            </>
          ),
        },
        {
          label: "Call or event",
          title: "Call, or publish an event?",
          state: { config: { email: "sync" }, faults: { emailDown: true } },
          predict: {
            question: "Checkout calls Email and waits for “sent” before it answers. Email goes down for 12 seconds. What do customers see?",
            options: [
              "Nothing: the order still works, the email comes later",
              "“Something went wrong”, although they were charged",
              "A slower checkout",
              "An order without a receipt",
            ],
            answer: 1,
            whyTitle: "Every service you wait for has to be up for you to be up.",
            why: (
              <>
                Ask one question per call: <strong>do I need the answer to reply?</strong> Price and payment: yes, so call. The receipt:
                no, so publish <code>OrderConfirmed</code> and answer. Now Kafka holds the messages while Email is down (watch the count
                grow), and Email catches up later. It also adds up: five services at 99.9% each, all called in a row, give you 99.5%.
              </>
            ),
            reveal: { config: { email: "event" }, faults: { emailDown: true } },
          },
        },
      ],
    },
    {
      title: "When a service is slow",
      scene: "micro-live",
      steps: [
        {
          label: "Cascade",
          title: "Slow is worse than down",
          state: {},
          predict: {
            question: "Payment’s bank stops answering. The order-history page doesn’t use Payment at all. What happens to it?",
            options: ["Nothing", "It gets a little slower", "It goes down too", "Only customers with open payments notice"],
            answer: 2,
            whyTitle: "It goes down too. Watch the threads.",
            why: (
              <>
                A thread that waits for Payment can’t do anything else. Twelve checkouts a second, each waiting 8 s, would need 96 threads;
                the Order service has 30. In about three seconds they’re all orange, and history pages queue for a thread that never
                comes free. This is a{" "}
                <Term def="A failure that spreads from one service to its callers, and to their callers, because they run out of threads, connections or memory while waiting.">cascading failure</Term>
                . If Payment were simply <em>off</em>, calls would fail at once and history would be fine.
              </>
            ),
            reveal: { faults: BANK_HANGS },
          },
          fix: (
            <>
              <p>Never wait without a limit. In this order:</p>
              <ul>
                <li>
                  <strong>A timeout</strong> on every call (next step). It’s the cheapest fix and the one most often missing.
                </li>
                <li>
                  <strong>A circuit breaker</strong> and <strong>a bulkhead</strong>, which the steps after that add.
                </li>
              </ul>
            </>
          ),
        },
        {
          label: "Timeouts",
          title: "Give every call a timeout",
          state: { config: { timeout: 1000 }, faults: BANK_HANGS },
          body: (
            <>
              <p>
                Same incident, with a 1 s timeout. At most about 14 threads are busy, and history never fails. Checkouts still fail during
                the incident, because the bank really is down, but customers hear it after 1 s.
              </p>
              <p>
                Set it a little above the service’s normal{" "}
                <Term def="The response time that 99% of requests beat. The slowest 1% take longer.">p99</Term>, not at a round number.
                Payment normally takes up to 0.45 s: a 0.3 s timeout would fail healthy payments, 30 s protects nobody. In Spring Boot:
              </p>
              <pre>{`spring.http.clients.connect-timeout=500ms
spring.http.clients.read-timeout=1s`}</pre>
              <p>
                One catch: a timeout means <strong>“I don’t know”</strong>, not “it failed”. Payment may still have charged the card. Part 3
                deals with that.
              </p>
            </>
          ),
        },
        {
          label: "Retries",
          title: "The outage that outlives its cause",
          state: { config: { timeout: 1000 }, faults: BROWNOUT },
          predict: {
            question:
              "Payment loses 90% of its capacity for 12 s, then is healthy again. Without retries, checkout is back 5 s later. Now each failed call is tried 3 times. When is checkout back?",
            options: ["Sooner: retries hide the failures", "About the same", "A few seconds later", "Not at all: it stays down"],
            answer: 3,
            whyTitle: "It stays down, although Payment is healthy.",
            why: (
              <>
                Payment can serve 25 calls a second. Failing checkouts now send up to 75, so its queue never empties, every answer comes too
                late, and each late answer causes more retries. That’s a{" "}
                <Term def="Retries adding so much load that the service can’t recover, even after the original problem is gone.">retry storm</Term>
                . Layers multiply it: 3 tries in the gateway times 3 in the service is 9 calls per checkout.
              </>
            ),
            reveal: { config: { timeout: 1000, retry: "immediate" }, faults: BROWNOUT },
          },
          fix: (
            <>
              <p>Retries are useful, if you keep them small:</p>
              <ul>
                <li>
                  Retry in <strong>one layer</strong> only, 2 or 3 tries, and only what can heal: timeouts and 503, never a declined card.
                </li>
                <li>
                  Wait longer each time, with some randomness (<strong>backoff and jitter</strong>), so retries don’t arrive in waves.
                </li>
                <li>
                  Only retry calls that are <strong>safe to repeat</strong>: send the order ID as an idempotency key.
                </li>
                <li>
                  In a long outage, backoff alone only delays the same load. You also need something that stops calling: the next step.
                </li>
              </ul>
            </>
          ),
        },
        {
          label: "Breaker",
          title: "Stop calling for a while",
          state: { config: { timeout: 1000, retry: "backoff", breaker: "infra" }, faults: BROWNOUT },
          body: (
            <>
              <p>
                A <strong>circuit breaker</strong> watches the last calls. When half of them fail it <strong>opens</strong> (✕): for 5 s every call
                fails at once, without touching Payment. Then it’s <strong>half-open</strong> (?): a few test calls decide whether it closes
                again. Payment gets room to empty its queue, and checkout is back 2 s after the incident.
              </p>
              <p>
                Retry and breaker solve different problems: a retry is for a blip, a breaker is for an outage. In Resilience4j the retry
                wraps the breaker, so each try is counted. And only count real failures: a declined card is a correct answer, so put it in{" "}
                <code>ignoreExceptions</code>.
              </p>
              <pre>{`@CircuitBreaker(name = "payment")
@Retry(name = "payment")
PaymentResult charge(Order o) {…}`}</pre>
            </>
          ),
        },
        {
          label: "Bulkhead",
          title: "Don’t let one service take every thread",
          state: { config: { timeout: 3000, breaker: "infra" }, faults: BANK_SLOW, window: SLOW_WINDOW },
          predict: {
            question:
              "Now the bank is slow, not broken: 2.9 s per payment, and that’s allowed, so the timeout is 3 s. The breaker is on. Does it save the history page?",
            options: [
              "Yes, it opens after a few slow calls",
              "No: the calls succeed, so it sees nothing wrong",
              "Yes, but only after 5 s",
              "History isn’t affected",
            ],
            answer: 1,
            whyTitle: "Nothing fails, so nothing opens, and the threads still run out.",
            why: (
              <>
                Twelve checkouts a second for 2.9 s each need 35 threads, and there are 30. A <strong>bulkhead</strong> caps it: at most 12
                threads may wait for Payment, and the 13th checkout is refused at once. History is back to 100%. Some checkouts are refused
                on purpose, which beats everything being down. In Spring 7 that’s <code>@ConcurrencyLimit(12)</code>; Resilience4j has{" "}
                <code>@Bulkhead</code>.
              </>
            ),
            reveal: { config: { timeout: 3000, breaker: "infra", bulkhead: true }, faults: BANK_SLOW, window: SLOW_WINDOW },
          },
        },
        {
          label: "Fallback",
          title: "Can you answer without it?",
          state: { config: { timeout: 1000 }, faults: { loyaltySlowMs: 5000 } },
          body: (
            <>
              <p>
                Checkouts fail again, and every team says their service is fine. A <strong>trace</strong> settles it: each request gets an ID
                that travels along with every call and message, so a tool can draw all the work for one checkout as bars. The longest bar is
                Loyalty.
              </p>
              <p>
                In Spring Boot 4 that’s <code>spring-boot-starter-opentelemetry</code>. Try it in{" "}
                <Link href="/microservices/lab#c=which-service">the lab</Link>.
              </p>
            </>
          ),
          predict: {
            question: "Loyalty hangs. It only tells checkout how many points the customer has. What should checkout do?",
            options: ["Fail: the data is incomplete", "Retry until Loyalty answers", "Carry on without the points", "Show the points from someone similar"],
            answer: 2,
            whyTitle: "Checkout carries on, and nobody loses a sale over points.",
            why: (
              <>
                A <strong>fallback</strong> is a worse answer you can live with: no points shown, a cached price, “we’ll email you”. Decide it
                per call, with the business. There’s no fallback for “was the card charged?”: there, fail honestly.
              </>
            ),
            reveal: { config: { timeout: 1000, fallback: true }, faults: { loyaltySlowMs: 5000 } },
          },
        },
      ],
    },
    {
      title: "One order, many databases",
      scene: "micro-saga",
      steps: [
        {
          label: "No rollback",
          title: "Charged, then Shipping says no",
          state: { config: { ...SAFE, saga: "none" }, faults: { shipRejects: 0.06 }, pick: ["shipRejects"] },
          body: (
            <>
              <p>
                In one app, all of this was one transaction: if shipping failed, the charge rolled back. Now Payment has already committed in
                its own database, and nothing in the Order service can undo that. The customer paid and gets nothing.
              </p>
              <p>
                Why not a transaction across all four?{" "}
                <Term def="Two-phase commit: a coordinator first asks every database “can you commit?”, then tells all of them to commit or roll back.">Two-phase commit</Term>{" "}
                does that, but every database holds its locks until the slowest one answers, and if the coordinator dies in the middle they
                stay locked. And many of the things you call, like a card provider or Kafka, can’t take part at all.
              </p>
            </>
          ),
          fix: (
            <>
              <p>
                Accept that each step commits on its own, and give every step an <strong>undo</strong>. That’s a saga, the next step.
              </p>
              <p>
                And check the order of the steps: if Shipping can tell you up front that it can’t deliver there, ask before you charge.
              </p>
            </>
          ),
        },
        {
          label: "Saga",
          title: "A saga: steps with an undo",
          state: { config: SAFE, faults: { shipRejects: 0.06 }, pick: ["shipRejects"] },
          body: (
            <>
              <p>
                A <strong>saga</strong> is a series of local transactions. If one fails, it runs the undo steps of the ones before it, in
                reverse: refund the card, release the stock, mark the order CANCELLED. An undo is called a <strong>compensation</strong>.
              </p>
              <p>
                It’s not a rollback: the charge really happened, and the customer sees a charge and a refund on their statement. Between the two, the
                system is inconsistent for a moment. That’s{" "}
                <Term def="Different services may disagree for a while, but they all reach the same answer in the end, as long as every step finishes.">eventual consistency</Term>.
              </p>
              <p>
                Also new: checkout answers <strong>202, order received</strong> and the rest happens in the background. Put the step most likely
                to fail early, and steps you can’t undo (like sending the parcel) last.
              </p>
            </>
          ),
        },
        {
          label: "Two styles",
          title: "Choreography or orchestration?",
          state: { config: SAFE },
          predict: {
            question: "This saga is orchestrated: the Order service tells each service what to do. A teammate says: “Just let them react to each other’s events.” What do you lose?",
            options: [
              "Nothing: events are always better",
              "One place that knows where each order is",
              "The ability to undo steps",
              "The database per service",
            ],
            answer: 1,
            whyTitle: "Choreography works, but nobody sees the whole order.",
            why: (
              <>
                Now each service reacts to the previous one’s event. It’s simple and loosely coupled, and good for 2 or 3 steps. Beyond that, “where is
                order 4711?” means reading five services’ logs. With <strong>orchestration</strong> one component keeps the state and can notice
                a missing reply. The risk there is that it slowly absorbs everyone’s business rules.
              </>
            ),
            reveal: { config: CHOREO },
          },
        },
        {
          label: "Crash",
          title: "A crash between two steps",
          state: { config: { ...CHOREO, outbox: false }, faults: { crash: 0.05 }, pick: ["crash"] },
          predict: {
            question: "Payment saves the charge in its database, then publishes PaymentCompleted. It crashes between the two. What happens to the order?",
            options: ["Kafka notices and sends the event", "It stays PENDING forever", "The charge rolls back", "Shipping retries"],
            answer: 1,
            whyTitle: "The order stays PENDING, the card is charged, and no one knows.",
            why: (
              <>
                You can’t write to a database and to Kafka atomically. The{" "}
                <Term def="Save the event in a table in the same database transaction as the change. A separate relay reads the table and publishes it, again and again until it works.">outbox</Term>{" "}
                avoids that: save the event in the <em>same transaction</em> as the charge, and a relay publishes it, even after a restart. It
                may publish twice, so every step must be <strong>idempotent</strong>. An orchestrator with a timeout per step is the second safety net.
              </>
            ),
            reveal: { config: CHOREO, faults: { crash: 0.05 }, pick: ["crash"] },
          },
        },
        {
          label: "Failed undo",
          title: "What if the refund fails?",
          state: { config: { ...SAFE, compRetry: false }, faults: { shipRejects: 0.08, refundFails: 0.5 }, pick: ["shipRejects", "refundFails"] },
          predict: {
            question: "Shipping refused, so the saga refunds the card, and the refund call fails. What now?",
            options: ["Undo the undo", "Cancel the saga and log it", "Retry until it works, then alert a person", "Charge again, to be consistent"],
            answer: 2,
            whyTitle: "A compensation has to finish, so you retry it.",
            why: (
              <>
                There’s nothing to fall back on, so an undo step must be <strong>idempotent</strong> and <strong>retried</strong> with backoff.
                After a few tries it goes to a{" "}
                <Term def="A separate queue for messages that keep failing, so they don’t block the others and a person can look at them.">dead-letter queue</Term>{" "}
                and someone gets an alert. “We have a screen where support finishes these by hand” is a good interview answer.
              </>
            ),
            reveal: { config: SAFE, faults: { shipRejects: 0.08, refundFails: 0.5 }, pick: ["shipRejects", "refundFails"] },
          },
        },
        {
          label: "Isolation",
          title: "Cancelled, and shipped anyway",
          state: { config: { ...SAFE, pendingLock: false }, faults: { cancel: 0.08 }, pick: ["cancel"] },
          body: (
            <>
              <p>
                The customer cancels while the saga is still running. The cancel refunds the card; the saga doesn’t know, and books the
                parcel. Every step worked, and the result is wrong.
              </p>
              <p>
                A database transaction hides its half-finished work. A saga doesn’t: it has no <strong>isolation</strong>, the I in ACID.
                Anyone can read or change an order in the middle.
              </p>
            </>
          ),
          fix: (
            <>
              <p>You add the isolation yourself:</p>
              <ul>
                <li>
                  <strong>Use the status as a lock.</strong> While an order is PENDING, a cancel waits (or gets “try again in a moment”). This is
                  a <em>semantic lock</em>.
                </li>
                <li>
                  <strong>Re-check before you act:</strong> <code>UPDATE … WHERE status = ’PENDING’ AND version = 7</code>. If no row changed,
                  someone was faster.
                </li>
                <li>
                  <strong>Do the risky step last,</strong> so there’s less time in which it can go wrong.
                </li>
              </ul>
              <p>
                Try it in <Link href="/microservices/lab#c=cancelled">Cancelled, then shipped</Link>.
              </p>
            </>
          ),
        },
        {
          label: "Contracts",
          title: "Renaming one field",
          state: { config: { ...CHOREO, schema: "rename" }, faults: { schemaDeploy: true }, pick: ["schemaDeploy"] },
          predict: {
            question:
              "Payment renames “amount” to “amountCents” in its event and deploys. All of Payment’s tests pass. What happens to the next order?",
            options: ["Shipping reads the new field", "Kafka rejects the message", "Shipping can’t read it, and the order is stuck", "The old field is filled in automatically"],
            answer: 2,
            whyTitle: "An event is a public API, even if nobody wrote that down.",
            why: (
              <>
                Change it in two steps: <strong>expand</strong> (send both fields, move every reader), then <strong>contract</strong> (drop the
                old one). Both versions always run side by side during a deploy, so there’s no moment when everyone switches. Contract tests
                (Pact, Spring Cloud Contract) or a schema registry catch the break before it ships. Adding an optional field is always safe.
              </>
            ),
            reveal: { config: CHOREO, faults: { schemaDeploy: true } },
          },
        },
      ],
    },
  ],
  lab: {
    blurb: "Six services, 60 seconds of traffic, and a bad day: a hanging bank, retry storms, crashes, lost and repeated messages. Change the design, and the same minute replays.",
    items: ["One slow service takes everything down", "The outage that outlives its cause", "Which service is slow?", "Charged, but no parcel", "The refund that failed", "Cancelled, then shipped", "Ship it"],
  },
  reference,
  quiz,
  footnote:
    "How microservices work together, explained visually · The diagrams and the lab run one simulation of thread pools, queues, timeouts, breakers and sagas. Outcomes follow from the mechanics; capacities, delays and fault rates are illustrative. Spring details checked against Spring Boot 4 and Resilience4j docs, December 2026.",
};
