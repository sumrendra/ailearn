/** The Security Lab challenges as questions with a few moves. The notes were read off the simulation. */
import { replayTopic, strip, type CaseSpec, type Move } from "../cases/cases.ts";
import { CHALLENGES, AuthLab, type AuthSnapshot } from "./lab.ts";
import { since, span, type AuthConfig, type Lane } from "./sim.ts";

const MOVES: Record<string, Move<AuthConfig>> = {
  ip: { label: "Limit the tries from each address", patch: { attempts: "ip" }, on: "login", chip: "limit per address" },
  lockout: { label: "Lock an account after 5 wrong tries", patch: { attempts: "lockout" }, on: "login", chip: "locks after 5 tries" },
  slow: { label: "Make each try slower, for devices the account doesn’t know", patch: { attempts: "slow" }, on: "login", chip: "slower each time" },
  sms: { label: "Ask for a code by SMS as well", patch: { factor: "sms" }, on: "login", chip: "password + SMS code" },
  totp: { label: "Use codes from an app instead of SMS", patch: { factor: "app" }, on: "login", chip: "password + app code" },
  passkey: { label: "Log in with a passkey", patch: { factor: "passkey" }, on: "login", chip: "passkeys" },
  salted: { label: "Add a random salt to each password", patch: { hash: "salted" }, on: "table", chip: "SHA-256 + salt" },
  argon: { label: "Use a slow hash that needs memory (Argon2id)", patch: { hash: "slow" }, on: "table", chip: "Argon2id" },
  secret: { label: "Put a client secret into the app", patch: { flow: "secret" }, on: "customer", chip: "secret in the app" },
  implicit: { label: "Skip the code and send the token right away", patch: { flow: "implicit" }, on: "login", chip: "sends the token" },
  pkce: { label: "Let the app prove that it started this login (PKCE)", patch: { flow: "pkce" }, on: "customer", chip: "PKCE" },
  exact: { label: "Compare the whole return address", patch: { redirect: "exact" }, on: "login", chip: "exact address" },
  memory: { label: "Keep the token in memory instead of localStorage", patch: { store: "memory" }, on: "customer", chip: "token in memory" },
  bff: { label: "Keep tokens on a backend, give the browser a cookie", patch: { store: "bff" }, on: "gateway", chip: "holds the tokens" },
  code: { label: "Confirm payments with a code by SMS", patch: { confirm: "code" }, on: "wallet", chip: "code by SMS" },
  bound: { label: "Confirm on the phone, showing amount and payee", patch: { confirm: "bound" }, on: "wallet", chip: "shows amount and payee" },
  cors: { label: "Allow only our own site in CORS", patch: { csrf: "cors" }, on: "gateway", chip: "CORS: our site only" },
  lax: { label: "Set the cookie to SameSite=Lax", patch: { csrf: "lax" }, on: "customer", chip: "SameSite=Lax" },
  token: { label: "Ask for a header that only our own page can send", patch: { csrf: "token" }, on: "gateway", chip: "asks for our header" },
  fixed: { label: "Accept one algorithm, chosen in our code", patch: { verify: "fixed" }, on: "gateway", chip: "RS256 only" },
  aud: { label: "Check who the token was made for", patch: { audience: true }, on: "gateway", chip: "checks aud" },
  hour: { label: "Let access tokens live for an hour", patch: { life: "hour" }, on: "login", chip: "1-hour tokens" },
  short: { label: "Let access tokens live for 5 minutes", patch: { life: "short" }, on: "login", chip: "5-minute tokens" },
  end: { label: "End the login on the server: no new tokens", patch: { revoke: "refresh" }, on: "login", chip: "ends the login" },
  ask: { label: "Ask the login server about each request", patch: { revoke: "ask" }, on: "gateway", chip: "asks every time" },
  list: { label: "Keep a list of ended logins at the gateway", patch: { revoke: "list" }, on: "gateway", chip: "list of ended logins" },
  once: { label: "Use each refresh token only once", patch: { refresh: "once" }, on: "login", chip: "a new one each time" },
  strict: { label: "When an old one comes back, end the login at once", patch: { refresh: "strict" }, on: "login", chip: "ends it on reuse" },
  grace: { label: "The same, but allow a repeat within 10 seconds", patch: { refresh: "grace" }, on: "login", chip: "ends it on reuse, after 10 s" },
  cached: { label: "Load the keys from the login server once an hour", patch: { keys: "cached" }, on: "gateway", chip: "keys once an hour" },
  askKeys: { label: "Load the keys for every request", patch: { keys: "ask" }, on: "gateway", chip: "keys every time" },
  overlap: { label: "Publish the new key a day earlier, and look again when a key is unknown", patch: { keys: "overlap" }, on: "login", chip: "publishes first" },
  uuid: { label: "Use long random ids instead of 1001, 1002", patch: { owner: "uuid" }, on: "wallet", chip: "random ids" },
  scope: { label: "Require the scope accounts:read", patch: { owner: "scope" }, on: "gateway", chip: "checks the scope" },
  owner: { label: "Look for the account together with its owner", patch: { owner: "check" }, on: "wallet", chip: "checks the owner" },
  fields: { label: "Read only the fields a customer may change", patch: { fields: true }, on: "wallet", chip: "known fields only" },
  key: { label: "Give all services one secret key", patch: { inside: "key" }, on: "ledger", chip: "one shared key" },
  mtls: { label: "Give each service its own certificate (mutual TLS)", patch: { inside: "mtls" }, on: "ledger", chip: "mutual TLS" },
  same: { label: "Pass the customer’s token on to the ledger", patch: { behalf: "same" }, on: "ledger", chip: "customer’s token" },
  exchange: { label: "Swap it for a token for this customer, caller and target", patch: { behalf: "exchange" }, on: "ledger", chip: "token for this call" },
  names: { label: "Block known bad addresses", patch: { webhook: "names" }, on: "gateway", chip: "block list" },
  resolve: { label: "Look the name up and check where it leads", patch: { webhook: "resolve" }, on: "gateway", chip: "checks the IP" },
  proxy: { label: "Check the IP, connect to exactly that one, follow no redirects", patch: { webhook: "proxy" }, on: "gateway", chip: "checked IP, no redirects" },
};

