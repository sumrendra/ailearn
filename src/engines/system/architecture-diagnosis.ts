/**
 * Says what is wrong with a design right now, in one sentence, why, and which one setting to change.
 * Every fix carries the value it suggests, so a test can follow it the way a player would.
 */
import { KINDS, SPEC, movedOnReshard, type ArchMetrics, type ArchitectureLab, type NodeKind, type NodeSettings, type NodeView } from "./architecture.ts";

export interface DiagnosisFix {
  label: string;
  /** The component to open, and the control to point at. */
  node: string | null;
  field: keyof NodeSettings | null;
  to: number | string | boolean | null;
  /** Add this component. */
  add: NodeKind | null;
  /** Start the failure the challenge asks for. */
  action: "lose-zone" | "kill" | "fail-primary" | "restart" | "restore-zone" | "restart-challenge" | null;
}

export interface Diagnosis {
  level: "ok" | "warn" | "bad";
  title: string;
  why: string;
  fix: DiagnosisFix | null;
}

const NONE: DiagnosisFix = { label: "", node: null, field: null, to: null, add: null, action: null };
const set = (node: string, field: keyof NodeSettings, to: number | string | boolean, label: string): DiagnosisFix => ({ ...NONE, node, field, to, label });
const add = (kind: NodeKind): DiagnosisFix => ({ ...NONE, add: kind, label: `Add ${kind === "gateway" ? "an API gateway" : kind === "storage" ? "object storage" : kind === "workers" ? "workers" : `a ${KINDS[kind].label === "CDN" ? "CDN" : KINDS[kind].label.toLowerCase()}`}` });
const act = (action: NonNullable<DiagnosisFix["action"]>, label: string, node: string | null = null): DiagnosisFix => ({ ...NONE, action, label, node });
const pct = (x: number) => `${Math.round(x * 100)}%`;
const num = (x: number) => Math.round(x).toLocaleString("en-US");
const usd = (x: number) => `$${num(x)}`;

/** Servers needed to stay under `busy` when the first zone (or one server) may be missing. */
function serversFor(load: number, each: number, zones: number, busy: number): number {
  for (let n = 1; n <= 24; n++) {
    const left = zones > 1 ? n - Math.ceil(n / zones) : n;
    if (left * each * busy >= load) return n;
  }
  return 25;
}

/** The next change that gives a service enough room: more servers, or bigger ones when 8 aren't enough. */
function moreServers(n: NodeView, zones: number, busy: number): DiagnosisFix {
  const want = serversFor(n.load, SPEC.service[n.settings.size].capacity, zones, busy);
  const max = KINDS.service.instances[1];
  if (want > max && n.settings.size === "small") return set(n.id, "size", "large", "Use large servers");
  const to = Math.min(max, Math.max(want, n.settings.instances + 1));
  return set(n.id, "instances", to, `Run ${to} servers`);
}

