/* Kafka explainer: two scenes.
 *  FlowScene        producer → partitioned topic → consumer group(s): keys, ordering, lag, rebalance, redelivery
 *  ReplicationScene one partition replicated on 3 brokers: leader/followers, ISR, high watermark, acks, failover
 * Scenes only simulate and draw. The page sets their state; they never contain lesson text. */
(() => {
const E = window.Explainer, css = E.css, esc = E.esc, reduced = E.reduced;
const KEYS = [
  {k:"alice", c:"#e4572e"}, {k:"bob", c:"#22998b"}, {k:"chen", c:"#7b5cd6"}, {k:"dana", c:"#c08f00"},
  {k:"eve", c:"#2f7de1"}, {k:"farid", c:"#d1495b"}, {k:"gus", c:"#5f8f2f"}, {k:"hana", c:"#b85bb0"},
  {k:"ivan", c:"#0f8aa8"}, {k:"jin", c:"#a8642a"}, {k:"kofi", c:"#5470c6"}, {k:"lena", c:"#c2416b"}];
const COLOR = Object.fromEntries(KEYS.map(x => [x.k, x.c]));
// Teaching hash: spreads the 12 keys evenly. Real Kafka uses murmur2(key) % partitions, which is lumpier.
const hash = k => KEYS.findIndex(x => x.k === k);
const CONSUME = 2;        // events/s one consumer can process
const REBALANCE = 1.4;    // seconds of stop-the-world
const MONO = `font-family="ui-monospace,SFMono-Regular,Menlo,monospace"`;

/* ====================================================================== */
class FlowScene {
  constructor(root, uid) {
    this.root = root; this.uid = uid;
    this.svg = root.querySelector("svg"); this.cap = root.querySelector(".cap");
    this.q = k => root.querySelector(`[data-k="${k}"]`);
    this.t = 0; this.paused = false; this.redelivered = 0; this.lagHist = []; this.onTick = null;
    this.state = this.norm({}); this.groups = [];
    this.resetTopic(); this.syncGroups(true);
    const pb = this.q("pause");
    pb && pb.addEventListener("click", () => { this.paused = !this.paused; pb.textContent = this.paused ? "play" : "pause"; });
    const lg = this.q("legend");
    if (lg) lg.innerHTML = KEYS.map(x => `<span><i style="background:${x.c}"></i>${x.k}</span>`).join("");
    E.loop(root, dt => { if (!this.paused) this.update(dt); this.render(); });
  }

  norm(s) { return {partitions:1, consumers:1, group2:0, rate:1.2, highlight:null, ghost:false, dead:[], crash:null, commitEvery:0, ...s}; }

  setState(s) {
    const prev = this.state;
    this.state = this.norm(s);
    this.pendingCrash = this.state.crash != null ? {i:this.state.crash, at:this.t + 1.4} : null;
    const newTopic = this.state.partitions !== prev.partitions;
    if (newTopic) this.resetTopic();
    if (newTopic || this.state.crash != null) this.redelivered = 0;
    this.syncGroups(newTopic);
    if (this.state.commitEvery) this.groups[0].lastCommit = this.t;
  }

  resetTopic() {
    const P = this.state.partitions;
    this.parts = Array.from({length:P}, () => ({end:0, disp:0, msgs:[], committed:[0,0], pos:[0,0], maxPos:[0,0]}));
    this.seq = Object.fromEntries(KEYS.map(x => [x.k, 0]));
    this.acc = 0;
    for (let i = 0; i < 10 * P; i++) this.produce(true);
    for (const p of this.parts) { p.disp = p.end; p.committed = [p.end, p.end]; p.pos = [p.end, p.end]; p.maxPos = [p.end, p.end]; }
    for (const g of this.groups) { g.sig = null; for (const m of g.members) { m.busy = null; m.assigned = []; } }
  }

  produce(silent) {
    const key = KEYS[Math.floor(Math.random() * KEYS.length)].k;
    const pi = hash(key) % this.parts.length, p = this.parts[pi];
    p.msgs.push({o:p.end++, key, seq:++this.seq[key], born: silent ? -9 : this.t});
    if (p.msgs.length > 60) p.msgs.splice(0, p.msgs.length - 60);
  }

  syncGroups(instant) {
    const spec = [{name:"fulfilment", n:this.state.consumers, dead:this.state.dead}];
    if (this.state.group2) spec.push({name:"analytics", n:this.state.group2, dead:[]});
    spec.forEach((sp, gi) => {
      let g = this.groups[gi];
      if (!g) {
        g = this.groups[gi] = {name:sp.name, members:[], sig:null, rebalanceUntil:null, lastCommit:this.t};
        if (gi === 1) for (const p of this.parts) { const start = Math.max(0, p.end - 9); p.committed[1] = p.pos[1] = start; p.maxPos[1] = p.end; }
      }
      while (g.members.length < sp.n) g.members.push({id:(gi ? "A" : "C") + (g.members.length + 1), dead:false, busy:null, rr:0, assigned:[]});
      g.members.length = sp.n;
      g.members.forEach((m, i) => m.dead = sp.dead.includes(i));
      this.membershipChanged(gi, instant);
    });
    this.groups.length = spec.length;
  }

  membershipChanged(gi, instant) {
    const g = this.groups[gi];
    const sig = g.members.filter(m => !m.dead).map(m => m.id).join(",") + "|" + this.parts.length;
    if (sig === g.sig) return;
    const first = g.sig == null; g.sig = sig;
    // Survivors commit what they processed before giving partitions up; a crashed member can't,
    // so its partitions roll back to the last commit and those events will be processed again.
    for (const m of g.members) {
      for (const pi of m.assigned) { const p = this.parts[pi]; if (!p) continue; if (m.dead) p.pos[gi] = p.committed[gi]; else p.committed[gi] = p.pos[gi]; }
      m.busy = null; m.assigned = [];
    }
    if (instant || first) this.assign(gi); else g.rebalanceUntil = this.t + REBALANCE;
  }

  assign(gi) {
    const g = this.groups[gi]; g.rebalanceUntil = null;
    const alive = g.members.filter(m => !m.dead);
    g.members.forEach(m => m.assigned = []);
    if (alive.length) this.parts.forEach((_, i) => alive[i % alive.length].assigned.push(i));
  }

  rebalancing(gi = 0) { const g = this.groups[gi]; return !!(g && g.rebalanceUntil != null); }

  update(dt) {
    this.t += dt;
    const S = this.state;
    // Crash once the group is running and has processed events it hasn't committed yet.
    if (this.pendingCrash && this.t >= this.pendingCrash.at && !this.rebalancing(0) &&
        (!S.commitEvery || this.t - this.groups[0].lastCommit >= S.commitEvery * 0.75)) {
      const m = this.groups[0].members[this.pendingCrash.i]; this.pendingCrash = null;
      if (m) { m.dead = true; this.membershipChanged(0, false); }
    }
    if (S.rate > 0) {
      this.acc += dt * S.rate * (0.55 + Math.random() * 0.9);
      while (this.acc >= 1) { this.produce(false); this.acc -= 1; }
    }
    this.groups.forEach((g, gi) => {
      if (g.rebalanceUntil != null && this.t >= g.rebalanceUntil) this.assign(gi);
      if (g.rebalanceUntil != null) return;
      for (const m of g.members) {
        if (m.dead) continue;
        if (m.busy && this.t >= m.busy.done) {
          const p = this.parts[m.busy.p];
          p.pos[gi] = m.busy.o + 1; p.maxPos[gi] = Math.max(p.maxPos[gi], p.pos[gi]);
          if (!S.commitEvery) p.committed[gi] = p.pos[gi];
          m.busy = null;
        }
        if (!m.busy) for (let k = 0; k < m.assigned.length; k++) {
          const pi = m.assigned[(m.rr + k) % m.assigned.length], p = this.parts[pi];
          if (p.pos[gi] < p.end) {
            const o = p.pos[gi], msg = p.msgs.find(x => x.o === o);
            if (gi === 0 && o < p.maxPos[0]) { if (msg) msg.dup = true; this.redelivered++; }
            m.busy = {p:pi, o, key: msg ? msg.key : "alice", start:this.t, done:this.t + 1 / CONSUME};
            m.rr = (m.rr + k + 1) % m.assigned.length; break;
          }
        }
      }
      if (S.commitEvery && this.t - g.lastCommit >= S.commitEvery) {
        g.lastCommit = this.t;
        for (const m of g.members) if (!m.dead) for (const pi of m.assigned) this.parts[pi].committed[gi] = this.parts[pi].pos[gi];
      }
    });
    for (const p of this.parts) p.disp += (p.end - p.disp) * (reduced ? 1 : Math.min(1, dt * 7));
    this.lagHist.push([this.t, this.lag()]);
    while (this.lagHist.length && this.lagHist[0][0] < this.t - 2.5) this.lagHist.shift();
    this.onTick && this.onTick(this, dt);
  }

  lag(gi = 0) { return this.parts.reduce((a, p) => a + (p.end - p.committed[gi]), 0); }
  capacity() { return this.rebalancing(0) ? 0 : this.groups[0].members.filter(m => !m.dead && m.assigned.length).length * CONSUME; }

  /** Is every partition being drained at least as fast as it fills? (used by the sandbox challenge) */
  diagnose() {
    if (this.rebalancing(0)) return {ok:false, msg:"The group is rebalancing…"};
    const P = this.parts.length, inflow = Array(P).fill(0), g = this.groups[0];
    KEYS.forEach(x => inflow[hash(x.k) % P] += this.state.rate / KEYS.length);
    for (let p = 0; p < P; p++) {
      const owner = g.members.find(m => !m.dead && m.assigned.includes(p));
      if (!owner) return {ok:false, msg:`P${p} has no consumer, so its lag only grows.`};
      const share = CONSUME / owner.assigned.length;
      if (inflow[p] >= share * 0.98) return {ok:false, msg: owner.assigned.length > 1
        ? `${owner.id} reads ${owner.assigned.length} partitions, so it only has ${share.toFixed(1)}/s for P${p}, which receives ${inflow[p].toFixed(1)}/s.`
        : `P${p} receives ${inflow[p].toFixed(1)}/s but a consumer handles ${CONSUME}/s, and only one consumer in a group can read a partition.`};
    }
    return {ok:true};
  }

  render() {
    const W = 720, H = 400, top = 56, bot = 376, X0 = 150, X1 = 498, CW = 25, CX = 592, CWID = 110;
    const P = this.parts.length, slot = (bot - top) / P, LH = Math.min(46, slot - 18);
    const ink = css("--ink"), muted = css("--muted"), line = css("--line"), lane = css("--lane"),
          surface = css("--surface"), warn = css("--warn"), gcol = [css("--accent"), css("--accent-2")];
    const S = this.state, hl = S.highlight, G = this.groups.length;
    const laneY = i => top + slot * i + (slot - LH) / 2;
    const xOf = (p, o) => X1 - 3 - (p.disp - o) * CW;
    let s = "", fly = "";

    const py = H / 2;
    s += `<rect x="14" y="${py-40}" width="98" height="80" rx="10" fill="${surface}" stroke="${line}"/>
      <text x="63" y="${py-12}" text-anchor="middle" font-size="13" font-weight="600" fill="${ink}">Producer</text>
      <text x="63" y="${py+6}" text-anchor="middle" font-size="11" ${MONO} fill="${muted}">${S.rate.toFixed(1)}/s</text>
      <text x="63" y="${py+24}" text-anchor="middle" font-size="10" ${MONO} fill="${muted}">key % ${P}</text>`;
    for (let i = 0; i < P; i++) s += `<path d="M112 ${py} C 128 ${py}, 124 ${laneY(i)+LH/2}, 138 ${laneY(i)+LH/2}" fill="none" stroke="${line}" stroke-width="1.5"/>`;
    s += `<text x="${X0}" y="${top-26}" font-size="11" ${MONO} fill="${muted}">topic: orders</text>`;

    this.parts.forEach((p, i) => {
      const y = laneY(i), cid = `clip-${this.uid}-${i}`, minC = Math.min(...p.committed.slice(0, G));
      s += `<text x="${X0-8}" y="${y+LH/2+4}" text-anchor="end" font-size="12" font-weight="600" ${MONO} fill="${ink}">P${i}</text>`;
      s += `<clipPath id="${cid}"><rect x="${X0}" y="${y-4}" width="${X1-X0}" height="${LH+8}"/></clipPath>`;
      s += `<rect x="${X0}" y="${y}" width="${X1-X0}" height="${LH}" rx="7" fill="${lane}"/>`;
      const lags = this.groups.map((_, gi) => p.end - p.committed[gi]);
      s += `<text x="${X1}" y="${y-5}" text-anchor="end" font-size="10.5" ${MONO} fill="${muted}">lag ` +
        lags.map((l, gi) => `<tspan fill="${G > 1 ? gcol[gi] : l > 8 ? warn : muted}">${l}</tspan>`).join(" ") + `</text>`;
      let cells = "";
      for (const m of p.msgs) {
        const x = xOf(p, m.o) - CW + 4;
        if (x < X0 - CW) continue;
        const read = m.o < minC, col = COLOR[m.key];
        const dim = hl && m.key !== hl ? 0.12 : 1;
        const busy = this.groups.some(g => g.members.some(c => c.busy && c.busy.p === i && c.busy.o === m.o));
        const h = LH - 10, w = CW - 4, yy = y + 5, age = this.t - m.born;
        const stroke = busy ? `stroke="${ink}" stroke-width="2"` : m.dup ? `stroke="${warn}" stroke-width="2" stroke-dasharray="3 2"` : "";
        const draw = (cx, cy) => `<g opacity="${dim}"><rect x="${cx}" y="${cy}" width="${w}" height="${h}" rx="3.5" fill="${col}" fill-opacity="${read ? 0.2 : 1}" ${stroke}/>` +
          (LH >= 30 ? `<text x="${cx + w/2}" y="${cy + h/2 + 3.5}" text-anchor="middle" font-size="9.5" font-weight="600" ${MONO} fill="${read ? col : "#fff"}">${m.key[0]}${m.seq}</text>` : "") + `</g>`;
        if (!reduced && age < 0.45) {
          const k = 1 - Math.pow(1 - age / 0.45, 3);
          fly += draw(112 + (x - 112) * k, (py - h / 2) + (yy - (py - h / 2)) * k);
        } else cells += draw(x, yy);
      }
      s += `<g clip-path="url(#${cid})">${cells}</g>`;
      this.groups.forEach((_, gi) => {
        const xc = xOf(p, p.committed[gi]) - CW + 2 + gi * 3;
        if (xc > X0) s += `<line x1="${xc}" x2="${xc}" y1="${y-3}" y2="${y+LH+3}" stroke="${gcol[gi]}" stroke-width="2.5" stroke-linecap="round"/>`;
      });
    });

    // consumer groups
    const areas = G === 1 ? [[top, bot]] : [[top, (top + bot) / 2 - 18], [(top + bot) / 2 + 18, bot]];
    this.groups.forEach((g, gi) => {
      const [a0, a1] = areas[gi], rb = g.rebalanceUntil != null;
      const list = [...g.members]; if (gi === 0 && S.ghost) list.push({id:"C" + (list.length + 1), ghost:true, assigned:[]});
      const n = Math.max(1, list.length), cs = (a1 - a0) / n, CH = Math.min(50, cs - 10);
      const cy = j => a0 + cs * j + (cs - CH) / 2;
      s += `<rect x="${CX-10}" y="${a0-10}" width="${CWID+20}" height="${a1-a0+18}" rx="12" fill="none" stroke="${rb ? gcol[gi] : line}" stroke-dasharray="4 4"/>`;
      s += `<text x="${CX-10}" y="${a0-16}" font-size="11" ${MONO} fill="${G > 1 ? gcol[gi] : muted}">group: ${g.name}</text>`;
      if (!rb) list.forEach((c, j) => {
        if (c.dead || c.ghost) return;
        for (const pi of c.assigned) {
          const y1 = laneY(pi) + LH / 2, y2 = cy(j) + CH / 2, act = c.busy && c.busy.p === pi;
          s += `<path d="M${X1+4} ${y1} C ${X1+46} ${y1}, ${CX-46} ${y2}, ${CX} ${y2}" fill="none" stroke="${act ? COLOR[c.busy.key] : ink}" stroke-opacity="${act ? 0.9 : 0.22}" stroke-width="${act ? 2.2 : 1.4}"/>`;
        }
      });
      list.forEach((c, j) => {
        const y = cy(j), idle = !c.dead && !c.ghost && !rb && !c.assigned.length;
        const stroke = c.ghost ? muted : rb && !c.dead ? gcol[gi] : line;
        const dash = c.ghost || c.dead || rb ? `stroke-dasharray="4 3"` : "";
        const sub = c.ghost ? "?" : c.dead ? "✕ crashed" : rb ? "waiting…" : idle ? "idle" : c.assigned.map(p => "P" + p).join(" ");
        const ty = y + CH / 2 + (CH > 34 ? -3 : 4);
        s += `<g data-c="${gi}:${j}" style="cursor:${c.ghost ? "default" : "pointer"}" opacity="${c.dead ? 0.55 : c.ghost ? 0.7 : 1}">
          <rect x="${CX}" y="${y}" width="${CWID}" height="${CH}" rx="9" fill="${surface}" stroke="${stroke}" ${dash} stroke-width="1.5"/>
          <text x="${CX+12}" y="${ty}" font-size="13" font-weight="600" fill="${ink}">${c.id}</text>
          <text x="${CX+CWID-10}" y="${ty}" text-anchor="end" font-size="10.5" ${MONO} fill="${idle || c.dead ? warn : muted}">${esc(sub)}</text>`;
        if (c.busy && CH > 30) {
          const k = Math.min(1, (this.t - c.busy.start) / (c.busy.done - c.busy.start));
          s += `<rect x="${CX+12}" y="${y+CH-12}" width="${CWID-24}" height="4" rx="2" fill="${lane}"/><rect x="${CX+12}" y="${y+CH-12}" width="${(CWID-24)*k}" height="4" rx="2" fill="${COLOR[c.busy.key]}"/>`;
        }
        s += `</g>`;
      });
    });
    if (this.rebalancing(0)) s += `<rect x="${W/2-112}" y="6" width="224" height="24" rx="12" fill="${gcol[0]}"/><text x="${W/2}" y="22" text-anchor="middle" font-size="12" font-weight="600" fill="#fff">Rebalancing · reading paused</text>`;

    this.svg.innerHTML = s + fly;
    this.updateText();
  }

  updateText() {
    const now = performance.now();
    if (this._tt && now - this._tt < 250) return; this._tt = now;
    const lag = this.lag(), h = this.lagHist, d = h.length > 1 ? lag - h[0][1] : 0;
    const trend = d > 1 ? "up" : d < -1 ? "down" : "";
    this.q("rate").textContent = this.state.rate.toFixed(1);
    this.q("cap").textContent = this.capacity().toFixed(1);
    this.q("lag").innerHTML = `<span class="${trend}">${lag}${trend === "up" ? " ↑" : trend === "down" ? " ↓" : ""}</span>`;
    const rd = this.q("redel");
    if (rd) { rd.parentElement.style.display = this.redelivered ? "" : "none"; rd.textContent = this.redelivered; }
    this.cap.textContent = this.describe(lag, trend);
  }

  describe(lag, trend) {
    const P = this.parts.length, g = this.groups[0], alive = g.members.filter(m => !m.dead), dead = g.members.length - alive.length;
    let t = `${P} partition${P > 1 ? "s" : ""}, ${alive.length} active consumer${alive.length !== 1 ? "s" : ""}${dead ? ` (${dead} crashed)` : ""}. `;
    if (this.rebalancing(0)) t += "The group is rebalancing, so no one in it is reading. ";
    else {
      const busy = alive.filter(m => m.assigned.length), idle = alive.filter(m => !m.assigned.length).map(m => m.id);
      if (busy.length) t += busy.map(m => `${m.id} reads ${m.assigned.map(p => "P" + p).join(", ")}`).join("; ") + ". ";
      if (idle.length) t += `${idle.join(", ")} ${idle.length > 1 ? "have" : "has"} no partition and ${idle.length > 1 ? "are" : "is"} idle. `;
    }
    if (this.groups[1]) t += "A second group, analytics, reads the same partitions independently with its own offsets (orange line). ";
    if (this.state.ghost) t += "A fourth consumer is about to join. ";
    if (this.state.highlight) t += `Every event keyed ${this.state.highlight} lands in P${hash(this.state.highlight) % P}, in order. `;
    if (this.redelivered) t += `${this.redelivered} event${this.redelivered > 1 ? "s were" : " was"} processed a second time after the crash. `;
    return t + `Total lag: ${lag}${trend === "up" ? " and rising" : trend === "down" ? " and falling" : ""}.`;
  }
}

/* ====================================================================== */
const REPL_DELAY = [0, 0.75, 0.95];   // seconds a follower takes to copy a write
const SLOW_DELAY = 4.5;
const ISR_TIMEOUT = 2.5;              // stand-in for replica.lag.time.max.ms (30s in real Kafka)
const ELECTION = 1.1;
const SEQ_COLORS = KEYS.map(x => x.c);

class ReplicationScene {
  constructor(root, uid) {
    this.root = root; this.uid = uid;
    this.svg = root.querySelector("svg"); this.cap = root.querySelector(".cap");
    this.q = k => root.querySelector(`[data-k="${k}"]`);
    this.paused = false; this.onTick = null;
    const pb = this.q("pause");
    pb && pb.addEventListener("click", () => { this.paused = !this.paused; pb.textContent = this.paused ? "play" : "pause"; });
    this.setState({});
    E.loop(root, dt => { if (!this.paused) this.update(dt); this.render(); });
  }

  /** Steps reset the cluster so every demo starts healthy and the same way. */
  setState(s) {
    this.state = {acks:"all", minIsr:1, rate:2, slow:null, down:[], killLeader:false, ...s};
    this.t = 0; this.acc = 0; this.seq = 0; this._hw = 0; this.oldLeader = null;
    this.brokers = [0, 1, 2].map(i => ({id:i + 1, up:true, log:[]}));
    this.leader = 0; this.isr = new Set([0, 1, 2]);
    this.electAt = null; this.offline = false;
    this.msgs = new Map(); this.pending = [];
    this.stats = {acked:0, lost:0, rejected:0, retried:0, sent:0};
    this.flash = [];
    for (let i = 0; i < 9; i++) {
      const m = {seq:++this.seq, acked:true, lost:false};
      this.msgs.set(m.seq, m);
      for (const b of this.brokers) b.log.push({seq:m.seq, t:-9});
    }
    this.disp = 9;
    for (const i of this.state.down) this.kill(i, true);
    this.killAt = this.state.killLeader ? 1.8 : null;
  }

  /** Sandbox: change settings without resetting the cluster. */
  configure(c) { Object.assign(this.state, c); }

  get L() { return this.leader == null ? null : this.brokers[this.leader]; }
  hw() {
    if (this.leader == null) return this._hw || 0;
    let m = Infinity; for (const i of this.isr) m = Math.min(m, this.brokers[i].log.length);
    return (this._hw = Math.max(this._hw || 0, m === Infinity ? 0 : m));
  }

  send(m) {
    const S = this.state;
    if (this.leader == null) {
      if (S.acks === "0") { m.acked = true; m.lost = true; this.stats.acked++; this.stats.lost++; }
      else if (this.pending.length < 12) this.pending.push(m);
      return;
    }
    if (S.acks === "all" && this.isr.size < S.minIsr) { this.stats.rejected++; m.rejected = true; this.flash.push({t:this.t, kind:"rej"}); return; }
    this.L.log.push({seq:m.seq, t:this.t});
    if (S.acks !== "all" && !m.acked) { m.acked = true; this.stats.acked++; }
  }

  kill(i, silent) {
    const b = this.brokers[i]; if (!b.up) return;
    b.up = false; this.isr.delete(i);
    if (i === this.leader) {
      this.oldLeader = i; this.leader = null;
      this.electAt = this.t + (silent ? 0 : ELECTION);
      if (silent) this.elect();
    }
  }

  restart(i) {
    const b = this.brokers[i]; if (b.up) return;
    b.up = true; b.log = b.log.slice(0, Math.min(b.log.length, this.hw())); b.lostView = false;
    if (this.leader == null && this.offline) { this.leader = i; this.isr = new Set([i]); this.offline = false; }
  }

  elect() {
    this.electAt = null;
    const cand = [...this.isr].filter(i => this.brokers[i].up);
    if (!cand.length) { this.offline = true; return; }
    const nl = cand[0], newLen = this.brokers[nl].log.length;
    this.leader = nl;
    // Writes the old leader had but the new leader never copied are gone.
    const old = this.brokers[this.oldLeader];
    if (old) {
      for (const e of old.log.slice(newLen)) {
        const m = this.msgs.get(e.seq); if (!m || m.lost) continue;
        if (m.acked) { m.lost = true; this.stats.lost++; e.lostMark = true; }
        else if (this.state.acks !== "0") { this.pending.push(m); this.stats.retried++; }
      }
      old.lostView = true;
    }
    for (const b of this.brokers) if (b.up && b !== this.L && b.log.length > newLen) b.log.length = newLen;
    this._hw = Math.min(this._hw || 0, newLen);
    for (const m of this.pending.splice(0)) this.send(m);
  }

  update(dt) {
    this.t += dt;
    const S = this.state;
    if (this.killAt != null && this.t >= this.killAt) { this.killAt = null; if (this.leader != null) this.kill(this.leader); }
    if (this.electAt != null && this.t >= this.electAt) this.elect();
    if (S.rate > 0) {
      this.acc += dt * S.rate;
      while (this.acc >= 1) { this.acc -= 1; const m = {seq:++this.seq, acked:false, lost:false}; this.msgs.set(m.seq, m); this.stats.sent++; this.send(m); }
    }
    const L = this.L;
    if (L) {
      this.brokers.forEach((b, i) => {
        if (!b.up || i === this.leader) return;
        const delay = S.slow === i ? SLOW_DELAY : REPL_DELAY[i] || 0.8;
        while (b.log.length < L.log.length && this.t - L.log[b.log.length].t >= delay) b.log.push({seq:L.log[b.log.length].seq, t:this.t});
        // Like replica.lag.time.max.ms: out of sync once the oldest write it's missing is older than the timeout.
        const missing = L.log[b.log.length], behind = missing ? this.t - missing.t : 0;
        if (this.isr.has(i) && behind > ISR_TIMEOUT) this.isr.delete(i);
        if (!this.isr.has(i) && behind < 1.2) this.isr.add(i);
      });
      if (S.acks === "all") {
        const hw = this.hw();
        for (const e of L.log.slice(Math.max(0, hw - 40), hw)) { const m = this.msgs.get(e.seq); if (m && !m.acked && !m.lost) { m.acked = true; this.stats.acked++; } }
      }
      this.disp += (L.log.length - this.disp) * (reduced ? 1 : Math.min(1, dt * 6));
    }
    this.flash = this.flash.filter(f => this.t - f.t < 0.8);
    this.onTick && this.onTick(this, dt);
  }

  render() {
    const W = 720, H = 330, X0 = 222, X1 = 548, CW = 24, LH = 40, rows = [78, 163, 248];
    const ink = css("--ink"), muted = css("--muted"), line = css("--line"), lane = css("--lane"), surface = css("--surface"),
          accent = css("--accent"), warn = css("--warn"), bad = css("--bad"), ok = css("--ok");
    const S = this.state, hw = this.hw(), disp = this.disp;
    const xOf = o => X1 - 3 - (disp - o) * CW;
    let s = "";
    // producer → leader
    const py = 163, ly = this.leader != null ? rows[this.leader] : null;
    s += `<rect x="12" y="${py-44}" width="90" height="88" rx="10" fill="${surface}" stroke="${line}"/>
      <text x="57" y="${py-18}" text-anchor="middle" font-size="13" font-weight="600" fill="${ink}">Producer</text>
      <text x="57" y="${py+2}" text-anchor="middle" font-size="11" ${MONO} fill="${accent}">acks=${S.acks}</text>
      <text x="57" y="${py+20}" text-anchor="middle" font-size="10" ${MONO} fill="${muted}">${this.pending.length ? `retrying ${this.pending.length}` : `${S.rate}/s`}</text>`;
    if (this.flash.some(f => f.kind === "rej")) s += `<text x="57" y="${py+60}" text-anchor="middle" font-size="10.5" font-weight="600" ${MONO} fill="${bad}">rejected</text>`;
    if (ly != null) s += `<path d="M102 ${py} C 120 ${py}, 112 ${ly}, ${X0-90} ${ly}" fill="none" stroke="${accent}" stroke-width="1.6" stroke-dasharray="4 3"/>`;

    this.brokers.forEach((b, i) => {
      const y = rows[i] - LH / 2, isL = i === this.leader, inIsr = this.isr.has(i);
      const role = !b.up ? "✕ down" : isL ? "leader" : inIsr ? "follower" : "out of ISR";
      const roleCol = !b.up ? bad : isL ? accent : inIsr ? muted : warn;
      s += `<text x="${X0-86}" y="${rows[i]-3}" font-size="13" font-weight="600" fill="${ink}" opacity="${b.up ? 1 : .5}">Broker ${b.id}</text>`;
      s += `<text x="${X0-86}" y="${rows[i]+13}" font-size="10.5" ${MONO} fill="${roleCol}">${role}${S.slow === i && b.up ? " · slow" : ""}</text>`;
      if (isL) s += `<rect x="${X0-1}" y="${y-1}" width="${X1-X0+2}" height="${LH+2}" rx="8" fill="none" stroke="${accent}" stroke-width="1.5"/>`;
      const cid = `rc-${this.uid}-${i}`;
      s += `<clipPath id="${cid}"><rect x="${X0}" y="${y}" width="${X1-X0}" height="${LH}"/></clipPath><rect x="${X0}" y="${y}" width="${X1-X0}" height="${LH}" rx="7" fill="${lane}"/>`;
      let cells = "";
      b.log.forEach((e, o) => {
        const x = xOf(o) - CW + 4; if (x < X0 - CW) return;
        const col = SEQ_COLORS[e.seq % SEQ_COLORS.length], committed = o < hw;
        const lostE = e.lostMark && !b.up;
        const fill = !b.up && !lostE ? muted : col;
        const op = lostE ? 0.15 : !b.up ? 0.35 : committed ? 1 : 0.28;
        const st = lostE ? `stroke="${bad}" stroke-width="2"` : !committed && b.up ? `stroke="${col}" stroke-width="1.2"` : "";
        cells += `<rect x="${x}" y="${y+6}" width="${CW-4}" height="${LH-12}" rx="3.5" fill="${fill}" fill-opacity="${op}" ${st}/>`;
        cells += `<text x="${x+(CW-4)/2}" y="${y+LH/2+3.5}" text-anchor="middle" font-size="9" font-weight="600" ${MONO} fill="${lostE ? bad : committed && b.up ? "#fff" : col}">${e.seq}</text>`;
      });
      s += `<g clip-path="url(#${cid})">${cells}</g>`;
    });
    // high watermark
    const xh = xOf(hw) - CW + 2;
    if (xh > X0 && xh < X1 + 4) s += `<line x1="${xh}" x2="${xh}" y1="40" y2="${rows[2]+LH/2+8}" stroke="${ok}" stroke-width="2" stroke-dasharray="5 4"/><text x="${xh}" y="34" text-anchor="middle" font-size="10.5" ${MONO} fill="${ok}">high watermark</text>`;

    // status panel
    const px = 566, lines = [
      ["ISR", [...this.isr].sort().map(i => "B" + (i + 1)).join(" ") || "—", this.isr.size < 3 ? warn : ink],
      ["min.insync", S.minIsr, ink],
      ["acked", this.stats.acked, ink],
      ["acked & lost", this.stats.lost, this.stats.lost ? bad : ink],
      ["rejected", this.stats.rejected, this.stats.rejected ? warn : ink],
    ];
    s += `<rect x="${px}" y="40" width="${W-px-8}" height="${lines.length * 34 + 16}" rx="10" fill="${surface}" stroke="${line}"/>`;
    lines.forEach(([k, v, c], j) => {
      const y = 64 + j * 34;
      s += `<text x="${px+12}" y="${y}" font-size="10" ${MONO} fill="${muted}">${k}</text><text x="${px+12}" y="${y+16}" font-size="14" font-weight="600" ${MONO} fill="${c}">${esc(v)}</text>`;
    });

    if (this.electAt != null) s += this.banner(`Leader down · electing a new leader from the ISR`, accent);
    else if (this.offline) s += this.banner(`No in-sync replica left · partition offline`, bad);
    else if (S.acks === "all" && this.isr.size < S.minIsr) s += this.banner(`ISR (${this.isr.size}) < min.insync.replicas (${S.minIsr}) · writes rejected`, warn);
    this.svg.innerHTML = s;
    this.updateText();
  }

  banner(text, col) {
    return `<rect x="150" y="2" width="400" height="22" rx="11" fill="${col}"/><text x="350" y="17" text-anchor="middle" font-size="11.5" font-weight="600" fill="#fff">${esc(text)}</text>`;
  }

  updateText() {
    const now = performance.now();
    if (this._tt && now - this._tt < 250) return; this._tt = now;
    const S = this.state, st = this.stats;
    this.q("acks").textContent = S.acks;
    this.q("acked").textContent = st.acked;
    this.q("lost").innerHTML = `<span class="${st.lost ? "bad" : ""}">${st.lost}</span>`;
    const isr = [...this.isr].sort().map(i => "Broker " + (i + 1));
    let t = this.leader != null ? `Broker ${this.leader + 1} leads the partition. ` : this.offline ? "The partition is offline: no in-sync replica is alive. " : "The leader is down and a new one is being elected. ";
    t += `In-sync replicas: ${isr.join(", ") || "none"}. `;
    t += S.acks === "all" ? `With acks=all the producer is acknowledged only once every in-sync replica has the write (left of the green line). ` :
         S.acks === "1" ? `With acks=1 the producer is acknowledged as soon as the leader has the write, before followers copy it. ` :
         `With acks=0 the producer doesn't wait at all. `;
    if (st.lost) t += `${st.lost} acknowledged write${st.lost > 1 ? "s were" : " was"} lost in the failover (red outlines). `;
    if (st.rejected) t += `${st.rejected} write${st.rejected > 1 ? "s were" : " was"} rejected because too few replicas were in sync. `;
    this.cap.textContent = t;
  }
}

window.Kafka = {FlowScene, ReplicationScene, KEYS};
})();
