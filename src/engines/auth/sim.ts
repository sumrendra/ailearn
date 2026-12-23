/**
 * Security Lab engine: one day (240 requests) at a payments app, from honest customers and from attackers.
 *
 * Customers log in, look at their balance, pay and add webhooks. Attackers try stolen passwords, copies of the
 * login page, forged tokens, other people's account ids and more. An attack either works or is stopped; an honest
 * request either works or is turned away. Protection that locks customers out has failed too.
 *
 * All luck is drawn once per request ("common random numbers"), so a fix visibly stops specific attacks. The day has
 * far more attacks than a real one, and speeds are round numbers chosen for the lab.
 */

/* ------------------------------------------------------------------ config */
export interface AuthConfig {
  /** How passwords are stored. fast: SHA-256; salted: SHA-256 with a salt each; slow: Argon2id. */
  hash: "fast" | "salted" | "slow";
  /** What stops many tries. ip: per address; lockout: 5 wrong tries lock the account; slow: longer waits for unknown devices. */
  attempts: "none" | "ip" | "lockout" | "slow";
  /** The second factor. */
  factor: "none" | "sms" | "app" | "passkey";
  /** How the phone app gets its tokens. */
  flow: "implicit" | "code" | "secret" | "pkce";
  /** How the login server compares the address it sends the code to. */
  redirect: "prefix" | "exact";
  /** Where the web page keeps its login. bff: tokens stay on a backend, the browser has an HttpOnly cookie. */
  store: "local" | "memory" | "bff";
  /** What protects the cookie against forms on other sites. */
  csrf: "none" | "cors" | "lax" | "token";
  /** decode: nobody checks the signature; header: the token says which algorithm to use; fixed: we do. */
  verify: "decode" | "header" | "fixed";
  /** Check that the token was made for this API. */
  audience: boolean;
  /** How services learn the login server's public keys. */
  keys: "config" | "cached" | "ask" | "overlap";
  /** How long an access token works. */
  life: "day" | "hour" | "short";
  /** What "log out everywhere" ends. ask: every request asks the login server. */
  revoke: "none" | "refresh" | "list" | "ask";
  /** Refresh tokens. once: a new one each time; strict: an old one coming back ends the login; grace: same, but not within 10 s. */
  refresh: "static" | "once" | "strict" | "grace";
  /** Who may see an account. */
  owner: "none" | "uuid" | "scope" | "check";
  /** Only the fields a customer may change are read from the request. */
  fields: boolean;
  /** How a payment is confirmed. code: a code by SMS; bound: a confirmation that shows amount and payee. */
  confirm: "none" | "code" | "bound";
  /** How services recognise each other. */
  inside: "network" | "key" | "mtls";
  /** How a service says which customer it works for. */
  behalf: "header" | "same" | "exchange";
  /** What is checked before we call a customer's webhook address. */
  webhook: "open" | "names" | "resolve" | "proxy";
}

/** Each fault is the share of the day's requests it takes, 0..1. */
export interface Faults {
  /** Tries with leaked passwords, and guesses at one account. */
  stolenPasswords: number;
  /** Customers who type their login into a copy of the page. */
  phishing: number;
  /** Rows of the password table that somebody downloaded. */
  tableLeak: number;
  /** Tries to catch a login on its way back to the app. */
  stolenCodes: number;
  /** Visits to a page with a bad script on it. */
  badScript: number;
  /** Visits to another site with a hidden form. */
  otherSite: number;
  /** Forged tokens, and real ones made for another app. */
  badTokens: number;
  /** Stolen phones, after the customer pressed "log out everywhere". */
  lostPhones: number;
  /** Refresh tokens copied from a phone. */
  stolenRefresh: number;
  /** Two parts of the app that refresh at the same moment. */
  parallel: number;
  /** Customers with a token signed by the key that is new since noon. */
  keyChange: number;
  /** How long the login server doesn't answer checks; 1 = two hours. */
  checkDown: number;
  /** Customers who try other account numbers or add a field. */
  nosy: number;
  /** Calls from a service that somebody broke into. */
  insider: number;
  /** Webhook addresses that point into our own network. */
  badWebhooks: number;
}

export const DEFAULT_CONFIG: AuthConfig = {
  hash: "fast",
  attempts: "none",
  factor: "none",
  flow: "code",
  redirect: "prefix",
  store: "local",
  csrf: "none",
  verify: "header",
  audience: false,
  keys: "config",
  life: "day",
  revoke: "none",
  refresh: "static",
  owner: "none",
  fields: false,
  confirm: "none",
  inside: "network",
  behalf: "header",
  webhook: "open",
};

/** Every protection on. Challenges switch single ones off from here. */
export const SAFE: AuthConfig = {
  hash: "slow",
  attempts: "slow",
  factor: "passkey",
  flow: "pkce",
  redirect: "exact",
  store: "bff",
  csrf: "token",
  verify: "fixed",
  audience: true,
  keys: "overlap",
  life: "short",
  revoke: "list",
  refresh: "grace",
  owner: "check",
  fields: true,
  confirm: "bound",
  inside: "mtls",
  behalf: "exchange",
  webhook: "proxy",
};

