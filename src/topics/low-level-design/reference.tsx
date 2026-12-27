import Link from "next/link";
import type { ReactNode } from "react";
import { Callout, Prose } from "@/components/content";
import { CAR_PARK } from "@/engines/design/car-park";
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
    id: "minute-by-minute",
    title: "The round, minute by minute",
    description: "A plan for machine coding and low-level design rounds of 90 and 45 minutes: what to ask, what to build first, when to stop, and what to say at the end.",
    body: (
      <Prose>
        <p>Formats differ from company to company. Ask at the start: should it run, and may I use my own editor and look things up?</p>
        <Table
          head={["90 minutes, code that runs", "45 minutes, mostly talking", "What you do"]}
          rows={[
            ["0 to 6", "0 to 5", <>{b("Ask.")} Who uses it, what must never happen, what will change, what’s out. Write down the answers</>],
            ["6 to 12", "5 to 15", <>{b("Draw.")} The states of the main thing, then five or six classes with one sentence each</>],
            ["12 to 42", "15 to 30", <>{b("One flow, end to end.")} In 90 minutes: with main(), and it runs. In 45: the methods of the two most important classes</>],
            ["42 to 65", "–", <>{b("Widen.")} Second type, edge cases. Run it after each</>],
            ["65 to 78", "30 to 40", <>{b("The wish.")} Say first where it goes, then add it</>],
            ["78 to 90", "40 to 45", <>{b("Close.")} Two tests, tidy names, show it, say what you left out</>],
          ]}
        />
        <h3>Questions that are nearly always good</h3>
        <ul>
          <li>“Which two or three actions matter most?”</li>
          <li>“Is it one user at a time, or many at once?”</li>
          <li>“Which rules do you expect to change?”</li>
          <li>“Is it fine to keep everything in memory, and to print to the console?”</li>
          <li>“What should happen when it’s full, unknown, or asked twice?”</li>
        </ul>
        <h3>What costs people the round</h3>
        <ul>
          <li>Nothing runs at the end. This is the big one.</li>
          <li>Twenty minutes on a class diagram with every noun in the text.</li>
          <li>Patterns without a reason: a factory that builds one class, an interface with one implementation, a Singleton.</li>
          <li>One class that does everything, called Manager or Service.</li>
          <li>Silence. Say what you’re doing and why, one sentence at a time.</li>
        </ul>
      </Prose>
    ),
  },
  {
    id: "patterns",
    title: "Patterns: which wish needs which",
    description: "The design patterns that matter in interviews, by the wish that calls for them, with the simpler way that is often enough: Strategy, State, Observer, Decorator, Factory, Builder, Adapter, Command, Template Method.",
    body: (
      <Prose>
        <p>Read it from left to right: first the wish, then the simple way. Only if that isn’t enough, the pattern.</p>
        <Table
          head={["They say", "Often enough", "The pattern, when it isn’t"]}
          rows={[
            ["“Prices depend on …”", "A table or a config value", <>{b("Strategy")}: the rule itself has several versions</>],
            ["“It can be new, paid, shipped …”", "An enum with a table of allowed steps", <>{b("State")}: each state behaves differently</>],
            ["“And then also notify …”", "A direct call, if it must succeed", <>{b("Observer")}: others want to know, and you don’t care who</>],
            ["“With an extra log, retry, cache”", "A boolean, if there’s one extra", <>{b("Decorator")}: extras in any mix</>],
            ["“Create the right kind for this input”", <>A {c("switch")} in one method</>, <>{b("Factory")}: new kinds get registered from outside</>],
            ["“Many optional settings”", "A record, and a few static methods", <>{b("Builder")}: more than about four, most of them optional</>],
            ["“Use this other company’s client”", "–", <>{b("Adapter")}: your interface, with their client inside. Always worth it</>],
            ["“Undo”, “queue it”, “replay it”", "A list of old states, if they’re small", <>{b("Command")}: an action as an object, with do and undo</>],
            ["“The same steps, but step 3 differs”", "Pass in a function", <>{b("Template Method")}: rarely needed since Java has lambdas</>],
            ["“Folders in folders”, “menus in menus”", "–", <>{b("Composite")}: one and many share an interface</>],
          ]}
        />
        <Callout kind="insight" title="A strategy can be a lambda">
          An interface with one method can be written as {c("Pricing flat = (t, to) -> 10_000;")}. Make it a class when it has data of its own or a name worth reading.
        </Callout>
        <h3>Strategy or State?</h3>
        <p>
          The same boxes and arrows. The difference is who decides. A strategy is chosen from outside, and it stays. A state replaces itself: {c("NEW")} becomes {c("PAID")} because somebody paid.
        </p>
      </Prose>
    ),
  },
  {
    id: "solid",
    title: "SOLID in plain words",
    description: "The five SOLID principles with one Java example each, the sign that one is broken, and when breaking it is the right choice.",
    body: (
      <Prose>
        <Table
          head={["", "In plain words", "A sign that it’s broken", "When it’s fine to break"]}
          rows={[
            [b("Single responsibility"), "One reason to change", "You need “and” to say what the class does", "A small script, a class of 40 lines"],
            [b("Open/closed"), "New things are added, old ones stay closed", <>Each wish adds an {c("else if")} to the same method</>, "The first two versions. Wait for the third, or for a clear announcement"],
            [b("Liskov substitution"), "A subclass keeps every promise of its parent", <>{c("throw new UnsupportedOperationException()")}, or {c("instanceof")} in the caller</>, "Hardly ever: this one causes real bugs"],
            [b("Interface segregation"), "Small interfaces, cut for those who use them", "Classes with empty methods", "An interface with one user"],
            [b("Dependency inversion"), "Rules don’t know technology. They ask for an interface", <>{c("new StripeClient()")} in the class with the prices</>, "Plain values, collections, records: just make them"],
          ]}
        />
        <h3>Two that are used more often than all five</h3>
        <ul>
          <li>
            {b("Tell, don’t ask.")} {c("wallet.withdraw(50)")} instead of {c("if (wallet.getBalance() >= 50) wallet.setBalance(…)")}. The rule stays with the data.
          </li>
          <li>
            {b("You aren’t going to need it.")} Leave out what nobody asked for. Mention it instead: that costs ten seconds, not ten minutes.
          </li>
        </ul>
      </Prose>
    ),
  },
  {
    id: "java-choices",
    title: "Java choices that show",
    description: "Records, enums, sealed interfaces, Optional, exceptions, collections, money and time in a Java machine coding round, and which one fits where.",
    body: (
      <Prose>
        <Table
          head={["For", "Take", "Because"]}
          rows={[
            ["A value: seat, money, ticket, position", c("record"), "equals, hashCode and toString are right, and it can’t change"],
            ["A fixed set of names", c("enum"), <>It can have methods and data, and {c("switch")} checks that you’ve covered all of them</>],
            ["A fixed set of kinds with different data", c("sealed interface"), <>Such as Card, Cash, Upi, each a record. Java 21 checks the {c("switch")} over them</>],
            ["“Maybe nothing”", c("Optional"), "As a return value. Not for fields or parameters"],
            ["The caller broke a rule", c("IllegalArgumentException"), "Wrong input"],
            ["Right call at the wrong time", c("IllegalStateException"), "Shipping an unpaid order"],
            ["Money", <>{c("long")} in cents, or {c("BigDecimal")}</>, <>{c("double")} can’t store 0.10</>],
            ["A moment", c("Instant"), <>And a {c("Clock")} to ask for it. {c("LocalDate")} for days, with a time zone for people</>],
          ]}
        />
        <h3>Which collection?</h3>
        <Table
          head={["You need", "Take", "Watch out"]}
          rows={[
            ["Find by key", c("HashMap"), "The key needs equals and hashCode"],
            ["Find by key, in the order they came", c("LinkedHashMap"), <>With {c("accessOrder = true")} and {c("removeEldestEntry")} it’s an LRU cache in ten lines</>],
            ["Sorted, or “the next one after”", <>{c("TreeMap")}, {c("TreeSet")}</>, <>{c("floorKey")} and {c("ceilingKey")} are made for time slots</>],
            ["Always the smallest or most urgent", c("PriorityQueue"), <>Its iterator isn’t sorted. Only {c("poll()")} is</>],
            ["First in, first out, or a stack", c("ArrayDeque"), <>Not {c("Stack")}, not {c("LinkedList")}</>],
            ["Several threads", <>{c("ConcurrentHashMap")}, {c("ConcurrentLinkedQueue")}</>, <>Two safe calls in a row are still a gap. Use {c("computeIfAbsent")}</>],
          ]}
        />
      </Prose>
    ),
  },
  {
    id: "classic-problems",
    title: "Ten classic problems",
    description: "Parking lot, Splitwise, seat booking, vending machine, tic-tac-toe, snake and ladder, elevator, LRU cache, rate limiter and logger: the classes, the trap and the usual follow-up of each.",
    body: (
      <Prose>
        <p>For each: the classes that are enough, the trap most people step into, and the wish that usually comes.</p>
        <Table
          head={["Problem", "Classes", "The trap", "The wish"]}
          rows={[
            [b("Car park"), "CarPark, Spot, Ticket, Pricing", "Prices in several places, a class for each vehicle", <>Weekend prices, two entrances. <Link href="/low-level-design/lab#c=fee">Lab</Link></>],
            [b("Splitwise"), "Group, Expense, SplitRule, Balances", "double, and the lost cent", <>Percentages, fewer payments. <Link href="/low-level-design/lab#c=settle">Lab</Link></>],
            [b("Seat booking"), "Show, Seat, Hold, Booking", "Holds that never run out", <>Two people at the same moment. <Link href="/low-level-design/lab#c=key">Lab</Link></>],
            [b("Vending machine"), "Machine, State, Slot, Coins", "ifs over the state in every method", "Out of order, give the coins back"],
            [b("Tic-tac-toe"), "Board, Player, Game", "A fixed list of lines", <>n × n, undo. <Link href="/low-level-design/lab#c=win">Lab</Link></>],
            [b("Snake and ladder"), "Board (a map of jumps), Player, Dice, Game", "Classes for Snake and Ladder. Both are only “from, to”", "Two dice, a fixed dice for the tests"],
            [b("Lift"), "Lift, Request, Scheduler", "Starting with ten lifts", "Another way to pick the lift: Strategy"],
            [b("LRU cache"), "Cache, Node, or a LinkedHashMap", "get() changes the order, so it’s a write", <>Thread-safe. <Link href="/java-concurrency/lab#c=lru">Lab</Link></>],
            [b("Rate limiter"), "Limiter, Bucket per user, Clock", "Check, then count, with a gap", <>Many threads, many servers. <Link href="/java-concurrency/lab#c=limit">Lab</Link></>],
            [b("Logger"), "Logger, Level, Sink, Format", "A Singleton", "Several targets, without slowing down the caller"],
          ]}
        />
        <Callout kind="note" title="Four to practise with a clock">
          Car park, Splitwise, seat booking and one board game. Between them they use nearly everything on this page. Write each twice, a week apart.
        </Callout>
        <h3>The lift, in five lines</h3>
        <p>
          Floors to stop at on the way up go into one {c("TreeSet")}, those on the way down into another. Going up, take {c("ceiling(floor)")} until there’s none left, then turn. It’s how real lifts work, and nobody waits for ever. Which of several lifts comes is another
          question, and that’s the one to put behind an interface.
        </p>
      </Prose>
    ),
  },
  {
    id: "car-park",
    title: "The whole car park",
    description: "A complete, working car park in Java for a machine coding round: spots that can’t be taken twice, tickets as records, prices behind an interface, a clock you can test with.",
    body: (
      <Prose>
        <p>
          This compiles and runs as one file with {c("import java.time.*, java.util.*, java.util.concurrent.*")} and {c("java.util.concurrent.atomic.*")}. Look for the four decisions: the Spot decides who gets it, the Ticket never changes, the prices are behind an
          interface, and the time comes from outside.
        </p>
        <pre>{CAR_PARK}</pre>
        <h3>What they ask about it</h3>
        <ul>
          <li>
            {b("“10,000 spots?”")} The loop gets slow. One {c("ConcurrentLinkedQueue<Spot>")} of free spots per type: {c("poll()")} to take, {c("offer()")} to give back.
          </li>
          <li>
            {b("“The nearest spot first?”")} A {c("PriorityBlockingQueue")} per type, sorted by distance to the gate.
          </li>
          <li>
            {b("“The server restarts.”")} The tickets are gone. Now you need a table, and {c("UPDATE spot SET car = ? WHERE id = ? AND car IS NULL")} instead of compareAndSet.
          </li>
          <li>
            {b("“The payment fails.”")} {c("leave()")} does two things at once. Split it: first the fee, then pay, and only then open the gate.
          </li>
          <li>
            {b("“How do you test the fee?”")} A clock you can move: 59 minutes, 60 minutes, 61 minutes.
          </li>
        </ul>
      </Prose>
    ),
  },
  {
    id: "testing",
    title: "Tests in ten minutes",
    description: "Which tests to write when a machine coding round leaves ten minutes: the edges, the rule that always holds, two threads at once, and stand-ins without a mocking library.",
    body: (
      <Prose>
        <p>You won’t have time for many, so pick those that say something about your design.</p>
        <ol>
          <li>{b("The normal way:")} in, out, right price.</li>
          <li>{b("The edge:")} full, exactly 60 minutes, unknown ticket, the same car twice.</li>
          <li>{b("The rule that always holds:")} for 1,000 random bills, the shares add up to the bill.</li>
          <li>{b("Two at once:")} if you’ve said it’s thread-safe.</li>
        </ol>
        <pre>{`// 3. The rule that always holds
@Test void sharesAddUp() {
  var random = new Random(42);                    // the same numbers in every run
  for (int i = 0; i < 1000; i++) {
    long cents = 1 + random.nextInt(1_000_000);
    int people = 1 + random.nextInt(12);
    long sum = new EqualSplit(people).split(cents).stream().mapToLong(x -> x).sum();
    assertEquals(cents, sum);
  }
}

// 4. A hundred cars, ten spots: exactly ten get in
@Test void neverTwoOnOneSpot() throws Exception {
  var park = carParkWithSpots(10);
  try (var pool = Executors.newFixedThreadPool(20)) {        // Java 19+
    var jobs = IntStream.range(0, 100)
        .mapToObj(i -> (Callable<Boolean>) () -> park.enter("CAR" + i, Type.CAR).isPresent())
        .toList();
    long in = 0;
    for (var f : pool.invokeAll(jobs)) if (f.get()) in++;
    assertEquals(10, in);
  }
}`}</pre>
        <h3>Stand-ins without a library</h3>
        <ul>
          <li>
            A bank that notes what it’s asked: {c("var asked = new ArrayList<Long>(); Bank bank = asked::add;")}
          </li>
          <li>
            A clock that stands still: {c('Clock.fixed(Instant.parse("2027-01-10T18:00:00Z"), ZoneOffset.UTC)')}
          </li>
          <li>
            A dice that always shows six: {c("IntSupplier dice = () -> 6;")}
          </li>
        </ul>
        <p>{c("Bank bank = asked::add")} works although add() returns a boolean: a method reference may drop the result.</p>
      </Prose>
    ),
  },
  {
    id: "code-review",
    title: "What to look for in a code review",
    description: "Some companies replace design with a code review round. Ten things to look for in Java code, in order of how much they cost in production.",
    body: (
      <Prose>
        <p>Some rounds give you 200 lines and ask what you’d change. Start with what can lose money or data, and end with names.</p>
        <Table
          head={["You see", "The trouble", "Say"]}
          rows={[
            [<>{c("if (x == null) x = …")} on a shared field</>, "Two threads", "Make it one step, or protect it with one lock"],
            [<>{c("double")} for money</>, "Cents get lost", "Whole cents, and a rule for the rest"],
            [<>{c("catch (Exception e) { }")}</>, "The error is gone, and the program goes on", "Catch what you can handle, let the rest go up"],
            ["A remote call inside a transaction", "A slow partner uses up your connections", <>Take it out. See <Link href="/spring-boot/explain">Spring Boot</Link></>],
            ["Two booleans that exclude each other", "Impossible states", "One enum"],
            [<>A setter with checks around it in the callers</>, "The next caller forgets", "Move the rule to the data"],
            ["equals without hashCode", "Lost in every HashMap", "A record"],
            [<>{c("Instant.now()")} next to a rule</>, "Can’t be tested", "Hand in a Clock"],
            [<>The same {c("switch")} in two places</>, "One of them will be forgotten", "One table, or one class per case"],
            ["A method called process() or handle()", "Nobody knows what it does", "Name it after what the user wants: cancelBooking()"],
          ]}
        />
        <Callout kind="insight" title="How you say it counts">
          For each point: what can happen, how likely it is, and the smallest change that fixes it. And mention one thing that’s good.
        </Callout>
      </Prose>
    ),
  },
];

