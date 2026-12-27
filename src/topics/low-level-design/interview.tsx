import { Drill, Prose } from "@/components/content";
import type { RefSection } from "../types";

export const drill: RefSection = {
  id: "interview-drill",
  title: "Interview drill",
  description: "Questions from low-level design and machine coding rounds: patterns, SOLID, encapsulation, equality, money, testing, thread safety and wishes added half-way, each with a 30-second answer and a follow-up.",
  body: (
    <Prose>
      <p>Answer out loud first, then open the answer. Each question links to the step or lab challenge where you can see it happen.</p>

      <Drill
        q="Design a car park. How do you start?"
        tests="Whether you ask before you draw, and whether you know what to leave out."
        follow="Now there are two entrances. (Taking a spot must be one step on the spot itself: compareAndSet, or a queue of free spots.)"
        href="/low-level-design/explain#4"
        where="Explain: Nouns are only candidates"
      >
        I ask who uses it and what they do: enter, leave, pay. I ask what may change: prices. Then I name what must never happen: two cars on one spot. From that I get Spot, which knows if it’s taken, Ticket, a record, Pricing, an interface, and CarPark, which finds a spot. I
        build one car in and one car out first, with a main(), and only then the vehicle types and special cases.
      </Drill>

      <Drill
        q="Which design pattern do you use most, and when would you not use it?"
        tests="The second half. Everybody can name patterns."
        follow="How is that different from the State pattern? (The same shape. A strategy is chosen from outside and stays. A state changes itself from one to the next.)"
        href="/low-level-design/lab#c=fee"
        where="Lab: Two prices for one truck"
      >
        Strategy: an interface with one method, for a rule that comes in several versions, such as prices or ways to split a bill. A new version is a new class, and nothing that works is opened. I don’t use it when only a number differs. Then a table or a config value does
        it, and three classes for three numbers are noise.
      </Drill>

      <Drill
        q="Explain SOLID with an example of your own."
        tests="Whether you’ve used it or learned it by heart."
        follow="When do you break one of them on purpose? (In small code: an interface with one implementation and no second in sight only costs a jump when reading.)"
        href="/low-level-design/explain#25"
        where="Explain: Five names for one aim"
      >
        They all aim at one thing: a change stays in one place. In a car park, prices have their own class, so the exit has one reason to change. A weekend tariff is added without opening anything. Every tariff keeps the promise to return a fee. The exit depends on a small
        Pricing interface, and gets it handed in instead of making it.
      </Drill>

      <Drill
        q="Composition over inheritance: why?"
        tests="A concrete reason. “It’s more flexible” is not one."
        follow="When is inheritance right? (When it really is a special kind, keeps all promises of the parent, and there’s only one direction in which it varies.)"
        href="/low-level-design/lab#c=extras"
        where="Lab: A class for every mix"
      >
        Because inheritance multiplies and composition adds. Two channels with three optional extras are sixteen subclasses. As wrappers they’re two senders plus three extras, and I combine them in one line. Also, a subclass depends on how its parent works inside, so a change
        in the parent can break it without a compile error.
      </Drill>

      <Drill
        q="What’s the contract between equals() and hashCode()?"
        tests="Basics, and whether you know what breaks."
        follow="Can you use a mutable object as a key? (Only if the fields in equals and hashCode never change. Otherwise the map keeps it in the old bucket and can’t find it again.)"
        href="/low-level-design/lab#c=key"
        where="Lab: Seat 12A, twice in one set"
      >
        Equal objects must have equal hash codes. The other way round isn’t needed. If I write only equals(), a HashSet looks in the wrong bucket and never gets to compare, so it holds two equal objects. For keys I take a record: it compares by value, and it can’t change.
      </Drill>

      <Drill
        q="How do you represent money?"
        tests="Whether you’ve worked with real amounts."
        follow="Split 100.00 among three. (3334, 3333 and 3333 cents. The rest is handed out, and the sum is right by design.)"
        href="/low-level-design/lab#c=split"
        where="Lab: The missing cent"
      >
        As a whole number in the smallest unit, a long, together with the currency. Never as a double: it can’t store 0.10 exactly. BigDecimal where I need fractions, such as interest, with a scale and a rounding mode that somebody has decided. And when I divide, I say who
        gets the rest.
      </Drill>

      <Drill
        q="Model an order that can be paid, shipped and cancelled."
        tests="If you start with booleans, they’ll ask for the impossible combination."
        follow="Enum or a class per state? (Enum with a table when only the allowed steps differ. Classes when every state behaves differently.)"
        href="/low-level-design/lab#c=status"
        where="Lab: Shipped and cancelled at once"
      >
        One status field, an enum, and one method that changes it. It checks a table of allowed steps: from PAID to SHIPPED or CANCELLED, from SHIPPED to nothing. Everything else is refused with an error that says why. In the database I repeat the check in the UPDATE, with the
        old status in the WHERE, so two servers can’t both change it.
      </Drill>

      <Drill
        q="What’s wrong with a Singleton?"
        tests="Whether you can say more than “it’s an anti-pattern”."
        follow="Write a thread-safe one anyway. (An enum with one value, or a private static holder class. The class loader makes sure that it’s built once.)"
        href="/low-level-design/lab#c=single"
        where="Lab: The car park that remembers"
      >
        It’s a global variable. Tests share its state, so their order matters. A class that uses it doesn’t say so in its constructor. And “only one” turns into a second one sooner than you think. I make an ordinary class, create one in Main, and pass it on. A Spring bean is
        the same idea.
      </Drill>

      <Drill
        q="How would you test a rule like “free cancellation until 24 hours before”?"
        tests="Whether you see that the time has to come from outside."
        follow="What else would you hand in? (Everything a test can’t control: the bank, random numbers, ids, the file system.)"
        href="/low-level-design/lab#c=clock"
        where="Lab: The test that fails at night"
      >
        The class gets a Clock in its constructor, or “now” as a parameter. Then I test the edges: 24 hours and one minute before, exactly 24 hours, one minute later. The bank is an interface, and the test passes in one that only notes what it’s asked, so I can check that
        there was exactly one refund.
      </Drill>

      <Drill
        q="When an order is placed, five other things should happen. How do you design that?"
        tests="Observer, and whether you know its limits."
        follow="The server dies after saving the order and before the mail. (Then the event is gone. Save it in an outbox table in the same transaction, and send it from there.)"
        href="/low-level-design/lab#c=tell"
        where="Lab: No mail server, no orders"
      >
        I ask which of the five must succeed for the order to count. Those stay direct calls, in the same transaction. The rest are listeners behind one interface, and the order service only knows the list. Each listener’s error is caught on its own, so a mail server that’s
        down doesn’t cost an order.
      </Drill>

      <Drill
        q="How would you design tic-tac-toe on an n × n board?"
        tests="Whether you look for the smallest thing that changes with a move."
        follow="Now k in a row wins, on a big board. (Start from the last move and count in both directions along four lines.)"
        href="/low-level-design/lab#c=win"
        where="Lab: The diagonal nobody checks"
      >
        A Board with play(row, column, player) that says if this move wins. A move can only complete its own row, its own column and the diagonals it’s on. So I keep a counter per line: plus one for X, minus one for O. If one reaches n or minus n, somebody has won. Each move
        takes the same time, however big the board is.
      </Drill>

      <Drill
        q="You have ten minutes left and it doesn’t run. What do you do?"
        tests="Calm, and honesty."
        follow="What would you do differently next time? (Get one flow to run in the first 40 minutes, and never go long without running it.)"
        href="/low-level-design/lab#c=plan"
        where="Lab: Ninety minutes, and nothing runs"
      >
        I stop adding things. I comment out what doesn’t compile and get the shortest path through the program to run, even with a fixed price. Then I say plainly what works, what doesn’t, and where I’d continue. Something small that runs, and a clear list, beats a big design
        that nobody can start.
      </Drill>
    </Prose>
  ),
};
