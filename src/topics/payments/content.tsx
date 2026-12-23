import Link from "next/link";
import { Term } from "@/components/content";
import { getTopic } from "@/topics/registry";
import type { TopicContent } from "@/topics/types";
import { quiz, reference } from "./reference";

/*
 * Each step shows one checkout from src/engines/payments/sim.ts, simulated with the step's config and faults
 * (checked by running the simulation). Change a state, re-check the text.
 * Typographic apostrophes (’) avoid the JSX entity/space quirk; spaces next to inline tags are {" "}.
 */

/** A production-grade setup that steps switch single protections off from. */
const SAFE = {
  clientRetry: "backoff",
  idempotency: "store-first",
  unknown: "query-psp",
  webhookDedupe: true,
  monotonicStates: true,
  publish: "outbox",
  consumers: "idempotent",
  compensation: true,
  ledger: "double-entry",
  money: "cents",
  walletLock: "conditional",
  reconciler: true,
} as const;

/** Checkout #2 in the simulation is a $49.99 card payment: used whenever a step needs "a card checkout". */
const CARD = { id: 1 };

export const content: TopicContent = {
  meta: getTopic("payments")!,
  promise:
    "Why payment systems charge twice, lose orders and drift by a cent, and the patterns that stop it: idempotency keys, handling timeouts that hide a success, webhooks, the transactional outbox, idempotent consumers, sagas, double-entry ledgers in integer cents, atomic balance updates and reconciliation. One checkout at a time, as a sequence diagram.",
  facts: ["14 steps", "Payments lab with 12 challenges", "For backend engineers"],
  parts: [
    {
      title: "Every call can fail after it worked",
      scene: "payments-sequence",
      steps: [
        {
          label: "The flow",
          title: "One checkout, end to end",
          state: { config: SAFE, pick: { clean: "card" } },
          body: (
            <>
              <p>
                A customer pays $49.99. Fernhill’s checkout API asks the{" "}
                <Term def="Payment service provider: the company (Stripe, Adyen and others) that actually charges the card through the card networks.">PSP</Term>{" "}
                to charge the card and gets “charged” back. A moment later the PSP also sends a{" "}
                <Term def="An HTTP call the PSP makes to your system to report what happened to a payment. It’s the PSP’s source of truth, delivered at least once.">webhook</Term>{" "}
                saying the same thing.
              </p>
              <p>
                Then the order is saved as paid, an <code>OrderPaid</code> event goes out, fulfilment ships the parcel and email sends
                the receipt, and the ledger records the money. Eleven messages, and any of them can fail.
              </p>
            </>
          ),
        },
        {
          label: "Idempotency",
          title: "The double click",
          state: { config: { ...SAFE, idempotency: "off" }, faults: { doubleClick: 1 }, pick: { fault: "doubleClick" } },
          predict: {
            question: "The customer double-clicks Pay. Two identical requests reach the checkout API a few milliseconds apart. What happens?",
            options: ["The browser only sends one request", "The card is charged twice", "The second request fails with an error", "The PSP notices and refuses the second charge"],
            answer: 1,
            whyTitle: "Nothing told the server the two requests were the same payment.",
            why: (
              <>
                Each request is processed independently, so the card is charged twice. Now each checkout carries an{" "}
                <Term def="A unique ID the client generates for one logical operation and sends with every attempt at it, so the server can recognise repeats.">idempotency key</Term>.
                The API inserts it with a UNIQUE constraint before calling the PSP, so the second request hits the existing row and gets the
                first request’s result instead of a new charge.
              </>
            ),
            reveal: { config: SAFE, faults: { doubleClick: 1 }, pick: { fault: "doubleClick" } },
          },
        },
        {
          label: "Idempotency",
          title: "Store the key first, not after",
          state: { config: { ...SAFE, idempotency: "check" }, faults: { doubleClick: 1 }, pick: { fault: "doubleClick" } },
          body: (
            <>
              <p>
                A common half-fix: keep the key, but look it up only among <em>finished</em> payments. Watch the second request: it checks
                while the first is still waiting for the PSP, finds nothing, and charges again.
              </p>
              <p>
                The key has to be stored <strong>before</strong> the side effect, as an “in progress” row. A repeat then either waits for
                the first result or gets it straight away. The same key is also forwarded to the PSP, which dedupes on its side too.
              </p>
            </>
          ),
        },
        {
          label: "Timeouts",
          title: "A timeout is not a failure",
          state: { config: { ...SAFE, clientRetry: "off", unknown: "fail" }, faults: { lostResponse: 1 }, pick: { fault: "lostResponse" } },
          predict: {
            question:
              "The PSP charges the card, but its response is lost and the call times out after 3 seconds. The API marks the payment failed and tells the customer. What happens next?",
            options: ["Nothing: the charge is cancelled automatically", "The customer pays again and is charged twice", "The webhook fixes everything before the customer notices", "The PSP retries the response"],
            answer: 1,
            whyTitle: "“Timed out” means “I don’t know”, and the API guessed wrong.",
            why: (
              <>
                The customer is told the payment failed, so they pay again with a new checkout: a new key, a second charge. The webhook later
                confirms the first charge, but by then they’ve paid twice. Now the API asks the PSP for the payment’s real status before
                answering (retrying with the same key works too), and the customer is told the truth: charged once.
              </>
            ),
            reveal: { config: { ...SAFE, clientRetry: "off" }, faults: { lostResponse: 1 }, pick: { fault: "lostResponse" } },
          },
        },
      ],
    },
    {
      title: "Events you can trust",
      scene: "payments-sequence",
      steps: [
        {
          label: "Webhooks",
          title: "The same webhook, twice",
          state: { config: { ...SAFE, webhookDedupe: false, ledger: "balance", consumers: "naive" }, faults: { webhookDup: 1 }, pick: CARD },
          body: (
            <>
              <p>
                PSPs deliver webhooks <strong>at least once</strong>: a slow 200 response or a network blip, and the same event comes
                again. This handler treats every delivery as new, so the merchant is credited twice and <code>OrderPaid</code> is
                published twice: a second parcel and a second receipt.
              </p>
              <p>
                Store each processed event ID with a UNIQUE constraint, and ignore repeats. Respond 2xx quickly and process asynchronously,
                and verify the signature, so only the PSP can call you.
              </p>
            </>
          ),
        },
        {
          label: "Webhooks",
          title: "Events arrive in any order",
          state: { config: { ...SAFE, monotonicStates: false }, faults: { webhookOutOfOrder: 1 }, pick: CARD },
          body: (
            <>
              <p>
                The customer’s first card attempt failed its 3-D Secure check, and the second succeeded. The events arrive in the wrong
                order: “succeeded” first, then the older “failed”, which overwrites it. A paid order is cancelled.
              </p>
              <p>
                Make the state machine one-way: once a payment has succeeded, it can only move forward (to refunded or disputed), never back
                to failed. Older events are ignored. The order events arrive in must not matter.
              </p>
            </>
          ),
        },
        {
          label: "Outbox",
          title: "Paid, but never shipped",
          state: { config: { ...SAFE, publish: "dual-write" }, faults: { crashAfterCommit: 1 }, pick: CARD },
          predict: {
            question:
              "The service commits “order paid” to its database, then publishes OrderPaid to Kafka. It crashes between the two. What happens to the order?",
            options: ["Kafka replays the event when the service restarts", "It’s paid but never shipped: nobody heard about it", "The database rolls back the commit", "Fulfilment polls the database and finds it"],
            answer: 1,
            whyTitle: "Two writes to two systems can’t be atomic.",
            why: (
              <>
                That’s the{" "}
                <Term def="Updating a database and publishing a message as two separate steps, so a crash between them leaves the two out of sync.">dual-write problem</Term>.
                Now the event is written to an{" "}
                <Term def="A table in the same database as the business data. The event row commits in the same transaction; a relay publishes it afterwards.">outbox</Term>{" "}
                table in the same transaction as the order. If the service crashes, the row is still there, and the relay publishes it
                after the restart.
              </>
            ),
            reveal: { config: SAFE, faults: { crashAfterCommit: 1 }, pick: CARD },
          },
        },
        {
          label: "Consumers",
          title: "At-least-once means sometimes twice",
          state: { config: { ...SAFE, consumers: "naive" }, faults: { redelivery: 1 }, pick: CARD },
          body: (
            <>
              <p>
                The outbox relay and Kafka both promise at-least-once delivery, never exactly-once. After a consumer-group rebalance the same{" "}
                <code>OrderPaid</code> arrives twice, and a naive consumer ships a second parcel and sends a second email.
              </p>
              <p>
                Make every consumer{" "}
                <Term def="A consumer that records the IDs of messages it has processed (an ‘inbox’), in the same transaction as its side effect, and skips repeats.">idempotent</Term>:
                record the message ID in the same transaction as the side effect, and skip IDs it has seen.
              </p>
            </>
          ),
        },
        {
          label: "Sagas",
          title: "Undo what you can’t roll back",
          state: { config: { ...SAFE, compensation: false }, faults: { outOfStock: 1 }, pick: CARD },
          body: (
            <>
              <p>
                The card is charged, and then the last item sells out. There’s no transaction spanning the PSP and the warehouse, so
                nothing rolls back: the customer has paid for nothing.
              </p>
              <p>
                A{" "}
                <Term def="A sequence of local transactions where each step has a compensating action that undoes it if a later step fails.">saga</Term>{" "}
                gives each step an undo: release the stock, refund the charge. Compensations are network calls too, so they need their own
                idempotency keys. An orchestrator that runs the steps is easier to follow than services reacting to each other’s events. Crashes, failed refunds and
                cancels in the middle of a saga are in <Link href="/microservices/explain#12">Microservices</Link>.
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "Money itself",
      scene: "payments-sequence",
      steps: [
        {
          label: "Ledgers",
          title: "Integer cents, balanced entries",
          state: { config: { ...SAFE, money: "float" }, pick: { id: 2 } },
          body: (
            <>
              <p>
                A $15.00 payment with a 1.5% fee. In floating point, 15.00 × 0.015 is 0.22499999999999998, which rounds to $0.22 instead of
                $0.23. One cent, and across a million payments, real money. Floats can’t represent most decimal fractions exactly.
              </p>
              <p>
                Store money as integers in{" "}
                <Term def="The smallest unit of a currency, such as cents for dollars. Amounts are stored as whole numbers of it.">minor units</Term>,
                with explicit rounding rules. Record every movement as a{" "}
                <Term def="Every transaction writes at least two lines that sum to zero: money leaves one account and enters another. Entries are never edited; mistakes are fixed with reversing entries.">double-entry</Term>{" "}
                transaction keyed by payment ID, so each payment balances to zero and can’t be recorded twice.
              </p>
            </>
          ),
        },
        {
          label: "Concurrency",
          title: "The overdraft race",
          state: { config: { ...SAFE, walletLock: "none" }, faults: { concurrentDebit: 1 }, pick: { fault: "concurrentDebit" } },
          body: (
            <>
              <p>
                A wallet holds $50, and two $40 payments arrive at the same moment. Both read the balance, both see enough, and both
                subtract: the wallet ends at −$30. Read, check, write is three steps, and the other request slips in between.
              </p>
              <p>
                Make the check part of the write: <code>UPDATE wallet SET balance = balance − 40 WHERE id = … AND balance ≥ 40</code>. Zero
                rows updated means insufficient funds. A row lock (<code>SELECT … FOR UPDATE</code>) also works, but serialises every
                debit on a busy wallet. If the rule covers two accounts, one UPDATE isn’t enough: see{" "}
                <Link href="/databases/lab#c=write-skew">Two checks passed, one rule broken</Link>.
              </p>
            </>
          ),
        },
        {
          label: "Retries",
          title: "Retry storms",
          state: { config: { ...SAFE, clientRetry: "immediate", unknown: "fail" }, faults: { pspBrownout: 0.25 }, pick: { fault: "pspBrownout" } },
          body: (
            <>
              <p>
                The PSP is struggling, and a quarter of calls time out. Every app retries immediately, which doubles the load exactly when
                there’s the least capacity, so the retries fail too. In the lab, immediate retries leave 89 of 400 checkouts failed; no
                retries, 61.
              </p>
              <p>
                <Term def="Waiting longer after each failed attempt (exponential backoff), plus a random offset (jitter) so clients don’t retry in lockstep.">Exponential backoff with jitter</Term>{" "}
                spreads retries out and gives the PSP room to recover: 8 failures. Idempotency keys are what make those retries safe.
              </p>
            </>
          ),
        },
        {
          label: "Reconciliation",
          title: "The backstop",
          state: { config: SAFE, faults: { pspBrownout: 0.25 }, pick: { fault: "pspBrownout" } },
          body: (
            <>
              <p>
                Sometimes the PSP never answers the charge, the status check, or with a webhook. Your system can’t know what it never heard,
                so this payment sits in “processing”.
              </p>
              <p>
                Every night a{" "}
                <Term def="A job that compares your payments and ledger with the PSP’s settlement report and the bank statement, and resolves every difference.">reconciler</Term>{" "}
                compares your records with the PSP’s settlement file. It finds this payment was never charged, closes it, and in other cases
                refunds duplicates or fixes the ledger.
              </p>
            </>
          ),
        },
        {
          label: "Summary",
          title: "“Exactly once” is a combination",
          state: { config: SAFE, faults: { doubleClick: 1, webhookDup: 1, redelivery: 1 }, pick: CARD },
          body: (
            <>
              <p>
                No network delivers exactly once. Payment systems get the <em>effect</em> of exactly once by combining at-least-once delivery
                (retries, webhooks, the outbox), idempotency at every hop (keys, event IDs, idempotent consumers), and reconciliation for
                whatever slips through. This checkout meets a double click, a duplicate webhook and a redelivered event, and is still charged,
                shipped and emailed exactly once.
              </p>
              <p>
                In the <Link href="/payments/lab">Payments Lab</Link> you start from a naive system where 136 of 400 checkouts go wrong, and
                fix it one incident at a time, through 12 interview-style challenges.
              </p>
            </>
          ),
        },
      ],
    },
  ],
  lab: {
    blurb: "A payment system you break and fix: 400 checkouts meet double clicks, lost responses, duplicate and stale webhooks, crashes, races and float maths.",
    items: ["The double click", "Timeout after success", "The webhook arrives twice", "Paid, never shipped", "Charged, out of stock", "The overdraft race", "Ship it"],
  },
  reference,
  quiz,
  footnote:
    "How payments stay correct, explained visually · The lab simulates 400 checkouts with seeded faults; outcomes follow from the mechanics (real float maths included), but the rates and timings are illustrative.",
};