export const NO_FAULTS: Faults = {
  stolenPasswords: 0, phishing: 0, tableLeak: 0, stolenCodes: 0, badScript: 0, otherSite: 0, badTokens: 0, lostPhones: 0, stolenRefresh: 0, parallel: 0, keyChange: 0, checkDown: 0, nosy: 0, insider: 0, badWebhooks: 0,
};
export const DEFAULT_FAULTS: Faults = {
  stolenPasswords: 0.06, phishing: 0.04, tableLeak: 0.05, stolenCodes: 0.04, badScript: 0.04, otherSite: 0.04, badTokens: 0.04, lostPhones: 0.04, stolenRefresh: 0.04, parallel: 0.04, keyChange: 0.15, checkDown: 0.2, nosy: 0.05, insider: 0.04, badWebhooks: 0.04,
};

/* ------------------------------------------------------------------ constants */
export const REQUESTS = 240;
const DAY_MIN = 1440;
const NOON = 720;
/** The hard-coded key is changed by hand and deployed this long after noon. */
const DEPLOY_MIN = 150;
const KEY_CACHE_MIN = 60;
const DOWN_AT = 1000;
export const LIFE_MIN: Record<AuthConfig["life"], number> = { day: DAY_MIN, hour: 60, short: 5 };
/** A refresh token that nobody ends works this long. */
export const REFRESH_DAYS = 30;
/** Staying longer than this after a log-out counts as a problem. */
export const STAY_MAX = 5;
/** Milliseconds to ask the login server about one token. */
export const ASK_MS = 25;

/** Guesses a second on one rented graphics card. */
export const GUESSES: Record<AuthConfig["hash"], number> = { fast: 2e10, salted: 2e10, slow: 1000 };
/** Rows in the leaked table. With a salt each, the attacker has to share the day between them. */
export const LEAKED_ROWS = 1000;
/** log10 of the guesses one password can take in a day. Also drives the Explain diagram. */
export function dayOfGuesses(hash: AuthConfig["hash"]): number {
  return Math.log10((GUESSES[hash] * 86_400) / (hash === "fast" ? 1 : LEAKED_ROWS));
}

/* ------------------------------------------------------------------ results */
export type Lane = "customer" | "attacker" | "gateway" | "login" | "wallet" | "ledger" | "outside";
export interface Step {
  /** ms since the request arrived. */
  t: number;
  from: Lane;
  to: Lane;
  label: string;
  kind: "call" | "reply" | "answer" | "fail" | "fix" | "note";
}

export type Kind = "login" | "balance" | "pay" | "webhook" | keyof typeof FAULT_KINDS;
/** Which fault makes which kind of request, in the order they are drawn. */
const FAULT_KINDS = {
  stuffing: "stolenPasswords",
  phish: "phishing",
  crack: "tableLeak",
  code: "stolenCodes",
  script: "badScript",
  form: "otherSite",
  token: "badTokens",
  phone: "lostPhones",
  refresh: "stolenRefresh",
  twice: "parallel",
  nosy: "nosy",
  insider: "insider",
  inward: "badWebhooks",
} as const satisfies Record<string, keyof Faults>;

export type IncidentType = "takeover" | "change" | "data" | "secret" | "stay" | "cracked" | "refused";
export type StageId = "passwords" | "signin" | "flow" | "browser" | "token" | "keys" | "logout" | "refresh" | "access" | "confirm" | "services" | "webhooks";
export type Cause =
  | "stuffing" | "guessing" | "code-guessing" | "locked-out" | "phished" | "fast-hash" | "salted-hash"
  | "code-caught" | "code-sent-away" | "script-storage" | "script-memory" | "script-pays" | "form"
  | "forged" | "other-app" | "old-key" | "check-down" | "access-lives" | "refresh-lives" | "refresh-copied" | "refresh-race"
  | "other-account" | "extra-field" | "any-service" | "any-customer" | "token-reused" | "webhook-inside";
export interface Incident {
  type: IncidentType;
  cause: Cause;
}

export interface Request {
  id: number;
  kind: Kind;
  honest: boolean;
  /** Minutes since midnight. */
  at: number;
  text: string;
  steps: Step[];
  incidents: Incident[];
  /** Milliseconds that our own checks add. */
  checkMs: number;
  /** Minutes a thief could stay after the log-out, for stolen phones and refresh tokens. */
  stayMin: number;
}

export interface AuthMetrics {
  requests: number;
  good: number;
  attacks: number;
  /** Attacks that worked. */
  worked: number;
  honest: number;
  refused: number;
  takeovers: number;
  takeoversPhished: number;
  takeoversCode: number;
  takeoversToken: number;
  changes: number;
  data: number;
  secrets: number;
  cracked: number;
  leaked: number;
  stays: number;
  /** Minutes. */
  longestStay: number;
  /** Milliseconds, 95% of honest requests. */
  checkMs: number;
}

