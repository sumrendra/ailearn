/**
 * The programs of the Threads Lab: small Java classes with something wrong, and the ways to change them.
 * A setting changes the code on screen and the steps the machine runs, so both always say the same.
 * The first option of every setting is how the class starts out.
 */
import { show, type Bad, type Body, type CodeLine, type End, type Op, type Program, type Thread, type Val } from "./vm.ts";

export type Cfg = Readonly<Record<string, string>>;
export interface Setting {
  key: string;
  label: string;
  options: ReadonlyArray<readonly [value: string, label: string]>;
}
export interface Goal {
  label: string;
  types: readonly string[];
}
export interface Scenario {
  id: string;
  title: string;
  pattern: string;
  goal: string;
  hint: string;
  win: string;
  settings: readonly Setting[];
  goals: readonly Goal[];
  /** What to do about each kind of trouble, and the setting that does it. */
  fixes: Readonly<Record<string, { fix: string; key: string }>>;
  build: (c: Cfg) => Program;
}

const L = (text: string, id?: string): CodeLine => ({ text, id });
const num = (x: Val): number => Number(x);

/* ------------------------------------------------------------------ settings, shared by several programs */
const S = {
  count: { key: "count", label: "How it counts", options: [["plain", "count++"], ["volatile", "volatile int"], ["getset", "atomic get, then set"], ["atomic", "incrementAndGet()"], ["sync", "synchronized"]] },
  stop: { key: "stop", label: "The stop flag", options: [["plain", "a plain boolean"], ["sleep", "plain, with sleep()"], ["lockWrite", "synchronized writer"], ["lockBoth", "synchronized reader and writer"], ["volatile", "volatile"]] },
  create: { key: "create", label: "Get or create", options: [["check", "get, then put"], ["syncMap", "synchronizedMap"], ["ignored", "putIfAbsent, result ignored"], ["used", "putIfAbsent, result used"], ["compute", "computeIfAbsent"]] },
  publish: { key: "publish", label: "The shared instance", options: [["plain", "a plain field"], ["local", "built in a local first"], ["ref", "AtomicReference, no lock"], ["sync", "synchronized method"], ["volatile", "volatile field"], ["holder", "holder class"]] },
  order: { key: "order", label: "How it locks", options: [["from", "from, then to"], ["reentrant", "ReentrantLock, same order"], ["virtual", "same, on virtual threads"], ["try", "tryLock, then back off"], ["id", "always the lower ID first"]] },
  guard: { key: "guard", label: "How it waits", options: [["if", "if … wait()"], ["sleep", "while … sleep()"], ["while", "while … wait()"]] },
  wake: { key: "wake", label: "How it wakes", options: [["one", "notify()"], ["all", "notifyAll()"]] },
  queue: { key: "queue", label: "The queue", options: [["own", "your own"], ["abq", "ArrayBlockingQueue"]] },
  turn: { key: "turn", label: "Whose turn it is", options: [["none", "nobody checks"], ["sleep", "sleep()"], ["latch", "CountDownLatch"], ["sem", "three semaphores"], ["monitor", "a turn, wait and notifyAll"]] },
  pool: { key: "pool", label: "The thread pool", options: [["two", "2 threads"], ["three", "3 threads"], ["queue", "2 threads, longer queue"], ["split", "a second pool for the data"], ["then", "thenApply instead of get()"], ["virtual", "virtual threads"]] },
  lru: { key: "lru", label: "How get() locks", options: [["read", "read lock"], ["chm", "ConcurrentHashMap, no lock"], ["write", "exclusive lock"], ["buffer", "notes the read for later"]] },
  limit: { key: "limit", label: "How it takes a token", options: [["plain", "check, then tokens--"], ["volatile", "volatile int"], ["getdec", "atomic check, then decrement"], ["cas", "compareAndSet in a loop"], ["sync", "synchronized"]] },
  book: { key: "book", label: "How it books", options: [["check", "look, then write"], ["sync", "synchronized method"], ["seatLock", "one lock per seat"], ["update", "UPDATE … WHERE owner IS NULL"], ["unique", "INSERT with a unique key"]] },
} satisfies Record<string, Setting>;

/* ------------------------------------------------------------------ pieces of programs */
function* count(t: Thread, how: string): Body {
  if (how === "atomic") return void (yield { k: "rmw", v: "count", f: (x) => num(x) + 1, line: "inc", say: "adds 1 in one step" });
  if (how === "sync") yield { k: "lock", l: "the lock", line: "cLock", say: "takes the lock" };
  const c = yield { k: "read", v: "count", line: "read" };
  t.locals.c = c;
  yield { k: "write", v: "count", x: num(c) + 1, line: "write" };
  if (how === "sync") yield { k: "unlock", l: "the lock", line: "cUnlock", say: "gives the lock back" };
}
const countCode = (how: string): CodeLine[] => {
  if (how === "atomic") return [L("final AtomicInteger count = new AtomicInteger();"), L(""), L("void onPayment() {"), L("  count.incrementAndGet();", "inc"), L("}")];
  if (how === "getset") return [L("final AtomicInteger count = new AtomicInteger();"), L(""), L("void onPayment() {"), L("  int c = count.get();", "read"), L("  count.set(c + 1);", "write"), L("}")];
  const body = [L("  int c = count;      // count++ is really", "read"), L("  count = c + 1;      // these two steps", "write")];
  if (how === "sync") return [L("int count;"), L(""), L("synchronized void onPayment() {", "cLock"), ...body, L("}", "cUnlock")];
  return [L(how === "volatile" ? "volatile int count;" : "int count;"), L(""), L("void onPayment() {"), ...body, L("}")];
};

function* deposit(t: Thread, how: string, mine: string, amount: number): Body {
  let w: Val;
  if (how === "compute") {
    w = yield { k: "rmw", v: "wallet", f: (x) => x ?? mine, line: "get", say: "gets the wallet, or creates it, in one step" };
    w ??= mine;
  } else {
    w = yield { k: "read", v: "wallet", line: "get" };
    if (w === null) {
      if (how === "ignored" || how === "used") {
        const old = yield { k: "rmw", v: "wallet", f: (x) => x ?? mine, line: "put", say: how === "used" ? "puts its wallet in, or takes the one that is there" : "offers its own new wallet" };
        w = how === "used" ? (old ?? mine) : mine;
      } else {
        w = mine;
        yield { k: "write", v: "wallet", x: mine, line: "put", say: "puts its own new wallet into the map" };
      }
    }
  }
  t.locals.w = w;
  yield { k: "rmw", v: String(w), f: (x) => num(x) + amount, line: "add", say: `adds ${amount} to ${show(w)}` };
}
const depositCode = (how: string): CodeLine[] => {
  const map = how === "syncMap" ? L("Map<String, Wallet> wallets = synchronizedMap(new HashMap<>());") : L("ConcurrentHashMap<String, Wallet> wallets;");
  const add = L("  w.add(amount);        // add() is atomic", "add");
  if (how === "compute") return [map, L(""), L("void deposit(String user, int amount) {"), L("  Wallet w = wallets.computeIfAbsent(user, u -> new Wallet());", "get"), add, L("}")];
  const put =
    how === "used"
      ? [L("    Wallet mine = new Wallet();"), L("    Wallet old = wallets.putIfAbsent(user, mine);", "put"), L("    w = old != null ? old : mine;")]
      : [L("    w = new Wallet();"), L(how === "ignored" ? "    wallets.putIfAbsent(user, w);" : "    wallets.put(user, w);", "put")];
  return [map, L(""), L("void deposit(String user, int amount) {"), L("  Wallet w = wallets.get(user);", "get"), L("  if (w == null) {"), ...put, L("  }"), add, L("}")];
};

