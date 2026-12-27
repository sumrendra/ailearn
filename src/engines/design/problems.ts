/**
 * The problems of the Design Lab: small Java designs from machine coding rounds, and the ways to change them.
 * A setting changes both the code on screen and what the test cases run, so the two always say the same.
 * The first option of every setting is how the design starts out. `scripts/check-design-java.mjs` compiles all of it.
 */
import { classes, dice, good, money, wrong, type Cfg, type DesignProblem, type JavaFile, type Outcome, type Setting, type Step } from "./kit.ts";

const S = {
  fee: { key: "fee", label: "Who knows the prices", options: [["ifs", "ifs in two classes"], ["copy", "ifs, corrected"], ["table", "one table"], ["strategy", "a Pricing interface"]] },
  money: { key: "money", label: "How it counts money", options: [["double", "double"], ["round", "double, rounded"], ["cents", "whole cents"], ["rest", "cents, rest handed out"]] },
  split: { key: "split", label: "Who knows how to split", options: [["ifs", "ifs in addExpense"], ["rule", "a SplitRule interface"]] },
  status: { key: "status", label: "The order’s state", options: [["flags", "three booleans"], ["setter", "an enum with a setter"], ["checked", "an enum with allowed steps"], ["objects", "one class per state"]] },
  rule: { key: "rule", label: "Where the rule lives", options: [["callers", "in the callers"], ["added", "in all callers"], ["helper", "in a helper class"], ["inside", "in the Wallet"]] },
  key: { key: "key", label: "The seat as a key", options: [["plain", "a plain class"], ["equals", "with equals()"], ["mutable", "equals and hashCode, with a setter"], ["record", "a record"]] },
  extras: { key: "extras", label: "How extras are added", options: [["sub", "a subclass for each mix"], ["all", "all the subclasses"], ["flags", "switches in the base class"], ["wrap", "wrappers around a sender"]] },
  tell: { key: "tell", label: "How others hear of an order", options: [["calls", "direct calls"], ["catch", "direct calls in try/catch"], ["list", "a list of listeners"], ["safe", "listeners, each on its own"]] },
  time: { key: "time", label: "Where the time comes from", options: [["now", "Instant.now() inside"], ["static", "a static clock for tests"], ["param", "passed in as a parameter"], ["clock", "a Clock in the constructor"]] },
  bank: { key: "bank", label: "Where the bank comes from", options: [["new", "new inside the class"], ["given", "passed in, as an interface"]] },
  win: { key: "win", label: "How it finds a winner", options: [["lines", "a list of lines"], ["added", "the list, completed"], ["scan", "through the last move"], ["count", "one counter per line"]] },
  park: { key: "park", label: "How a gate takes a spot", options: [["check", "look, then take"], ["volatile", "volatile field"], ["gate", "synchronized gate"], ["cas", "compareAndSet on the spot"], ["queue", "a queue of free spots"]] },
  settle: { key: "settle", label: "How debts are settled", options: [["each", "one payment per share"], ["pairs", "netted per pair"], ["drop", "netted, small ones dropped"], ["net", "one balance per person"]] },
  single: { key: "single", label: "How many car parks", options: [["static", "a Singleton"], ["enum", "an enum Singleton"], ["reset", "a Singleton with reset()"], ["plain", "made in Main, passed on"]] },
  first: { key: "first", label: "What you build first", options: [["classes", "every class"], ["server", "web server and database"], ["core", "one flow, end to end"]] },
  ask: { key: "ask", label: "Before you code", options: [["none", "start at once"], ["five", "ask for five minutes"]] },
} satisfies Record<string, Setting>;

/* ------------------------------------------------------------------ 1. prices in a car park */
const RATE = { BIKE: 10, CAR: 20, TRUCK: 50 } as const;
const table = `
class PriceTable {
  private final Map<Type, Long> perHour = Map.of(
      Type.BIKE, 10L, Type.CAR, 20L, Type.TRUCK, 50L);

  long fee(Ticket t) {
?    if (t.weekend()) return 100 * t.days();
    return perHour.get(t.type()) * t.hours();
  }
}`;
const fee: DesignProblem = {
  id: "fee",
  title: "Two prices for one truck",
  pattern: "Strategy · machine coding: car park",
  goal: "The display and the exit always agree, and a new tariff opens no old class.",
  hint: "Both classes know the prices, so they can disagree. And the wish isn’t a new number but a new rule. What could both of them ask?",
  win: "Both ask the same Pricing. The weekend tariff is one new class, and only Main knows that it exists. That’s the Strategy pattern: use it where a rule has several versions, not everywhere.",
  cases: "stays in the car park",
  settings: [S.fee],
  goals: [{ label: "The display and the exit agree in all 240 stays", types: ["drift"] }],
  wish: { text: "On weekends, everybody pays 100 a day instead", opens: 0 },
  fixes: {
    drift: { fix: "Keep the prices in one place that both classes ask", key: "fee" },
    wish: { fix: "Put the tariff behind an interface, so that a new one is a new class", key: "fee" },
  },
  hidden: `enum Type { BIKE, CAR, TRUCK }
record Ticket(Type type, long hours, boolean weekend) { long days() { return hours / 24 + 1; } }`,
  files(c, w) {
    if (c.fee === "ifs" || c.fee === "copy")
      return classes(
        w,
        `
class Display {
  long fee(Ticket t) {
?    if (t.weekend()) return 100 * t.days();
    if (t.type() == Type.BIKE) return 10 * t.hours();
    if (t.type() == Type.CAR) return 20 * t.hours();
    return ${c.fee === "ifs" ? 40 : 50} * t.hours();
  }
}`,
        `
class Exit {
  long fee(Ticket t) {
?    if (t.weekend()) return 100 * t.days();
    if (t.type() == Type.BIKE) return 10 * t.hours();
    if (t.type() == Type.CAR) return 20 * t.hours();
    return 50 * t.hours();
  }
}`,
      );
    const type = c.fee === "table" ? "PriceTable" : "Pricing";
    const user = (name: string) => `
class ${name} {
  private final ${type} prices;
  ${name}(${type} prices) { this.prices = prices; }

  long fee(Ticket t) { return prices.fee(t); }
}`;
    if (c.fee === "table") return classes(w, table, user("Display"), user("Exit"));
    return classes(
      w,
      `
interface Pricing {
  long fee(Ticket t);
}`,
      `
class HourlyPricing implements Pricing {
  private final Map<Type, Long> perHour = Map.of(
      Type.BIKE, 10L, Type.CAR, 20L, Type.TRUCK, 50L);

  public long fee(Ticket t) {
    return perHour.get(t.type()) * t.hours();
  }
}`,
      w &&
        `
class WeekendPricing implements Pricing {
  private final Pricing weekdays;
  WeekendPricing(Pricing weekdays) { this.weekdays = weekdays; }

  public long fee(Ticket t) {
    return t.weekend() ? 100 * t.days() : weekdays.fee(t);
  }
}`,
      user("Display"),
      user("Exit"),
      `
class Main {
  public static void main(String[] args) {
-    Pricing prices = new HourlyPricing();
?    Pricing prices = new WeekendPricing(new HourlyPricing());
    Display display = new Display(prices);
    Exit exit = new Exit(prices);
  }
}`,
    );
  },
  run(c, n) {
    const d = dice(n);
    const type = d.pick(["BIKE", "CAR", "CAR", "TRUCK"] as const);
    const hours = d.int(1, 9);
    const shown = (type === "TRUCK" && c.fee === "ifs" ? 40 : RATE[type]) * hours;
    const paid = RATE[type] * hours;
    const steps: Step[] = [
      { who: "Ticket", what: `A ${type.toLowerCase()}, parked for ${hours} ${hours === 1 ? "hour" : "hours"}` },
      { who: "Display", what: `Shows ${shown}` },
      { who: "Exit", what: `Charges ${paid}`, tone: shown === paid ? undefined : "bad" },
    ];
    return shown === paid ? good(steps) : wrong("drift", `The display promises ${shown}, the exit charges ${paid}. Somebody raised the truck price in one class and didn’t know about the other.`, steps);
  },
};

