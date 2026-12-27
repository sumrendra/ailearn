/** The Cloud Lab challenges as questions with a few moves. What a move does was read off the runs. */
import { advise, stripOf, type CaseSpec, type CaseTopic, type Move, type Strip } from "../cases/cases.ts";
import { usd, type Cfg } from "./kit.ts";
import { CHALLENGES, RUNS, report, rowsOf, stepsOf, troublesLeft } from "./lab.ts";
import { problem, startCfg } from "./problems.ts";

const move = (key: string, value: string, label: string): Move<object> => ({ label, patch: { [key]: value }, on: "code", chip: value });

const MOVES: Record<string, Move<object>> = {
  loginStore: move("login", "store", "Move the key into a secret store"),
  loginRotate: move("login", "rotate", "Replace the key every 90 days"),
  loginRole: move("login", "role", "Give the service a role, and delete the key"),
  policyS3: move("policy", "s3", "Allow only S3"),
  policyRead: move("policy", "read", "Allow only reading, in its own bucket"),
  policyExact: move("policy", "exact", "Allow reading and writing, in its own bucket"),
  startPing: move("start", "ping", "Ping it every five minutes"),
  startWarm: move("start", "warm", "Keep five ready day and night"),
  startSnap: move("start", "snap", "Start from a snapshot (SnapStart)"),
  memoryMore: move("memory", "1769", "Give it 1,769 MB, one full CPU"),
  pathLimit: move("path", "limit", "Allow at most 80 functions at once"),
  pathBigger: move("path", "bigger", "Take a database twice the size"),
  pathProxy: move("path", "proxy", "Put a connection proxy in between"),
  pathQueue: move("path", "queue", "Put a queue in between, with 50 workers"),
  hideLong: move("timeout", "360", "Hide a message for 6 minutes"),
  delBefore: move("del", "before", "Delete the message before the work"),
  checkFifo: move("check", "fifo", "Make it a FIFO queue"),
  checkKey: move("check", "key", "Send the payment id to the bank"),
  reportPartial: move("report", "partial", "Report only the message that failed"),
  reportOne: move("report", "one", "Hand over one message at a time"),
  asideDlq: move("aside", "dlq", "Move it to a second queue after 5 tries"),
  wayServer: move("way", "server", "Send the files through your containers"),
  wayUrl: move("way", "url", "Sign a link, and let the phone send it to S3"),
  accessPrivate: move("access", "private", "Close the bucket to the public"),
  lifeShort: move("life", "10m", "Let links run out after 10 minutes"),
  reportsStandby: move("reports", "standby", "Run the reports on the standby"),
  reportsReplica: move("reports", "replica", "Run the reports on a read replica"),
  standbyMulti: move("standby", "multi", "Add a standby in a second zone"),
  keyShard: move("key", "shard", "Add a number from 0 to 9 to the date"),
  keyOrder: move("key", "order", "Use the order id as the key"),
  keyCustomer: move("key", "customer", "Use the customer id as the key"),
  indexCustomer: move("index", "customer", "Add an index by customer"),
  placePublic: move("place", "public", "Move the containers into public subnets"),
  routeNone: move("route", "none", "Remove the NAT gateway"),
  routeEndpoint: move("route", "endpoint", "Add an endpoint for S3"),
  filterLimit: move("filter", "limit", "Add LIMIT 100"),
  filterDate: move("filter", "date", "Filter on the last 7 days"),
  tableDay: move("table", "day", "Split the table by day"),
  colsThree: move("cols", "three", "Ask for the three columns it needs"),
  capBytes: move("cap", "100", "Limit each query to 100 GB"),
};