export const quiz: QuizQuestion[] = [
  {
    label: "The round",
    question: "You have 90 minutes for a car park. What do you build first?",
    options: [
      { text: "All the classes from the text, then main()", why: "Then it runs for the first time when time is nearly up, or not at all." },
      { text: "One car in, one car out, with a main() that shows it", why: "From then on there’s always something that runs, and each step adds to it.", right: true },
      { text: "A Spring Boot project with a database", why: "Half an hour of set-up for something nobody asked for." },
    ],
  },
  {
    label: "Prices",
    question: "The truck price goes from 50 to 60. What does a good design need?",
    options: [
      { text: "A new class TruckPricing60", why: "Only a number has changed, so it doesn’t need a class." },
      { text: "One changed number in one place", why: "Numbers belong into a table or a config. A Strategy is for another way to compute.", right: true },
      { text: "A change in the display and in the exit", why: "Then two classes know the same thing, and one day they disagree." },
    ],
  },
  {
    label: "Rules",
    question: "Where does the check “never below zero” belong?",
    options: [
      { text: "In every class that takes money", why: "Whoever writes the next one will forget it." },
      { text: "In a class WalletRules", why: "Better, but the setter is still open, and nobody has to ask WalletRules." },
      { text: "In the Wallet, which has no setter", why: "The rule sits in the only door to the balance.", right: true },
    ],
  },
  {
    label: "Equality",
    question: "A class has equals(), but no hashCode(). What happens in a HashSet?",
    options: [
      { text: "It can hold two equal objects", why: "It looks in the bucket for the hash code, and equal objects have different ones.", right: true },
      { text: "Nothing special: equals() decides", why: "It only gets asked for objects in the same bucket with the same hash." },
      { text: "The compiler reports an error", why: "Not even a warning, by default. Your editor may tell you." },
    ],
  },
  {
    label: "Money",
    question: "You split 1,000 cents among three. Which result is right?",
    options: [
      { text: "333, 333, 333", why: "That’s 999. One cent is gone." },
      { text: "334, 333, 333", why: "It adds up. The rest goes to the first one, on purpose.", right: true },
      { text: "333.33 for each", why: "Nobody can pay a third of a cent, and three times 333.33 is 999.99." },
    ],
  },
  {
    label: "Inheritance",
    question: "Three channels, each with any mix of four extras. How many classes with wrappers?",
    options: [
      { text: "48", why: "That’s one subclass per mix: 3 × 2 × 2 × 2 × 2." },
      { text: "12", why: "That would be one extra per channel. A wrapper works for every channel." },
      { text: "7, and one interface", why: "Three senders and four wrappers. Composition adds, inheritance multiplies.", right: true },
    ],
  },
  {
    label: "States",
    question: "The states of an order differ only in what may come next. What’s enough?",
    options: [
      { text: "Three booleans", why: "They allow combinations that can’t exist." },
      { text: "An enum with a table of allowed steps", why: "One state at a time, and one place that says no.", right: true },
      { text: "One class per state", why: "Correct, but more than you need. It pays off when each state also behaves differently." },
    ],
  },
  {
    label: "Listeners",
    question: "for (var l : listeners) l.placed(order); The second of three listeners throws. What happens?",
    options: [
      { text: "The third one still hears of it", why: "Only if you catch the error for each listener on its own." },
      { text: "The loop ends, and the order fails", why: "The exception goes up through place(). Put a try/catch inside the loop.", right: true },
      { text: "The exception is ignored", why: "Nobody catches it here." },
    ],
  },
  {
    label: "Testing",
    question: "A test passes in the morning and fails in the evening. What’s the best fix?",
    options: [
      { text: "Run the build only in the morning", why: "The bug stays, and you just don’t see it." },
      { text: "A static field that tests can set", why: "Two tests that run at the same time share it, and disturb each other." },
      { text: "Pass a Clock into the constructor", why: "Each test brings its own time, and production brings the real one.", right: true },
    ],
  },
  {
    label: "Two gates",
    question: "Two Gate objects share a list of spots. Gate.enter() is synchronized. Can two cars get the same spot?",
    options: [
      { text: "No, synchronized prevents that", why: "It locks the Gate object, and there are two of them." },
      { text: "Yes", why: "Each gate has its own lock. Decide on the spot instead, which both of them share.", right: true },
      { text: "Only if the list isn’t volatile", why: "Even with the newest value, both can look before either takes." },
    ],
  },
];