function* transfer(t: Thread, how: string, from: string, to: string, amount: number, pause: number): Body {
  const first = how === "id" ? [from, to].sort()[0] : from;
  const second = first === from ? to : from;
  for (;;) {
    yield { k: "lock", l: first, line: "l1" };
    if (how !== "try") {
      yield { k: "lock", l: second, line: "l2" };
      break;
    }
    if (yield { k: "tryLock", l: second, line: "l2" }) break;
    yield { k: "unlock", l: first, line: "back" };
    yield { k: "sleep", n: pause, line: "nap" };
  }
  const a = yield { k: "read", v: from, line: "minus" };
  yield { k: "write", v: from, x: num(a) - amount, line: "minus" };
  const b = yield { k: "read", v: to, line: "plus" };
  yield { k: "write", v: to, x: num(b) + amount, line: "plus" };
  yield { k: "unlock", l: second, line: "u2" };
  yield { k: "unlock", l: first, line: "u1" };
  t.locals.done = true;
}
const transferCode = (how: string): CodeLine[] => {
  const head = L("void transfer(Account from, Account to, int amount) {");
  const move = (pad: string) => [L(`${pad}from.balance -= amount;`, "minus"), L(`${pad}to.balance += amount;`, "plus")];
  if (how === "try")
    return [head, L("  while (true) {"), L("    from.lock.lock();", "l1"), L("    if (to.lock.tryLock()) break;", "l2"), L("    from.lock.unlock();        // back off", "back"), L("    Thread.sleep(randomMs());", "nap"), L("  }"), ...move("  "), L("  to.lock.unlock();", "u2"), L("  from.lock.unlock();", "u1"), L("}")];
  if (how === "reentrant") return [head, L("  from.lock.lock();", "l1"), L("  to.lock.lock();", "l2"), ...move("  "), L("  to.lock.unlock();", "u2"), L("  from.lock.unlock();", "u1"), L("}")];
  const [x, y] = how === "id" ? ["first", "second"] : ["from", "to"];
  return [
    ...(how === "virtual" ? [L("// every transfer runs on its own virtual thread")] : []),
    head,
    ...(how === "id" ? [L("  Account first  = from.id < to.id ? from : to;"), L("  Account second = first == from ? to : from;")] : []),
    L(`  synchronized (${x}) {`, "l1"),
    L(`    synchronized (${y}) {`, "l2"),
    ...move("      "),
    L("    }", "u2"),
    L("  }", "u1"),
    L("}"),
  ];
};
const moneyBad = (e: End, a: string, b: string, total: number): Bad | null => (num(e.mem[a]) + num(e.mem[b]) === total ? null : { type: "money", text: `The two accounts had ${total} together. Now they have ${num(e.mem[a]) + num(e.mem[b])}.` });

const LATE = 8;
/** Runs until it sees the flag. Gives up after a few rounds that nobody wanted any more. */
function* untilStopped(t: Thread, how: string, job: string): Body {
  let late = 0;
  for (;;) {
    if (how === "lockBoth") yield { k: "lock", l: "flag", line: "loop" };
    const go = yield { k: "read", v: "running", line: "loop" };
    if (how === "lockBoth") yield { k: "unlock", l: "flag", line: "loop" };
    if (!go) return;
    if (t.world.stopped && ++late > LATE) return void (yield { k: "fail", say: "is still running, long after stop()", line: "loop" });
    if (how === "sleep") yield { k: "sleep", n: 1, line: "nap" };
    else yield { k: "local", say: job, line: "job" };
  }
}
function* stop(t: Thread, how: string): Body {
  const locked = how === "lockWrite" || how === "lockBoth";
  if (locked) yield { k: "lock", l: "flag", line: "stop" };
  yield { k: "write", v: "running", x: false, line: "stop" };
  t.world.stopped = true;
  if (locked) yield { k: "unlock", l: "flag", line: "stop" };
}
const stopCode = (how: string, job: string): CodeLine[] => [
  L(how === "volatile" ? "volatile boolean running = true;" : "boolean running = true;"),
  L(""),
  L("void run() {"),
  L(how === "lockBoth" ? "  while (isRunning()) {     // synchronized" : "  while (running) {", "loop"),
  L(`    ${job}`, "job"),
  ...(how === "sleep" ? [L("    Thread.sleep(100);", "nap")] : []),
  L("  }"),
  L("}"),
  L(`${how.startsWith("lock") ? "synchronized " : ""}void stop() { running = false; }`, "stop"),
];

/* ------------------------------------------------------------------ the twelve programs */
const lostUpdate: Scenario = {
  id: "count",
  title: "Two payments in, one counted",
  pattern: "Lost update",
  goal: "Two threads count payments in the same field. At the end of the day the counter shows fewer payments than the bank does. Make it right in every order.",
  hint: "count++ looks like one step. How many is it?",
  win: "Reading, adding and writing now happen as one step, so nobody can come in between. For a counter that many threads hit and few read, LongAdder is faster still.",
  settings: [S.count],
  goals: [{ label: "Every payment is counted", types: ["lost"] }],
  fixes: { lost: { fix: "Make reading and writing one step: an atomic increment, or a lock around both.", key: "count" } },
  build: (c) => ({
    code: countCode(c.count),
    vars: { count: 0 },
    threads: ["Thread A", "Thread B"].map((name) => ({
      name,
      *body(t) {
        yield* count(t, c.count);
        yield* count(t, c.count);
      },
    })),
    check: (e) => (e.mem.count === 4 ? null : { type: "lost", text: `Four payments came in. The counter says ${show(e.mem.count)}, because two threads read the same number and both wrote the same next one.` }),
  }),
};

const stopFlag: Scenario = {
  id: "stop",
  title: "The worker that never stops",
  pattern: "Visibility",
  goal: "On shutdown the main thread sets running to false. Sometimes the worker goes on and on, and Kubernetes has to kill the pod. Make it stop in every order.",
  hint: "Main writes the flag. What makes the worker see that?",
  win: "A volatile write is visible to every later read of the same field. Without it the JVM may read the flag once and keep that value for the whole loop.",
  settings: [S.stop],
  goals: [{ label: "The worker stops soon after stop()", types: ["late"] }],
  fixes: { late: { fix: "Both sides need to agree that this field is shared: make it volatile.", key: "stop" } },
  build: (c) => ({
    code: stopCode(c.stop, "handleNextJob();"),
    vars: { running: true },
    volatile: c.stop === "volatile" ? ["running"] : [],
    weak: true,
    fair: 6,
    threads: [
      { name: "Worker", body: (t) => untilStopped(t, c.stop, "handles a job") },
      { name: "Main", body: (t) => stop(t, c.stop) },
    ],
    check: (e) => (e.failed.length ? { type: "late", text: "Main has set running to false. The worker never sees it: it keeps using the value it read before." } : null),
  }),
};

