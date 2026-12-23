"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { AuthLab, CHALLENGES, type AuthSnapshot } from "@/engines/auth/lab";
import { ASK_MS, LEAKED_ROWS, STAY_MAX, clock, since, span, type AuthConfig, type Diagnosis, type Faults, type IncidentType, type Kind, type StageId, type Step } from "@/engines/auth/sim";
import { EventLog, LabFrame, LabSidebar, SegControl } from "./shell/LabChrome";
import { Field, Range, Toggle } from "./shell/Controls";
import { IncidentPicker } from "./shell/IncidentPicker";
import { ByHandCard } from "./shell/ByHand";
import { useChallengeHash } from "./shell/labKeys";
import { useLabMetrics, type AnchorMap, type LabEvent, type LabFlow, type LabModel, type LogEntry, type MetricsStore } from "./shell/store";
import { useLabDriver } from "./shell/useLabDriver";
import shell from "./shell/lab.module.css";
import styles from "./shell/pipeline-lab.module.css";
import own from "./shell/trace-lab.module.css";

type Store = MetricsStore<AuthSnapshot>;
type Pick = number | "next" | "clean";

class Adapter implements LabModel<AuthSnapshot> {
  readonly lab = new AuthLab();
  update(dt: number) {
    this.lab.update(dt);
  }
  snapshot() {
    return this.lab.snapshot();
  }
  structureKey() {
    return this.lab.structureKey();
  }
  drainEvents(): LabEvent[] {
    return this.lab.drainEvents();
  }
  drainFlows(): LabFlow[] {
    return this.lab.drainFlows();
  }
}

/* ------------------------------------------------------------------ the system map */
const ROWS: ReadonlyArray<{ title: string; stages: StageId[] }> = [
  { title: "Logging in · who are you?", stages: ["passwords", "signin", "flow", "browser"] },
  { title: "The token · is this really you, and still?", stages: ["token", "keys", "logout", "refresh"] },
  { title: "Each request · may you do this?", stages: ["access", "confirm", "services", "webhooks"] },
];

const STAGE_TITLE: Record<StageId, string> = {
  passwords: "Stored passwords",
  signin: "Login",
  flow: "Way back to the app",
  browser: "Browser",
  token: "Token check",
  keys: "Signing keys",
  logout: "Log-out",
  refresh: "Refresh tokens",
  access: "Whose data?",
  confirm: "Payment",
  services: "Between services",
  webhooks: "Webhooks",
};

/** Lanes of a request's trace mapped to the board card they animate on. */
const LANE_ANCHOR: Record<string, string> = { customer: "browser", attacker: "signin", gateway: "token", login: "refresh", wallet: "access", ledger: "services", outside: "webhooks" };

const KEY_STAGE: Record<keyof AuthConfig, StageId> = {
  hash: "passwords",
  attempts: "signin",
  factor: "signin",
  flow: "flow",
  redirect: "flow",
  store: "browser",
  csrf: "browser",
  verify: "token",
  audience: "token",
  keys: "keys",
  life: "logout",
  revoke: "logout",
  refresh: "refresh",
  owner: "access",
  fields: "access",
  confirm: "confirm",
  inside: "services",
  behalf: "services",
  webhook: "webhooks",
};

const TYPE_LABEL: Record<IncidentType, string> = {
  takeover: "Account taken over",
  change: "Changed or paid by somebody else",
  data: "A stranger’s data",
  secret: "Our secrets read",
  stay: "Still inside after log-out",
  cracked: "Password found",
  refused: "Customer turned away",
};

const KIND_LABEL: Record<Kind, string> = {
  login: "customer logs in", balance: "customer looks", pay: "customer pays", webhook: "shop adds a webhook", stuffing: "attack on a password", phish: "copy of the login page", crack: "stolen table",
  code: "attack on the login’s way back", script: "bad script", form: "form on another site", token: "false token", phone: "stolen phone", refresh: "copied refresh token", twice: "customer’s app refreshes",
  nosy: "curious customer", insider: "hacked service", inward: "webhook that points inside",
};

