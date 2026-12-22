import { Drill, Prose } from "@/components/content";
import type { RefSection } from "../types";

export const drill: RefSection = {
  id: "interview-drill",
  title: "Interview drill",
  description: "The payment system questions interviews ask most, each with what’s being tested, a 30-second answer, a follow-up and where to practise it.",
  body: (
    <Prose>
      <p>Answer out loud first, then open the answer. Each question links to the step or lab challenge where you can see it happen.</p>

      <Drill
        q="A customer double-clicks Pay. How do you make sure they’re charged once?"
        tests="Idempotency keys, and when the key is saved."
        follow="Who creates the key? (The client, once per checkout, so a retry sends the same one.)"
        href="/payments/lab#c=double-click"
        where="Lab: The double click"
      >
        The client sends an idempotency key with the request. I insert it under a unique constraint before I call the payment provider. The second request hits
        the constraint and gets the first one’s result, or “still in progress”. Checking only finished payments is too late, because the first is still running.
        I also pass a key to the provider.
      </Drill>

      <Drill
        q="The payment provider times out. Did the payment succeed?"
        tests="That a timeout is “unknown”, not “failed”."
        follow="What does the customer see? (“We’re confirming your payment”, not “failed”, or they’ll pay again.)"
        href="/payments/lab#c=timeout"
        where="Lab: Timeout after success"
      >
        I don’t know, so I never mark it as failed. I keep it as processing and find out: retry with the same idempotency key, which returns the original
        result, or ask the provider for the payment’s status. A webhook may also settle it, and reconciliation catches whatever is left.
      </Drill>

      <Drill
        q="Webhooks arrive twice, and sometimes in the wrong order. How do you handle them?"
        tests="Two different problems with two different fixes."
        follow="What should the endpoint do first? (Check the signature, save the event, answer 200 fast, and process it afterwards.)"
        href="/payments/lab#c=out-of-order"
        where="Lab: Succeeded, then failed"
      >
        For duplicates I save each event ID with a unique constraint and ignore repeats. For order I use a state machine whose moves only go forward: once a
        payment has succeeded, a late “failed” event changes nothing. If I’m unsure, I fetch the current state from the provider instead of trusting the event.
      </Drill>

      <Drill
        q="The order is paid, but the “paid” event was never sent. How can that happen?"
        tests="The dual write, and the outbox."
        follow="Can the event now go out twice? (Yes, so consumers record the message ID in the same transaction as their work.)"
        href="/payments/lab#c=outbox"
        where="Lab: Paid, never shipped"
      >
        The service saved the order and crashed before publishing. A database and a broker can’t be written in one step. So I write the event to an outbox table
        in the same transaction as the order, and a separate relay publishes it and retries until it’s sent.
      </Drill>

      <Drill
        q="The card is charged, then the item turns out to be out of stock. What do you do?"
        tests="Sagas, and choosing the order of steps."
        follow="The refund call fails. (Retry it with its own idempotency key, and alert a person if it still fails.)"
        href="/payments/lab#c=saga"
        where="Lab: Charged, out of stock"
      >
        There’s no shared rollback, so I run compensations: refund the charge and cancel the order. Better still, I’d avoid it: reserve the stock first, only
        authorise the card, and capture when we ship. Then undoing means voiding an authorisation, which is quicker and cheaper than a refund.
      </Drill>

      <Drill
        q="A wallet holds $100 and two $80 debits arrive together. What goes wrong?"
        tests="Read-check-write races."
        follow="And across several servers? (It’s the same: the database decides, so an in-memory lock on one server doesn’t help.)"
        href="/payments/lab#c=overdraft"
        where="Lab: The overdraft race"
      >
        Both read 100, both pass the check, and both write, so the wallet is overdrawn. I make the check part of the write: UPDATE … SET balance = balance − 80
        WHERE balance ≥ 80. If no row changed, the money wasn’t there. SELECT … FOR UPDATE also works, but holds a lock for longer.
      </Drill>

      <Drill
        q="How would you store money, and why keep a ledger?"
        tests="Floating point, and being able to explain every balance."
        follow="How do you fix a wrong entry? (Never edit it: add a reversing entry, so the history stays true.)"
        href="/payments/lab#c=cents"
        where="Lab: Where did the cent go?"
      >
        As whole cents (or the currency’s smallest unit) plus the currency code, never as floats, with one written rounding rule. Every movement is a set of
        entries that add up to zero: what leaves one account arrives in others. The balance can always be rebuilt from the entries, and a mistake shows up as a
        sum that isn’t zero.
      </Drill>

      <Drill
        q="The provider is struggling and your retries make it worse. What do you change?"
        tests="Backoff, jitter and limits."
        follow="Which errors do you never retry? (Definite answers, such as a declined card or an invalid request.)"
        href="/payments/lab#c=storm"
        where="Lab: Retry storm"
      >
        I’d retry only temporary errors, only with an idempotency key, and only a few times, waiting longer each time with some randomness so clients don’t
        return together. I’d cap retries as a share of all traffic and add a circuit breaker. If there’s a second provider, I only send a payment there when I know the
        first didn’t charge.
      </Drill>

      <Drill
        q="How do you know your records match the bank’s?"
        tests="Whether you plan for the bugs you haven’t found."
        follow="How often? (Daily against the settlement file, plus a job every few minutes for payments stuck in processing.)"
        href="/payments/lab#c=stuck"
        where="Lab: Stuck in PROCESSING"
      >
        I reconcile: compare every payment in our ledger with the provider’s settlement file and sort the differences. We have it and they don’t, they have it and we
        don’t, or the amounts differ. Known cases are fixed automatically, the rest go to a person. “Exactly once” is really at-least-once, plus idempotency, plus this.
      </Drill>
    </Prose>
  ),
};
