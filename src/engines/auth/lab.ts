/**
 * Security Lab model: wraps the simulation for the lab UI (shared lab shell contract): config and fault changes,
 * the selected request (its trace and diagnosis), and the challenges.
 */
import { groupProblems, nextProblem, type Problem } from "../problems/problems.ts";
import { DEFAULT_CONFIG, DEFAULT_FAULTS, NO_FAULTS, REQUESTS, SAFE, STAY_MAX, diagnose, simulate, type AuthConfig, type AuthMetrics, type Diagnosis, type Faults, type IncidentType, type Request, type StageId } from "./sim.ts";

export interface LabEvent {
  t: number;
  msg: string;
  level: "" | "info" | "ok" | "warn" | "bad";
}

export interface LabFlow {
  from: string;
  to: string;
  color: string;
}

export interface AuthChallengeDef {
  id: string;
  title: string;
  pattern: string;
  goal: string;
  hint: string;
  win: string;
}

export interface AuthChallengeStatus extends AuthChallengeDef {
  instant: boolean;
  won: boolean;
  hold: number;
  failMsg: string | null;
  checks: Array<{ label: string; ok: boolean }>;
}

export interface AuthSnapshot {
  t: number;
  config: AuthConfig;
  faults: Faults;
  metrics: AuthMetrics;
  /** Requests with at least one incident, in order. */
  incidents: Array<{ id: number; types: IncidentType[] }>;
  /** The different things that went wrong, most common first. */
  problems: Array<Problem<IncidentType, StageId>>;
  /** Incidents per stage (where each went wrong, per the diagnosis), for the board's badges. */
  stageCounts: Partial<Record<StageId, number>>;
  request: Request;
  diagnosis: Diagnosis | null;
  challenge: AuthChallengeStatus | null;
  completed: string[];
  locked: Array<keyof AuthConfig>;
}

type Check = { label: string; test: (m: AuthMetrics, c: AuthConfig) => boolean };

interface ChallengeSpec extends AuthChallengeDef {
  setup: Partial<AuthConfig>;
  faults: Partial<Faults>;
  locked?: Array<keyof AuthConfig>;
  checks: Check[];
}

const zero = (label: string, pick: (m: AuthMetrics) => number): Check => ({ label, test: (m) => pick(m) === 0 });
const atMost = (label: string, pick: (m: AuthMetrics) => number, max: number): Check => ({ label, test: (m) => pick(m) <= max });
const nobodyRefused = zero("No customer turned away", (m) => m.refused);
const quick = atMost("Checks add at most 5 ms", (m) => m.checkMs, 5);