const getOrCreate: Scenario = {
  id: "create",
  title: "The wallet that was created twice",
  pattern: "Check, then act",
  goal: "Anna is new. Her first two deposits, 100 and 50, arrive at the same moment, and one of them disappears. The map is a ConcurrentHashMap already. Save both deposits.",
  hint: "Each call on the map is safe. What can happen between two calls?",
  win: "“Is it there? If not, put it in” is now one call, so only one wallet can ever exist. A thread-safe map makes each call safe, never two calls together.",
  settings: [S.create],
  goals: [{ label: "Anna’s wallet shows 150", types: ["lost"] }],
  fixes: { lost: { fix: "Look and create in one call: computeIfAbsent.", key: "create" } },
  build: (c) => ({
    code: depositCode(c.create),
    vars: { wallet: null, W1: 0, W2: 0 },
    view: (m) => [
      { name: "wallets.get(“anna”)", value: show(m.wallet) },
      { name: "W1", value: show(m.W1), bad: m.W1 !== 0 && m.wallet !== null && m.wallet !== "W1" },
      { name: "W2", value: show(m.W2), bad: m.W2 !== 0 && m.wallet !== null && m.wallet !== "W2" },
    ],
    threads: [
      { name: "Deposit 100", body: (t) => deposit(t, c.create, "W1", 100) },
      { name: "Deposit 50", body: (t) => deposit(t, c.create, "W2", 50) },
    ],
    check: (e) => {
      const got = num(e.mem[String(e.mem.wallet)]);
      return got === 150 ? null : { type: "lost", text: `Anna paid in 150, and her wallet shows ${got}. The other ${150 - got} went into a second wallet that isn’t in the map.` };
    },
  }),
};

const publishCode = (how: string): CodeLine[] => {
  if (how === "holder") return [L("class Rates {"), L("  double usd = loadRate();"), L("  private static class Holder {"), L("    static final Rates INSTANCE = new Rates();", "make"), L("  }"), L("  static Rates get() {"), L("    return Holder.INSTANCE;", "look"), L("  }"), L("}"), L("double price = Rates.get().usd;", "use")];
  if (how === "ref") return [L("static final AtomicReference<Rates> instance = new AtomicReference<>();"), L(""), L("static Rates get() {"), L("  if (instance.get() == null)", "look"), L("    instance.set(new Rates());", "make"), L("  return instance.get();", "again"), L("}"), L("double price = Rates.get().usd;", "use")];
  const make = how === "local" ? [L("      Rates r = new Rates();     // loads usd", "make"), L("      instance = r;", "set")] : [L("      instance = new Rates();    // loads usd", "make")];
  if (how === "sync") return [L("static Rates instance;"), L(""), L("static synchronized Rates get() {", "lock"), L("  if (instance == null)", "look"), L("    instance = new Rates();", "make"), L("  return instance;", "unlock"), L("}"), L("double price = Rates.get().usd;", "use")];
  return [L(how === "volatile" ? "static volatile Rates instance;" : "static Rates instance;"), L(""), L("static Rates get() {"), L("  if (instance == null) {", "look"), L("    synchronized (Rates.class) {", "lock"), L("      if (instance == null) {", "again"), ...make.map((l) => ({ ...l, text: `  ${l.text}` })), L("        log.info(\"rates loaded\");", "log"), L("      }"), L("    }", "unlock"), L("  }"), L("  return instance;"), L("}"), L("double price = Rates.get().usd;", "use")];
};
function* getRates(t: Thread, how: string): Body {
  const make = function* (): Body {
    t.world.loads = num(t.world.loads ?? 0) + 1;
    yield { k: "write", v: "usd", x: 83, line: "make", say: "loads the rate into the new object: usd = 83" };
    yield { k: "write", v: "instance", x: "Rates", line: how === "local" ? "set" : "make", say: "stores the object in “instance”" };
  };
  if (how === "holder") yield { k: "lock", l: "class Holder", line: "look", say: "asks for Holder; the JVM lets one thread load a class" };
  else if (how === "sync") yield { k: "lock", l: "Rates.class", line: "lock" };
  let r = yield { k: "read", v: "instance", line: "look" };
  if (r === null) {
    if (how === "holder" || how === "sync" || how === "ref") yield* make();
    else {
      yield { k: "lock", l: "Rates.class", line: "lock" };
      r = yield { k: "read", v: "instance", line: "again" };
      if (r === null) {
        yield* make();
        yield { k: "local", say: "writes a line to the log", line: "log" };
      }
      yield { k: "unlock", l: "Rates.class", line: "unlock" };
    }
  }
  if (how === "holder") yield { k: "unlock", l: "class Holder", line: "look", say: "has the finished object" };
  else if (how === "sync") yield { k: "unlock", l: "Rates.class", line: "unlock" };
  t.locals.price = yield { k: "read", v: "usd", line: "use" };
}
const publication: Scenario = {
  id: "publish",
  title: "An exchange rate of zero",
  pattern: "Double-checked locking",
  goal: "The exchange rates are loaded once, by whoever asks first. Now and then a payment is converted at a rate of 0. Nobody may see 0, and the rates must be loaded only once.",
  hint: "The first check happens without the lock. What can it see while another thread is still inside?",
  win: "Whoever sees the object now sees its fields, too. The holder class does the same with less code: the JVM loads a class once, under a lock of its own.",
  settings: [S.publish],
  goals: [
    { label: "Nobody sees a rate of 0", types: ["half"] },
    { label: "The rates are loaded once", types: ["twice"] },
  ],
  fixes: { half: { fix: "Make the field volatile: whoever reads the reference then also sees everything written before it.", key: "publish" }, twice: { fix: "Look again inside a lock, or let the JVM do it with a holder class.", key: "publish" } },
  build: (c) => ({
    code: publishCode(c.publish),
    vars: { instance: null, usd: 0 },
    volatile: c.publish === "volatile" || c.publish === "ref" ? ["instance"] : [],
    weak: true,
    stay: 0.2,
    flush: 0.2,
    threads: ["Thread A", "Thread B", "Thread C"].map((name, i) => ({ name, late: c.publish === "ref" ? 0 : [0, 5, 5][i], body: (t: Thread) => getRates(t, c.publish) })),
    check: (e) =>
      e.locals.some((l) => l.price === 0)
        ? { type: "half", text: "One thread found the object and skipped the lock. The object was there, but its rate had not arrived yet, so it read 0." }
        : num(e.world.loads) > 1
          ? { type: "twice", text: "More than one thread saw “nothing there yet”, and each of them loaded the rates." }
          : null,
  }),
};

