/** The Architecture Lab challenges as questions with a few moves. Each one runs the real traffic engine. */
import { brief, playTopic, strip, type CaseSpec, type CaseTopic, type Move, type Played } from "../cases/cases.ts";
import { ArchitectureLab, CHALLENGES, type ArchMetrics, type LabEvent, type NodeKind, type NodeSettings } from "./architecture.ts";

type Part = Partial<NodeSettings>;
interface Settings {
  lb: Part;
  api: Part;
  cache: Part;
  db: Part;
  /** Splits the database without touching its other settings. */
  shards: number;
  cdn: Part;
  queue: Part;
  workers: Part;
  gateway: Part;
  storage: Part;
}

const MOVES: Record<string, Move<Settings>> = {
  bigger: { label: "Move to one server twice the size", patch: { api: { size: "large" } }, on: "api", chip: "large server" },
  fleet: { label: "Put a load balancer in front of 5 large servers", patch: { lb: {}, api: { instances: 5, size: "large" } }, on: "api", chip: "5 large servers" },
  cache: { label: "Cache what people read most", patch: { cache: { hitRatio: 0.9 } }, on: "cache", chip: "90% from memory" },
  replica: { label: "Add a copy of the database for reads", patch: { db: { replicas: 1 } }, on: "db", chip: "+1 replica" },
  shards4: { label: "Split the database into 4 shards", patch: { shards: 4 }, on: "db", chip: "4 shards" },
  standby: { label: "Keep a copy that can take over (a replica)", patch: { db: { replicas: 1 } }, on: "db", chip: "replica stands by" },
  oneMore: { label: "Run one more server than you need", patch: { api: { instances: 4 } }, on: "api", chip: "4 servers" },
  lbPair: { label: "Run two load balancers", patch: { lb: { instances: 2 } }, on: "lb", chip: "a pair" },
  cacheMore: { label: "Cache more", patch: { cache: { hitRatio: 0.95 } }, on: "cache", chip: "95% from memory" },
  cdn: { label: "Serve the images from a CDN and object storage", patch: { cdn: {}, storage: {} }, on: "cdn", chip: "images from the edge" },
  many: { label: "Run 8 servers", patch: { api: { instances: 8 } }, on: "api", chip: "8 servers" },
  large: { label: "Use large servers", patch: { api: { size: "large" } }, on: "api", chip: "large servers" },
  queue: { label: "Put the emails on a queue, with 6 workers", patch: { queue: {}, workers: { instances: 6 } }, on: "queue", chip: "queue + 6 workers" },
  queue1: { label: "Put the emails on a queue, with 1 worker", patch: { queue: {}, workers: { instances: 1 } }, on: "queue", chip: "queue + 1 worker" },
  replicas3: { label: "Add three copies of the database for reads", patch: { db: { replicas: 3 } }, on: "db", chip: "3 replicas" },
  shards2: { label: "Split the data over two databases (shards)", patch: { shards: 2 }, on: "db", chip: "2 shards" },
  pairs: { label: "Put a pair of load balancers in front of 3 servers", patch: { lb: { instances: 2 }, api: { instances: 3 } }, on: "api", chip: "2 balancers, 3 servers" },
  dbCopies: { label: "Keep two copies of the database", patch: { db: { replicas: 2 } }, on: "db", chip: "2 replicas" },
  least: { label: "Send each request to the server with the least to do", patch: { lb: { algo: "least" } }, on: "lb", chip: "least connections" },
  siteLimit: { label: "Limit the whole site to 500 requests a second", patch: { gateway: { rateLimit: 500 } }, on: "gateway", chip: "500/s for all" },
  clientLimit: { label: "Limit each client to 100 requests a second", patch: { gateway: { perClient: 100 } }, on: "gateway", chip: "100/s per client" },
  noReplicas: { label: "Read everything from the primary", patch: { db: { replicas: 0 } }, on: "db", chip: "no replicas" },
  readOwn: { label: "Let people who just wrote read from the primary", patch: { db: { readOwn: true } }, on: "db", chip: "own writes: primary" },
  ring: { label: "Place the keys with consistent hashing", patch: { db: { placement: "ring" } }, on: "db", chip: "hash ring" },
  zones: { label: "Spread 5 servers over three zones", patch: { api: { instances: 5, zones: 3 } }, on: "api", chip: "5 servers, 3 zones" },
  fiveA: { label: "Run 5 servers instead of 3", patch: { api: { instances: 5 } }, on: "api", chip: "5 servers, 1 zone" },
  frontPairs: { label: "Run the load balancer and the cache in pairs", patch: { lb: { instances: 2 }, cache: { instances: 2 } }, on: "lb", chip: "pairs" },
  dbZone: { label: "Move the database replica to another zone", patch: { db: { zones: 2 } }, on: "db", chip: "replica elsewhere" },
  peak: { label: "Run enough servers for the rush all day", patch: { api: { instances: 7 } }, on: "api", chip: "7 servers" },
  auto90: { label: "Add servers when they’re 90% busy", patch: { api: { target: 0.9 } }, on: "api", chip: "autoscale at 90%" },
  auto60: { label: "Add servers when they’re 60% busy", patch: { api: { target: 0.6 } }, on: "api", chip: "autoscale at 60%" },
  // parts for the "design it yourself" ones
  dServer: { label: "One large server", patch: { api: { size: "large" } }, on: "api", chip: "1 large server" },
  dFleet: { label: "A pair of load balancers and 6 large servers in 3 zones", patch: { lb: { instances: 2 }, api: { instances: 6, size: "large", zones: 3 } }, on: "api", chip: "6 servers, 3 zones" },
  dSmall: { label: "A pair of load balancers and 6 small servers in 3 zones", patch: { lb: { instances: 2 }, api: { instances: 6, zones: 3 } }, on: "api", chip: "6 servers, 3 zones" },
  dDb: { label: "A database with a replica in another zone", patch: { db: { replicas: 1, zones: 2 } }, on: "db", chip: "replica elsewhere" },
  dCache: { label: "A pair of caches in front of the database", patch: { cache: { instances: 2, hitRatio: 0.9 } }, on: "cache", chip: "90% from memory" },
  dCdn: { label: "A CDN with object storage for the photos", patch: { cdn: { hitRatio: 0.95 }, storage: {} }, on: "cdn", chip: "photos from the edge" },
  dQueue: { label: "A pair of queues with 6 workers in 3 zones", patch: { queue: { instances: 2 }, workers: { instances: 6, zones: 3 } }, on: "queue", chip: "queue + 6 workers" },
  dQueue8: { label: "A pair of queues with 8 workers in 3 zones", patch: { queue: { instances: 2 }, workers: { instances: 8, zones: 3 } }, on: "queue", chip: "queue + 8 workers" },
  dShards: { label: "Split the database into two shards", patch: { shards: 2 }, on: "db", chip: "2 shards" },
};