/* ------------------------------------------------------------------ 2. splitting a bill */
const shares = (how: string, cents: number, n: number): number[] => {
  if (how === "double" || how === "round") return Array.from({ length: n }, () => Math.round(cents / n));
  const each = Math.floor(cents / n);
  return Array.from({ length: n }, (_, i) => each + (how === "rest" && i < cents % n ? 1 : 0));
};
const split: DesignProblem = {
  id: "split",
  title: "The missing cent",
  pattern: "Money and Strategy · machine coding: Splitwise",
  goal: "The shares add up to the bill, and a new way to split opens no old class.",
  hint: "Divide 100.00 by three and write down what each one really pays. Then ask who should know about percentages.",
  win: "Count in whole cents, and hand out the rest: the first ones pay one cent more. Money is never a double. And each way to split is a class of its own behind SplitRule, so percentages are one new class.",
  cases: "bills to split",
  settings: [S.money, S.split],
  goals: [{ label: "The shares add up to the bill, every time", types: ["cent"] }],
  wish: { text: "Split by percentages, such as 50 / 30 / 20", opens: 0 },
  fixes: {
    cent: { fix: "Count in whole cents, and hand out what is left over", key: "money" },
    wish: { fix: "Put the way to split behind an interface", key: "split" },
  },
  files(c, w) {
    const m = c.money;
    const real = m === "double" || m === "round";
    const T = real ? "double" : "long";
    const body = (pad: string) =>
      (m === "double"
        ? [`for (int i = 0; i < n; i++) shares.add(total / n);`]
        : m === "round"
          ? [`double each = Math.round(total * 100 / n) / 100.0;`, `for (int i = 0; i < n; i++) shares.add(each);`]
          : m === "cents"
            ? [`for (int i = 0; i < n; i++) shares.add(cents / n);`]
            : [`long rest = cents % n;`, `for (int i = 0; i < n; i++) shares.add(cents / n + (i < rest ? 1 : 0));`]
      )
        .map((l) => pad + l)
        .join("\n");
    const v = real ? "total" : "cents";
    const list = `List<${real ? "Double" : "Long"}>`;
    // by percentages: the rest goes to the first one, or is lost in the versions that lose cents anyway
    const percent = (pad: string, q = "") =>
      (real ? [`for (int p : percent) shares.add(total * p / 100);`] : m === "cents" ? [`for (int p : percent) shares.add(cents * p / 100);`] : [`long left = cents;`, `for (int p : percent) { shares.add(cents * p / 100); left -= cents * p / 100; }`, `shares.set(0, shares.get(0) + left);`]).map((l) => q + pad + l).join("\n");
    if (c.split === "ifs")
      return classes(
        w,
        `
class Expenses {
-  ${list} split(${T} ${v}, int n) {
?  ${list} split(${T} ${v}, int n, int[] percent) {
    ${list} shares = new ArrayList<>();
?    if (percent != null) {
${percent("      ", "?")}
?      return shares;
?    }
${body("    ")}
    return shares;
  }
}`,
      );
    return classes(
      w,
      `
interface SplitRule {
  ${list} split(${T} ${v});
}`,
      `
class EqualSplit implements SplitRule {
  private final int n;
  EqualSplit(int n) { this.n = n; }

  public ${list} split(${T} ${v}) {
    ${list} shares = new ArrayList<>();
${body("    ")}
    return shares;
  }
}`,
      w &&
        `
class PercentSplit implements SplitRule {
  private final int[] percent;
  PercentSplit(int... percent) { this.percent = percent; }

  public ${list} split(${T} ${v}) {
    ${list} shares = new ArrayList<>();
${percent("    ")}
    return shares;
  }
}`,
      `
class Expenses {
  ${list} split(${T} ${v}, SplitRule rule) {
    return rule.split(${v});
  }
}`,
    );
  },
  run(c, n) {
    const d = dice(n);
    const people = d.int(2, 7);
    const cents = n === 1 ? 10000 : d.int(100, 9000) * (d.chance(0.4) ? 10 : 1);
    const p = n === 1 ? 3 : people;
    const s = shares(c.money, cents, p);
    const sum = s.reduce((a, x) => a + x, 0);
    const raw = c.money === "double" ? `Computes ${cents / 100 / p} for each, and each one pays ${money(s[0])}` : `Shares: ${s.map(money).join(", ")}`;
    const steps: Step[] = [
      { who: "Bill", what: `${money(cents)}, among ${p} people` },
      { who: "Expenses", what: raw },
      { who: "Sum", what: `They pay ${money(sum)} together`, tone: sum === cents ? undefined : "bad" },
    ];
    const off = Math.abs(cents - sum);
    return sum === cents ? good(steps) : wrong("cent", `${money(cents)} among ${p}: together they pay ${money(sum)}. ${off} ${off === 1 ? "cent is" : "cents are"} ${sum < cents ? "missing" : "too many"}, and the books never close.`, steps);
  },
};

/* ------------------------------------------------------------------ 3. the states of an order */
type OrderState = "NEW" | "PAID" | "SHIPPED" | "CANCELLED";
const STEPS_OK: Record<OrderState, readonly OrderState[]> = { NEW: ["PAID", "CANCELLED"], PAID: ["SHIPPED", "CANCELLED"], SHIPPED: [], CANCELLED: [] };
const status: DesignProblem = {
  id: "status",
  title: "Shipped and cancelled at once",
  pattern: "State · machine coding: order, vending machine",
  goal: "No order ever ends up in a state that can’t exist.",
  hint: "Three booleans have eight combinations. How many of them make sense? Then ask who decides which step may follow which.",
  win: "One state at a time, and one place that knows which step may follow. For five states a table in the enum is enough. One class per state pays off when each state also behaves differently, as in a vending machine.",
  cases: "orders, each with a few calls in random order",
  settings: [S.status],
  goals: [
    { label: "Nothing is shipped without being paid", types: ["unpaid"] },
    { label: "Nothing is shipped and cancelled at once", types: ["both"] },
  ],
  wish: { text: "A shipped order can be returned" },
  fixes: {
    unpaid: { fix: "Keep one state, and check which step may follow it", key: "status" },
    both: { fix: "Keep one state, and check which step may follow it", key: "status" },
  },
  files(c, w) {
    if (c.status === "flags")
      return classes(
        w,
        `
class Order {
  boolean paid, shipped, cancelled;
?  boolean returned;

  void pay() { paid = true; }
  void ship() { if (paid) shipped = true; }
  void cancel() { cancelled = true; }
?  void giveBack() { if (shipped) returned = true; }
}`,
      );
    if (c.status === "setter")
      return classes(
        w,
        `
enum Status {
-  NEW, PAID, SHIPPED, CANCELLED
?  NEW, PAID, SHIPPED, CANCELLED, RETURNED
}`,
        `
class Order {
  private Status status = Status.NEW;

  void setStatus(Status next) { status = next; }

  void pay() { setStatus(Status.PAID); }
  void ship() { setStatus(Status.SHIPPED); }
  void cancel() { setStatus(Status.CANCELLED); }
?  void giveBack() { setStatus(Status.RETURNED); }
}`,
      );
    if (c.status === "checked")
      return classes(
        w,
        `
enum Status {
-  NEW, PAID, SHIPPED, CANCELLED;
?  NEW, PAID, SHIPPED, CANCELLED, RETURNED;

  Set<Status> next() {
    return switch (this) {
      case NEW -> Set.of(PAID, CANCELLED);
      case PAID -> Set.of(SHIPPED, CANCELLED);
-      case SHIPPED, CANCELLED -> Set.of();
?      case SHIPPED -> Set.of(RETURNED);
?      case CANCELLED, RETURNED -> Set.of();
    };
  }
}`,
        `
class Order {
  private Status status = Status.NEW;

  private void go(Status next) {
    if (!status.next().contains(next))
      throw new IllegalStateException(status + " to " + next);
    status = next;
  }

  void pay() { go(Status.PAID); }
  void ship() { go(Status.SHIPPED); }
  void cancel() { go(Status.CANCELLED); }
?  void giveBack() { go(Status.RETURNED); }
}`,
      );
    return classes(
      w,
      `
interface State {
  default State pay() { throw new IllegalStateException("pay"); }
  default State ship() { throw new IllegalStateException("ship"); }
  default State cancel() { throw new IllegalStateException("cancel"); }
?  default State giveBack() { throw new IllegalStateException("giveBack"); }
}`,
      `
class New implements State {
  public State pay() { return new Paid(); }
  public State cancel() { return new Cancelled(); }
}`,
      `
class Paid implements State {
  public State ship() { return new Shipped(); }
  public State cancel() { return new Cancelled(); }
}`,
      w
        ? `
class Shipped implements State {
  public State giveBack() { return new Returned(); }
}`
        : `
class Shipped implements State { }`,
      `
class Cancelled implements State { }`,
      w &&
        `
class Returned implements State { }`,
      `
class Order {
  private State state = new New();

  void pay() { state = state.pay(); }
  void ship() { state = state.ship(); }
  void cancel() { state = state.cancel(); }
?  void giveBack() { state = state.giveBack(); }
}`,
    );
  },
  run(c, n) {
    const d = dice(n);
    const calls = Array.from({ length: d.int(2, 4) }, () => d.pick(["pay", "pay", "ship", "ship", "cancel"] as const));
    const steps: Step[] = [{ who: "Order", what: "New" }];
    const to = { pay: "PAID", ship: "SHIPPED", cancel: "CANCELLED" } as const;
    let paid = false;
    let shipped = false;
    let cancelled = false;
    let now: OrderState = "NEW";
    let bad: Outcome["bad"] = null;
    for (const call of calls) {
      if (c.status === "flags") {
        if (call === "ship" && !paid) {
          steps.push({ who: `${call}()`, what: "Not paid yet, so nothing happens" });
          continue;
        }
        if (call === "pay") paid = true;
        if (call === "ship") shipped = true;
        if (call === "cancel") cancelled = true;
      } else if (c.status === "setter" || STEPS_OK[now].includes(to[call])) {
        if (call === "pay") paid = true;
        if (call === "ship") shipped = true;
        if (call === "cancel") cancelled = true;
        now = to[call];
      } else {
        steps.push({ who: `${call}()`, what: `Refused: ${now} can’t become ${to[call]}`, tone: "fix" });
        continue;
      }
      if (!bad && shipped && !paid) bad = { type: "unpaid", text: "The parcel is on its way and nobody paid. The setter takes any state, whatever came before." };
      if (!bad && shipped && cancelled)
        bad = { type: "both", text: c.status === "flags" ? "shipped and cancelled are both true. The customer gets the money back, and the parcel." : "The order was shipped and also cancelled. An enum alone doesn’t say which step may follow which." };
      const flags = [paid && "paid", shipped && "shipped", cancelled && "cancelled"].filter(Boolean).join(", ");
      steps.push({ who: `${call}()`, what: c.status === "flags" ? `True now: ${flags}` : `The state is now ${now}`, tone: bad ? "bad" : undefined });
      if (bad) break;
    }
    return { bad, steps };
  },
};