const transfers: Scenario = {
  id: "transfer",
  title: "Two transfers, and both hang",
  pattern: "Deadlock",
  goal: "Anna sends Ben 30 while Ben sends Anna 50. Sometimes both transfers hang for ever, and everyone who needs one of the two accounts hangs behind them. Make both go through in every order.",
  hint: "Each holds one lock and needs the other’s. Which rule makes that circle impossible?",
  win: "A deadlock needs a circle: A waits for B, and B waits for A. If everybody takes the locks in the same order, there can’t be one. tryLock works too: whoever can’t get both gives the first one back.",
  settings: [S.order],
  goals: [
    { label: "Both transfers finish", types: ["deadlock", "endless"] },
    { label: "No money appears or disappears", types: ["money"] },
  ],
  fixes: { deadlock: { fix: "Take the two locks in the same order everywhere, for example the lower account ID first.", key: "order" }, money: { fix: "Change both balances while holding both locks.", key: "order" }, endless: { fix: "Wait a random time before trying again.", key: "order" } },
  build: (c) => ({
    code: transferCode(c.order),
    vars: { Anna: 100, Ben: 100 },
    fair: c.order === "try" ? 8 : undefined,
    threads: [
      { name: "Anna → Ben", body: (t) => transfer(t, c.order, "Anna", "Ben", 30, 2) },
      { name: "Ben → Anna", body: (t) => transfer(t, c.order, "Ben", "Anna", 50, 9) },
    ],
    check: (e) =>
      e.stuck
        ? { type: "deadlock", text: "One transfer holds Anna’s lock and needs Ben’s. The other holds Ben’s and needs Anna’s. Neither can ever go on." }
        : e.endless
          ? { type: "endless", text: "Both keep giving way to each other, and nobody gets through." }
          : moneyBad(e, "Anna", "Ben", 200),
  }),
};

function* side(c: Cfg, put: boolean): Body {
  const full = put ? 1 : 0;
  const line = (x: string) => `${put ? "p" : "t"}${x}`;
  if (c.queue === "abq") return void (yield { k: "when", ok: (m) => m.size !== full, why: put ? "waits: the queue is full" : "waits: the queue is empty", v: "size", f: (x) => num(x) + (put ? 1 : -1), line: line("Do"), say: put ? "puts a job in, and wakes a consumer" : "takes a job, and wakes a producer" });
  yield { k: "lock", l: "the lock", line: line("Lock"), say: "takes the lock" };
  let size = yield { k: "read", v: "size", line: line("Wait") };
  if (c.guard === "if") {
    if (size === full) {
      yield { k: "wait", l: "the lock", on: "queue", line: line("Wait") };
      size = yield { k: "read", v: "size", line: line("Do") };
    }
  } else
    while (size === full) {
      if (c.guard === "sleep") yield { k: "sleep", n: 2, line: line("Wait"), say: "sleeps, and keeps the lock" };
      else yield { k: "wait", l: "the lock", on: "queue", line: line("Wait") };
      size = yield { k: "read", v: "size", line: line("Wait") };
    }
  if (size === full) {
    // an exception gives the lock back, too
    yield { k: "fail", say: put ? "puts into a full queue" : "takes from an empty queue: NoSuchElementException", line: line("Do") };
    return void (yield { k: "unlock", l: "the lock", line: line("End"), say: "leaves with the exception, and the lock is free" });
  }
  yield { k: "write", v: "size", x: num(size) + (put ? 1 : -1), line: line("Do"), say: put ? "puts a job in" : "takes a job" };
  yield { k: "notify", on: "queue", all: c.wake === "all", line: line("Wake") };
  yield { k: "unlock", l: "the lock", line: line("End"), say: "gives the lock back" };
}
const queueCode = (c: Cfg): CodeLine[] => {
  if (c.queue === "abq") return [L("final BlockingQueue<Job> queue = new ArrayBlockingQueue<>(1);"), L(""), L("void put(Job job) {"), L("  queue.put(job);       // waits while it’s full", "pDo"), L("}"), L("Job take() {"), L("  return queue.take();  // waits while it’s empty", "tDo"), L("}")];
  const wait = (cond: string) => (c.guard === "if" ? `  if (${cond}) wait();` : c.guard === "while" ? `  while (${cond}) wait();` : `  while (${cond}) Thread.sleep(10);`);
  const wake = c.wake === "all" ? "  notifyAll();" : "  notify();";
  return [L("synchronized void put(Job job) {     // room for 1 job", "pLock"), L(wait("isFull()"), "pWait"), L("  jobs.add(job);", "pDo"), L(wake, "pWake"), L("}", "pEnd"), L(""), L("synchronized Job take() {", "tLock"), L(wait("isEmpty()"), "tWait"), L("  Job job = jobs.remove();", "tDo"), L(wake, "tWake"), L("  return job;", "tEnd"), L("}")];
};
const boundedQueue: Scenario = {
  id: "queue",
  title: "A queue that wakes the wrong one",
  pattern: "wait and notify",
  goal: "Two producers and two consumers share a queue with room for one job. Sometimes a consumer takes from an empty queue and crashes. Sometimes everybody waits for ever. Fix both.",
  hint: "Being woken up doesn’t mean there is something for you. And who gets woken?",
  win: "Whoever wakes up looks again, and everyone who might be able to go on is woken. In real code take a BlockingQueue: this is what it does for you.",
  settings: [S.queue, S.guard, S.wake],
  goals: [
    { label: "Nobody takes from an empty queue, or overfills it", types: ["empty"] },
    { label: "Nobody waits for ever", types: ["hang"] },
  ],
  fixes: { empty: { fix: "Check again after waking up: while instead of if.", key: "guard" }, hang: { fix: "Wake everyone who waits, so the right one is always among them.", key: "wake" } },
  build: (c) => ({
    code: queueCode(c),
    vars: { size: 0 },
    maxSteps: 90,
    view: (m) => [{ name: "jobs in the queue", value: `${show(m.size)} of 1` }],
    threads: [
      { name: "Producer 1", body: () => side(c, true) },
      { name: "Producer 2", body: () => side(c, true) },
      { name: "Consumer 1", body: () => side(c, false) },
      { name: "Consumer 2", body: () => side(c, false) },
    ],
    check: (e) =>
      e.failed.length
        ? { type: "empty", text: `${e.failed[0]} was woken up, but someone else was faster. It didn’t look again and went on as if nothing had happened.` }
        : e.stuck || e.endless
          ? { type: "hang", text: c.guard === "sleep" && c.queue !== "abq" ? "One thread sleeps while it holds the lock. The one that could help it can’t get in." : "notify() woke a thread that couldn’t do anything. The one that could have gone on still sleeps, and nobody is left to wake it." }
          : null,
  }),
};