const SPECS: Record<string, CaseSpec> = {
  "ten-x": {
    map: "users > api > cache, db",
    hurt: { users: "1,500 requests/s", api: "one server, room for 200", db: "every read lands here" },
    moves: [["bigger", "One large server handles 400 requests a second. You need almost four times that."], "fleet", "cache", "replica", ["shards4", "Splitting helps writes. Here nine of ten requests are reads."]],
    without: { fleet: "One server gets 1,500 requests a second and can handle 200.", cache: "The servers are fine now. All reads go to the database, and that’s too many.", replica: "The database is still busier than it can handle." },
  },
  "lose-one": {
    map: "users > lb > api > cache, db",
    hurt: { api: "3 servers, 90% busy, one dies" },
    moves: [["lbPair", "It was a server that died, not the load balancer."], "oneMore", ["cacheMore", "The database was never the problem. Two servers have to do the work of three."]],
    without: { oneMore: "Two servers have to do the work of three, and they were 90% busy already." },
    left: "The red dots are from the 3 seconds before the load balancer noticed.",
  },
  "db-failover": {
    map: "users > api > db",
    hurt: { db: "the only copy, and it dies" },
    moves: [["cache", "It answers some reads. Everything else still needs the database that died."], "standby", ["shards4", "Four databases, each without a stand-in. One of them just died."]],
    without: { standby: "Nothing can take over: there was one database, and it’s gone." },
    left: "The red dots are the seconds until the replica took over.",
  },
  images: {
    map: "users > cdn, lb > api > db",
    hurt: { users: "70% are images", api: "busy with files" },
    moves: [["many", "They still send every image themselves, and it’s not enough."], "cdn", "large"],
    without: { cdn: "Your servers send 2,100 images a second, on top of the real work.", large: "The images are off your servers. The rest is still a bit too much for three small ones." },
  },
  "no-wait": {
    map: "users > lb > api > queue, db",
    hurt: { api: "sends the email first" },
    moves: [["many", "More servers, and each of them still waits 300 ms for the email."], ["queue1", "Posting is fast now. But one worker can’t keep up, so the emails arrive later and later."], "queue"],
    without: { queue: "The user waits until the email is sent, and that takes 300 ms." },
  },
  "write-heavy": {
    map: "users > lb > api > cache, db",
    hurt: { db: "360 writes/s on one primary" },
    moves: [["replicas3", "Replicas answer reads. Every write still goes to the one primary."], ["cacheMore", "A cache helps reads. Every write still goes to the database."], "shards2"],
    without: { shards2: "One primary has to take every write." },
  },
  "no-spof": {
    map: "users > api > db",
    hurt: { api: "only one", db: "only one" },
    moves: [["bigger", "Bigger, and still the only one."], "pairs", "dbCopies"],
    without: { pairs: "If the one server dies, the site is down.", dbCopies: "If the one database dies, the site is down." },
  },
  "one-slow": {
    map: "users > lb > api > db",
    hurt: { lb: "takes turns", api: "1 of 4 is five times slower" },
    moves: [["cacheMore", "The slow server is still slow, and still gets a quarter of the requests."], "least", ["lbPair", "Two of them, both taking turns."]],
    without: { least: "The load balancer takes turns, so the slow server gets as much work as the fast ones." },
  },
  noisy: {
    map: "users > gateway > lb > api > db",
    hurt: { users: "one script sends 2,000/s", api: "drowns" },
    moves: [["many", "You pay for servers so that a broken script can keep going."], ["siteLimit", "The script uses up most of the limit, and customers are turned away too."], "clientLimit"],
    without: { clientLimit: "One client sends five times as much as all the others together." },
  },
  "missing-comment": {
    map: "users > lb > api > cache, db",
    hurt: { db: "replicas are a moment behind" },
    moves: [["noReplicas", "No one reads old data now. But the primary can’t answer every read on its own."], ["cacheMore", "Fewer reads reach the replicas. Those that do can still be too early."], "readOwn"],
    without: { readOwn: "You write to the primary and read from a replica that doesn’t have it yet." },
  },
  "add-shard": {
    map: "users > lb > api > cache, db",
    hurt: { db: "3 shards, 80% full, and a 4th joins" },
    moves: [["cacheMore", "It takes away some reads. The databases still have to copy three quarters of all keys."], "ring", ["many", "The servers were never the problem. The databases are busy copying."]],
    without: { ring: "With hash % N, a new shard changes where most keys belong. Three quarters of them have to move while users keep coming." },
  },
  "lose-zone": {
    map: "users > lb > api > cache, db",
    hurt: { lb: "zone A", api: "all in zone A", cache: "zone A", db: "both copies in zone A" },
    moves: [["fiveA", "Five servers in the zone that goes dark."], "zones", "frontPairs", "dbZone"],
    without: { zones: "All servers are in the zone that goes dark.", frontPairs: "The load balancer is in the zone that goes dark.", dbZone: "The database and its replica go dark together." },
    left: "The red dots are the seconds until everything had failed over.",
  },
  "morning-rush": {
    map: "users > lb > api > db",
    hurt: { users: "3× within 20 s", api: "3 servers all day" },
    moves: [["peak", "It works, and for the rest of the day most of them do nothing. That costs too much."], ["auto90", "It reacts when they’re almost full. New servers need 6 seconds to start, and they come too late."], "auto60"],
    without: { auto60: "Three servers are enough at night, and far too few in the morning." },
  },
  "url-shortener": {
    map: "users > lb > api > cache, db",
    hurt: { users: "1,500/s, 98% redirects" },
    moves: [["dServer", "One server can’t take this, and it’s the only one."], "dFleet", ["dShards", "2% of the requests are writes. There is nothing to split."], "dDb", "dCache"],
    without: { dFleet: "Nothing answers the requests yet.", dDb: "The links aren’t saved anywhere.", dCache: "Every redirect asks the database, and that’s too many." },
  },
  "news-feed": {
    map: "users > cdn, lb > api > cache, db, queue",
    hurt: { users: "3,000/s, 60% photos" },
    moves: ["dFleet", "dDb", "dCache", "dCdn", ["dShards", "One primary can handle these writes. A second one costs money and brings nothing yet."], "dQueue"],
    without: { dFleet: "Nothing answers the requests yet.", dDb: "The posts aren’t saved anywhere.", dCdn: "Your servers send 1,800 photos a second.", dCache: "The database gets every read.", dQueue: "Posting waits until the post is in every follower’s feed." },
  },
  notifications: {
    map: "users > lb > api > queue, db",
    hurt: { users: "400/s, 40% to send" },
    moves: ["dSmall", "dDb", ["dCache", "Most of the work is writing and sending. A cache speeds up neither."], ["dServer", "One server is one failure away from silence."], "dQueue8"],
    without: { dSmall: "Nothing answers the requests yet.", dDb: "If a worker dies, nobody knows what was still to be sent.", dQueue8: "Every caller waits 300 ms for the outside provider." },
  },
};

