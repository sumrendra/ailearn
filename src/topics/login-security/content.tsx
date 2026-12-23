import Link from "next/link";
import { Term } from "@/components/content";
import { getTopic } from "@/topics/registry";
import type { TopicContent } from "@/topics/types";
import { quiz, reference } from "./reference";

/*
 * The diagrams share their speeds and lifetimes with the Security Lab (src/engines/auth/sim.ts), so every number in the text can
 * be read off a picture. What the standards say, with links, is in the reference.
 * Typographic apostrophes (’) avoid the JSX entity/space quirk; spaces next to inline tags are {" "}.
 */
export const content: TopicContent = {
  meta: getTopic("login-security")!,
  promise:
    "Follow Ann through a payments app: she logs in, gets a token, pays, loses her phone and logs out. At each stop somebody tries to be her. See how the attack works, why the obvious fix often doesn’t stop it, and what does.",
  facts: ["34 steps", "Security Lab with 14 challenges", "Checked against the current OAuth, NIST and OWASP documents"],
  parts: [
    {
      title: "Proving who you are",
      scene: "auth-story",
      steps: [
        {
          label: "Two questions",
          title: "Who are you, and is this yours?",
          state: { story: "two-questions" },
          body: (
            <>
              <p>
                <strong>Authentication</strong> asks who you are. It happens once, at login. <strong>Authorization</strong> asks what you may do. It happens at every single request.
              </p>
              <p>
                In the picture Ann’s pass is real both times. The first account is hers, the second isn’t. Only the database knows that, so only the code next to the database can check it.
              </p>
              <p>
                Most of the attacks on this page are one of these two questions, asked badly or not at all. In an HTTP answer they have two numbers: <strong>401</strong> means “I don’t know who you are”, <strong>403</strong> means “I know, and you may not”.
              </p>
            </>
          ),
        },
        {
          label: "Stolen passwords",
          title: "The attacker needs one try",
          state: { story: "two-questions" },
          predict: {
            question: "A shop was hacked, and its list of e-mails and passwords is for sale. Somebody tries each pair once at your login. You lock an account after 5 wrong tries. Does that help?",
            options: ["Yes, the attacker is locked out", "No: one try per account never reaches 5", "Yes, but only at night", "Only if passwords are long"],
            answer: 1,
            whyTitle: "No. One try per account, and some are right the first time.",
            why: (
              <>
                People use the same password in many places. This is called <strong>credential stuffing</strong>. Nothing is guessed, so nothing looks wrong. The lock even hurts: anybody who knows Ann’s e-mail can type five wrong passwords and lock her out.
              </>
            ),
            reveal: { story: "stuffing" },
          },
          fix: (
            <ul>
              <li>
                <strong>Ask for a second factor,</strong> at least when the device is new. Then a password alone opens nothing.
              </li>
              <li>
                <strong>Refuse leaked passwords</strong> at sign-up and at each change. Lists of them are public.
              </li>
              <li>
                <strong>Against guessing, slow down, don’t lock:</strong> each wrong try from an unknown device waits longer. Ann’s own phone still gets in at once.
              </li>
            </ul>
          ),
        },
        {
          label: "Phishing",
          title: "Does a code from an app stop a fake page?",
          state: { story: "stuffing" },
          predict: {
            question: "Now each login also needs a 6-digit code from an app, good for 30 seconds. Ann opens a perfect copy of your login page. What does the attacker get?",
            options: ["Only the password, the code is safe", "Nothing", "A full login", "A code that has run out"],
            answer: 2,
            whyTitle: "A full login. Ann types the code into the copy as well.",
            why: (
              <>
                The copy stands in the middle and passes on everything, in both directions. Four seconds are enough. An SMS code has the same problem, and one more: a phone number can be moved to another SIM card. A code proves that Ann has her phone. It doesn’t
                prove that she’s on the right page.
              </>
            ),
            reveal: { story: "relay" },
          },
          fix: (
            <ul>
              <li>
                <strong>Passkeys.</strong> That’s the next step.
              </li>
              <li>
                <strong>Until then:</strong> a code still stops stolen passwords, so it’s far better than nothing. Prefer an app to SMS.
              </li>
              <li>
                <strong>Limit the damage:</strong> ask again before a new payee or a new e-mail address, and tell Ann about each new device.
              </li>
            </ul>
          ),
        },
        {
          label: "Passkeys",
          title: "A login that can’t be typed into the wrong page",
          state: { story: "passkey" },
          body: (
            <>
              <p>
                A <strong>passkey</strong> is a pair of keys. The private one stays with Ann, in her phone or her password manager. Your server only keeps the public one, so a stolen table is worth nothing.
              </p>
              <p>
                To log in, the server sends a random number, and Ann’s device signs it after a fingerprint or PIN. The important part: the browser ties each passkey to <strong>one web address</strong>. On <code>pay-login.example</code> it finds no passkey for{" "}
                <code>pay.example</code>, and offers nothing.
              </p>
              <p>
                Ann doesn’t have to notice the fake page. The browser does. The weak spot moves to “I lost everything, let me in”: that way back must be as strong as the front door.
              </p>
            </>
          ),
        },
        {
          label: "Sessions",
          title: "Staying logged in",
          state: { story: "session" },
          body: (
            <>
              <p>
                HTTP forgets you after each request. So after the login the server writes down “8f3a is Ann” and gives the browser that number in a <Term def="A small piece of text that the browser stores for a website and sends along with every request to it.">cookie</Term>.
                This is a <strong>session</strong>. The number is long and random, and it means nothing by itself.
              </p>
              <p>
                <code>HttpOnly</code> hides the cookie from scripts, <code>Secure</code> sends it over HTTPS only. After the login, always give out a <strong>new</strong> number, so one that somebody planted before is worthless.
              </p>
              <p>
                The price is one lookup per request, in a store that all your servers share. For one web app that’s cheap, and logging out is easy: delete the row. When many services need to know who Ann is, people reach for tokens instead.
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "Storing passwords",
      scene: "auth-password",
      steps: [
        {
          label: "A fast hash",
          title: "The table is stolen. What now?",
          state: { hash: "fast" },
          body: (
            <>
              <p>
                You never store a password, only its <Term def="A fixed-length fingerprint of some text. The same text always gives the same one, and there is no way back from it.">hash</Term>. At login you hash what Ann types and compare. There’s no way back from a hash to
                the password.
              </p>
              <p>
                But an attacker with your table doesn’t go back. They guess: hash “sunshine1”, look for it in the table, take the next word. SHA-256 is made to be fast, so one graphics card does <strong>20 billion guesses a second</strong>. And each guess is
                compared with all 1,000 rows at once.
              </p>
              <p>After one day only the four random words are left. SHA-256 is a good hash for files. For passwords, its speed is the problem.</p>
            </>
          ),
          fix: (
            <ul>
              <li>
                <strong>A salt and a slow hash</strong> are the next two steps. You need both.
              </li>
              <li>
                <strong>Old table?</strong> You can’t rehash what you don’t know. Wrap it today, <code>argon2(sha256(password))</code>, and store the clean version when each customer next logs in.
              </li>
            </ul>
          ),
        },
        {
          label: "Salt",
          title: "What does a salt do?",
          state: { hash: "fast" },
          predict: {
            question: "You add a salt: a random text for each customer, stored next to the hash, and mixed in before hashing. The attacker has the salts too. What changes?",
            options: ["Nothing, the salts are stolen as well", "Each guess now works for one row only", "Each guess takes much longer", "The passwords can’t be guessed any more"],
            answer: 1,
            whyTitle: "Each guess now tests one row, not 1,000.",
            why: (
              <>
                A salt isn’t a secret. It makes two customers with the same password look different, and lists of ready-made hashes useless. That’s 1,000 times more work here. But a single guess is as cheap as before, so three of five still fall.
              </>
            ),
            reveal: { hash: "salted" },
          },
          fix: (
            <ul>
              <li>
                <strong>Keep the salt, change the hash:</strong> make each guess expensive.
              </li>
              <li>
                <strong>Don’t build it yourself.</strong> Password libraries make the salt and store it inside the result.
              </li>
            </ul>
          ),
        },
        {
          label: "A slow hash",
          title: "Make each guess expensive",
          state: { hash: "slow" },
          body: (
            <>
              <p>
                <strong>Argon2id</strong> needs 19 MB of memory for one hash. Your server hardly notices: one login, a few hundredths of a second. The attacker does it billions of times, and a graphics card doesn’t have the memory to do thousands side by side.
              </p>
              <p>
                From 20 billion guesses a second to about a thousand. <strong>bcrypt</strong> is fine too, and older. It ignores everything after 72 bytes. Both store their settings in the result, so you can make them slower every few years.
              </p>
              <p>
                One password still falls, and no hash can save it: “sunshine1” is among the first guesses. So length counts, not <code>!</code> and <code>7</code>. Ask for at least 15 characters (8 with a second factor), refuse leaked ones, and don’t force
                changes every 90 days.
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "Signed tokens",
      scene: "auth-token",
      steps: [
        {
          label: "JWT",
          title: "A pass that any service can check alone",
          state: { token: "good", checks: "full" },
          body: (
            <>
              <p>
                A <strong>JWT</strong> (JSON Web Token) is a small piece of JSON with a signature. The login server signs it with its private key. Every service has the public key, so it can check the token <strong>without asking anybody</strong>. No lookup, no
                shared store.
              </p>
              <p>
                Look at the payload: who gave it out (<code>iss</code>), for whom (<code>sub</code>), for which API (<code>aud</code>), what it allows (<code>scope</code>), until when (<code>exp</code>).
              </p>
              <p>
                <strong>Signed doesn’t mean secret.</strong> It’s plain text in another alphabet, and anybody who has the token can read it. So no card numbers, no address, nothing private.
              </p>
            </>
          ),
        },
        {
          label: "The signature",
          title: "Can you edit a token?",
          state: { token: "good", checks: "full" },
          predict: {
            question: "Ann decodes her own token, changes customer-1001 to admin, and sends it with the old signature. What does the API say?",
            options: ["200: she’s an admin now", "401: the signature doesn’t fit", "200, but as customer-1001", "It can’t read the token"],
            answer: 1,
            whyTitle: "401. The signature belongs to the old content.",
            why: (
              <>
                The signature is calculated from every letter of the header and the payload. For a new one she would need the private key, and only the login server has it. But this only works if somebody <strong>checks</strong>. Most libraries have two
                functions, <code>decode</code> and <code>verify</code>. The first one just reads.
              </>
            ),
            reveal: { token: "changed", checks: "full" },
          },
          fix: (
            <ul>
              <li>
                <strong>Never build a decision on a decoded token.</strong> Let the framework verify it before your code runs.
              </li>
              <li>
                <strong>Check it in every service,</strong> not only at the gateway. It costs less than a millisecond.
              </li>
              <li>
                <strong>Write the test:</strong> change one letter, expect 401.
              </li>
            </ul>
          ),
        },
        {
          label: "The algorithm",
          title: "Don’t let the token say how to check it",
          state: { token: "alg", checks: "trusting" },
          body: (
            <>
              <p>
                The header names an algorithm. <strong>RS256</strong> has two keys: a private one signs, a public one checks. <strong>HS256</strong> has one key for both, a shared password.
              </p>
              <p>
                Now the attacker writes HS256 into the header and signs with your <em>public</em> key as if it were that password. A service that does what the header says takes the only key it knows, the public one, and it fits. Everybody can have that key.
              </p>
              <p>
                The simpler version of the trick: <code>&quot;alg&quot;: &quot;none&quot;</code>, and no signature at all. In both cases the attacker chose how they would be checked.
              </p>
            </>
          ),
          fix: (
            <ul>
              <li>
                <strong>Write the algorithm into your settings</strong> and refuse everything else. One key, one algorithm.
              </li>
              <li>
                <strong>Spring Security</strong> does this for you: with an <code>issuer-uri</code> it accepts RS256 and nothing else, until you say so.
              </li>
            </ul>
          ),
        },
        {
          label: "The audience",
          title: "A real token, for somebody else",
          state: { token: "alg", checks: "full" },
          predict: {
            question: "A partner’s rewards app uses the same login server. It sends one of its customers’ tokens to your wallet API. The signature is right, and it hasn’t expired. Your API checks both. What happens?",
            options: ["401: wrong app", "200: come in", "The login server refuses it", "403: scope missing"],
            answer: 1,
            whyTitle: "200. The one line that says “not for you” was never read.",
            why: (
              <>
                The signature says who made the token. Only <code>aud</code>, the <strong>audience</strong>, says who it was made for. Without this check, every small app that uses the same login server can use its tokens on your wallet.
              </>
            ),
            reveal: { token: "partner", checks: "trusting" },
          },
          fix: (
            <ul>
              <li>
                <strong>
                  Check <code>aud</code> in every API.
                </strong>{" "}
                In Spring Boot it’s one more setting, <code>…resourceserver.jwt.audiences</code>. The issuer alone doesn’t switch it on.
              </li>
              <li>
                <strong>Give each API its own name,</strong> not one for “everything of ours”.
              </li>
              <li>
                <strong>The whole list:</strong> algorithm, signature, <code>iss</code>, <code>aud</code>, <code>exp</code>. Then your own question: may this customer do this?
              </li>
            </ul>
          ),
        },
      ],
    },
    {
      title: "Logging out",
      scene: "auth-stay",
      steps: [
        {
          label: "Log out",
          title: "Deleting a token isn’t logging out",
          state: { ways: ["screen"] },
          body: (
            <>
              <p>
                Ann’s phone is stolen. She opens the app on her laptop and presses “log out everywhere”. The first version of that button deletes the tokens <strong>on the laptop</strong>.
              </p>
              <p>
                The phone still has its own. When its access token runs out, it uses its{" "}
                <Term def="A second, long-lived token. It can’t open anything by itself: the app only uses it to get the next access token from the login server.">refresh token</Term> to get a new one, for 30 days.
              </p>
              <p>Ann sees “you have been logged out”. Nothing on the screen tells her that it isn’t true.</p>
            </>
          ),
          fix: (
            <ul>
              <li>
                <strong>A log-out is something the server does:</strong> end the login there, so its refresh token stops working.
              </li>
              <li>
                <strong>Show a list of devices,</strong> each with its own button.
              </li>
              <li>
                <strong>Do the same</strong> when the password changes or an account is blocked.
              </li>
            </ul>
          ),
        },
        {
          label: "Taking it back",
          title: "Can you take back a JWT?",
          state: { ways: ["screen"] },
          predict: {
            question: "Now the button ends the login on the server: no new tokens for that phone. Access tokens live for 24 hours. The thief got one a minute ago. When are they out?",
            options: ["At once", "At the next request", "In up to 24 hours", "In 30 days"],
            answer: 2,
            whyTitle: "In up to 24 hours. Nobody asks the login server any more.",
            why: (
              <>
                That was the whole point of the JWT: each service checks it alone. So it can’t know that something changed. The token says “good until tomorrow”, the signature is right, and that’s all anybody looks at. “Can you revoke a JWT?” is the most
                common interview question on this subject. The short answer: <strong>not the token itself</strong>.
              </>
            ),
            reveal: { ways: ["screen", "day"] },
          },
          fix: (
            <ul>
              <li>
                <strong>Let it live for minutes,</strong> or
              </li>
              <li>
                <strong>ask somebody after all.</strong> The next two steps show what each one costs.
              </li>
            </ul>
          ),
        },
        {
          label: "Short tokens",
          title: "Five minutes is a good compromise",
          state: { ways: ["screen", "day", "short"] },
          body: (
            <>
              <p>
                With 5-minute tokens the phone has to come back every 5 minutes, and there the login server says no. Nothing is added to a normal request, because the services still check alone.
              </p>
              <p>
                The app does this in the background, so Ann notices nothing. The login server gets one small request per active customer every 5 minutes. Count that before you choose the number: 300,000 people online are <strong>1,000 requests a second</strong>.
              </p>
              <p>For most products this is where you stop. Is it enough for a payments app? Ask what a thief can do in 5 minutes.</p>
            </>
          ),
        },
        {
          label: "Out at once",
          title: "A small list, or a question every time",
          state: { ways: ["screen", "day", "short", "list", "ask"] },
          body: (
            <>
              <p>
                <strong>Ask every time:</strong> the services send each token to the login server (<Term def="A standard call, RFC 7662: a service sends a token to the login server and gets back whether it is still active, and for whom.">introspection</Term>). Always right,
                but each request waits, and when the login server is down, everything is down. You have built sessions again, with more parts.
              </p>
              <p>
                <strong>Keep a list of ended logins</strong> at the gateway. It’s tiny: a login only has to stay on it until its last access token runs out, so 5 minutes. A lookup in memory costs about a millisecond. If the list can’t be reached, you’re back at
                5 minutes, not at an outage.
              </p>
              <p>
                For money: short tokens, the list, and a fresh confirmation for each payment. Then even those 5 minutes are worth little.
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "Renewing tokens and keys",
      scene: "auth-story",
      steps: [
        {
          label: "Two tokens",
          title: "Why there is a refresh token at all",
          state: { story: "renew" },
          body: (
            <>
              <p>
                The <strong>access token</strong> goes to every API, many times a minute. It travels a lot, so it lives for minutes. The <strong>refresh token</strong> goes to one place only, the login server, and lives for weeks.
              </p>
              <p>
                So checking stays fast, and there’s still one moment every 5 minutes when somebody can say no. That’s the whole trick.
              </p>
              <p>
                It also means that the refresh token is the valuable one. Whoever copies it is Ann for a month. On a phone it belongs in the system’s key store. In a browser it doesn’t belong at all, as you’ll see in part 7.
              </p>
            </>
          ),
        },
        {
          label: "Rotation",
          title: "Two people with the same refresh token",
          state: { story: "renew" },
          predict: {
            question: "Each refresh token now works once: you get a new one with it. A thief copied Ann’s and uses it first. Then Ann’s phone comes with the same one. What should the server do?",
            options: ["Give Ann a new one too", "Refuse Ann, and that’s it", "End this login for both", "Block Ann’s account"],
            answer: 2,
            whyTitle: "End it for both. It can’t know which of the two is Ann.",
            why: (
              <>
                If it only refuses the second one, the thief stays and Ann is out. So all tokens that came from this login die, and Ann logs in again. The thief can’t. This is <strong>rotation with reuse detection</strong>, and the detection is the part people forget.
              </>
            ),
            reveal: { story: "rotation" },
          },
          fix: (
            <ul>
              <li>
                <strong>Leave a gap of a few seconds:</strong> two screens of the same app often refresh at the same moment, and a lost answer gets repeated. Without it you log out honest customers.
              </li>
              <li>
                <strong>Or refresh in one place only</strong> in the app, and let the others wait for it.
              </li>
              <li>
                <strong>Stronger:</strong> bind the token to a key on the device (DPoP). Then a copy alone is worth nothing.
              </li>
            </ul>
          ),
        },
        {
          label: "A new key",
          title: "The login works, and nobody gets in",
          state: { story: "rotation" },
          predict: {
            question: "Your services load the login server’s public keys once an hour, last at 11:40. At 12:00 it starts to sign with a new key. What do customers see at 12:01?",
            options: ["Nothing", "Errors, even right after a new login", "One error, then it works after a new login", "The login page is down"],
            answer: 1,
            whyTitle: "Errors until 12:40, however often they log in.",
            why: (
              <>
                Each new login brings a token signed with the new key, which the services don’t know yet. The login server’s own dashboard is green. Public keys are at a known address, the <strong>JWKS</strong> (JSON Web Key Set), and each token names its key in{" "}
                <code>kid</code>. Both are there to prevent exactly this.
              </>
            ),
            reveal: { story: "key-late" },
          },
          fix: (
            <ul>
              <li>
                <strong>Now:</strong> go back to signing with the old key, or restart the services so that they load the list again.
              </li>
              <li>
                <strong>For good:</strong> publish first, sign later. See the next step.
              </li>
            </ul>
          ),
        },
        {
          label: "Overlap",
          title: "Publish first, sign later",
          state: { story: "key-early" },
          body: (
            <>
              <p>
                For some time both keys are valid. The new one is published a day before it’s used, so everybody has it. The old one is removed after the last token signed with it has run out.
              </p>
              <p>
                And when a token names a key that a service doesn’t know, the service loads the list again. <strong>Once,</strong> not for every such token: otherwise anybody can invent key names and flood your login server.
              </p>
              <p>
                If a key was stolen there’s no time for this. Remove it at once, and everybody logs in again. Practise it before you need it.
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "OAuth and OpenID Connect",
      scene: "auth-story",
      steps: [
        {
          label: "OAuth",
          title: "Letting an app in without giving it your password",
          state: { story: "code-flow" },
          body: (
            <>
              <p>
                A budget app wants to read Ann’s payments. It could ask for her password, and then it could do everything, for ever. <strong>OAuth</strong> is the better way: Ann logs in at <em>your</em> login server and agrees, and the app gets a token that may
                only read.
              </p>
              <p>
                Look at the two steps in the middle. Through the browser comes only a short-lived <strong>code</strong>. The app swaps it for the token directly, server to server. What passes through the browser can end up in logs and in the history, so the token
                doesn’t.
              </p>
              <p>
                This is the <strong>authorization code flow</strong>, the one to use whenever a person logs in. Without a person, for a nightly job, it’s <Term def="The OAuth flow for machines: a service logs in as itself, with its own secret or certificate, and gets a token.">client credentials</Term>. Two
                older flows are out: implicit, and asking for the password.
              </p>
            </>
          ),
        },
        {
          label: "PKCE",
          title: "Somebody catches the code",
          state: { story: "code-flow" },
          predict: {
            question: "On Ann’s phone another app listens to the same link as yours, and catches the code. What stops it from getting tokens?",
            options: ["A client secret inside your app", "HTTPS", "A secret that your app makes anew for each login", "A code that lives for one minute"],
            answer: 2,
            whyTitle: "A new secret for each login. That’s PKCE.",
            why: (
              <>
                Your app makes a random secret and sends only its hash when the login starts. To swap the code, it must show the secret itself. The other app never saw it. A client secret in the app is no secret, since everybody can download the app and look. And a
                minute is plenty of time for a program.
              </>
            ),
            reveal: { story: "pkce" },
          },
          fix: (
            <ul>
              <li>
                <strong>Use PKCE everywhere,</strong> with <code>S256</code>. It’s required for phone and browser apps, and recommended for servers too.
              </li>
              <li>
                <strong>The server must insist:</strong> a login that started with a hash can’t be finished without the secret.
              </li>
            </ul>
          ),
        },
        {
          label: "Return address",
          title: "PKCE is on, and Ann is still taken over",
          state: { story: "loose-address" },
          body: (
            <>
              <p>
                This time the attacker starts the login and sends Ann the link. It’s your real login page, so she logs in. The link only has another return address: <code>pay.example.evil.com</code>.
              </p>
              <p>
                Your login server compared how it <em>starts</em>, and it starts right. So the code goes to the attacker, who also has the PKCE secret, because they made it.
              </p>
              <p>
                The same trick turned round: the attacker sends Ann a link that finishes <em>their</em> login, and Ann adds her card to the attacker’s account. Your app has to know that it started this login itself.
              </p>
            </>
          ),
          fix: (
            <ul>
              <li>
                <strong>Compare the whole address,</strong> character by character, with a list you registered. No patterns, no “starts with”.
              </li>
              <li>
                <strong>Let the app check the answer:</strong> only accept a code for a login that this browser started. PKCE does that if the secret is tied to the browser’s session. A one-time <code>state</code> or <code>nonce</code> does it too.
              </li>
            </ul>
          ),
        },
        {
          label: "OpenID Connect",
          title: "“Log in with …” needs one more token",
          state: { story: "id-token" },
          body: (
            <>
              <p>
                OAuth answers “what may this app do?”. It never says who the person is. <strong>OpenID Connect</strong> is a thin layer on top that does: ask for the scope <code>openid</code>, and you also get an <strong>ID token</strong>.
              </p>
              <p>
                The two have different readers. The ID token is for the <strong>app</strong>: this is Ann, she logged in just now. The access token is for the <strong>API</strong>, and the app shouldn’t even look inside.
              </p>
              <p>
                Mixing them up is the classic mistake. An access token as proof of a login can come from another app. An ID token sent to an API has the wrong audience, so a careful API answers 401. And store Ann under <code>iss</code> plus <code>sub</code>, not under
                her e-mail, which can change hands.
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "In the browser",
      scene: "auth-story",
      steps: [
        {
          label: "Bad scripts",
          title: "Where does a web page keep its token?",
          state: { story: "bad-script" },
          body: (
            <>
              <p>
                A page loads scripts from many places: your code, a chat widget, statistics, hundreds of packages. If one of them turns bad, it runs with all the rights of your page. This is <Term def="Cross-site scripting: somebody gets their own script to run inside your page.">XSS</Term>.
              </p>
              <p>
                <code>localStorage</code> is open to every script on the page. One line sends the token away, and the attacker uses it from home, long after Ann has closed the tab.
              </p>
              <p>
                Keeping the token only in memory looks better and hardly is. The script starts a login of its own in the background, and gets fresh tokens.
              </p>
            </>
          ),
          fix: (
            <ul>
              <li>
                <strong>No tokens in the browser.</strong> The next step shows how.
              </li>
              <li>
                <strong>Fewer bad scripts:</strong> let your framework escape all text, allow scripts only from places you list (Content Security Policy), and keep payment pages free of widgets.
              </li>
            </ul>
          ),
        },
        {
          label: "A backend for the page",
          title: "The browser gets a cookie, the backend keeps the tokens",
          state: { story: "bff" },
          body: (
            <>
              <p>
                A small backend of your own logs in with OAuth and keeps the tokens. The browser gets a session cookie with <code>HttpOnly</code>, which no script can read. For each request the backend swaps cookie for token. This is a <strong>BFF</strong>, a
                backend for the frontend.
              </p>
              <p>
                Be honest about what it does. The bad script is still in the page, and <strong>can still send requests</strong> as Ann while the tab is open. It just can’t take the login home. The damage is smaller and ends with the visit.
              </p>
              <p>
                The current advice for browser apps (RFC 10017) recommends it strongly for anything sensitive. The cost: one more service, sessions to store, and cookies bring back an old problem. That’s next.
              </p>
            </>
          ),
        },
        {
          label: "CSRF",
          title: "Another site uses Ann’s cookie",
          state: { story: "bff" },
          predict: {
            question: "Ann is logged in at pay.example and opens a page about free phones. It has a hidden form that posts to pay.example/email. Your CORS settings only allow your own site. What happens?",
            options: ["The browser blocks the request", "Ann’s e-mail is changed", "The request comes without a cookie", "Ann sees a warning"],
            answer: 1,
            whyTitle: "It’s changed. CORS only hides the answer.",
            why: (
              <>
                The browser adds your cookie because the request goes to you, whoever sent it. This is <strong>CSRF</strong>, cross-site request forgery. CORS decides who may <em>read</em> a response, and a plain form doesn’t need permission to be sent. (In the picture the
                cookie has no <code>SameSite</code> set. Some browsers fill that in, not all.)
              </>
            ),
            reveal: { story: "other-site" },
          },
          fix: (
            <ul>
              <li>
                <strong>Ask for something only your own page can send:</strong> a CSRF token, or a header of your own such as <code>X-CSRF: 1</code>. A form can’t set headers, and a script on another site has to ask CORS first.
              </li>
              <li>
                <strong>
                  Set <code>SameSite</code> as well,
                </strong>{" "}
                as a second lock. Alone it isn’t enough: a forgotten <code>old.pay.example</code> counts as the same site.
              </li>
              <li>
                <strong>GET never changes anything.</strong>
              </li>
              <li>
                <strong>No cookie, no CSRF:</strong> an API that only takes a token in the <code>Authorization</code> header doesn’t have this problem.
              </li>
            </ul>
          ),
        },
        {
          label: "Confirming",
          title: "What exactly did Ann agree to?",
          state: { story: "confirm" },
          body: (
            <>
              <p>
                A login says “this is Ann”. It doesn’t say “Ann wants to pay $900 to R. Smith”. When a page can lie, ask again, somewhere the page can’t reach, and show <strong>amount and payee</strong>.
              </p>
              <p>
                An SMS that only says “your code is 482913” misses the point. Ann thinks it’s for $12, types it in, and the script sends it along with $900. The confirmation has to belong to this one payment, and must fail if anything in it changes.
              </p>
              <p>
                In India this is also the rule: since April 2026 the RBI asks for two factors for digital payments, with one that’s created for the transaction. Europe’s PSD2 calls it dynamic linking.
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "In your services",
      scene: "auth-story",
      steps: [
        {
          label: "Whose account?",
          title: "One digit more in the address",
          state: { story: "confirm" },
          predict: {
            question: "Ann is a normal customer with a valid token and the scope accounts:read. She changes /accounts/1001 to /accounts/1002. The gateway checks token and scope. What does she get?",
            options: ["401", "403", "Bob’s account", "Her own account"],
            answer: 2,
            whyTitle: "Bob’s account. Every check passed.",
            why: (
              <>
                The scope says “may read accounts”. It doesn’t say whose. The gateway can’t know either, only the service with the data does. This is <strong>broken object level authorization</strong> (BOLA, also IDOR), number one on OWASP’s list of API risks. No clever trick, only a number.
              </>
            ),
            reveal: { story: "other-account" },
          },
          fix: (
            <ul>
              <li>
                <strong>Put the owner into the query:</strong> <code>WHERE id = ? AND owner_id = ?</code>, with the owner from the token, never from the request. No row: 404.
              </li>
              <li>
                <strong>Random ids aren’t a check.</strong> They turn up in links, receipts and logs.
              </li>
              <li>
                <strong>One test per endpoint:</strong> log in as Ann, ask for something of Bob’s, expect 404.
              </li>
            </ul>
          ),
        },
        {
          label: "Fields and functions",
          title: "The field that isn’t in the form",
          state: { story: "extra-field" },
          body: (
            <>
              <p>
                The form has a name. The request can have anything. If your code copies all of it into the entity, Ann sets her own daily limit. It’s called <strong>mass assignment</strong>.
              </p>
              <p>
                It works in the other direction too: an API returns the whole customer object, and the page shows three fields of it. The other twenty are one click away in the browser’s tools.
              </p>
              <p>
                And the third one: <code>POST /admin/refunds</code> isn’t linked anywhere, so nobody protected it. A hidden button isn’t a lock. <strong>Every endpoint is closed until you open it</strong> for a role.
              </p>
            </>
          ),
          fix: (
            <ul>
              <li>
                <strong>A class of its own for each request and each response</strong> (a DTO), with only the fields that belong there. Never the entity itself.
              </li>
              <li>
                <strong>Deny by default:</strong> in Spring Security, end the rules with <code>anyRequest().denyAll()</code> or at least <code>authenticated()</code>.
              </li>
            </ul>
          ),
        },
        {
          label: "Mutual TLS",
          title: "Being inside isn’t a reason to be trusted",
          state: { story: "mtls" },
          body: (
            <>
              <p>
                With normal HTTPS only the server shows a certificate. With <strong>mutual TLS</strong> the caller shows one too. Now the ledger knows for sure which service is calling, and has a list of who may.
              </p>
              <p>
                Why not one shared key for all? Because the attacker who is inside one service has it as well. With certificates each service has its own private key, which never travels.
              </p>
              <p>
                The work is in the certificates: giving them out, and renewing them every few hours or days. Let a machine do it, usually a{" "}
                <Term def="Software that sits next to each service and handles its network traffic: encryption, certificates, retries. Istio and Linkerd are examples.">service mesh</Term>. An expired certificate is an outage that you planned yourself.
              </p>
            </>
          ),
        },
        {
          label: "For whom?",
          title: "The ledger wants to know about Ann, too",
          state: { story: "exchange" },
          body: (
            <>
              <p>
                Mutual TLS says “this is the wallet API”. But for which customer is it asking? A header <code>X-Customer: 1001</code> is only a claim, and every allowed caller can write any number.
              </p>
              <p>
                Passing Ann’s token on is better, but then it works everywhere, and the weakest service that sees it can use it all over the place. So swap it: <strong>token exchange</strong> (RFC 8693) gives you a new one with three names. For Ann, used by the
                wallet API, good at the ledger only.
              </p>
              <p>
                It costs a call to the login server, so keep the result for its few minutes. Is it always worth it? For two services of one team, no. For money and personal data across teams, yes.
              </p>
            </>
          ),
        },
        {
          label: "SSRF",
          title: "Your server opens the door from inside",
          state: { story: "exchange" },
          predict: {
            question: "Shops can register a webhook address. You check that it isn’t an internal one, then call it. An attacker registers https://hook.evil.example, which passes. What can still go wrong?",
            options: ["Nothing, it’s a public address", "It answers “moved” and leads you into your own network", "The attacker sees the payment of another shop", "The call is slow"],
            answer: 1,
            whyTitle: "It redirects your server to an inside address.",
            why: (
              <>
                This is <strong>SSRF</strong>, server-side request forgery. The attacker can’t reach <code>169.254.169.254</code>, but your server can, and in a cloud that address hands out the server’s own keys. The name can also change where it points between your check and
                your call.
              </>
            ),
            reveal: { story: "webhook" },
          },
          fix: (
            <ul>
              <li>
                <strong>Look the name up, check every address, and connect to exactly the one you checked.</strong> Follow no redirects.
              </li>
              <li>
                <strong>Send these calls from a separate place</strong> in the network that reaches the internet and nothing inside.
              </li>
              <li>
                <strong>On AWS require IMDSv2,</strong> and don’t show the raw answer in the delivery log.
              </li>
              <li>
                <strong>Can you list the targets?</strong> Then do. An allow-list beats all of this.
              </li>
            </ul>
          ),
        },
        {
          label: "All together",
          title: "One payment, and who asks what",
          state: { story: "path" },
          body: (
            <>
              <p>This is also your answer when somebody asks you to secure an API. Walk along the path, and name the question at each stop:</p>
              <ol>
                <li>Login: a passkey, and slower tries for unknown devices</li>
                <li>Browser: a cookie, a header of our own, no tokens</li>
                <li>Gateway: is the token real, for us, in time, not ended?</li>
                <li>Service: is this Ann’s account, and may she change this field?</li>
                <li>Payment: did she see amount and payee?</li>
                <li>Between services: which service, for which customer?</li>
              </ol>
              <p>
                Now try to break it: the <Link href="/login-security/lab">Security Lab</Link> sends a day of customers and attackers through this path. How a webhook proves that it came from you is in <Link href="/payments">Payments</Link>, limits per user are in{" "}
                <Link href="/system-design">System design</Link>.
              </p>
            </>
          ),
        },
      ],
    },
  ],
  lab: {
    blurb: "One day at a payments app: 240 requests, from honest customers and from attackers. Each dot is one request. Change one protection, and the same day runs again. Protection that locks customers out counts as a failure too.",
    items: ["The right password, the first time", "A perfect copy of the login page", "A thousand stolen rows", "The code that went to another app", "Logged out, and still inside", "GET /accounts/1002", "A webhook into your own network"],
  },
  reference,
  quiz,
  footnote:
    "Login and API security, explained visually · Speeds, numbers of attacks and lifetimes in the diagrams and the lab are round numbers, and a real day has far fewer attacks per customer. The rules were checked against the OAuth, JWT, NIST, OWASP, Spring Security and RBI documents in December 2026; the reference links to them. This is for protecting your own systems, and it doesn’t replace a security review.",
};