const ABC = ["A", "B", "C"] as const;
function* printer(how: string, i: number): Body {
  const me = ABC[i];
  const next = (i + 1) % 3;
  if (how === "sleep" && i) yield { k: "sleep", n: i * 2, line: "wait" };
  for (let round = 0; round < 2; round++) {
    if (how === "latch" && i) yield { k: "when", ok: (m) => m[`${ABC[i - 1]} done`] === true, why: `waits for the latch “${ABC[i - 1]} done”`, line: "wait", say: `finds the latch “${ABC[i - 1]} done” open` };
    if (how === "sem") yield { k: "acquire", s: me, line: "wait" };
    if (how === "monitor") {
      yield { k: "lock", l: "this", line: "lock" };
      while ((yield { k: "read", v: "turn", line: "wait" }) !== me) yield { k: "wait", l: "this", on: "this", line: "wait" };
    }
    yield { k: "print", x: me, line: "print" };
    if (how === "sleep" && round === 0) yield { k: "sleep", n: 5, line: "next" };
    if (how === "latch" && i < 2) yield { k: "write", v: `${me} done`, x: true, line: "next", say: `opens the latch “${me} done”` };
    if (how === "sem") yield { k: "release", s: ABC[next], line: "next" };
    if (how === "monitor") {
      yield { k: "write", v: "turn", x: ABC[next], line: "turn" };
      yield { k: "notify", on: "this", all: true, line: "next" };
      yield { k: "unlock", l: "this", line: "end" };
    }
  }
}
const printCode = (how: string): CodeLine[] => {
  const loop = L("  for (int round = 0; round < 2; round++) {");
  const print = L("    print(me);", "print");
  if (how === "sleep") return [L("void run() {            // A: 0, B: 1, C: 2"), L("  Thread.sleep(10 * index);", "wait"), loop, print, L("    Thread.sleep(30);", "next"), L("  }"), L("}")];
  if (how === "latch") return [L("CountDownLatch aDone = new CountDownLatch(1);"), L("CountDownLatch bDone = new CountDownLatch(1);"), L(""), L("void run() {"), loop, L("    before.await();     // B waits for A, C for B", "wait"), print, L("    mine.countDown();", "next"), L("  }"), L("}")];
  if (how === "sem") return [L("Semaphore a = new Semaphore(1);     // A may start"), L("Semaphore b = new Semaphore(0);"), L("Semaphore c = new Semaphore(0);"), L(""), L("void run() {"), loop, L("    mine.acquire();", "wait"), print, L("    next.release();", "next"), L("  }"), L("}")];
  if (how === "monitor") return [L("char turn = 'A';"), L(""), L("void run() {"), loop, L("    synchronized (this) {", "lock"), L("      while (turn != me) wait();", "wait"), L("      print(me);", "print"), L("      turn = next;", "turn"), L("      notifyAll();", "next"), L("    }", "end"), L("  }"), L("}")];
  return [L("// thread A prints A, B prints B, C prints C"), L("void run() {"), loop, print, L("  }"), L("}")];
};
const takeTurns: Scenario = {
  id: "turns",
  title: "Three threads, one after the other",
  pattern: "Taking turns",
  goal: "A coding round classic: three threads print A, B and C, twice. It must always read ABCABC, whatever the scheduler does.",
  hint: "Each thread needs a signal from the one before it. In every round.",
  win: "Each thread waits for its own permit and hands the next one on, so there is always exactly one who may print.",
  settings: [S.turn],
  goals: [{ label: "It prints ABCABC in every order", types: ["order", "hang"] }],
  fixes: { order: { fix: "Pass a permit round: one semaphore per thread, and only the next one gets released.", key: "turn" }, hang: { fix: "Make sure that somebody is allowed to start.", key: "turn" } },
  build: (c) => ({
    code: printCode(c.turn),
    vars: (c.turn === "latch" ? { "A done": false, "B done": false } : c.turn === "monitor" ? { turn: "A" } : {}) as Record<string, Val>,
    view: c.turn === "latch" ? (m) => ["A done", "B done"].map((x) => ({ name: `latch “${x}”`, value: m[x] ? "open" : "closed" })) : undefined,
    sems: c.turn === "sem" ? { A: 1, B: 0, C: 0 } : undefined,
    threads: ABC.map((x, i) => ({ name: `Thread ${x}`, body: () => printer(c.turn, i) })),
    check: (e) => (e.stuck ? { type: "hang", text: "Everybody waits for a turn that never comes." } : e.out === "ABCABC" ? null : { type: "order", text: c.turn === "latch" ? `It printed ${e.out}. The first round is right. After that the latches are open for good, and nobody waits any more.` : `It printed ${e.out}. Nothing makes one thread wait for another.` }),
  }),
};

const REPORTS = 3;
const words = (x: Val) => String(x).split(" ").filter(Boolean);
const taskName = (x: string) => (x.startsWith("R") ? `report ${x.slice(1)}` : `the data for report ${x.slice(1)}`);
/** One pool thread: takes tasks until all reports are done. */
function* poolThread(t: Thread, how: string, queue: string): Body {
  for (;;) {
    const q = yield { k: "when", ok: (m) => m[queue] !== "" || m.open === 0, idle: true, why: "nothing in the queue", v: queue, f: (x) => words(x).slice(1).join(" "), line: queue === "queue" || how !== "split" ? "pool" : "pool2", say: "takes the next task, if there is one" };
    const task = words(q)[0];
    if (!task) return;
    const n = task.slice(1);
    t.locals.task = task.startsWith("R") ? `report ${n}` : `data ${n}`;
    if (task.startsWith("D")) {
      yield { k: "write", v: `data ${n}`, x: true, line: "load", say: `loads ${taskName(task)}` };
    } else if (how === "then") {
      yield { k: "local", say: `loads the data for report ${n}`, line: "load" };
      yield { k: "rmw", v: "open", f: (x) => num(x) - 1, line: "render", say: `renders report ${n}` };
    } else {
      yield { k: "rmw", v: how === "split" ? "data queue" : "queue", f: (x) => [...words(x), `D${n}`].join(" "), line: "submit", say: `submits the data for report ${n} as a new task` };
      yield { k: "when", ok: (m) => m[`data ${n}`] === true, why: `in get(): waits for the data for report ${n}`, line: "render", say: "has its data" };
      yield { k: "rmw", v: "open", f: (x) => num(x) - 1, line: "render", say: `renders report ${n}` };
    }
    t.locals.task = null;
  }
}
const poolCode = (how: string): CodeLine[] => {
  const size = how === "three" ? 3 : 2;
  const pool = how === "virtual" ? "ExecutorService pool = Executors.newVirtualThreadPerTaskExecutor();" : how === "queue" ? "ExecutorService pool = new ThreadPoolExecutor(2, 2, …, queueOf(10_000));" : `ExecutorService pool = Executors.newFixedThreadPool(${size});`;
  const head = [L(pool, "pool"), ...(how === "split" ? [L("ExecutorService dataPool = Executors.newFixedThreadPool(2);", "pool2")] : []), L("")];
  if (how === "then") return [...head, L("CompletableFuture<Report> build(int id) {"), L("  return CompletableFuture"), L("    .supplyAsync(() -> loadData(id), pool)", "load"), L("    .thenApply(data -> render(data));   // nobody waits", "render"), L("}")];
  return [...head, L("Report build(int id) {              // runs in the pool"), L(`  Future<Data> data = ${how === "split" ? "dataPool" : "pool"}.submit(() -> loadData(id));`, "submit"), L("  return render(data.get());        // waits here", "render"), L("}"), L("Data loadData(int id) { … }         // runs in the pool", "load")];
};
const poolLock: Scenario = {
  id: "pool",
  title: "The pool that waits for itself",
  pattern: "Thread pool deadlock",
  goal: "Three reports start at once. Each asks the same thread pool to load its data, and waits for it. Now nothing moves: no error, no CPU, just silence. Get all three reports out.",
  hint: "Who should load the data, if every thread of the pool is waiting for data?",
  win: "A task no longer waits for a task behind it in the same queue. Either the data has threads of its own, or nobody waits: the thread that loads the data goes on with the report.",
  settings: [S.pool],
  goals: [{ label: "All three reports are finished", types: ["stuck"] }],
  fixes: { stuck: { fix: "Don’t wait inside a pool for work that only the same pool can do.", key: "pool" } },
  build: (c) => {
    const how = c.pool;
    const names = how === "virtual" ? Array.from({ length: REPORTS * 2 }, (_, i) => `Virtual ${i + 1}`) : Array.from({ length: how === "three" ? 3 : 2 }, (_, i) => `Pool ${i + 1}`);
    const threads = names.map((name) => ({ name, body: (t: Thread) => poolThread(t, how, "queue") }));
    if (how === "split") threads.push(...[1, 2].map((i) => ({ name: `Data ${i}`, body: (t: Thread) => poolThread(t, how, "data queue") })));
    return {
      code: poolCode(how),
      vars: { queue: "R1 R2 R3", ...(how === "split" ? { "data queue": "" } : {}), open: REPORTS, "data 1": false, "data 2": false, "data 3": false },
      view: (m) => [
        { name: "in the queue", value: words(m.queue).map((x) => (x[0] === "R" ? `report ${x[1]}` : `data ${x[1]}`)).join(", ") || "nothing" },
        ...(how === "split" ? [{ name: "in dataPool’s queue", value: words(m["data queue"]).map((x) => `data ${x[1]}`).join(", ") || "nothing" }] : []),
        { name: "reports finished", value: `${REPORTS - num(m.open)} of ${REPORTS}` },
      ],
      threads,
      check: (e) => (e.stuck ? { type: "stuck", text: `Every thread of the pool holds a report and waits for its data. The data waits in the queue for a free thread. ${REPORTS - num(e.mem.open)} of ${REPORTS} reports are finished.` } : null),
    };
  },
};