/* ------------------------------------------------------------------ luck */
function luck(id: number, salt: number): number {
  let h = Math.imul(id + 1, 0x9e3779b1) ^ Math.imul(salt + 17, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 13), 0x27d4eb2f);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export const clock = (min: number): string => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(Math.floor(min % 60)).padStart(2, "0")}`;
export const span = (min: number): string => (min >= 2 * DAY_MIN ? `${Math.round(min / DAY_MIN)} days` : min >= 120 ? `${Math.round(min / 60)} hours` : `${Math.round(min)} min`);

export const since = (ms: number): string => (ms < 1000 ? `${ms} ms` : ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms / 60_000)} min`);

const PAYEES = ["the electricity company", "a friend", "the landlord", "a bookshop"];

/* ------------------------------------------------------------------ one request */
function play(id: number, cfg: AuthConfig, f: Faults): Request {
  const l = (salt: number) => luck(id, salt);
  const at = ((id + l(1)) / REQUESTS) * DAY_MIN;
  const kinds = Object.keys(FAULT_KINDS) as Array<keyof typeof FAULT_KINDS>;
  const attack = kinds.find((k, i) => l(20 + i) < f[FAULT_KINDS[k]]);
  const down = at >= DOWN_AT && at < DOWN_AT + f.checkDown * 120;
  const h = l(2);
  // while the token check is down, customers who are logged in are the interesting ones
  const kind: Kind = attack ?? (h < 0.2 && !down ? "login" : h < 0.6 ? "balance" : h < 0.92 ? "pay" : "webhook");
  const q: Request = { id, kind, honest: !attack || attack === "twice", at, text: "", steps: [], incidents: [], checkMs: 0, stayMin: 0 };
  let t = 0;
  const add = (from: Lane, to: Lane, label: string, k: Step["kind"], ms = 5) => {
    q.steps.push({ t, from, to, label, kind: k });
    t += ms;
  };
  const bad = (type: IncidentType, cause: Cause) => q.incidents.push({ type, cause });
  const u = l(3);

  switch (kind) {
    case "stuffing": {
      const guess = u < 0.5;
      const oneAddress = l(4) < 0.4;
      q.text = guess ? "4,000 common passwords, all at one account" : "A password that leaked from a shop, tried here";
      add("attacker", "login", guess ? "try after try at the same account" : "the right e-mail and the right password, first try", "call", 200);
      if (cfg.attempts === "ip" && oneAddress) {
        add("login", "attacker", "429: too many tries from this address", "fix");
        break;
      }
      if (cfg.attempts === "ip") add("login", "login", "every try comes from another address", "note");
      if (!guess) {
        if (cfg.factor === "none") {
          if (cfg.attempts === "lockout" || cfg.attempts === "slow") add("login", "login", "first try, so nothing looks wrong", "note");
          add("login", "attacker", "welcome back: one password was enough", "fail");
          bad("takeover", "stuffing");
        } else add("login", "attacker", cfg.factor === "passkey" ? "a password alone doesn’t log in: passkey needed" : "password is right, now the code, please", "fix");
        break;
      }
      if (cfg.factor === "passkey") {
        add("login", "attacker", "there is nothing to guess: passkey needed", "fix");
        break;
      }
      if (cfg.attempts === "lockout") {
        add("login", "attacker", "locked after 5 wrong tries", "fix", 60_000);
        add("customer", "login", "the owner logs in, with the right password", "call", 100);
        add("login", "customer", "“Your account is locked. Please call us.”", "fail");
        bad("refused", "locked-out");
      } else if (cfg.attempts === "slow") {
        add("login", "attacker", "unknown device: wait 1 s, 2 s, 4 s … 15 min", "fix", 60_000);
        add("customer", "login", "the owner’s phone is known, so it gets in at once", "answer");
      } else if (cfg.factor === "none") {
        add("login", "attacker", "try 2,317 was right", "fail");
        bad("takeover", "guessing");
      } else {
        add("login", "attacker", "password found, now a 6-digit code", "note", 60_000);
        add("attacker", "login", "all codes, one after another", "call", 100);
        add("login", "attacker", "one of a million was right: welcome", "fail");
        bad("takeover", "code-guessing");
      }
      break;
    }
    case "phish": {
      q.text = "“Your account is blocked, log in here”";
      add("attacker", "customer", "a message with a link to a perfect copy", "call", 1000);
      if (cfg.factor === "passkey") {
        add("customer", "attacker", "no passkey for this address: the browser offers nothing", "fix");
        break;
      }
      add("customer", "attacker", "types e-mail and password into the copy", "note", 300);
      add("attacker", "login", "types the same into the real page", "call", 300);
      if (cfg.factor !== "none") {
        add("login", "attacker", "now the code, please", "reply", 300);
        add("customer", "attacker", cfg.factor === "sms" ? "types the code from the SMS into the copy" : "types the code from the app into the copy", "note", 300);
        add("attacker", "login", "types the code, 4 seconds later", "call", 200);
      }
      add("login", "attacker", "welcome back", "fail");
      bad("takeover", "phished");
      break;
    }
    case "crack": {
      // passwords that are on lists of leaked ones were refused at sign-up, so the easiest take 300,000 guesses
      const need = 5.5 + u * 9.5;
      const has = dayOfGuesses(cfg.hash);
      q.text = `Row ${1 + Math.floor(l(5) * LEAKED_ROWS)} of the stolen password table`;
      add("attacker", "attacker", `this password takes about 10^${need.toFixed(0)} guesses`, "note", 1000);
      add("attacker", "attacker", cfg.hash === "fast" ? "one guess tests all 1,000 rows at once" : cfg.hash === "salted" ? "each row has its own salt: 1,000 times the work" : "each guess needs 19 MB of memory: 1,000 a second", "note", 1000);
      if (need < has) {
        add("attacker", "attacker", "found before the day is over", "fail");
        bad("cracked", cfg.hash === "fast" ? "fast-hash" : "salted-hash");
      } else add("attacker", "attacker", `a day is enough for 10^${has.toFixed(0)}: not found`, "fix");
      break;
    }
    case "code": {
      const link = u < 0.5;
      const token = cfg.flow === "implicit";
      const what = token ? "the access token" : "the code";
      if (link) {
        q.text = "A login link that ends at the attacker’s address";
        add("attacker", "customer", "our real login page, with a changed return address", "call", 1000);
        add("customer", "login", "logs in, everything looks right", "call", 100);
        if (cfg.redirect === "exact") {
          add("login", "customer", "this return address isn’t registered: stop", "fix");
          break;
        }
        add("login", "attacker", `pay.example.evil.com looks right: here is ${what}`, "note");
        if (!token) add("attacker", "login", "swaps the code for tokens, it started this login itself", "call", 100);
        add("login", "attacker", "tokens of a real customer", "fail");
        bad("takeover", "code-sent-away");
        break;
      }
      q.text = "Another app on the phone listens to the same link";
      add("customer", "login", "logs in from our app", "call", 100);
      add("login", "attacker", `the phone hands ${what} to the wrong app`, "note", 100);
      if (!token) {
        add("attacker", "login", cfg.flow === "secret" ? "the code, and the secret it found inside our app" : "the code, please give me the tokens", "call", 100);
        if (cfg.flow === "pkce") {
          add("login", "attacker", "where is the secret this login started with? no tokens", "fix");
          break;
        }
      }
      add("login", "attacker", "tokens of a real customer", "fail");
      bad("takeover", "code-caught");
      break;
    }
    case "script": {
      q.text = "A bad script in a chat widget on our page";
      add("attacker", "customer", "its script runs inside our own page", "call", 10);
      if (cfg.store !== "bff") {
        if (cfg.store === "local") add("customer", "attacker", "localStorage.token, sent away", "fail");
        else {
          add("customer", "login", "a silent new login, started by the script", "note", 100);
          add("login", "attacker", "its very own tokens", "fail");
        }
        bad("takeover", cfg.store === "local" ? "script-storage" : "script-memory");
        break;
      }
      add("customer", "customer", "no token to find: the cookie is HttpOnly", "fix");
      add("customer", "gateway", "so the script pays from here: $900 to itself", "call", 20);
      if (cfg.confirm === "bound") {
        add("wallet", "customer", "“Pay $900 to R. Smith?” The customer says no", "fix");
        break;
      }
      if (cfg.confirm === "code") {
        add("wallet", "customer", "“Your code is 482913”, for a payment of $12", "note", 5000);
        add("customer", "gateway", "the code is right, the amount was swapped", "note");
      }
      add("gateway", "ledger", "$900 leave the account", "fail");
      bad("change", "script-pays");
      break;
    }
    case "form": {
      q.text = "A hidden form on a page about free phones";
      add("attacker", "customer", "the page sends a form to our API", "call", 10);
      if (cfg.store !== "bff") {
        add("customer", "gateway", "no cookie, no token: 401", "fix");
        break;
      }
      const sister = u < 0.35;
      if (cfg.csrf === "lax" && !sister) {
        add("customer", "gateway", "SameSite=Lax: the browser leaves the cookie out", "fix");
        break;
      }
      if (cfg.csrf === "lax") add("customer", "customer", "the form sits on old.pay.example: the same site", "note");
      add("customer", "gateway", "change my e-mail, and the browser adds the cookie", "call", 20);
      if (cfg.csrf === "token") {
        add("gateway", "customer", "403: our own page sends a header, this didn’t", "fix");
        break;
      }
      if (cfg.csrf === "cors") add("gateway", "customer", "CORS hides the answer. The e-mail is changed already", "note");
      add("gateway", "wallet", "the account now has the attacker’s e-mail", "fail");
      bad("change", "form");
      break;
    }
    case "token": {
      const forged = u < 0.55;
      if (forged) {
        const none = l(4) < 0.4;
        q.text = "A token that nobody issued";
        add("attacker", "gateway", none ? "role: admin, alg: none, no signature" : "role: admin, signed with our public key as the password", "call", 5);
        if (cfg.verify === "fixed") {
          add("gateway", "attacker", "401: we only accept RS256", "fix");
          break;
        }
        add("gateway", "gateway", cfg.verify === "decode" ? "reads the token, never checks the signature" : none ? "the token says “none”, so nothing is checked" : "the token says HS256, so the public key fits", "note");
        add("gateway", "wallet", "an admin asks for a list of all customers", "fail");
        bad("takeover", "forged");
      } else {
        q.text = "A real token, made for a partner’s app";
        add("attacker", "gateway", "signed by our login server, for “rewards-app”", "call", 5);
        if (cfg.audience) {
          add("gateway", "attacker", "401: aud is rewards-app, not wallet-api", "fix");
          break;
        }
        add("gateway", "wallet", "signature fine, not expired: come in", "fail");
        bad("takeover", "other-app");
      }
      break;
    }
    case "phone": {
      q.text = "A stolen phone, after “log out everywhere”";
      add("customer", "login", "log out everywhere, my phone is gone", "call", 1000);
      const left = LIFE_MIN[cfg.life] * (0.35 + 0.65 * u);
      if (cfg.revoke === "ask" || cfg.revoke === "list") {
        if (cfg.revoke === "list") add("login", "gateway", "this login has ended: put it on the list", "fix", 100);
        add("attacker", "gateway", "opens the app on the stolen phone", "call", 20);
        add("gateway", "attacker", cfg.revoke === "list" ? "401: this login is on the list" : "401: the login server says it has ended", "fix");
        break;
      }
      q.stayMin = cfg.revoke === "none" ? REFRESH_DAYS * DAY_MIN : left;
      add("attacker", "gateway", "opens the app on the stolen phone", "call", 20);
      if (q.stayMin <= STAY_MAX) {
        add("gateway", "attacker", `the last token works for ${span(left)} more`, "note", 1000);
        add("login", "attacker", "no new token: this login has ended", "fix");
        break;
      }
      add("gateway", "attacker", `the token is valid for ${span(left)} more`, "fail", 1000);
      if (cfg.revoke === "none") add("login", "attacker", "and here is a new one, for the next 30 days", "fail");
      bad("stay", cfg.revoke === "none" ? "refresh-lives" : "access-lives");
      break;
    }
    case "refresh": {
      q.text = "A refresh token, copied from a phone’s backup";
      if (cfg.refresh === "static") {
        q.stayMin = REFRESH_DAYS * DAY_MIN;
        add("attacker", "login", "a new access token, please", "call", 100);
        add("login", "attacker", "here you are. And again tomorrow, for 30 days", "fail");
        bad("stay", "refresh-copied");
        break;
      }
      const thiefFirst = u < 0.6;
      const life = LIFE_MIN[cfg.life];
      if (!thiefFirst) {
        add("customer", "login", "refreshes: the old token is used up", "call", 60_000);
        add("attacker", "login", "the copied token, now an old one", "call", 100);
        add("login", "attacker", cfg.refresh === "once" ? "no: used already" : "no: used already, so this login ends for everybody", "fix");
        break;
      }
      add("attacker", "login", "the thief is first, and gets the next token", "call", 60_000);
      add("customer", "login", "the customer’s app comes with the old one", "call", 100);
      if (cfg.refresh === "once") {
        q.stayMin = REFRESH_DAYS * DAY_MIN;
        add("login", "customer", "no: used already, please log in again", "note");
        add("login", "attacker", "the thief’s token is the good one now", "fail");
        bad("stay", "refresh-copied");
        break;
      }
      add("login", "login", "used twice: one of the two is a thief, end this login", "fix");
      q.stayMin = life;
      if (life > STAY_MAX) {
        add("gateway", "attacker", `the thief’s access token still works for ${span(life)}`, "fail");
        bad("stay", "access-lives");
      } else add("gateway", "attacker", `out in ${life} min, when the access token runs out`, "fix");
      break;
    }
    case "twice": {
      q.text = "The app opens, and two screens refresh at once";
      add("customer", "login", "screen 1: a new token, please", "call", 40);
      add("customer", "login", "screen 2: the same refresh token", "call", 60);
      if (cfg.refresh === "static" || cfg.refresh === "grace") {
        add("login", "customer", cfg.refresh === "grace" ? "40 ms apart: the same phone, both get a token" : "both get a token", "answer");
        break;
      }
      add("login", "customer", cfg.refresh === "strict" ? "used twice: looks like a thief, so you’re logged out" : "used already: please log in again", "fail");
      bad("refused", "refresh-race");
      break;
    }
    case "nosy": {
      if (u < 0.65) {
        q.text = "GET /accounts/1002, by the owner of 1001";
        add("attacker", "gateway", "a valid login, and somebody else’s account id", "call", 5);
        if (cfg.owner === "uuid" && l(4) < 0.6) {
          add("wallet", "attacker", "404: the ids can’t be guessed", "fix");
          break;
        }
        if (cfg.owner === "check") {
          add("gateway", "wallet", "account 1002 for customer 1001", "call", 5);
          add("wallet", "attacker", "404: no such account for this customer", "fix");
          break;
        }
        add("gateway", "wallet", cfg.owner === "scope" ? "scope accounts:read is there: fine" : "logged in: fine", "note");
        add("wallet", "attacker", cfg.owner === "uuid" ? "the id was in a shared receipt: here’s the account" : "balance and payments of a stranger", "fail");
        bad("data", "other-account");
      } else {
        q.text = "PATCH /me with one field more than the form has";
        add("attacker", "gateway", "{ name: “Ann”, dailyLimit: 999999 }", "call", 5);
        if (cfg.fields) {
          add("wallet", "attacker", "name is saved, dailyLimit isn’t a field you can send", "fix");
          break;
        }
        add("gateway", "wallet", "every field goes straight into the entity", "note");
        add("wallet", "attacker", "saved: your daily limit is 999,999", "fail");
        bad("change", "extra-field");
      }
      break;
    }
    case "insider": {
      if (u < 0.5) {
        q.text = "The report service, now run by an attacker";
        add("attacker", "ledger", "give me all entries of last night", "call", 5);
        if (cfg.inside === "mtls") {
          add("ledger", "attacker", "this certificate says “reports”: not on my list", "fix");
          break;
        }
        add("ledger", "attacker", cfg.inside === "key" ? "the shared key is right: here you are" : "you’re inside the network: here you are", "fail");
        bad("data", "any-service");
      } else {
        q.text = "The support tool, now run by an attacker";
        add("attacker", "ledger", cfg.behalf === "header" ? "X-Customer: 1002, says the support tool" : cfg.behalf === "same" ? "a customer’s own token, seen passing by" : "I work for customer 1002, no token", "call", 5);
        if (cfg.behalf === "exchange") {
          add("ledger", "attacker", "401: no token for this customer and this caller", "fix");
          break;
        }
        if (cfg.behalf === "same") add("attacker", "wallet", "and the same token works everywhere else too", "note");
        add("ledger", "attacker", "the entries of customer 1002", "fail");
        bad("data", cfg.behalf === "same" ? "token-reused" : "any-customer");
      }
      break;
    }
    case "inward": {
      const way = u < 0.4 ? "address" : u < 0.7 ? "name" : "redirect";
      q.text = way === "address" ? "Webhook: http://169.254.169.254/" : way === "name" ? "Webhook: https://hook.evil.example" : "Webhook: https://evil.example/moved";
      add("attacker", "gateway", "please call this address after each payment", "call", 5);
      const seen = cfg.webhook === "proxy" || (cfg.webhook === "names" && way === "address") || (cfg.webhook === "resolve" && way !== "redirect");
      if (seen) {
        add("gateway", "attacker", way === "redirect" ? "we don’t follow redirects" : cfg.webhook === "names" ? "this address is on the block list" : "this leads into our own network: refused", "fix");
        break;
      }
      if (way !== "address" && cfg.webhook !== "open") add("gateway", "outside", way === "name" ? "the name looks harmless" : "the first address is fine", "note", 20);
      if (way === "redirect") add("outside", "gateway", "302: go to 169.254.169.254", "reply", 20);
      add("gateway", "gateway", "our own server reads our cloud’s keys", "note");
      add("gateway", "attacker", "the reply, in the delivery log", "fail");
      bad("secret", "webhook-inside");
      break;
    }
    default: {
      q.text = kind === "login" ? "Log in" : kind === "balance" ? "Show my balance" : kind === "pay" ? `Pay $${10 + Math.floor(u * 90)} to ${PAYEES[Math.floor(l(4) * 4)]}` : "Add a webhook for my shop";
      if (kind === "login") {
        add("customer", "login", cfg.factor === "passkey" ? "touches the sensor: signed with the passkey" : cfg.factor === "none" ? "e-mail and password" : `password, then the code from the ${cfg.factor === "sms" ? "SMS" : "app"}`, "call", 60);
        add("login", "customer", cfg.store === "bff" ? "logged in: a cookie for the browser" : "logged in: here are your tokens", "answer");
        break;
      }
      add("customer", "gateway", cfg.store === "bff" ? "request with the session cookie" : "request with the access token", "call", 5);
      let ms = 1;
      const asks = cfg.keys === "ask" || cfg.revoke === "ask";
      if (asks) {
        if (down) {
          add("gateway", "login", "is this token still good?", "call", 2000);
          add("login", "gateway", "no answer", "fail");
          add("gateway", "customer", "“Please try again later”", "fail");
          bad("refused", "check-down");
          q.checkMs = 2000;
          break;
        }
        const wait = (cfg.keys === "ask" ? ASK_MS : 0) + (cfg.revoke === "ask" ? ASK_MS : 0);
        add("gateway", "login", cfg.revoke === "ask" ? "is this token still good?" : "which keys are valid now?", "call", wait);
        ms += wait * (0.8 + 0.4 * l(6));
      }
      if (cfg.revoke === "list") ms += 1;
      if (cfg.behalf === "exchange") ms += 1;
      q.checkMs = ms;
      const newKey = at >= NOON && l(7) < f.keyChange;
      const late = cfg.keys === "config" ? at < NOON + DEPLOY_MIN : cfg.keys === "cached" ? at < NOON + KEY_CACHE_MIN : false;
      if (newKey && late) {
        add("gateway", "gateway", cfg.keys === "config" ? "signed with a key that isn’t in my settings" : "signed with a key I don’t have yet", "note");
        add("gateway", "customer", "401: please log in again (and again)", "fail");
        bad("refused", "old-key");
        break;
      }
      if (newKey && cfg.keys === "overlap") add("gateway", "gateway", "signed with the new key, which I’ve had since yesterday", "note");
      add("gateway", "wallet", "token checked: signature, issuer, time", "call", 5);
      if (kind === "webhook") {
        add("wallet", "outside", "a test call to the shop’s address", "call", 60);
        add("wallet", "customer", "webhook saved", "answer");
        break;
      }
      if (kind === "pay" && cfg.confirm !== "none") add("wallet", "customer", cfg.confirm === "bound" ? "shows amount and payee, the customer agrees" : "sends a code, the customer types it", "note", 2000);
      add("wallet", "ledger", kind === "pay" ? "book the payment" : "read the entries", "call", 10);
      add("wallet", "customer", kind === "pay" ? "paid" : "the balance", "answer");
    }
  }
  return q;
}