export function diagnose(lab: ArchitectureLab, m: ArchMetrics, nodes: readonly NodeView[]): Diagnosis {
  const of = (kind: NodeKind) => nodes.filter((n) => n.kind === kind);
  const client = of("client")[0];
  const goal = lab.goalState();
  const bad = (title: string, why: string, fix: DiagnosisFix | null): Diagnosis => ({ level: "bad", title, why, fix });
  const warn = (title: string, why: string, fix: DiagnosisFix | null): Diagnosis => ({ level: "warn", title, why, fix });
  const ok = (title: string, why: string, fix: DiagnosisFix | null = null): Diagnosis => ({ level: "ok", title, why, fix });

  const services = of("service");
  if (!services.length) return bad("Nothing answers the requests yet", "Users send requests, but there is no server to take them.", add("service"));
  const linked = (n: NodeView) => lab.inbound(n.id).length > 0;
  if (!services.some(linked)) return bad("Users can't reach your servers", "No link leads from Users to a service, so every request fails.", set(services[0].id, "instances", services[0].settings.instances, "Open the service and link it"));
  if (goal?.needsDb && !lab.hasDatabase()) return bad("Nothing is saved", "The servers answer, but there is no database, so every write is lost.", add("db"));
  if (goal?.won) return ok("Challenge complete", goal.win);

  const rush = rushAdvice(lab, nodes, goal?.id === "morning-rush");
  if (rush) return rush;

  // something is down
  const zoneDown = lab.zoneDark();
  if (goal?.id === "lose-zone" && lab.changedInTheDark()) {
    return warn("You changed the design after the zone went dark", "It has to be ready beforehand: in a real outage there’s no time. Bring the zone back, finish the design, and try again.", act("restore-zone", "Bring zone A back"));
  }
  for (const n of nodes) {
    if (!n.down || n.kind === "client") continue;
    const s = n.settings;
    if (zoneDown) {
      const what = n.kind === "db" ? "its replicas are" : "it is";
      return bad(`${n.name} went down with zone A`, `Everything it needs was in the zone that went dark: ${what} in no other zone. Bring the zone back, then prepare it.`, act("restore-zone", "Bring zone A back"));
    }
    if (n.kind === "db") return bad(`${n.name} has no working primary`, "Every write fails. There is no replica that could take over.", act("restart", "Restart the primary", n.id));
    return bad(`${n.name} is down`, s.instances < 2 ? "It was a single machine, so nothing took over." : "None of its machines is running.", act("restart", `Restart ${n.name}`, n.id));
  }
  for (const db of of("db")) {
    if (db.units.some((u) => u.role === "promoting")) return bad(`${db.name} is failing over`, `The primary is gone and a replica is being promoted. Writes fail for about ${SPEC.db.failoverS} seconds. Nothing to do but wait.`, null);
  }

  const gw = of("gateway")[0];
  if (gw && m.shedRate > 0.005 && gw.settings.rateLimit > 0) {
    return bad("The gateway turns away your own customers", `The limit for the whole site is ${num(gw.settings.rateLimit)} a second and ${num(m.rps)} arrive. It can't tell customers from anyone else.`, set(gw.id, "rateLimit", 0, "Remove the site-wide limit"));
  }

  const hurting = m.errorRate >= 0.01 || nodes.some((n) => n.util >= 1);
  if (hurting && m.noisyRps > 0 && m.noisyShed < 0.5) {
    const why = `It sends ${num(m.noisyRps)} of the ${num(m.rps)} requests a second. The servers treat them all alike, so customers wait behind its requests.`;
    return bad("One client uses up your servers", why, gw ? set(gw.id, "perClient", 100, "Limit each client to 100 a second") : add("gateway"));
  }

  for (const s of services) {
    const slow = s.units.find((u) => u.slow && u.up && u.util >= 1);
    const lb = lab.inbound(s.id).map((x) => nodes.find((n) => n.id === x)).find((x) => x?.kind === "lb");
    if (slow && lb?.settings.algo === "round-robin") {
      return bad(`${s.name} ${slow.label} is slow and keeps getting its full share`, `It passes its health check, so it stays in. Round robin still sends it one request in ${s.units.filter((u) => u.up).length}, and they time out there.`, set(lb.id, "algo", "least", "Send work to the least busy server"));
    }
  }

  // the busiest part that can't keep up
  const full = nodes.filter((n) => n.util >= (hurting ? 0.97 : 1) && n.kind !== "workers").sort((a, b) => b.util - a.util)[0];
  if (full) return overloaded(lab, m, nodes, full, bad);

  const queue = of("queue")[0];
  const workers = of("workers")[0];
  if (queue && !workers && lab.slowWorkRate() > 0) return bad("Jobs pile up in the queue", "Nobody takes them out. Emails are promised but never sent.", add("workers"));
  if (queue && workers && lab.slowWorkRate() > workers.settings.instances * SPEC.workers.rate * 0.95) {
    const to = Math.min(8, Math.ceil(lab.slowWorkRate() / SPEC.workers.rate / 0.9));
    return bad("The queue grows faster than it drains", `${num(lab.slowWorkRate())} jobs arrive a second and ${workers.settings.instances} worker${workers.settings.instances === 1 ? "" : "s"} can do ${workers.settings.instances * SPEC.workers.rate}. The delay never stops growing.`, set(workers.id, "instances", to, `Run ${to} workers`));
  }
  const inline = services.find((s) => s.settings.slowWork && linked(s) && !lab.outbound(s.id).some((x) => nodes.find((n) => n.id === x)?.kind === "queue"));
  if (inline && (client?.settings.writeRatio ?? 0) > 0) {
    return bad("Users wait while emails are sent", `Every write takes ${SPEC.slowWorkMs} ms longer because ${inline.name} calls the email service inside the request.`, add("queue"));
  }

  if (m.staleRate > 0) {
    const db = of("db").find((d) => d.settings.replicas > 0 && !d.settings.readOwn);
    if (db && (goal?.id === "missing-comment" || !goal)) {
      return (goal ? bad : warn)("People don't see what they just wrote", `The replicas are about ${num(lab.replicaLagOf(db.id))} ms behind. ${pct(m.staleRate)} of the reloads right after a write read the old data.`, set(db.id, "readOwn", true, "Read your own writes"));
    }
  }

  for (const s of services) {
    const behindLb = lab.inbound(s.id).some((x) => nodes.find((n) => n.id === x)?.kind === "lb");
    if (linked(s) && !behindLb && s.settings.instances > 1) return (s.units.some((u) => !u.up) ? bad : warn)(`Nobody checks on ${s.name}’s servers`, "Without a load balancer, a crashed server keeps getting its share of the requests.", add("lb"));
  }
  if (m.errorRate >= 0.01) {
    return bad("Requests failed a moment ago", lab.serviceInstancesDown() > 0 || services.some((s) => s.units.some((u) => !u.up)) ? "A server is down and the load balancer needs about three seconds to notice. Then its share goes to the others." : "The cause is gone, but requests that were already waiting still time out. Give it a few seconds.", null);
  }

  if (goal) {
    const g = goalAdvice(lab, nodes, goal.id);
    if (g) return g === "structure" ? (structure(lab, nodes, warn) ?? onTarget(lab, m, nodes, goal)) : g;
    return onTarget(lab, m, nodes, goal);
  }
  return structure(lab, nodes, warn) ?? ok("Healthy, and ready for a failure", "Nothing is overloaded, and the design survives losing any one machine or a whole zone. Try it: lose zone A.", act("lose-zone", "Lose zone A"));
}