/* the doubly linked list of a LinkedHashMap, pointer by pointer */
const KEYS = ["1", "2", "3", "4"];
const at = (x: Val, side: string) => `${show(x)}.${side}`;
function* unlink(k: string, line = "unlink"): Body {
  const b = yield { k: "read", v: at(k, "prev"), line, say: `looks who comes before ${k}` };
  const a = yield { k: "read", v: at(k, "next"), line, say: `looks who comes after ${k}` };
  yield { k: "write", v: b === null ? "head" : at(b, "next"), x: a, line, say: `takes ${k} out: ${b === null ? "the list now starts with" : `after ${show(b)} comes`} ${a === null ? "nothing" : show(a)}` };
  yield { k: "write", v: a === null ? "tail" : at(a, "prev"), x: b, line, say: `takes ${k} out: ${a === null ? "the list now ends with" : `before ${show(a)} comes`} ${b === null ? "nothing" : show(b)}` };
}
function* append(k: string, line = "append"): Body {
  const last = yield { k: "read", v: "tail", line, say: "looks for the end of the list" };
  yield { k: "write", v: at(k, "prev"), x: last, line, say: `${k} remembers ${last === null ? "nothing" : show(last)} as the one before it` };
  yield { k: "write", v: at(k, "next"), x: null, line, say: `${k} is the last one now` };
  yield { k: "write", v: last === null ? "head" : at(last, "next"), x: k, line, say: last === null ? `the list starts with ${k}` : `after ${show(last)} comes ${k}` };
  yield { k: "write", v: "tail", x: k, line, say: `the list ends with ${k}` };
}
function walk(m: Readonly<Record<string, Val>>): { keys: string[]; loop: boolean } {
  const keys: string[] = [];
  for (let k = m.head; k !== null; k = m[at(k, "next")]) {
    if (keys.includes(String(k))) return { keys, loop: true };
    keys.push(String(k));
  }
  return { keys, loop: false };
}
function* lruGet(how: string, k: string): Body {
  if (how === "buffer") return void (yield { k: "rmw", v: "reads", f: (x) => `${show(x)}${k}`, line: "note", say: `notes that ${k} was read` });
  if (how === "read") yield { k: "lockShared", l: "the lock", line: "gLock" };
  if (how === "write") yield { k: "lock", l: "the lock", line: "gLock", say: "takes the write lock" };
  if (yield { k: "read", v: `in.${k}`, line: "find", say: `looks for ${k} in the map` }) {
    yield* unlink(k);
    yield* append(k);
  }
  if (how === "read") yield { k: "unlockShared", l: "the lock", line: "gEnd" };
  if (how === "write") yield { k: "unlock", l: "the lock", line: "gEnd", say: "gives the write lock back" };
}
function* lruPut(how: string, k: string): Body {
  yield { k: "lock", l: "the lock", line: "pLock", say: "takes the write lock" };
  if (how === "buffer") for (const x of show(yield { k: "rmw", v: "reads", f: () => "", line: "drain", say: "takes the notes about reads" })) {
    yield* unlink(x);
    yield* append(x);
  }
  yield { k: "write", v: `in.${k}`, x: true, line: "pAdd", say: `puts ${k} into the map` };
  yield* append(k, "pAdd");
  const old = yield { k: "read", v: "head", line: "evict", say: "looks for the oldest entry" };
  if (old !== null) {
    yield* unlink(String(old), "evict");
    yield { k: "write", v: `in.${show(old)}`, x: false, line: "evict", say: `throws ${show(old)} out of the map` };
  }
  yield { k: "unlock", l: "the lock", line: "pEnd", say: "gives the write lock back" };
}
const lruCode = (how: string): CodeLine[] => {
  const map = L(how === "chm" ? "Map<K, Node> map = new ConcurrentHashMap<>();  // room for 3" : "Map<K, Node> map = new HashMap<>();   // room for 3");
  const touch = [L("  unlink(p);              // move p to the end:", "unlink"), L("  addLast(p);             // it was used last", "append")];
  const get =
    how === "buffer"
      ? [L("  Node p = map.get(key);"), L("  reads.offer(p);         // sorted in later", "note"), L("  return p.value;")]
      : [...(how === "chm" ? [] : [L(how === "read" ? "  lock.readLock().lock();" : "  lock.writeLock().lock();", "gLock")]), L("  Node p = map.get(key);  // null: not in the cache", "find"), ...touch, ...(how === "chm" ? [] : [L(how === "read" ? "  lock.readLock().unlock();" : "  lock.writeLock().unlock();", "gEnd")]), L("  return p.value;")];
  return [
    how === "buffer" ? L("Map<K, Node> map = new ConcurrentHashMap<>();  // room for 3") : map,
    L(""),
    L("V get(K key) {"),
    ...get,
    L("}"),
    L("void put(K key, V value) {"),
    L("  lock.writeLock().lock();", "pLock"),
    ...(how === "buffer" ? [L("  for (Node p; (p = reads.poll()) != null; ) {", "drain"), L("    unlink(p);", "unlink"), L("    addLast(p);", "append"), L("  }")] : []),
    L("  map.put(key, new Node(key, value));   // and addLast()", "pAdd"),
    L("  if (map.size() > 3) removeFirst();    // the oldest", "evict"),
    L("  lock.writeLock().unlock();", "pEnd"),
    L("}"),
  ];
};
const lruCache: Scenario = {
  id: "lru",
  title: "The cache that loses its place",
  pattern: "Thread-safe LRU cache",
  goal: "An LRU cache: a map, and a list that keeps the entries in order of use. Reads take the read lock, so many can run at once. After a few days the list has holes, and some entries are never thrown out. Make it safe.",
  hint: "get() only reads. Or does it?",
  win: "In an LRU cache every get() moves an entry, so it writes. It needs the exclusive lock, or it leaves a note that is sorted in later under the lock. The second way is how Caffeine stays fast.",
  settings: [S.lru],
  goals: [{ label: "Map and list hold the same three entries", types: ["broken"] }],
  fixes: { broken: { fix: "Treat get() as a write: it changes the list.", key: "lru" } },
  build: (c) => {
    const vars: Record<string, Val> = { head: "1", tail: "3", reads: "" };
    KEYS.forEach((k, i) => Object.assign(vars, { [`${k}.prev`]: i === 1 || i === 2 ? KEYS[i - 1] : null, [`${k}.next`]: i < 2 ? KEYS[i + 1] : null, [`in.${k}`]: i < 3 }));
    return {
      code: lruCode(c.lru),
      vars,
      view: (m) => {
        const w = walk(m);
        return [
          { name: "map", value: KEYS.filter((k) => m[`in.${k}`]).join(", ") },
          { name: "list, oldest first", value: w.keys.join(" → ") + (w.loop ? " → round and round" : ""), bad: w.loop },
          ...(c.lru === "buffer" ? [{ name: "reads to sort in", value: [...show(m.reads)].join(", ") || "none" }] : []),
        ];
      },
      threads: [
        { name: "get(1)", body: () => lruGet(c.lru, "1") },
        { name: "get(2)", body: () => lruGet(c.lru, "2") },
        { name: "put(4)", body: () => lruPut(c.lru, "4") },
      ],
      check: (e) => {
        const w = walk(e.mem);
        const map = KEYS.filter((k) => e.mem[`in.${k}`]);
        if (!w.loop && w.keys.length === 3 && map.length === 3 && map.every((k) => w.keys.includes(k)) && e.mem.tail === w.keys[2]) return null;
        const lost = map.filter((k) => !w.keys.includes(k));
        return { type: "broken", text: `Two threads moved entries at the same time. ${w.loop ? "The list now runs in a circle, so whoever walks along it never comes back." : lost.length ? `Entry ${lost.join(" and ")} is in the map, but no longer in the list, so it can never be thrown out.` : "Map and list no longer agree on what is in the cache."}` };
      },
    };
  },
};

