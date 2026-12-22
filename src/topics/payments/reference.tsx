import Link from "next/link";
import { Callout, Prose } from "@/components/content";
import type { QuizQuestion, RefSection } from "../types";
import { drill } from "./interview";

export const reference: RefSection[] = [
  drill,
  {
    id: "flow",
    title: "A card payment, end to end",
    description:
      "Card payment flow end to end: authorise, capture, settle, payout, all six actors, state transitions, and why async webhooks are the source of truth.",
    body: (
      <Prose>
        <p>
          Every card charge crosses six parties and multiple networks—any hop can stall after money already moved. Trace
          failures across the flow in the{" "}<Link href="/payments/lab">Payments Lab</Link>.
        </p>
        <h4>The six actors</h4>
        <ul>
          <li>
            <strong>Customer:</strong>{" "}cardholder who initiates checkout and completes extra verification (such as 3D
            Secure) when challenged.
          </li>
          <li>
            <strong>Merchant:</strong>{" "}the business selling the goods and defining refund, tax, and order rules.
          </li>
          <li>
            <strong>Your payment service:</strong>{" "}persists orders, idempotency keys, and ledger entries, and enforces
            valid state transitions.
          </li>
          <li>
            <strong>PSP / acquirer:</strong>{" "}a provider such as Stripe or Adyen (often paired with or acting as an
            acquiring bank) that tokenises cards, submits requests, and sends webhooks and settlement files.
          </li>
          <li>
            <strong>Card network:</strong>{" "}Visa, Mastercard, or similar scheme routing messages between acquirer and
            issuer and running clearing.
          </li>
          <li>
            <strong>Issuer:</strong>{" "}the customer’s bank; checks funds, fraud risk, and 3DS, then approves, declines,
            and transfers settled cash.
          </li>
        </ul>
        <h4>Authorise, capture, settle, payout</h4>
        <ul>
          <li>
            <strong>Authorise:</strong>{" "}places a temporary hold on the cardholder’s available limit or balance; no
            money moves yet.
          </li>
          <li>
            <strong>Capture:</strong>{" "}confirms the final amount (immediately at checkout or later at dispatch) so the
            charge enters clearing.
          </li>
          <li>
            <strong>Settle:</strong>{" "}the issuer transfers cleared funds via the network to the acquirer/PSP in daily
            batches, minus fees.
          </li>
          <li>
            <strong>Payout:</strong>{" "}the PSP sweeps settled net funds to the merchant’s bank account on a schedule.
          </li>
        </ul>
        <h4>Payment state machine</h4>
        <table>
          <thead>
            <tr>
              <th>State</th>
              <th>From</th>
              <th>Trigger</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <code>created</code>
              </td>
              <td>—</td>
              <td>Checkout saves payment record locally before calling the PSP</td>
            </tr>
            <tr>
              <td>
                <code>processing</code>
              </td>
              <td>
                <code>created</code>,{" "}<code>requires_action</code>
              </td>
              <td>Request sent to PSP, or customer returns from verification</td>
            </tr>
            <tr>
              <td>
                <code>requires_action</code>
              </td>
              <td>
                <code>processing</code>
              </td>
              <td>Issuer demands 3D Secure (SCA) or redirect authentication</td>
            </tr>
            <tr>
              <td>
                <code>succeeded</code>
              </td>
              <td>
                <code>processing</code>
              </td>
              <td>Capture confirmed via sync reply, webhook, or status lookup</td>
            </tr>
            <tr>
              <td>
                <code>failed</code>
              </td>
              <td>
                <code>processing</code>,{" "}<code>requires_action</code>
              </td>
              <td>Issuer decline, fraud block, or expired/abandoned challenge</td>
            </tr>
            <tr>
              <td>
                <code>refunded</code>
              </td>
              <td>
                <code>succeeded</code>
              </td>
              <td>Merchant initiates full or partial refund and PSP confirms</td>
            </tr>
            <tr>
              <td>
                <code>disputed</code>
              </td>
              <td>
                <code>succeeded</code>
              </td>
              <td>Cardholder opens a chargeback through their issuing bank</td>
            </tr>
          </tbody>
        </table>
        <Callout kind="insight" title="Source of truth: webhooks and settlement, not the sync HTTP reply">
          <p>
            A synchronous HTTP response only reports what arrived before the socket closed; it cannot report dropped
            packets, async 3DS completion, refunds, or chargebacks. Treat signed{" "}<strong>webhooks</strong>{" "}(backed
            by status polling and settlement reconciliation) as authoritative.
          </p>
        </Callout>
      </Prose>
    ),
  },
  {
    id: "idempotency",
    title: "Idempotency keys",
    description:
      "Idempotency keys in payments: client generation, DB storage before the PSP call, unique constraints, payload mismatches, concurrent locks, and replay.",
    body: (
      <Prose>
        <p>
          Clients double-click and networks drop replies. An{" "}<strong>idempotency key</strong>{" "}makes repeating a
          mutation return the same outcome as running it once—test missing or late keys in the{" "}
          <Link href="/payments/lab">Payments Lab</Link>.
        </p>
        <ul>
          <li>
            <strong>Who generates it and what it scopes:</strong>{" "}the caller creates a random key (such as a UUIDv4)
            per{" "}<strong>one logical operation</strong>{" "}(one checkout attempt), never a fresh key per retry. Pass a
            persisted key onward to the PSP as well.
          </li>
          <li>
            <strong>Store before the side effect:</strong>{" "}insert the key into your relational database{" "}
            <em>before</em>{" "}calling the PSP, enforced by a{" "}<code>UNIQUE</code>{" "}constraint on{" "}
            <code>(caller_id, key)</code>. An in-memory cache vanishes on crashes and fails across pods.
          </li>
          <li>
            <strong>Concurrent requests (in-flight lock):</strong>{" "}the first insert claims a short-lived lock
            (e.g.{" "}<code>{"status = 'locked'"}</code>{" "}with a lease). A parallel duplicate sees the active
            lock and receives{" "}<code>409 Conflict</code>{" "}instead of firing a second charge.
          </li>
          <li>
            <strong>Payload mismatch check:</strong>{" "}store a canonical{" "}<code>req_hash</code>{" "}(amount, currency,
            order ID) with the key. If the same key arrives with a different payload, reject with{" "}<code>422</code>{" "}
            (or{" "}<code>409</code>)—never silently replay an old charge.
          </li>
          <li>
            <strong>Response replay and expiry:</strong>{" "}once the PSP replies, persist status code and body inside the
            same transaction as your payment update so retries replay the cached response. Keep keys past all retry
            windows (typically 24–72 hours, or permanently per payment attempt); after expiry, reusing a key starts a new
            operation.
          </li>
        </ul>
        <pre>
          <code>
            {"hash = sha256(canonical(req))\n"}
            {"won  = db.insertIgnore(\"idempotency_keys\", { key, hash, status: \"locked\", lease: now + 35s })\n"}
            <span className="k">{"if"}</span>
            {" !won:\n"}
            {"  row = db.get(\"idempotency_keys\", key)\n"}
            {"  "}
            <span className="k">{"if"}</span>
            {" row.hash != hash: "}
            <span className="k">{"return"}</span>
            {" 422         "}
            <span className="c">{"// same key, different payload"}</span>
            {"\n  "}
            <span className="k">{"if"}</span>
            {" row.status == \"completed\": "}
            <span className="k">{"return"}</span>
            {" row.code, row.body\n  "}
            <span className="k">{"if"}</span>
            {" row.status == \"locked\" && row.lease > now: "}
            <span className="k">{"return"}</span>
            {" 409\n  "}
            <span className="k">{"return"}</span>
            {" resolveViaPspLookup(key)     "}
            <span className="c">{"// prior attempt timed out or crashed"}</span>
            {"\n\nres = psp.charge(req, idempotencyKey = key)\n"}
            <span className="k">{"if"}</span>
            {" res.timedOut:\n"}
            {"  db.setStatus(key, \"processing\")       "}
            <span className="c">{"// never delete key; poll or wait for webhook"}</span>
            {"\n  "}
            <span className="k">{"return"}</span>
            {" 202\n"}
            {"db.tx(() => { savePayment(res); saveCompleted(key, res.code, res.body) })\n"}
            <span className="k">{"return"}</span>
            {" res.code, res.body"}
          </code>
        </pre>
      </Prose>
    ),
  },
  {
    id: "unknown-outcomes",
    title: "Timeouts and unknown outcomes",
    description:
      "Handle payment timeouts and unknown outcomes using same-key retries, exponential backoff and jitter, retry budgets, retry rules, and status resolution.",
    body: (
      <Prose>
        <p>
          Over a network, a{" "}<strong>timeout is not a failure</strong>—it only means you stopped listening. The PSP
          may never have received the request, or it may have charged the card just before the reply was lost. Explore
          brownouts in the{" "}<Link href="/payments/lab">Payments Lab</Link>.
        </p>
        <h4>Three ways to resolve an unknown outcome</h4>
        <ol>
          <li>
            <strong>Retry with the same idempotency key:</strong>{" "}safe for transient errors; if the PSP already ran
            the charge, it replays the original result.
          </li>
          <li>
            <strong>Query the PSP’s status API:</strong>{" "}fetch the payment by its ID or idempotency key to learn its
            real state.
          </li>
          <li>
            <strong>Wait for the webhook (backed by reconciliation):</strong>{" "}leave the payment in{" "}
            <code>processing</code>{" "}until an authoritative event or settlement report arrives.
          </li>
        </ol>
        <h4>Backoff, jitter, and retry budgets</h4>
        <p>
          Immediate retries in a brownout turn a wobble into a retry storm. Space attempts with{" "}
          <strong>exponential backoff</strong>{" "}(for example 1 s, 2 s, 4 s) plus random{" "}<strong>jitter</strong>{" "}
          (randomising delay up to the backoff ceiling) so callers don’t stampede together. Cap attempts with a per-call
          limit and a service-wide{" "}<strong>retry budget</strong>{" "}(for example, pausing retries once retry traffic
          exceeds ~10–20% of requests or a circuit breaker opens).
        </p>
        <h4>Which errors are retryable</h4>
        <table>
          <thead>
            <tr>
              <th>Condition / status</th>
              <th>Retry?</th>
              <th>Next step</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Timeout / socket reset</td>
              <td className="yes">Yes</td>
              <td>Retry with same idempotency key + jitter, or leave{" "}<code>processing</code></td>
            </tr>
            <tr>
              <td>
                <code>429</code>,{" "}<code>502</code>,{" "}<code>503</code>,{" "}<code>504</code>
              </td>
              <td className="yes">Yes</td>
              <td>
                Honour{" "}<code>Retry-After</code>{" "}if sent, apply backoff + jitter within retry budget
              </td>
            </tr>
            <tr>
              <td>
                <code>400</code>,{" "}<code>401</code>,{" "}<code>403</code>,{" "}<code>422</code>
              </td>
              <td className="no">No</td>
              <td>Bad payload or credentials; fix the request rather than retrying</td>
            </tr>
            <tr>
              <td>
                <code>402</code>{" "}/ issuer card decline
              </td>
              <td className="no">No</td>
              <td>
                Mark{" "}<code>failed</code>; ask the customer for another payment method
              </td>
            </tr>
            <tr>
              <td>
                <code>409</code>{" "}payload mismatch
              </td>
              <td className="no">No</td>
              <td>Stop immediately; caller reused an old key for a different order</td>
            </tr>
          </tbody>
        </table>
        <p>
          <strong>Resolving{" "}<code>processing</code>:</strong>{" "}never flip an unresolved charge to{" "}
          <code>failed</code>. Keep it in{" "}<code>processing</code>, show the user a pending confirmation state, and
          resolve via webhooks, an async background poller with backoff, and nightly reconciliation.
        </p>
      </Prose>
    ),
  },
  {
    id: "webhooks",
    title: "Webhooks",
    description:
      "Reliable webhook handling: at-least-once delivery, event-ID deduplication, monotonic state machines, HMAC signatures, replay checks, and fast 2xx acks.",
    body: (
      <Prose>
        <p>
          PSPs deliver webhooks{" "}<strong>at least once</strong>{" "}and with no ordering guarantee across retries. Test
          duplicate and out-of-order deliveries in the{" "}<Link href="/payments/lab">Payments Lab</Link>.
        </p>
        <ul>
          <li>
            <strong>Verify signatures and replay windows:</strong>{" "}compute the HMAC (usually HMAC-SHA256 over{" "}
            <code>{'timestamp + "." + raw_body'}</code>) using constant-time comparison, supporting two active
            signing secrets during rotation. Reject stale timestamps (commonly older than ~5 minutes) to block captured
            replays.
          </li>
          <li>
            <strong>Deduplicate by event ID:</strong>{" "}insert the PSP’s unique{" "}<code>event_id</code>{" "}into a{" "}
            <code>webhook_events</code>{" "}table with a{" "}<code>UNIQUE</code>{" "}constraint inside the same DB
            transaction as your state update (or inbox write). Duplicate deliveries hit the constraint and return{" "}
            <code>200 OK</code>{" "}as a no-op.
          </li>
          <li>
            <strong>Monotonic state machine for out-of-order events:</strong>{" "}network delays can deliver{" "}
            <code>payment.failed</code>{" "}after{" "}<code>payment.succeeded</code>. Enforce forward-only transitions in
            SQL (<code>WHERE status IN (:allowed_from)</code>): never regress out of terminal states such as{" "}
            <code>succeeded</code>{" "}or{" "}<code>refunded</code>, and compare event{" "}<code>version</code>{" "}or PSP
            timestamps when non-terminal states can repeat.
          </li>
          <li>
            <strong>Acknowledge fast, process asynchronously:</strong>{" "}PSPs time out deliveries quickly (often within a
            few seconds) and retry on slow handlers. Verify the signature, persist the raw event or enqueue it locally,
            and return{" "}<code>200 OK</code>{" "}immediately; send receipts, update analytics, and trigger fulfilment
            in background workers.
          </li>
        </ul>
        <Callout kind="pitfall" title="When your endpoint is down">
          <p>
            PSPs retry missed webhooks with backoff for hours or days (commonly 24–72 hours) before dropping or
            disabling the webhook endpoint. Never rely solely on live webhooks: after an outage, actively poll the PSP’s
            events or payment status API and verify everything via reconciliation.
          </p>
        </Callout>
      </Prose>
    ),
  },
  {
    id: "outbox",
    title: "The dual-write problem and the outbox",
    description:
      "Solve dual-write failures with the transactional outbox, polling vs CDC relays, aggregate ordering, idempotent inbox consumers, and why 2PC falls short.",
    body: (
      <Prose>
        <p>
          Updating a database and publishing to Kafka or SQS are two separate network writes. Without atomicity, one can
          succeed while the other fails—reproduce lost and duplicate events in the{" "}
          <Link href="/payments/lab">Payments Lab</Link>.
        </p>
        <ul>
          <li>
            <strong>Commit then publish:</strong>{" "}if the process crashes or the broker blips after{" "}
            <code>COMMIT</code>, the order stays{" "}<code>paid</code>{" "}while{" "}<code>OrderPaid</code>{" "}is lost
            forever—charged and never shipped.
          </li>
          <li>
            <strong>Publish then commit:</strong>{" "}if the database rolls back after publishing, downstream consumers act
            on a ghost payment that never existed.
          </li>
        </ul>
        <h4>Transactional outbox + relay</h4>
        <p>
          Write the domain update and an{" "}<code>outbox</code>{" "}row inside the{" "}
          <strong>same local DB transaction</strong>—both commit or neither does. A separate{" "}<strong>relay</strong>{" "}
          reads committed outbox rows and publishes them to the broker. Because the relay can crash after publishing and
          before marking a row sent, delivery is{" "}<strong>at least once</strong>.
        </p>
        <table>
          <thead>
            <tr>
              <th>Relay pattern</th>
              <th>How it works</th>
              <th>Trade-off</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <strong>Polling relay</strong>
              </td>
              <td>
                Queries{" "}<code>published_at IS NULL</code>{" "}on an interval
              </td>
              <td>Simple to build and operate; adds DB polling queries and tens-to-hundreds ms lag</td>
            </tr>
            <tr>
              <td>
                <strong>CDC (e.g. Debezium)</strong>
              </td>
              <td>Tails the database WAL/binlog directly into the broker</td>
              <td>Sub-second lag and minimal primary read load; adds connector ops and WAL coupling</td>
            </tr>
          </tbody>
        </table>
        <ul>
          <li>
            <strong>Per-aggregate ordering:</strong>{" "}partition broker topics by{" "}<code>aggregate_id</code>{" "}(such
            as{" "}<code>order_id</code>) and relay in commit/sequence order so{" "}<code>OrderPaid</code>{" "}never
            overtakes{" "}<code>OrderCreated</code>.
          </li>
          <li>
            <strong>Inbox / idempotent consumers:</strong>{" "}at-least-once relays and consumer rebalances deliver
            duplicates. Store incoming{" "}<code>message_id</code>{" "}in a{" "}<code>processed_messages</code>{" "}
            table (<code>UNIQUE</code>{" "}key) in the consumer’s transaction—or before non-DB side effects such as emails.
          </li>
          <li>
            <strong>Why 2PC / XA is rarely used:</strong>{" "}distributed two-phase commit holds locks across network
            hops, stalls if the coordinator fails mid-prepare, hurts throughput, and isn’t supported across HTTP PSPs or
            most modern brokers.
          </li>
        </ul>
      </Prose>
    ),
  },
  {
    id: "sagas",
    title: "Sagas and compensation",
    description:
      "Coordinate multi-service checkouts with sagas and idempotent compensations, orchestration vs choreography, semantic locks, and pending customer states.",
    body: (
      <Prose>
        <p>
          Checkout spans Inventory, Payments, and Fulfilment, each owning its own database. A{" "}<strong>saga</strong>{" "}
          replaces distributed rollbacks with local ACID transactions paired with{" "}
          <strong>compensating actions</strong>—test stock-out rollbacks in the{" "}
          <Link href="/payments/lab">Payments Lab</Link>.
        </p>
        <table>
          <thead>
            <tr>
              <th>Step</th>
              <th>Local transaction</th>
              <th>Compensating action (if a later step fails)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>1. Inventory</td>
              <td>Reserve stock for order</td>
              <td>Release stock reservation back to available pool</td>
            </tr>
            <tr>
              <td>2. Payment</td>
              <td>Authorise / capture charge via PSP</td>
              <td>Issue full PSP refund (or void uncaptured hold)</td>
            </tr>
            <tr>
              <td>3. Fulfilment</td>
              <td>Create shipment / warehouse pick task</td>
              <td>Cancel shipment before dispatch (or trigger return flow)</td>
            </tr>
          </tbody>
        </table>
        <h4>Orchestration vs choreography</h4>
        <table>
          <thead>
            <tr>
              <th>Dimension</th>
              <th>Orchestration</th>
              <th>Choreography</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <strong>Visibility</strong>
              </td>
              <td>High: central state machine tracks every step and timeout</td>
              <td>Low: workflow lives implicitly across services and topics</td>
            </tr>
            <tr>
              <td>
                <strong>Coupling</strong>
              </td>
              <td>Orchestrator knows every step; workers stay focused</td>
              <td>No central hub, yet services couple to each other’s events</td>
            </tr>
            <tr>
              <td>
                <strong>When to use</strong>
              </td>
              <td>Multi-step payment flows with retries, timeouts, and branching</td>
              <td>Simple 2–3 step flows with straightforward event reactions</td>
            </tr>
          </tbody>
        </table>
        <ul>
          <li>
            <strong>Compensations must be idempotent:</strong>{" "}refunds and stock releases time out too. Key every
            compensation by{" "}<code>saga_id + step</code>{" "}so retries never issue two refunds or restore stock twice.
          </li>
          <li>
            <strong>Semantic locks:</strong>{" "}sagas lack cross-service isolation. Mark rows as{" "}
            <code>PENDING</code>{" "}or{" "}<code>RESERVED</code>{" "}until the saga finishes so concurrent checkouts or
            cancellations cannot double-allocate stock or spend unconfirmed balances.
          </li>
          <li>
            <strong>What “eventually consistent” means to users:</strong>{" "}show honest intermediate states (“Confirming
            payment” or “Out of stock—refund initiated, 3–5 business days”) rather than confirming prematurely and
            reversing quietly later.
          </li>
        </ul>
      </Prose>
    ),
  },
  {
    id: "ledger",
    title: "Ledgers and money",
    description:
      "Build audit-proof ledgers using balanced double-entry rows, append-only reversing entries, integer minor units, rounding rules, and a worked fee example.",
    body: (
      <Prose>
        <p>
          A mutable{" "}<code>balance</code>{" "}column tells you what a wallet holds today, never how it got there. An
          audit-grade ledger uses{" "}<strong>double-entry</strong>,{" "}<strong>append-only</strong>{" "}records in
          integer{" "}<strong>minor units</strong>—catch lost cents in the{" "}
          <Link href="/payments/lab">Payments Lab</Link>.
        </p>
        <ul>
          <li>
            <strong>Double-entry invariant:</strong>{" "}every transaction creates at least two entries (debits and
            credits) whose signed sum is{" "}<strong>exactly zero</strong>. Money never appears or vanishes; it only
            moves between accounts.
          </li>
          <li>
            <strong>Append-only with reversing entries:</strong>{" "}never{" "}<code>UPDATE</code>{" "}or{" "}
            <code>DELETE</code>{" "}posted entries. Fix errors or record refunds by appending a{" "}
            <strong>reversing entry</strong>{" "}with flipped signs referencing the original transaction ID.
          </li>
          <li>
            <strong>Derived balances:</strong>{" "}an account’s balance is{" "}<code>SUM(entries)</code>{" "}for that
            account (or a materialised snapshot checkpoint plus newer entries for read speed).
          </li>
          <li>
            <strong>Integer minor units, never floats:</strong>{" "}binary IEEE-754 floats cannot represent base-10
            decimals cleanly (<code>0.1 + 0.2 === 0.30000000000000004</code>), leaking cents across thousands of
            operations. Store amounts as 64-bit integers in the currency’s smallest unit alongside an explicit ISO-4217
            currency code (<code>USD</code>{" "}uses 2 decimals → cents;{" "}<code>JPY</code>{" "}0 decimals;{" "}
            <code>KWD</code>{" "}3 decimals).
          </li>
          <li>
            <strong>Rounding and splits:</strong>{" "}apply one deterministic rule (typically{" "}
            <strong>round half to even</strong>) on fee calculations, and assign remainder cents explicitly when
            splitting (<code>1000 ÷ 3 → 334 + 333 + 333</code>) so every transaction still sums to zero.
          </li>
        </ul>
        <h4>Worked example: $100.00 charge with a $2.90 PSP fee</h4>
        <table>
          <thead>
            <tr>
              <th>Account</th>
              <th>Type</th>
              <th>Direction</th>
              <th>Signed (USD cents)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <code>psp_clearing</code>
              </td>
              <td>Asset (net receivable)</td>
              <td>Debit</td>
              <td>
                <code>+9,710</code>
              </td>
            </tr>
            <tr>
              <td>
                <code>psp_fee_expense</code>
              </td>
              <td>Expense</td>
              <td>Debit</td>
              <td>
                <code>+290</code>
              </td>
            </tr>
            <tr>
              <td>
                <code>merchant_revenue</code>
              </td>
              <td>Revenue (or seller payable)</td>
              <td>Credit</td>
              <td>
                <code>−10,000</code>
              </td>
            </tr>
          </tbody>
        </table>
        <p>
          Debits equal credits (<code>9,710 + 290 = 10,000</code>), and the transaction sums to{" "}<code>0</code>. Some
          systems post gross capture (<code>±10,000</code>) and fee deduction (<code>±290</code>) as two linked
          transactions—both preserve zero-sum invariants.
        </p>
      </Prose>
    ),
  },
  {
    id: "concurrency",
    title: "Balances under concurrency",
    description:
      "Prevent overdraft races with conditional updates, SELECT FOR UPDATE locks, optimistic versioning, serializable isolation, and sharded hot accounts.",
    body: (
      <Prose>
        <p>
          A naive{" "}<strong>read-check-write</strong>{" "}lets concurrent withdrawals spend the same balance twice.
          Simulate and fix the overdraft race in the{" "}<Link href="/payments/lab">Payments Lab</Link>.
        </p>
        <h4>The overdraft race ($100 wallet, two concurrent $80 debits)</h4>
        <pre>
          <code>
            <span className="c">{"-- Under default READ COMMITTED isolation:"}</span>
            {"\nWorker A                               Worker B\n"}
            {"SELECT balance -> 100 (100 >= 80: ok)  SELECT balance -> 100 (100 >= 80: ok)\n"}
            {"UPDATE balance = balance - 80  -> 20\n"}
            {"COMMIT                                 UPDATE balance = balance - 80  -> -60\n"}
            {"                                       COMMIT   "}
            <span className="c">{"-- $160 withdrawn from $100"}</span>
          </code>
        </pre>
        <h4>Four database-enforced fixes</h4>
        <pre>
          <code>
            <span className="c">{"-- Atomic conditional update (0 rows = insufficient balance)"}</span>
            {"\n"}
            <span className="k">{"UPDATE"}</span>
            {" accounts "}
            <span className="k">{"SET"}</span>
            {" balance = balance - :x "}
            <span className="k">{"WHERE"}</span>
            {" id = :id "}
            <span className="k">{"AND"}</span>
            {" balance >= :x;"}
          </code>
        </pre>
        <table>
          <thead>
            <tr>
              <th>Technique</th>
              <th>How it works</th>
              <th>When to pick it</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <strong>Conditional update</strong>
              </td>
              <td>
                Checks{" "}<code>balance &gt;= :x</code>{" "}inside the{" "}<code>UPDATE</code>{" "}and requires 1 row
                affected
              </td>
              <td>Fastest single-row balance guard; pair with ledger entry insert in same transaction</td>
            </tr>
            <tr>
              <td>
                <code>SELECT … FOR UPDATE</code>
              </td>
              <td>Acquires an exclusive row lock until{" "}<code>COMMIT</code>{" "}(lock multi-account IDs in sorted order)</td>
              <td>Multi-step checks or two-account transfers needing strict lock ordering to avoid deadlocks</td>
            </tr>
            <tr>
              <td>
                <strong>Optimistic locking</strong>
              </td>
              <td>
                Check{" "}<code>version = :v</code>{" "}and{" "}<code>balance &gt;= :x</code>, bump{" "}
                <code>version</code>, retry on 0 rows
              </td>
              <td>Low contention; degrades under heavy concurrent writes due to retries</td>
            </tr>
            <tr>
              <td>
                <strong>Serializable isolation</strong>
              </td>
              <td>DB aborts conflicting transactions (<code>40001</code>) and app retries</td>
              <td>Complex cross-table invariants; adds retry logic and higher abort rates under load</td>
            </tr>
          </tbody>
        </table>
        <Callout kind="note" title="Hot accounts: sharding and batching">
          <p>
            Fee, treasury, or viral merchant accounts hit thousands of writes per second, turning one row lock into a
            global bottleneck. Either{" "}<strong>shard</strong>{" "}the hot account into N buckets (for example{" "}
            <code>fee_0</code>…<code>fee_15</code>, routing writes by hash of{" "}<code>txn_id</code>{" "}and summing
            across buckets on read) or append immutable ledger entries without updating a shared row and roll up balances
            in batches.
          </p>
        </Callout>
      </Prose>
    ),
  },
  {
    id: "reconciliation",
    title: "Reconciliation",
    description:
      "Three-way reconciliation across ledger, PSP settlement files, and bank statements: break types, T+1 timing, auto-resolution, and true payment reliability.",
    body: (
      <Prose>
        <p>
          Even with idempotency, outboxes, and webhooks, third-party bugs, dropped events, and fee surprises still
          happen.{" "}<strong>Reconciliation</strong>{" "}catches whatever slipped through—see stuck{" "}
          <code>processing</code>{" "}payments resolved in the{" "}<Link href="/payments/lab">Payments Lab</Link>.
        </p>
        <h4>Three-way comparison</h4>
        <p>
          Automated jobs run{" "}<strong>three-way reconciliation</strong>{" "}comparing{" "}
          <strong>your internal ledger</strong>{" "}(expected charges, fees, refunds),{" "}
          <strong>PSP settlement reports</strong>{" "}(what cleared and what fees were charged), and{" "}
          <strong>bank statements</strong>{" "}(actual payout cash hitting your account). Matching all three catches
          both integration bugs and missing bank transfers.
        </p>
        <table>
          <thead>
            <tr>
              <th>Break type</th>
              <th>What mismatched</th>
              <th>Likely cause</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <strong>Missing in PSP / bank</strong>
              </td>
              <td>Ledger says{" "}<code>succeeded</code>, missing in settlement file</td>
              <td>Uncaptured auth expired, or payout delayed past cut-off</td>
            </tr>
            <tr>
              <td>
                <strong>Missing internally</strong>
              </td>
              <td>PSP settled a charge missing from your DB</td>
              <td>Crash after PSP call before commit, or dropped webhook</td>
            </tr>
            <tr>
              <td>
                <strong>Amount mismatch</strong>
              </td>
              <td>Settled net differs from ledger expectation</td>
              <td>Unexpected fee tier, FX spread, or rounding drift</td>
            </tr>
            <tr>
              <td>
                <strong>Status mismatch</strong>
              </td>
              <td>
                DB still{" "}<code>processing</code>; PSP shows settled or failed
              </td>
              <td>Outage dropped webhooks or exhausted retry loop</td>
            </tr>
          </tbody>
        </table>
        <ul>
          <li>
            <strong>T+1 timing and cut-offs:</strong>{" "}PSPs batch settlement files daily, typically arriving{" "}
            <strong>T+1</strong>{" "}(next business day, or later over weekends and cross-border rails). Keep matching
            windows open across cut-off times before raising alerts.
          </li>
          <li>
            <strong>Auto-resolution vs manual queue:</strong>{" "}auto-resolve safe deterministic breaks (such as moving
            stuck{" "}<code>processing</code>{" "}rows to their verified PSP outcome or posting small fee adjustments within
            policy). Route unexplained cash gaps, duplicate charges, and large discrepancies to a{" "}
            <strong>manual operations queue</strong>.
          </li>
        </ul>
        <Callout kind="insight" title="What “exactly once” really means in payments">
          <p>
            Networks cannot deliver true single-execution guarantees. In payments,{" "}
            <strong>“exactly once” = at-least-once delivery + idempotency + reconciliation</strong>.
          </p>
        </Callout>
      </Prose>
    ),
  },
  {
    id: "glossary",
    title: "Glossary",
    description:
      "Concise definitions of 41 payment engineering terms from PSP, authorisation, and idempotency keys to outbox, sagas, double-entry, and reconciliation.",
    body: (
      <Prose>
        <dl>
          <dt>PSP</dt>
          <dd>Payment Service Provider: API gateway and platform (such as Stripe or Adyen) connecting merchants to card networks and payment rails.</dd>
          <dt>Acquirer</dt>
          <dd>Acquiring bank or licensed institution that processes card payments on the merchant’s behalf and receives settled funds.</dd>
          <dt>Issuer</dt>
          <dd>The cardholder’s bank that authorises transactions, checks balances or credit limits, and sends funds through settlement.</dd>
          <dt>Card network</dt>
          <dd>Card scheme (Visa, Mastercard, etc.) routing authorisation messages and clearing settlement between acquirers and issuers.</dd>
          <dt>Authorisation</dt>
          <dd>Approval from the issuer placing a temporary hold on the cardholder’s funds before money actually moves.</dd>
          <dt>Capture</dt>
          <dd>Confirming an authorised charge for clearing, triggered immediately at checkout or later upon fulfilment.</dd>
          <dt>Settlement</dt>
          <dd>Batch movement of cleared funds (net of network/acquirer fees) from issuers to the merchant’s PSP or acquirer.</dd>
          <dt>Payout</dt>
          <dd>Scheduled transfer of settled net funds from a merchant’s PSP balance into their bank account.</dd>
          <dt>Refund</dt>
          <dd>Merchant-initiated return of full or partial captured funds back to the customer’s payment method.</dd>
          <dt>Chargeback / dispute</dt>
          <dd>Cardholder-initiated reversal via their issuer challenging a charge (fraud, non-delivery, or billing error).</dd>
          <dt>Idempotency key</dt>
          <dd>Caller-generated token scoping one logical mutation so retries replay the original result rather than executing twice.</dd>
          <dt>Retry</dt>
          <dd>Re-sending a failed or timed-out request when the error is transient and the operation is idempotent.</dd>
          <dt>Backoff</dt>
          <dd>Increasing the wait between consecutive retries (commonly exponentially) to let an overloaded dependency recover.</dd>
          <dt>Jitter</dt>
          <dd>Random delay added to backoff intervals so many clients do not retry in synchronised spikes.</dd>
          <dt>Timeout</dt>
          <dd>Deadline after which a caller stops waiting for a reply, leaving the remote side’s true outcome unknown.</dd>
          <dt>Unknown outcome</dt>
          <dd>Ambiguous state after a timeout or crash where a payment may have succeeded, failed, or stayed in flight.</dd>
          <dt>Webhook</dt>
          <dd>Asynchronous HTTP callback pushed by a PSP to notify your service of payment, refund, or dispute state changes.</dd>
          <dt>Event ID</dt>
          <dd>Unique identifier attached to each webhook or broker event, stored under a unique constraint to drop duplicates.</dd>
          <dt>At-least-once</dt>
          <dd>Delivery guarantee where messages are never silently dropped, though duplicates and out-of-order arrivals can happen.</dd>
          <dt>Exactly-once</dt>
          <dd>End-to-end effective guarantee achieved in payments by pairing at-least-once delivery with idempotency and reconciliation.</dd>
          <dt>Dual write</dt>
          <dd>Updating two separate systems (such as a database and a message broker) without an atomic commit, risking lost or ghost events.</dd>
          <dt>Transactional outbox</dt>
          <dd>Table written in the same ACID database transaction as state changes so domain events never commit without being queued.</dd>
          <dt>Relay</dt>
          <dd>Background process reading committed rows from the outbox and publishing them to a message broker at least once.</dd>
          <dt>CDC</dt>
          <dd>Change Data Capture: streaming committed inserts and updates from a database’s write-ahead log instead of polling tables.</dd>
          <dt>Inbox</dt>
          <dd>Consumer-side table recording processed message IDs with a unique constraint so redelivered events execute once.</dd>
          <dt>Idempotent consumer</dt>
          <dd>Event worker that handles duplicate deliveries safely via an inbox table or deterministic state checks.</dd>
          <dt>Saga</dt>
          <dd>Sequence of local service transactions coordinated across boundaries, using compensating actions to undo work on failure.</dd>
          <dt>Compensation</dt>
          <dd>Idempotent forward transaction (such as a refund or stock release) that semantically reverses a completed saga step.</dd>
          <dt>Orchestration</dt>
          <dd>Saga pattern led by a central coordinator tracking state, retries, and compensations across participating services.</dd>
          <dt>Choreography</dt>
          <dd>Decentralised saga pattern where each service listens for domain events and publishes the next step directly.</dd>
          <dt>2PC</dt>
          <dd>Two-phase commit: distributed transaction protocol rarely used in payments because locks span network hops and external PSPs cannot join.</dd>
          <dt>Ledger</dt>
          <dd>Immutable financial system of record storing every movement of money as balanced, append-only entries.</dd>
          <dt>Double-entry</dt>
          <dd>Accounting invariant where every transaction posts equal debits and credits (signed entries summing to zero).</dd>
          <dt>Minor units</dt>
          <dd>Smallest indivisible integer unit of a currency (cents for USD, yen for JPY), used instead of binary floating-point numbers.</dd>
          <dt>Reversing entry</dt>
          <dd>New ledger transaction with negated entries appended to correct an error or record a refund without mutating history.</dd>
          <dt>Overdraft</dt>
          <dd>Race or bug allowing concurrent debits to withdraw more money than an account’s available balance.</dd>
          <dt>Row lock</dt>
          <dd>Pessimistic database lock (such as SELECT FOR UPDATE) serialising concurrent transactions touching the same account row.</dd>
          <dt>Optimistic locking</dt>
          <dd>Concurrency check using a row version column in the WHERE clause, retrying if another writer modified the row first.</dd>
          <dt>Hot account</dt>
          <dd>High-traffic ledger account (fee pool or treasury) whose single row becomes a lock bottleneck unless sharded or batched.</dd>
          <dt>Reconciliation</dt>
          <dd>Periodic comparison of internal ledger records against PSP settlement reports and bank statements to detect and resolve breaks.</dd>
          <dt>Settlement file</dt>
          <dd>Batch report issued by a PSP (typically T+1) listing cleared transactions, fees, refunds, chargebacks, and payout totals.</dd>
        </dl>
      </Prose>
    ),
  },
];