/* ------------------------------------------------------------------ 4. where a rule lives */
const CALLERS = ["Checkout", "Transfer", "FeeJob"] as const;
const METHOD = { Checkout: "pay", Transfer: "send", FeeJob: "charge" } as const;
const rule: DesignProblem = {
  id: "rule",
  title: "The wallet below zero",
  pattern: "Encapsulation · “who owns this rule?”",
  goal: "No wallet goes below zero, and a new rule opens only one class.",
  hint: "Three classes change the balance, and each has to remember the rule. What if they couldn’t change it themselves?",
  win: "The Wallet has the balance, so it also has the rule. Nobody can forget a check that sits in the only door. No setter, no way around it.",
  cases: "withdrawals from three places",
  settings: [S.rule],
  goals: [{ label: "No wallet goes below zero", types: ["below"] }],
  wish: { text: "A wallet can be frozen, and then nobody can take money out", opens: 1 },
  fixes: {
    below: { fix: "Move the check into the class that has the balance", key: "rule" },
    wish: { fix: "Let the Wallet guard its own balance", key: "rule" },
  },
  files(c, w) {
    const inside = c.rule === "inside";
    const wallet = inside
      ? `
class Wallet {
  private long balance;
?  private boolean frozen;

  void withdraw(long amount) {
?    if (frozen) throw new IllegalStateException("frozen");
    if (balance < amount) throw new IllegalStateException("too little");
    balance -= amount;
  }
}`
      : `
class Wallet {
  private long balance;
  long getBalance() { return balance; }
  void setBalance(long b) { balance = b; }
?  private boolean frozen;
?  boolean isFrozen() { return frozen; }
}`;
    const helper = `
class WalletRules {
  static void check(Wallet w, long amount) {
?    if (w.isFrozen()) throw new IllegalStateException("frozen");
    if (w.getBalance() < amount) throw new IllegalStateException("too little");
  }
}`;
    const caller = (name: (typeof CALLERS)[number]) => {
      if (inside)
        return `
class ${name} {
  void ${METHOD[name]}(Wallet w, long amount) {
    w.withdraw(amount);
  }
}`;
      if (c.rule === "helper")
        return `
class ${name} {
  void ${METHOD[name]}(Wallet w, long amount) {
    WalletRules.check(w, amount);
    w.setBalance(w.getBalance() - amount);
  }
}`;
      const checks = name !== "FeeJob" || c.rule === "added";
      return `
class ${name} {
  void ${METHOD[name]}(Wallet w, long amount) {
?    if (w.isFrozen()) throw new IllegalStateException("frozen");
${checks ? `    if (w.getBalance() < amount) throw new IllegalStateException("too little");\n` : ""}    w.setBalance(w.getBalance() - amount);
  }
}`;
    };
    return classes(w, wallet, c.rule === "helper" && helper, ...CALLERS.map(caller));
  },
  run(c, n) {
    const d = dice(n);
    const who = d.pick(CALLERS);
    const balance = d.int(0, 30) * 10;
    const amount = who === "FeeJob" ? 90 : d.int(5, 40) * 10;
    const steps: Step[] = [
      { who: "Wallet", what: `Has ${balance}` },
      { who, what: `Wants to take ${amount}` },
    ];
    if (balance >= amount) return good([...steps, { who: "Wallet", what: `Now has ${balance - amount}` }]);
    if (c.rule === "callers" && who === "FeeJob")
      return wrong("below", `FeeJob takes ${amount} from a wallet with ${balance}, and leaves ${balance - amount}. The check is in the two other classes, and whoever wrote this one didn’t know.`, [...steps, { who: "Wallet", what: `Now has ${balance - amount}`, tone: "bad" }]);
    return good([...steps, { who: c.rule === "inside" ? "Wallet" : c.rule === "helper" ? "WalletRules" : who, what: "Refuses: too little", tone: "fix" }]);
  },
};

/* ------------------------------------------------------------------ 5. an object as a key */
const key: DesignProblem = {
  id: "key",
  title: "Seat 12A, twice in one set",
  pattern: "equals and hashCode · machine coding: ticket booking",
  goal: "A seat that is taken is found again, whoever asks.",
  hint: "Two objects say row 12, seat A. When does a HashSet think they are the same? And what if one of them changes later?",
  win: "A record compares its values, gets equals and hashCode from the compiler, and can’t change. That’s what you want for a key: a seat, a position on the board, an amount with its currency.",
  cases: "requests for a seat that is taken already",
  settings: [S.key],
  goals: [{ label: "Nobody gets a seat that is taken", types: ["same", "moved"] }],
  wish: { text: "Seats also have a floor, for buses with two of them" },
  fixes: {
    same: { fix: "Compare seats by their values: equals() and hashCode() together, or a record", key: "key" },
    moved: { fix: "Use something as a key that can’t change", key: "key" },
  },
  files(c, w) {
    const eq = `  @Override public boolean equals(Object o) {
-    return o instanceof Seat s && s.row == row && s.letter == letter;
?    return o instanceof Seat s && s.row == row && s.letter == letter && s.floor == floor;
  }`;
    const hash = `-  @Override public int hashCode() { return Objects.hash(row, letter); }
?  @Override public int hashCode() { return Objects.hash(row, letter, floor); }`;
    const ctor = `-  Seat(int row, char letter) {
?  Seat(int row, char letter, int floor) {
    this.row = row; this.letter = letter;
?    this.floor = floor;
  }`;
    const seat =
      c.key === "record"
        ? `
-record Seat(int row, char letter) { }
?record Seat(int row, char letter, int floor) { }`
        : `
class Seat {
${c.key === "mutable" ? "  private int row;\n  private char letter;" : "  private final int row;\n  private final char letter;"}
?  private final int floor;
${ctor}
${c.key === "plain" ? "" : `\n${eq}`}${c.key === "mutable" ? `\n${hash}\n\n  void setLetter(char letter) { this.letter = letter; }` : ""}
}`;
    return classes(
      w,
      seat.replace(/\n\n}/, "\n}"),
      `
class Bookings {
  private final Set<Seat> taken = new HashSet<>();

  boolean book(Seat s) {
    return taken.add(s);      // false: somebody has it
  }
${
  c.key === "mutable"
    ? `
  void move(Seat s, char letter) {
    s.setLetter(letter);      // the set doesn’t notice
  }
`
    : ""
}}`,
    );
  },
  run(c, n) {
    const d = dice(n);
    const seat = `${d.int(1, 30)}${d.pick(["A", "B", "C", "D"])}`;
    const moved = d.chance(0.3);
    const to = `${parseInt(seat)}${d.pick(["E", "F"])}`;
    const steps: Step[] = [{ who: "Anna", what: `Books ${seat}: new Seat(…) goes into the set` }];
    if (moved) steps.push({ who: "Anna", what: c.key === "mutable" ? `Moves to ${to}: setLetter() on the same object` : `Moves to ${to}: gives ${seat} back, books ${to}` });
    const ask = moved ? to : seat;
    steps.push({ who: "Ben", what: `Asks for ${ask}, with a Seat object of his own` });
    if (c.key === "plain") return wrong("same", `Ben gets ${ask}, too. Without equals(), two Seat objects are only the same if they’re one object, and Ben’s is another.`, [...steps, { who: "HashSet", what: "Never saw this object, so it adds it", tone: "bad" }]);
    if (c.key === "equals") return wrong("same", `Ben gets ${ask}, too. A HashSet looks at hashCode() first, and that still differs from object to object. It never gets as far as equals().`, [...steps, { who: "HashSet", what: "Another hash, so it looks in another place and finds nothing", tone: "bad" }]);
    if (c.key === "mutable" && moved)
      return wrong("moved", `Anna changed her seat to ${ask}, but the set still keeps it in the place for ${seat}. Ben asks for ${ask}, and the set finds nothing.`, [...steps, { who: "HashSet", what: `Looks where ${ask} belongs. Anna’s seat is where ${seat} belongs`, tone: "bad" }]);
    return good([...steps, { who: "HashSet", what: "Finds an equal seat, and says no", tone: "fix" }]);
  },
};

