/* AILearn explainers: shared page behaviour.
 * Theme · animation speed · tab views (#overview, #explain/3, #lab, #reference/configs, #quiz)
 * · step player for the explainer · one-section-at-a-time reference · question blocks. */
(() => {
  const root = document.documentElement;
  const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } },
                  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };

  /* ---------- theme: light by default, dark on request ---------- */
  const themeBtn = document.getElementById("theme");
  const paintIcon = () => { if (themeBtn) themeBtn.textContent = root.dataset.theme === "dark" ? "☀" : "☾"; };
  paintIcon();
  themeBtn && themeBtn.addEventListener("click", () => {
    root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
    store.set("theme", root.dataset.theme); paintIcon();
  });

  /* ---------- animation speed (shared by every diagram) ---------- */
  const SPEEDS = [0.5, 0.75, 1, 1.5];
  let speed = SPEEDS.includes(+store.get("speed")) ? +store.get("speed") : 0.75;
  const paintSpeed = () => document.querySelectorAll("[data-k=speed]").forEach(b => { b.textContent = `${speed}×`; b.title = "Animation speed"; });
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-k=speed]"); if (!b) return;
    speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]; store.set("speed", speed); paintSpeed();
  });

  const esc = s => String(s).replace(/[&<>"]/g, m => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[m]));
  const viewHandlers = {};

  const Explainer = window.Explainer = {
    reduced: matchMedia("(prefers-reduced-motion: reduce)").matches,
    css: v => getComputedStyle(root).getPropertyValue(v).trim(),
    esc,
    get speed() { return speed; },

    /** Run fn(dt) every frame while el is visible. dt is in simulated seconds (scaled by speed). */
    loop(el, fn) {
      let visible = false, last = performance.now();
      new IntersectionObserver(es => es.forEach(e => visible = e.isIntersecting)).observe(el);
      const tick = now => {
        const dt = Math.min(0.1, (now - last) / 1000); last = now;
        if (visible && !document.hidden) fn(dt * speed);
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },

    /** Step player: one step at a time, diagram alongside, timeline + outline for the bird's-eye view. */
    player(el, scenes) {
      const parts = [...el.querySelectorAll(".part")];
      const steps = [];
      parts.forEach((p, pi) => p.querySelectorAll(".step").forEach(s => { s.dataset.pi = pi; steps.push(s); }));
      const title = s => s.querySelector("h3").textContent;
      const tl = el.querySelector(".timeline"), figs = [...el.querySelectorAll(".scene-pane .scene")];
      const prev = el.querySelector("[data-nav=prev]"), next = el.querySelector("[data-nav=next]");
      const count = el.querySelector(".step-count"), partLbl = el.querySelector(".step-part"), pane = el.querySelector(".step-scroll");
      let n = 0;
      tl.innerHTML = parts.map((p, pi) => `<div class="tl-part"><span>${pi + 1} · ${esc(p.dataset.title)}</span><div class="tl-steps">` +
        steps.map((s, i) => +s.dataset.pi === pi ? `<button class="tl" data-go="${i}" aria-label="Step ${i + 1}: ${esc(title(s))}"></button>` : "").join("") + `</div></div>`).join("");
      const outline = el.querySelector(".outline-list");
      if (outline) outline.innerHTML = parts.map((p, pi) => `<div class="ol-part"><div class="eyebrow">Part ${pi + 1}</div><h4>${esc(p.dataset.title)}</h4><ol>` +
        steps.map((s, i) => +s.dataset.pi === pi ? `<li><a href="#explain/${i + 1}" data-go="${i}"><span>${String(i + 1).padStart(2, "0")}</span>${esc(title(s))}</a></li>` : "").join("") + `</ol></div>`).join("");

      const go = (i, initial) => {
        n = Math.max(0, Math.min(steps.length - 1, i));
        const s = steps[n], part = parts[s.dataset.pi], sid = part.dataset.scene;
        steps.forEach((x, k) => x.hidden = k !== n);
        figs.forEach(f => f.hidden = f.id !== sid);
        scenes[sid] && scenes[sid].setState(JSON.parse(s.dataset.state || "{}"));
        tl.querySelectorAll(".tl").forEach((b, k) => { b.classList.toggle("on", k === n); b.classList.toggle("done", k < n); });
        el.querySelectorAll(".outline-list a").forEach((a, k) => a.classList.toggle("on", k === n));
        count.textContent = `${n + 1} / ${steps.length}`;
        partLbl.textContent = `Part ${+s.dataset.pi + 1} · ${part.dataset.title}`;
        prev.disabled = n === 0;
        next.textContent = n === steps.length - 1 ? "Finish →" : "Next →";
        if (pane) pane.scrollTop = 0;
        if (!initial && location.hash.startsWith("#explain")) history.replaceState(null, "", `#explain/${n + 1}`);
      };
      prev.addEventListener("click", () => go(n - 1));
      next.addEventListener("click", () => n === steps.length - 1 ? (location.hash = next.dataset.finish || "#lab") : go(n + 1));
      el.addEventListener("click", e => {
        const g = e.target.closest("[data-go]"); if (!g) return;
        e.preventDefault(); go(+g.dataset.go); el.classList.remove("outline-open");
      });
      el.querySelectorAll("[data-outline]").forEach(b => b.addEventListener("click", () => el.classList.toggle("outline-open")));
      document.addEventListener("keydown", e => {
        if (document.body.dataset.view !== "explain" || (e.target instanceof Element && e.target.closest("input,textarea,select"))) return;
        if (e.key === "ArrowRight" || e.key === "j") { go(n + 1); e.preventDefault(); }
        if (e.key === "ArrowLeft" || e.key === "k") { go(n - 1); e.preventDefault(); }
        if (e.key === "Escape") el.classList.remove("outline-open");
      });
      document.addEventListener("stepstate", e => {
        if (steps[n] === e.detail) { const sid = parts[e.detail.dataset.pi].dataset.scene; scenes[sid].setState(JSON.parse(e.detail.dataset.state)); }
      });
      viewHandlers.explain = arg => go(arg ? +arg - 1 : n);

      // overview map
      const map = document.getElementById("map-explain");
      if (map) map.innerHTML = parts.map((p, pi) => `<div class="map-part"><h4>${pi + 1}. ${esc(p.dataset.title)}</h4><ol>` +
        steps.map((s, i) => +s.dataset.pi === pi ? `<li><a href="#explain/${i + 1}">${esc(title(s))}</a></li>` : "").join("") + `</ol></div>`).join("");
      const m = location.hash.match(/^#explain\/(\d+)/);
      go(m ? +m[1] - 1 : 0, true);
      return {go, steps};
    },

    /** Reference: one section visible at a time, index on the side, prev/next at the bottom. */
    reference(el) {
      const secs = [...el.querySelectorAll(".ref-body > section")], links = [...el.querySelectorAll(".toc a")];
      secs.forEach((s, i) => {
        const nav = document.createElement("div"); nav.className = "ref-pn";
        nav.innerHTML = (i > 0 ? `<a href="#reference/${secs[i - 1].id}">← ${esc(secs[i - 1].querySelector("h2").textContent)}</a>` : "<span></span>") +
                        (i < secs.length - 1 ? `<a href="#reference/${secs[i + 1].id}">${esc(secs[i + 1].querySelector("h2").textContent)} →</a>` : "");
        s.append(nav);
      });
      const map = document.getElementById("map-ref");
      if (map) map.innerHTML = secs.map(s => `<li><a href="#reference/${s.id}">${esc(s.querySelector("h2").textContent)}</a></li>`).join("");
      viewHandlers.reference = arg => {
        const id = secs.some(s => s.id === arg) ? arg : secs[0].id;
        secs.forEach(s => s.hidden = s.id !== id);
        links.forEach(a => a.classList.toggle("on", a.getAttribute("href") === `#reference/${id}`));
      };
    },

    /** Multiple-choice blocks. Predict blocks also update their step's diagram state. */
    wireQuestions() {
      document.querySelectorAll(".q").forEach(q => {
        const why = q.querySelector(".why"), isPredict = q.hasAttribute("data-predict");
        q.querySelectorAll(".opt").forEach(b => b.addEventListener("click", () => {
          const right = b.hasAttribute("data-right");
          if (isPredict) {
            q.querySelectorAll(".opt").forEach(o => { o.disabled = true; if (o.hasAttribute("data-right")) o.classList.add("right"); });
            if (!right) b.classList.add("wrong");
            why.classList.add("show");
            const step = q.closest(".step");
            if (q.dataset.reveal && step) { step.dataset.state = q.dataset.reveal; document.dispatchEvent(new CustomEvent("stepstate", {detail:step})); }
            return;
          }
          b.classList.add(right ? "right" : "wrong");
          why.innerHTML = `<b>${right ? "Right." : "Not quite."}</b>`;
          why.append(document.createTextNode(b.dataset.why || ""));
          why.classList.add("show");
          if (right) q.querySelectorAll(".opt").forEach(o => o.disabled = true);
        }));
      });
      const quiz = document.getElementById("map-quiz");
      if (quiz) quiz.textContent = document.querySelectorAll("#quiz .q").length;
    },

    /** Tab views driven by the URL hash. */
    route() {
      const views = [...document.querySelectorAll(".view")];
      if (!views.length) return;
      const tabs = [...document.querySelectorAll(".tabs a")];
      let current = null;
      const show = () => {
        const [v, arg] = (location.hash.slice(1) || "overview").split("/");
        const view = views.some(x => x.dataset.view === v) ? v : "overview";
        views.forEach(x => x.hidden = x.dataset.view !== view);
        tabs.forEach(t => t.setAttribute("aria-current", t.dataset.view === view ? "page" : "false"));
        document.body.dataset.view = view;
        if (view !== current) { scrollTo(0, 0); current = view; }
        viewHandlers[view] && viewHandlers[view](arg);
      };
      addEventListener("hashchange", show);
      show();
    },
  };

  document.addEventListener("DOMContentLoaded", () => { paintSpeed(); Explainer.wireQuestions(); Explainer.route(); });
})();