/** On this screen the failure or the change happens by itself. */
const TEXT: Record<string, { pattern: string; goal: string; hint?: string }> = {
  "ten-x": { pattern: "Find the bottleneck", goal: "Launch day: 1,500 requests a second hit a single server. Answer 99 of 100 within 300 ms, for at most $1,200 a month." },
  "lose-one": { pattern: "Headroom (N+1)", goal: "Three servers are 90% busy. After 5 seconds, one dies. Keep errors under 1% once the load balancer has noticed.", hint: "When one of three dies, how busy are the other two?" },
  "db-failover": { pattern: "Failover", goal: "After 5 seconds, the database dies. Be back within 20 seconds, without repairing it.", hint: "What could take over, if there is only one?" },
  images: { pattern: "CDN", goal: "3,000 requests a second, and 70% of them are images. Answer 99 of 100 within 250 ms, for at most $900 a month." },
  "no-wait": { pattern: "Queue and workers", goal: "Every post sends an email, and that takes 300 ms. Answer in under 100 ms, and get the emails out within 5 seconds.", hint: "Does the user have to wait for the email? And who sends it if not the server?" },
  "write-heavy": { pattern: "Sharding", goal: "1,200 requests a second, 30% of them writes. Keep errors under 1% and answer 99 of 100 within 500 ms, for at most $1,400 a month." },
  "no-spof": { pattern: "Redundancy", goal: "Any machine can fail. Make sure that none of them takes the site down, for at most $900 a month.", hint: "Go through the map: what happens if this one dies?" },
  "one-slow": { pattern: "Load balancing", goal: "One of four servers is five times slower, but it passes its health check. Get errors under 1%, with the servers you have.", hint: "Every server gets the same number of requests. Should it?" },
  noisy: { pattern: "Rate limiting", goal: "A client’s broken script sends 2,000 requests a second, on top of 400 from customers. Keep customers’ errors under 1%, for at most $600 a month.", hint: "Who should be slowed down?" },
  "missing-comment": { pattern: "Read your own writes", goal: "People post a comment, reload, and it’s gone. Make sure they always see what they just wrote.", hint: "The reload reads from a copy that is a moment behind. Who really needs the newest data?" },
  "add-shard": { pattern: "Consistent hashing", goal: "Three shards are 80% full, so a fourth is added after 3 seconds, while people keep using the site. Keep errors under 1% during the move.", hint: "How many keys have to move when three shards become four?" },
  "lose-zone": { pattern: "Availability zones", goal: "Everything runs in zone A. After 5 seconds, zone A goes dark. Be back once failover is done.", hint: "Go through the map: which of these would still be there?" },
  "morning-rush": { pattern: "Autoscaling", goal: "Every morning, traffic triples within 20 seconds. Get through it with errors under 2%, for at most $850 a month on average.", hint: "New servers need a few seconds to start. When do you have to ask for them?" },
  "url-shortener": { pattern: "Design it yourself", goal: "Short links: 1,500 requests a second, 98% of them redirects. Pick the parts, for at most $1,100 a month.", hint: "A redirect looks up one key, and it almost never changes." },
  "news-feed": { pattern: "Design it yourself", goal: "3,000 requests a second: 60% are photos. Each post has to reach all followers. Pick the parts, for at most $1,400 a month." },
  notifications: { pattern: "Design it yourself", goal: "400 requests a second, 40% of them “notify this user”. An outside provider needs 300 ms to send each one. Pick the parts, for at most $1,000 a month." },
};