const CHALLENGE_SPECS: readonly ChallengeSpec[] = [
  {
    id: "stolen-passwords",
    title: "Four thousand passwords",
    pattern: "Credential stuffing and account lockout",
    goal: "A shop was hacked, and its passwords are now tried on your login page. Other attackers guess at one account for hours. Let none of them in, and don’t lock out a single customer.",
    hint: "Two attacks look alike in the logs. In one, the first try is already right. What can stop that one?",
    win: "Stuffing brings the right password, so counting tries doesn’t help: ask for a second factor. Guessing needs many tries, so make each one slower, also for the codes. A hard lockout stops guessing too, and gives every attacker a button that locks your customers out.",
    setup: { ...SAFE, factor: "none", attempts: "none" },
    faults: { stolenPasswords: 0.2 },
    checks: [zero("No account taken over", (m) => m.takeovers), nobodyRefused],
  },
  {
    id: "phishing",
    title: "The perfect copy of your login page",
    pattern: "Phishing-resistant login, passkeys",
    goal: "Every customer has a code by SMS. Still, accounts are taken over: people type the password and the code into a page that looks like yours. Make the copy useless.",
    hint: "The customer can’t tell the two pages apart. Who can?",
    win: "Everything a person can type, a person can type into the wrong page. A passkey signs a challenge for one web address, and the browser checks that address. That’s what “phishing-resistant” means. Keep the way back safe too: a reset by SMS brings the old problem back.",
    setup: { ...SAFE, factor: "sms" },
    faults: { phishing: 0.15 },
    checks: [zero("No account taken over", (m) => m.takeovers), nobodyRefused],
  },
  {
    id: "leaked-table",
    title: "The password table is on the internet",
    pattern: "Password hashing: salt and cost",
    goal: "Somebody downloaded 1,000 rows of your password table. The passwords are hashed with SHA-256. Store them so that none of these is found within a day on one graphics card.",
    hint: "Your server hashes one password per login. The attacker hashes billions. Which of you should notice a slower hash?",
    win: "A salt makes the attacker start again for each row, and stops prepared tables. The cost of one guess is what really protects: Argon2id needs memory and time, so a graphics card makes about a thousand guesses a second instead of billions. Very common passwords fall anyway, so refuse those at sign-up.",
    setup: { ...SAFE, hash: "fast" },
    faults: { tableLeak: 0.25 },
    checks: [zero("No password found in a day", (m) => m.cracked)],
  },
  {
    id: "stolen-code",
    title: "The login that went to the wrong app",
    pattern: "OAuth: PKCE and exact redirect URIs",
    goal: "After the login, the server sends a code back to the phone app. Sometimes another app catches it, and sometimes a changed link sends it to an attacker. No account may be taken over.",
    hint: "The code alone is enough to get the tokens. How could your app prove that it started this login?",
    win: "PKCE: the app makes up a secret for each login, sends its hash first and the secret itself at the end. A code that was caught is then worthless. A secret built into the app isn’t one, because everybody can download the app. And PKCE doesn’t help when the attacker starts the login, so the return address must match exactly.",
    setup: { ...SAFE, flow: "code", redirect: "prefix" },
    faults: { stolenCodes: 0.18 },
    checks: [zero("No account taken over", (m) => m.takeovers)],
  },
  {
    id: "bad-script",
    title: "A bad script on your own page",
    pattern: "XSS: token storage, BFF, payment confirmation",
    goal: "A chat widget on your page was hacked, and its script now runs inside your site. It may not take over an account, and it may not make a payment.",
    hint: "First: what can the script read? Then: what can it do without reading anything?",
    win: "A script on your page can do what your page can do. With a backend for the frontend there is no token to steal, so the attack ends when the tab is closed. While it’s open, the script can still send requests. For what really hurts, let the customer confirm the amount and the payee outside the page. And keep bad scripts out in the first place.",
    setup: { ...SAFE, store: "local", confirm: "none" },
    faults: { badScript: 0.18 },
    checks: [zero("No account taken over", (m) => m.takeovers), zero("No unwanted change or payment", (m) => m.changes)],
  },
  {
    id: "other-site",
    title: "A form on somebody else’s page",
    pattern: "CSRF and SameSite cookies",
    goal: "Customers visit a page about free phones, and afterwards their account has a new e-mail address. They never typed a password there. Stop it.",
    hint: "The other page can’t read your cookie. Does it have to?",
    win: "The browser adds your cookie, whoever sends the request. SameSite stops most of it, but every subdomain of yours counts as the same site. So ask for something another page can’t send: a header, or a token from your page. CORS only decides who may read answers. An API that takes tokens in a header, and no cookies, doesn’t have this problem.",
    setup: { ...SAFE, csrf: "none" },
    faults: { otherSite: 0.18 },
    locked: ["store"],
    checks: [zero("No unwanted change or payment", (m) => m.changes)],
  },
  {
    id: "forged-token",
    title: "The admin nobody created",
    pattern: "JWT checks: algorithm and audience",
    goal: "The log shows an admin who isn’t in your database, and customers of a partner’s app who are suddenly in yours. All their tokens passed the check. Find out why.",
    hint: "A token says how it was signed and who it’s for. Who wrote that, and did anybody compare it with something?",
    win: "Never let the token choose the algorithm: allow one, for one kind of key. And a good signature only says who issued the token, not who it’s for, so check aud and iss as well. Spring Security allows only RS256 unless you say otherwise, but it checks aud only when you set the audiences property.",
    setup: { ...SAFE, verify: "header", audience: false },
    faults: { badTokens: 0.18 },
    checks: [zero("No false token accepted", (m) => m.takeoversToken)],
  },
  {
    id: "logged-out",
    title: "Logged out, and still inside",
    pattern: "Can you revoke a JWT?",
    goal: "A phone is stolen, and the customer presses “log out everywhere”. The thief can still use the app. Nobody may stay longer than 5 minutes after that button, and the checks may add at most 5 ms to a request.",
    hint: "The API never asks anybody whether a token is still good. That makes it fast. What are the two tokens on that phone?",
    win: "You can’t take a signed token back, you can only wait until it ends or keep a list. So: 5 minutes for the access token, and end the login on the server so that there is no new one. If 5 minutes is too long, put ended logins on a small list at the gateway. Asking the login server each time is exact, but then every request waits for it and fails with it.",
    setup: { ...SAFE, life: "day", revoke: "none" },
    faults: { lostPhones: 0.12, checkDown: 0.4 },
    checks: [atMost("Nobody stays longer than 5 minutes", (m) => m.longestStay, STAY_MAX), quick, nobodyRefused],
  },
  {
    id: "stolen-refresh",
    title: "Thirty days with a copy",
    pattern: "Refresh token rotation, reuse detection",
    goal: "Somebody copied the refresh token from a phone’s backup and gets new access tokens from it. Get the thief out within 5 minutes, and don’t log out customers who did nothing wrong.",
    hint: "The server can’t see who is the thief. But what does it see when two people use the same token?",
    win: "Give out a new refresh token each time, and remember the old ones. When an old one comes back, two people have it: end the login for both, and the real customer logs in again. Two screens that refresh at the same moment look the same, so allow a few seconds, or refresh in one place.",
    setup: { ...SAFE, refresh: "static" },
    faults: { stolenRefresh: 0.12, parallel: 0.12 },
    checks: [atMost("Nobody stays longer than 5 minutes", (m) => m.longestStay, STAY_MAX), nobodyRefused],
  },
  {
    id: "key-change",
    title: "Everybody logged out at noon",
    pattern: "Key rotation, JWKS and kid",
    goal: "At noon the login server starts to sign with a new key, as planned. From then on, customers with a new token get 401. Change the key without anybody noticing, and without asking the login server for every request.",
    hint: "The services learned about the new key after it was used. Could they know it before?",
    win: "Publish first, sign later: the new key is in the list (JWKS) a day before the first token uses it, and the old one stays until its last token has ended. Each token names its key (kid). When a service sees an unknown one, it fetches the list again, with a limit, so that made-up names can’t flood the login server.",
    setup: { ...SAFE, keys: "config" },
    faults: { keyChange: 0.7, checkDown: 0.4 },
    checks: [nobodyRefused, quick],
  },
  {
    id: "other-account",
    title: "Account 1002, please",
    pattern: "BOLA (IDOR) and mass assignment",
    goal: "A customer changes one digit in a web address and reads a stranger’s payments. Another one sends a field that isn’t in the form, and raises the daily limit. Both are logged in correctly. Stop them.",
    hint: "The token is fine, and so is the scope. Which question did nobody ask?",
    win: "This is number one on OWASP’s list for APIs, because no tool finds it for you: only your code knows who owns what. Ask for the object and its owner in one query, in every endpoint. Ids that can’t be guessed are a good second line, not the check. And read only the fields that the customer may change.",
    setup: { ...SAFE, owner: "none", fields: false },
    faults: { nosy: 0.2 },
    checks: [zero("Nobody sees a stranger’s data", (m) => m.data), zero("No unwanted change or payment", (m) => m.changes)],
  },
  {
    id: "inside",
    title: "Somebody is inside the network",
    pattern: "Zero trust: mutual TLS and token exchange",
    goal: "An attacker controls two small internal tools. From there, the ledger answers every question about every customer. The tools stay hacked for now: make the ledger safe.",
    hint: "The ledger should know two things about each call: who is calling, and for which customer. Who tells it now?",
    win: "“It comes from inside” is not an answer to “who are you?”. Mutual TLS proves which service calls. It doesn’t prove which customer it calls for, so swap the customer’s token for one that names the customer, the caller and the target. Passing the original on works, but then each service holds a key to all others.",
    setup: { ...SAFE, inside: "network", behalf: "header" },
    faults: { insider: 0.18 },
    checks: [zero("Nobody sees a stranger’s data", (m) => m.data)],
  },
  {
    id: "webhook",
    title: "The webhook that reads your secrets",
    pattern: "SSRF",
    goal: "Shops give you an address, and you call it after each payment. One “shop” gave an address inside your own cloud, and the delivery log now shows your cloud keys. Shops must still be able to use any public address.",
    hint: "You check a name. What does your server connect to?",
    win: "Your server is inside, so an address it calls can be something nobody outside may reach. A list of bad names never ends. Look the name up, check the IP address, connect to exactly that one (or the name can change in between), and don’t follow redirects. Do it from a separate part of the network, so that a mistake reaches nothing.",
    setup: { ...SAFE, webhook: "open" },
    faults: { badWebhooks: 0.18 },
    checks: [zero("No secrets leave the network", (m) => m.secrets)],
  },
  {
    id: "ship-it",
    title: "Ship it",
    pattern: "Everything at once",
    goal: "The first version of the app meets every attack in one day. No attack may work, no customer may be turned away, and the checks may add at most 5 ms.",
    hint: "Go through what works for the attacker now, one kind at a time. Then look at the customers.",
    win: "That’s a login you can defend in an interview: nothing worth typing into a copy, tokens that are short and checked in full, a log-out that means it, an owner check at every object, and services that don’t trust the network.",
    setup: { ...DEFAULT_CONFIG },
    faults: DEFAULT_FAULTS,
    checks: [zero("No attack works", (m) => m.worked), nobodyRefused, quick],
  },
];

