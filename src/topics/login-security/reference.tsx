import Link from "next/link";
import type { ReactNode } from "react";
import { Callout, Prose } from "@/components/content";
import type { QuizQuestion, RefSection } from "../types";
import { drill } from "./interview";

function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <table>
      <thead>
        <tr>
          {head.map((h) => (
            <th key={h}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            {r.map((c, j) => (
              <td key={j}>{c}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const c = (s: string) => <code>{s}</code>;
const b = (s: string) => <strong>{s}</strong>;
const Ext = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer">
    {children}
  </a>
);

export const reference: RefSection[] = [
  drill,
  {
    id: "design-answer",
    title: "Secure it in an interview",
    description: "How to bring login and API security into a system design interview: which questions to ask, what to say in two minutes, and what to leave out.",
    body: (
      <Prose>
        <p>Backend interviews rarely have a round only for security. It comes up inside another one: “and how do you secure this?”. Two minutes are enough, if you walk along the path of one request.</p>
        <Table
          head={["Stop", "The question there", "Say this"]}
          rows={[
            ["Login", b("Who are you?"), "Our own login server or a bought one, never our own cryptography. Passkeys, or a second factor. Slower tries for unknown devices"],
            ["Browser or phone", b("Who holds the tokens?"), "Web: a backend holds them, the browser has a cookie. Phone: code flow with PKCE, tokens in the system’s key store"],
            ["Gateway", b("Is this token real, and for us?"), "Algorithm, signature, iss, aud, exp. Limits per customer. A list of ended logins"],
            ["Service", b("Is this yours?"), "The owner is part of every query. Fields come from a list, not from the request"],
            ["Money", b("Did you want exactly this?"), "A confirmation that shows amount and payee, and only works for them"],
            ["Between services", b("Which service, for whom?"), "Mutual TLS for the caller, an exchanged token for the customer"],
            ["Afterwards", b("Would we notice?"), "Logs of logins, refusals and changes, without tokens in them. An alarm when 401, 403 or 404 per customer jumps"],
          ]}
        />
        <h3>Which login for whom?</h3>
        <Table
          head={["Who calls", "Use", "Not"]}
          rows={[
            ["A person on your web page", "Session cookie, with OAuth behind a BFF if there are several APIs", "Tokens in localStorage"],
            ["A person in your phone app", "Authorization code + PKCE, in the system browser", "A login form in the app that collects passwords for another company"],
            ["Another company’s app, for your customer", "Authorization code + PKCE, small scopes, consent", "The customer’s password"],
            ["A partner’s server", "Client credentials with a certificate or a signed assertion", "One API key for ever, in an e-mail"],
            ["Your own service", "Mutual TLS, plus a token for the customer", "“It’s inside the network”"],
          ]}
        />
        <Callout kind="insight" title="What makes the answer senior">
          Say what each protection costs and what it doesn’t stop. “Short tokens leave 5 minutes, that’s fine for reading, so payments get their own confirmation” is worth more than ten names of standards.
        </Callout>
      </Prose>
    ),
  },
  {
    id: "passwords",
    title: "Passwords and factors",
    description: "Password storage settings from OWASP, password rules from NIST SP 800-63B-4, and what each second factor stops.",
    body: (
      <Prose>
        <h3>Storing them</h3>
        <Table
          head={["Hash", "Settings to start with", "Note"]}
          rows={[
            [b("Argon2id"), "19 MiB memory, 2 rounds, 1 thread", "First choice for new systems"],
            ["scrypt", "N = 2^17, r = 8, p = 1", "If Argon2id isn’t available"],
            ["bcrypt", "Cost 10 or more", "For existing systems. Only the first 72 bytes count"],
            ["PBKDF2-HMAC-SHA256", "600,000 rounds", "When you need FIPS-approved cryptography"],
            ["SHA-256, MD5", "—", b("Never for passwords")],
          ]}
        />
        <p>
          Source: <Ext href="https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html">OWASP Password Storage</Ext>. A <strong>pepper</strong> is one more secret, the same for all rows, kept apart from the database. It helps when only the table is stolen.
        </p>
        <pre>{`// Spring Security: new hashes with Argon2id, old bcrypt ones still work,
// and are replaced at the next login (upgradeEncoding + UserDetailsPasswordService)
@Bean PasswordEncoder passwords() {
  var argon = Argon2PasswordEncoder.defaultsForSpringSecurity_v5_8();
  return new DelegatingPasswordEncoder("argon2",
      Map.of("argon2", argon, "bcrypt", new BCryptPasswordEncoder()));
}`}</pre>
        <h3>Rules for customers (NIST SP 800-63B-4, August 2025)</h3>
        <ul>
          <li>At least 15 characters if the password is alone, 8 with a second factor. Allow 64 or more.</li>
          <li>Compare with a list of leaked and common passwords.</li>
          <li>No “one capital, one digit, one sign”. No change every 90 days, only after a leak.</li>
          <li>Let people paste, so that password managers work.</li>
        </ul>
        <p>
          Source: <Ext href="https://pages.nist.gov/800-63-4/sp800-63b.html">NIST SP 800-63B-4</Ext>.
        </p>
        <h3>What a second factor stops</h3>
        <Table
          head={["", "Leaked password", "Guessing", "Fake page", "Watch out"]}
          rows={[
            ["Password only", "no", "no", "no", ""],
            ["+ code by SMS", "yes", "yes, with a limit on tries", b("no"), "Phone numbers can be moved. NIST calls it “restricted”"],
            ["+ code from an app", "yes", "yes, with a limit on tries", b("no"), "The secret must be stored so that you can read it: encrypt it"],
            ["+ “Is this you?” on the phone", "yes", "yes", b("no"), "People tap yes. Show a number to type in"],
            ["Passkey", "yes", "yes", b("yes"), "The way back after losing it is the new weak spot"],
          ]}
        />
      </Prose>
    ),
  },
  {
    id: "tokens",
    title: "Checking a JWT",
    description: "The checks for a JSON Web Token in order, the attack each one stops, and what Spring Security does by default.",
    body: (
      <Prose>
        <Table
          head={["Check", "What for", "Spring Security with issuer-uri"]}
          rows={[
            [c("alg"), "Only the algorithm in your settings. Stops “none” and the HS256 trick", "RS256 only, by default"],
            ["Signature", "The login server wrote exactly this", "Yes. Finds the key by kid, loads the list again when it’s unknown"],
            [c("iss"), "From your login server, not from somebody’s own", "Yes"],
            [c("aud"), "Made for this API", b("No: set …jwt.audiences")],
            [<>{c("exp")}, {c("nbf")}</>, "Still good, and already good", "Yes, with 60 seconds of tolerance"],
            [c("typ"), "An access token (at+jwt), not an ID token", "Only if you set it up"],
            ["The customer’s right to this thing", "The question no token answers", "No. That’s your code"],
          ]}
        />
        <pre>{`# application.yml
spring.security.oauth2.resourceserver.jwt:
  issuer-uri: https://login.pay.example
  audiences: wallet-api          # not checked without this line`}</pre>
        <pre>{`@Bean SecurityFilterChain api(HttpSecurity http) throws Exception {
  return http
      .authorizeHttpRequests(a -> a
          .requestMatchers(GET, "/accounts/**").hasAuthority("SCOPE_accounts:read")
          .requestMatchers(POST, "/payments").hasAuthority("SCOPE_payments:write")
          .anyRequest().denyAll())                     // closed until opened
      .oauth2ResourceServer(o -> o.jwt(withDefaults()))
      .csrf(c -> c.disable())                          // only because this API takes no cookies
      .sessionManagement(s -> s.sessionCreationPolicy(STATELESS))
      .build();
}`}</pre>
        <p>
          Sources: <Ext href="https://docs.spring.io/spring-security/reference/servlet/oauth2/resource-server/jwt.html">Spring Security</Ext>, <Ext href="https://www.rfc-editor.org/rfc/rfc8725.html">RFC 8725, JWT best practices</Ext> (a successor is about to be published).
        </p>
        <h3>RS256 or HS256?</h3>
        <ul>
          <li>
            {b("RS256, ES256, EdDSA:")} the login server signs with a private key, everybody checks with the public one. The choice as soon as there’s more than one service.
          </li>
          <li>
            {b("HS256:")} one shared secret. Everybody who can check a token can also make one. Only for a single service that signs for itself, with 32 random bytes and not a word.
          </li>
        </ul>
        <h3>Changing keys</h3>
        <ol>
          <li>Publish the new key next to the old one, and wait longer than any service caches the list.</li>
          <li>Sign with the new one.</li>
          <li>Wait until the last token signed with the old key has run out. Then remove it.</li>
        </ol>
        <Callout kind="pitfall" title="Don’t put in what changes">
          A role inside a token stays until the token runs out. If you take away somebody’s admin role, they keep it for the rest of its life. Short tokens make this bearable. For the most sensitive actions, ask the database.
        </Callout>
      </Prose>
    ),
  },
  {
    id: "logout",
    title: "Sessions and logging out",
    description: "Server sessions, short JWTs, a blocklist and introspection compared: cost per request, how long a thief stays, and what an outage does.",
    body: (
      <Prose>
        <Table
          head={["", "Session", "Long JWT", "Short JWT + refresh", "… + list at the gateway", "Ask every time"]}
          rows={[
            ["Out after", "at once", b("a day"), "5 minutes", "at once", "at once"],
            ["Per request", "one lookup", "nothing", "nothing", "one small lookup", "one network call"],
            ["If that store is down", "nobody gets in", "—", "no new tokens", "back to 5 minutes, or closed: you decide", b("nobody gets in")],
            ["Good for", "one web app", "nothing with money", "most products", "money, admin tools", "few requests, high risk"],
          ]}
        />
        <h3>The list, in detail</h3>
        <pre>{`on "log out everywhere":
  end the refresh tokens of this customer in the database
  SET ended:<sid> 1 EX 360         # token life (300 s) + tolerance (60 s)

at the gateway, after checking the token:
  if EXISTS ended:<token.sid>  ->  401`}</pre>
        <ul>
          <li>One id per login ({c("sid")}) ends all tokens of that login. One per token ({c("jti")}) would need an entry for each.</li>
          <li>
            “Everything of this customer before now” is even smaller: store one time per customer, and compare it with {c("iat")}. Good after a changed password.
          </li>
        </ul>
        <h3>Refresh tokens</h3>
        <ul>
          <li>Give out a new one each time, keep the family together, and end the family when an old one comes back.</li>
          <li>Accept the last one again for a few seconds, for two requests at the same time and for lost answers.</li>
          <li>Store only a hash of it. It’s random, so SHA-256 is fine here.</li>
          <li>Two limits: ends after 30 days without use, and after some months in any case.</li>
        </ul>
        <h3>The session cookie</h3>
        <pre>{`Set-Cookie: __Host-session=8f3a…; Secure; HttpOnly; SameSite=Lax; Path=/`}</pre>
        <p>
          The name {c("__Host-")} makes the browser insist on {c("Secure")}, {c("Path=/")} and no {c("Domain")}, so a subdomain can’t set it for you. A new session id after each login stops <strong>session fixation</strong>.
        </p>
      </Prose>
    ),
  },
  {
    id: "oauth",
    title: "OAuth and OpenID Connect",
    description: "Which OAuth flow to use, the authorization code flow with PKCE request by request, and the attacks each parameter stops.",
    body: (
      <Prose>
        <Table
          head={["Flow", "For", "Today"]}
          rows={[
            [b("Authorization code + PKCE"), "Every login by a person: web, phone, desktop", "The normal one"],
            ["Client credentials", "A service for itself, no person", "Fine. A certificate or signed assertion is better than a secret"],
            ["Device code", "A TV or a command line, login on the phone", "Fine. Attackers send people such codes, so show clearly what is being connected"],
            ["Implicit", "Formerly browser apps", b("Don’t use")],
            ["Password", "Formerly own apps", b("Must not be used")],
          ]}
        />
        <pre>{`1  browser -> login server
   GET /authorize?response_type=code&client_id=wallet-web
       &redirect_uri=https://pay.example/callback      compared letter by letter
       &scope=openid payments:read
       &code_challenge=<sha256 of the secret>&code_challenge_method=S256
       &state=<one-time, tied to this browser>&nonce=<one-time>

2  login server -> browser -> your backend
   GET /callback?code=…&state=…&iss=https://login.pay.example

3  your backend -> login server
   POST /token   code=… & code_verifier=<the secret> & client authentication
   -> access token, ID token, refresh token`}</pre>
        <Table
          head={["Part", "Stops"]}
          rows={[
            ["Exact redirect_uri", "The code going to another address"],
            ["PKCE", "A code that somebody caught, or planted, being swapped"],
            [c("state"), "Your browser finishing a login that somebody else started"],
            [c("nonce"), "An ID token from another login being used again"],
            [c("iss"), "Two login servers being mixed up, if you offer several"],
            [<>{c("aud")} in the ID token</>, "A login at another app being used at yours"],
          ]}
        />
        <Table
          head={["", "ID token", "Access token", "Refresh token"]}
          rows={[
            ["For", "The app", "The API", "The login server"],
            ["Says", "Who logged in, when, how", "What may be done", "Nothing. It’s only a key"],
            ["Send it to an API?", b("Never"), "Yes, in the Authorization header", b("Never")],
          ]}
        />
        <p>
          Where the standards are in December 2026: <Ext href="https://www.rfc-editor.org/rfc/rfc9700.html">RFC 9700</Ext> is the current security advice for OAuth 2.0, <Ext href="https://datatracker.ietf.org/doc/draft-ietf-oauth-v2-1/">OAuth 2.1</Ext> collects the same rules in one document and is still a draft. Login
          itself is <Ext href="https://openid.net/specs/openid-connect-core-1_0.html">OpenID Connect Core</Ext>.
        </p>
        <h3>Tokens that only work for one owner</h3>
        <p>
          A normal token is like cash: whoever has it can use it. Two standards tie it to a key. With {b("mutual TLS")} (RFC 8705) the token carries the hash of the client’s certificate. With {b("DPoP")} (RFC 9449) the app signs a small proof for each request, with method, address and
          time. A stolen token alone then gets a 401.
        </p>
      </Prose>
    ),
  },
  {
    id: "browser",
    title: "XSS, CSRF, CORS",
    description: "Three browser problems that are often mixed up: what each one is, what stops it, and where a web app should keep its login.",
    body: (
      <Prose>
        <Table
          head={["", "XSS", "CSRF", "CORS"]}
          rows={[
            ["What it is", "An attack: a bad script in your page", "An attack: another site uses your cookie", b("Not an attack: a permission")],
            ["The attacker can", "do everything your page can", "send a request, not read the answer", "—"],
            ["Stops it", "Escaping, a Content Security Policy, fewer scripts from others", "A CSRF token or a header of your own, SameSite as a second lock", "—"],
            ["Doesn’t stop it", "HttpOnly (it hides the cookie, not the page)", "CORS, HTTPS, a check that the customer is logged in", "—"],
          ]}
        />
        <h3>Where to keep the login</h3>
        <Table
          head={["", "Bad script steals it", "Bad script uses it", "CSRF possible"]}
          rows={[
            ["localStorage", b("yes, and it works for weeks"), "yes", "no"],
            ["Only in memory", "gets its own with a silent login", "yes", "no"],
            ["Backend + HttpOnly cookie", "no", "yes, while the page is open", b("yes: protect it")],
          ]}
        />
        <p>
          Source: <Ext href="https://www.rfc-editor.org/rfc/rfc10017.html">RFC 10017, OAuth for browser-based apps</Ext> (August 2026). For sensitive apps it strongly recommends the backend.
        </p>
        <h3>CSRF in Spring Security</h3>
        <ul>
          <li>
            {b("An API with tokens in the Authorization header:")} switch CSRF protection off. There’s no cookie to misuse.
          </li>
          <li>
            {b("A web page with a session cookie:")} leave it on. For a single-page app, {c("http.csrf(c -> c.spa())")} sets it up so that JavaScript can read the token and send it as a header.
          </li>
          <li>
            {b("Both in one app:")} two filter chains, one for each. Don’t switch it off for everything because one Postman call failed.
          </li>
        </ul>
        <Callout kind="note" title="What CORS is for">
          The browser forbids a page to read answers from another site. CORS lets you allow it for sites you name. So a mistake there opens something, and a correct setting protects nothing by itself. Never return the caller’s origin unchecked together with {c("Allow-Credentials: true")}.
        </Callout>
      </Prose>
    ),
  },
  {
    id: "authorization",
    title: "The OWASP API list",
    description: "The OWASP API Security Top 10 (2023) in plain English: an example from a payments app and the fix for each.",
    body: (
      <Prose>
        <p>The 2023 list is still the current one for APIs in December 2026. Four of the ten are about “may they?”, not about breaking anything.</p>
        <Table
          head={["", "Name", "In a payments app", "Fix"]}
          rows={[
            ["1", b("Broken object level authorization"), "/accounts/1002 with Ann’s token", "The owner is part of the query"],
            ["2", b("Broken authentication"), "Endless tries for a 6-digit code", "Slower tries, checked tokens, a second factor"],
            ["3", b("Broken object property level authorization"), "dailyLimit in the request, a full customer object in the answer", "Own classes for request and response"],
            ["4", b("Unrestricted resource consumption"), "limit=1000000, or 10,000 SMS at your cost", "Limits on size, number and money"],
            ["5", b("Broken function level authorization"), "POST /admin/refunds by a customer", "Closed by default, opened for roles"],
            ["6", b("Unrestricted access to sensitive business flows"), "A script takes every cashback offer", "Limits per person, proof of a real device"],
            ["7", b("Server side request forgery"), "A webhook that points inside", "Checked IP, no redirects, separate network"],
            ["8", b("Security misconfiguration"), "/actuator/env open to everybody", "The same tested settings everywhere"],
            ["9", b("Improper inventory management"), "/v1 is still running, without the new checks", "A list of all APIs, and an end date for old ones"],
            ["10", b("Unsafe consumption of APIs"), "Trusting whatever the partner sends", "Check it like the input of a customer"],
          ]}
        />
        <p>
          Source: <Ext href="https://owasp.org/API-Security/editions/2023/en/0x11-t10/">OWASP API Security Top 10</Ext>. The general <Ext href="https://owasp.org/Top10/2025/">OWASP Top 10 of 2025</Ext> also starts with broken access control.
        </p>
        <h3>The owner check, in Java</h3>
        <pre>{`// The owner comes from the token, never from the request
@GetMapping("/accounts/{id}")
AccountView one(@PathVariable long id, @AuthenticationPrincipal Jwt jwt) {
  return accounts.findByIdAndOwnerId(id, jwt.getSubject())
      .map(AccountView::of)                       // only the fields to show
      .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
}

record UpdateMe(@Size(max = 80) String name) {}  // no dailyLimit here

@Test void annCannotSeeBobsAccount() throws Exception {
  mvc.perform(get("/accounts/1002").with(jwt().jwt(j -> j.subject("1001"))
          .authorities(new SimpleGrantedAuthority("SCOPE_accounts:read"))))
     .andExpect(status().isNotFound());
}`}</pre>
        <h3>Roles, attributes, relations</h3>
        <ul>
          <li>
            {b("Roles (RBAC):")} “support may read payments”. Simple. Says nothing about which payments.
          </li>
          <li>
            {b("Attributes (ABAC):")} “support may read payments of their own country, during working hours”. Rules over data, often in an engine such as OPA or Cedar.
          </li>
          <li>
            {b("Relations (ReBAC):")} “whoever may see the folder may see the file”. For sharing, as in Google Drive.
          </li>
        </ul>
        <p>Start with roles plus the owner in the query. Move on when the rules no longer fit into a WHERE.</p>
      </Prose>
    ),
  },
  {
    id: "services",
    title: "Between services",
    description: "Mutual TLS, token exchange with the act claim, and a safe client for webhook addresses that customers register.",
    body: (
      <Prose>
        <Table
          head={["", "Says which service", "Says which customer", "If one service is broken into"]}
          rows={[
            ["Network only", "no", "no", b("everything is open")],
            ["One shared key", "no, only “one of us”", "no", b("everything is open")],
            ["Mutual TLS", "yes", "no", "what this service may call"],
            ["… + customer’s token passed on", "yes", "yes", "each token it sees works everywhere"],
            ["… + exchanged token", "yes", "yes", "what it may call, for customers it’s serving now"],
          ]}
        />
        <h3>A token after the exchange (RFC 8693)</h3>
        <pre>{`{
  "iss": "https://login.pay.example",
  "sub": "customer-1001",               // for whom
  "act": { "sub": "wallet-api" },       // who is acting
  "aud": "ledger",                      // where it works
  "scope": "entries:read",
  "exp": 1766486700
}`}</pre>
        <p>
          Source: <Ext href="https://www.rfc-editor.org/rfc/rfc8693.html">RFC 8693, token exchange</Ext>. Messages in Kafka outlive any token. Put the customer into the event as data, and check who may write to the topic.
        </p>
        <h3>Calling an address you don’t know</h3>
        <ol>
          <li>Only {c("https")}, port 443, no user name in the address.</li>
          <li>Look the name up. Check {b("every")} address you get, IPv4 and IPv6: not private, not loopback, not link-local ({c("169.254.0.0/16")}).</li>
          <li>Connect to exactly that address, with the original name for the certificate. Otherwise the name can point elsewhere a moment later (DNS rebinding).</li>
          <li>No redirects. A short timeout, a small limit on the answer.</li>
          <li>From a separate part of the network without a way inside. This one still works when 1 to 4 have a bug.</li>
        </ol>
        <p>
          Source: <Ext href="https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html">OWASP SSRF Prevention</Ext>. How the receiver knows that the call came from you is in <Link href="/payments/reference">Payments</Link>.
        </p>
      </Prose>
    ),
  },
  {
    id: "india",
    title: "Rules for payments in India",
    description: "What the RBI directions on authentication for digital payments ask for since April 2026, in plain English.",
    body: (
      <Prose>
        <p>Worth knowing in a fintech interview. The Reserve Bank’s directions of 25 September 2025 have applied since 1 April 2026.</p>
        <Table
          head={["Rule", "What it means for you"]}
          rows={[
            ["Two different factors", "Something you know, have or are. Two passwords aren’t two factors"],
            ["One of them is created for the transaction", "It’s unique to this payment. Doesn’t apply when the card is present"],
            ["Independent", "Breaking one must not weaken the other"],
            ["More checks by risk", "You may look at place, device and habits, and ask for more"],
            ["Not only SMS", "SMS codes are still allowed. The rules also list software tokens and biometrics, and the list is open. Passkeys aren’t named in it"],
            ["Payments abroad", "The rules are for payments inside India. But since 1 October 2026 card issuers must be able to check online card payments abroad when the merchant asks for it, and must judge the risk of all of them"],
            ["Who pays", "If a payment broke these rules, the issuer has to make good the customer’s whole loss"],
          ]}
        />
        <p>
          There are exceptions, for example for small contactless payments and repeated ones after the first. Source: <Ext href="https://rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=12898">RBI, Authentication mechanisms for digital payment transactions</Ext>. Read the original before you build
          on it, and ask your compliance team. This is a summary, not legal advice.
        </p>
      </Prose>
    ),
  },
  {
    id: "symptoms",
    title: "Symptom, cause, fix",
    description: "What you see when login and API security goes wrong in production, the likely cause, and the first thing to do.",
    body: (
      <Prose>
        <Table
          head={["You see", "Likely", "First thing to do"]}
          rows={[
            ["Many logins fail, each account once or twice", "Leaked passwords from another site are being tried", "Second factor for new devices, refuse leaked passwords"],
            ["Customers report locked accounts they didn’t touch", "Your lock is being used against them", "Slow down unknown devices instead"],
            ["401 everywhere since a certain minute", "A new signing key that the services don’t have", "Sign with the old one again, load the key list"],
            ["401 on some servers only", "Their clocks are wrong, or one has old settings", "Check the time, then the key list"],
            ["Customers get logged out at random", "The app refreshes twice at once, and reuse detection ends the login", "A few seconds of tolerance, or one refresh at a time"],
            ["One customer with thousands of 404s on /accounts/…", "Somebody is trying ids", "Limit them, then check the owner test on every endpoint"],
            ["403 on every POST after a Spring upgrade", "CSRF protection is on, the page sends no token", "Send it. Switch it off only for APIs without cookies"],
            ["redirect_uri mismatch", "Exact comparison: a slash, http or a port is different", "Register the exact address, don’t loosen the check"],
            ["Tokens in your logs", "In the URL, or somebody logs all headers", "Remove them, end those logins, filter the header"],
            ["All calls between services fail at once", "An expired certificate", "Renew it, then let a machine do it, with an alarm days before"],
          ]}
        />
      </Prose>
    ),
  },
  {
    id: "glossary",
    title: "Glossary",
    description: "The words of login and API security in one sentence each: OAuth, OIDC, JWT, PKCE, BFF, BOLA, CSRF, XSS, SSRF, mTLS and more.",
    body: (
      <Prose>
        <Table
          head={["Word", "In one sentence"]}
          rows={[
            [b("Authentication"), "Finding out who somebody is."],
            [b("Authorization"), "Deciding what they may do."],
            [b("OAuth 2.0"), "A way to let an app do some things for you without giving it your password."],
            [b("OpenID Connect (OIDC)"), "A layer on OAuth that also tells the app who you are."],
            [b("JWT"), "JSON with a signature: anybody can read it, nobody can change it unnoticed."],
            [b("JWKS"), "The list of a login server’s public keys, at a known address."],
            [b("Claim"), "One statement in a token, such as sub or exp."],
            [b("Scope"), "What kind of thing an app may do. It doesn’t say with whose data."],
            [b("PKCE"), "A fresh secret for each login, so that only the app that started it can finish it."],
            [b("Refresh token"), "The long-lived token that only gets new access tokens."],
            [b("Passkey"), "A key pair on your device, tied to one web address."],
            [b("BFF"), "A backend for one frontend. Here it keeps the tokens away from the browser."],
            [b("XSS"), "Somebody else’s script runs in your page."],
            [b("CSRF"), "Another site makes the browser send a request with your cookie."],
            [b("BOLA, IDOR"), "Getting somebody else’s object by changing its id."],
            [b("Mass assignment"), "Setting fields that you shouldn’t, because the code copies them all."],
            [b("SSRF"), "Making a server call an address that the attacker can’t reach."],
            [b("Mutual TLS"), "Both sides of a connection show a certificate."],
            [b("DPoP"), "A signed proof with each request that the token belongs to the caller."],
            [b("Token exchange"), "Swapping a token for one with another audience and fewer rights."],
            [b("Credential stuffing"), "Trying leaked passwords from one site at another."],
          ]}
        />
      </Prose>
    ),
  },
];

export const quiz: QuizQuestion[] = [
  {
    label: "Log-out",
    question: "Access tokens are JWTs that live for an hour. You end a customer’s refresh token. Until when can a stolen access token be used?",
    options: [
      { text: "Until now", why: "The services check it alone. Nobody tells them." },
      { text: "Up to an hour", why: "So let it live for minutes, or keep a list of ended logins.", right: true },
      { text: "Until the refresh token would have expired", why: "The refresh token is dead. Only the access token is left." },
    ],
  },
  {
    label: "Passwords",
    question: "What does the salt do?",
    options: [
      { text: "It makes each guess slower", why: "That’s what the slow hash does." },
      { text: "It’s a secret that the attacker needs", why: "It’s stored next to the hash. That secret would be a pepper." },
      { text: "It makes each guess count for one row only", why: "Same password, different hash, and no ready-made lists.", right: true },
    ],
  },
  {
    label: "Phishing",
    question: "Which of these still works for the attacker when you use passkeys?",
    options: [
      { text: "A perfect copy of the login page", why: "The browser has no passkey for that address." },
      { text: "Calling support: “I lost my phone”", why: "The way back is the new weak spot. Make it strong and slow.", right: true },
      { text: "Stealing the table with the keys", why: "It only has public keys." },
    ],
  },
  {
    label: "JWT",
    question: "Your API checks signature, issuer and expiry. Which attack is still open?",
    options: [
      { text: "Changing sub to admin", why: "The signature would no longer fit." },
      { text: "A token made for another app of the same login server", why: "Only aud says who it’s for.", right: true },
      { text: "Using yesterday’s token", why: "exp stops it." },
    ],
  },
  {
    label: "PKCE",
    question: "PKCE is on. Which attack does it not stop?",
    options: [
      { text: "Another app catches the code", why: "That’s exactly what it stops." },
      { text: "A link, started by the attacker, with a return address that you compare loosely", why: "The secret belongs to whoever started the login.", right: true },
      { text: "The code turns up in a log file", why: "Without the secret it’s worthless." },
    ],
  },
  {
    label: "Refresh",
    question: "A refresh token that was already used comes back after ten minutes. What do you do?",
    options: [
      { text: "Refuse it, nothing else", why: "The thief may be the one with the new token, and would stay." },
      { text: "End the whole login", why: "Two people have it, and you can’t tell which one is the customer.", right: true },
      { text: "Accept it, it’s probably a slow network", why: "Within a few seconds, yes. Not after ten minutes." },
    ],
  },
  {
    label: "Browser",
    question: "You move the tokens from localStorage to a backend with an HttpOnly cookie. What do you need now?",
    options: [
      { text: "Nothing more", why: "Cookies are sent along by themselves, also when another site asks." },
      { text: "Protection against CSRF", why: "A header or token that only your page can send.", right: true },
      { text: "A stricter CORS setting", why: "It hides answers. It doesn’t stop a form." },
    ],
  },
  {
    label: "Authorization",
    question: "Where do you check that account 1002 belongs to the caller?",
    options: [
      { text: "At the gateway, with a scope", why: "A scope says what kind of thing, not whose." },
      { text: "Nowhere: the ids are random", why: "Ids turn up in links, receipts and logs." },
      { text: "In the service, in the query itself", why: "WHERE id = ? AND owner_id = ?", right: true },
    ],
  },
  {
    label: "Services",
    question: "The ledger uses mutual TLS. What does it know about a request?",
    options: [
      { text: "Which service is calling", why: "For the customer it needs a token as well.", right: true },
      { text: "Which customer it’s for", why: "The certificate belongs to a service." },
      { text: "That the request is allowed", why: "It knows who asks. Whether they may is one more check." },
    ],
  },
  {
    label: "Webhooks",
    question: "You look up a webhook’s name, see a public address, and pass the URL to your HTTP client. What’s missing?",
    options: [
      { text: "Nothing", why: "The client looks the name up again, and may get another answer." },
      { text: "Connect to the address you checked, and follow no redirects", why: "Both can lead inside after your check.", right: true },
      { text: "A longer block list of names", why: "The attacker can register a new name every minute." },
    ],
  },
];