/* ------------------------------------------------------------------ 6. extras without a class for each mix */
const MIX = [["", "plain"], ["Retry", "with retry"], ["Log", "with a log"], ["LogRetry", "with retry and a log"]] as const;
const extras: DesignProblem = {
  id: "extras",
  title: "A class for every mix",
  pattern: "Decorator, composition over inheritance",
  goal: "Every message goes out as ordered, and a new extra is one new class.",
  hint: "Two channels and two extras are eight classes. A third extra makes it sixteen. Can an extra be something you put around a sender?",
  win: "Each extra wraps a sender and is a sender itself, so any mix is a line in Main. That’s the Decorator pattern, and the reason behind “composition over inheritance”: you add things up instead of multiplying them.",
  cases: "messages, each with the extras it needs",
  settings: [S.extras],
  goals: [{ label: "Every message gets the extras it needs", types: ["mix"] }],
  wish: { text: "Some messages must not go out at night", opens: 0, adds: 1 },
  fixes: {
    mix: { fix: "Make extras something you can combine", key: "extras" },
    wish: { fix: "Wrap a sender in another one, one class per extra", key: "extras" },
  },
  hidden: `class Net { static void mail(String m) { } static void sms(String m) { } }
class Log { static void write(String m) { } }
class Night { static boolean now() { return false; } }`,
  files(c, w) {
    const base = `
interface Sender {
  void send(String msg);
}`;
    const plain = (ch: string, call: string) => `
class ${ch}Sender implements Sender {
  public void send(String msg) { Net.${call}(msg); }
}`;
    if (c.extras === "wrap")
      return classes(
        w,
        base,
        plain("Mail", "mail"),
        plain("Sms", "sms"),
        `
class Retry implements Sender {
  private final Sender next;
  Retry(Sender next) { this.next = next; }

  public void send(String msg) {
    try { next.send(msg); } catch (RuntimeException e) { next.send(msg); }
  }
}`,
        `
class Logged implements Sender {
  private final Sender next;
  Logged(Sender next) { this.next = next; }

  public void send(String msg) { Log.write(msg); next.send(msg); }
}`,
        w &&
          `
class NotAtNight implements Sender {
  private final Sender next;
  NotAtNight(Sender next) { this.next = next; }

  public void send(String msg) { if (!Night.now()) next.send(msg); }
}`,
        `
class Main {
  public static void main(String[] args) {
    Sender receipts = new Logged(new Retry(new MailSender()));
    Sender codes = new Retry(new SmsSender());
?    Sender offers = new NotAtNight(new MailSender());
  }
}`,
      );
    if (c.extras === "flags")
      return classes(
        w,
        `
abstract class Sender {
  boolean retry, log;
?  boolean notAtNight;

  void send(String msg) {
?    if (notAtNight && Night.now()) return;
    if (log) Log.write(msg);
    try {
      deliver(msg);
    } catch (RuntimeException e) {
      if (!retry) throw e;
      deliver(msg);
    }
  }
  abstract void deliver(String msg);
}`,
        `
class MailSender extends Sender {
  void deliver(String msg) { Net.mail(msg); }
}`,
        `
class SmsSender extends Sender {
  void deliver(String msg) { Net.sms(msg); }
}`,
      );
    // one subclass per mix
    const sub = (ch: string, call: string, mix: string, night: boolean) => {
      if (!mix && !night) return plain(ch, call);
      const parent = night ? `${mix}${ch}Sender` : mix === "LogRetry" ? `Retry${ch}Sender` : `${ch}Sender`;
      const body = night ? "if (!Night.now()) super.send(msg);" : mix === "Retry" ? "try { super.send(msg); }\n    catch (RuntimeException e) { super.send(msg); }" : "Log.write(msg); super.send(msg);";
      return `
class ${night ? "Night" : ""}${mix}${ch}Sender extends ${parent} {
  @Override public void send(String msg) {
    ${body}
  }
}`;
    };
    const has = (ch: string, mix: string) => c.extras === "all" || !(ch === "Sms" && (mix === "LogRetry" || mix === "Log"));
    const list = (["Mail", "Sms"] as const).flatMap((ch) => MIX.filter(([m]) => has(ch, m)).map(([m]) => [ch, m] as const));
    return classes(w, base, ...list.map(([ch, m]) => sub(ch, ch.toLowerCase(), m, false)), ...(w ? list.map(([ch, m]) => sub(ch, ch.toLowerCase(), m, true)) : []));
  },
  run(c, n) {
    const d = dice(n);
    const ch = d.pick(["Mail", "Sms"] as const);
    const [mix, words] = d.pick(MIX);
    const missing = c.extras === "sub" && ch === "Sms" && (mix === "Log" || mix === "LogRetry");
    const steps: Step[] = [{ who: "Message", what: `By ${ch === "Sms" ? "SMS" : "mail"}, ${words}` }];
    if (missing) return wrong("mix", `An SMS ${words}: nobody wrote that class, so the message goes out through ${mix === "Log" ? "SmsSender" : "RetrySmsSender"}, without a log.`, [...steps, { who: "Sender", what: `There is no ${mix}SmsSender, so the closest one is used`, tone: "bad" }]);
    const how = c.extras === "wrap" ? [mix.includes("Log") && "new Logged(", mix.includes("Retry") && "new Retry(", `new ${ch}Sender()`].filter(Boolean).join("") + ")".repeat((mix.match(/Log|Retry/g) ?? []).length) : c.extras === "flags" ? `${ch}Sender${mix ? `, with ${[mix.includes("Log") && "log", mix.includes("Retry") && "retry"].filter(Boolean).join(" and ")} = true` : ""}` : `${mix}${ch}Sender`;
    return good([...steps, { who: "Sender", what: how }]);
  },
};