function stageSummary(id: StageId, c: AuthConfig): string {
  switch (id) {
    case "passwords":
      return { fast: "SHA-256", salted: "SHA-256 + salt", slow: "Argon2id + salt" }[c.hash];
    case "signin":
      return `${{ none: "password", sms: "+ SMS code", app: "+ app code", passkey: "passkey" }[c.factor]} · ${{ none: "no limit", ip: "limit per address", lockout: "locks after 5", slow: "slower each try" }[c.attempts]}`;
    case "flow":
      return `${{ implicit: "token in the link", code: "code", secret: "code + app secret", pkce: "code + PKCE" }[c.flow]} · ${c.redirect === "exact" ? "exact address" : "similar address"}`;
    case "browser":
      return c.store === "bff" ? `cookie · ${{ none: "no CSRF check", cors: "CORS only", lax: "SameSite=Lax", token: "own header" }[c.csrf]}` : c.store === "local" ? "token in localStorage" : "token in memory";
    case "token":
      return `${{ decode: "only read", header: "algorithm from the token", fixed: "RS256 only" }[c.verify]} · ${c.audience ? "aud" : "no aud"}`;
    case "keys":
      return { config: "in the settings", cached: "loaded once an hour", ask: "loaded every time", overlap: "published a day early" }[c.keys];
    case "logout":
      return `${{ day: "24-hour", hour: "1-hour", short: "5-minute" }[c.life]} tokens · ${{ none: "this screen only", refresh: "no new ones", list: "list", ask: "asks each time" }[c.revoke]}`;
    case "refresh":
      return { static: "same one for 30 days", once: "each works once", strict: "reuse ends the login", grace: "reuse ends it, after 10 s" }[c.refresh];
    case "access":
      return `${{ none: "any account", uuid: "random ids", scope: "scope only", check: "owner checked" }[c.owner]} · ${c.fields ? "known fields" : "any field"}`;
    case "confirm":
      return { none: "not confirmed", code: "code by SMS", bound: "shows amount and payee" }[c.confirm];
    case "services":
      return `${{ network: "trusts the network", key: "one shared key", mtls: "mutual TLS" }[c.inside]} · ${{ header: "header", same: "customer’s token", exchange: "own token" }[c.behalf]}`;
    case "webhooks":
      return { open: "any address", names: "block list", resolve: "checks the IP", proxy: "checked IP, no redirects" }[c.webhook];
  }
}

function stageOff(id: StageId, c: AuthConfig): boolean {
  switch (id) {
    case "confirm":
      return c.confirm === "none";
    case "webhooks":
      return c.webhook === "open";
    case "services":
      return c.inside === "network" && c.behalf === "header";
    case "access":
      return c.owner === "none" && !c.fields;
    default:
      return false;
  }
}

/* ------------------------------------------------------------------ board */
function measure(board: HTMLDivElement, dots: SVGSVGElement | null): AnchorMap {
  if (dots) {
    dots.setAttribute("width", "0");
    dots.setAttribute("height", "0");
  }
  const br = board.getBoundingClientRect();
  const anchors: AnchorMap = {};
  board.querySelectorAll<HTMLElement>("[data-anchor]").forEach((el) => {
    const r = el.getBoundingClientRect();
    const key = el.dataset.anchor;
    if (!key) return;
    anchors[key] = { l: r.left - br.left + board.scrollLeft, r: r.right - br.left + board.scrollLeft, y: r.top - br.top + board.scrollTop + r.height / 2, t: r.top - br.top + board.scrollTop, b: r.bottom - br.top + board.scrollTop };
  });
  for (const [lane, card] of Object.entries(LANE_ANCHOR)) if (anchors[card] && !anchors[lane]) anchors[lane] = anchors[card];
  if (dots) {
    dots.setAttribute("width", String(board.scrollWidth));
    dots.setAttribute("height", String(board.scrollHeight));
  }
  return anchors;
}

