/* Kafka Cluster Lab: a free-form simulation of a whole cluster.
 * Brokers host partition replicas; topics have partitions, a replication factor and min.insync.replicas;
 * producers write with acks and a key strategy; consumer groups divide partitions and track offsets.
 * Messages are counted, not stored, so the lab can run any size of cluster smoothly.
 * Times are scaled down (replica lag timeout 3 s instead of 30 s) so effects show quickly. */
(() => {
const E = window.Explainer, esc = E.esc;
const NKEYS = 12;
const COLORS = ["#3451d1", "#c2410c", "#15803d", "#7b5cd6", "#0f8aa8", "#c2416b"];
const REPL_DELAY = 0.5, SLOW_DELAY = 4, ISR_TIMEOUT = 3, ELECTION = 1.0, REBALANCE = 1.5, MAX_BROKERS = 6;

/* ---------- scenarios and challenges ---------- */
function starter(L, o = {}) {
  L.addBroker(true); L.addBroker(true); L.addBroker(true);
  L.createTopic({name:"orders", partitions:o.partitions ?? 3, rf:3, minIsr:o.minIsr ?? 2}, true);
  L.createProducer({topic:"orders", rate:o.rate ?? 4, acks:o.acks ?? "all", keys:o.keys ?? "spread"}, true);
  L.createGroup({name:"fulfilment", topic:"orders", consumers:o.consumers ?? 3, rate:o.crate ?? 2, reset:"latest"}, true);
}
const SCENARIOS = {
  starter: {title:"Starter cluster", setup: L => starter(L)},
  empty: {title:"Empty cluster (3 brokers)", setup: L => { L.addBroker(true); L.addBroker(true); L.addBroker(true); }},
};
const CHALLENGES = [
  {id:"blackfriday", title:"Survive Black Friday",
   goal:"The producer sends 6 events/s and each consumer handles 2/s. Get the fulfilment group to keep up on every partition for 5 seconds.",
   hint:"Select the topic to add partitions, and the group to add consumers. You need enough of both.",
   win:"Done. With 12 keys spread over the partitions you need at least 4 partitions and 4 consumers. Neither works alone.",
   setup: L => starter(L, {partitions:1, consumers:1, rate:6}), check: L => L.keepsUp("fulfilment")},
  {id:"lose", title:"Lose an acknowledged write",
   goal:"Make Kafka lose a write it has already told the producer was successful.",
   hint:"Select the producer and set acks=1. Then kill a broker that leads partitions (filled chips marked L). It depends on timing: if nothing is lost, restart the broker and try again.",
   win:"Lost. With acks=1 the leader acknowledges before followers copy the write; when it dies, a follower takes over without those writes.",
   setup: L => starter(L, {rate:10}), check: L => L.totalLost() > 0, instant:true},
  {id:"failsafe", title:"Survive a broker failure",
   goal:"Kill a broker while losing nothing that was acknowledged, and keep writes being acknowledged for 5 seconds.",
   hint:"acks=1 is set. Change it before you kill anything. If you lose data, press Restart.",
   win:"Exactly. acks=all only acknowledges writes every in-sync replica has, so a new leader always has them.",
   setup: L => starter(L, {acks:"1"}), check: L => L.brokers.some(b => !b.up) && L.producers.every(p => p.acks === "all") && L.totalLost() === 0 && L.ackRate() > 0.5,
   fail: L => L.totalLost() > 0 ? "Acknowledged writes were lost. Press Restart and change the settings before killing a broker." : null},
  {id:"twodown", title:"Fail safe, not silent",
   goal:"Two brokers will fail. Make the cluster refuse writes rather than accept them with a single copy.",
   hint:"Select the topic: min.insync.replicas decides how many in-sync copies acks=all requires. Then kill two brokers.",
   win:"Writes are being rejected with NotEnoughReplicas instead of silently living on one disk. Availability traded for durability.",
   setup: L => starter(L, {minIsr:1}), check: L => L.brokers.filter(b => !b.up).length >= 2 && L.topics.some(t => t.minIsr >= 2) && L.recentRejects() > 0, instant:true},
  {id:"hotkey", title:"Cool down a hot partition",
   goal:"Half of all events share one key. Lag grows on a single partition even though there are 4 consumers. Fix it without adding consumers or partitions.",
   hint:"Look at the producer's key strategy. Which partition does one key always go to?",
   win:"Spreading the keys spreads the load. In real systems, use a better key (e.g. orderId instead of a single merchantId), or add a suffix to hot keys.",
   setup: L => starter(L, {partitions:4, consumers:4, rate:6, keys:"hot"}), check: L => L.keepsUp("fulfilment", 4)},
];

class KafkaLab {
  constructor(root) {
    this.root = root;
    this.board = root.querySelector(".lab-board");
    this.links = root.querySelector(".lab-links");
    this.dotsEl = root.querySelector(".lab-dots");
    this.side = root.querySelector(".side-body");
    this.chalEl = root.querySelector(".active-chal");
    this.logEl = root.querySelector(".lab-log-list");
    this.sideTab = "inspect"; this.paused = false; this.done = new Set(); this.form = {};
    root.addEventListener("pointerdown", e => {
      const s = e.target.closest("[data-sel]");
      if (s && this.board.contains(s) && !e.target.closest("[data-act]")) { this.sel = s.dataset.sel; this.sideTab = "inspect"; this.renderSide(); this.sig = null; }
    });
    root.addEventListener("click", e => { const a = e.target.closest("[data-act]"); if (a) this.act(a.dataset.act, a); });
    root.addEventListener("input", e => { const f = e.target.closest("[data-field]"); if (f) this.field(f.dataset.field, f.value); });
    addEventListener("resize", () => { this.sig = null; });
    this.load("starter");
    E.loop(root, dt => { if (!this.paused) this.update(dt); this.draw(); });
  }

  /* ------------------------------------------------------------------ model */
  load(name, challenge) {
    this.t = 0; this.brokers = []; this.topics = []; this.producers = []; this.groups = [];
    this.dots = []; this.sel = null; this.pid = 1; this.hold = 0; this.rejectLog = -10; this.rejectAt = null; this.ackHist = [];
    this.logEl.innerHTML = "";
    this.scenario = name; this.challenge = challenge || null; this.won = false;
    if (challenge) challenge.setup(this); else SCENARIOS[name].setup(this);
    this.log(challenge ? `Challenge: ${challenge.title}` : `Loaded: ${SCENARIOS[name].title}`, "info");
    this.sig = null; this.renderSide(); this.renderChallenge();
  }
  broker(id) { return this.brokers.find(b => b.id === id); }
  topic(name) { return this.topics.find(t => t.name === name); }
  producerFor(topic) { return this.producers.find(p => p.topic === topic.name); }
  tp(t, p) { return `${t.name}-${p.i}`; }

  log(msg, cls = "") {
    const d = document.createElement("div"); if (cls) d.className = cls;
    d.innerHTML = `<time>${this.t.toFixed(1).padStart(5, " ")}s</time>${esc(msg)}`;
    this.logEl.prepend(d);
    while (this.logEl.children.length > 120) this.logEl.lastChild.remove();
  }

  addBroker(quiet) {
    if (this.brokers.length >= MAX_BROKERS) return this.log(`A ${MAX_BROKERS}-broker limit keeps the lab readable.`, "warn");
    const id = this.brokers.length ? Math.max(...this.brokers.map(b => b.id)) + 1 : 1;
    this.brokers.push({id, up:true, slow:false});
    if (!quiet) this.log(`Broker ${id} joined the cluster. Existing partitions don't move onto it automatically (that needs a partition reassignment); new topics and partitions can use it.`, "ok");
  }

  placeReplicas(rf, offset) {
    const ups = this.brokers.filter(b => b.up).map(b => b.id);
    return Array.from({length:rf}, (_, k) => ups[(offset + k) % ups.length]);
  }

  newPartition(t, i) {
    const reps = this.placeReplicas(t.rf, i + this.topics.indexOf(t));
    const p = {i, replicas:reps, leader:reps[0], isr:new Set(reps), leo:{}, hw:0, t:[], mode:[], ackPtr:0, pending:0, electAt:null, offline:false, oldLeader:null, lastIsr:[]};
    reps.forEach(b => p.leo[b] = 0);
    return p;
  }

  createTopic({name, partitions, rf, minIsr}, quiet) {
    name = (name || "").trim().replace(/[^a-zA-Z0-9._-]/g, "");
    const ups = this.brokers.filter(b => b.up).length;
    if (!name) return "Give the topic a name.";
    if (this.topic(name)) return `A topic called ${name} already exists.`;
    if (rf > ups) return `Replication factor ${rf} needs at least ${rf} running brokers (you have ${ups}).`;
    const t = {name, rf, minIsr:Math.min(minIsr, rf), color:COLORS[this.topics.length % COLORS.length], parts:[]};
    this.topics.push(t);
    for (let i = 0; i < partitions; i++) t.parts.push(this.newPartition(t, i));
    if (!quiet) this.log(`Created topic ${name}: ${partitions} partition${partitions > 1 ? "s" : ""}, replication factor ${rf}, min.insync.replicas ${t.minIsr}. Leaders are spread across brokers.`, "ok");
    return null;
  }

  addPartition(t) {
    if (t.parts.length >= 12) return;
    if (t.rf > this.brokers.filter(b => b.up).length) return this.log(`Can't add a partition: replication factor ${t.rf} needs ${t.rf} running brokers.`, "warn");
    t.parts.push(this.newPartition(t, t.parts.length));
    this.log(`${t.name} now has ${t.parts.length} partitions. hash(key) % ${t.parts.length} changed, so existing keys may now land in different partitions (ordering per key breaks at this moment).`, "warn");
    for (const g of this.groups) if (g.topic === t.name) { g.committed[t.parts.length - 1] = 0; g.reason = `${t.name} gained a partition`; }
  }

  createProducer({topic, rate, acks, keys}, quiet) {
    const t = this.topic(topic); if (!t) return "Pick a topic.";
    if (this.producerFor(t)) return `${topic} already has a producer.`;
    this.producers.push({id:this.pid++, topic, rate:+rate, acks, keys, acc:0, rr:0, batch:0, stats:{sent:0, acked:0, lost:0, rejected:0, retried:0}});
    if (!quiet) this.log(`Producer started on ${topic}: ${rate}/s, acks=${acks}, keys: ${keys}.`, "ok");
    return null;
  }

  createGroup({name, topic, consumers, rate, reset}, quiet) {
    name = (name || "").trim().replace(/[^a-zA-Z0-9._-]/g, "");
    const t = this.topic(topic);
    if (!name) return "Give the group a name.";
    if (this.groups.some(g => g.name === name)) return `A group called ${name} already exists.`;
    if (!t) return "Pick a topic.";
    const g = {name, topic, rate:+rate, reset, members:[], committed:{}, sig:null, rebalanceUntil:null, reason:"", n:0};
    t.parts.forEach(p => g.committed[p.i] = reset === "earliest" ? 0 : p.hw);
    for (let i = 0; i < consumers; i++) this.addConsumer(g, true);
    this.groups.push(g);
    if (!quiet) this.log(`Consumer group ${name} subscribed to ${topic} with ${consumers} consumer${consumers > 1 ? "s" : ""}, starting from the ${reset} offset.`, "ok");
    return null;
  }
  addConsumer(g, quiet) {
    if (g.members.length >= 8) return;
    g.members.push({id:`C${++g.n}`, dead:false, assigned:[], budget:0, rr:0});
    if (!quiet) g.reason = `C${g.n} joined`;
  }

  kill(id) {
    const b = this.broker(id); if (!b || !b.up) return;
    b.up = false;
    let led = 0;
    this.forParts((t, p) => {
      if (!p.replicas.includes(id)) return;
      if (p.leader === id) { led++; p.lastIsr = [...p.isr]; p.oldLeader = id; p.leader = null; p.electAt = this.t + ELECTION; }
      p.isr.delete(id);
    });
    this.log(`Broker ${id} went down.${led ? ` It led ${led} partition${led > 1 ? "s" : ""}; the controller will elect new leaders from the ISR.` : " It led no partitions, so only follower copies are affected."}`, "bad");
  }

  restart(id) {
    const b = this.broker(id); if (!b || b.up) return;
    b.up = true;
    this.log(`Broker ${id} restarted. Its replicas truncate to the high watermark and catch up from the leaders.`, "ok");
    this.forParts((t, p) => {
      if (!p.replicas.includes(id)) return;
      if (p.offline && p.lastIsr.includes(id)) {
        p.leo[id] = Math.min(p.leo[id], p.t.length);
        p.leader = id; p.isr = new Set([id]); p.offline = false; p.electAt = null;
        this.log(`${this.tp(t, p)} is back online with broker ${id} as leader.`, "ok");
      } else if (p.leader !== id) p.leo[id] = Math.min(p.leo[id], p.hw);
    });
  }

  elect(t, p) {
    p.electAt = null;
    const cands = p.replicas.filter(b => p.isr.has(b) && this.broker(b).up);
    if (!cands.length) {
      p.offline = true;
      this.log(`${this.tp(t, p)} is OFFLINE: no in-sync replica is alive. Unclean leader election is off, so Kafka waits rather than lose data.`, "bad");
      return;
    }
    const nl = cands[0], newLeo = p.leo[nl], old = p.oldLeader, oldLeo = old != null ? p.leo[old] : newLeo;
    let lost = 0, retry = 0;
    for (let o = newLeo; o < oldLeo; o++) { if (p.mode[o] !== "all") lost++; else if (o >= p.ackPtr) retry++; }
    p.t.length = newLeo; p.mode.length = newLeo;
    for (const b of p.replicas) if (b !== old && p.leo[b] > newLeo) p.leo[b] = newLeo;
    p.hw = Math.min(p.hw, newLeo); p.ackPtr = Math.min(p.ackPtr, newLeo);
    p.leader = nl;
    const pr = this.producerFor(t);
    if (pr) { pr.stats.lost += lost; pr.stats.retried += retry; }
    p.pending += retry;
    this.log(`${this.tp(t, p)}: broker ${nl} is the new leader.` + (lost ? ` ${lost} acknowledged write${lost > 1 ? "s were" : " was"} LOST: they existed only on broker ${old}.` : " No acknowledged writes lost.") + (retry ? ` ${retry} unacknowledged write${retry > 1 ? "s" : ""} will be retried by the producer.` : ""), lost ? "bad" : "ok");
  }

  forParts(fn) { for (const t of this.topics) for (const p of t.parts) fn(t, p); }

  share(pr, t, i) {
    const P = t.parts.length, spread = Array.from({length:NKEYS}, (_, k) => k).filter(k => k % P === i).length / NKEYS;
    return pr.keys === "none" ? 1 / P : pr.keys === "hot" ? 0.5 * (i === 0 ? 1 : 0) + 0.5 * spread : spread;
  }

  send(pr, t, p) {
    if (p.leader == null) { if (pr.acks === "0") pr.stats.lost++; else if (p.pending < 300) p.pending++; else pr.stats.rejected++; return; }
    if (pr.acks === "all" && p.isr.size < t.minIsr) {
      pr.stats.rejected++; this.rejectAt = this.t;
      if (this.t - this.rejectLog > 4) { this.rejectLog = this.t; this.log(`${this.tp(t, p)}: write rejected, NotEnoughReplicas (ISR ${p.isr.size} < min.insync.replicas ${t.minIsr}).`, "warn"); }
      return;
    }
    const L = p.leader, o = p.leo[L]++;
    p.t[o] = this.t; p.mode[o] = pr.acks;
    if (pr.acks !== "all") pr.stats.acked++;
    this.dot(`prod:${pr.id}`, `rep:${t.name}:${p.i}:${L}`, t.color);
  }

  update(dt) {
    this.t += dt;
    // elections
    this.forParts((t, p) => { if (p.leader == null && p.electAt != null && this.t >= p.electAt) this.elect(t, p); });
    // producers
    for (const pr of this.producers) {
      const t = this.topic(pr.topic); if (!t) continue;
      pr.acc += dt * pr.rate;
      while (pr.acc >= 1) {
        pr.acc -= 1; pr.stats.sent++;
        const P = t.parts.length;
        let i;
        if (pr.keys === "none") { if (++pr.batch >= 4) { pr.batch = 0; pr.rr = (pr.rr + 1) % P; } i = pr.rr % P; }
        else { const k = pr.keys === "hot" && Math.random() < 0.5 ? 0 : Math.floor(Math.random() * NKEYS); i = k % P; }
        this.send(pr, t, t.parts[i]);
      }
    }
    // replication, ISR, high watermark, acks=all acknowledgements, retries
    this.forParts((t, p) => {
      const L = p.leader; if (L == null) return;
      for (const b of p.replicas) {
        if (b === L) continue;
        const br = this.broker(b); if (!br.up) continue;
        const d = br.slow ? SLOW_DELAY : REPL_DELAY;
        while (p.leo[b] < p.leo[L] && this.t - p.t[p.leo[b]] >= d) p.leo[b]++;
        const behind = p.leo[b] < p.leo[L] ? this.t - p.t[p.leo[b]] : 0;
        if (p.isr.has(b) && behind > ISR_TIMEOUT) { p.isr.delete(b); this.log(`${this.tp(t, p)}: broker ${b} fell out of the ISR (more than ${ISR_TIMEOUT}s behind the leader).`, "warn"); }
        else if (!p.isr.has(b) && behind < 0.8) { p.isr.add(b); this.log(`${this.tp(t, p)}: broker ${b} caught up and rejoined the ISR.`, "ok"); }
      }
      let m = Infinity; for (const b of p.isr) m = Math.min(m, p.leo[b]);
      if (m !== Infinity) p.hw = Math.max(p.hw, Math.min(m, p.leo[L]));
      const pr = this.producerFor(t);
      while (p.ackPtr < p.hw) { if (p.mode[p.ackPtr] === "all" && pr) pr.stats.acked++; p.ackPtr++; }
      if (p.pending && pr) { const n = Math.min(p.pending, 40); p.pending -= n; for (let k = 0; k < n; k++) this.send(pr, t, p); }
    });
    // consumer groups
    for (const g of this.groups) {
      const t = this.topic(g.topic); if (!t) continue;
      const sig = g.members.filter(m => !m.dead).map(m => m.id).join(",") + "|" + t.parts.length;
      if (sig !== g.sig) {
        const first = g.sig == null; g.sig = sig;
        g.members.forEach(m => m.assigned = []);
        if (first) this.assign(g, t, true);
        else { g.rebalanceUntil = this.t + REBALANCE; this.log(`Group ${g.name} is rebalancing${g.reason ? ` (${g.reason})` : ""}. All its consumers pause.`, "warn"); }
        g.reason = "";
      }
      if (g.rebalanceUntil != null) { if (this.t >= g.rebalanceUntil) this.assign(g, t); else continue; }
      for (const m of g.members) {
        if (m.dead || !m.assigned.length) continue;
        m.budget = Math.min(m.budget + g.rate * dt, 2);
        let guard = 0;
        while (m.budget >= 1 && guard++ < 10) {
          let did = false;
          for (let k = 0; k < m.assigned.length; k++) {
            const i = m.assigned[(m.rr + k) % m.assigned.length], p = t.parts[i], c = g.committed[i] || 0;
            if (p.leader != null && !p.offline && c < p.hw) {
              g.committed[i] = c + 1; m.budget -= 1; m.rr = (m.rr + k + 1) % m.assigned.length; did = true;
              this.dot(`rep:${t.name}:${i}:${p.leader}`, `cons:${g.name}:${m.id}`, t.color);
              break;
            }
          }
          if (!did) { m.budget = Math.min(m.budget, 1); break; }
        }
      }
    }
    // dots
    for (const d of this.dots) d.k += dt / 0.6;
    this.dots = this.dots.filter(d => d.k < 1);
    // acknowledgement rate (for challenges)
    const acked = this.producers.reduce((a, p) => a + p.stats.acked, 0);
    this.ackHist.push([this.t, acked]);
    while (this.ackHist.length > 2 && this.ackHist[0][0] < this.t - 3) this.ackHist.shift();
    this.checkChallenge(dt);
  }

  assign(g, t, quiet) {
    g.rebalanceUntil = null;
    const alive = g.members.filter(m => !m.dead);
    g.members.forEach(m => m.assigned = []);
    if (alive.length) t.parts.forEach((p, i) => alive[i % alive.length].assigned.push(i));
    if (!quiet) {
      const idle = alive.filter(m => !m.assigned.length).map(m => m.id);
      this.log(`Group ${g.name} finished rebalancing: ` + alive.filter(m => m.assigned.length).map(m => `${m.id}→${m.assigned.map(i => "P" + i).join(",")}`).join(" ") + (idle.length ? `. ${idle.join(", ")} idle (more consumers than partitions).` : "."), "ok");
    }
  }

  /* ------------------------------------------------------------ challenge helpers */
  totalLost() { return this.producers.reduce((a, p) => a + p.stats.lost, 0); }
  ackRate() { const h = this.ackHist; return h.length > 1 ? (h[h.length - 1][1] - h[0][1]) / Math.max(0.1, h[h.length - 1][0] - h[0][0]) : 0; }
  recentRejects() { return this.rejectAt != null && this.t - this.rejectAt < 1 ? 1 : 0; }
  keepsUp(name, maxConsumers = Infinity) {
    const g = this.groups.find(x => x.name === name); if (!g) return false;
    const t = this.topic(g.topic), pr = t && this.producerFor(t);
    if (!t || !pr || g.rebalanceUntil != null || pr.rate < 6) return false;
    if (g.members.filter(m => !m.dead).length > maxConsumers) return false;
    return t.parts.every((p, i) => {
      const owner = g.members.find(m => !m.dead && m.assigned.includes(i));
      return owner && p.leader != null && pr.rate * this.share(pr, t, i) < 0.98 * g.rate / owner.assigned.length;
    });
  }
  checkChallenge(dt) {
    const c = this.challenge; if (!c || this.won) return;
    const ok = c.check(this);
    this.hold = ok ? this.hold + dt : 0;
    if (ok && (c.instant || this.hold >= 5)) { this.won = true; this.done.add(c.id); this.log(`Challenge complete: ${c.title}`, "ok"); }
    this.renderChallenge();
  }

  /* ------------------------------------------------------------ actions */
  act(a, el) {
    const [cmd, ...args] = a.split(":");
    const sel = () => { this.sig = null; this.renderSide(); };
    switch (cmd) {
      case "add-broker": this.addBroker(); this.sel = `broker:${this.brokers[this.brokers.length - 1].id}`; break;
      case "new": this.sel = `new-${args[0]}`; this.sideTab = "inspect"; this.form = this.defaultForm(args[0]); break;
      case "pause": this.paused = !this.paused; el.textContent = this.paused ? "Resume" : "Pause"; return;
      case "reset": this.load(this.scenario, this.challenge); return;
      case "scenario": this.load(args[0]); return;
      case "tab": this.sideTab = args[0]; break;
      case "chal": this.load("starter", CHALLENGES.find(c => c.id === args[0])); this.sideTab = "inspect"; break;
      case "stop-chal": this.challenge = null; this.renderChallenge(); break;
      case "kill": this.kill(+args[0]); break;
      case "restart": this.restart(+args[0]); break;
      case "slow": { const b = this.broker(+args[0]); b.slow = !b.slow; this.log(b.slow ? `Broker ${b.id} is now slow (think GC pauses or a failing disk). Followers on it will fall behind.` : `Broker ${b.id} is healthy again.`, b.slow ? "warn" : "ok"); break; }
      case "rm-broker": { const id = +args[0]; this.brokers = this.brokers.filter(b => b.id !== id); this.sel = null; this.log(`Broker ${id} was removed from the cluster.`); break; }
      case "add-part": this.addPartition(this.topic(args[0])); break;
      case "minisr": { const t = this.topic(args[0]); t.minIsr = +args[1]; this.log(`${t.name}: min.insync.replicas = ${t.minIsr}.`); break; }
      case "del-topic": { const n = args[0]; this.topics = this.topics.filter(t => t.name !== n); this.producers = this.producers.filter(p => p.topic !== n); this.groups = this.groups.filter(g => g.topic !== n); this.sel = null; this.log(`Topic ${n} deleted, with its producer and consumer groups.`, "warn"); break; }
      case "p": { const p = this.producers.find(x => x.id === +args[0]); p[args[1]] = args[2]; this.log(`Producer on ${p.topic}: ${args[1] === "acks" ? "acks=" + args[2] : "keys: " + args[2]}.`); break; }
      case "del-prod": this.producers = this.producers.filter(p => p.id !== +args[0]); this.sel = null; break;
      case "g-add": { const g = this.groups.find(x => x.name === args[0]); this.addConsumer(g); break; }
      case "g-rm": { const g = this.groups.find(x => x.name === args[0]); if (g.members.length > 1) { const m = g.members.pop(); g.reason = `${m.id} left`; } break; }
      case "crash": { const g = this.groups.find(x => x.name === args[0]), m = g.members.find(x => x.id === args[1]); m.dead = !m.dead; g.reason = `${m.id} ${m.dead ? "crashed" : "came back"}`; break; }
      case "del-group": this.groups = this.groups.filter(g => g.name !== args[0]); this.sel = null; break;
      case "form": this.form[args[0]] = args[1]; break;
      case "create": {
        this.form.err = null;
        const f = this.form, err = args[0] === "topic" ? this.createTopic({name:f.name, partitions:+f.partitions, rf:+f.rf, minIsr:+f.minIsr})
          : args[0] === "producer" ? this.createProducer({topic:f.topic, rate:+f.rate, acks:f.acks, keys:f.keys})
          : this.createGroup({name:f.name, topic:f.topic, consumers:+f.consumers, rate:+f.rate, reset:f.reset});
        if (err) { this.form.err = err; break; }
        this.sel = args[0] === "topic" ? `topic:${f.name.trim()}` : args[0] === "producer" ? `producer:${this.pid - 1}` : `group:${f.name.trim()}`;
        break;
      }
      default: return;
    }
    sel();
  }

  field(key, v) {
    const [kind, id, prop] = key.split(":");
    if (kind === "form") { this.form[id] = v; const o = this.side.querySelector(`[data-out="${id}"]`); if (o) o.textContent = v; return; }
    if (kind === "p") { const p = this.producers.find(x => x.id === +id); p.rate = +v; }
    if (kind === "g") { const g = this.groups.find(x => x.name === id); g.rate = +v; }
    const o = this.side.querySelector(`[data-out="${key}"]`); if (o) o.textContent = v;
  }

  defaultForm(kind) {
    const free = this.topics.filter(t => !this.producerFor(t));
    const ups = this.brokers.filter(b => b.up).length;
    if (kind === "topic") return {name:`topic-${this.topics.length + 1}`, partitions:3, rf:Math.min(3, ups), minIsr:Math.min(2, ups)};
    if (kind === "producer") return {topic:(free[0] || {}).name, rate:4, acks:"all", keys:"spread"};
    return {name:`group-${this.groups.length + 1}`, topic:(this.topics[0] || {}).name, consumers:2, rate:2, reset:"latest"};
  }

  /* ------------------------------------------------------------ rendering: board */
  structure() {
    return JSON.stringify([this.sel, this.brokers.map(b => [b.id, b.up, b.slow]),
      this.topics.map(t => [t.name, t.parts.map(p => [p.leader, [...p.isr].sort(), p.offline, p.replicas])]),
      this.producers.map(p => [p.id, p.topic, p.rate, p.acks, p.keys]),
      this.groups.map(g => [g.name, g.rate, g.rebalanceUntil != null, g.members.map(m => [m.id, m.dead, m.assigned])]),
      innerWidth]);
  }

  renderBoard() {
    const selCls = key => this.sel === key ? " sel" : "";
    const repChip = (t, p, b) => {
      const br = this.broker(b), lead = p.leader === b;
      const cls = !br.up ? "dead" : p.offline ? "offline" : lead ? "leader" : p.isr.has(b) ? "" : "osr";
      return `<span class="rep ${cls}" style="--c:${t.color}" data-anchor="rep:${t.name}:${p.i}:${b}" data-sel="topic:${t.name}" title="${esc(`${t.name} partition ${p.i} on broker ${b}: ${!br.up ? "broker down" : p.offline ? "offline" : lead ? "leader" : p.isr.has(b) ? "in-sync follower" : "out of sync"}`)}">${esc(t.name)}-${p.i}${lead ? " <em>L</em>" : ""}${!lead && br.up && !p.offline ? `<em data-v="behind:${t.name}:${p.i}:${b}"></em>` : ""}</span>`;
    };
    const prods = this.producers.map(pr => {
      const t = this.topic(pr.topic);
      return `<div class="lcard${selCls("producer:" + pr.id)}" data-sel="producer:${pr.id}" data-anchor="prod:${pr.id}" style="border-left:3px solid ${t.color}">
        <div class="lcard-h"><b>Producer</b><span>→ ${esc(pr.topic)}</span></div>
        <div class="kv"><span><b>${pr.rate}</b>/s</span><span>acks=<b>${pr.acks}</b></span><span>keys <b>${pr.keys}</b></span></div>
        <div class="kv"><span>acked <b data-v="pa:${pr.id}"></b></span><span>lost <b class="bad" data-v="pl:${pr.id}"></b></span><span>rejected <b class="warn" data-v="pr:${pr.id}"></b></span></div></div>`;
    }).join("") || `<button class="empty" data-act="new:producer">+ Add a producer</button>`;
    const topics = this.topics.map(t => `<span class="tchip${selCls("topic:" + t.name)}" style="--c:${t.color}" data-sel="topic:${t.name}"><i></i>${esc(t.name)} <small>${t.parts.length}p · RF${t.rf} · min.isr ${t.minIsr}</small></span>`).join("")
      || `<button class="empty" data-act="new:topic">+ Create a topic</button>`;
    const brokers = this.brokers.map(b => {
      const reps = []; this.forParts((t, p) => { if (p.replicas.includes(b.id)) reps.push(repChip(t, p, b.id)); });
      const leads = this.topics.reduce((a, t) => a + t.parts.filter(p => p.leader === b.id).length, 0);
      return `<div class="lcard${b.up ? "" : " down"}${selCls("broker:" + b.id)}" data-sel="broker:${b.id}">
        <div class="lcard-h"><b>Broker ${b.id}</b><span class="${!b.up ? "bad" : b.slow ? "warn" : "okc"}">${!b.up ? "✕ down" : b.slow ? "slow" : "up"}${b.up ? ` · leads ${leads}` : ""}</span></div>
        <div class="reps">${reps.join("") || `<span class="note">no replicas</span>`}</div></div>`;
    }).join("");
    const groups = this.groups.map(g => {
      const t = this.topic(g.topic), rb = g.rebalanceUntil != null;
      return `<div class="lcard${selCls("group:" + g.name)}" data-sel="group:${g.name}" style="border-right:3px solid ${t.color}">
        <div class="lcard-h"><b>${esc(g.name)}</b><span class="${rb ? "warn" : ""}">${rb ? "rebalancing…" : "← " + esc(g.topic)}</span></div>
        ${g.members.map(m => `<div class="cm${m.dead ? " dead" : !m.assigned.length && !rb ? " idle" : ""}" data-anchor="cons:${g.name}:${m.id}"><b>${m.id}</b><span>${m.dead ? "crashed" : rb ? "waiting" : m.assigned.length ? m.assigned.map(i => "P" + i).join(" ") : "idle"}</span></div>`).join("")}
        <div class="kv" style="margin-top:6px"><span>${g.rate}/s each</span><span>lag <b data-v="gl:${g.name}"></b></span></div></div>`;
    }).join("") || `<button class="empty" data-act="new:group">+ Add a consumer group</button>`;
    this.board.innerHTML = `<svg class="lab-links"></svg>
      <div class="lab-col"><div class="eyebrow">Producers</div>${prods}</div>
      <div class="lab-cluster"><div class="eyebrow">Cluster · topics</div><div class="lab-topics">${topics}</div><div class="lab-brokers">${brokers}</div></div>
      <div class="lab-col"><div class="eyebrow">Consumer groups</div>${groups}</div>
      <svg class="lab-dots"></svg>`;
    this.links = this.board.querySelector(".lab-links"); this.dotsEl = this.board.querySelector(".lab-dots");
    this.measure();
    this.drawLinks();
    this.values();
  }

  measure() {
    const br = this.board.getBoundingClientRect(), sx = this.board.scrollLeft, sy = this.board.scrollTop;
    this.anchors = {};
    this.board.querySelectorAll("[data-anchor]").forEach(el => {
      const r = el.getBoundingClientRect();
      this.anchors[el.dataset.anchor] = {l:r.left - br.left + sx, r:r.right - br.left + sx, y:r.top - br.top + sy + r.height / 2};
    });
    const w = this.board.scrollWidth, h = this.board.scrollHeight;
    for (const s of [this.links, this.dotsEl]) { s.setAttribute("width", w); s.setAttribute("height", h); }
  }

  curve(a, b) {
    const x1 = a.r, y1 = a.y, x2 = b.l, y2 = b.y, dx = Math.max(30, (x2 - x1) * 0.5);
    return [x1, y1, x1 + dx, y1, x2 - dx, y2, x2, y2];
  }

  drawLinks() {
    let s = "";
    const line = c => `M${c[0]} ${c[1]} C ${c[2]} ${c[3]}, ${c[4]} ${c[5]}, ${c[6]} ${c[7]}`;
    for (const pr of this.producers) {
      const t = this.topic(pr.topic), a = this.anchors[`prod:${pr.id}`]; if (!t || !a) continue;
      for (const p of t.parts) { const b = p.leader != null && this.anchors[`rep:${t.name}:${p.i}:${p.leader}`]; if (b) s += `<path d="${line(this.curve(a, b))}" fill="none" stroke="${t.color}" stroke-opacity=".28" stroke-width="1.5"/>`; }
    }
    for (const g of this.groups) {
      const t = this.topic(g.topic); if (!t) continue;
      for (const m of g.members) for (const i of m.assigned) {
        const p = t.parts[i], a = p && p.leader != null && this.anchors[`rep:${t.name}:${i}:${p.leader}`], b = this.anchors[`cons:${g.name}:${m.id}`];
        if (a && b) s += `<path d="${line(this.curve(a, b))}" fill="none" stroke="${t.color}" stroke-opacity=".22" stroke-width="1.3" stroke-dasharray="4 3"/>`;
      }
    }
    this.links.innerHTML = s;
  }

  dot(from, to, color) { if (this.dots.length < 90) this.dots.push({from, to, color, k:0}); }

  drawDots() {
    let s = "";
    for (const d of this.dots) {
      const a = this.anchors[d.from], b = this.anchors[d.to]; if (!a || !b) continue;
      const [x0, y0, x1, y1, x2, y2, x3, y3] = this.curve(a, b), k = d.k, u = 1 - k;
      const x = u*u*u*x0 + 3*u*u*k*x1 + 3*u*k*k*x2 + k*k*k*x3, y = u*u*u*y0 + 3*u*u*k*y1 + 3*u*k*k*y2 + k*k*k*y3;
      s += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.6" fill="${d.color}"/>`;
    }
    this.dotsEl.innerHTML = s;
  }

  values() {
    const lag = g => { const t = this.topic(g.topic); return t ? t.parts.reduce((a, p) => a + Math.max(0, p.hw - (g.committed[p.i] || 0)), 0) : 0; };
    const get = k => {
      const [kind, a, b, c] = k.split(":");
      if (kind === "pa" || kind === "pl" || kind === "pr" || kind === "ps" || kind === "pt") {
        const p = this.producers.find(x => x.id === +a); if (!p) return "";
        return {pa:p.stats.acked, pl:p.stats.lost, pr:p.stats.rejected, ps:p.stats.sent, pt:p.stats.retried}[kind];
      }
      if (kind === "gl") { const g = this.groups.find(x => x.name === a); return g ? lag(g) : ""; }
      if (kind === "gm") {
        const g = this.groups.find(x => x.name === a), m = g && g.members.find(x => x.id === b); if (!m) return "";
        return m.dead ? "crashed" : g.rebalanceUntil != null ? "rebalancing…" : m.assigned.map(i => "P" + i).join(" ") || "idle";
      }
      const t = this.topic(a), p = t && t.parts[+b]; if (!p) return "";
      if (kind === "behind") { const d = p.leader != null ? p.leo[p.leader] - p.leo[+c] : 0; return d > 0 ? `−${d}` : ""; }
      if (kind === "tl") return p.offline ? "offline" : p.leader == null ? "electing…" : "B" + p.leader;
      if (kind === "ti") return [...p.isr].sort().map(x => "B" + x).join(" ") || "—";
      if (kind === "th") return p.hw;
      if (kind === "te") return p.leader != null ? p.leo[p.leader] : "—";
      if (kind === "tg") { const g = this.groups.find(x => x.name === c); return g ? Math.max(0, p.hw - (g.committed[p.i] || 0)) : ""; }
      return "";
    };
    this.root.querySelectorAll("[data-v]").forEach(el => { const v = String(get(el.dataset.v)); if (el.textContent !== v) el.textContent = v; });
  }

  draw() {
    const sig = this.structure();
    if (sig !== this.sig) { this.sig = sig; this.renderBoard(); }
    this.drawDots();
    const now = performance.now();
    if (!this._vt || now - this._vt > 180) { this._vt = now; this.values(); }
  }

  /* ------------------------------------------------------------ rendering: side panel */
  seg(act, options, cur) { return `<div class="seg">${options.map(o => `<button data-act="${act}:${o}" aria-pressed="${String(o) === String(cur)}">${o}</button>`).join("")}</div>`; }

  renderSide() {
    this.root.querySelectorAll(".side-tabs button").forEach(b => b.setAttribute("aria-pressed", b.dataset.act === `tab:${this.sideTab}`));
    if (this.sideTab === "challenges") {
      this.side.innerHTML = `<p class="note" style="margin-top:0">Each challenge loads a setup with a goal. The lab checks your solution as it runs.</p>` +
        CHALLENGES.map(c => `<div class="chal"><h5>${esc(c.title)}<span>${this.done.has(c.id) ? "✓ done" : ""}</span></h5><p>${esc(c.goal)}</p><button class="btn" data-act="chal:${c.id}">${this.challenge === c ? "Restart" : "Start"}</button></div>`).join("");
      return;
    }
    const [kind, id] = (this.sel || "").split(/:(.*)/s);
    let h = "";
    if (kind === "broker") {
      const b = this.broker(+id); if (!b) { this.sel = null; return this.renderSide(); }
      const rows = []; this.forParts((t, p) => { if (p.replicas.includes(b.id)) rows.push(`<tr><td>${esc(t.name)}-${p.i}</td><td>${p.leader === b.id ? "leader" : p.isr.has(b.id) ? "follower (in sync)" : "follower (out of sync)"}</td></tr>`); });
      h = `<h3>Broker ${b.id}</h3><p class="note">${b.up ? (b.slow ? "Running, but slow" : "Running") : "Down"}</p>
        <div class="btn-row">${b.up ? `<button class="btn danger" data-act="kill:${b.id}">Kill broker</button><button class="btn" data-act="slow:${b.id}">${b.slow ? "Make healthy" : "Make slow"}</button>` : `<button class="btn primary" data-act="restart:${b.id}">Restart broker</button>`}
        ${!rows.length ? `<button class="btn" data-act="rm-broker:${b.id}">Remove</button>` : ""}</div>
        <h4>Replicas on this broker</h4>${rows.length ? `<table><tr><th>Partition</th><th>Role</th></tr>${rows.join("")}</table>` : `<p class="note">None. Create a topic or add partitions to place replicas here.</p>`}
        <p class="note">Killing a broker that leads partitions triggers leader elections. Killing a follower only shrinks the ISR.</p>`;
    } else if (kind === "topic") {
      const t = this.topic(id); if (!t) { this.sel = null; return this.renderSide(); }
      const gs = this.groups.filter(g => g.topic === t.name);
      h = `<h3 style="--c:${t.color}"><i></i>${esc(t.name)}</h3><p class="note">${t.parts.length} partitions · replication factor ${t.rf}</p>
        <div class="ctl"><div class="lbl">Partitions <b>${t.parts.length}</b></div><div class="btn-row"><button class="btn" data-act="add-part:${t.name}">+ Add partition</button></div>
          <p class="note" style="margin-top:6px">Kafka can add partitions but never remove them. Adding one remaps keys.</p></div>
        <div class="ctl"><div class="lbl">min.insync.replicas</div>${this.seg(`minisr:${t.name}`, Array.from({length:t.rf}, (_, i) => i + 1), t.minIsr)}
          <p class="note" style="margin-top:6px">With acks=all, writes are rejected when fewer replicas than this are in sync.</p></div>
        <h4>Partitions</h4><table><tr><th>P</th><th>Leader</th><th>ISR</th><th>HW</th>${gs.map(g => `<th>lag ${esc(g.name)}</th>`).join("")}</tr>
        ${t.parts.map(p => `<tr><td>${p.i}</td><td data-v="tl:${t.name}:${p.i}"></td><td data-v="ti:${t.name}:${p.i}"></td><td data-v="th:${t.name}:${p.i}"></td>${gs.map(g => `<td data-v="tg:${t.name}:${p.i}:${g.name}"></td>`).join("")}</tr>`).join("")}</table>
        <p class="note">HW = high watermark: what every in-sync replica has, and the most consumers can read.</p>
        <div class="btn-row" style="margin-top:14px"><button class="btn danger" data-act="del-topic:${t.name}">Delete topic</button></div>`;
    } else if (kind === "producer") {
      const p = this.producers.find(x => x.id === +id); if (!p) { this.sel = null; return this.renderSide(); }
      h = `<h3>Producer → ${esc(p.topic)}</h3>
        <div class="ctl"><label>Rate <b data-out="p:${p.id}">${p.rate}</b></label><input type="range" min="0" max="20" step="1" value="${p.rate}" data-field="p:${p.id}"></div>
        <div class="ctl"><div class="lbl">acks</div>${this.seg(`p:${p.id}:acks`, ["0", "1", "all"], p.acks)}
          <p class="note" style="margin-top:6px">0: don't wait. 1: leader has it. all: every in-sync replica has it.</p></div>
        <div class="ctl"><div class="lbl">Keys</div>${this.seg(`p:${p.id}:keys`, ["spread", "hot", "none"], p.keys)}
          <p class="note" style="margin-top:6px">spread: 12 customer IDs. hot: one key sends half the traffic. none: no key, batches rotate across partitions.</p></div>
        <div class="stat"><div>sent<b data-v="ps:${p.id}"></b></div><div>acknowledged<b data-v="pa:${p.id}"></b></div><div class="bad">acked &amp; lost<b data-v="pl:${p.id}"></b></div><div class="warn">rejected<b data-v="pr:${p.id}"></b></div></div>
        <div class="btn-row"><button class="btn danger" data-act="del-prod:${p.id}">Remove producer</button></div>`;
    } else if (kind === "group") {
      const g = this.groups.find(x => x.name === id); if (!g) { this.sel = null; return this.renderSide(); }
      h = `<h3>Group ${esc(g.name)}</h3><p class="note">Reads ${esc(g.topic)} · started from the ${g.reset} offset</p>
        <div class="ctl"><div class="lbl">Consumers <b>${g.members.length}</b></div><div class="btn-row"><button class="btn" data-act="g-add:${g.name}">+ Consumer</button><button class="btn" data-act="g-rm:${g.name}">− Consumer</button></div></div>
        <div class="ctl"><label>Each consumer processes <b data-out="g:${g.name}">${g.rate}</b>/s</label><input type="range" min="1" max="10" step="1" value="${g.rate}" data-field="g:${g.name}"></div>
        <h4>Members</h4><table><tr><th></th><th>Partitions</th><th></th></tr>${g.members.map(m => `<tr><td>${m.id}</td><td data-v="gm:${g.name}:${m.id}"></td><td><button class="icon-btn" data-act="crash:${g.name}:${m.id}">${m.dead ? "revive" : "crash"}</button></td></tr>`).join("")}</table>
        <div class="stat"><div>total lag<b data-v="gl:${g.name}"></b></div><div>per consumer<b>${g.rate}/s</b></div></div>
        <p class="note">Any membership change triggers a rebalance: the whole group pauses while partitions are reassigned.</p>
        <div class="btn-row"><button class="btn danger" data-act="del-group:${g.name}">Delete group</button></div>`;
    } else if (kind === "new-topic") {
      const f = this.form, ups = this.brokers.filter(b => b.up).length;
      h = `<h3>New topic</h3>
        <div class="ctl"><label>Name</label><input type="text" value="${esc(f.name)}" data-field="form:name"></div>
        <div class="ctl"><label>Partitions <b data-out="partitions">${f.partitions}</b></label><input type="range" min="1" max="12" value="${f.partitions}" data-field="form:partitions"></div>
        <div class="ctl"><div class="lbl">Replication factor</div>${this.seg("form:rf", Array.from({length:Math.min(3, Math.max(1, ups))}, (_, i) => i + 1), f.rf)}</div>
        <div class="ctl"><div class="lbl">min.insync.replicas</div>${this.seg("form:minIsr", [1, 2, 3], f.minIsr)}</div>
        ${f.err ? `<p style="color:var(--bad)">${esc(f.err)}</p>` : ""}
        <div class="btn-row"><button class="btn primary" data-act="create:topic">Create topic</button></div>`;
    } else if (kind === "new-producer") {
      const f = this.form, free = this.topics.filter(t => !this.producerFor(t));
      h = `<h3>New producer</h3>` + (!free.length ? `<p class="note">Every topic already has a producer. Create another topic first.</p>` :
        `<div class="ctl"><div class="lbl">Topic</div>${this.seg("form:topic", free.map(t => t.name), f.topic)}</div>
        <div class="ctl"><label>Rate <b data-out="rate">${f.rate}</b>/s</label><input type="range" min="0" max="20" value="${f.rate}" data-field="form:rate"></div>
        <div class="ctl"><div class="lbl">acks</div>${this.seg("form:acks", ["0", "1", "all"], f.acks)}</div>
        <div class="ctl"><div class="lbl">Keys</div>${this.seg("form:keys", ["spread", "hot", "none"], f.keys)}</div>
        ${f.err ? `<p style="color:var(--bad)">${esc(f.err)}</p>` : ""}
        <div class="btn-row"><button class="btn primary" data-act="create:producer">Start producer</button></div>`);
    } else if (kind === "new-group") {
      const f = this.form;
      h = `<h3>New consumer group</h3>` + (!this.topics.length ? `<p class="note">Create a topic first.</p>` :
        `<div class="ctl"><label>Name</label><input type="text" value="${esc(f.name)}" data-field="form:name"></div>
        <div class="ctl"><div class="lbl">Topic</div>${this.seg("form:topic", this.topics.map(t => t.name), f.topic)}</div>
        <div class="ctl"><label>Consumers <b data-out="consumers">${f.consumers}</b></label><input type="range" min="1" max="8" value="${f.consumers}" data-field="form:consumers"></div>
        <div class="ctl"><label>Each processes <b data-out="rate">${f.rate}</b>/s</label><input type="range" min="1" max="10" value="${f.rate}" data-field="form:rate"></div>
        <div class="ctl"><div class="lbl">Start from (auto.offset.reset)</div>${this.seg("form:reset", ["latest", "earliest"], f.reset)}</div>
        ${f.err ? `<p style="color:var(--bad)">${esc(f.err)}</p>` : ""}
        <div class="btn-row"><button class="btn primary" data-act="create:group">Create group</button></div>`);
    } else {
      const parts = this.topics.reduce((a, t) => a + t.parts.length, 0);
      h = `<h3>Cluster</h3><p class="note">Click any broker, topic, producer or consumer group to inspect and change it.</p>
        <div class="stat"><div>brokers up<b>${this.brokers.filter(b => b.up).length} / ${this.brokers.length}</b></div><div>topics<b>${this.topics.length}</b></div><div>partitions<b>${parts}</b></div><div>consumer groups<b>${this.groups.length}</b></div></div>
        <h4>Start from</h4><div class="btn-row">${Object.entries(SCENARIOS).map(([k, s]) => `<button class="btn" data-act="scenario:${k}">${esc(s.title)}</button>`).join("")}</div>
        <h4>Things to try</h4><ul>
          <li>Kill the broker that leads the most partitions and read the event log.</li>
          <li>Set the producer to <code>acks=1</code>, then kill a leader.</li>
          <li>Make a broker slow and watch it fall out of the ISR.</li>
          <li>Add a consumer group starting from <em>earliest</em> to replay history.</li>
          <li>Add more consumers than partitions.</li></ul>
        <div class="btn-row" style="margin-top:12px"><button class="btn" data-act="tab:challenges">Open challenges →</button></div>`;
    }
    this.side.innerHTML = h;
    this.values();
  }

  renderChallenge() {
    const c = this.challenge, el = this.chalEl;
    if (!c) { el.hidden = true; return; }
    el.hidden = false; el.classList.toggle("won", this.won);
    const fail = !this.won && c.fail && c.fail(this);
    const msg = this.won ? c.win : fail || "";
    const holdTxt = !this.won && !fail && this.hold > 0 ? `Holding… ${this.hold.toFixed(1)}s of 5` : "";
    const key = `${c.id}|${this.won}|${msg}|${this.showHint}`;
    if (key === this._ck) {
      const m = el.querySelector(".meter i"); if (m) m.style.width = (this.won ? 100 : Math.min(100, this.hold / 5 * 100)) + "%";
      const ht = el.querySelector(".hold"); if (ht && ht.textContent !== holdTxt) ht.textContent = holdTxt;
      return;
    }
    this._ck = key;
    el.innerHTML = `<b>${this.won ? "✓ " : ""}${esc(c.title)}</b><div class="msg">${esc(c.goal)}</div>
      ${c.instant ? "" : `<div class="meter"><i style="width:${this.won ? 100 : Math.min(100, this.hold / 5 * 100)}%"></i></div>`}
      <div class="msg hold" style="margin-top:4px">${holdTxt}</div>
      ${msg ? `<div class="msg" style="margin-top:6px;${fail ? "color:var(--bad)" : ""}">${esc(msg)}</div>` : ""}
      <div class="btn-row" style="margin-top:8px">${this.won ? "" : `<button class="icon-btn" data-act="hint">${this.showHint ? "Hide hint" : "Hint"}</button>`}<button class="icon-btn" data-act="reset">Restart</button><button class="icon-btn" data-act="stop-chal">Close</button></div>
      ${this.showHint && !this.won ? `<div class="msg" style="margin-top:6px">${esc(c.hint)}</div>` : ""}`;
  }
}

// "hint" toggling lives outside act() so it doesn't re-render the side panel
const origAct = KafkaLab.prototype.act;
KafkaLab.prototype.act = function (a, el) {
  if (a === "hint") { this.showHint = !this.showHint; this._ck = null; this.renderChallenge(); return; }
  if (a === "stop-chal") { this.challenge = null; this.renderChallenge(); return; }
  return origAct.call(this, a, el);
};

window.KafkaLab = KafkaLab;
})();