function overloaded(lab: ArchitectureLab, m: ArchMetrics, nodes: readonly NodeView[], n: NodeView, bad: (t: string, w: string, f: DiagnosisFix | null) => Diagnosis): Diagnosis {
  const client = nodes.find((x) => x.kind === "client");
  const has = (kind: NodeKind) => nodes.find((x) => x.kind === kind);
  const title = `${n.name} can’t keep up: ${pct(n.util)} busy`;
  if (n.kind === "service") {
    const can = SPEC.service[n.settings.size].capacity;
    const files = client?.settings.staticRatio ?? 0;
    if (files > 0.2 && !has("cdn")) return bad(title, `${pct(files)} of the requests are files. Your servers spend most of their time handing out images.`, add("cdn"));
    if (files > 0.2 && !has("storage")) return bad(title, "When the CDN doesn’t have a file it still asks your servers for it.", add("storage"));
    if (!lab.inbound(n.id).some((x) => nodes.find((k) => k.id === x)?.kind === "lb")) return bad(title, `${num(n.load)} requests a second arrive and one server can do ${num(can)}. More servers need something in front that spreads the work.`, add("lb"));
    if (n.detail.includes("starting")) return bad(title, "Autoscaling has noticed, but new servers take a few seconds to start. Until then, requests fail.", null);
    const up = n.units.filter((u) => u.up).length;
    return bad(title, `${num(n.load)} requests a second arrive. ${up} server${up === 1 ? "" : "s"} can do ${num(up * can)}.`, moreServers(n, n.settings.zones, 0.75));
  }
  if (n.kind === "db") {
    const s = n.settings;
    const moving = lab.resharding(n.id);
    if (moving) return bad(title, `${pct(moving.moved)} of the keys are being copied to another shard, on top of the normal work. ${lab.goalState()?.id === "add-shard" ? "There wasn’t enough spare capacity for that much copying." : "It gets better as the copying goes on: wait a few seconds."}`, lab.goalState()?.id === "add-shard" ? act("restart-challenge", "Start again, and change the placement first") : null);
    if (s.hotShard) return bad(title, "One customer’s data is on a single shard and gets most of the traffic. The other shards are bored.", set(n.id, "hotShard", false, "Split the hot key"));
    const writes = lab.dbWriteRate(n.id) * SPEC.db.writeCostPrimary;
    const each = SPEC.db.capacity;
    if (writes / s.shards > each * 0.8) {
      const to = Math.min(4, Math.max(s.shards + 1, Math.ceil(writes / (each * 0.75))));
      return bad(title, "Most of its work is writes, and every write has to go to the primary. Caches and replicas only help reads.", set(n.id, "shards", to, `Split the data over ${to} shards`));
    }
    const cache = has("cache");
    if (!cache) return bad(title, "Every read goes to the database, also when it is the same popular row again and again.", add("cache"));
    if (cache.settings.hitRatio < 0.8 && lab.goalState()?.id !== "missing-comment") return bad(title, `The cache answers only ${pct(cache.settings.hitRatio)} of the reads. The rest goes to the database.`, set(cache.id, "hitRatio", 0.9, "Keep more in the cache"));
    if (s.replicas < 3) return bad(title, `After the cache, ${num(n.load)} units of work a second are still left, more than its machines can do.`, set(n.id, "replicas", s.replicas + 1, `Add a read replica (${s.replicas + 1})`));
    return bad(title, "The cache and the replicas already take what they can.", set(n.id, "shards", s.shards + 1, `Split the data over ${s.shards + 1} shards`));
  }
  if (n.kind === "storage") return bad(title, "Too many file requests miss the CDN.", has("cdn") ? set(has("cdn")?.id ?? "", "hitRatio", 0.95, "Keep files in the CDN longer") : add("cdn"));
  return bad(title, `${num(m.rps)} requests a second go through it. It is probably slowed down.`, act("restart", `Restart ${n.name}`, n.id));
}