/* ------------------------------------------------------------------ 7. telling others about an order */
const tell: DesignProblem = {
  id: "tell",
  title: "No mail server, no orders",
  pattern: "Observer · “and then also notify …”",
  goal: "A broken mail server costs no order, everybody else still hears about it, and a new listener opens no old class.",
  hint: "Taking the order must work. The mail is nice to have. Does OrderService need to know who else is interested?",
  win: "What must succeed stays a direct call: the stock. Everyone else is a listener, and one that fails doesn’t hurt the others. Know the limit too: if the server dies in between, these events are gone. When that matters, write them to an outbox table and send them with Kafka.",
  cases: "orders, with the mail server away now and then",
  settings: [S.tell],
  goals: [
    { label: "No order fails because of a mail", types: ["order"] },
    { label: "The loyalty points always arrive", types: ["points"] },
  ],
  wish: { text: "The fraud team wants to hear about every order, too", opens: 0 },
  fixes: {
    order: { fix: "Don’t let a listener’s error reach the order", key: "tell" },
    points: { fix: "Catch the error of each listener on its own", key: "tell" },
    wish: { fix: "Let OrderService tell a list of listeners, without knowing them", key: "tell" },
  },
  hidden: `record Placed(String id) { }
class Stock { void reserve(Placed o) { } }`,
  files(c, w) {
    const direct = c.tell === "calls" || c.tell === "catch";
    const call = (x: string) => (c.tell === "catch" ? `    try { ${x} } catch (RuntimeException e) { log(e); }` : `    ${x}`);
    if (direct)
      return classes(
        w,
        `
class OrderService {
  private final Stock stock = new Stock();
  private final Mailer mailer = new Mailer();
  private final Loyalty loyalty = new Loyalty();
?  private final FraudCheck fraud = new FraudCheck();

  void place(Placed order) {
    stock.reserve(order);
${call("mailer.sendReceipt(order);")}
${call("loyalty.addPoints(order);")}
?${call("fraud.look(order);")}
  }${c.tell === "catch" ? `\n\n  private void log(Exception e) { System.err.println(e); }` : ""}
}`,
        `
class Mailer {
  void sendReceipt(Placed order) { /* talks to the mail server */ }
}`,
        `
class Loyalty {
  void addPoints(Placed order) { /* … */ }
}`,
        w &&
          `
class FraudCheck {
  void look(Placed order) { /* … */ }
}`,
      );
    return classes(
      w,
      `
interface OrderListener {
  void placed(Placed order);
}`,
      `
class OrderService {
  private final Stock stock = new Stock();
  private final List<OrderListener> listeners;
  OrderService(List<OrderListener> listeners) { this.listeners = listeners; }

  void place(Placed order) {
    stock.reserve(order);          // must work, so it stays a call
${
  c.tell === "safe"
    ? `    for (OrderListener l : listeners) {
      try { l.placed(order); } catch (RuntimeException e) { log(e); }
    }
  }

  private void log(Exception e) { System.err.println(e); }`
    : `    for (OrderListener l : listeners) l.placed(order);
  }`
}
}`,
      `
class Mailer implements OrderListener {
  public void placed(Placed order) { /* talks to the mail server */ }
}`,
      `
class Loyalty implements OrderListener {
  public void placed(Placed order) { /* … */ }
}`,
      w &&
        `
class FraudCheck implements OrderListener {
  public void placed(Placed order) { /* … */ }
}`,
      `
class Main {
  public static void main(String[] args) {
-    var service = new OrderService(List.of(new Mailer(), new Loyalty()));
?    var service = new OrderService(List.of(new Mailer(), new Loyalty(), new FraudCheck()));
  }
}`,
    );
  },
  run(c, n) {
    const d = dice(n);
    const down = d.chance(0.15);
    const steps: Step[] = [
      { who: "OrderService", what: "Reserves the stock" },
      { who: "Mailer", what: down ? "The mail server doesn’t answer: exception" : "Sends the receipt", tone: down ? "bad" : undefined },
    ];
    if (!down) return good([...steps, { who: "Loyalty", what: "Adds the points" }]);
    if (c.tell === "calls") return wrong("order", "The mail server is away for a moment, the exception goes up through place(), and the customer reads “order failed”. The stock stays reserved.", [...steps, { who: "OrderService", what: "The order fails, because of a mail", tone: "bad" }]);
    if (c.tell === "list") return wrong("order", "A loop over listeners passes the exception on just the same: the order fails, and the listeners after the mail never hear of it.", [...steps, { who: "OrderService", what: "The loop ends here, and the order fails", tone: "bad" }]);
    return good([...steps, { who: "OrderService", what: "Writes the error to the log, and goes on", tone: "fix" }, { who: "Loyalty", what: "Adds the points" }]);
  },
};

/* ------------------------------------------------------------------ 8. time and a bank you can test with */
const clock: DesignProblem = {
  id: "clock",
  title: "The test that fails at night",
  pattern: "Dependency injection · “how would you test this?”",
  goal: "The tests give the same result at any hour, and never call the real bank.",
  hint: "The class picks its own time and its own bank. What if somebody handed them to it?",
  win: "Time and the bank come from outside, so a test can bring its own: a fixed clock and a bank that only notes what it’s asked. In Spring you’d get both as beans. Passing in “now” as a parameter is just as good.",
  cases: "runs of the same two tests, at random times",
  settings: [S.time, S.bank],
  goals: [
    { label: "The same result at any hour", types: ["hour", "shared"] },
    { label: "No test calls the real bank", types: ["bank"] },
  ],
  wish: { text: "Gold customers can cancel up to one hour before" },
  fixes: {
    hour: { fix: "Hand the time in from outside", key: "time" },
    shared: { fix: "Give each object its own clock instead of one for all", key: "time" },
    bank: { fix: "Hand the bank in from outside, as an interface", key: "bank" },
  },
  hidden: `record Booking(Instant start, long paid, boolean gold) { }`,
  files(c, w) {
    const now = { now: "Instant.now()", static: "Time.now()", param: "now", clock: "clock.instant()" }[c.time]!;
    const given = c.bank === "given";
    const params = [c.time === "clock" && "Clock clock", given && "Bank bank"].filter(Boolean).join(", ");
    const sets = [c.time === "clock" && "this.clock = clock;", given && "this.bank = bank;"].filter(Boolean).join(" ");
    return classes(
      w,
      c.time === "static" &&
        `
class Time {
  static Instant fixed;            // tests set this
  static Instant now() { return fixed != null ? fixed : Instant.now(); }
}`,
      given &&
        `
interface Bank {
  void refund(long amount);
}`,
      `
class CancelDesk {
${c.time === "clock" ? "  private final Clock clock;\n" : ""}  private final ${given ? "Bank bank" : "RealBank bank = new RealBank()"};
${params ? `  CancelDesk(${params}) { ${sets} }\n` : ""}
  /** Free until 24 hours before the start. */
  boolean cancel(Booking b${c.time === "param" ? ", Instant now" : ""}) {
-    Instant last = b.start().minus(24, ChronoUnit.HOURS);
?    Instant last = b.start().minus(b.gold() ? 1 : 24, ChronoUnit.HOURS);
    if (${now}.isAfter(last)) return false;
    bank.refund(b.paid());
    return true;
  }
}`,
      `
class RealBank${given ? " implements Bank" : ""} {
  public void refund(long amount) { /* a real transfer */ }
}`,
      `
class CancelDeskTest {
  void refundsTheDayBefore() {
    var monday = Instant.parse("2027-01-11T20:00:00Z");
    var booking = new Booking(monday, 500, false);
${c.time === "static" ? `    Time.fixed = monday.minus(26, ChronoUnit.HOURS);\n` : ""}${given ? "    var asked = new ArrayList<Long>();\n" : ""}${c.time === "clock" ? "    var clock = Clock.fixed(monday.minus(26, ChronoUnit.HOURS), ZoneOffset.UTC);\n" : ""}    var desk = new CancelDesk(${[c.time === "clock" && "clock", given && "asked::add"].filter(Boolean).join(", ")});
    boolean ok = desk.cancel(booking${c.time === "param" ? ", monday.minus(26, ChronoUnit.HOURS)" : ""});
    if (!ok) throw new AssertionError();
  }
}`,
    );
  },
  run(c, n) {
    const d = dice(n);
    // the runs are spread over the weekend before the booking: later than Sunday 20:00 is too late
    const h = d.int(0, 47);
    const at = `${h < 24 ? "Sunday" : "Monday"} ${String(h % 24).padStart(2, "0")}:${String(d.int(0, 59)).padStart(2, "0")}`;
    const steps: Step[] = [{ who: "Build server", what: `Runs the tests on ${at}` }];
    if (c.time === "now" && h >= 20) return wrong("hour", `It’s ${at}, less than 24 hours before the start on Monday at 20:00, so the test fails. On Sunday morning the same code passed.`, [...steps, { who: "CancelDesk", what: "Instant.now() says: too late", tone: "bad" }]);
    if (c.time === "static" && d.chance(0.25)) return wrong("shared", "Two tests run at the same moment and share one static field. The other one has just set another time.", [...steps, { who: "Another test", what: "Sets Time.fixed to 2 hours before the start" }, { who: "CancelDesk", what: "Reads the time of the other test: too late", tone: "bad" }]);
    steps.push({ who: "CancelDesk", what: c.time === "now" ? "Early enough, by luck" : "26 hours before the start, as the test says" });
    if (c.bank === "new") return wrong("bank", "The class makes its own RealBank, so the test sends a refund to the real bank.", [...steps, { who: "RealBank", what: "Refunds 500, for real", tone: "bad" }]);
    return good([...steps, { who: "Bank", what: "A stand-in that only notes: refund 500", tone: "fix" }]);
  },
};