export const quiz: QuizQuestion[] = [
  {
    label: "Idempotency",
    question:
      "A checkout call reaches your PSP, charges the card, and times out after 30 s before returning a response. The client automatically retries. What stops a double charge, and where must that state be stored?",
    options: [
      {
        text: "Cache the request ID in an in-memory map on the API gateway and reject repeats",
        why: "In-memory caches disappear on restarts and aren’t shared across API instances; a retry hitting another pod charges the customer twice.",
      },
      {
        text: "Persist a client-generated idempotency key in your payments DB with a unique constraint before calling the PSP, forward it to the PSP, and store the response",
        why: "Storing the key in the database before calling the PSP stops concurrent duplicates across pods, forwarding the key makes the PSP deduplicate retries, and caching the response ensures safe replays.",
        right: true,
      },
      {
        text: "Mark the attempt failed on timeout and generate a fresh UUID for the retry",
        why: "A timeout does not mean the PSP didn’t charge, and generating a new key on retry turns one checkout into two independent charges.",
      },
    ],
  },
  {
    label: "Webhooks",
    question:
      "Ten minutes after payment.succeeded arrives and marks order #482 paid, a delayed payment.failed webhook (evt_2, valid signature, new event ID) arrives for the same payment. What should your handler do?",
    options: [
      {
        text: "Transition the order to failed because evt_2 passed signature checks and isn’t in webhook_events",
        why: "Event-ID deduplication only blocks identical copies of the same event; it cannot protect against distinct events arriving out of order.",
      },
      {
        text: "Return HTTP 500 so the PSP retries evt_2 later once caches clear",
        why: "Returning 500 only forces the PSP to redeliver the stale event for hours; the webhook is valid yet out of order, not transiently broken.",
      },
      {
        text: "Record evt_2 as processed and reject the backward transition using a monotonic state machine",
        why: "Webhooks arrive out of order under retries. A monotonic state machine refuses to regress from a terminal state like succeeded to failed (and flags the anomaly for audit if needed).",
        right: true,
      },
    ],
  },
  {
    label: "Transactional outbox",
    question:
      "Your checkout service commits order #482 as paid in Postgres, then crashes before publishing OrderPaid to Kafka. Fulfilment never ships the order. What prevents this dual-write failure?",
    options: [
      {
        text: "Insert the OrderPaid event into an outbox table inside the same Postgres transaction as the order update, and have a relay publish to Kafka",
        why: "Writing state and event inside one ACID transaction guarantees neither commits without the other; a polling or CDC relay then publishes committed events at least once across crashes.",
        right: true,
      },
      {
        text: "Publish OrderPaid to Kafka first, and only commit the Postgres transaction if the broker acknowledges",
        why: "Flipping the order reverses the bug: if the database commit fails or rolls back after Kafka accepts the message, consumers process a ghost payment that doesn’t exist.",
      },
      {
        text: "Wrap the Kafka publish call in three synchronous retries right after COMMIT",
        why: "Inline retries cannot survive a process crash, OOM kill, or multi-minute broker outage right after COMMIT; the event is still lost.",
      },
    ],
  },
  {
    label: "Idempotent consumers",
    question:
      "Even with a transactional outbox in place, a Kafka consumer group rebalance causes the email worker to re-read an offset and send two receipt emails for the same order. What is missing?",
    options: [
      {
        text: "An inbox (processed-message) check in the email consumer keyed on the event’s unique ID before sending",
        why: "Outboxes and message brokers deliver at least once, so rebalances will replay offsets. Consumers need an inbox unique constraint (and deduplicated side-effect claim) to stay idempotent.",
        right: true,
      },
      {
        text: "Replacing the outbox polling relay with Change Data Capture (CDC) on the Postgres WAL",
        why: "CDC reduces polling load and latency, yet delivery to Kafka and consumers remains at-least-once—rebalances still redeliver messages.",
      },
      {
        text: "Disabling auto-commit and committing Kafka offsets every 5 seconds instead",
        why: "Manual commits narrow the window slightly, but crashing or rebalancing after sending the email and before committing the offset still produces duplicate receipts.",
      },
    ],
  },
  {
    label: "Sagas",
    question:
      "During checkout, your service charges the customer’s card ($120) via the PSP, then calls the Inventory service to reserve the last unit—which fails because another buyer claimed it 200 ms earlier. How should you recover?",
    options: [
      {
        text: "Hold open a two-phase commit across Inventory DB, Payments DB, and the PSP so both roll back together",
        why: "External PSP HTTP APIs cannot join a two-phase commit, and distributed locks across microservices harm availability and latency.",
      },
      {
        text: "Run the saga’s compensating action: issue an idempotent PSP refund (or void), append reversing ledger entries, and mark the order cancelled",
        why: "Sagas undo earlier local steps with explicit, idempotent compensations rather than distributed rollbacks (and reserving stock before charging avoids needless refunds when possible).",
        right: true,
      },
      {
        text: "Mark the order failed locally and leave the charge for nightly reconciliation to spot tomorrow",
        why: "Reconciliation is a safety net for anomalies, not primary error handling; leaving a customer billed overnight for an out-of-stock order breaks trust and invites chargebacks.",
      },
    ],
  },
  {
    label: "Concurrency",
    question:
      "Two $80 withdrawal requests hit a $100 wallet at the exact same millisecond. Under default READ COMMITTED isolation, both read balance = 100, pass balance >= 80, and commit—withdrawing $160 from $100. What stops the race in SQL?",
    options: [
      {
        text: "Read the balance from a read replica first so the primary takes fewer locks",
        why: "Read replicas lag behind the primary and do nothing to serialise concurrent writes landing on the primary.",
      },
      {
        text: "Execute an atomic conditional update (WHERE id = :id AND balance >= 80) checking 1 row affected, or lock the row with SELECT … FOR UPDATE",
        why: "Conditional updates and pessimistic row locks serialise concurrent writes on that wallet row inside the database transaction so the second debit sees the updated balance and fails.",
        right: true,
      },
      {
        text: "Acquire a Redis lock with a 1-second TTL before reading the balance",
        why: "If a worker pauses past the 1 s TTL (GC pause or slow query), a second worker enters the critical section and both commit without a DB invariant check.",
      },
    ],
  },
  {
    label: "Ledgers & money",
    question:
      "A nightly report finds $0.03 missing across 10,000 fractional refunds and fee splits. Code inspection shows amounts stored as DOUBLE PRECISION dollars and rounded per row. What is the real fix?",
    options: [
      {
        text: "Store money in integer minor units (cents), apply a deterministic rounding rule, and post balanced double-entry rows with explicit remainder allocation",
        why: "Binary floats cannot represent decimals such as 0.1 or 0.03 accurately, causing silent drift. Integer minor units and zero-sum double-entry rows keep every cent accounted for.",
        right: true,
      },
      {
        text: "Keep float columns in Postgres and format amounts to four decimal places in the report",
        why: "Formatting only masks display drift; IEEE-754 arithmetic still loses precision during splits and accumulations.",
      },
      {
        text: "Run a nightly job that updates the last ledger row by +$0.03 to balance the total",
        why: "Mutating posted ledger rows breaks auditability and hides bugs; ledgers must be append-only and avoid float arithmetic altogether.",
      },
    ],
  },
  {
    label: "Reconciliation",
    question:
      "After a 20-minute PSP brownout and dropped webhooks, 2% of yesterday’s payments remain stuck in processing even though new checkouts succeed. How should you resolve them safely?",
    options: [
      {
        text: "Bulk-mark every payment stuck in processing for over an hour as failed so customers can retry",
        why: "Any payment the PSP actually approved during the brownout would look failed locally, triggering double charges on retry or unpaid-looking orders that were billed.",
      },
      {
        text: "Delete the stuck idempotency keys so clients transparently start new payment attempts",
        why: "Deleting keys disconnects retries from in-flight PSP charges and guarantees duplicate charges when retried.",
      },
      {
        text: "Query the PSP status API for each stuck payment, cross-check the T+1 settlement file, and transition records and ledger entries idempotently to their true state",
        why: "Unknown outcomes must be resolved against authoritative PSP status and T+1 settlement reports, advancing state monotonically and refunding any rare duplicate.",
        right: true,
      },
    ],
  },
];