export const CHALLENGES: ReadonlyArray<AuthChallengeDef> = CHALLENGE_SPECS.map(({ id, title, pattern, goal, hint, win }) => ({ id, title, pattern, goal, hint, win }));

/** For tests: a challenge's starting config, faults and locked settings. */
export function challengeSetup(id: string): { config: AuthConfig; faults: Faults; locked: Array<keyof AuthConfig>; passes: (m: AuthMetrics, c: AuthConfig) => boolean } | null {
  const spec = CHALLENGE_SPECS.find((c) => c.id === id);
  if (!spec) return null;
  return {
    config: { ...DEFAULT_CONFIG, ...spec.setup },
    faults: { ...NO_FAULTS, ...spec.faults },
    locked: spec.locked ?? [],
    passes: (m, c) => spec.checks.every((ch) => ch.test(m, c)),
  };
}

/* ------------------------------------------------------------------ the lab */
export class AuthLab {
  private t = 0;
  private cfg: AuthConfig = { ...DEFAULT_CONFIG };
  private faults: Faults = { ...DEFAULT_FAULTS };
  private result: ReturnType<typeof simulate>;
  private selected = 0;
  private events: LabEvent[] = [];
  private flows: LabFlow[] = [];
  private scheduled: Array<{ at: number; flow: LabFlow }> = [];
  private challenge: ChallengeSpec | null = null;
  private done = new Set<string>();
  private wonCurrent = false;
  private version = 0;
  private grouped: { of: unknown; list: Array<Problem<IncidentType, StageId>> } = { of: null, list: [] };

