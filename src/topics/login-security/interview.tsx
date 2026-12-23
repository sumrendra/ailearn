import { Drill, Prose } from "@/components/content";
import type { RefSection } from "../types";

export const drill: RefSection = {
  id: "interview-drill",
  title: "Interview drill",
  description: "The questions backend interviews ask about login and API security: revoking a JWT, sessions or tokens, OAuth and PKCE, XSS, CSRF, BOLA, service-to-service calls and SSRF, each with a 30-second answer and a follow-up.",
  body: (
    <Prose>
      <p>Answer out loud first, then open the answer. Each question links to the step or lab challenge where you can see it happen.</p>

      <Drill
        q="Can you revoke a JWT?"
        tests="The most common question on this subject. Whether you know what you gave up for “no lookup”."
        follow="The blocklist is down. What happens? (That’s a decision: let requests through and accept 5 minutes of risk, or refuse them. I’d choose per endpoint: reading goes on, payments stop.)"
        href="/login-security/lab#c=logged-out"
        where="Lab: Logged out, and still inside"
      >
        Not the token itself: every service checks it alone, so nobody notices that something changed. I make it matter less. Access tokens live for about 5 minutes, and logging out ends the refresh token on the server. If 5 minutes are too long, the gateway keeps a small list of
        ended logins, and each entry can go when the last token has run out. Asking the login server on every request also works, but then I could have used sessions.
      </Drill>

      <Drill
        q="Sessions or JWT: which do you choose?"
        tests="Whether you choose by need, or by fashion."
        follow="Isn’t a session store a single point of failure? (It’s one, like any database: replicate it. An outage logs people out, it doesn’t lose money.)"
        href="/login-security/explain#5"
        where="Explain: Staying logged in"
      >
        For one web app I take a session: a random number in an HttpOnly cookie, one fast lookup, and logging out works at once. JWTs pay off when many services have to know who the customer is without asking a central place. Often I use both: a session between browser and
        backend, short tokens between the backend and the services.
      </Drill>

      <Drill
        q="How do you check a JWT?"
        tests="Whether you say more than “the signature”."
        follow="What’s wrong with taking the algorithm from the header? (The attacker writes the header. With “none” or HS256 plus my public key, they’d pass.)"
        href="/login-security/explain#11"
        where="Explain: Don’t let the token say how to check it"
      >
        With a library, and in a fixed order. The algorithm must be the one in my settings. The signature must fit a key of my login server, found by kid. Then iss, aud and exp: from the right issuer, made for this API, not expired. After that I know who it is. Whether they may
        have this account is a separate question, and only my own data can answer it.
      </Drill>

      <Drill
        q="How do you store passwords?"
        tests="Salt and slowness, and why each one is there."
        follow="You inherit a table with plain SHA-256. (Wrap every hash in Argon2id today, then replace it with a clean one at each customer’s next login.)"
        href="/login-security/lab#c=leaked-table"
        where="Lab: The password table is on the internet"
      >
        With Argon2id, or bcrypt where it’s already in use, and a salt for each password. The salt makes the attacker work on each row alone. The slow hash makes each guess expensive: from billions a second down to about a thousand. A library stores salt and settings inside the
        result, so I can raise the cost later. And I refuse passwords that are on public lists, because no hash saves those.
      </Drill>

      <Drill
        q="Explain “Log in with Google”, step by step."
        tests="OAuth and OpenID Connect without mixing them up."
        follow="Why not send the token straight through the browser? (It would end up in the history, in logs and with other apps. A code is short-lived and useless without the PKCE secret.)"
        href="/login-security/explain#21"
        where="Explain: Letting an app in without giving it your password"
      >
        My app sends the browser to Google with its client id, a registered return address, the scope openid, and the hash of a fresh secret, that’s PKCE. The person logs in there. Google sends a short-lived code back to my address. My backend swaps the code and the secret for
        tokens. I check the ID token: issuer, audience, nonce. Then I start my own session, and store the person under issuer plus sub, not under the e-mail.
      </Drill>

      <Drill
        q="What does PKCE protect against, and what doesn’t it?"
        tests="Whether you know the attack, not only the name."
        follow="Why isn’t a client secret in the phone app enough? (Everybody can download the app and read it. A secret that a million phones share isn’t one.)"
        href="/login-security/lab#c=stolen-code"
        where="Lab: The login that went to the wrong app"
      >
        It protects a code that somebody catches on its way back: without the secret from the start of this login, nobody can swap it. It doesn’t help when the attacker started the login, because then the secret is theirs. That case needs an exact comparison of the return
        address.
      </Drill>

      <Drill
        q="Where should a single-page app keep its tokens?"
        tests="Whether you know the limits of each answer."
        follow="So a BFF makes XSS harmless? (No. The script can still send requests as the customer while the tab is open. It can’t take the login home. So I also confirm payments.)"
        href="/login-security/lab#c=bad-script"
        where="Lab: A bad script on your own page"
      >
        Best nowhere. localStorage can be read by every script on the page, and with a token in memory a bad script simply starts its own login. For anything with money I use a backend for the frontend: it keeps the tokens, and the browser gets a cookie with HttpOnly, Secure and
        SameSite. Then I need protection against CSRF, for example a header that only my page sends.
      </Drill>

      <Drill
        q="CORS is set to your own domain. Are you safe from CSRF?"
        tests="Two things that are often taken for the same."
        follow="And with SameSite=Lax? (Much better, not complete. A subdomain counts as the same site, and links with GET still carry the cookie.)"
        href="/login-security/lab#c=other-site"
        where="Lab: A form on somebody else’s page"
      >
        No. CORS says which sites may read my answers. A plain form from another site is still sent, with my cookie, and the change is made. Against CSRF I ask for something another site can’t send: a token from my page, or a header of my own. If the API takes no cookie, only an
        Authorization header, there’s no CSRF at all.
      </Drill>

      <Drill
        q="How do you make sure a customer only sees their own accounts?"
        tests="BOLA, number one on OWASP’s API list. And whether you’d find it before an attacker does."
        follow="There are 300 endpoints. How do you make sure none was forgotten? (One shared method that always takes the owner, row-level security in the database as a second lock, and a test that calls each endpoint as the wrong customer.)"
        href="/login-security/lab#c=other-account"
        where="Lab: Account 1002, please"
      >
        In the service that has the data. I look for the account by id and owner together, with the owner taken from the token. Nothing found means 404. Scopes and roles don’t do this, they only say what kind of thing somebody may do. Random ids make guessing harder, but they
        turn up in links and logs.
      </Drill>

      <Drill
        q="How do your services trust each other?"
        tests="Two questions: which service, and for which customer."
        follow="Why not just pass on the customer’s token? (Then it works everywhere, and the weakest service that sees it can use it anywhere.)"
        href="/login-security/lab#c=inside"
        where="Lab: Somebody is inside the network"
      >
        Being in the same network counts for nothing. Mutual TLS tells the ledger which service is calling, and it has a list of who may. For the customer, the caller swaps the token it got for one that is only good at the ledger, and that names both the customer and the caller.
        In a mesh the certificates come and go by themselves.
      </Drill>

      <Drill
        q="Customers can register webhook addresses. What can go wrong?"
        tests="SSRF, and whether your check survives a redirect."
        follow="You check the IP before the call. Still not safe? (Not if the library looks the name up again. The answer may be different the second time, so I connect to the address I checked.)"
        href="/login-security/lab#c=webhook"
        where="Lab: The webhook that reads your secrets"
      >
        My own server makes the call, so the address can point into my own network: an admin page, or the cloud’s metadata address with its keys. I look the name up, refuse every private address, connect to exactly the one I checked, and follow no redirects. And I send these
        calls from a separate part of the network that can’t reach anything inside.
      </Drill>

      <Drill
        q="An access token was stolen. How do you limit the damage?"
        tests="Whether you think in layers."
        follow="Can you make a stolen token useless? (Bind it to a key: with mutual TLS or DPoP the caller must also prove that they have the private key.)"
        href="/login-security/explain#15"
        where="Explain: Five minutes is a good compromise"
      >
        It lives for minutes, works at one API only, and has few scopes. Paying or changing the e-mail needs a fresh confirmation, which the token can’t give. If I notice it, I put the login on the list and end its refresh token. And tokens are never in URLs or logs, so there
        are fewer ways to lose one.
      </Drill>
    </Prose>
  ),
};