const SCENE: Record<string, { seconds: number; at?: number; act?: (l: ArchitectureLab) => void }> = {
  "lose-one": { seconds: 30, at: 5, act: (l) => l.kill("api", 2) },
  "db-failover": { seconds: 30, at: 5, act: (l) => l.failPrimary("db") },
  "add-shard": { seconds: 40, at: 3, act: (l) => l.configure("db", { shards: 4 }) },
  "lose-zone": { seconds: 40, at: 5, act: (l) => l.loseZone() },
  "morning-rush": { seconds: 62 },
};

/** The order parts are added in, so that each finds what it connects to. */
const ORDER: ReadonlyArray<[keyof Settings, NodeKind]> = [["api", "service"], ["lb", "lb"], ["db", "db"], ["cache", "cache"], ["gateway", "gateway"], ["cdn", "cdn"], ["storage", "storage"], ["queue", "queue"], ["workers", "workers"]];

function play(id: string, o: Partial<Settings>): Played {
  const scene = SCENE[id] ?? { seconds: 25 };
  const bad: number[] = [];
  let total = 0;
  const l = new ArchitectureLab({
    onRequest: (r) => {
      if (r.noisy) return;
      if (r.error) bad.push(total);
      total++;
    },
  });
  l.startChallenge(id);
  l.drainEvents();
  for (const [key, kind] of ORDER) {
    const set = o[key] as Part | undefined;
    if (!set) continue;
    let node = l.exportDesign().nodes.find((n) => n.kind === kind)?.id;
    if (!node) {
      const r = l.addNode(kind);
      if (!r.ok) throw new Error(`${id}: ${r.error}`);
      node = r.id;
    }
    l.configure(node, set);
  }
  const db = l.exportDesign().nodes.find((n) => n.kind === "db")?.id;
  if (o.shards && db) l.configure(db, { shards: o.shards });
  l.drainEvents();

  const log: LabEvent[] = [];
  for (let i = 0; i < scene.seconds * 10; i++) {
    if (scene.act && i === (scene.at ?? 0) * 10) scene.act(l);
    l.update(0.1);
    log.push(...l.drainEvents());
  }
  const s = l.snapshot();
  const m: ArchMetrics = s.metrics;
  const won = s.challenge?.won ?? false;
  const def = CHALLENGES.find((c) => c.id === id);
  const share = (x: number) => `${(x * 100).toFixed(x > 0 && x < 0.1 ? 1 : 0)}%`;
  const errors = (label = "Errors under 1%") => ({ label, ok: m.errorRate < 0.01, now: share(m.errorRate) });
  const fast = (ms: number) => ({ label: `99 of 100 answered within ${ms} ms`, ok: m.p99 < ms, now: m.p99 >= 1000 ? "timeouts" : `${m.p99} ms` });
  const money = () => (def?.budget ? [{ label: `At most $${def.budget.toLocaleString("en-US")} a month`, ok: m.costPerMonth <= def.budget, now: `$${m.costPerMonth.toLocaleString("en-US")}` }] : []);
  const goals = (): Played["checks"] => (s.challenge?.goals ?? []).map((g) => ({ ...g, label: g.label.replace(/^p99 under (\d+) ms$/, "99 of 100 answered within $1 ms"), now: /^Errors/.test(g.label) ? share(m.errorRate) : /^p99/.test(g.label) ? (m.p99 >= 1000 ? "timeouts" : `${m.p99} ms`) : undefined }));
  const checks: Record<string, () => Played["checks"]> = {
    "ten-x": () => [fast(300), errors(), ...money()],
    "lose-one": () => [errors("Errors under 1% again")],
    "db-failover": () => [{ ...errors("The site is back within 20 seconds"), ok: won }],
    images: () => [fast(250), errors(), ...money()],
    "no-wait": () => [
      { label: "A post is answered within 100 ms", ok: m.writeP50 < 100 && m.writeP50 > 0, now: `${m.writeP50} ms` },
      { label: "Emails go out within 5 s", ok: m.queueDelayS < 5, now: l.hasQueue() ? `${m.queueDelayS.toFixed(1)} s, ${m.queueBacklog} waiting` : "at once" },
    ],
    "write-heavy": () => [errors(), fast(500), ...money()],
    "no-spof": () => [{ label: "No single machine can take the site down", ok: l.spofs().length === 0, now: `${l.spofs().length} can` }, errors(), ...money()],
    "one-slow": () => [errors()],
    noisy: () => [errors("Customers’ errors under 1%"), ...money()],
    "missing-comment": () => [{ label: "People always see their own comment", ok: m.staleRate === 0, now: m.staleRate ? `${share(m.staleRate)} don’t` : "all do" }, errors(), fast(300)],
    "add-shard": () => [{ label: "Errors under 1% until all keys have moved", ok: won, now: `${share(bad.length / Math.max(1, total))} failed` }],
    "lose-zone": () => [errors("Errors under 1% after failover")],
    "morning-rush": () => {
      const r = s.lastRush;
      return [
        { label: "Errors under 2% in the rush", ok: r !== null && r.errorRate < 0.02, now: r ? share(r.errorRate) : undefined },
        { label: "At most $850 a month on average", ok: r !== null && r.bill <= 850, now: r ? `$${Math.round(r.bill)}` : undefined },
      ];
    },
  };
  return {
    won,
    checks: checks[id] ? checks[id]() : [...goals(), ...money()],
    strips: [{ ...strip("Requests answered in time", total, bad, 240, ["0 s", `${scene.seconds} s`]), pick: false }],
    log: brief(
      log
        .filter((e) => e.level !== "info" && !e.msg.startsWith("Challenge"))
        .map((e) => ({ who: "System", what: e.msg, tone: e.level === "ok" ? ("" as const) : ("bad" as const), when: `${Math.round(e.t)} s`, kind: e.msg.replace(/\d+/g, "#") })),
    ),
  };
}

export const systemCases: CaseTopic = playTopic<Settings>({
  noun: "request",
  plural: "requests",
  board: "Build it by hand on the board",
  nodes: { users: "Users", cdn: "CDN", gateway: "API gateway", lb: "Load balancer", api: "Servers", cache: "Cache", db: "Database", queue: "Queue" },
  challenges: CHALLENGES.map((c) => ({ ...c, ...TEXT[c.id] })),
  specs: SPECS,
  moves: MOVES,
  play,
});
