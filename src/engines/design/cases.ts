/** The Design Lab challenges as questions with a few moves. What a move does was read off the runs. */
import { advise, stripOf, type CaseSpec, type CaseTopic, type Move, type Strip } from "../cases/cases.ts";
import type { Cfg } from "./kit.ts";
import { CHALLENGES, RUNS, report, rowsOf, stepsOf, troublesLeft, wishLabel } from "./lab.ts";
import { problem, startCfg } from "./problems.ts";

const move = (key: string, value: string, label: string): Move<object> => ({ label, patch: { [key]: value }, on: "code", chip: value });

const MOVES: Record<string, Move<object>> = {
  feeCopy: move("fee", "copy", "Correct the truck price in the display"),
  feeTable: move("fee", "table", "Move all prices into one PriceTable"),
  feeStrategy: move("fee", "strategy", "Let both ask a Pricing interface"),
  moneyRound: move("money", "round", "Round each share to two decimals"),
  moneyCents: move("money", "cents", "Count in whole cents, as a long"),
  moneyRest: move("money", "rest", "Count in cents, and hand out the rest"),
  splitRule: move("split", "rule", "Make each way to split a class, behind an interface"),
  statusSetter: move("status", "setter", "Replace the booleans with an enum"),
  statusChecked: move("status", "checked", "An enum that knows which step may follow"),
  statusObjects: move("status", "objects", "One class per state"),
  ruleAdded: move("rule", "added", "Add the missing check to FeeJob"),
  ruleHelper: move("rule", "helper", "Put the check into a helper class"),
  ruleInside: move("rule", "inside", "Move it into the Wallet, and remove the setter"),
  keyEquals: move("key", "equals", "Write equals() for Seat"),
  keyMutable: move("key", "mutable", "Write equals() and hashCode(), with a setter for moving"),
  keyRecord: move("key", "record", "Make Seat a record"),
  extrasAll: move("extras", "all", "Write the missing subclasses"),
  extrasFlags: move("extras", "flags", "Put switches into the base class"),
  extrasWrap: move("extras", "wrap", "Wrap a sender in another sender"),
  tellCatch: move("tell", "catch", "Put a try/catch around each call"),
  tellList: move("tell", "list", "Loop over a list of listeners"),
  tellSafe: move("tell", "safe", "Listeners, and catch each one’s error on its own"),
  timeStatic: move("time", "static", "Use a static clock that tests can set"),
  timeParam: move("time", "param", "Pass “now” in as a parameter"),
  timeClock: move("time", "clock", "Pass a Clock into the constructor"),
  bankGiven: move("bank", "given", "Pass the bank in, as an interface"),
  winAdded: move("win", "added", "Add the missing diagonal to the list"),
  winScan: move("win", "scan", "Check the lines through the last move"),
  winCount: move("win", "count", "Keep a counter for every line"),
  parkVolatile: move("park", "volatile", "Make the field volatile"),
  parkGate: move("park", "gate", "Make enter() synchronized"),
  parkCas: move("park", "cas", "Take the spot with compareAndSet"),
  parkQueue: move("park", "queue", "Take spots from a ConcurrentLinkedQueue"),
  settlePairs: move("settle", "pairs", "Net what two people owe each other"),
  settleDrop: move("settle", "drop", "Net them, and forget small amounts"),
  settleNet: move("settle", "net", "Keep one balance per person, and match them"),
  singleEnum: move("single", "enum", "Make it an enum Singleton"),
  singleReset: move("single", "reset", "Add a reset() for the tests"),
  singlePlain: move("single", "plain", "Make it in Main, and pass it on"),
  planServer: move("first", "server", "Set up Spring and a database first"),
  planCore: move("first", "core", "Get one flow running first, in memory"),
  planAsk: move("ask", "five", "Ask questions for the first five minutes"),
};