function Board({
  store,
  selected,
  onSelect,
  onFix,
  onPick,
  dotsSvgRef,
  onAnchorsMeasured,
  layoutKey,
}: {
  store: Store;
  selected: StageId | null;
  onSelect: (s: StageId) => void;
  onFix: (d: Diagnosis) => void;
  onPick: (id: Pick) => void;
  dotsSvgRef: RefObject<SVGSVGElement | null>;
  onAnchorsMeasured: (a: AnchorMap) => void;
  layoutKey: unknown;
}) {
  const snap = useLabMetrics(store);
  const ref = useRef<HTMLDivElement>(null);
  const cb = useRef(onAnchorsMeasured);
  useLayoutEffect(() => {
    cb.current = onAnchorsMeasured;
    if (ref.current) onAnchorsMeasured(measure(ref.current, dotsSvgRef.current));
  }, [layoutKey, dotsSvgRef, onAnchorsMeasured]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => cb.current(measure(el, dotsSvgRef.current)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [dotsSvgRef]);

  const d = snap.diagnosis;
  return (
    <div className={`${shell.labBoard} ${styles.board}`} ref={ref}>
      <svg className={shell.labDots} ref={dotsSvgRef} aria-hidden="true" />
      <RequestBar snap={snap} onPick={onPick} />
      <DiagnosisCard snap={snap} onFix={onFix} onPick={onPick} />
      <div className={styles.pipe}>
        {ROWS.map((row) => (
          <div key={row.title}>
            <div className={styles.rowLabel}>
              <span className="eyebrow">{row.title}</span>
            </div>
            <div className={styles.row}>
              {row.stages.map((s, i) => (
                <StageCard key={s} id={s} snap={snap} count={snap.stageCounts[s] ?? 0} selected={selected === s} blamed={d?.stage === s} onSelect={onSelect} arrow={i < row.stages.length - 1} />
              ))}
            </div>
          </div>
        ))}
      </div>
      <Scorecard snap={snap} onPick={onPick} />
    </div>
  );
}

function RequestBar({ snap, onPick }: { snap: AuthSnapshot; onPick: (id: Pick) => void }) {
  const q = snap.request;
  return <IncidentPicker noun="Request" plural="requests" id={q.id} problems={snap.problems} typeLabel={TYPE_LABEL} stageTitle={STAGE_TITLE} fine={`${KIND_LABEL[q.kind]} · ${q.honest ? "worked" : "stopped"}`} cleanLabel="One that ended well" onPick={onPick} />;
}

function DiagnosisCard({ snap, onFix, onPick }: { snap: AuthSnapshot; onFix: (d: Diagnosis) => void; onPick: (id: Pick) => void }) {
  const q = snap.request;
  const d = snap.diagnosis;
  const total = snap.incidents.length;
  if (!d) {
    return (
      <div className={`${styles.diag} ${styles.diagOk}`}>
        <span className={`${styles.pill} ${styles.vOk}`}>✓ {q.honest ? "Worked" : "Stopped"}</span>
        <div className={styles.diagMain}>
          <b>
            {q.text}. {q.honest ? "The customer got what they came for." : "The attack got nowhere."}
          </b>
          <span className={styles.diagWhy}>{total ? `${total} of ${snap.metrics.requests} requests went wrong.` : `All ${snap.metrics.requests} requests ended as they should.`}</span>
        </div>
        {total ? (
          <button type="button" className="btn" onClick={() => onPick("next")}>
            Show one that went wrong ›
          </button>
        ) : null}
      </div>
    );
  }
  const first = q.incidents[0];
  return (
    <div className={`${styles.diag} ${styles.diagBad}`}>
      <span className={`${styles.pill} ${styles.vBad}`}>{TYPE_LABEL[first.type]}</span>
      <div className={styles.diagMain}>
        <span className={styles.diagLine}>
          <b>{STAGE_TITLE[d.stage]}.</b> {d.problem}
        </span>
        <span className={styles.diagFix}>
          <b>Try:</b> {d.fix}
        </span>
      </div>
      {d.key ? (
        <button type="button" className="btn primary" data-lab-fix="" onClick={() => onFix(d)}>
          Fix it here ›
        </button>
      ) : null}
    </div>
  );
}

function StageCard({ id, snap, count, selected, blamed, onSelect, arrow }: { id: StageId; snap: AuthSnapshot; count: number; selected: boolean; blamed: boolean; onSelect: (s: StageId) => void; arrow: boolean }) {
  // Fade a card only when it is off and nothing goes wrong there: an open hole must stay easy to read.
  const off = !count && stageOff(id, snap.config);
  return (
    <div className={styles.cell}>
      <button
        type="button"
        data-anchor={id}
        className={`${styles.stage}${selected ? ` ${styles.stageSel}` : ""}${blamed ? ` ${styles.stageBad}` : ""}${off ? ` ${styles.stageOff}` : ""}`}
        onClick={() => onSelect(id)}
        aria-label={`${STAGE_TITLE[id]}${count ? `, ${count} incidents` : ""}${blamed ? ", where this request went wrong" : ""}`}
      >
        <b>
          {STAGE_TITLE[id]}
          {blamed ? <span className={styles.blame}> ⚠</span> : null}
        </b>
        <span className={styles.line}>{stageSummary(id, snap.config)}</span>
        <em className={styles.stat}>{count ? <span className={styles.badTxt}>{count} incident{count > 1 ? "s" : ""}</span> : <span className={styles.okTxt}>no incidents</span>}</em>
      </button>
      {arrow ? <span className={styles.arrow} aria-hidden="true">›</span> : null}
    </div>
  );
}

function Scorecard({ snap, onPick }: { snap: AuthSnapshot; onPick: (id: Pick) => void }) {
  const m = snap.metrics;
  const first = (t: IncidentType) => snap.incidents.find((i) => i.types.includes(t))?.id;
  const counts: Record<IncidentType, number> = { takeover: m.takeovers, change: m.changes, data: m.data, secret: m.secrets, stay: m.stays, cracked: m.cracked, refused: m.refused };
  const types = Object.keys(counts) as IncidentType[];
  const tone = (ok: boolean) => (ok ? styles.okTxt : styles.badTxt);
  return (
    <div className={styles.score}>
      <div className={styles.kpis}>
        <div className={styles.kpi}>
          <span>Attacks that worked</span>
          <b className={tone(!m.worked)}>{m.worked}</b>
          <small className={styles.kpiSub}>of {m.attacks}</small>
        </div>
        <div className={styles.kpi}>
          <span>Customers turned away</span>
          <b className={tone(!m.refused)}>{m.refused}</b>
        </div>
        <div className={styles.kpi}>
          <span>Passwords found in a day</span>
          <b className={tone(!m.cracked)}>{m.cracked}</b>
          <small className={styles.kpiSub}>of {m.leaked} tried</small>
        </div>
        <div className={styles.kpi}>
          <span>Thief stays after log-out</span>
          <b className={tone(m.longestStay <= STAY_MAX)}>{m.longestStay ? span(m.longestStay) : "0 min"}</b>
        </div>
        <div className={styles.kpi}>
          <span>Our checks add</span>
          <b className={tone(m.checkMs <= 10)}>{since(Math.round(m.checkMs))}</b>
        </div>
      </div>
      <div className={styles.catsHead}>Out of {m.requests} requests. What went wrong: click one to see it happen</div>
      <div className={styles.cats}>
        {types.map((t) => {
          const n = counts[t];
          const id = first(t);
          return (
            <button key={t} type="button" className={`${styles.cat} ${n ? styles.catBad : styles.catOk}`} disabled={!n || id == null} onClick={() => id != null && onPick(id)}>
              {n ? "" : "✓ "}
              {TYPE_LABEL[t]} <b>{n}</b>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ bottom panel */
const LANE_LABEL: Record<string, string> = { customer: "Customer", attacker: "Attacker", gateway: "Gateway", login: "Login server", wallet: "Wallet API", ledger: "Ledger", outside: "Shop’s server" };
const KIND_CLASS: Partial<Record<Step["kind"], string>> = { fail: own.tFail, fix: own.tFix, note: own.tNote, answer: own.tAnswer };

function Timeline({ steps }: { steps: Step[] }) {
  return (
    <ol className={own.timeline}>
      {steps.map((s, i) => (
        <li key={i} className={KIND_CLASS[s.kind] ?? ""}>
          <span className={own.tWho}>
            {LANE_LABEL[s.from] ?? s.from}
            {s.to !== s.from ? ` → ${LANE_LABEL[s.to] ?? s.to}` : ""}
          </span>
          <span className={own.tWhat}>
            {s.kind === "fail" ? "✕ " : s.kind === "fix" ? "✓ " : ""}
            {s.label}
          </span>
          <span className={own.tWhen}>{since(s.t)}</span>
        </li>
      ))}
    </ol>
  );
}

function ThisRequest({ snap }: { snap: AuthSnapshot }) {
  const q = snap.request;
  return (
    <div className={styles.trace}>
      <div className={styles.traceHead}>
        <span className={styles.traceQ}>
          #{q.id + 1} {q.text}
        </span>
      </div>
      <p className={styles.legend}>
        {clock(q.at)} · {q.honest ? "an honest customer" : "an attacker"}. Red went wrong, green is a protection at work.
      </p>
      <Timeline steps={q.steps} />
    </div>
  );
}

function AllIncidents({ snap, onPick }: { snap: AuthSnapshot; onPick: (id: number) => void }) {
  return (
    <div className={styles.evalWrap}>
      <div className={styles.evalBar}>
        <span>
          {snap.incidents.length} of {snap.metrics.requests} requests went wrong · click one to replay it
        </span>
      </div>
      <table className={styles.evalTable}>
        <thead>
          <tr>
            <th>Request</th>
            <th>What happened</th>
          </tr>
        </thead>
        <tbody>
          {snap.incidents.map((i) => (
            <tr key={i.id} onClick={() => onPick(i.id)} className={snap.request.id === i.id ? styles.rowSel : ""}>
              <td>#{i.id + 1}</td>
              <td>
                {i.types.map((t) => (
                  <span key={t} className={`${styles.pill} ${styles.vBad}`} style={{ marginRight: 4 }}>
                    {TYPE_LABEL[t]}
                  </span>
                ))}
              </td>
            </tr>
          ))}
          {!snap.incidents.length ? (
            <tr>
              <td colSpan={2} className={styles.empty}>
                Nothing went wrong.
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}

const FAULT_INFO: ReadonlyArray<{ k: keyof Faults; label: string; max: number }> = [
  { k: "stolenPasswords", label: "Tries with stolen or guessed passwords", max: 0.4 },
  { k: "phishing", label: "Customers on a copy of the login page", max: 0.4 },
  { k: "tableLeak", label: "Rows of a stolen password table", max: 0.4 },
  { k: "stolenCodes", label: "Attacks on the login’s way back", max: 0.4 },
  { k: "badScript", label: "Visits with a bad script on the page", max: 0.4 },
  { k: "otherSite", label: "Hidden forms on other sites", max: 0.4 },
  { k: "badTokens", label: "False tokens", max: 0.4 },
  { k: "lostPhones", label: "Stolen phones, after a log-out", max: 0.4 },
  { k: "stolenRefresh", label: "Copied refresh tokens", max: 0.4 },
  { k: "parallel", label: "Apps that refresh twice at once", max: 0.4 },
  { k: "keyChange", label: "Tokens signed with the key that is new at noon", max: 1 },
  { k: "checkDown", label: "Login server doesn’t answer checks (100% = 2 hours)", max: 1 },
  { k: "nosy", label: "Customers who try other ids and fields", max: 0.4 },
  { k: "insider", label: "Calls from hacked services", max: 0.4 },
  { k: "badWebhooks", label: "Webhooks that point inside", max: 0.4 },
];

function FaultsPanel({ snap, onFaults }: { snap: AuthSnapshot; onFaults: (f: Partial<Faults>) => void }) {
  return (
    <div className={own.faults}>
      <p className={styles.legend}>Each one’s share of the day. Turn them up and see what holds.</p>
      <div className={own.faultGrid}>
        {FAULT_INFO.map((f) => (
          <Range key={f.k} label={f.label} value={snap.faults[f.k]} min={0} max={f.max} step={0.01} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => onFaults({ [f.k]: v })} />
        ))}
      </div>
    </div>
  );
}

function BottomPanel({ store, logs, onPick, onFaults }: { store: Store; logs: LogEntry[]; onPick: (id: number) => void; onFaults: (f: Partial<Faults>) => void }) {
  const snap = useLabMetrics(store);
  const [tab, setTab] = useState<"request" | "all" | "faults" | "log">("request");
  return (
    <div className={styles.bottom}>
      <div className={styles.tabs} role="tablist" aria-label="Lab output">
        {(["request", "all", "faults", "log"] as const).map((x) => (
          <button key={x} type="button" role="tab" aria-selected={tab === x} onClick={() => setTab(x)}>
            {x === "request" ? "This request" : x === "all" ? `All that went wrong (${snap.incidents.length})` : x === "faults" ? "Faults" : "Log"}
          </button>
        ))}
      </div>
      <div className={styles.tabBody} role="tabpanel">
        {tab === "request" ? <ThisRequest snap={snap} /> : null}
        {tab === "all" ? (
          <AllIncidents
            snap={snap}
            onPick={(id) => {
              onPick(id);
              setTab("request");
            }}
          />
        ) : null}
        {tab === "faults" ? <FaultsPanel snap={snap} onFaults={onFaults} /> : null}
        {tab === "log" ? <EventLog logs={logs} title="Log · newest first" /> : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ inspector */
interface Actions {
  set: (patch: Partial<AuthConfig>) => void;
  preset: (p: "naive" | "safe") => void;
}

function Inspector({ stage, focusKey, store, actions, error }: { stage: StageId | null; focusKey: keyof AuthConfig | null; store: Store; actions: Actions; error: string | null }) {
  const snap = useLabMetrics(store);
  const c = snap.config;
  const lock = (k: keyof AuthConfig) => (snap.locked.includes(k) ? "Fixed in this challenge" : undefined);
  const hl = (k: keyof AuthConfig) => focusKey === k;
  const seg = <K extends keyof AuthConfig>(k: K, label: string, options: ReadonlyArray<AuthConfig[K] & (string | number)>, fmt: (v: AuthConfig[K] & (string | number)) => string, note?: ReactNode) => (
    <Field label={label} locked={lock(k)} note={note} highlight={hl(k)}>
      <SegControl label={label} options={options} value={c[k] as AuthConfig[K] & (string | number)} format={fmt} onChange={(v) => actions.set({ [k]: v } as Partial<AuthConfig>)} />
    </Field>
  );
  const tog = (k: keyof AuthConfig, label: string, note?: ReactNode) => (
    <Toggle label={label} on={Boolean(c[k])} onChange={(v) => actions.set({ [k]: v } as Partial<AuthConfig>)} locked={lock(k)} note={note} highlight={hl(k)} />
  );
  const head = (title: string, note: ReactNode) => (
    <>
      <h3>{title}</h3>
      <p className="note" style={{ marginTop: 0 }}>
        {note}
      </p>
    </>
  );
  const body = (() => {
    switch (stage) {
      case "passwords":
        return (
          <>
            {head("Stored passwords", `Somebody copies the table with ${LEAKED_ROWS.toLocaleString("en-US")} rows and guesses at home for a day. Limits at your login don’t help there.`)}
            {seg("hash", "How they are stored", ["fast", "salted", "slow"] as const, (v) => ({ fast: "SHA-256", salted: "+ salt", slow: "Argon2id" })[v], "SHA-256: 20 billion guesses a second. Argon2id: about 1,000, because each one needs 19 MB of memory. It has a salt built in.")}
          </>
        );
      case "signin":
        return (
          <>
            {head("Login", "Attackers bring passwords that leaked elsewhere, guess common ones, or let the customer type into a copy of the page.")}
            {seg("factor", "What a customer needs", ["none", "sms", "app", "passkey"] as const, (v) => ({ none: "Password", sms: "+ SMS", app: "+ app code", passkey: "Passkey" })[v], "A code can be typed into the wrong page. A passkey only answers the address it was made for.")}
            {seg("attempts", "Many tries", ["none", "ip", "lockout", "slow"] as const, (v) => ({ none: "No limit", ip: "Per address", lockout: "Lock", slow: "Slower" })[v], "Slower: each wrong try from an unknown device waits longer. The owner’s phone is known.")}
          </>
        );
      case "flow":
        return (
          <>
            {head("Way back to the app", "The customer logs in on the login server’s page. Then the result has to get to the right app.")}
            {seg("flow", "What the app gets", ["implicit", "code", "secret", "pkce"] as const, (v) => ({ implicit: "The token", code: "A code", secret: "Code + secret", pkce: "Code + PKCE" })[v], "PKCE: a new secret for each login. A secret inside the app is the same for everybody who downloads it.")}
            {seg("redirect", "Allowed return address", ["prefix", "exact"] as const, (v) => (v === "prefix" ? "Same start" : "Exactly this"), "pay.example.evil.com starts with pay.example.")}
          </>
        );
      case "browser":
        return (
          <>
            {head("Browser", "Where the web page keeps the login. Every script on the page can read what the page can read.")}
            {seg("store", "The token is", ["local", "memory", "bff"] as const, (v) => ({ local: "In localStorage", memory: "In memory", bff: "On our backend" })[v], "On our backend: the browser only has an HttpOnly cookie.")}
            {seg("csrf", "Against forms on other sites", ["none", "cors", "lax", "token"] as const, (v) => ({ none: "Nothing", cors: "CORS", lax: "SameSite=Lax", token: "Own header" })[v], c.store === "bff" ? "The browser adds a cookie to every request for your site, whoever sent it." : "Matters once there is a cookie.")}
          </>
        );
      case "token":
        return (
          <>
            {head("Token check", "A token is text that anybody can write. Only the check makes it worth something.")}
            {seg("verify", "The signature", ["decode", "header", "fixed"] as const, (v) => ({ decode: "Not checked", header: "As the token says", fixed: "RS256 only" })[v], "The token’s header names an algorithm. The attacker writes that header.")}
            {tog("audience", "Check who it was made for (aud)", "Other apps use the same login server. Their tokens have the same signature.")}
          </>
        );
      case "keys":
        return (
          <>
            {head("Signing keys", "At noon the login server starts to sign with a new key. Services need its public half to check tokens.")}
            {seg("keys", "Where services get the keys", ["config", "cached", "ask", "overlap"] as const, (v) => ({ config: "Settings", cached: "Hourly", ask: "Every time", overlap: "A day early" })[v], `Settings: changed by hand, 2.5 hours later. Every time: ${ASK_MS} ms per request, and nothing works when the login server is down. A day early: published before it’s used, and loaded again when a token names an unknown key.`)}
          </>
        );
      case "logout":
        return (
          <>
            {head("Log-out", "A phone is stolen, and the customer presses “log out everywhere” on another device.")}
            {seg("revoke", "What the button does", ["none", "refresh", "list", "ask"] as const, (v) => ({ none: "This screen", refresh: "No new tokens", list: "+ list", ask: "Ask always" })[v], `List: ended logins, in memory at the gateway, about 1 ms. Ask always: every request asks the login server, ${ASK_MS} ms.`)}
            {seg("life", "An access token works for", ["day", "hour", "short"] as const, (v) => ({ day: "24 hours", hour: "1 hour", short: "5 minutes" })[v], "Services check it without asking anybody, so it works until it runs out.")}
          </>
        );
      case "refresh":
        return (
          <>
            {head("Refresh tokens", "They get new access tokens, for 30 days. Somebody copied one from a phone’s backup.")}
            {seg("refresh", "Each one works", ["static", "once", "strict", "grace"] as const, (v) => ({ static: "30 days", once: "Once", strict: "Once, or out", grace: "+ 10 s" })[v], "Once, or out: when a used one comes back, the whole login ends. + 10 s: the same, but a repeat within 10 seconds is fine, because apps do that by accident.")}
          </>
        );
      case "access":
        return (
          <>
            {head("Whose data?", "A normal customer with a real login changes an id in the address, or adds a field to the request.")}
            {seg("owner", "Who may see an account", ["none", "uuid", "scope", "check"] as const, (v) => ({ none: "Logged in", uuid: "Random ids", scope: "Scope", check: "Its owner" })[v], "Its owner: WHERE id = ? AND owner = ?, with the owner from the token.")}
            {tog("fields", "Read only the fields a customer may change", "Everything else in the request is ignored.")}
          </>
        );
      case "confirm":
        return (
          <>
            {head("Payment", "A bad script in the page can press “Pay” as well as the customer can.")}
            {seg("confirm", "Before the money leaves", ["none", "code", "bound"] as const, (v) => ({ none: "Nothing", code: "SMS code", bound: "Amount + payee" })[v], "Amount + payee: shown on the phone, and good for exactly this payment.")}
          </>
        );
      case "services":
        return (
          <>
            {head("Between services", "The report service and the support tool were broken into. Both are inside the network.")}
            {seg("inside", "Which service is calling?", ["network", "key", "mtls"] as const, (v) => ({ network: "Don’t ask", key: "Shared key", mtls: "Mutual TLS" })[v], "Mutual TLS: each service has a certificate of its own, and the ledger has a list.")}
            {seg("behalf", "For which customer?", ["header", "same", "exchange"] as const, (v) => ({ header: "A header", same: "Their token", exchange: "Exchanged" })[v], "Exchanged: a new token for this customer, this caller and this service only.")}
          </>
        );
      case "webhooks":
        return (
          <>
            {head("Webhooks", "Shops tell us an address, and our server calls it after each payment. 169.254.169.254 is where a cloud server finds its own keys.")}
            {seg("webhook", "Before we call it", ["open", "names", "resolve", "proxy"] as const, (v) => ({ open: "Nothing", names: "Block list", resolve: "Check the IP", proxy: "+ no redirects" })[v], "+ no redirects: check the IP, connect to exactly that one, and stop if it sends us elsewhere.")}
          </>
        );
      default:
        return (
          <>
            <h3>How to use this lab</h3>
            <ol className={styles.steps}>
              <li>
                <b>Pick a problem.</b> Use the list at the top, or click one in the scorecard.
              </li>
              <li>
                <b>Read the red box,</b> and the request’s trace below, step by step.
              </li>
              <li>
                <b>Press “Fix it here”.</b> The right setting lights up. Change it: the same day runs again at once.
              </li>
              <li>
                <b>Check the scorecard:</b> a protection that turns customers away has failed too.
              </li>
            </ol>
            <p className="note">
              {snap.incidents.length} of {snap.metrics.requests} requests go wrong right now.
            </p>
            <h4>Shortcuts</h4>
            <div className="btn-row">
              <button type="button" className="btn" onClick={() => actions.preset("naive")}>
                Reset to the first version
              </button>
              <button type="button" className="btn" onClick={() => actions.preset("safe")}>
                Switch every protection on
              </button>
            </div>
          </>
        );
    }
  })();
  return (
    <>
      {body}
      {error ? <p className={shell.errMsg}>{error}</p> : null}
    </>
  );
}

/* ------------------------------------------------------------------ lab */
export function SecurityLab() {
  const { modelRef, rootRef, dotsSvgRef, structSnap, metricsStore, logs, paused, setPaused, sync, resetVisuals, onAnchorsMeasured } = useLabDriver<AuthSnapshot, Adapter>(() => new Adapter());
  const [stage, setStage] = useState<StageId | null>(null);
  const [focusKey, setFocusKey] = useState<keyof AuthConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lab = () => modelRef.current?.lab ?? null;

  const pick = useCallback(
    (id: Pick) => {
      const l = modelRef.current?.lab;
      if (!l) return;
      if (id === "next") {
        const n = l.nextIncident();
        if (n != null) l.select(n);
      } else if (id === "clean") {
        const s = l.snapshot();
        const ids = new Set(s.incidents.map((i) => i.id));
        let c = (s.request.id + 1) % s.metrics.requests;
        while (ids.has(c) && c !== s.request.id) c = (c + 1) % s.metrics.requests;
        l.select(c);
      } else l.select(id);
      setFocusKey(null);
      sync();
    },
    [modelRef, sync],
  );
  const select = useCallback((s: StageId) => {
    setStage(s);
    setFocusKey(null);
    setError(null);
  }, []);
  const fix = useCallback((d: Diagnosis) => {
    setStage(d.key ? KEY_STAGE[d.key] : d.stage);
    setFocusKey(d.key ?? null);
    setError(null);
  }, []);
  const startChallenge = (id: string) => {
    lab()?.startChallenge(id);
    setStage(null);
    setFocusKey(null);
    setError(null);
    resetVisuals();
  };
  useChallengeHash(CHALLENGES, startChallenge);
  const actions: Actions = {
    set: (patch) => {
      setError(lab()?.configure(patch) ?? null);
      sync();
    },
    preset: (p) => {
      lab()?.loadPreset(p);
      setFocusKey(null);
      sync();
    },
  };

  return (
    <LabFrame
      rootRef={rootRef}
      title="Security Lab"
      paused={paused}
      onTogglePause={() => setPaused((p) => !p)}
      onReset={() => {
        const l = lab();
        if (!l) return;
        if (l.snapshot().challenge) l.restartChallenge();
        else l.loadPreset("naive");
        resetVisuals();
        setStage(null);
        setFocusKey(null);
      }}
      board={<Board store={metricsStore} selected={stage} onSelect={select} onFix={fix} onPick={pick} dotsSvgRef={dotsSvgRef} onAnchorsMeasured={onAnchorsMeasured} layoutKey={structSnap} />}
      logs={logs}
      bottomName="trace"
      bottomHeight={190}
      bottom={
        <BottomPanel
          store={metricsStore}
          logs={logs}
          onPick={pick}
          onFaults={(f) => {
            lab()?.setFaults(f);
            sync();
          }}
        />
      }
      sidebar={
        <LabSidebar
          activeChallenge={
            <ByHandCard
              topic="login-security"
              store={metricsStore}
              challenges={CHALLENGES}
              onStart={startChallenge}
              onStop={() => {
                lab()?.stopChallenge();
                sync();
              }}
            />
          }
          inspector={
            <>
              {stage ? (
                <div className="btn-row" style={{ marginBottom: 8 }}>
                  <button
                    type="button"
                    className={shell.iconBtn}
                    onClick={() => {
                      setStage(null);
                      setFocusKey(null);
                    }}
                  >
                    ← How to use
                  </button>
                </div>
              ) : null}
              <Inspector stage={stage} focusKey={focusKey} store={metricsStore} actions={actions} error={error} />
            </>
          }
        />
      }
    />
  );
}
