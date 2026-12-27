/** The class diagrams of the low-level design course. How they are drawn: ../cards.ts */
import { CardsPlayer, b, is, uses, type Diagram } from "../cards.ts";
import type { EngineOptions } from "../types.ts";

export const DIAGRAMS = {
  park: {
    title: "A car park, first draft: who knows what, and who does what",
    boxes: [
      b("gate", 30, 150, 150, "Gate", ["enter(car): Ticket", "leave(ticket)"]),
      b("lot", 270, 70, 170, "CarPark", ["floors, spots", "freeSpot(type)"]),
      b("pricing", 270, 250, 170, "Pricing", ["fee(ticket)"], { kind: "interface" }),
      b("spot", 530, 70, 160, "Spot", ["number, type", "tryTake(car)"]),
      b("ticket", 530, 250, 160, "Ticket", ["spot, from, to", "never changes"], { kind: "record" }),
    ],
    links: [uses("gate", "lot", "asks for a spot"), uses("gate", "pricing", "what does it cost?"), uses("lot", "spot", "has many"), uses("pricing", "ticket", "looks at")],
    verdict: "Five types, each with one job you can say in a sentence. Things from the text that do nothing (screen, car, driver) stay out until somebody needs them.",
  },
  "rule-callers": {
    title: "“Never below zero”: each caller has to remember it",
    boxes: [
      b("a", 40, 70, 180, "Checkout", ["if (balance < amount) …", "setBalance(…)"]),
      b("c", 270, 70, 180, "Transfer", ["if (balance < amount) …", "setBalance(…)"]),
      b("f", 500, 70, 180, "FeeJob", ["setBalance(…)"], { tone: "bad", tag: "forgot the check" }),
      b("w", 200, 240, 320, "Wallet", ["getBalance()", "setBalance(any number)"], { tone: "bad", tag: "balance: −40" }),
    ],
    links: [uses("a", "w"), uses("c", "w"), uses("f", "w", undefined, "bad")],
    verdict: "The data is in one class and its rule in three others. Whoever writes the next caller has to know about a rule that they can’t see.",
  },
  "rule-inside": {
    title: "The rule sits next to the data, and there’s no other way in",
    boxes: [
      b("a", 40, 70, 180, "Checkout", ["w.withdraw(amount)"]),
      b("c", 270, 70, 180, "Transfer", ["w.withdraw(amount)"]),
      b("f", 500, 70, 180, "FeeJob", ["w.withdraw(amount)"]),
      b("w", 200, 220, 320, "Wallet", ["private balance", "withdraw(): checks, then", "takes, or refuses"], { tone: "ok", tag: "one door" }),
    ],
    links: [uses("a", "w"), uses("c", "w"), uses("f", "w", undefined, "ok")],
    verdict: "Tell, don’t ask: the callers say what they want, and the Wallet decides if it’s allowed. A caller who forgets the rule can’t break it.",
  },
  "key-lost": {
    title: "Is seat 12A taken? A HashSet looks at hashCode() first",
    boxes: [
      b("q", 30, 150, 170, "Ben’s Seat object", ["row 12, letter A", "hashCode(): 7011"]),
      b("s1", 280, 70, 190, "Bucket 3", ["empty"], { tone: "dim", tag: "looks here" }),
      b("s2", 280, 230, 190, "Bucket 9", ["Anna’s Seat object", "hashCode(): 4409"]),
      b("e", 530, 70, 160, "Answer", ["“free”"], { tone: "bad", tag: "sold twice" }),
    ],
    links: [uses("q", "s1", "7011"), uses("s1", "e", undefined, "bad")],
    verdict: "Without a hashCode() of its own, each object gets some number. Equal seats land in different buckets, and equals() is never even asked.",
  },
  "key-found": {
    title: "The same with record Seat(int row, char letter)",
    boxes: [
      b("q", 30, 150, 170, "Ben’s Seat record", ["row 12, letter A", "hashCode(): 437"]),
      b("s1", 280, 70, 190, "Bucket 3", ["empty"], { tone: "dim" }),
      b("s2", 280, 230, 190, "Bucket 5", ["Anna’s Seat record", "hashCode(): 437"], { tag: "looks here", tone: "ok" }),
      b("e", 530, 230, 160, "Answer", ["“taken”"], { tone: "ok", tag: "right" }),
    ],
    links: [uses("q", "s2", "437"), uses("s2", "e", undefined, "ok")],
    verdict: "A record builds equals() and hashCode() from its values. Same values, same bucket, equal. And since it can’t change, it never sits in the wrong bucket.",
  },
  "mix-sub": {
    title: "Extras by inheritance: one class for each mix",
    wish: "Some messages must not go out at night",
    boxes: [
      b("s", 285, 62, 150, "Sender", [], { kind: "interface" }),
      b("m1", 20, 150, 160, "MailSender"),
      b("m2", 195, 150, 160, "RetryMailSender"),
      b("m3", 370, 150, 160, "LogMailSender"),
      b("m4", 545, 150, 160, "LogRetryMailSender"),
      b("n1", 20, 215, 160, "NightMailSender", [], { tone: "new", tag: "new" }),
      b("n2", 195, 215, 160, "NightRetryMail…", [], { tone: "new", tag: "new" }),
      b("n3", 370, 215, 160, "NightLogMail…", [], { tone: "new", tag: "new" }),
      b("n4", 545, 215, 160, "NightLogRetry…", [], { tone: "new", tag: "new" }),
      b("sms", 195, 290, 335, "… and all of it again for SMS", [], { tone: "dim" }),
    ],
    links: [is("m1", "s"), is("m2", "s"), is("m3", "s"), is("m4", "s")],
    verdict: "Two channels and two extras: 8 classes. A third extra: 16. Inheritance multiplies, because every mix has to be a class.",
  },
  "mix-wrap": {
    title: "Extras by wrapping: each one is a Sender around another Sender",
    wish: "Some messages must not go out at night",
    boxes: [
      b("n", 20, 160, 155, "NotAtNight", ["is it night? stop", "else next.send()"], { tone: "new", tag: "one new class" }),
      b("l", 205, 160, 145, "Logged", ["write a line", "next.send()"]),
      b("t", 380, 160, 145, "Retry", ["next.send()", "failed? once more"]),
      b("m", 555, 160, 145, "MailSender", ["sends the mail"]),
    ],
    links: [uses("n", "l"), uses("l", "t"), uses("t", "m")],
    verdict: "new NotAtNight(new Logged(new Retry(new MailSender()))). Any mix is a line in Main. The order matters: here a retry isn’t logged twice.",
  },
  "fee-ifs": {
    title: "The display and the exit both know the prices",
    wish: "On weekends, everybody pays 100 a day",
    boxes: [
      b("d", 90, 130, 240, "Display", ["if BIKE  10 × hours", "if CAR   20 × hours", "else     40 × hours"], { tone: "bad", tag: "open and change" }),
      b("e", 390, 130, 240, "Exit", ["if BIKE  10 × hours", "if CAR   20 × hours", "else     50 × hours"], { tone: "bad", tag: "open and change" }),
    ],
    verdict: "Look at the last lines: 40 here, 50 there. Somebody changed one and didn’t know about the other. The next wish opens both again.",
  },
  "fee-table": {
    title: "One table with the prices, and both ask it",
    wish: "Bikes pay 12 instead of 10",
    boxes: [
      b("d", 60, 100, 170, "Display", ["prices.fee(ticket)"]),
      b("e", 60, 240, 170, "Exit", ["prices.fee(ticket)"]),
      b("t", 390, 150, 250, "PriceTable", ["BIKE  10 → 12", "CAR   20", "TRUCK 50"], { tone: "ok", tag: "one number" }),
    ],
    links: [uses("d", "t"), uses("e", "t")],
    verdict: "Another number needs no pattern: it’s data. Put it into a table, a config file or a database. A Strategy pays off when the rule itself is another one.",
  },
  "fee-strategy": {
    title: "Both ask a Pricing, and don’t know which one",
    wish: "On weekends, everybody pays 100 a day",
    boxes: [
      b("d", 30, 90, 160, "Display", ["prices.fee(ticket)"]),
      b("e", 30, 240, 160, "Exit", ["prices.fee(ticket)"]),
      b("p", 275, 150, 160, "Pricing", ["fee(ticket)"], { kind: "interface" }),
      b("h", 520, 90, 175, "HourlyPricing", ["10, 20, 50 per hour"]),
      b("w", 520, 240, 175, "WeekendPricing", ["weekend? 100 a day", "else ask the other"], { tone: "new", tag: "new" }),
    ],
    links: [uses("d", "p"), uses("e", "p"), is("h", "p"), is("w", "p")],
    verdict: "Nothing that works was touched, so nothing that works can break. Only Main changes, where the parts are plugged together.",
  },
  solid: {
    title: "SOLID, on the car park",
    boxes: [
      b("s", 20, 60, 215, "S: one reason to change", ["Pricing: the prices", "Gate: how cars come in"]),
      b("o", 252, 60, 215, "O: add, don’t open", ["a new tariff is a new", "class behind Pricing"]),
      b("l", 485, 60, 215, "L: keep the promise", ["any Pricing gives a fee,", "none throws “not here”"]),
      b("i", 130, 205, 215, "I: small interfaces", ["the exit needs fee(),", "not exportReport()"]),
      b("d", 375, 205, 215, "D: ask for the interface", ["Exit gets a Pricing, and", "never says new Hourly…"]),
    ],
    verdict: "Five names for one aim: a change stays in one place. Don’t recite them. Point at your own code and say which one it follows, and where you broke one on purpose.",
  },
  states: {
    title: "An order as a table of allowed steps",
    boxes: [
      b("n", 30, 90, 130, "NEW", ["→ PAID, CANCELLED"]),
      b("p", 275, 90, 150, "PAID", ["→ SHIPPED, CANCELLED"]),
      b("s", 545, 90, 130, "SHIPPED", ["→ nothing"]),
      b("c", 275, 250, 150, "CANCELLED", ["→ nothing"]),
    ],
    links: [uses("n", "p", "pay"), uses("p", "s", "ship"), uses("p", "c", "cancel"), uses("n", "c", "cancel")],
    verdict: "Four states, four arrows. There is no arrow from SHIPPED to CANCELLED, so cancel() is refused there. Draw this first: half of the edge cases are in it.",
  },
  "state-objects": {
    title: "A vending machine: each state answers each button in its own way",
    boxes: [
      b("m", 30, 160, 160, "Machine", ["state.coin(x)", "state.choose(item)"]),
      b("s", 265, 160, 160, "State", ["coin()", "choose()"], { kind: "interface" }),
      b("i", 510, 62, 180, "Waiting", ["coin: count it", "choose: “pay first”"]),
      b("h", 510, 162, 180, "HasMoney", ["coin: count it", "choose: drop the item"]),
      b("o", 510, 262, 180, "OutOfOrder", ["coin: give it back", "choose: “sorry”"]),
    ],
    links: [uses("m", "s"), is("i", "s"), is("h", "s"), is("o", "s")],
    verdict: "Here each state behaves differently, so each gets a class. A new state is a new class. A new button, though, opens all of them.",
  },
  "single-static": {
    title: "CarPark.getInstance(): one object for all, and for all tests",
    boxes: [
      b("a", 30, 70, 175, "Test: opens for one", ["enter()", "expects 1, finds 1"]),
      b("b", 30, 170, 175, "Test: three cars", ["enter() × 3", "expects 3, finds 4"], { tone: "bad", tag: "red" }),
      b("c", 30, 270, 175, "Test: starts empty", ["expects 0, finds 4"], { tone: "bad", tag: "red" }),
      b("p", 420, 160, 220, "CarPark.INSTANCE", ["cars = 4", "nobody can make another"]),
    ],
    links: [uses("a", "p"), uses("b", "p", undefined, "bad"), uses("c", "p", undefined, "bad")],
    verdict: "Each test is right on its own. Together they share one memory, and the result depends on who runs first.",
  },
  "single-plain": {
    title: "An ordinary class, made where it’s needed",
    wish: "The company opens a second car park",
    boxes: [
      b("m", 30, 160, 150, "Main", ["makes the objects", "and hands them on"]),
      b("w", 280, 85, 170, "Barrier west", ["gets its car park"]),
      b("a", 280, 245, 170, "Barrier airport", ["gets its car park"], { tone: "new", tag: "one more line" }),
      b("p1", 540, 85, 150, "CarPark", ["cars = 12"]),
      b("p2", 540, 245, 150, "CarPark", ["cars = 0"], { tone: "new", tag: "one more line" }),
    ],
    links: [uses("m", "w"), uses("m", "a"), uses("w", "p1"), uses("a", "p2")],
    verdict: "How many there are is a decision of Main. Each test makes its own. Spring works the same way: a bean is one object, but no class knows that.",
  },
  cents: {
    title: "100.00 for dinner, among three",
    boxes: [
      b("d", 30, 150, 170, "100.0 / 3", ["33.333333333333336"], { kind: "double" }),
      b("a", 285, 65, 150, "Anna", ["pays 33.33"]),
      b("b", 285, 155, 150, "Ben", ["pays 33.33"]),
      b("c", 285, 245, 150, "Chloe", ["pays 33.33"]),
      b("s", 520, 150, 170, "Together", ["99.99"], { tone: "bad", tag: "a cent is missing" }),
    ],
    links: [uses("d", "a"), uses("d", "b"), uses("d", "c"), uses("a", "s"), uses("b", "s"), uses("c", "s")],
    verdict: "Nobody can pay a third of a cent. Rounding each share on its own loses a cent here, and adds one somewhere else.",
  },
  "cents-rest": {
    title: "10,000 cents, among three",
    boxes: [
      b("d", 30, 150, 170, "10000 / 3 = 3333", ["rest: 1 cent"], { kind: "long" }),
      b("a", 285, 65, 150, "Anna", ["pays 33.34"], { tone: "ok", tag: "+ 1 cent" }),
      b("b", 285, 155, 150, "Ben", ["pays 33.33"]),
      b("c", 285, 245, 150, "Chloe", ["pays 33.33"]),
      b("s", 520, 150, 170, "Together", ["100.00"], { tone: "ok", tag: "adds up" }),
    ],
    links: [uses("d", "a"), uses("d", "b"), uses("d", "c"), uses("a", "s"), uses("b", "s"), uses("c", "s")],
    verdict: "Whole cents, and the rest goes to the first ones, one cent each. The sum is right by design, not by luck.",
  },
  "debts-each": {
    title: "After the trip: everybody pays every share",
    boxes: [b("a", 285, 62, 150, "Anna", ["paid 300"]), b("b", 60, 230, 150, "Ben", ["paid 240"]), b("c", 510, 230, 150, "Chloe", ["paid 60"])],
    links: [uses("b", "a", "100"), uses("c", "a", "100"), uses("a", "b", "80"), uses("c", "b", "80"), uses("a", "c", "20"), uses("b", "c", "20")],
    verdict: "Six payments for three people. Anna pays Ben, and Ben pays Anna. Most of the money only goes round in a circle.",
  },
  "debts-net": {
    title: "One number per person: what they paid, minus what they used (200 each)",
    boxes: [b("a", 285, 62, 150, "Anna", ["300 − 200 = +100"], { tone: "ok", tag: "gets" }), b("b", 60, 230, 150, "Ben", ["240 − 200 = +40"], { tone: "ok", tag: "gets" }), b("c", 510, 230, 150, "Chloe", ["60 − 200 = −140"], { tag: "owes" })],
    links: [uses("c", "a", "100", "ok"), uses("c", "b", "40", "ok")],
    verdict: "Two payments. Whoever owes most pays whoever gets most, again and again. Each payment brings somebody to zero, so it’s at most people minus one.",
  },
  board: {
    title: "Tic-tac-toe: X plays the middle. Which lines can that complete?",
    boxes: [
      b("m", 30, 175, 170, "play(1, 1, 'X')", ["one move"]),
      b("r", 285, 62, 170, "rows[1]", ["1 → 2"]),
      b("c", 285, 137, 170, "cols[1]", ["0 → 1"]),
      b("d", 285, 212, 170, "diag", ["2 → 3"], { tone: "ok" }),
      b("a", 285, 287, 170, "anti", ["0 → 1"]),
      b("w", 530, 200, 160, "X wins", ["a counter is at n = 3"], { tone: "ok" }),
    ],
    links: [uses("m", "r"), uses("m", "c"), uses("m", "d", undefined, "ok"), uses("m", "a"), uses("d", "w", undefined, "ok")],
    verdict: "X counts +1, O counts −1. A move touches at most four counters, on a 3 × 3 board or a 1000 × 1000 one. No list of lines, no search.",
  },
  worked: {
    title: "The car park after 90 minutes",
    boxes: [
      b("m", 20, 95, 145, "Main", ["builds it, runs a demo"]),
      b("l", 225, 80, 160, "CarPark", ["enter(plate, type)", "leave(plate): fee"]),
      b("s", 225, 220, 160, "Spot", ["tryTake(), leave()", "one step each"], { tone: "ok" }),
      b("p", 455, 85, 110, "Pricing", ["fee(ticket)"], { kind: "interface" }),
      b("h", 594, 52, 110, "Hourly", ["tested"]),
      b("w", 594, 142, 110, "Weekend", ["the wish"], { tone: "new", tag: "new" }),
      b("t", 455, 215, 150, "Ticket", ["spot, type, from"], { kind: "record" }),
      b("x", 225, 306, 380, "Left out, and said so: payment, screen, database", [], { tone: "dim" }),
    ],
    links: [uses("m", "l"), uses("l", "s", "is it free?"), uses("l", "p"), uses("l", "t"), is("h", "p"), is("w", "p")],
    verdict: "Seven small types, one flow that runs, and one interface, where a wish was likely. That’s a good result, and there’s time left to talk about it.",
  },
} satisfies Record<string, Diagram>;

export type DiagramId = keyof typeof DIAGRAMS;
export const DIAGRAM_IDS = Object.keys(DIAGRAMS) as DiagramId[];

export class CardsScene extends CardsPlayer<DiagramId> {
  constructor(options?: EngineOptions) {
    super(DIAGRAMS, "park", options);
  }
}