const spec = (hurt: string, moves: CaseSpec["moves"], left?: string): CaseSpec => ({ map: "code", hurt: { code: hurt }, moves, left });
const SPECS: Record<string, CaseSpec> = {
  fee: spec("two prices for one truck", [
    ["feeCopy", "Right again, until the next change. The prices are still in two classes, and the weekend tariff opens both."],
    ["feeTable", "A good step: one place, so they can’t disagree. For a new number that’s all you need. But the weekend tariff is another rule, so it opens the class that works."],
    "feeStrategy",
  ]),
  split: spec("a cent is missing", [
    ["moneyRound", "The amounts look better now. Three times 33.33 is still 99.99."],
    ["moneyCents", "Whole numbers are right for money. But a division drops the rest, and nobody pays it."],
    "moneyRest",
    "splitRule",
  ]),
  status: spec("shipped and cancelled", [["statusSetter", "One state at a time now. But the setter takes any state after any other, so an unpaid order can still be shipped."], "statusChecked", "statusObjects"]),
  rule: spec("minus 40 in a wallet", [
    ["ruleAdded", "All three check now. The next rule goes into all three again, and the fourth caller will forget it."],
    ["ruleHelper", "The rule has one home. But the data has another, setBalance() is still open to all, and a new rule opens both classes."],
    "ruleInside",
  ]),
  key: spec("the set can’t find it", [
    ["keyEquals", "Half of it. A HashSet asks for hashCode() first, and that still differs, so equals() never gets its turn."],
    ["keyMutable", "It works until somebody moves: the object changes, but the set has filed it under the old hash."],
    "keyRecord",
  ]),
  extras: spec("no class for this mix", [
    ["extrasAll", "Now every mix has its class: eight for two channels and two extras. The next extra doubles them."],
    ["extrasFlags", "No more missing mixes, and far fewer classes. But each new extra opens the base class that every channel depends on."],
    "extrasWrap",
  ]),
  tell: spec("no mail, no order", [
    ["tellCatch", "The orders are safe now. But OrderService knows everyone who’s interested, and grows with each new one."],
    ["tellList", "It no longer knows them by name. But an exception from one listener still ends the loop, and the order."],
    "tellSafe",
  ]),
  clock: spec("red after 20:00", [["timeStatic", "It works for one test at a time. Two that run side by side share this one field."], "timeClock", "timeParam", "bankGiven"]),
  win: spec("a line is missing", [["winAdded", "Right for 3 × 3. For 5 × 5 there would be twelve lines of five numbers each, so the class has to be opened."], "winScan", "winCount"]),
  gate: spec("two cars, one spot", [
    ["parkVolatile", "Both gates see the newest value. At that moment, the newest value is: free."],
    ["parkGate", "The lock belongs to the gate, and there are two gates. Lock what they share instead."],
    "parkCas",
    "parkQueue",
  ]),
  settle: spec("too many payments", [
    ["settlePairs", "Fewer payments. But if Anna owes Ben, and Ben owes Chloe the same, there are still two payments where one would do."],
    ["settleDrop", "Even fewer, but now somebody is left with an open amount. Correct comes before short."],
    "settleNet",
  ]),
  single: spec("cars from another test", [
    ["singleEnum", "The safest way to write a Singleton. It’s still one object for all the tests."],
    ["singleReset", "It helps where you remember to call it. One test forgot, and which test turns red depends on the order."],
    "singlePlain",
  ]),
  plan: spec("nothing runs yet", [["planServer", "Half an hour for something nobody asked for. Most of these rounds want plain classes and a main()."], "planCore", "planAsk"], "Some rounds go wrong in the best plan, too: a hard problem, a slow day. 9 of 10 is the goal here."),
  "ship-it": spec("four weak spots", [
    "statusChecked",
    "tellSafe",
    "ruleInside",
    "timeClock",
    "bankGiven",
    ["statusSetter", "One state at a time, but any state may still follow any other."],
    ["ruleAdded", "All three check now, and the next rule goes into all three again."],
  ]),
};