/* ------------------------------------------------------------------ 9. who won? */
const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]] as const;
const win: DesignProblem = {
  id: "win",
  title: "The diagonal nobody checks",
  pattern: "Board games · tic-tac-toe on any size",
  goal: "Every winner is found, and a bigger board opens no old class.",
  hint: "A list of lines is right for one size only. Which lines can a move complete at all?",
  win: "Only four lines can change with a move: its row, its column and the two diagonals. Look at those, or keep a counter for each, and the size is just a number. With counters a move takes the same time on any board, which is the follow-up they like.",
  cases: "random games of tic-tac-toe",
  settings: [S.win],
  goals: [{ label: "Every winner is found", types: ["missed"] }],
  wish: { text: "Boards of 5 × 5, and any other size", opens: 0 },
  fixes: {
    missed: { fix: "Look at the lines through the last move instead of a list", key: "win" },
    wish: { fix: "Make the size a number, and compute the lines", key: "win" },
  },
  files(c, w) {
    if (c.win === "lines" || c.win === "added")
      return classes(
        w,
        `
class Board {
-  private final char[] cells = new char[9];
-  private static final int[][] LINES = {
-    {0, 1, 2}, {3, 4, 5}, {6, 7, 8},      // rows
-    {0, 3, 6}, {1, 4, 7}, {2, 5, 8},      // columns
-    {0, 4, 8}${c.win === "added" ? ", {2, 4, 6}" : ""}${c.win === "added" ? "             // diagonals" : "                        // diagonals"}
-  };
?  private final char[] cells;
?  private final int[][] lines;            // computed for the size
?  Board(int n) { cells = new char[n * n]; lines = Lines.of(n); }

  boolean play(int cell, char player) {
    cells[cell] = player;
-    for (int[] l : LINES)
-      if (cells[l[0]] == player && cells[l[1]] == player && cells[l[2]] == player) return true;
?    for (int[] l : lines)
?      if (Arrays.stream(l).allMatch(i -> cells[i] == player)) return true;
    return false;
  }
}`,
        w &&
          `
class Lines {
  static int[][] of(int n) {
    int[][] all = new int[2 * n + 2][n];
    for (int i = 0; i < n; i++) {
      for (int j = 0; j < n; j++) { all[i][j] = i * n + j; all[n + i][j] = j * n + i; }
      all[2 * n][i] = i * n + i;
      all[2 * n + 1][i] = i * n + n - 1 - i;
    }
    return all;
  }
}`,
      );
    const main = `
class Main {
  public static void main(String[] args) {
-    Board board = new Board(3);
?    Board board = new Board(5);
    board.play(0, 0, 'X');
  }
}`;
    if (c.win === "scan")
      return classes(
        w,
        `
class Board {
  private final int n;
  private final char[][] cells;
  Board(int n) { this.n = n; cells = new char[n][n]; }

  boolean play(int r, int c, char p) {
    cells[r][c] = p;
    boolean row = true, col = true, diag = r == c, anti = r + c == n - 1;
    for (int i = 0; i < n; i++) {
      row &= cells[r][i] == p;
      col &= cells[i][c] == p;
      diag &= cells[i][i] == p;
      anti &= cells[i][n - 1 - i] == p;
    }
    return row || col || diag || anti;
  }
}`,
        main,
      );
    return classes(
      w,
      `
class Board {
  private final int n;
  private final int[] rows, cols;         // X counts +1, O counts -1
  private int diag, anti;
  Board(int n) { this.n = n; rows = new int[n]; cols = new int[n]; }

  boolean play(int r, int c, char p) {
    int one = p == 'X' ? 1 : -1;
    rows[r] += one;
    cols[c] += one;
    if (r == c) diag += one;
    if (r + c == n - 1) anti += one;
    int full = one * n;
    return rows[r] == full || cols[c] == full || diag == full || anti == full;
  }
}`,
      main,
    );
  },
  run(c, n) {
    const d = dice(n);
    const free = [0, 1, 2, 3, 4, 5, 6, 7, 8];
    const cells: string[] = Array.from({ length: 9 }, () => "");
    const steps: Step[] = [];
    const name = (i: number) => `row ${Math.floor(i / 3) + 1}, column ${(i % 3) + 1}`;
    for (let turn = 0; free.length; turn++) {
      const p = turn % 2 ? "O" : "X";
      const [cell] = free.splice(d.int(0, free.length - 1), 1);
      cells[cell] = p;
      steps.push({ who: p, what: `Plays ${name(cell)}` });
      const line = LINES.find((l) => l.every((i) => cells[i] === p));
      if (!line) continue;
      const anti = line === LINES[7];
      if (anti && c.win === "lines") return wrong("missed", `${p} has the diagonal from top right to bottom left, and the game goes on. That line isn’t in the list.`, [...steps, { who: "Board", what: "Finds no winner, and lets the other one play", tone: "bad" }]);
      return good([...steps, { who: "Board", what: `${p} wins`, tone: "fix" }]);
    }
    return good([...steps, { who: "Board", what: "The board is full: a draw" }]);
  },
};

/* ------------------------------------------------------------------ 10. two gates, one spot */
const gate: DesignProblem = {
  id: "gate",
  title: "Two gates, one free spot",
  pattern: "Thread safety · “and now with two entrances”",
  goal: "Two cars never get the same spot.",
  hint: "Between “is it free?” and “it’s mine” the other gate can ask, too. Which object do both gates share?",
  win: "The decision sits in one step on the thing both gates share: compareAndSet on the spot, or poll() on the queue of free spots. With several servers it moves to the database: UPDATE … WHERE car IS NULL.",
  cases: "moments when two cars arrive at once",
  settings: [S.park],
  goals: [{ label: "Never two cars on one spot", types: ["same"] }],
  wish: { text: "Spots with a charger, for electric cars only" },
  fixes: { same: { fix: "Make checking and taking one step, on something both gates share", key: "park" } },
  hidden: `class Full extends RuntimeException { }`,
  files(c, w) {
    const p = c.park;
    if (p === "queue")
      return classes(
        w,
        `
class Spot {
  final int number;
  Spot(int number) { this.number = number; }
}`,
        `
class Gate {
  private final ConcurrentLinkedQueue<Spot> free;      // the same one for all gates
  Gate(ConcurrentLinkedQueue<Spot> free) { this.free = free; }
?  private ConcurrentLinkedQueue<Spot> chargers;
?  Gate withChargers(ConcurrentLinkedQueue<Spot> q) { chargers = q; return this; }

-  Spot enter(String car) {
-    Spot s = free.poll();                              // takes it out, in one step
?  Spot enter(String car, boolean electric) {
?    Spot s = (electric ? chargers : free).poll();      // takes it out, in one step
    if (s == null) throw new Full();
    return s;
  }
}`,
      );
    const spot =
      p === "cas"
        ? `
class Spot {
  private final AtomicReference<String> car = new AtomicReference<>();
?  boolean charger;
  boolean tryTake(String c) { return car.compareAndSet(null, c); }
}`
        : `
class Spot {
  ${p === "volatile" ? "volatile String car;" : "String car;"}
?  boolean charger;
}`;
    return classes(
      w,
      spot,
      `
class Gate {
  private final List<Spot> spots;                      // the same list for all gates
  Gate(List<Spot> spots) { this.spots = spots; }

-  ${p === "gate" ? "synchronized " : ""}Spot enter(String car) {
?  ${p === "gate" ? "synchronized " : ""}Spot enter(String car, boolean electric) {
    for (Spot s : spots) {
?      if (s.charger != electric) continue;
${p === "cas" ? "      if (s.tryTake(car)) return s;" : "      if (s.car == null) {\n        s.car = car;\n        return s;\n      }"}
    }
    throw new Full();
  }
}`,
    );
  },
  run(c, n) {
    const d = dice(n);
    // each gate looks, then takes; the order of the four steps is random
    const order: number[] = [];
    const left = [2, 2];
    while (left[0] + left[1]) {
      const g = left[0] && left[1] ? d.int(0, 1) : left[0] ? 0 : 1;
      left[g]--;
      order.push(g);
    }
    const name = ["North gate", "South gate"];
    const car = ["DL 4401", "MH 1207"];
    if (c.park === "cas" || c.park === "queue") {
      const [a, b] = [order[0], 1 - order[0]];
      return good([
        { who: name[a], what: `${car[a]} takes spot 7 in one step` },
        { who: name[b], what: c.park === "cas" ? "Spot 7 is gone, so it tries the next one" : "Gets the next spot from the queue", tone: "fix" },
        { who: name[b], what: `${car[b]} takes spot 8` },
      ]);
    }
    const taken: Array<number | null> = [null, null];
    const seen = [0, 0];
    const steps: Step[] = [];
    const looked = [false, false];
    for (const g of order) {
      if (!looked[g]) {
        looked[g] = true;
        seen[g] = taken[0] === null ? 0 : 1;
        steps.push({ who: name[g], what: `Looks: spot ${7 + seen[g]} is free` });
      } else {
        const clash = taken[seen[g]] !== null;
        taken[seen[g]] = g;
        steps.push({ who: name[g], what: `Gives spot ${7 + seen[g]} to ${car[g]}`, tone: clash ? "bad" : undefined });
        if (clash)
          return wrong(
            "same",
            c.park === "gate"
              ? "Each gate is an object of its own, so each has its own lock. Within one gate cars take turns, between the gates they don’t."
              : `Both gates saw spot ${7 + seen[g]} free before either of them took it. ${c.park === "volatile" ? "volatile shows both the newest value, and at that moment it was the same one." : "Two cars drive to the same place."}`,
            steps,
          );
      }
    }
    return good(steps);
  },
};