const SPECS: Record<string, CaseSpec> = {
  "stolen-passwords": {
    map: "customer, attacker > login",
    hurt: { login: "a password is enough, try as often as you like" },
    moves: [["ip", "It stops the lazy ones. The others send every try from a different address."], ["lockout", "Guessing stops, and 33 owners can’t log in any more. Stolen passwords still work: they are right the first time."], "sms", "slow"],
  },
  phishing: {
    map: "customer > attacker > login",
    hurt: { customer: "types the code into the copy", attacker: "a perfect copy of the page" },
    moves: [["totp", "The customer types that code into the copy too. It’s good for 30 seconds, and the copy needs four."], ["lockout", "The attacker needs one try, with the right password and the right code."], "passkey"],
  },
  "leaked-table": {
    map: "attacker > table",
    hurt: { table: "SHA-256, 1,000 rows leaked" },
    moves: [["salted", "A thousand times more work, and 38 of 55 are still found within the day. One guess is still too cheap."], ["lockout", "The attacker has the table at home. Nobody there counts wrong tries."], "argon"],
  },
  "stolen-code": {
    map: "customer > login > attacker",
    hurt: { login: "sends the code to any similar address", attacker: "swaps the code for tokens" },
    moves: [["secret", "Everybody can download the app and look inside. The attacker sends the same secret."], ["implicit", "Now the link carries the token itself. The attacker doesn’t even have to swap anything."], "pkce", "exact"],
  },
  "bad-script": {
    map: "attacker > customer > gateway > wallet",
    hurt: { customer: "token in localStorage", wallet: "pays without asking" },
    moves: [["memory", "The script doesn’t look for the token. It starts a silent login and gets tokens of its own."], ["code", "The customer confirms a small payment, and the script swaps the amount. And the token is still there to steal."], "bff", "bound"],
  },
  "other-site": {
    map: "attacker > customer > gateway > wallet",
    hurt: { attacker: "a page with a hidden form", gateway: "the cookie is enough" },
    moves: [["cors", "CORS hides the answer from the other page. The e-mail is changed before that."], ["lax", "Most forms fail now. 14 come from a forgotten subdomain of yours, and that counts as the same site."], "token"],
  },
  "forged-token": {
    map: "attacker > gateway > wallet",
    hurt: { gateway: "believes what the token says" },
    moves: [["askKeys", "Fresh keys, and the attacker uses exactly your public key. It was never a secret."], ["scope", "The attacker writes the scope into the token too."], "fixed", "aud"],
  },
  "logged-out": {
    map: "customer, attacker > gateway > wallet, login",
    hurt: { attacker: "holds the stolen phone", login: "24-hour tokens, and always a new one" },
    moves: [["ask", "The thief is out at once. But each request now waits 25 ms, and when the login server didn’t answer, 7 customers were turned away."], ["hour", "The phone fetches a new token every hour, for 30 days."], "end", "short"],
  },
  "stolen-refresh": {
    map: "customer, attacker > login",
    hurt: { attacker: "has a copy of the token", login: "the same token for 30 days" },
    moves: [["once", "When the thief is first, the customer is the one who gets logged out, and the thief stays."], ["strict", "The thief is out. So are 39 customers whose app refreshed twice at the same moment."], "grace"],
  },
  "key-change": {
    map: "customer > gateway > login",
    hurt: { gateway: "the old key is in its settings", login: "signs with a new key since noon" },
    moves: [["cached", "Better: an hour of errors instead of two and a half. The new key is still used before anybody knows it."], ["askKeys", "Always the right keys, and every request waits for the login server. When that didn’t answer, nothing worked."], "overlap"],
  },
  "other-account": {
    map: "attacker > gateway > wallet",
    hurt: { gateway: "logged in? then fine", wallet: "any id, any field" },
    moves: [["uuid", "Nobody guesses an id any more. Half of the attackers don’t have to: it was in a shared receipt."], ["scope", "The attacker is a normal customer, and has that scope."], "owner", "fields"],
  },
  inside: {
    map: "attacker > ledger",
    hurt: { attacker: "controls two internal tools", ledger: "trusts everybody inside" },
    moves: [["key", "The hacked tools have the key too, like every other service."], ["same", "The attacker waits until a customer’s token passes by, and uses that."], "mtls", "exchange"],
  },
  webhook: {
    map: "attacker > gateway > outside, secrets",
    hurt: { gateway: "calls any address", secrets: "readable from inside" },
    moves: [["names", "It stops the number everybody knows. A harmless name that leads to the same place gets through."], ["resolve", "The first address is checked and fine. Then it answers “moved, go to 169.254.169.254”."], "proxy"],
  },
  "ship-it": {
    map: "customer, attacker > gateway > login, wallet > table, ledger",
    hurt: { login: "a password is enough", gateway: "believes every token", table: "SHA-256", wallet: "any id, any field", ledger: "trusts everybody inside" },
    moves: ["passkey", "slow", "argon", "pkce", "exact", "bff", "token", "bound", "fixed", "aud", "overlap", "list", "short", "grace", "owner", "fields", "mtls", "exchange", "proxy"],
  },
};