/* ------------------------------------------------------------------ the day */
export function simulate(cfg: AuthConfig, f: Faults): { requests: Request[]; metrics: AuthMetrics } {
  const requests = Array.from({ length: REQUESTS }, (_, id) => play(id, cfg, f));
  const has = (test: (i: Incident) => boolean) => requests.filter((q) => q.incidents.some(test)).length;
  const honest = requests.filter((q) => q.honest);
  const waits = honest.map((q) => q.checkMs).sort((a, b) => a - b);
  const take = (...causes: Cause[]) => has((i) => i.type === "takeover" && causes.includes(i.cause));
  return {
    requests,
    metrics: {
      requests: REQUESTS,
      good: requests.filter((q) => !q.incidents.length).length,
      attacks: REQUESTS - honest.length,
      worked: has((i) => i.type !== "refused"),
      honest: honest.length,
      refused: has((i) => i.type === "refused"),
      takeovers: has((i) => i.type === "takeover"),
      takeoversPhished: take("phished"),
      takeoversCode: take("code-caught", "code-sent-away"),
      takeoversToken: take("forged", "other-app"),
      changes: has((i) => i.type === "change"),
      data: has((i) => i.type === "data"),
      secrets: has((i) => i.type === "secret"),
      cracked: has((i) => i.type === "cracked"),
      leaked: requests.filter((q) => q.kind === "crack").length,
      stays: has((i) => i.type === "stay"),
      longestStay: Math.max(0, ...requests.map((q) => q.stayMin)),
      checkMs: waits[Math.floor(waits.length * 0.95)] ?? 0,
    },
  };
}