function* allow(t: Thread, how: string): Body {
  if (how === "sync") yield { k: "lock", l: "the lock", line: "lock", say: "takes the lock" };
  for (;;) {
    const n = yield { k: "read", v: "tokens", line: "check" };
    t.locals.t = n;
    if (n === 0) {
      t.locals.allowed = false;
      break;
    }
    if (how === "cas") {
      if (!(yield { k: "cas", v: "tokens", from: n, to: num(n) - 1, line: "take" })) continue;
    } else if (how === "getdec") yield { k: "rmw", v: "tokens", f: (x) => num(x) - 1, line: "take" };
    else {
      const m = yield { k: "read", v: "tokens", line: "take" };
      yield { k: "write", v: "tokens", x: num(m) - 1, line: "take" };
    }
    t.locals.allowed = true;
    break;
  }
  if (how === "sync") yield { k: "unlock", l: "the lock", line: "unlock", say: "gives the lock back" };
  else yield { k: "local", say: t.locals.allowed ? "is let through" : "is turned away", line: t.locals.allowed ? "yes" : "check" };
}
const limitCode = (how: string): CodeLine[] => {
  if (how === "cas") return [L("final AtomicInteger tokens = new AtomicInteger(2);"), L(""), L("boolean allow() {"), L("  int t;"), L("  do {"), L("    t = tokens.get();"  , "check"), L("    if (t == 0) return false;"), L("  } while (!tokens.compareAndSet(t, t - 1));", "take"), L("  return true;", "yes"), L("}")];
  if (how === "getdec") return [L("final AtomicInteger tokens = new AtomicInteger(2);"), L(""), L("boolean allow() {"), L("  if (tokens.get() == 0) return false;", "check"), L("  tokens.decrementAndGet();", "take"), L("  return true;", "yes"), L("}")];
  return [L(how === "volatile" ? "volatile int tokens = 2;" : "int tokens = 2;"), L(""), L(how === "sync" ? "synchronized boolean allow() {" : "boolean allow() {", how === "sync" ? "lock" : undefined), L("  if (tokens == 0) return false;", "check"), L("  tokens--;", "take"), L("  return true;", how === "sync" ? "unlock" : "yes"), L("}")];
};
const rateLimiter: Scenario = {
  id: "limit",
  title: "One request too many",
  pattern: "Rate limiter",
  goal: "The partner bank allows two calls per second. Two tokens are left, three requests come in at once, and sometimes all three get through. Never let a third one pass.",
  hint: "Between looking at the tokens and taking one there is a gap.",
  win: "Looking and taking are one step. compareAndSet takes the token only if nobody has changed the number since you looked, and otherwise looks again.",
  settings: [S.limit],
  goals: [
    { label: "Never more than two get through", types: ["over"] },
    { label: "Both tokens are used", types: ["under"] },
  ],
  fixes: { over: { fix: "Take the token only if the number is still the one you checked: compareAndSet, or a lock around both.", key: "limit" }, under: { fix: "Try again when somebody else was faster.", key: "limit" } },
  build: (c) => ({
    code: limitCode(c.limit),
    vars: { tokens: 2 },
    fair: c.limit === "cas" ? 12 : undefined,
    threads: [1, 2, 3].map((i) => ({ name: `Request ${i}`, body: (t: Thread) => allow(t, c.limit) })),
    check: (e) => {
      const n = e.locals.filter((l) => l.allowed).length;
      return n > 2 ? { type: "over", text: "Three requests got through, and the limit was two. Somebody checked the tokens before somebody else had taken theirs." } : n < 2 ? { type: "under", text: `Only ${n} got through, though there were two tokens.` } : null;
    },
  }),
};

