/** The Threads Lab challenges as questions with a few moves. What a move does was read off the simulation. */
import { advise, stripOf, type CaseSpec, type CaseTopic, type Move } from "../cases/cases.ts";
import { CHALLENGES, ORDERS, codeOf, orderOf, report } from "./lab.ts";
import { scenario, startCfg, type Cfg } from "./programs.ts";
import { replay } from "./vm.ts";

const move = (key: string, value: string, label: string): Move<object> => ({ label, patch: { [key]: value }, on: "code", chip: value });

const MOVES: Record<string, Move<object>> = {
  countVolatile: move("count", "volatile", "Make the field volatile"),
  countGetSet: move("count", "getset", "Use an AtomicInteger: get(), then set()"),
  countAtomic: move("count", "atomic", "Use AtomicInteger.incrementAndGet()"),
  countSync: move("count", "sync", "Make the method synchronized"),
  stopSleep: move("stop", "sleep", "Sleep a little in every round"),
  stopWriter: move("stop", "lockWrite", "Make stop() synchronized"),
  stopVolatile: move("stop", "volatile", "Make the flag volatile"),
  syncMap: move("create", "syncMap", "Use Collections.synchronizedMap"),
  ignored: move("create", "ignored", "Call putIfAbsent instead of put"),
  compute: move("create", "compute", "Use computeIfAbsent"),
  local: move("publish", "local", "Finish the object in a local variable first"),
  ref: move("publish", "ref", "Use an AtomicReference, without a lock"),
  dclVolatile: move("publish", "volatile", "Make the field volatile"),
  holder: move("publish", "holder", "Move it into a static holder class"),
  reentrant: move("order", "reentrant", "Use ReentrantLock instead of synchronized"),
  virtual: move("order", "virtual", "Run each transfer on a virtual thread"),
  byId: move("order", "id", "Always lock the account with the lower ID first"),
  tryLock: move("order", "try", "Use tryLock; if it fails, give the first lock back"),
  sleepWait: move("guard", "sleep", "Replace wait() with a loop that sleeps"),
  while: move("guard", "while", "Check again after waking up: while instead of if"),
  notifyAll: move("wake", "all", "Call notifyAll() instead of notify()"),
  abq: move("queue", "abq", "Use an ArrayBlockingQueue"),
  turnSleep: move("turn", "sleep", "Let B and C start a little later with sleep()"),
  latch: move("turn", "latch", "Let each wait for a CountDownLatch of the one before"),
  semaphores: move("turn", "sem", "Give each thread a semaphore, and release the next one"),
  monitor: move("turn", "monitor", "Keep a turn variable, with wait() and notifyAll()"),
  three: move("pool", "three", "Give the pool a third thread"),
  longer: move("pool", "queue", "Give the pool a longer queue"),
  split: move("pool", "split", "Load the data in a second pool"),
  then: move("pool", "then", "Use thenApply instead of waiting in get()"),
  chm: move("lru", "chm", "Use a ConcurrentHashMap, and no lock in get()"),
  exclusive: move("lru", "write", "Take the exclusive lock in get(), too"),
  buffer: move("lru", "buffer", "Only note the read in get(), and sort it in later"),
  tokensVolatile: move("limit", "volatile", "Make the tokens volatile"),
  getDec: move("limit", "getdec", "Use an AtomicInteger: get(), then decrementAndGet()"),
  cas: move("limit", "cas", "Take the token with compareAndSet, in a loop"),
  limitSync: move("limit", "sync", "Make allow() synchronized"),
  bookSync: move("book", "sync", "Make book() synchronized"),
  seatLock: move("book", "seatLock", "Keep one lock per seat in a ConcurrentHashMap"),
  update: move("book", "update", "UPDATE … WHERE owner IS NULL, and count the rows"),
  unique: move("book", "unique", "INSERT the booking, with a unique key on the seat"),
};