  constructor() {
    this.result = simulate(this.cfg, this.faults);
    this.selected = this.firstClean();
    this.log(`Loaded: a first version, ${REQUESTS} requests with realistic faults.`, "info");
  }

  /* ---------------- shell contract ---------------- */
  update(dt: number): void {
    this.t += dt;
    while (this.scheduled.length && this.scheduled[0].at <= this.t) {
      const s = this.scheduled.shift();
      if (s) this.flows.push(s.flow);
    }
  }
  drainEvents(): LabEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }
  drainFlows(): LabFlow[] {
    const f = this.flows;
    this.flows = [];
    return f;
  }
  structureKey(): string {
    return `${this.version}`;
  }

  snapshot(): AuthSnapshot {
    const { requests, metrics } = this.result;
    const request = requests[this.selected] ?? requests[0];
    const first = request.incidents[0];
    const spec = this.challenge;
    const stageCounts: Partial<Record<StageId, number>> = {};
    for (const q of requests) for (const i of q.incidents) {
      const st = diagnose(i, this.cfg).stage;
      stageCounts[st] = (stageCounts[st] ?? 0) + 1;
    }
    return {
      t: this.t,
      config: { ...this.cfg },
      faults: { ...this.faults },
      metrics,
      incidents: requests.filter((q) => q.incidents.length).map((q) => ({ id: q.id, types: [...new Set(q.incidents.map((i) => i.type))] })),
      problems: this.problems(),
      stageCounts,
      request,
      diagnosis: first ? diagnose(first, this.cfg) : null,
      challenge: spec
        ? {
            id: spec.id,
            title: spec.title,
            pattern: spec.pattern,
            goal: spec.goal,
            hint: spec.hint,
            win: spec.win,
            instant: true,
            won: this.wonCurrent,
            hold: 0,
            failMsg: null,
            checks: spec.checks.map((c) => ({ label: c.label, ok: c.test(metrics, this.cfg) })),
          }
        : null,
      completed: [...this.done],
      locked: spec?.locked ?? [],
    };
  }

  /* ---------------- changes ---------------- */
  configure(patch: Partial<AuthConfig>): string | null {
    const locked = this.challenge?.locked ?? [];
    const blocked = (Object.keys(patch) as Array<keyof AuthConfig>).find((k) => locked.includes(k) && patch[k] !== this.cfg[k]);
    if (blocked) return `This challenge keeps “${blocked}” fixed.`;
    this.cfg = { ...this.cfg, ...patch };
    this.recompute();
    return null;
  }

  setFaults(patch: Partial<Faults>): void {
    this.faults = { ...this.faults, ...patch };
    this.recompute();
  }

  get config(): Readonly<AuthConfig> {
    return this.cfg;
  }

  /** Select a request to inspect; animates its calls across the board. */
  select(id: number): void {
    this.selected = Math.max(0, Math.min(REQUESTS - 1, id));
    this.version++;
    const q = this.result.requests[this.selected];
    let at = this.t;
    for (const s of q.steps.slice(0, 28)) {
      if (s.from === s.to) continue;
      this.scheduled.push({ at, flow: { from: s.from, to: s.to, color: s.kind === "fail" ? "var(--bad)" : s.kind === "fix" ? "var(--ok)" : "var(--accent)" } });
      at += 0.3;
    }
  }

  /** The next different problem, so nobody has to click through hundreds that look the same. */
  nextIncident(): number | null {
    return nextProblem(this.problems(), this.selected);
  }

  /** Grouped once per replay: snapshots are taken many times a second. */
  private problems(): Array<Problem<IncidentType, StageId>> {
    if (this.grouped.of !== this.result) {
      const hits = this.result.requests.flatMap(({ id, incidents: [i] }) => {
        if (!i) return [];
        const d = diagnose(i, this.cfg);
        return [{ id, type: i.type, stage: d.stage, fixable: !!d.key }];
      });
      this.grouped = { of: this.result, list: groupProblems(hits) };
    }
    return this.grouped.list;
  }

  loadPreset(p: "naive" | "safe"): void {
    this.challenge = null;
    this.wonCurrent = false;
    this.cfg = p === "naive" ? { ...DEFAULT_CONFIG } : { ...SAFE };
    this.faults = { ...DEFAULT_FAULTS };
    this.log(p === "naive" ? "Reset to the first version." : "Loaded the version with every protection.", "info");
    this.recompute();
  }

  /* ---------------- challenges ---------------- */
  startChallenge(id: string): void {
    const spec = CHALLENGE_SPECS.find((c) => c.id === id);
    if (!spec) return;
    this.challenge = spec;
    this.wonCurrent = false;
    this.cfg = { ...DEFAULT_CONFIG, ...spec.setup };
    this.faults = { ...NO_FAULTS, ...spec.faults };
    this.log(`Challenge: ${spec.title}`, "info");
    this.recompute();
    const first = this.result.requests.find((q) => q.incidents.length);
    if (first) this.select(first.id);
  }
  restartChallenge(): void {
    if (this.challenge) this.startChallenge(this.challenge.id);
  }
  stopChallenge(): void {
    this.challenge = null;
    this.wonCurrent = false;
    this.version++;
  }

  /* ---------------- internals ---------------- */
  private firstClean(): number {
    return this.result.requests.find((q) => !q.incidents.length && q.kind === "pay")?.id ?? 0;
  }

  private recompute(): void {
    const before = this.result.metrics;
    this.result = simulate(this.cfg, this.faults);
    this.version++;
    const m = this.result.metrics;
    const now = m.requests - m.good;
    const was = before.requests - before.good;
    if (now !== was) this.log(`Re-ran ${REQUESTS} requests: ${now} with incidents (was ${was}).`, now < was ? "ok" : "warn");
    const spec = this.challenge;
    if (spec && !this.wonCurrent && spec.checks.every((c) => c.test(m, this.cfg))) {
      this.wonCurrent = true;
      this.done.add(spec.id);
      this.log(`Challenge complete: ${spec.title}`, "ok");
    }
  }

  private log(msg: string, level: LabEvent["level"]): void {
    this.events.push({ t: this.t, msg, level });
  }
}