const NODES: Record<Lane | "table" | "secrets", string> = { customer: "Customer", attacker: "Attacker", gateway: "API gateway", login: "Login server", wallet: "Wallet API", ledger: "Ledger service", outside: "Shop’s server", table: "Password table", secrets: "Cloud keys" };

export const authCases = replayTopic<AuthSnapshot, AuthLab>({
  noun: "request",
  plural: "requests",
  nodes: NODES,
  challenges: CHALLENGES,
  specs: SPECS,
  moves: MOVES,
  make: () => new AuthLab(),
  strips: (s) => [strip("Requests that ended as they should", s.metrics.requests, s.incidents.map((i) => i.id), 180, ["midnight", "midnight"])],
  now: [
    [/taken over/, (s) => `${s.metrics.takeovers}`],
    [/turned away/, (s) => `${s.metrics.refused}`],
    [/password found/, (s) => `${s.metrics.cracked} of ${s.metrics.leaked}`],
    [/unwanted/, (s) => `${s.metrics.changes}`],
    [/false token/, (s) => `${s.metrics.takeoversToken}`],
    [/stays longer/, (s) => (s.metrics.longestStay ? span(s.metrics.longestStay) : "out at once")],
    [/Checks add/, (s) => `${Math.round(s.metrics.checkMs)} ms`],
    [/stranger/, (s) => `${s.metrics.data}`],
    [/secrets/, (s) => `${s.metrics.secrets}`],
    [/attack works/, (s) => `${s.metrics.worked}`],
  ],
  story(s) {
    const q = s.request;
    return {
      title: `Request #${q.id + 1}: “${q.text.replace(/[“”]/g, "")}”`,
      steps: q.steps.map((x) => ({ who: x.from === x.to ? NODES[x.from] : `${NODES[x.from]} → ${NODES[x.to]}`, what: x.label, tone: x.kind === "fail" ? "bad" : x.kind === "fix" ? "fix" : "", when: since(x.t) })),
    };
  },
});