const spec = (hurt: string, moves: CaseSpec["moves"]): CaseSpec => ({ map: "code", hurt: { code: hurt }, moves });
const SPECS: Record<string, CaseSpec> = {
  count: spec("counts too few", [
    ["countVolatile", "Everybody sees the newest number now. Two threads can still read the same one before either writes."],
    ["countGetSet", "Each call is atomic. The gap between the two calls is still there."],
    "countAtomic",
    "countSync",
  ]),
  stop: spec("goes on for ever", [
    ["stopSleep", "The Java specification says it outright: sleep() doesn’t make a thread read a field again."],
    ["stopWriter", "A lock only helps when both sides take the same one. The worker reads without it."],
    "stopVolatile",
  ]),
  create: spec("two wallets for one user", [
    ["syncMap", "ConcurrentHashMap was thread-safe already. The gap is between get() and put()."],
    ["ignored", "Only one wallet goes in now. But the loser goes on with its own, which isn’t in the map: putIfAbsent returns the one that is, and this code doesn’t look."],
    "compute",
  ]),
  publish: spec("rate 0", [
    ["local", "It looks safer, but it’s the same two writes: the fields and the reference. Another thread may still see the reference first."],
    ["ref", "Nobody sees half an object now. But without the lock, two threads can both find nothing and load the rates."],
    "dclVolatile",
    "holder",
  ]),
  transfer: spec("both hang", [
    ["reentrant", "Another kind of lock, taken in the same order: the circle is still there."],
    ["virtual", "A virtual thread that waits costs less. It still waits for ever."],
    "byId",
    "tryLock",
  ]),
  queue: spec("crashes, or hangs", [["sleepWait", "sleep() keeps the lock, and wait() gives it back. So the thread that could help never gets in."], "while", "notifyAll", "abq"]),
  turns: spec("prints in any order", [
    ["turnSleep", "It often works, and that’s the trap. sleep() promises a minimum, and says nothing about who runs next."],
    ["latch", "The first round is right. A latch opens once and stays open, so the second round has nothing to wait for."],
    "semaphores",
    "monitor",
  ]),
  pool: spec("waits for itself", [
    ["three", "Three reports, three threads: the new thread takes the third report, and waits, too."],
    ["longer", "The queue isn’t full. What’s in it needs a thread, and there is none."],
    "split",
    "then",
  ]),
  lru: spec("list has holes", [["chm", "The map is safe now. The list beside it is worse off than before, because nothing protects it."], "exclusive", "buffer"]),
  limit: spec("lets too many in", [
    ["tokensVolatile", "Everybody sees the right number. Three of them can see it at the same moment."],
    ["getDec", "No token gets lost any more. But a request still checks first and takes later."],
    "cas",
    "limitSync",
  ]),
  booking: spec("two owners", [
    ["bookSync", "Anna and Chloe are on the same server, so they take turns now. Ben is on the other one, where the lock is a different object."],
    ["seatLock", "A finer lock, in the same place: each server has a map of its own, so each has its own lock for 12A."],
    "update",
    "unique",
  ]),
  "ship-it": spec("four problems", ["byId", "compute", "countAtomic", "stopVolatile", ["reentrant", "Another kind of lock, taken in the same order."], ["countVolatile", "Two threads can still read the same number."]]),
};

const cfgOf = (id: string, applied: readonly string[]): Cfg => Object.assign({}, startCfg(scenario(id)), ...applied.map((m) => MOVES[m].patch));
const ALL = Array.from({ length: ORDERS }, (_, i) => i + 1);

export const threadCases: CaseTopic = {
  noun: "order",
  plural: "orders",
  nodes: { code: "The class" },
  challenges: CHALLENGES,
  specs: SPECS,
  moves: MOVES,
  run(id, applied) {
    const s = scenario(id);
    const cfg = cfgOf(id, applied);
    const r = report(id, cfg);
    const bad = new Set(r.orders.flatMap((o, i) => (o ? [i + 1] : [])));
    const problems = r.troubles.map((t) => ({ problem: t.text, fix: s.fixes[t.type].fix, key: s.fixes[t.type].key }));
    return {
      won: r.broken === 0,
      checks: r.goals.map((g) => ({ label: g.label, ok: g.ok, now: g.ok ? undefined : `wrong in ${g.wrong} of ${ORDERS}` })),
      strips: [stripOf(`${ORDERS} orders the threads could run in, and how many end well`, ALL, bad, ORDERS)],
      code: codeOf(s, cfg).map(({ text, changed }) => ({ text, changed })),
      ...advise(SPECS[id], MOVES, applied, problems),
      example: r.troubles[0]?.seed ?? null,
    };
  },
  story(id, applied, who) {
    const cfg = cfgOf(id, applied);
    const program = scenario(id).build(cfg);
    const m = replay(program, orderOf(id, cfg, who));
    const bad = m.result();
    const trace = m.end().stuck ? [...m.trace, ...m.stuckSteps()] : m.trace;
    const lanes = program.threads.map((t) => t.name);
    return {
      title: `Order ${who}, ${bad ? "which goes wrong" : "which ends well"}`,
      lanes,
      steps: [
        ...trace.map((x) => ({ who: x.who === null ? "Memory" : lanes[x.who], what: x.text, tone: (x.kind === "fail" ? "bad" : "") as "bad" | "", lane: x.who ?? undefined })),
        { who: "In the end", what: bad?.text ?? "Everything is right.", tone: bad ? ("bad" as const) : ("fix" as const) },
      ],
    };
  },
};