/* ------------------------------------------------------------------ diagnosis */
export interface Diagnosis {
  stage: StageId;
  problem: string;
  fix: string;
  key?: keyof AuthConfig;
}

export function diagnose(i: Incident, c: AuthConfig): Diagnosis {
  const slower = { fix: "Slow down each account for devices it doesn’t know. The owner’s own phone still gets in at once.", key: "attempts" } as const;
  switch (i.cause) {
    case "stuffing":
      return { stage: "signin", problem: "The customer used the same password in a shop that was hacked. The attacker had it right on the first try.", fix: "Ask for a second factor. A password that somebody else knows is then not enough.", key: "factor" };
    case "guessing":
      return { stage: "signin", problem: c.attempts === "ip" ? "The guesses came from thousands of addresses, so no single one looked busy." : "Nobody counted. The attacker tried thousands of passwords at one account.", ...slower };
    case "code-guessing":
      return { stage: "signin", problem: "A 6-digit code has a million values, and the attacker was allowed to try them all.", ...slower };
    case "locked-out":
      return { stage: "signin", problem: "Five wrong tries lock the account. The attacker made them, and the owner is locked out.", ...slower };
    case "phished":
      return { stage: "signin", problem: c.factor === "none" ? "The customer typed the password into a copy of your page. The copy used it on the real one." : "The customer typed the code into a copy of your page. The copy passed it on within seconds, while it was still good.", fix: "Use passkeys. The browser ties them to your address, so a copy gets nothing.", key: "factor" };
    case "fast-hash":
      return { stage: "passwords", problem: "SHA-256 is made to be fast: 20 billion guesses a second on one graphics card, and each guess tests every row.", fix: "Use a slow hash that needs memory, such as Argon2id, with a salt for each password.", key: "hash" };
    case "salted-hash":
      return { stage: "passwords", problem: "The salt makes the attacker work on each row alone. Each guess is still far too cheap.", fix: "Use a slow hash that needs memory, such as Argon2id.", key: "hash" };
    case "code-caught":
      return { stage: "flow", problem: c.flow === "implicit" ? "The token itself travelled in the link, and another app on the phone caught it." : c.flow === "secret" ? "The secret was inside the app, so everybody who downloads the app has it." : "Another app on the phone caught the code, and whoever has the code gets the tokens.", fix: "Use PKCE: the app makes a new secret for each login, and only the app that started the login can finish it.", key: "flow" };
    case "code-sent-away":
      return { stage: "flow", problem: "The login server only compared the start of the return address, so pay.example.evil.com was fine.", fix: "Compare the whole address with the registered one, character by character.", key: "redirect" };
    case "script-storage":
      return { stage: "browser", problem: "Everything in localStorage can be read by every script on the page, also by a bad one.", fix: "Keep tokens on a backend for the frontend. The browser only gets an HttpOnly cookie.", key: "store" };
    case "script-memory":
      return { stage: "browser", problem: "The token was only in memory. The script didn’t look for it, it quietly started a login of its own.", fix: "Keep tokens on a backend for the frontend. The browser only gets an HttpOnly cookie.", key: "store" };
    case "script-pays":
      return { stage: "confirm", problem: c.confirm === "code" ? "The SMS said only “your code is 482913”. The customer confirmed one payment, and the script sent another." : "The script had no token, so it used the customer’s own browser to pay.", fix: "Let the customer confirm this amount to this payee, on a screen the page can’t change.", key: "confirm" };
    case "form":
      return { stage: "browser", problem: c.csrf === "cors" ? "CORS decides who may read the answer. The form was sent, and the e-mail was changed." : c.csrf === "lax" ? "The form was on a forgotten subdomain of yours. For SameSite that is the same site." : "The browser adds your cookie to every request for your site, also when another site sends it.", fix: "Ask for a header or a token that only your own page can send.", key: "csrf" };
    case "forged":
      return { stage: "token", problem: c.verify === "decode" ? "The service read the token and never checked the signature. Anybody can write one." : "The token itself said how to check it, and the attacker wrote the token.", fix: "Decide in your code which algorithm is allowed, and refuse everything else.", key: "verify" };
    case "other-app":
      return { stage: "token", problem: "The token was real, but it was made for another app. Nobody looked at who it was for.", fix: "Check aud: is this token meant for this API?", key: "audience" };
    case "old-key":
      return { stage: "keys", problem: c.keys === "config" ? "At noon the login server began to sign with a new key. The old one is written into your services’ settings." : "At noon the login server began to sign with a new key. Your services look for new keys once an hour.", fix: "Publish the new key a day before it’s used, and fetch the keys again when a token names one you don’t know.", key: "keys" };
    case "check-down":
      return { stage: c.keys === "ask" ? "keys" : "logout", problem: "Every request asks the login server first. It didn’t answer, so nobody could do anything.", fix: c.keys === "ask" ? "Keep the keys in memory. They change a few times a year." : "Keep short tokens that a service can check alone, and a small list of ended logins at the gateway.", key: c.keys === "ask" ? "keys" : "revoke" };
    case "access-lives":
      return { stage: "logout", problem: `The refresh token has ended. The access token hasn’t: nobody asks, and it says “valid for ${c.life === "day" ? "24 hours" : "an hour"}”.`, fix: "Let access tokens live for 5 minutes. After that the app needs a new one, and there you can say no.", key: "life" };
    case "refresh-lives":
      return { stage: "logout", problem: "“Log out” deleted the tokens on the customer’s own screen. The phone still has its refresh token, and gets new access tokens.", fix: "End the login on the server: no new tokens for it, and put it on a list at the gateway.", key: "revoke" };
    case "refresh-copied":
      return { stage: "refresh", problem: c.refresh === "static" ? "The same refresh token works for 30 days, for everybody who has a copy." : "The thief used the token first. The server noticed that it was used twice, and did nothing about it.", fix: "Give out a new refresh token each time. When an old one comes back, end the whole login.", key: "refresh" };
    case "refresh-race":
      return { stage: "refresh", problem: "Nobody stole anything. Two screens of the app sent the same refresh token within 40 ms.", fix: "Accept the old token again for a few seconds, or refresh in one place only.", key: "refresh" };
    case "other-account":
      return { stage: "access", problem: c.owner === "uuid" ? "Ids that can’t be guessed still turn up in links, receipts and logs." : c.owner === "scope" ? "The scope says “may read accounts”. It doesn’t say whose." : "The API checked that somebody is logged in. It didn’t check whose account this is.", fix: "Look for the account together with its owner: WHERE id = ? AND owner = ?", key: "owner" };
    case "extra-field":
      return { stage: "access", problem: "The request was copied into the database object as it came, with a field that the form never shows.", fix: "List the fields that a customer may change, and ignore the rest.", key: "fields" };
    case "any-service":
      return { stage: "services", problem: c.inside === "key" ? "All services share one key. The attacker is inside one of them, so the attacker has it too." : "The ledger answers everybody inside the network. The attacker is inside.", fix: "Use mutual TLS: each service has its own certificate, and the ledger has a list of who may call.", key: "inside" };
    case "any-customer":
      return { stage: "services", problem: "The ledger believes the header X-Customer. Every service that may call it can write any number there.", fix: "Swap the customer’s token for one that names this customer, this caller and this service.", key: "behalf" };
    case "token-reused":
      return { stage: "services", problem: "Each service passes the customer’s token on. The one that was broken into can use it everywhere.", fix: "Swap it for a token that only works at the next service.", key: "behalf" };
    case "webhook-inside":
      return { stage: "webhooks", problem: c.webhook === "open" ? "Your own server called the address, and from inside your network that address holds your cloud’s keys." : c.webhook === "names" ? "The name wasn’t on the block list. It just points to an address in your own network." : "The first address was fine. It answered with a redirect into your own network.", fix: "Look up the name, check the address, connect to exactly that one, and follow no redirects. Do it from a part of the network that reaches nothing inside.", key: "webhook" };
  }
}