const spec = (hurt: string, moves: CaseSpec["moves"], left?: string): CaseSpec => ({ map: "code", hurt: { code: hurt }, moves, left });
const SPECS: Record<string, CaseSpec> = {
  keys: spec("a key in the repository", [
    ["loginStore", "Good for new secrets. But this key is still in the old commit, and it still works."],
    ["loginRotate", "Better: a found key stops working some day. Up to 90 days are a long time, though."],
    "loginRole",
    ["policyS3", "Less than everything, but still every bucket in the account."],
    ["policyRead", "Nothing outside its bucket any more. But the service also has to save new receipts."],
    "policyExact",
  ]),
  cold: spec("five seconds for a click", [
    ["startPing", "That keeps one alive. Two requests at once still need a second one, and that one starts from zero."],
    ["startWarm", "No waiting any more. But five that are always ready cost money at night, too."],
    "startSnap",
    "memoryMore",
  ]),
  burst: spec("too many connections", [
    ["pathLimit", "The database is safe. The orders above the limit get an error, and that’s the peak of the sale."],
    ["pathBigger", "Twice the connections, for four times the load. The next sale is bigger still."],
    "pathProxy",
    "pathQueue",
  ]),
  twice: spec("paid twice", [
    ["delBefore", "Nothing is paid twice now. But if a worker dies in the middle, the message is gone, and nobody knows."],
    ["checkFifo", "FIFO keeps the order and drops the same message sent twice. A message that comes back because its time is up is another matter."],
    "hideLong",
    "checkKey",
  ]),
  poison: spec("one of ten is bad", ["reportPartial", "reportOne", "asideDlq"]),
  upload: spec("6 MB is the limit", [
    ["wayServer", "Larger files work now, and every byte goes through your memory. A few videos at once, and a container dies."],
    "wayUrl",
    "accessPrivate",
    "lifeShort",
  ]),
  standby: spec("reports slow down the orders", [["reportsStandby", "A standby takes no queries. It only waits for its turn."], "reportsReplica", "standbyMulti"], "Two minutes are still red: that’s how long it takes until the standby has taken over."),
  hot: spec("one partition gets it all", [
    ["keyShard", "Ten partitions share the writes now. But the app looks for a customer, and that isn’t in the key."],
    "keyOrder",
    "keyCustomer",
    "indexCustomer",
  ]),
  nat: spec("$0.045 for every gigabyte", [
    ["placePublic", "Cheap, and S3 costs nothing on that way. But now every container has an address on the internet."],
    ["routeNone", "The cost is gone, and so is the only way out: to the bank and to S3."],
    "routeEndpoint",
  ]),
  scan: spec("3 TB for each look", [
    ["filterLimit", "You get 100 rows. It still reads the whole table first, and that’s what you pay for."],
    "tableDay",
    "filterDate",
    "colsThree",
    "capBytes",
  ]),
  "ship-it": spec(
    "five weak spots",
    [
      "loginRole",
      "wayUrl",
      "checkKey",
      "standbyMulti",
      "routeEndpoint",
      ["loginStore", "The key in the old commit still works."],
      ["wayServer", "Every byte goes through your memory now. A few videos at once, and a container dies."],
      ["checkFifo", "A worker can die after paying. Then the message comes back in a FIFO queue, too."],
    ],
    "What’s still red is the minute or two until the standby has taken over.",
  ),
};

const cfgOf = (id: string, applied: readonly string[]): Cfg => Object.assign({}, startCfg(problem(id)), ...applied.map((m) => MOVES[m].patch));
const ALL = Array.from({ length: RUNS }, (_, i) => i + 1);
/** Lines of the bill come after the cases. */
const BILL_ROW = 1000;

function billStrip(id: string, cfg: Cfg): Strip | null {
  const p = problem(id);
  if (!p.bill) return null;
  const sum = report(id, cfg).bill!;
  const over = sum > (p.maxBill ?? Infinity);
  const lines = p.bill(cfg);
  const top = Math.max(...lines.map((l) => l.usd));
  const rows = lines.map((l, i) => ({ id: BILL_ROW + i, ok: !over || l.usd < top, text: l.what, note: l.usd ? usd(l.usd) : "free" }));
  return { label: "The bill for a month", good: rows.filter((r) => r.ok).length, total: rows.length, cells: [], rows, value: usd(sum) };
}

export const cloudCases: CaseTopic = {
  noun: "case",
  plural: "cases",
  nodes: { code: "The set-up" },
  challenges: CHALLENGES,
  specs: SPECS,
  moves: MOVES,
  run(id, applied) {
    const cfg = cfgOf(id, applied);
    const r = report(id, cfg);
    const bad = new Set(r.cases.flatMap((x, i) => (x ? [i + 1] : [])));
    const bill = billStrip(id, cfg);
    const why = troublesLeft(id, cfg);
    return {
      won: r.won,
      checks: r.goals.map((g) => ({ ...g, now: g.ok ? undefined : g.now })),
      strips: [stripOf(`${RUNS} ${problem(id).cases}`, ALL, bad, RUNS), ...(bill?.rows?.length ? [bill] : [])],
      code: rowsOf(id, cfg),
      ...advise(SPECS[id], MOVES, applied, why),
      example: why.find((t) => t.n !== null)?.n ?? r.troubles[0]?.n ?? null,
    };
  },
  story(id, applied, who) {
    const cfg = cfgOf(id, applied);
    if (who >= BILL_ROW) {
      const l = problem(id).bill!(cfg)[who - BILL_ROW];
      return { title: l.what, steps: [{ who: "In a month", what: l.usd ? `${usd(l.usd)} of ${usd(report(id, cfg).bill!)}` : "Free", tone: "" }] };
    }
    const { steps, bad } = stepsOf(id, cfg, who);
    return {
      title: `Case ${who}, ${bad ? "which goes wrong" : "which ends well"}`,
      steps: [...steps.map((s) => ({ who: s.who, what: s.what, tone: s.tone ?? ("" as const) })), { who: "In the end", what: bad?.text ?? "Everything is right.", tone: bad ? ("bad" as const) : ("fix" as const) }],
    };
  },
};