/* ------------------------------------------------------------------ 11. settling debts */
const PEOPLE = ["Anna", "Ben", "Chloe", "Dev", "Esha", "Farid"];
interface Payment {
  from: number;
  to: number;
  amount: number;
}
function settleGroup(how: string, n: number) {
  const d = dice(n);
  const size = d.int(3, 6);
  const bills = Array.from({ length: d.int(3, 6) }, () => ({ payer: d.int(0, size - 1), each: d.int(2, 40) * 5 }));
  const owed: Payment[] = bills.flatMap((b) => Array.from({ length: size }, (_, i) => i).filter((i) => i !== b.payer).map((i) => ({ from: i, to: b.payer, amount: b.each })));
  const balance = Array.from({ length: size }, () => 0);
  for (const o of owed) {
    balance[o.from] -= o.amount;
    balance[o.to] += o.amount;
  }
  let pay: Payment[];
  if (how === "each") pay = owed;
  else if (how === "net") {
    const b = [...balance];
    pay = [];
    for (;;) {
      const to = b.indexOf(Math.max(...b));
      const from = b.indexOf(Math.min(...b));
      if (b[to] <= 0) break;
      const amount = Math.min(b[to], -b[from]);
      pay.push({ from, to, amount });
      b[to] -= amount;
      b[from] += amount;
    }
  } else {
    pay = [];
    for (let i = 0; i < size; i++)
      for (let j = i + 1; j < size; j++) {
        const x = owed.reduce((a, o) => a + (o.from === i && o.to === j ? o.amount : o.from === j && o.to === i ? -o.amount : 0), 0);
        if (x && !(how === "drop" && Math.abs(x) < 60)) pay.push(x > 0 ? { from: i, to: j, amount: x } : { from: j, to: i, amount: -x });
      }
  }
  const after = [...balance];
  for (const p of pay) {
    after[p.from] += p.amount;
    after[p.to] -= p.amount;
  }
  return { size, bills, balance, pay, after };
}
const settle: DesignProblem = {
  id: "settle",
  title: "Fourteen payments after one trip",
  pattern: "Algorithm · Splitwise: simplify debts",
  goal: "Everybody ends up even, with fewer payments than people in the group.",
  hint: "Does it matter to whom you owe the money? Look at each person’s total: what they paid minus what they used.",
  win: "One balance per person. Then whoever owes most pays whoever gets most, until all are at zero. Every payment brings at least one person to zero, so it’s at most one fewer than people. It isn’t always the smallest number possible: finding that is a hard problem, and saying so earns points.",
  cases: "groups after a trip",
  settings: [S.settle],
  goals: [
    { label: "Everybody ends up even", types: ["open"] },
    { label: "Fewer payments than people in the group", types: ["many"] },
  ],
  wish: { text: "Show each person what they owe right now" },
  fixes: {
    many: { fix: "Keep one balance per person, and match those who owe with those who get", key: "settle" },
    open: { fix: "Settle the whole balance, down to zero", key: "settle" },
  },
  hidden: `record Debt(String from, String to, long amount) { }`,
  files(c, w) {
    const s = c.settle;
    const now = `
class Balances {
  static Map<String, Long> of(List<Debt> debts) {
    Map<String, Long> balance = new HashMap<>();
    for (Debt d : debts) {
      balance.merge(d.from(), -d.amount(), Long::sum);
      balance.merge(d.to(), d.amount(), Long::sum);
    }
    return balance;
  }
}`;
    if (s === "each")
      return classes(
        w,
        w && now,
        `
class Settlement {
  List<Debt> payments(List<Debt> debts) {
    return debts;               // everybody pays every share
  }
}`,
      );
    if (s === "net")
      return classes(
        w,
        now,
        `
class Settlement {
  List<Debt> payments(List<Debt> debts) {
    Map<String, Long> open = Balances.of(debts);
    List<Debt> result = new ArrayList<>();
    while (true) {
      String gets = Collections.max(open.entrySet(), Map.Entry.comparingByValue()).getKey();
      String owes = Collections.min(open.entrySet(), Map.Entry.comparingByValue()).getKey();
      if (open.get(gets) == 0) return result;
      long amount = Math.min(open.get(gets), -open.get(owes));
      result.add(new Debt(owes, gets, amount));
      open.merge(gets, -amount, Long::sum);
      open.merge(owes, amount, Long::sum);
    }
  }
}`,
      );
    return classes(
      w,
      w && now,
      `
class Settlement {
  List<Debt> payments(List<Debt> debts) {
    Map<String, Long> perPair = new TreeMap<>();
    for (Debt d : debts) {
      boolean first = d.from().compareTo(d.to()) < 0;
      String pair = first ? d.from() + ">" + d.to() : d.to() + ">" + d.from();
      perPair.merge(pair, first ? d.amount() : -d.amount(), Long::sum);
    }
    List<Debt> result = new ArrayList<>();
    perPair.forEach((pair, sum) -> {
      String[] p = pair.split(">");
${s === "drop" ? "      if (Math.abs(sum) < 60) return;         // not worth a payment\n" : ""}      if (sum > 0) result.add(new Debt(p[0], p[1], sum));
      if (sum < 0) result.add(new Debt(p[1], p[0], -sum));
    });
    return result;
  }
}`,
    );
  },
  run(c, n) {
    const g = settleGroup(c.settle, n);
    const steps: Step[] = [
      ...g.bills.map((b) => ({ who: PEOPLE[b.payer], what: `Pays a bill of ${b.each * g.size} for all ${g.size}` })),
      { who: "Balances", what: g.balance.map((x, i) => `${PEOPLE[i]} ${x > 0 ? "+" : ""}${x}`).join(", ") },
      ...g.pay.slice(0, 7).map((p) => ({ who: PEOPLE[p.from], what: `Pays ${p.amount} to ${PEOPLE[p.to]}` })),
    ];
    if (g.pay.length > 7) steps.push({ who: "Settlement", what: `… and ${g.pay.length - 7} more payments` });
    const off = g.after.findIndex((x) => x !== 0);
    if (off >= 0) return wrong("open", `${PEOPLE[off]} still ${g.after[off] > 0 ? "gets" : "owes"} ${Math.abs(g.after[off])}. Small debts were dropped, and together they aren’t small.`, [...steps, { who: "End", what: `${PEOPLE[off]} isn’t at zero`, tone: "bad" }]);
    if (g.pay.length > g.size - 1) return wrong("many", `${g.pay.length} payments for ${g.size} people. Money goes round in a circle: somebody pays one person and is paid by another.`, [...steps, { who: "End", what: `Everybody is even, after ${g.pay.length} payments`, tone: "bad" }]);
    return good([...steps, { who: "End", what: `Everybody is even, after ${g.pay.length} ${g.pay.length === 1 ? "payment" : "payments"}`, tone: "fix" }]);
  },
};