const cfgOf = (id: string, applied: readonly string[]): Cfg => Object.assign({}, startCfg(problem(id)), ...applied.map((m) => MOVES[m].patch));
const ALL = Array.from({ length: RUNS }, (_, i) => i + 1);
/** Rows for the classes come after the cases. */
const CLASS_ROW = 1000;
const lines = (n: number): string => `${n} ${n === 1 ? "line" : "lines"}`;

function wishStrip(id: string, cfg: Cfg): Strip | null {
  if (!wishLabel(id)) return null;
  const { wish } = problem(id);
  const { classes, opened } = report(id, cfg).cost;
  const isOk = (name: string) => !opened.includes(name) || opened.length <= (wish.opens ?? 0);
  const shown = classes.map((c, i) => ({ c, id: CLASS_ROW + i })).filter(({ c }) => !c.name.endsWith("Test"));
  // many new classes of the same kind say it once
  const few = shown.length > 9 ? [...shown.filter(({ c }) => c.kind !== "new").slice(0, 5), ...shown.filter(({ c }) => c.kind === "new").slice(0, 4)] : shown;
  const adds = classes.filter((c) => c.kind === "new").length;
  const rows = few.map(({ c, id: row }) => ({
    id: row,
    ok: c.kind === "new" ? adds <= (wish.adds ?? Infinity) : isOk(c.name),
    text: c.name,
    note: c.kind === "same" ? "stays closed" : c.kind === "new" ? "new class" : c.name === "Main" ? `plugs it in, ${lines(c.lines.length)}` : `opened, ${lines(c.lines.length)}`,
  }));
  return { label: `The next wish: “${wish.text}”${few.length < shown.length ? `. ${few.length} of ${shown.length} classes` : ""}`, good: rows.filter((r) => r.ok).length, total: rows.length, cells: [], rows };
}

export const designCases: CaseTopic = {
  noun: "case",
  plural: "cases",
  nodes: { code: "The design" },
  challenges: CHALLENGES,
  specs: SPECS,
  moves: MOVES,
  run(id, applied) {
    const cfg = cfgOf(id, applied);
    const start = startCfg(problem(id));
    const r = report(id, cfg);
    const bad = new Set(r.cases.flatMap((x, i) => (x ? [i + 1] : [])));
    const wish = wishStrip(id, cfg);
    const why = troublesLeft(id, cfg);
    return {
      won: r.won,
      checks: r.goals.map((g) => ({ ...g, now: g.ok ? undefined : g.now })),
      strips: [stripOf(`${RUNS} ${problem(id).cases}`, ALL, bad, RUNS), ...(wish ? [wish] : [])],
      code: rowsOf(id, cfg, false, { cfg: start, wish: false }),
      ...advise(SPECS[id], MOVES, applied, why),
      example: why.find((t) => t.n !== null)?.n ?? r.troubles[0]?.n ?? null,
    };
  },
  story(id, applied, who) {
    const cfg = cfgOf(id, applied);
    if (who >= CLASS_ROW) {
      const c = report(id, cfg).cost.classes[who - CLASS_ROW];
      const text = { same: "Nothing changes here. The tests you have still count.", opened: "This class worked, and now you have to change it:", new: "A new class. Nothing that works is touched:" }[c.kind];
      return { title: `${c.name}, when the wish arrives`, steps: [{ who: c.name, what: text, tone: c.kind === "opened" && c.name !== "Main" ? "bad" : "" }, ...c.lines.slice(0, 12).map((l) => ({ who: "+", what: l, tone: "" as const }))] };
    }
    const { steps, bad } = stepsOf(id, cfg, who);
    return {
      title: `Case ${who}, ${bad ? "which goes wrong" : "which ends well"}`,
      steps: [...steps.map((s) => ({ who: s.who, what: s.what, tone: s.tone ?? ("" as const) })), { who: "In the end", what: bad?.text ?? "Everything is right.", tone: bad ? ("bad" as const) : ("fix" as const) }],
    };
  },
};