/** Weak spots that hurt only when something fails: single machines first, then single zones. */
function structure(lab: ArchitectureLab, nodes: readonly NodeView[], warn: (t: string, w: string, f: DiagnosisFix | null) => Diagnosis): Diagnosis | null {
  const spof = lab.spofs()[0];
  const s = spof && nodes.find((n) => n.id === spof.node);
  if (spof && s) {
    const fix = s.kind === "db" ? set(s.id, "replicas", 1, "Add a replica") : s.kind === "service" ? set(s.id, "instances", 2, "Run 2 servers") : set(s.id, "instances", 2, "Run a standby pair");
    return warn(`${s.name} is a single point of failure`, spof.text, fix);
  }
  const risk = lab.hasDatabase() ? lab.zoneRisks()[0] : undefined;
  const r = risk && nodes.find((n) => n.id === risk.node);
  if (!risk || !r) return null;
  if (r.kind === "db") return warn("Losing a zone would take the database with it", risk.text, set(r.id, "zones", 2, "Put replicas in another zone"));
  if (r.settings.zones < 2) return warn(`${r.name} would go dark with zone A`, risk.text, set(r.id, "zones", 3, "Spread over 3 zones"));
  return warn("Two zones couldn’t carry everything", risk.text, moreServers(r, r.settings.zones, 0.94));
}

function rushAdvice(lab: ArchitectureLab, nodes: readonly NodeView[], active: boolean): Diagnosis | null {
  if (!active) return null;
  const api = nodes.find((n) => n.kind === "service");
  if (!api) return null;
  const x = lab.rushResult();
  const { target, instances } = api.settings;
  const peak = 3 * (nodes.find((n) => n.kind === "client")?.settings.rps ?? 0);
  if (target === 0 && instances * SPEC.service[api.settings.size].capacity < peak) {
    return { level: "warn", title: "Too few servers for the rush", why: `${instances} servers are right for the quiet hours. The rush needs about three times as many, and only for two hours a day.`, fix: set(api.id, "target", 0.8, "Turn on autoscaling") };
  }
  if (!x) return { level: "ok", title: "Wait for the rush", why: "A day takes a minute here. Watch when traffic rises and when the new servers are ready.", fix: null };
  if (x.errorRate >= 0.02) {
    const other = x.culprit && x.culprit !== api.id ? nodes.find((n) => n.id === x.culprit) : null;
    if (other?.kind === "db") return { level: "bad", title: `${other.name} couldn’t keep up in the last rush`, why: "Servers scale by themselves. The database doesn’t.", fix: set(other.id, "replicas", other.settings.replicas + 1, "Add a replica") };
    const to = Math.max(0.4, Math.round((target - 0.1) * 10) / 10);
    return { level: "bad", title: `${(x.errorRate * 100).toFixed(1)}% failed in the last rush: the new servers came too late`, why: `Scaling starts when servers pass ${pct(target)} busy. After that they need ${SPEC.autoscale.noticeS + SPEC.autoscale.bootS} seconds, and the traffic keeps rising meanwhile.`, fix: set(api.id, "target", to, `Aim for ${pct(to)} busy`) };
  }
  return { level: "warn", title: "It works, but costs too much", why: `The average bill was ${usd(x.bill)}. Servers that run all day cost 24 hours; the rush lasts two.`, fix: target === 0 ? set(api.id, "target", 0.6, "Turn on autoscaling") : set(api.id, "instances", Math.max(1, instances - 1), "Run fewer servers in quiet hours") };
}