/* ------------------------------------------------------------------ 12. one object for everybody */
const single: DesignProblem = {
  id: "single",
  title: "The car park that remembers",
  pattern: "Singleton · “why not?”",
  goal: "Each test starts with an empty car park, and a second car park opens no old class.",
  hint: "One object for the whole program also means one object for all the tests. Who decides that there’s only one?",
  win: "“Only one” is a decision of Main, not of the class. Main makes one and hands it on, and a test makes its own. That’s what Spring does with a bean: one per application, without a static getInstance().",
  cases: "test runs, each in a random order",
  settings: [S.single],
  goals: [{ label: "The order of the tests doesn’t matter", types: ["left"] }],
  wish: { text: "The company opens a second car park", opens: 0 },
  fixes: {
    left: { fix: "Let each test make its own car park", key: "single" },
    wish: { fix: "Make it an ordinary class, and pass it to those who need it", key: "single" },
  },
  files(c, w) {
    const s = c.single;
    if (s === "plain")
      return classes(
        w,
        `
class CarPark {
  private int cars;
  void enter() { cars++; }
  int cars() { return cars; }
}`,
        `
class Barrier {
  private final CarPark park;
  Barrier(CarPark park) { this.park = park; }

  void open() { park.enter(); }
}`,
        `
class Main {
  public static void main(String[] args) {
    Barrier west = new Barrier(new CarPark());
?    Barrier airport = new Barrier(new CarPark());
  }
}`,
      );
    const get = s === "enum" ? "CarPark.INSTANCE" : "CarPark.getInstance()";
    const park =
      s === "enum"
        ? `
-enum CarPark {
-  INSTANCE;
?enum CarPark {
?  WEST, AIRPORT;

  private int cars;
  void enter() { cars++; }
  int cars() { return cars; }
}`
        : `
class CarPark {
-  private static final CarPark INSTANCE = new CarPark();
-  static CarPark getInstance() { return INSTANCE; }
?  private static final Map<String, CarPark> ALL = new ConcurrentHashMap<>();
?  static CarPark getInstance(String name) {
?    return ALL.computeIfAbsent(name, n -> new CarPark());
?  }
  private CarPark() { }

  private int cars;
  void enter() { cars++; }
  int cars() { return cars; }
${s === "reset" ? "  void reset() { cars = 0; }           // for tests\n" : ""}}`;
    return classes(
      w,
      park,
      `
class Barrier {
-  void open() { ${get}.enter(); }
?  private final CarPark park;
?  Barrier(CarPark park) { this.park = park; }
?  void open() { park.enter(); }
}`,
    );
  },
  run(c, n) {
    const d = dice(n);
    const tests = ["opensForOneCar", "countsThreeCars", "startsEmpty"];
    for (let i = 2; i > 0; i--) {
      const j = d.int(0, i);
      [tests[i], tests[j]] = [tests[j], tests[i]];
    }
    // the one who wrote countsThreeCars didn’t know about reset()
    let cars = 0;
    const steps: Step[] = [];
    for (const t of tests) {
      const fresh = c.single === "plain" || (c.single === "reset" && t !== "countsThreeCars");
      if (fresh) cars = 0;
      const before = cars;
      const add = t === "opensForOneCar" ? 1 : t === "countsThreeCars" ? 3 : 0;
      cars += add;
      const ok = before === 0;
      steps.push({ who: t, what: `${fresh && c.single === "reset" ? "Calls reset(), then " : c.single === "plain" ? "Makes its own car park, then " : ""}expects ${add}, finds ${cars}`.replace(/^e/, "E"), tone: ok ? undefined : "bad" });
      if (!ok)
        return wrong(
          "left",
          c.single === "reset" ? `${t} forgot to call reset(), so it finds ${before} ${before === 1 ? "car" : "cars"} from the test before.` : `${t} finds ${before} ${before === 1 ? "car" : "cars"} that an earlier test left behind. In another order the same tests are green.`,
          steps,
        );
    }
    return good([...steps, { who: "Build", what: "Green" }]);
  },
};

/* ------------------------------------------------------------------ 13. ninety minutes */
export interface Task {
  text: string;
  min: number;
  /** Something runs once this is done. */
  runs?: true;
}
export function planOf(c: Cfg): Task[] {
  const ask: Task[] = c.ask === "five" ? [{ text: "Ask questions, write down what’s in and what’s out", min: 6 }] : [];
  const flow: Task = { text: "One car in, one car out: classes, main(), it runs", min: 32, runs: true };
  if (c.first === "core")
    return [...ask, flow, { text: "Second vehicle type and prices, run it again", min: 12 }, { text: "Edge cases: full, unknown ticket", min: 10 }, { text: "The wish they add half-way", min: 10 }, { text: "Two tests, tidy up, say what you’d do next", min: 8 }];
  const server: Task[] = c.first === "server" ? [{ text: "Spring project, controllers, tables", min: 34 }] : [];
  return [...ask, ...server, { text: "All classes: vehicles, floors, tickets, payments, admin", min: 46 }, { text: "Prices, edge cases, screens", min: 18 }, { text: "main(), put it together, find the bugs", min: 20, runs: true }, { text: "The wish they add half-way", min: 14 }];
}
const plan: DesignProblem = {
  id: "plan",
  title: "Ninety minutes, and nothing runs",
  pattern: "How to run the round",
  goal: "Something runs at the end in 9 of 10 rounds, and it’s what they asked for.",
  hint: "When does your program run for the first time? And how do you know that you’re building the right thing?",
  win: "Five minutes of questions, then the smallest flow that runs, then one thing after the other. You can stop at any minute and still show something. Tell them what you leave out, and why.",
  cases: "rounds, where everything takes a bit longer or shorter",
  settings: [S.first, S.ask],
  goals: [
    { label: "Something runs at the end, in 9 of 10 rounds", types: ["late"], allow: 24 },
    { label: "It’s what they asked for, in 9 of 10 rounds", types: ["other"], allow: 24 },
  ],
  wish: { text: "Half-way: “And now add monthly passes”" },
  fixes: {
    late: { fix: "Get one flow to run end to end first, in memory", key: "first" },
    other: { fix: "Spend the first five minutes on questions", key: "ask" },
  },
  files(c) {
    let t = 0;
    const lines = planOf(c).map((x) => {
      const from = t;
      t += x.min;
      return `${String(from).padStart(3)} to ${String(t).padStart(3)} min  ${x.text}${x.runs ? "  <- runs" : ""}`;
    });
    return [{ name: "Plan", code: lines.join("\n") }];
  },
  run(c, n) {
    const d = dice(n);
    const steps: Step[] = [];
    let t = 0;
    let runs = false;
    const mistaken = d.chance(c.ask === "five" ? 0.04 : 0.35);
    const pace = 0.85 + d.next() * 0.45;
    for (const x of planOf(c)) {
      const took = Math.round(x.min * pace * (0.85 + d.next() * 0.35));
      if (t + took > 90) {
        steps.push({ who: `${t} min`, what: `${x.text}: not finished when time is up`, tone: runs ? undefined : "bad" });
        break;
      }
      t += took;
      if (x.runs) runs = true;
      steps.push({ who: `${t} min`, what: `${x.text}: done`, tone: x.runs ? "fix" : undefined });
    }
    if (!runs) return wrong("late", "Time is up, and nothing has run yet. Most interviewers start by running it, so good classes alone rarely save you.", steps);
    if (mistaken) return wrong("other", "It runs, but it solves another problem: they wanted several floors, and nobody asked. One question would have cleared that up.", [...steps, { who: "Interviewer", what: "“Where do I choose the floor?”", tone: "bad" }]);
    return good([...steps, { who: "Interviewer", what: "Runs it, and it works", tone: "fix" }]);
  },
};

/* ------------------------------------------------------------------ 14. all together */
const PARTS = [status, tell, rule, clock] as const;
const shipIt: DesignProblem = {
  id: "ship-it",
  title: "Ship it: the shop, before the review",
  pattern: "Code review of a small shop",
  goal: "Four weak spots in one design. Fix them all.",
  hint: "Take them one by one: what can be true at the same time? Who may change the balance? What happens when the mail is down? What does a test need?",
  win: "One state at a time, rules next to their data, listeners that can’t hurt the order, and time and bank from outside. Those four come up in nearly every design review.",
  cases: "cases from all four parts",
  settings: [S.status, S.rule, S.tell, S.time, S.bank],
  goals: [
    { label: "No order in an impossible state", types: ["unpaid", "both"] },
    { label: "No wallet below zero", types: ["below"] },
    { label: "No order lost because of a mail", types: ["order", "points"] },
    { label: "Tests that don’t need the real time or bank", types: ["hour", "shared", "bank"] },
  ],
  wish: { text: "The fraud team listens, and wallets can be frozen", opens: 1 },
  fixes: { ...status.fixes, ...tell.fixes, ...rule.fixes, ...clock.fixes, wish: { fix: "Put rules next to their data, and let others listen", key: "tell" } },
  hidden: PARTS.map((p) => p.hidden ?? "").join("\n"),
  files: (c, w) => [status.files(c, false), tell.files(c, w), rule.files(c, w), clock.files(c, false)].flat() as JavaFile[],
  run: (c, n) => PARTS[(n - 1) % PARTS.length].run(c, n),
};

export const PROBLEMS: readonly DesignProblem[] = [fee, split, status, rule, key, extras, tell, clock, win, gate, settle, single, plan, shipIt];
export const problem = (id: string): DesignProblem => {
  const p = PROBLEMS.find((x) => x.id === id);
  if (!p) throw new Error(`no problem ${id}`);
  return p;
};
/** The first option of every setting. */
export const startCfg = (p: DesignProblem): Cfg => Object.fromEntries(p.settings.map((s) => [s.key, s.options[0][0]]));
