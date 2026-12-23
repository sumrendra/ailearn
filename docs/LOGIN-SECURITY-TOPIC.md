# Topic 13: "Login and API security"

> Status: built 2026-12-23. The last course on the list in COURSES-AND-MENU. Slug `login-security`, engine `src/engines/auth`, lab "Security Lab".
> Lab rules as always: one question per screen first, plain diagnosis with a fix, every challenge also by hand.

**One-sentence model:** every request has to answer two questions, "who are you?" and "may you do this, to this thing?", and each service has to check the answers itself, because everything it receives (a token, an id, a header, a URL) could have been written by an attacker.

## What interviews ask (research, December 2026)

- **"Can you revoke a JWT?"** The most common one. You mostly can't; short access tokens, refresh tokens you can end, and a small list at the gateway. What each costs.
- **Session or token?** And where a browser keeps it: localStorage, memory, or a cookie with a backend for the frontend.
- **Refresh token rotation** and what happens when an old one comes back.
- **OAuth 2 and OpenID Connect:** the code flow, why PKCE, exact redirect URIs, ID token versus access token.
- **JWT checks:** algorithm confusion, `aud`, `iss`, `exp`, key rotation with JWKS and `kid`.
- **OWASP API Security Top 10 (2023):** BOLA first, then broken authentication and property-level authorization.
- **CSRF and XSS:** which one a cookie helps against and which one it causes.
- **Service to service:** mutual TLS, token exchange, "the network is trusted".
- **SSRF** through webhooks. **Passwords:** slow hashes, stuffing, phishing, passkeys.

No interview reports from Indian product companies name a separate security round for backend roles; these questions come up inside design and Spring rounds.

## Facts checked, December 2026

| Fact | Source |
|---|---|
| OAuth 2.1 is still a draft (‑17). RFC 9700 (January 2025) is the current advice | datatracker, rfc-editor |
| PKCE: MUST for public clients, RECOMMENDED for confidential ones. Exact redirect match: MUST. Password grant: MUST NOT. Implicit: SHOULD NOT | RFC 9700 §2.1, 2.1.1, 2.1.2, 2.4 |
| Refresh tokens of public clients: rotated or bound to the client | RFC 9700 §2.2.2 |
| Browser apps: BFF is the most secure of three patterns, strongly recommended for sensitive apps; a bad script can still send requests through it | RFC 10017 (August 2026) §6.1, 5.1 |
| JWT BCP: RFC 8725; its successor (8725bis) waits at the RFC Editor. Allow-list of algorithms, one algorithm per key, validate `aud` | RFC 8725, draft ‑10 |
| Token exchange RFC 8693 (`act` names the caller); certificate-bound tokens RFC 8705; DPoP RFC 9449 | rfc-editor |
| Passwords: 15 characters alone, 8 with a second factor, no composition rules, no forced changes, block known leaked ones | NIST SP 800-63B-4 |
| Argon2id: 19 MiB, 2 passes, 1 lane. bcrypt cuts at 72 bytes | OWASP Password Storage |
| OWASP Top 10:2025: broken access control first, SSRF now inside it. API Top 10 2023: BOLA first | owasp.org |
| Spring Security checks `iss`, `exp`, `nbf` with `issuer-uri`; `aud` only when you set `audiences`; RS256 only by default; 60 s clock skew | Spring Security reference (7.x) |
| SameSite is a second line only; a sister subdomain is the same site | OWASP CSRF |
| RBI: two distinct factors for domestic digital payments since 1 April 2026, one of them unique to the transaction (not for card-present) | RBI/2025-26/79 |

## The simulation (honest about what it is)

One day at a payments app: **240 requests** from customers and attackers. Each request is drawn once, so a fix visibly stops specific attacks and turns specific customers away less. The mix has far more attacks than a real day. Speeds are round numbers for the lab.

An attack is stopped or works. An honest request works or is turned away. Security that locks customers out fails too.

**Board, 3 × 4 stages**

| Row | Stages |
|---|---|
| Log in | stored passwords, attempts and second factor, OAuth flow, browser |
| Tokens | token check, signing keys, log out, refresh |
| What you may do | access rules, confirming payments, service to service, webhooks |

**Five numbers:** attacks that worked, customers turned away, passwords cracked in a day, longest stay after log-out, time the checks add.

**Challenges (14):** stolen-passwords, phishing, leaked-table, stolen-code, bad-script, other-site, forged-token, logged-out, stolen-refresh, key-change, other-account, inside, webhook, ship-it.

## Explain (34 steps in 8 parts, one diagram per part)

1. Proving who you are (story): two questions, stuffing, phishing, passkeys, sessions.
2. Storing passwords (password scene): fast hash, salt, slow hash.
3. Signed tokens (token scene): JWT, changed payload, algorithm, audience.
4. Logging out (stay scene): deleting isn't logging out, can't be taken back, short tokens, list or asking.
5. Renewing tokens and keys (story): refresh tokens, rotation with reuse detection, a new key, overlap.
6. OAuth and OpenID Connect (story): code flow, PKCE, return address, ID token.
7. In the browser (story): bad scripts, BFF, CSRF, confirming a payment.
8. In your services (story): BOLA, fields and functions, mutual TLS, token exchange, SSRF, the whole path.

**Diagrams:** story scene (one conversation at a time), password scene (guesses in a day against each hash), token scene (the checks, one by one), stay scene (how long a thief stays after log-out).

## Left out on purpose

SAML, SPIFFE details, WAFs, encryption at rest, key management and secrets, content security policy in depth. Rate limiting is in System design, webhook signatures are in Payments, prompt injection is in AI agents.