/** What to do next in a challenge whose numbers already look fine. "structure" = fix weak spots first. */
function goalAdvice(lab: ArchitectureLab, nodes: readonly NodeView[], id: string): Diagnosis | "structure" | null {
  const api = nodes.find((n) => n.kind === "service");
  const db = nodes.find((n) => n.kind === "db");
  if (!api) return null;
  if (id === "lose-one" && lab.serviceInstancesDown() === 0) {
    if (api.units.some((u) => !u.up)) return null;
    const left = (api.settings.instances - 1) * SPEC.service[api.settings.size].capacity;
    if (left * 0.95 < api.load) return { level: "warn", title: "No room to lose a server", why: `If one stops, the other ${api.settings.instances - 1} must do ${num(api.load)} requests a second. They can do ${num(left)}.`, fix: set(api.id, "instances", api.settings.instances + 1, `Run ${api.settings.instances + 1} servers`) };
    return { level: "ok", title: "Ready for the test", why: "The others can carry one server’s share. Now prove it.", fix: act("kill", "Stop one server", api.id) };
  }
  if (id === "db-failover" && lab.sincePrimaryFailure() == null && db) {
    if (db.settings.replicas < 1) return "structure";
    return { level: "ok", title: "Ready for the test", why: "A replica is there to take over. Now prove it.", fix: act("fail-primary", "Fail the primary", db.id) };
  }
  if (id === "add-shard" && db) {
    if (lab.resharding(db.id)) return { level: "ok", title: "Keys are moving", why: "The databases copy keys on top of their normal work. Errors must stay under 1% until it’s done.", fix: null };
    if (db.settings.shards > 3 && !lab.cleanReshard()) return { level: "bad", title: "The move is over, but requests failed", why: "Start again and make the move smaller.", fix: act("restart-challenge", "Start again") };
    const moved = movedOnReshard(db.settings.placement, 3, 4);
    if (db.settings.placement === "mod") return { level: "warn", title: `A fourth shard would move ${pct(moved)} of the keys`, why: "With hash % N, changing N changes almost every answer. The databases are already busy and would have to do all that copying too.", fix: set(db.id, "placement", "ring", "Use consistent hashing") };
    if (db.settings.shards === 3) return { level: "ok", title: "Ready to grow", why: `Only ${pct(moved)} of the keys have to move now.`, fix: set(db.id, "shards", 4, "Add the fourth shard") };
  }
  if (id === "lose-zone" && !lab.zoneDark()) {
    if (lab.spofs().length || lab.zoneRisks().length) return "structure";
    return { level: "ok", title: "Ready for the test", why: "Every part has a copy in another zone, and two zones can carry the traffic. Now prove it.", fix: act("lose-zone", "Lose zone A") };
  }
  if (lab.goalState()?.needsDb || id === "no-spof") return "structure";
  return null;
}

function onTarget(lab: ArchitectureLab, m: ArchMetrics, nodes: readonly NodeView[], goal: GoalState): Diagnosis {
  if (goal.budget != null && m.costPerMonth > goal.budget) {
    const idle = nodes.filter((n) => n.kind === "service" || n.kind === "db").sort((a, b) => b.cost - a.cost)[0];
    const parts = [...nodes].sort((a, b) => b.cost - a.cost).slice(0, 2).map((n) => `${n.name} ${usd(n.cost)}`).join(", ");
    return { level: "warn", title: `It works, but it’s ${usd(m.costPerMonth - goal.budget)} over budget`, why: `The biggest items: ${parts}. Look for something that is mostly idle.`, fix: idle ? { ...NONE, node: idle.id, field: idle.kind === "db" ? "replicas" : "instances", label: `Open ${idle.name}` } : null };
  }
  if (goal.passing) return { level: "ok", title: "On target", why: goal.holdS > 0 ? "Now it has to stay like this for a few seconds." : "That’s the goal.", fix: null };
  const busy = nodes.filter((n) => n.kind !== "client" && n.kind !== "workers").sort((a, b) => b.util - a.util)[0];
  if (busy && busy.util > 0.8) {
    const fix = busy.kind === "service" ? moreServers(busy, busy.settings.zones, 0.7) : busy.kind === "db" ? set(busy.id, "replicas", Math.min(3, busy.settings.replicas + 1), "Add a replica") : null;
    return { level: "warn", title: `Nothing fails, but ${busy.name} is ${pct(busy.util)} busy`, why: "Close to full, requests queue up behind each other, and that makes the slowest ones slow.", fix };
  }
  return { level: "ok", title: "Looks healthy", why: "Give it a few seconds, and compare the numbers with the goal.", fix: null };
}

export interface GoalState {
  id: string;
  won: boolean;
  win: string;
  /** The goal holds right now. */
  passing: boolean;
  holdS: number;
  budget: number | null;
  /** A design-it challenge: needs a database and no weak spots. */
  needsDb: boolean;
}
