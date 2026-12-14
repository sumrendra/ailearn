/* LLM internals explainer: one scene showing a transformer generating text.
 * Rows = token positions. Columns = stages (token → ID → embedding → transformer blocks → next-token probabilities).
 * The "model" is a tiny hand-written table of next-token probabilities: illustrative, not a real LLM. */
(() => {
const E = window.Explainer, css = E.css, esc = E.esc, reduced = E.reduced;
const MONO = `font-family="ui-monospace,SFMono-Regular,Menlo,monospace"`;

const PROMPTS = [
  {name:"Soup", toks:["The"," chef"," tasted"," the"," soup"," and"," said"," it"],
   attn:{7:[.06,.14,.05,.03,.52,.03,.07,.10]}},
  {name:"Capital", toks:["The"," capital"," of"," France"," is"], attn:{4:[.06,.24,.08,.50,.12]}},
  {name:"Story", toks:["Once"," upon"," a"," time",","," there"," was"," a"]},
];
const END = [[".",.62],["!",.14],[",",.12],[" and",.07],[" today",.05]];
const NOUN = [[" who",.5],[" named",.22],[".",.12],[" called",.1],[",",.06]];
const M = {
  " it":[[" was",.38],[" needed",.2],[" tasted",.12],[" lacked",.08],[" is",.07],[" had",.05],[" smelled",.05],[" could",.05]],
  " was":[[" delicious",.3],[" perfect",.18],[" too",.16],[" bland",.11],[" salty",.09],[" amazing",.08],[" fine",.08]],
  " too":[[" salty",.45],[" hot",.2],[" spicy",.15],[" bland",.1],[" thin",.06],[" sweet",.04]],
  " needed":[[" more",.55],[" salt",.2],[" seasoning",.12],[" time",.08],[" work",.05]],
  " more":[[" salt",.5],[" pepper",.2],[" seasoning",.15],[" garlic",.08],[" time",.07]],
  " tasted":[[" like",.5],[" bland",.2],[" amazing",.12],[" off",.1],[" fine",.08]],
  " like":[[" home",.3],[" chicken",.2],[" water",.2],[" heaven",.15],[" nothing",.15]],
  " lacked":[[" salt",.45],[" flavor",.3],[" depth",.15],[" seasoning",.1]],
  " is":[[" perfect",.3],[" delicious",.25],[" too",.2],[" ready",.15],[" fine",.1]],
  " had":[[" too",.5],[" no",.3],[" gone",.2]],
  " smelled":[[" amazing",.4],[" like",.3],[" off",.2],[" good",.1]],
  " could":[[" use",.65],[" be",.2],[" have",.15]],
  " use":[[" more",.6],[" salt",.3],[" some",.1]],
  " and":[[" warm",.3],[" fresh",.3],[" rich",.2],[" hot",.2]],
  " France| is":[[" Paris",.92],[" a",.03],[" known",.02],[" located",.015],[" the",.015]],
  " Paris":[[".",.72],[",",.18],[" and",.06],["!",.04]],
  " was| a":[[" little",.3],[" young",.16],[" king",.12],[" girl",.1],[" beautiful",.08],[" small",.08],[" dragon",.08],[" man",.08]],
  " little":[[" girl",.4],[" boy",.3],[" mouse",.12],[" village",.1],[" house",.08]],
  " young":[[" girl",.35],[" prince",.3],[" boy",.2],[" woman",.15]],
  " beautiful":[[" princess",.4],[" village",.3],[" girl",.2],[" house",.1]],
  " small":[[" village",.35],[" house",.3],[" girl",.2],[" castle",.15]],
  " girl":NOUN, " boy":NOUN, " king":NOUN, " dragon":NOUN, " man":NOUN, " mouse":NOUN, " prince":NOUN, " woman":NOUN, " princess":NOUN,
  " village":[[" in",.5],[" near",.3],[".",.2]], " house":[[" in",.5],[" near",.3],[".",.2]], " castle":[[" in",.5],[" near",.3],[".",.2]],
  " who":[[" lived",.65],[" loved",.15],[" wanted",.12],[" dreamed",.08]],
  " named":[[" Lily",.3],[" Max",.25],[" Jack",.25],[" Ella",.2]], " called":[[" Lily",.3],[" Max",.25],[" Jack",.25],[" Ella",.2]],
  " Lily":[[".",.4],[",",.25],[" who",.35]], " Max":[[".",.4],[",",.25],[" who",.35]], " Jack":[[".",.4],[",",.25],[" who",.35]], " Ella":[[".",.4],[",",.25],[" who",.35]],
  " lived":[[" in",.7],[" with",.2],[" alone",.1]],
  " in":[[" a",.6],[" the",.4]], " near":[[" a",.6],[" the",.4]],
  " in| a":[[" small",.4],[" castle",.3],[" forest",.3]], " near| a":[[" small",.4],[" castle",.3],[" forest",.3]],
  " the":[[" forest",.4],[" mountains",.3],[" castle",.3]],
  " loved":[[" to",.6],[" the",.2],[" adventure",.2]], " wanted":[[" to",.7],[" adventure",.3]], " dreamed":[[" of",.7],[" about",.3]],
  " to":[[" fly",.3],[" explore",.3],[" sing",.2],[" dance",.2]],
  " of":[[" flying",.4],[" adventure",.3],[" the",.3]], " about":[[" flying",.5],[" the",.5]],
  " with":[[" her",.5],[" his",.5]], " her":[[" grandmother",.4],[" family",.35],[" cat",.25]], " his":[[" grandmother",.4],[" family",.35],[" cat",.25]],
  ",":[[" and",.4],[" but",.35],[" so",.25]],
  " but":[[" it",.6],[" the",.4]], " so":[[" it",.6],[" the",.4]],
};
const STOP = new Set([".", "!"]);
const MAX_GEN = 9;

const hashStr = s => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const rng = seed => () => ((seed = Math.imul(seed ^ (seed >>> 15), 2246822507) ^ Math.imul(seed ^ (seed >>> 13), 3266489909)) >>> 0) / 4294967296;
const tokenId = t => 100 + hashStr(t) % 99000;
const vec = (key, n) => { const r = rng(hashStr(key)); return Array.from({length:n}, () => r() * 2 - 1); };
const show = t => t.replace(/^ /, "·");

function nextDist(toks) {
  const n = toks.length, a = toks[n - 2] || "", b = toks[n - 1];
  return (M[a + "|" + b] || M[b] || END).slice().sort((x, y) => y[1] - x[1]);
}
/** Temperature then top-p, as an inference server would apply them. */
function shape(d, T, topP) {
  const z = d.reduce((s, x) => s + x[1], 0);
  let p = T <= 0.02 ? d.map((_, i) => i === 0 ? 1 : 0) : d.map(x => Math.pow(x[1] / z, 1 / T));
  const zt = p.reduce((s, x) => s + x, 0); p = p.map(x => x / zt);
  let cum = 0; const keep = p.map(x => { const k = cum < topP - 1e-9; cum += x; return k; });
  const zk = p.reduce((s, x, i) => s + (keep[i] ? x : 0), 0);
  return d.map((x, i) => ({tok:x[0], base:x[1] / z, p: keep[i] ? p[i] / zk : 0, cut:!keep[i]}));
}
function sample(sh) { let r = Math.random(), i = 0; for (; i < sh.length; i++) { r -= sh[i].p; if (r <= 0) return sh[i].tok; } return sh[0].tok; }

/* ---------------------------------------------------------------------- */
class LLMScene {
  constructor(root, uid) {
    this.root = root; this.uid = uid;
    this.svg = root.querySelector("svg"); this.cap = root.querySelector(".cap");
    this.q = k => root.querySelector(`[data-k="${k}"]`);
    this.paused = false; this.onChange = null;
    const pb = this.q("pause");
    pb && pb.addEventListener("click", () => { this.paused = !this.paused; pb.textContent = this.paused ? "play" : "pause"; });
    this.svg.addEventListener("pointerdown", e => {
      const r = e.target.closest("[data-row]"); if (!r || this.state.focus !== "attn") return;
      this.state.attn = +r.dataset.row; this.render(true);
    });
    this.setState({});
    E.loop(root, dt => { if (!this.paused) this.update(dt); this.render(); });
  }

  norm(s) { return {prompt:0, play:false, pulse:false, focus:null, attn:null, temp:1, topP:1, showDist:true, showKV:false, ctx:null, ...s}; }
  setState(s) { this.state = this.norm(s); this.reset(); }
  configure(c) {
    Object.assign(this.state, c); this.reshape();
    if (c.play && (this.phase === "idle" || this.phase === "done")) { if (this.phase === "done") this.reset(); this.phase = "fwd"; this.pt = 0; }
    this.render(true);
  }

  reset() {
    this.toks = [...PROMPTS[this.state.prompt].toks];
    this.promptLen = this.toks.length;
    this.phase = this.state.play ? "fwd" : this.state.pulse ? "fwd" : "idle"; this.pt = 0;
    this.pick = null; this.reshape();
  }
  reshape() { this.dist = shape(nextDist(this.toks), this.state.temp, this.state.topP); }

  /** Sandbox: generate exactly one token. */
  stepOnce() { if (this.phase === "idle" || this.phase === "done") { if (this.phase === "done") this.reset(); this.once = true; this.phase = "fwd"; this.pt = 0; } }

  update(dt) {
    const S = this.state, D = {fwd:1.1, dist:0.55, pick:0.75, append:0.5, done:2.2, rest:0.7};
    if (this.phase === "idle") return;
    this.pt += dt;
    if (this.pt < D[this.phase]) return;
    this.pt = 0;
    if (S.pulse && !S.play && !this.once) {    // pulse only: forward pass on a loop, no generation
      this.phase = this.phase === "fwd" ? "rest" : "fwd"; return;
    }
    switch (this.phase) {
      case "fwd": this.phase = "dist"; break;
      case "dist": this.pick = sample(this.dist); this.phase = "pick"; break;
      case "pick": this.phase = "append"; break;
      case "append":
        this.toks.push(this.pick); this.pick = null; this.reshape();
        if (STOP.has(this.toks[this.toks.length - 1]) || this.toks.length - this.promptLen >= MAX_GEN) this.phase = "done";
        else this.phase = this.once || !S.play ? "idle" : "fwd";
        this.once = false;
        this.onChange && this.onChange(this);
        break;
      case "done": if (S.play) this.reset(); else this.phase = "idle"; break;
      case "rest": this.phase = "fwd"; break;
    }
  }

  attnWeights(q) {
    const pr = PROMPTS[this.state.prompt];
    if (pr.attn && pr.attn[q] && q < this.promptLen) return pr.attn[q];
    const r = rng(hashStr(this.toks.slice(0, q + 1).join("")));
    const w = Array.from({length:q + 1}, (_, j) => Math.exp(-(q - j) * 0.45) * (0.5 + r()) + (j === 0 ? 0.35 : 0));
    const z = w.reduce((a, b) => a + b, 0); return w.map(x => x / z);
  }

  render(force) {
    const W = 720, H = 420, top = 58, RH = 29, MAXR = 12;
    const ink = css("--ink"), muted = css("--muted"), line = css("--line"), lane = css("--lane"), surface = css("--surface"),
          accent = css("--accent"), accent2 = css("--accent-2"), soft = css("--accent-soft"), warn = css("--warn");
    const S = this.state, F = S.focus, n = this.toks.length;
    const appendRow = this.phase === "append" ? 1 : 0;
    const first = Math.max(0, n + appendRow - MAXR);
    const rowY = i => top + (i - first) * RH;
    const L = [318, 358, 398, 438], EMB = 184, PX = 492;
    const KEEP = {tokens:["tokens"], embed:["tokens","embed"], attn:["tokens","layers"], layers:["embed","layers"], output:["layers","output"], kv:["tokens","layers","output"]};
    const dimmed = g => F && KEEP[F] && !KEEP[F].includes(g) ? 0.22 : 1;
    const fwd = this.phase === "fwd", k = fwd ? this.pt / 1.1 : 0, col = fwd ? Math.floor(k * 6) : -1;
    const lastRow = n - 1;
    const lit = (i, c) => fwd && col === c && (!S.showKV || i === lastRow) && (S.play || this.once || S.pulse);
    const inCtx = i => !S.ctx || i >= n - S.ctx;
    const aq = F === "attn" ? (S.attn != null ? Math.min(S.attn, lastRow) : lastRow) : null;
    const aw = aq != null ? this.attnWeights(aq) : null;
    let s = "";

    // column headers
    const hdr = (x, t, g, anchor = "start") => `<text x="${x}" y="30" font-size="10.5" ${MONO} fill="${muted}" text-anchor="${anchor}" opacity="${dimmed(g)}">${t}</text>`;
    s += hdr(120, "TOKEN", "tokens", "end") + hdr(128, "ID", "tokens") + hdr(EMB, "EMBEDDING", "embed") + hdr(L[0] - 12, "TRANSFORMER BLOCKS", "layers") + hdr(PX + 8, "NEXT TOKEN", "output");
    ["1", "2", "⋯", "32"].forEach((t, j) => s += `<text x="${L[j]}" y="46" text-anchor="middle" font-size="9.5" ${MONO} fill="${muted}" opacity="${dimmed("layers")}">${t}</text>`);
    if (first > 0) s += `<text x="120" y="48" text-anchor="end" font-size="10" ${MONO} fill="${muted}">↑ ${first} more</text>`;

    // rows
    let rowsSvg = {tokens:"", embed:"", layers:""};
    for (let i = first; i < n; i++) {
      const y = rowY(i), t = this.toks[i], gen = i >= this.promptLen, ctxOk = inCtx(i);
      const txt = show(t), w = Math.min(108, 14 + txt.length * 7.3);
      const causalHidden = aq != null && i > aq;
      const op = (ctxOk ? 1 : 0.28) * (causalHidden ? 0.25 : 1);
      const tint = aw && i <= aq ? aw[i] : 0;
      const isQ = aq === i;
      rowsSvg.tokens += `<g data-row="${i}" style="cursor:${F === "attn" ? "pointer" : "default"}" opacity="${op}">
        <rect x="${120 - w}" y="${y}" width="${w}" height="20" rx="5" fill="${gen ? soft : surface}" stroke="${isQ ? accent : gen ? accent : line}" stroke-width="${isQ ? 2 : 1}"/>
        ${tint ? `<rect x="${120 - w}" y="${y}" width="${w}" height="20" rx="5" fill="${accent}" fill-opacity="${Math.min(0.85, tint * 1.5)}"/>` : ""}
        <text x="${120 - w / 2}" y="${y + 14.5}" text-anchor="middle" font-size="12.5" ${MONO} fill="${tint > 0.3 ? "#fff" : ink}">${esc(txt)}</text>
        ${ctxOk ? "" : `<line x1="${120 - w}" x2="120" y1="${y + 10}" y2="${y + 10}" stroke="${warn}" stroke-width="1.5"/>`}
        <text x="128" y="${y + 14}" font-size="10" ${MONO} fill="${muted}">${tokenId(t)}</text></g>`;
      const ev = vec("e" + t, 8);
      rowsSvg.embed += `<g opacity="${op}">` + ev.map((v, j) => `<rect x="${EMB + j * 9.5}" y="${y + 3}" width="8" height="14" rx="1.5" fill="${v > 0 ? accent : accent2}" fill-opacity="${0.15 + Math.abs(v) * 0.75}"/>`).join("") +
        (lit(i, 0) ? `<rect x="${EMB - 3}" y="${y}" width="${8 * 9.5 + 4}" height="20" rx="4" fill="none" stroke="${accent}" stroke-width="2"/>` : "") + `</g>`;
      const cached = S.showKV && i < lastRow;
      L.forEach((x, j) => {
        if (j === 2) { rowsSvg.layers += `<text x="${x}" y="${y + 14}" text-anchor="middle" font-size="12" fill="${muted}" opacity="${op}">⋯</text>`; return; }
        const lv = vec(`l${j}:` + this.toks.slice(0, i + 1).join(""), 4), on = lit(i, j < 2 ? j + 1 : 4);
        rowsSvg.layers += `<g opacity="${op * (cached ? 0.55 : 1)}"><rect x="${x - 12}" y="${y + 2}" width="24" height="16" rx="4" fill="${surface}" stroke="${on ? accent : cached ? muted : line}" stroke-width="${on ? 2.2 : 1}" ${cached ? `stroke-dasharray="3 2"` : ""}/>` +
          lv.map((v, m) => `<rect x="${x - 9 + m * 4.6}" y="${y + 5}" width="3.6" height="10" rx="1" fill="${v > 0 ? accent : accent2}" fill-opacity="${0.2 + Math.abs(v) * 0.7}"/>`).join("") + `</g>`;
      });
    }
    s += `<g opacity="${dimmed("tokens")}">${rowsSvg.tokens}</g><g opacity="${dimmed("embed")}">${rowsSvg.embed}</g><g opacity="${dimmed("layers")}">${rowsSvg.layers}</g>`;

    // attention arcs (drawn on block 1)
    if (aw) {
      const x = L[0] - 13, yq = rowY(aq) + 10;
      for (let j = Math.max(first, 0); j <= aq; j++) {
        const yj = rowY(j) + 10, wgt = aw[j], amp = Math.min(54, 12 + (aq - j) * 6);
        s += `<path d="M${x} ${yq} C ${x - amp} ${yq}, ${x - amp} ${yj}, ${x} ${yj}" fill="none" stroke="${accent}" stroke-width="${0.8 + wgt * 9}" stroke-opacity="${0.2 + wgt * 0.8}"/>`;
      }
    }
    // KV cache bracket
    if (S.showKV && n > 1) {
      const y0 = rowY(Math.max(first, 0)), y1 = rowY(lastRow - 1) + 20, x = L[3] + 20;
      s += `<path d="M${x} ${y0} h5 V${y1} h-5" fill="none" stroke="${muted}"/><text x="${x + 10}" y="${(y0 + y1) / 2}" font-size="10" ${MONO} fill="${muted}" transform="rotate(90 ${x + 10} ${(y0 + y1) / 2})" text-anchor="middle">K,V cached</text>`;
      s += `<text x="${L[3] + 22}" y="${rowY(lastRow) + 14}" font-size="10" ${MONO} fill="${accent}">← new</text>`;
    }
    // context window
    if (S.ctx) {
      const c0 = Math.max(first, n - S.ctx), y0 = rowY(c0) - 3, y1 = rowY(lastRow) + 23;
      s += `<path d="M10 ${y0} h-4 V${y1} h4" fill="none" stroke="${accent}" stroke-width="1.5"/><text x="4" y="${(y0 + y1) / 2}" font-size="10" ${MONO} fill="${accent}" transform="rotate(-90 4 ${(y0 + y1) / 2})" text-anchor="middle">context: ${S.ctx} tokens</text>`;
    }

    // output panel
    const showBars = S.showDist || S.play || this.once;
    const scale = this.phase === "fwd" && (S.play || this.once) ? 0 : this.phase === "dist" ? Math.min(1, this.pt / 0.5) : 1;
    let p = `<rect x="${PX}" y="40" width="${W - PX - 6}" height="${H - 56}" rx="12" fill="${surface}" stroke="${line}"/>`;
    p += `<text x="${PX + 12}" y="64" font-size="11" ${MONO} fill="${muted}">T=${S.temp.toFixed(1)} · top-p ${S.topP.toFixed(2)}</text>`;
    const yl = rowY(lastRow) + 10;
    s += `<path d="M${L[3] + 13} ${yl} C ${L[3] + 40} ${yl}, ${PX - 30} 110, ${PX} 110" fill="none" stroke="${(S.play || this.once) && this.phase === "dist" ? accent : line}" stroke-width="1.6" opacity="${dimmed("output")}"/>`;
    if (showBars) {
      this.dist.slice(0, 8).forEach((d, j) => {
        const y = 82 + j * 34, picked = this.pick === d.tok && (this.phase === "pick" || this.phase === "append");
        if (picked) p += `<rect x="${PX + 6}" y="${y - 4}" width="${W - PX - 18}" height="30" rx="7" fill="${soft}" stroke="${accent}"/>`;
        p += `<text x="${PX + 12}" y="${y + 9}" font-size="12" ${MONO} fill="${d.cut ? muted : ink}" ${d.cut ? `text-decoration="line-through"` : ""}>${esc(show(d.tok))}</text>`;
        p += `<rect x="${PX + 12}" y="${y + 14}" width="150" height="6" rx="3" fill="${lane}"/>`;
        p += `<rect x="${PX + 12}" y="${y + 14}" width="${150 * d.p * scale}" height="6" rx="3" fill="${d.cut ? muted : accent}"/>`;
        if (Math.abs(d.p - d.base) > 0.005 && !d.cut) p += `<line x1="${PX + 12 + 150 * d.base}" x2="${PX + 12 + 150 * d.base}" y1="${y + 11}" y2="${y + 23}" stroke="${ink}" stroke-opacity=".45" stroke-width="1.5"/>`;
        p += `<text x="${W - 16}" y="${y + 9}" text-anchor="end" font-size="11" ${MONO} fill="${muted}">${d.cut ? "cut" : (d.p * 100).toFixed(d.p < 0.1 && d.p > 0 ? 1 : 0) + "%"}</text>`;
      });
      if (this.phase === "done") p += `<text x="${(PX + W) / 2}" y="${H - 28}" text-anchor="middle" font-size="11" ${MONO} fill="${muted}">${S.play ? "end of sentence · restarting" : "end of sentence"}</text>`;
    }
    s += `<g opacity="${dimmed("output")}">${p}</g>`;

    // flying token (append)
    if (this.phase === "append" && this.pick) {
      const j = this.dist.findIndex(d => d.tok === this.pick), kk = reduced ? 1 : 1 - Math.pow(1 - Math.min(1, this.pt / 0.5), 3);
      const x0 = PX + 12, y0 = 82 + Math.max(0, j) * 34 - 4, txt = show(this.pick), w = Math.min(108, 14 + txt.length * 7.3);
      const x1 = 120 - w, y1 = rowY(n);
      const x = x0 + (x1 - x0) * kk, y = y0 + (y1 - y0) * kk;
      s += `<rect x="${x}" y="${y}" width="${w}" height="20" rx="5" fill="${soft}" stroke="${accent}"/><text x="${x + w / 2}" y="${y + 14.5}" text-anchor="middle" font-size="12.5" ${MONO} fill="${ink}">${esc(txt)}</text>`;
    }
    this.svg.innerHTML = s;
    this.updateText(force);
  }

  updateText(force) {
    const now = performance.now();
    if (!force && this._tt && now - this._tt < 250) return; this._tt = now;
    const S = this.state, gen = this.toks.slice(this.promptLen).join("");
    const set = (k, v) => { const el = this.q(k); if (el) el.textContent = v; };
    set("ntok", this.toks.length); set("temp", S.temp.toFixed(1)); set("topp", S.topP.toFixed(2));
    const out = this.outEl || this.q("out");
    if (out) out.innerHTML = `${esc(this.toks.slice(0, this.promptLen).join(""))}<span class="gen">${esc(gen)}</span>`;
    this.cap.textContent = this.describe();
  }

  describe() {
    const S = this.state, F = S.focus, toks = this.toks, top = this.dist.filter(d => !d.cut).slice(0, 3);
    const pct = x => Math.round(x * 100) + "%";
    switch (F) {
      case "tokens": return `The prompt is ${toks.length} tokens: ${toks.map(t => `"${t}"`).join(", ")}. Spaces belong to the token that follows (shown as ·). Each token has an ID in the model's vocabulary.`;
      case "embed": return "Each token ID selects one row of an embedding table: a list of numbers (8 shown; real models use thousands). Blue is positive, orange negative.";
      case "attn": {
        const q = S.attn != null ? Math.min(S.attn, toks.length - 1) : toks.length - 1, w = this.attnWeights(q);
        const best = w.map((x, i) => [x, i]).sort((a, b) => b[0] - a[0]).slice(0, 3).map(([x, i]) => `"${toks[i].trim()}" ${pct(x)}`);
        return `"${toks[q].trim()}" looks back and weighs earlier tokens: ${best.join(", ")}. It can't see anything after itself. Click another token to see its attention.`;
      }
      case "layers": return "Every token's vector flows through the same stack of blocks (32 in an 8B-parameter model). Each block mixes in information from earlier tokens (attention) and then transforms each vector on its own (a small neural network).";
      case "kv": return `Only the newest token is computed. Earlier tokens' keys and values are reused from the KV cache, so each step's cost no longer grows with recomputing the whole prompt.`;
      default: {
        const g = toks.slice(this.promptLen).join("");
        return `Most likely next: ${top.map(d => `"${d.tok.trim() || d.tok}" ${pct(d.p)}`).join(", ")} (temperature ${S.temp.toFixed(1)}${S.topP < 1 ? `, top-p ${S.topP}` : ""}).` + (g ? ` Generated so far: "${g.trim()}".` : "");
      }
    }
  }
}

window.LLM = {LLMScene, PROMPTS, nextDist, shape, sample};
})();