const SEATS = [["Anna", 1], ["Ben", 2], ["Chloe", 1]] as const;
function* book(t: Thread, how: string, who: string, server: number): Body {
  const lock = how === "sync" || how === "seatLock" ? `${how === "sync" ? "book()" : "seat 12A"} on server ${server}` : null;
  if (lock) yield { k: "lock", l: lock, line: "lock" };
  let free: Val;
  if (how === "update" || how === "unique") {
    const old = yield { k: "rmw", v: "12A", f: (x) => x ?? who, line: "write", say: how === "update" ? "takes the seat, if it is still free" : "tries to insert a booking for 12A" };
    free = old === null;
  } else {
    free = (yield { k: "read", v: "12A", line: "look", say: "asks the database who has 12A" }) === null;
    if (free) yield { k: "write", v: "12A", x: who, line: "write", say: `writes ${who} next to 12A` };
  }
  t.locals.ticket = free ? "12A" : "none";
  yield { k: "local", say: free ? `sends ${who} a ticket for 12A` : `tells ${who} that the seat is taken`, line: free ? "mail" : how === "update" || how === "unique" ? "taken" : "look" };
  if (lock) yield { k: "unlock", l: lock, line: "end" };
}
const bookCode = (how: string): CodeLine[] => {
  const mail = L("  mail.sendTicket(user, seat);", "mail");
  if (how === "update") return [L("void book(String seat, String user) {"), L("  int rows = db.update(\"UPDATE seats SET owner = ? \" +", "write"), L("      \"WHERE id = ? AND owner IS NULL\", user, seat);"), L("  if (rows == 0) throw new SeatTaken();", "taken"), mail, L("}")];
  if (how === "unique") return [L("// bookings has UNIQUE (seat)"), L("void book(String seat, String user) {"), L("  try {"), L("    db.update(\"INSERT INTO bookings …\", seat, user);", "write"), L("  } catch (DuplicateKeyException e) {"), L("    throw new SeatTaken();", "taken"), L("  }"), mail, L("}")];
  const body = [L("  if (db.ownerOf(seat) != null) throw new SeatTaken();", "look"), L("  db.setOwner(seat, user);", "write"), mail];
  if (how === "seatLock") return [L("ConcurrentHashMap<String, Lock> locks;       // on 2 servers"), L(""), L("void book(String seat, String user) {"), L("  Lock l = locks.computeIfAbsent(seat, s -> new ReentrantLock());"), L("  l.lock();", "lock"), ...body, L("  l.unlock();", "end"), L("}")];
  return [L("// runs on 2 servers, with one database"), L(how === "sync" ? "synchronized void book(String seat, String user) {" : "void book(String seat, String user) {", how === "sync" ? "lock" : undefined), ...body, L("}", how === "sync" ? "end" : undefined)];
};
const booking: Scenario = {
  id: "booking",
  title: "Seat 12A, sold twice",
  pattern: "Booking race",
  goal: "Three people want seat 12A at the same moment. The booking service runs on two servers, and sometimes two people get a ticket. Sell the seat exactly once.",
  hint: "Where do the two servers meet?",
  win: "The database decides, because it is the one place that both servers share. A lock in Java only ever counts for one JVM.",
  settings: [S.book],
  goals: [{ label: "Exactly one person gets the seat", types: ["double"] }],
  fixes: { double: { fix: "Let the database check and write in one step, and look at what it answers.", key: "book" } },
  build: (c) => ({
    code: bookCode(c.book),
    vars: { "12A": null },
    view: (m) => [{ name: "12A in the database", value: m["12A"] === null ? "free" : show(m["12A"]) }],
    threads: SEATS.map(([who, server]) => ({ name: `${who} · server ${server}`, body: (t: Thread) => book(t, c.book, who, server) })),
    check: (e) => {
      const got = SEATS.filter((_, i) => e.locals[i].ticket === "12A").map(([who]) => who);
      return got.length === 1 ? null : { type: "double", text: `${got.length > 2 ? "All three" : got.join(" and ")} got a ticket for 12A. Each of them looked while the seat was still free.` };
    },
  }),
};

const shipIt: Scenario = {
  id: "ship-it",
  title: "Ship it: the nightly settlement",
  pattern: "Everything together",
  goal: "Two workers settle payments, a monitor reports every second, and main stops the monitor at the end. In code review you find four problems from this lab in one class. Fix them all.",
  hint: "Go through what the threads share, one by one: two accounts, the fee wallet, the counter and the flag.",
  win: "For each thing that threads share you can now say what protects it. That is the review question for every class like this one.",
  settings: [S.order, S.create, S.count, S.stop],
  goals: [
    { label: "Every transfer finishes, and no money is lost", types: ["deadlock", "money", "endless"] },
    { label: "Every fee lands in the fee wallet", types: ["lost-fee"] },
    { label: "Every payment is counted", types: ["lost"] },
    { label: "The monitor stops", types: ["late"] },
  ],
  fixes: {
    deadlock: { fix: "Take the two locks in the same order everywhere.", key: "order" },
    endless: { fix: "Wait a random time before trying again.", key: "order" },
    money: { fix: "Change both balances while holding both locks.", key: "order" },
    "lost-fee": { fix: "Look and create in one call: computeIfAbsent.", key: "create" },
    lost: { fix: "Make the increment one step.", key: "count" },
    late: { fix: "Make the flag volatile.", key: "stop" },
  },
  build: (c) => {
    // the pieces share one screen, so each keeps only what it needs
    const only = (code: CodeLine[]) => code.filter((l) => l.text !== "");
    return {
      code: [...only(transferCode(c.order)), L(""), ...only(depositCode(c.create)).map((l) => ({ ...l, text: l.text.replace("(String user, int amount)", "(String user, int fee)").replace("w.add(amount); ", "w.add(fee);    ").replace("void deposit", "void addFee") })), L(""), ...only(countCode(c.count)), L(""), ...only(stopCode(c.stop, "report(count);"))],
      vars: { Shop: 100, Bank: 100, wallet: null, W1: 0, W2: 0, count: 0, running: true, finished: 0 },
      volatile: ["wallet", "W1", "W2", "finished", ...(c.stop === "volatile" ? ["running"] : []), ...(["volatile", "getset", "atomic"].includes(c.count) ? ["count"] : [])],
      weak: true,
      fair: 14,
      maxSteps: 400,
      view: (m) => [
        { name: "Shop", value: show(m.Shop) },
        { name: "Bank", value: show(m.Bank) },
        { name: "wallets.get(“fees”)", value: m.wallet === null ? "null" : `${show(m.wallet)}: ${show(m[String(m.wallet)])}` },
        { name: "count", value: show(m.count) },
        { name: "running", value: show(m.running) },
      ],
      threads: [
        ...([["Worker 1", "Shop", "Bank", 30, 3, "W1"], ["Worker 2", "Bank", "Shop", 50, 11, "W2"]] as const).map(([name, from, to, amount, pause, wallet]) => ({
          name,
          *body(t: Thread): Body {
            yield* transfer(t, c.order, from, to, amount, pause);
            yield* deposit(t, c.create, wallet, 1);
            yield* count(t, c.count);
            yield { k: "rmw", v: "finished", f: (x) => num(x) + 1, line: "stop", say: "is finished" } satisfies Op;
          },
        })),
        { name: "Monitor", daemon: true, body: (t) => untilStopped(t, c.stop, "writes a report") },
        {
          name: "Main",
          *body(t) {
            yield { k: "when", ok: (m) => m.finished === 2, why: "in join(): waits for both workers", line: "stop", say: "knows that both workers are finished" };
            yield* stop(t, c.stop);
          },
        },
      ],
      check: (e) => {
        if (num(e.mem.finished) < 2) return { type: "deadlock", text: "Each worker holds one account and needs the other’s. Neither can ever go on, and main waits for both." };
        const money = moneyBad(e, "Shop", "Bank", 200);
        if (money) return money;
        const fees = num(e.mem[String(e.mem.wallet)]);
        if (fees !== 2) return { type: "lost-fee", text: `Two fees were charged, and the fee wallet shows ${fees}. The other one went into a second wallet that isn’t in the map.` };
        if (e.mem.count !== 2) return { type: "lost", text: `Two payments were settled, and the counter says ${show(e.mem.count)}.` };
        if (e.failed.length) return { type: "late", text: "Main has set running to false, and the monitor never sees it." };
        return e.stuck || e.endless ? { type: "endless", text: "The program never ends." } : null;
      },
    };
  },
};

export const SCENARIOS: readonly Scenario[] = [lostUpdate, stopFlag, getOrCreate, publication, transfers, boundedQueue, takeTurns, poolLock, lruCache, rateLimiter, booking, shipIt];
export const scenario = (id: string): Scenario => SCENARIOS.find((s) => s.id === id) ?? SCENARIOS[0];
export const startCfg = (s: Scenario): Cfg => Object.fromEntries(s.settings.map((x) => [x.key, x.options[0][0]]));
