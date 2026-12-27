import Link from "next/link";
import { Term } from "@/components/content";
import { getTopic } from "@/topics/registry";
import type { TopicContent } from "@/topics/types";
import { quiz, reference } from "./reference";

/*
 * Part 1 draws the plans of the Design Lab’s last problems (src/engines/design/plan-scene.ts). The class diagrams are
 * in cards-scene.ts, the calls between objects in story-scene.ts. The Java in the lab is compiled by
 * scripts/check-design-java.mjs. Typographic apostrophes (’) avoid the JSX entity/space quirk.
 */
export const content: TopicContent = {
  meta: getTopic("low-level-design")!,
  promise:
    "You get half a page of text, such as “design a car park”, and about 90 minutes. This course shows how to get from the text to classes that work: who owns which rule, what happens when the interviewer adds a wish half-way, and how to have something running at the end. Every design comes with its Java code and 240 test cases that try to break it.",
  facts: ["31 steps", "Design Lab with 14 challenges", "Java 17, every version of the code compiled"],
  parts: [
    {
      title: "The round",
      scene: "design-plan",
      steps: [
        {
          label: "The round",
          title: "Small problem, real code",
          state: { first: "core", ask: "five" },
          body: (
            <>
              <p>
                This round has two names: <strong>low-level design</strong> when you mostly draw classes and talk, <strong>machine coding</strong> when it has to run. It’s often 90 minutes, sometimes only 45. The problem is small on purpose: a car park, a bill to split, a
                vending machine.
              </p>
              <p>They usually look at these things, in this order:</p>
              <ol>
                <li>Does it run, and does it do what was asked?</li>
                <li>Can someone else read it? Good names, small classes, each with one job.</li>
                <li>What happens when they add a wish? How many classes do you have to open?</li>
                <li>Did you think of the edge cases: full, twice, unknown, at the same time?</li>
              </ol>
              <p>Nobody counts patterns. A design with none that runs beats one with five that doesn’t.</p>
            </>
          ),
        },
        {
          label: "The plan",
          title: "All classes first?",
          state: { first: "core", ask: "none" },
          predict: {
            question: "Someone writes all classes first: vehicles, floors, tickets, payments, an admin. Then the prices, then main(). When does the program run for the first time?",
            options: ["After about 45 minutes", "After about 70 minutes", "Not before time is up", "Right at the start"],
            answer: 2,
            whyTitle: "main() comes last, so the first run comes last. And it comes too late.",
            why: (
              <>
                Each part takes a little longer than planned, and the bugs only show when the parts meet. In the lab, 136 of 240 such rounds end with nothing that runs. With a web server and a database first, it’s all 240.
              </>
            ),
            reveal: { first: "classes", ask: "none" },
          },
          fix: (
            <>
              <p>
                Build <strong>one flow from end to end</strong> first: one car comes in, gets a ticket, leaves, pays. With a main() that shows it, in memory, one vehicle type. Then add one thing after the other, and run it after each.
              </p>
              <p>No Spring, no database, no REST, unless they ask for it. Lists and maps are enough.</p>
            </>
          ),
        },
        {
          label: "Questions",
          title: "The best five minutes",
          state: { first: "core", ask: "five" },
          body: (
            <>
              <p>
                Half a page of text leaves a lot open. If you guess wrong, you build the wrong thing well. In the lab, starting at once costs 76 of 240 rounds, five minutes of questions leaves 11.
              </p>
              <p>Four questions fit nearly every problem:</p>
              <ul>
                <li>
                  <strong>Who uses it, and what do they do?</strong> Two or three actions, such as enter, leave, pay.
                </li>
                <li>
                  <strong>What must never happen?</strong> Two cars on one spot. These are your rules.
                </li>
                <li>
                  <strong>What will change later?</strong> “Prices, for sure.” That’s where an interface belongs.
                </li>
                <li>
                  <strong>What can I leave out?</strong> Payment, screens, a database. Say it, and write it down.
                </li>
              </ul>
            </>
          ),
        },
      ],
    },
    {
      title: "From the text to classes",
      scene: "design-cards",
      steps: [
        {
          label: "Classes",
          title: "Nouns are only candidates",
          state: { diagram: "park" },
          body: (
            <>
              <p>
                “A car park has floors with spots. A car gets a ticket at the gate and pays when it leaves.” The nouns in the text are <strong>candidates</strong> for classes. Keep one if it has data with a rule, or a job of its own.
              </p>
              <ul>
                <li>
                  <strong>Spot</strong> stays: it knows if it’s taken, and must not be taken twice.
                </li>
                <li>
                  <strong>Ticket</strong> stays: three facts that belong together and never change. In Java that’s a <Term def="A short class for values: fields that can’t change, and equals, hashCode and toString written by the compiler. Since Java 16.">record</Term>.
                </li>
                <li>
                  <strong>Car</strong> goes: here it’s only a number plate and a type.
                </li>
              </ul>
              <p>Then say one sentence per class. If there’s an “and” in it, perhaps it’s two classes. Start with a handful of classes. More will come by themselves.</p>
            </>
          ),
        },
        {
          label: "Who owns a rule",
          title: "Three callers, one rule",
          state: { diagram: "rule-callers" },
          predict: {
            question: "A wallet must never go below zero. Checkout and Transfer check that before they call setBalance(). FeeJob was written later, without the check. What’s the best fix?",
            options: ["Add the check to FeeJob", "A WalletRules class that all three call", "Move the check into the Wallet, and remove the setter", "A test that finds missing checks"],
            answer: 2,
            whyTitle: "The class with the data should have the rule, too.",
            why: (
              <>
                With the check in FeeJob it works again, until the fourth caller comes. A helper class can be forgotten just the same. When <code>withdraw()</code> is the only way to the balance, <strong>nobody can forget the rule</strong>. That’s what encapsulation
                means: not “private fields with getters and setters”, but a class that keeps its own promises.
              </>
            ),
            reveal: { diagram: "rule-inside" },
          },
          fix: (
            <p>
              Search your design for setters. For each, ask what the caller wants: not <code>setBalance(50)</code> but <code>withdraw(50)</code>, not <code>setStatus(PAID)</code> but <code>pay()</code>. Then the check moves in by itself. Lab:{" "}
              <Link href="/low-level-design/lab#c=rule">The wallet below zero</Link>.
            </p>
          ),
        },
        {
          label: "equals and hashCode",
          title: "Is 12A taken?",
          state: { diagram: "key-lost" },
          predict: {
            question: "Anna books seat 12A: it goes into a HashSet<Seat>. Ben asks for 12A with a Seat object of his own. The class has equals(), but no hashCode(). What does the set say?",
            options: ["Taken: equals() compares row and letter", "Free, so both get 12A", "It throws an exception", "It doesn’t compile"],
            answer: 1,
            whyTitle: "Free. The set never got as far as equals().",
            why: (
              <>
                A HashSet first asks for <code>hashCode()</code> and looks only in that one bucket. Without a hashCode() of your own, two equal seats almost always have different numbers. So the set looks in the wrong place, finds nothing, and seat 12A is sold twice.
              </>
            ),
            reveal: { diagram: "key-lost" },
          },
          fix: (
            <p>
              Always write both, or neither. Best: let the compiler do it with <code>record Seat(int row, char letter)</code>, as in the next step.
            </p>
          ),
        },
        {
          label: "Records",
          title: "Two kinds of objects",
          state: { diagram: "key-found" },
          body: (
            <>
              <p>
                It helps to sort your classes into two kinds. <strong>Values</strong> are what they contain: a seat number, an amount, a ticket. Two with the same content are the same. <strong>Things with a life</strong> stay themselves while they change: a wallet, an
                order, a spot.
              </p>
              <p>
                Make values records. They compare by content, and they can’t change. That second part matters: if a key changes while it’s in a HashSet, the set still keeps it in the old place, and nobody finds it again.
              </p>
              <p>
                Things with a life get an id, private fields, and methods with real names. Lab: <Link href="/low-level-design/lab#c=key">Seat 12A, twice in one set</Link>.
              </p>
            </>
          ),
        },
        {
          label: "Money",
          title: "100.00, among three",
          state: { diagram: "cents" },
          predict: {
            question: "Three friends share a bill of 100.00. The code computes 100.0 / 3 and rounds each share to two decimals. What do they pay together?",
            options: ["100.00", "99.99", "100.01", "It depends on the machine"],
            answer: 1,
            whyTitle: "99.99. One cent is gone, and the books never close.",
            why: (
              <>
                Rounding is not the mistake. Forgetting <strong>the rest</strong> is. In the lab, 165 of 240 bills don’t add up. And <code>double</code> adds its own trouble: it can’t store 0.10 exactly, so sums drift.
              </>
            ),
            reveal: { diagram: "cents" },
          },
          fix: (
            <p>
              Count in whole cents, and give the rest away on purpose. The next step shows it. If you need fractions of a cent, such as for interest, take <code>BigDecimal</code> and say how it rounds.
            </p>
          ),
        },
        {
          label: "Money",
          title: "Cents, and what’s left over",
          state: { diagram: "cents-rest" },
          body: (
            <>
              <p>
                Money is a <code>long</code> in the smallest unit: cents, paise. Whole numbers don’t drift.
              </p>
              <p>
                Then divide and look at the rest: <code>10000 / 3</code> is 3333, <code>10000 % 3</code> is 1. That one cent goes to the first person. Now it adds up every time, and you can say so as a rule: <strong>the shares always add up to the bill</strong>.
              </p>
              <p>
                Such a sentence is worth a lot in this round. It’s what your test should check, for a thousand random bills. Lab: <Link href="/low-level-design/lab#c=split">The missing cent</Link>.
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "The next wish",
      scene: "design-cards",
      steps: [
        {
          label: "A second place",
          title: "Two classes know the prices",
          state: { diagram: "fee-ifs" },
          body: (
            <>
              <p>
                The display at the entrance and the machine at the exit both work out the fee. Somebody raised the truck price at the exit, and didn’t know about the display. Now it promises 40 and charges 50.
              </p>
              <p>
                Then the interviewer says: <em>“And on weekends everybody pays 100 a day.”</em> Watch what has to be opened.
              </p>
              <p>
                This is the test this round is built around. Count two things: <strong>how many old classes you open</strong>, and <strong>how many places know the same rule</strong>.
              </p>
            </>
          ),
          fix: <p>First bring the rule to one place, then decide if it needs an interface. The next two steps do that, one after the other.</p>,
        },
        {
          label: "One place",
          title: "Another number needs no pattern",
          state: { diagram: "fee-table" },
          body: (
            <>
              <p>One class knows the prices, and both others ask it. They can’t disagree any more.</p>
              <p>
                If the wish is only <strong>another number</strong>, that’s already enough: change the table, or read it from a config file. Many people reach for a pattern here, and end up with <code>BikePricing</code>, <code>CarPricing</code> and <code>TruckPricing</code>,
                three classes that differ in one number.
              </p>
              <p>But a weekend price isn’t a number. It’s another way to compute the fee.</p>
            </>
          ),
        },
        {
          label: "Strategy",
          title: "Another rule is another class",
          state: { diagram: "fee-strategy" },
          body: (
            <>
              <p>
                Display and Exit now ask a <code>Pricing</code>, an interface with one method. Today it’s <code>HourlyPricing</code>. For the weekend you add <code>WeekendPricing</code>, and change one line in Main. <strong>No class that works is opened</strong>, so none can
                break.
              </p>
              <p>
                This is the <strong>Strategy</strong> pattern, by far the most useful one in this round: prices, ways to split a bill, how to pick a lift, how to match a driver.
              </p>
              <p>
                When to do it? When a second version exists, or when they told you it will come. Not for everything that might change. Lab: <Link href="/low-level-design/lab#c=fee">Two prices for one truck</Link>.
              </p>
            </>
          ),
        },
        {
          label: "Inheritance",
          title: "How many classes?",
          state: { diagram: "mix-sub" },
          predict: {
            question: "Messages go out by mail or SMS, each with or without retry, with or without a log. Every mix is a subclass. Now a third extra comes: not at night. How many classes do you need for all mixes?",
            options: ["9", "10", "12", "16"],
            answer: 3,
            whyTitle: "Sixteen. Each extra doubles them.",
            why: (
              <>
                Two channels × retry or not × log or not is 8. Night or not makes it 16. In practice nobody writes them all, so one mix is missing on the day you need it. <strong>Inheritance multiplies.</strong> It fits when something <em>is</em> a special kind, not when it{" "}
                <em>has</em> an extra.
              </>
            ),
            reveal: { diagram: "mix-sub" },
          },
          fix: <p>Turn each extra into an object that you put around another one. The next step gets all sixteen mixes from five classes and one interface.</p>,
        },
        {
          label: "Decorator",
          title: "Wrap it instead",
          state: { diagram: "mix-wrap" },
          body: (
            <>
              <p>
                <code>Retry</code> is a Sender, and it has a Sender. It does its one thing and passes the message on. So any mix is a line in Main, and the new extra is <strong>one</strong> class.
              </p>
              <p>
                That’s the <strong>Decorator</strong> pattern, and it’s what people mean by “prefer composition over inheritance”. You know it from Java: <code>new BufferedReader(new InputStreamReader(in))</code>.
              </p>
              <p>
                It isn’t always worth it. With two extras that never change, two booleans are easier to read. Say that, and you sound like someone who has done it before. Lab: <Link href="/low-level-design/lab#c=extras">A class for every mix</Link>.
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "States and events",
      scene: "design-story",
      steps: [
        {
          label: "State",
          title: "Three booleans",
          state: { story: "checked" },
          predict: {
            question: "An Order has three booleans: paid, shipped, cancelled. The customer pays, it’s shipped, then the customer cancels. cancel() sets cancelled = true. What now?",
            options: ["The order is cancelled, all good", "Shipped and cancelled at once", "cancel() throws an exception", "shipped goes back to false"],
            answer: 1,
            whyTitle: "Shipped and cancelled: the money goes back, and the parcel is on its way.",
            why: (
              <>
                Three booleans have eight combinations. Some of them can’t exist, such as shipped and cancelled, or shipped and never paid. Nothing in this class rules them out, so they wait for the right order of calls. In the lab it takes at most four random calls to get there.
              </>
            ),
            reveal: { story: "flags" },
          },
          fix: (
            <p>
              One field with one state, and one place that knows which step may follow. That’s the next step. In a code review, two booleans that exclude each other are a sure sign.
            </p>
          ),
        },
        {
          label: "State",
          title: "One state, and a table",
          state: { story: "checked" },
          body: (
            <>
              <p>
                An <code>enum</code> holds one state at a time. And each state knows what may come next: PAID → SHIPPED or CANCELLED, SHIPPED → nothing. Every change goes through one method that checks it.
              </p>
              <p>
                An enum alone isn’t enough. With a <code>setStatus()</code> that takes anything, an unpaid order can still be shipped.
              </p>
              <p>
                If several servers change the same order, the database has to check, too: <code>UPDATE … SET status = &apos;SHIPPED&apos; WHERE id = ? AND status = &apos;PAID&apos;</code>, and look at the number of rows. Lab:{" "}
                <Link href="/low-level-design/lab#c=status">Shipped and cancelled at once</Link>.
              </p>
            </>
          ),
        },
        {
          label: "Events",
          title: "No mail server, no order",
          state: { story: "mail-down" },
          body: (
            <>
              <p>
                <em>“When an order comes in, also send a receipt and add loyalty points.”</em> So <code>place()</code> calls the mailer and the loyalty service. One evening the mail server is away, and no one can buy anything.
              </p>
              <p>
                There are two mistakes in one method. The order <strong>depends on something that’s only nice to have</strong>. And OrderService knows everybody who’s interested, so it grows with each new wish.
              </p>
            </>
          ),
          fix: (
            <p>
              Sort the calls: what must succeed for the order to count, and who only wants to know? The first stays a direct call. The second becomes a listener.
            </p>
          ),
        },
        {
          label: "Observer",
          title: "Tell a list of listeners",
          state: { story: "listeners" },
          body: (
            <>
              <p>
                OrderService has a list of <code>OrderListener</code> and tells each one. It doesn’t know who they are. The fraud team is a new class and one line in Main. This is the <strong>Observer</strong> pattern.
              </p>
              <p>
                Two details they ask about. Catch the error of <strong>each listener on its own</strong>, or the first one that fails stops the rest. And know the limit: if the server dies in between, the mail is never sent. When that matters, save the event in the same
                transaction and send it later: <Link href="/microservices/explain">the outbox</Link>.
              </p>
              <p>
                Lab: <Link href="/low-level-design/lab#c=tell">No mail server, no orders</Link>.
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "Tests, and two at once",
      scene: "design-story",
      steps: [
        {
          label: "Testing",
          title: "“How would you test this?”",
          state: { story: "fixed-clock" },
          predict: {
            question: "Customers can cancel until 24 hours before the start. The class asks Instant.now() and makes its own new RealBank(). The test is green at noon. The build runs again at 22:00. What happens?",
            options: ["Green again: nobody changed the code", "Red, and this afternoon it sent real refunds", "Red, but only on weekends", "It doesn’t compile"],
            answer: 1,
            whyTitle: "Red at night. And each green run paid out real money.",
            why: (
              <>
                The class picks its own time and its own bank, so a test can’t choose them. You get a test that depends on the hour, and that talks to the outside world. If something is hard to test, that’s mostly a sign that a class decides too much by itself.
              </>
            ),
            reveal: { story: "night-test" },
          },
          fix: (
            <p>
              Hand both in from outside. In an interview, look for <code>now()</code>, <code>new</code>, <code>random()</code> and static calls inside the class with the rules. Each is something a test can’t control.
            </p>
          ),
        },
        {
          label: "Dependency injection",
          title: "Hand it in",
          state: { story: "fixed-clock" },
          body: (
            <>
              <p>
                The constructor takes a <code>Clock</code> and a <code>Bank</code>. The test brings a clock that stands still and a bank that only notes what it’s asked. Production brings the real ones.
              </p>
              <p>
                That’s all <strong>dependency injection</strong> is: ask for what you need instead of making it. No framework needed. Spring does the same with beans, and Java has <code>Clock</code> built in for exactly this.
              </p>
              <p>
                For a single method, passing <code>now</code> as a parameter is just as good, and shorter. Lab: <Link href="/low-level-design/lab#c=clock">The test that fails at night</Link>.
              </p>
            </>
          ),
        },
        {
          label: "Two at once",
          title: "“And now with two entrances”",
          state: { story: "gates" },
          body: (
            <>
              <p>
                The favourite follow-up. Two gates run at the same time, and both look for a free spot. Both find number 7 free, and both give it away. Between <strong>looking</strong> and <strong>taking</strong> there’s a gap, and the other gate fits in.
              </p>
              <p>
                <code>volatile</code> doesn’t help: both see the newest value, and it says “free”. <code>synchronized</code> on the gate’s own method doesn’t help either: each gate is an object of its own, with its own lock.
              </p>
            </>
          ),
          fix: <p>Make looking and taking one step, on the thing both gates share: the spot. The next step does it.</p>,
        },
        {
          label: "Two at once",
          title: "One step, on the spot itself",
          state: { story: "gates-cas" },
          body: (
            <>
              <p>
                <code>spot.tryTake(car)</code> takes the spot if it’s free, and says if it worked. Inside is <code>compareAndSet(null, car)</code>, one step that nobody can split. A <code>ConcurrentLinkedQueue</code> of free spots does the same with <code>poll()</code>.
              </p>
              <p>
                You don’t have to make everything thread-safe. Name the <strong>one decision</strong> that two can fight over, and protect that. With two servers it moves to the database.
              </p>
              <p>
                Lab: <Link href="/low-level-design/lab#c=gate">Two gates, one free spot</Link>. All the details are in <Link href="/java-concurrency">Java concurrency</Link>, where you’ll also find the LRU cache and the rate limiter.
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "Patterns, used with care",
      scene: "design-cards",
      steps: [
        {
          label: "Singleton",
          title: "There’s only one car park, so …",
          state: { diagram: "single-static" },
          predict: {
            question: "CarPark is a Singleton. Three tests each pass when you run them alone. Run together, two of them fail. Why?",
            options: ["getInstance() isn’t thread-safe", "They all share one car park, and find the cars of the tests before them", "The constructor is private", "JUnit doesn’t support Singletons"],
            answer: 1,
            whyTitle: "One object for the whole program is also one for all the tests.",
            why: (
              <>
                The Singleton is a global variable with a nice name. Any class can reach it, and nothing in a constructor tells you so. Then the company opens a second car park, and “there’s only one” is wrong everywhere at once.
              </>
            ),
            reveal: { diagram: "single-static" },
          },
          fix: <p>Make it an ordinary class, and let Main decide how many there are. A <code>reset()</code> for tests works until somebody forgets to call it.</p>,
        },
        {
          label: "Singleton",
          title: "One, because Main makes one",
          state: { diagram: "single-plain" },
          body: (
            <>
              <p>
                Main makes one car park and hands it to every barrier. Each test makes its own. For the second car park you add a line, and open no class.
              </p>
              <p>
                They still ask how to write a Singleton, so know it: an <code>enum</code> with one value, or a private static holder class. Then say when you’d use it: for something without state that costs a lot to build. And that a Spring bean is “one per application” without any
                of this. Lab: <Link href="/low-level-design/lab#c=single">The car park that remembers</Link>.
              </p>
            </>
          ),
        },
        {
          label: "SOLID",
          title: "Five names for one aim",
          state: { diagram: "solid" },
          body: (
            <>
              <p>You’ve now seen all five at work:</p>
              <ul>
                <li>
                  <strong>S, single responsibility:</strong> one reason to change. Prices aren’t in the Exit.
                </li>
                <li>
                  <strong>O, open/closed:</strong> the weekend price was a new class.
                </li>
                <li>
                  <strong>L, Liskov:</strong> a subclass keeps the promises of its parent. A <code>FreeParking</code> whose fee() throws would break the Exit.
                </li>
                <li>
                  <strong>I, interface segregation:</strong> small interfaces, so nobody depends on methods they don’t use.
                </li>
                <li>
                  <strong>D, dependency inversion:</strong> CancelDesk asks for a Bank, not for RealBank.
                </li>
              </ul>
              <p>When they ask about SOLID, take one example from your own code, and one place where you’d break the rule because the code is small.</p>
            </>
          ),
        },
        {
          label: "State pattern",
          title: "A class per state: when it pays",
          state: { diagram: "state-objects" },
          body: (
            <>
              <p>
                In a vending machine the same button means something else in each state. “Choose” gives you the drink, or “please pay first”, or your coin back. With ifs, every method asks for the state again.
              </p>
              <p>
                With the <strong>State</strong> pattern, each state is a class that answers all buttons. A new state is a new class. But a <strong>new button</strong> opens every one of them.
              </p>
              <p>
                So: do the states differ only in what may come next? Take the enum with a table. Does each state <em>behave</em> differently? Take classes. Being able to say why you did <em>not</em> use a pattern impresses more than using it.
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "The classics",
      scene: "design-cards",
      steps: [
        {
          label: "First drawing",
          title: "Draw the states before the classes",
          state: { diagram: "states" },
          body: (
            <>
              <p>
                Booking, vending machine, lift, order, chess game: most classics are about a thing that moves through states. Draw them first. It takes two minutes, and it shows the edge cases by itself: each arrow that’s <strong>missing</strong> is a call you must refuse.
              </p>
              <p>
                A seat, for example: FREE → HELD → BOOKED, and HELD → FREE when ten minutes are over. That last arrow is the one people forget, and the interviewer asks for it.
              </p>
            </>
          ),
        },
        {
          label: "Splitwise",
          title: "Who pays whom after the trip?",
          state: { diagram: "debts-each" },
          predict: {
            question: "Six friends come back from a trip with many shared bills. Everybody has to end up even. How many payments do you need at most?",
            options: ["5", "15, one per pair", "30, one per pair and direction", "As many as there were bills"],
            answer: 0,
            whyTitle: "Five: one fewer than people.",
            why: (
              <>
                It doesn’t matter to whom you owe the money, only <strong>how much in total</strong>. Give each person one number: what they paid minus what they used. Then the one who owes most pays the one who gets most. Each payment brings at least one person to zero, and
                the last two reach it together.
              </>
            ),
            reveal: { diagram: "debts-net" },
          },
        },
        {
          label: "Splitwise",
          title: "One number per person",
          state: { diagram: "debts-net" },
          body: (
            <>
              <p>
                Keep a <code>Map&lt;Person, Long&gt;</code> of balances. Every bill adds to the one who paid and takes from those who used it. The sum over all people is always zero: a rule you can test.
              </p>
              <p>
                Is this always the smallest number of payments? No. If Anna and Ben are even between them, and so are Chloe and Dev, two pairs need fewer. Finding the true minimum means trying groups, and gets very slow for many people. Saying that, and staying with the
                simple way, is the right answer.
              </p>
              <p>
                Lab: <Link href="/low-level-design/lab#c=settle">Fourteen payments after one trip</Link>.
              </p>
            </>
          ),
        },
        {
          label: "Board games",
          title: "Who has won?",
          state: { diagram: "board" },
          body: (
            <>
              <p>
                Tic-tac-toe looks too easy, and then it’s “now on a board of any size”. A list of the eight winning lines falls apart there. In the lab, one diagonal was forgotten, and 34 of 240 games missed their winner.
              </p>
              <p>
                Think about the <strong>last move</strong> only. It can complete its row, its column, and perhaps a diagonal. Keep a counter for each line: X adds one, O takes one away. If a counter reaches n or −n, it’s won. The time per move no longer depends on the size.
              </p>
              <p>
                The same idea, “update a number instead of searching again”, helps with leaderboards, free spots per floor and stock. Lab: <Link href="/low-level-design/lab#c=win">The diagonal nobody checks</Link>.
              </p>
            </>
          ),
        },
        {
          label: "All together",
          title: "The car park, finished",
          state: { diagram: "worked" },
          body: (
            <>
              <p>This is a good result for 90 minutes. At the end, walk them through it in this order:</p>
              <ol>
                <li>Run it: enter, enter, full, leave, pay.</li>
                <li>Say who owns which rule. “Only the Spot decides if it’s free.”</li>
                <li>Show where the next wish goes. “A new tariff is a new Pricing.”</li>
                <li>Say what you left out, and what you’d do next: payment, a database, more gates.</li>
              </ol>
              <p>
                The whole program, in about 80 lines, is in the <Link href="/low-level-design/reference/car-park">Reference</Link>. Read it once, close it, and write it yourself with a clock next to you. Then fix the four weak spots in{" "}
                <Link href="/low-level-design/lab#c=ship-it">Ship it</Link>.
              </p>
            </>
          ),
        },
      ],
    },
  ],
  lab: {
    blurb:
      "Fourteen small Java designs, each with a weak spot. Change the design and 240 test cases run again at once. Then the next wish arrives, and you see which old classes have to be opened for it. In the full lab every way to write each design is one click away, with its code.",
    items: ["Two prices for one truck", "The missing cent", "Shipped and cancelled at once", "Seat 12A, twice in one set", "The test that fails at night", "Two gates, one free spot", "Ninety minutes, and nothing runs"],
  },
  reference,
  quiz,
  footnote:
    "Low-level design, explained visually · Every version of the code in the lab is compiled with Java 17 rules. The 240 cases run in a small model that behaves like the code on screen, and how long things take in a round is an assumption. What companies ask for differs, so treat the round’s format here as typical, not as fixed. December 2026.",
};
