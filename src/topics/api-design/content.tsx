import Link from "next/link";
import { Term } from "@/components/content";
import { getTopic } from "@/topics/registry";
import type { TopicContent } from "@/topics/types";
import { quiz } from "./quiz";
import { reference } from "./reference";

/*
 * The maps are in src/engines/api/cards-scene.ts, the calls in story-scene.ts, the two ways of paging in pages-scene.ts.
 * Status codes, headers and rules were read in the standards in December 2026: see docs/API-DESIGN-TOPIC.md.
 * Typographic apostrophes (’) avoid the JSX entity/space quirk.
 */
export const content: TopicContent = {
  meta: getTopic("api-design")!,
  promise:
    "“Design the API” sounds like the easy part, and most people write down five endpoints. Then the questions come: what if this call arrives twice, what if the list changes while I read it, what happens to an app from last year, what’s the most one query can cost? This course answers them with one food delivery API, first in REST, then in GraphQL and gRPC.",
  facts: ["31 steps", "API Lab with 14 challenges", "Rules from the standards and official documentation, December 2026"],
  parts: [
    {
      title: "Basics",
      scene: "api-cards",
      steps: [
        {
          label: "A promise",
          title: "You can’t update the other side",
          state: { diagram: "promise" },
          body: (
            <>
              <p>
                An API is a promise to programs that you can’t see. Some of them were written by strangers. Some are your own app on a phone that hasn’t been updated for a year. You can change everything behind the API any day, but not what they rely on.
              </p>
              <p>So in an interview, don’t start with “REST or GraphQL?”. Go in this order:</p>
              <ol>
                <li>
                  <strong>Who calls it, and what for?</strong> Three or four main uses are enough.
                </li>
                <li>
                  <strong>Which things are there?</strong> Restaurants, orders, couriers.
                </li>
                <li>
                  <strong>The calls</strong>, each with what goes in, what comes out, and which errors there are.
                </li>
                <li>
                  <strong>What if?</strong> It’s called twice, two people do it at once, the list is long, it takes minutes.
                </li>
                <li>
                  <strong>What if it changes later?</strong>
                </li>
              </ol>
              <p>Points four and five are where senior candidates stand out. Most of this course is about them.</p>
            </>
          ),
        },
        {
          label: "Names",
          title: "Things in the address, actions in the method",
          state: { diagram: "names" },
          body: (
            <>
              <p>
                In <Term def="An API over HTTP where addresses stand for things and the HTTP method says what to do with them. The word is used loosely: most “REST APIs” follow only part of the original idea.">REST</Term>, an address names a thing: <code>/v1/orders/7714</code>. The method says what happens to it. A few habits make an API easy to guess:
              </p>
              <ul>
                <li>Plural names, the same style everywhere, not more than two levels deep.</li>
                <li>
                  POST answers <code>201</code>, with the new address in <code>Location</code>.
                </li>
                <li>
                  Money as whole cents with a currency, times in UTC: <code>2026-12-28T18:04:11Z</code>.
                </li>
                <li>Ids as strings. JavaScript rounds whole numbers above about 9 quadrillion.</li>
                <li>
                  The caller comes from the login, not from a field: not <code>?user_id=88</code>. <Link href="/login-security">Why that matters →</Link>
                </li>
              </ul>
              <p>
                And if something isn’t just a change to a field, such as a cancellation, make it a thing as well. It has a time, a reason and a state, and it can be refused.
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "Errors",
      scene: "api-story",
      steps: [
        {
          label: "200, but",
          title: "The answer says it failed",
          state: { story: "ok-first" },
          predict: {
            question: "The restaurant has closed. The API answers 200 OK, and the body says { “error”: “The restaurant is closed” }. What does the customer see?",
            options: ["“The restaurant is closed”", "“Thank you for your order!”", "An empty screen", "A login page"],
            answer: 1,
            whyTitle: "“Thank you for your order!” The app looked at the status code.",
            why: (
              <>
                Nearly every HTTP library treats 200 as success, and so does code written in a hurry. The same goes for the retry logic, for caches, and for your monitoring, which reports a day without errors.
              </>
            ),
            reveal: { story: "ok" },
          },
          fix: (
            <>
              <p>
                <strong>Now:</strong> answer with a 4xx code when the caller has to change something, and with a 5xx code when it’s your fault. The next step has the list.
              </p>
              <p>
                <strong>For good:</strong> one place in the code that turns exceptions into answers, and a test for each error, not only for the good case.
              </p>
            </>
          ),
        },
        {
          label: "Good errors",
          title: "Whose turn is it now?",
          state: { story: "codes" },
          body: (
            <>
              <p>The status code answers one question: who has to do something? You need about ten of them:</p>
              <ul>
                <li>
                  <strong>400</strong> I can’t read this. <strong>401</strong> I don’t know who you are. <strong>403</strong> I know you, and no. <strong>404</strong> It’s not there, or not for you.
                </li>
                <li>
                  <strong>409</strong> It clashes with how things are now. <strong>422</strong> I can read it, but it can’t be done.
                </li>
                <li>
                  <strong>429</strong> Too fast. <strong>503</strong> Not now. Both may say in <code>Retry-After</code> when to come back.
                </li>
                <li>
                  <strong>500</strong> Our fault.
                </li>
              </ul>
              <p>
                The body follows a standard: <Term def="RFC 9457, the standard form of an error in an HTTP API. It replaced RFC 7807 in 2023. You may add fields of your own, and callers skip those they don’t know.">problem+json</Term>. It has a <code>type</code> that programs can check, and a <code>title</code> and <code>detail</code> for people. Send all mistakes in a form at once, not one per try. Don’t send stack traces or SQL.
              </p>
              <p>
                <Link href="/api-design/lab#c=errors">Repair the errors yourself →</Link>
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "Retries",
      scene: "api-story",
      steps: [
        {
          label: "No answer",
          title: "Timeout. Did the order arrive?",
          state: { story: "twice-first" },
          predict: {
            question: "The app sends an order and hears nothing for ten seconds. So it sends the same order again, and gets 201. How many pizzas come?",
            options: ["One, the first try failed", "None", "One or two, it depends on what got lost", "Always two"],
            answer: 2,
            whyTitle: "One or two. A timeout doesn’t say which half got lost.",
            why: <>If the request got lost, there’s one order. If only the answer got lost, the first order is in the database, and now there’s a second one. From the app’s side both look exactly the same.</>,
            reveal: { story: "twice" },
          },
          fix: (
            <>
              <p>
                <strong>Not this:</strong> “then we just don’t retry”. Now the customer sees an error, although the food may be on its way.
              </p>
              <p>
                <strong>But this:</strong> make the second try harmless. The app gives its request a name, and the server remembers it. That’s the next step.
              </p>
            </>
          ),
        },
        {
          label: "Idempotency key",
          title: "Give the request a name",
          state: { story: "key" },
          body: (
            <>
              <p>
                The app makes one random key for each tap on “Order”, and sends it with <strong>every</strong> try in the header <code>Idempotency-Key</code>. The server:
              </p>
              <ol>
                <li>
                  Saves the key and the order <strong>in the same transaction</strong>. A unique column makes sure that only one of two tries at the same moment wins.
                </li>
                <li>Knows the key already? Then it sends the saved answer again.</li>
                <li>
                  The same key, but another order? That’s a bug in the caller: <code>422</code>.
                </li>
                <li>
                  The first try is still at work? Wait for it, or answer <code>409</code>.
                </li>
              </ol>
              <p>
                Keep the keys for a day or more, and store them per caller. Stripe keeps them for at least 24 hours. The header isn’t a finished standard yet, but many payment APIs use it.
              </p>
              <p>
                When a payment provider is called in between, it gets harder: <Link href="/payments/explain#3">that’s in Payments →</Link> Or <Link href="/api-design/lab#c=twice">build the key here →</Link>
              </p>
            </>
          ),
        },
        {
          label: "Which calls?",
          title: "Safe, idempotent, or neither",
          state: { story: "repeat" },
          body: (
            <>
              <p>Two words that interviewers like to hear used correctly:</p>
              <ul>
                <li>
                  <strong>Safe:</strong> it changes nothing. GET and HEAD. A browser or a cache may call them whenever it likes, so never let a GET cancel an order.
                </li>
                <li>
                  <strong>Idempotent:</strong> doing it twice leaves the same state as doing it once. All safe methods, and PUT and DELETE. The second DELETE may answer 404. That’s fine, because the state is the same.
                </li>
              </ul>
              <p>
                POST is neither, so it needs a key. PATCH isn’t promised to be idempotent: “set the price to 950” is, “add 50 to the price” isn’t.
              </p>
              <p>
                This is why gateways and libraries repeat a GET by themselves, and don’t touch a POST. New since June 2026: the method <strong>QUERY</strong>. It’s safe like a GET, but it has a body, for searches that don’t fit into an address. Most tools don’t know it yet.
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "Edits",
      scene: "api-story",
      steps: [
        {
          label: "Two at once",
          title: "Two managers, one dish",
          state: { story: "lost-first" },
          predict: {
            question: "Asha and Ben both open the dal: 900, spicy. Asha changes the price to 950 and saves. Then Ben changes “spicy” to no, and saves the whole dish with PUT. What’s in the database?",
            options: ["950, not spicy", "900, not spicy", "950, spicy", "Ben gets an error"],
            answer: 1,
            whyTitle: "900, not spicy. Ben has sent back the old price.",
            why: <>PUT replaces the whole thing. Ben’s page still had 900 in it, so 900 is what got saved. Both got a 200, and nobody will notice until the evening.</>,
            reveal: { story: "lost" },
          },
          fix: (
            <>
              <p>
                <strong>Helps a little:</strong> PATCH, so that only the changed field is sent. When both change the price, the later one still wins unseen.
              </p>
              <p>
                <strong>Solves it:</strong> the server checks which version Ben has seen. Next step.
              </p>
            </>
          ),
        },
        {
          label: "ETag",
          title: "“I’ve seen version 41”",
          state: { story: "etag" },
          body: (
            <>
              <p>
                With each dish the server sends an <Term def="A short text that stands for one version of a thing. It can be a version number or a hash of the content. The caller only sends it back, and never looks inside.">ETag</Term>. Whoever saves sends it back in <code>If-Match</code>:
              </p>
              <ul>
                <li>Still the same version? Saved.</li>
                <li>
                  Changed meanwhile? <code>412 Precondition Failed</code>. The caller loads it again and decides.
                </li>
                <li>
                  No <code>If-Match</code> at all? <code>428 Precondition Required</code>, or old scripts will write over everybody.
                </li>
              </ul>
              <p>
                This is optimistic locking, carried through the API. In the database it’s one line: <code>UPDATE … WHERE id = 7 AND version = 41</code>. A real lock would block Ben for as long as Asha is at lunch.
              </p>
              <p>
                The same ETag saves traffic when reading: with <code>If-None-Match</code> the answer is <code>304</code> without a body, if nothing has changed. And one trap in PATCH with JSON: leaving a field out means “don’t touch”, <code>null</code> means “delete”. In Java both arrive as <code>null</code>, unless you take care.
              </p>
              <p>
                <Link href="/api-design/lab#c=lost">Try the lock and the ETag →</Link>
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "Lists",
      scene: "api-pages",
      steps: [
        {
          label: "Page 2",
          title: "The list moves while you read it",
          state: { way: "offset", stop: true },
          predict: {
            question: "A cash system has read page 1: orders 7714 to 7711. Then order 7715 comes in. Now it asks for page 2 with “skip 4, give me 4”. Which order comes first?",
            options: ["7710", "7711, for the second time", "7715, the new one", "7709, and 7710 is lost"],
            answer: 1,
            whyTitle: "7711 again. The new order has pushed everything down by one.",
            why: <>“Skip 4” counts from the top, and the top has changed. If an order is deleted instead, all rows move up, and one is never shown. The caller can’t see either of them.</>,
            reveal: { way: "offset" },
          },
          fix: (
            <>
              <p>
                <strong>The second problem:</strong> the database reads the skipped rows and throws them away. Page 2 is fast, page 5,000 isn’t. <Link href="/databases/explain#10">See it read them →</Link>
              </p>
              <p>
                <strong>The fix for both:</strong> don’t count from the top. Go on after the last row you’ve seen.
              </p>
            </>
          ),
        },
        {
          label: "Cursor",
          title: "Go on after this one",
          state: { way: "cursor" },
          body: (
            <>
              <p>
                The answer has a <code>next_cursor</code>, and the caller sends it back for the next page. Inside is the place of the last row: its time <strong>and its id</strong>. Two orders can have the same time, so the time alone isn’t enough.
              </p>
              <p>What belongs into a good answer:</p>
              <ul>
                <li>
                  <strong>Opaque.</strong> The cursor is a text that nobody should read or build. Then you can change what’s inside.
                </li>
                <li>
                  <strong>A limit on the page size</strong>, such as 100. Without it, somebody asks for 100,000.
                </li>
                <li>
                  <strong>A clear end:</strong> no next cursor, or <code>has_more: false</code>. A short page is not the end.
                </li>
                <li>
                  <strong>From the first day.</strong> Adding pages later breaks everybody who thought they had the whole list.
                </li>
              </ul>
              <p>
                The price: no “jump to page 80”, and no cheap total. For a small table in an admin tool, OFFSET is fine. And a cursor doesn’t freeze the list: a row that changes its place in the order can still be missed, so sort by something that doesn’t change.
              </p>
              <p>
                <Link href="/api-design/lab#c=pages">Read the list without losing one →</Link>
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "Change",
      scene: "api-cards",
      steps: [
        {
          label: "A rename",
          title: "Just a better name",
          state: { diagram: "rename" },
          predict: {
            question: "On Monday the server sends “amount” instead of “price”, and a new status, “picked_up”. Which of the three programs still work?",
            options: ["All three", "Only our new app", "Our new app and the cash system", "None"],
            answer: 1,
            whyTitle: "Only the new app. The other two were promised something else.",
            why: <>The old app looks for “price” and finds nothing. The cash system has a list of four statuses, and the fifth one stops it. A new value looks like an addition, but for a strict reader it’s a break.</>,
            reveal: { diagram: "rename-no" },
          },
          fix: (
            <>
              <p>
                <strong>Now:</strong> send “price” again, beside “amount”. That repairs the old app within minutes. Send “cooking” to programs that don’t know “picked_up”.
              </p>
              <p>
                <strong>For good:</strong> compare the API description with the last version in each build, and stop the build when something is taken away.
              </p>
            </>
          ),
        },
        {
          label: "Safe or not",
          title: "Add, but don’t take away",
          state: { diagram: "safe" },
          body: (
            <>
              <p>One rule covers most of it: you may add, but not remove, rename, or change what something means. A few cases are less obvious, and interviewers like them:</p>
              <ul>
                <li>
                  A new <strong>required</strong> field in a request breaks every old caller. A new optional one doesn’t, as long as leaving it out means the same as before.
                </li>
                <li>A new value in a list can break readers. Say from the start that more will come.</li>
                <li>A stricter check breaks callers who got through until now.</li>
                <li>
                  In JSON, a field going from a number to a text is a break, also when it looks the same to you.
                </li>
              </ul>
              <p>
                The same thinking, for messages in a log instead of calls: <Link href="/kafka/lab#c=schema">a schema change in Kafka →</Link>
              </p>
            </>
          ),
        },
        {
          label: "Versions",
          title: "Three small steps, or a /v2",
          state: { diagram: "expand" },
          body: (
            <>
              <p>
                Most changes don’t need a new version. <strong>Add</strong> the new field beside the old one, <strong>move</strong> the callers, and <strong>remove</strong> the old one when nobody uses it. For the last step you need a number, so count per caller who still reads the old form.
              </p>
              <p>
                Two headers announce it to programs: <code>Deprecation</code> (since when it’s old) and <code>Sunset</code> (when it may be gone). A mail to the partners works better, so do both.
              </p>
              <p>If the change is too big for that, you need a version. All three ways work:</p>
              <ul>
                <li>
                  <strong>In the path</strong>, <code>/v2/orders</code>. Easy to see, to log and to route. The usual choice.
                </li>
                <li>
                  <strong>In a header.</strong> The address stays the same, but nobody sees the version in a link.
                </li>
                <li>
                  <strong>By date</strong>, as Stripe does. A customer stays on the version they started with, and small converters inside turn the newest answer into the older ones.
                </li>
              </ul>
              <p>
                Spring can do it since version 7: <code>@GetMapping(path = &quot;/orders/{"{id}"}&quot;, version = &quot;2&quot;)</code>. <Link href="/api-design/lab#c=change">Change the price without breaking anyone →</Link>
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "Waiting",
      scene: "api-story",
      steps: [
        {
          label: "Four minutes",
          title: "On my laptop it worked",
          state: { story: "long-first" },
          predict: {
            question: "A report takes four minutes to build. The gateway in front of the API waits 30 seconds. After the error, the app tries again. What is the server doing now?",
            options: ["Nothing, the request was cancelled", "It builds the report once", "It builds the report twice, and nobody will get either", "It has crashed"],
            answer: 2,
            whyTitle: "It builds two reports, for nobody.",
            why: <>The gateway hangs up, but the server usually doesn’t notice and goes on. The second try starts the same work again. With a few impatient people the database is busy with reports only.</>,
            reveal: { story: "long" },
          },
          fix: (
            <>
              <p>
                <strong>Not this:</strong> all timeouts up to ten minutes. Then a tunnel, a closed laptop or a new release ends the request after nine.
              </p>
              <p>
                <strong>But this:</strong> answer at once, and do the work in the background.
              </p>
            </>
          ),
        },
        {
          label: "202",
          title: "“Got it. Ask me here.”",
          state: { story: "job" },
          body: (
            <>
              <p>
                <code>202 Accepted</code> means: I’ve taken it, and it’s not done yet. The answer has the address of a <strong>job</strong>. The app asks the job how it’s going, and gets a link to the file when it’s done.
              </p>
              <ul>
                <li>
                  <code>Retry-After</code> tells the app when to ask again. Otherwise it asks every second.
                </li>
                <li>A second click for the same month gets the same job.</li>
                <li>
                  A failed job is a normal answer: <code>200</code> with <code>state: failed</code> and the reason. The question about the job did work.
                </li>
                <li>
                  The job is stored before the 202 goes out. If it’s only in the memory of a server, a restart loses it. <Link href="/payments/explain#7">How to store both safely →</Link>
                </li>
              </ul>
              <p>
                When is it worth it? Google’s rule of thumb is about 10 seconds. If normal traffic can exceed your gateway’s limit, you have no choice. <Link href="/api-design/lab#c=export">Build the report →</Link>
              </p>
            </>
          ),
        },
        {
          label: "Live news",
          title: "Where’s my courier?",
          state: { story: "news" },
          body: (
            <>
              <p>The server knows something new. How does the app learn about it? Five ways, from simple to demanding:</p>
              <ul>
                <li>
                  <strong>Polling:</strong> ask every 30 seconds. Simple, and often enough. The news is late, and most answers are “nothing”.
                </li>
                <li>
                  <strong>Long polling:</strong> ask, and the server holds the answer back until there is news. Works everywhere.
                </li>
                <li>
                  <strong>Server-sent events:</strong> one GET whose answer never ends. For news in one direction. Language models send their words this way.
                </li>
                <li>
                  <strong>WebSocket:</strong> both sides talk at any time. For chat, games and editing together.
                </li>
                <li>
                  <strong>Webhook:</strong> the server calls <em>you</em>. From server to server only, because a phone has no address. <Link href="/payments/explain#5">Doubles and order →</Link>
                </li>
              </ul>
              <p>
                For the courier on a map, only the server has news. So server-sent events are enough, and a WebSocket would be work without a gain. Open connections have a price, though: the news has to reach the one server that holds this customer’s line, and a proxy may cut a quiet one. So send an empty comment line every 15 seconds or so.
              </p>
            </>
          ),
        },
        {
          label: "A tunnel",
          title: "40 seconds without network",
          state: { story: "tunnel-first" },
          predict: {
            question: "The phone is in a tunnel when the courier reaches the door. Then the browser connects again by itself. What does the app show?",
            options: ["“At the door”, the server repeats it", "“On the way”, until something else happens", "An error", "“Delivered”"],
            answer: 1,
            whyTitle: "“On the way”. The new connection starts with what comes next.",
            why: <>The browser does connect again, but to the server it’s a new listener. Nobody tells it that this phone has missed something.</>,
            reveal: { story: "tunnel" },
          },
          fix: (
            <>
              <p>
                <strong>Now:</strong> after each new connection, load the order once with a normal GET.
              </p>
              <p>
                <strong>For good:</strong> number the events, so that the server knows what’s missing. That’s the next step.
              </p>
            </>
          ),
        },
        {
          label: "Go on",
          title: "“The last one I saw was 117”",
          state: { story: "resume" },
          body: (
            <>
              <p>
                Each event gets an <code>id</code>. When the browser connects again, it sends <code>Last-Event-ID: 117</code> by itself, and the server sends everything after that. It’s the cursor from the lists, once more.
              </p>
              <ul>
                <li>The last few minutes of events must be in a place that every server can read, because the phone may reach another one now.</li>
                <li>Too old? Then send the whole state, and go on from there.</li>
                <li>With a WebSocket, you build all of this yourself.</li>
              </ul>
              <p>
                <strong>The simpler way:</strong> send the state, not the change. If the first message after each connection is “at the door, 18:42”, there’s nothing to catch up on. For a courier on a map, that’s enough. In a chat, each message counts, so there you need the numbers.
              </p>
              <p>
                <Link href="/api-design/lab#c=live">Try all of them →</Link>
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "GraphQL",
      scene: "api-story",
      steps: [
        {
          label: "Seven calls",
          title: "Every call is fast, the screen isn’t",
          state: { story: "home-first" },
          predict: {
            question: "The home screen needs seven calls, one after the other. The server answers each within 50 ms. The way there and back takes 300 ms on this phone. When is the screen ready?",
            options: ["After 0.4 seconds", "After 0.7 seconds", "After 1.2 seconds", "After 2.5 seconds"],
            answer: 3,
            whyTitle: "After 2.5 seconds: seven times 350 ms.",
            why: <>Most of it is the way, not the work. A faster server would hardly help: with 0 ms for each call it would still take 2.1 seconds. And each answer has 40 fields, of which the screen shows three.</>,
            reveal: { story: "home" },
          },
          fix: (
            <>
              <p>
                <strong>Side by side</strong> helps, but some calls need the answer of another one. So there are still about three rounds.
              </p>
              <p>
                <strong>One call for this screen</strong> is the real fix. Either you write an endpoint for it (a <Term def="Backend for frontend: a small service that belongs to one app and puts together exactly what its screens need.">BFF</Term>), or the app writes the question itself. That second way is GraphQL.
              </p>
            </>
          ),
        },
        {
          label: "One question",
          title: "The app says which fields it wants",
          state: { story: "graph" },
          body: (
            <>
              <p>
                <strong>GraphQL</strong> has one address and a <strong>schema</strong> with all types and fields. The app sends a question that names the fields, and the answer has the same shape. Behind it, a small method for each field (a <Term def="The method that finds the value of one field. Spring for GraphQL has annotations for it: @QueryMapping for the entry points, @SchemaMapping for a field of a type.">resolver</Term>) gets the data, from a table or from another service.
              </p>
              <ul>
                <li>
                  <strong>Query</strong> reads. Its fields may be worked out side by side.
                </li>
                <li>
                  <strong>Mutation</strong> writes. Several in one request run one after the other.
                </li>
                <li>
                  <strong>Subscription</strong> is a stream of news.
                </li>
              </ul>
              <p>
                It pays off with several apps and many different screens: a new screen needs no change on the server. With one app and one team, an endpoint for the screen is less work. GraphQL often stands <em>in front of</em> REST or gRPC services, and doesn’t replace them.
              </p>
              <p>
                <Link href="/api-design/lab#c=screen">Make the home screen fast, in either way →</Link>
              </p>
            </>
          ),
        },
        {
          label: "N+1",
          title: "One small question",
          state: { story: "nplus-first" },
          predict: {
            question: "A query asks for 20 restaurants and the reviews of each. The method for “reviews” runs one SELECT. How many queries reach the database?",
            options: ["1", "2", "20", "21"],
            answer: 3,
            whyTitle: "21: one for the list, and one for each restaurant in it.",
            why: <>GraphQL calls your method once per restaurant, and none of the calls knows about the others. With 100 restaurants it’s 101. It’s the same N+1 as with lazy loading in JPA, but here the caller decides when it happens.</>,
            reveal: { story: "nplus" },
          },
          fix: (
            <>
              <p>
                <strong>Not this:</strong> always a JOIN. Then everybody who only wants names pays for the reviews as well.
              </p>
              <p>
                <strong>But this:</strong> collect the ids first, and ask once. Next step.
              </p>
            </>
          ),
        },
        {
          label: "DataLoader",
          title: "Collect first, then ask once",
          state: { story: "batch" },
          body: (
            <>
              <p>
                A <strong>DataLoader</strong> stands between the methods and the database. Each method says “I need the reviews of restaurant 7” and waits. When all of them have spoken, the loader runs one query for all ids and hands out the results.
              </p>
              <p>In Spring it’s one annotation. The method gets the whole list:</p>
              <pre>
                <code>{`@BatchMapping
Map<Restaurant, List<Review>> reviews(List<Restaurant> all) {
  return reviews.findByRestaurantIn(all);
}`}</code>
              </pre>
              <p>
                It also remembers what it has loaded, so it must live for <strong>one request only</strong>. One for the whole server would show old reviews, and worse, data that was loaded for somebody else.
              </p>
              <p>
                <Link href="/api-design/lab#c=nplus">From 21 queries to 2 →</Link>
              </p>
            </>
          ),
        },
        {
          label: "Too much",
          title: "Three lines, a million rows",
          state: { story: "flood" },
          body: (
            <>
              <p>
                With REST, you decide what one call can cost. With GraphQL, the caller does. Lists inside lists multiply: 100 restaurants × 100 orders × 100 dishes. And a limit of calls per minute doesn’t see it.
              </p>
              <ol>
                <li>
                  <strong>Every list has a length:</strong> <code>first</code> is required, 100 at most.
                </li>
                <li>
                  <strong>Work out the cost before running it</strong>, and refuse what’s above the limit. GitHub does this: at most 500,000 nodes in one call, and points per hour instead of calls.
                </li>
                <li>
                  <strong>Also limit</strong> the depth, the number of <Term def="A second name for a field, so that the same field can be asked for several times in one query. 1,000 aliases of “login” are 1,000 tries in one call.">aliases</Term>, and the running time.
                </li>
                <li>
                  <strong>Only your own apps?</strong> Then allow only known queries (<Term def="Also called persisted queries or an allowlist. The app sends the hash of a query that was registered when it was built.">trusted documents</Term>). That’s the strongest protection, but no use for a public API.
                </li>
              </ol>
              <p>
                Hiding the schema is no protection. It only makes the search a little longer. <Link href="/api-design/lab#c=deep">Stop the million rows →</Link>
              </p>
            </>
          ),
        },
        {
          label: "What changes",
          title: "Errors, caches and permissions",
          state: { story: "field" },
          body: (
            <>
              <p>Three things that HTTP did for you are now your job:</p>
              <ul>
                <li>
                  <strong>Errors.</strong> Half an answer is normal: some fields have data, others are <code>null</code>, and <code>errors</code> says why. The status is often 200 all the same, so your monitoring has to look at <code>errors</code>. Things that a user can cause, such as “sold out”, are better as a normal part of the schema.
                </li>
                <li>
                  <strong>Caches.</strong> Everything is a POST to one address, so browsers and CDNs can’t help. Apps cache by the id of a thing. Trusted documents can be sent as GET, and then a CDN works again.
                </li>
                <li>
                  <strong>Permissions.</strong> A rule on the address protects nothing. The same order can be reached through a customer, a restaurant or a courier. So check in the code that loads the thing, and all paths are covered. <Link href="/login-security/explain#29">Whose order is it? →</Link>
                </li>
              </ul>
              <p>
                And there are no versions. You add fields, and mark old ones as <code>@deprecated</code>. Since every query names its fields, you can count exactly who still uses one.
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "gRPC",
      scene: "api-cards",
      steps: [
        {
          label: "What it is",
          title: "A call that looks like a method",
          state: { diagram: "grpc" },
          body: (
            <>
              <p>
                You describe the service in a <code>.proto</code> file. A tool makes the client and the server code from it, in Java, Go, Python and others. The messages are small and binary (<Term def="Protocol Buffers: Google’s format for messages. Fields are sent as numbers instead of names, so both sides need the .proto file to read them.">protobuf</Term>), and all calls share one HTTP/2 connection.
              </p>
              <p>That makes it a good fit between your own services:</p>
              <ul>
                <li>Both sides are checked by the compiler, in every language.</li>
                <li>Streams in both directions are built in.</li>
                <li>So are deadlines, cancelling, and a fixed list of status codes.</li>
              </ul>
              <p>
                It’s a weaker fit for the outside. A browser can’t speak it directly: you need gRPC-Web and a proxy. You can’t read a message with your eyes, and HTTP caches don’t help. “It’s faster than JSON” is true, but if your service waits 50 ms for a database, nobody will notice.
              </p>
            </>
          ),
        },
        {
          label: "Field numbers",
          title: "Number 4 is free now",
          state: { diagram: "wire" },
          predict: {
            question: "“eta_minutes = 4” was removed. The new version uses number 4 for “distance_m”. It sends 850, and an app with the old version reads it. What does the customer see?",
            options: ["An error", "Nothing, the field is skipped", "“850 minutes away”", "“850 metres away”"],
            answer: 2,
            whyTitle: "“850 minutes away”. Only the number travels, not the name.",
            why: <>Number 4 is a whole number for both, so nothing fails. That makes it so nasty: no error, no log, only wrong values. The same happens with old messages that are still in Kafka or in a table.</>,
            reveal: { diagram: "wire-no" },
          },
          fix: (
            <>
              <p>
                <strong>A number belongs to one meaning, for ever.</strong> A new field gets a new number. Old readers skip numbers that they don’t know. Write <code>reserved 4;</code> so that nobody can take it again, and don’t change types.
              </p>
              <p>
                <strong>And for lists of values:</strong> 0 is what you read when nothing was set. So let 0 be <code>STATUS_UNSPECIFIED</code>, never something real. <Link href="/api-design/lab#c=proto">Repair the message →</Link>
              </p>
            </>
          ),
        },
        {
          label: "Deadline",
          title: "How long is anybody still waiting?",
          state: { diagram: "deadline" },
          body: (
            <>
              <p>
                By default, a gRPC call waits for ever. So one hanging service can stop all the others in front of it. Set a <strong>deadline</strong> for each call. In Java and Go it’s passed on by itself: if the API has 2 seconds and Dispatch has used 0.6, Maps gets 1.4.
              </p>
              <p>
                With a fixed 5 seconds in every service, the last one would still be at work for a customer who left long ago.
              </p>
              <p>And then the status decides about a second try:</p>
              <ul>
                <li>
                  <code>UNAVAILABLE</code>: nobody was there. Try again, with growing pauses.
                </li>
                <li>
                  <code>DEADLINE_EXCEEDED</code>: too late, but it may be <strong>done</strong>. Only with a request id, the idempotency key of gRPC.
                </li>
                <li>
                  <code>INVALID_ARGUMENT</code>, <code>FAILED_PRECONDITION</code>: trying again won’t help until something changes.
                </li>
              </ul>
              <p>
                Retry storms and circuit breakers are the same as elsewhere: <Link href="/microservices/explain#7">Microservices →</Link> And here’s <Link href="/api-design/lab#c=deadline">the order with two couriers →</Link>
              </p>
            </>
          ),
        },
        {
          label: "One busy server",
          title: "Three servers, 3,000 calls",
          state: { diagram: "pinned" },
          predict: {
            question: "The order service calls Dispatch over gRPC, 3,000 times a second, through a normal Kubernetes Service with three pods. How are the calls spread?",
            options: ["1,000 for each", "All 3,000 go to one pod", "By how busy each pod is", "At random, but evenly over time"],
            answer: 1,
            whyTitle: "All to one. The Service spreads connections, not calls.",
            why: <>With HTTP/1.1 there are many connections, so it evens out. gRPC opens one and keeps it, for days. More pods don’t help either: they get nothing to do.</>,
            reveal: { diagram: "pinned-no" },
          },
          fix: (
            <>
              <p>
                <strong>The client takes turns:</strong> a headless Service gives it the addresses of all pods, and the policy is <code>round_robin</code>. Close connections after a few minutes (maximum connection age), or it never learns about new pods.
              </p>
              <p>
                <strong>Or a proxy that understands HTTP/2</strong> looks at each call: Envoy, or a <Term def="A proxy beside every pod that handles the traffic between services: spreading calls, encryption, retries, metrics. Istio and Linkerd are the best known.">service mesh</Term>. <Link href="/api-design/lab#c=balance">Spread the calls →</Link>
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "Choose",
      scene: "api-cards",
      steps: [
        {
          label: "Which one?",
          title: "Look at who’s calling",
          state: { diagram: "which" },
          body: (
            <>
              <p>
                “REST, GraphQL or gRPC?” The answer that interviewers expect is usually “more than one, and here’s where”:
              </p>
              <ul>
                <li>
                  <strong>REST</strong> for partners and the public. Everybody can use it, and HTTP caches work.
                </li>
                <li>
                  <strong>GraphQL</strong> for your own apps, if there are several with many screens.
                </li>
                <li>
                  <strong>gRPC</strong> between your own services, when there are many calls or several languages.
                </li>
              </ul>
              <p>
                Then say what it costs, because that’s what they listen for. GraphQL: caching, limits and N+1 are now your job. gRPC: spreading the load, and tools for debugging. REST: more trips, or fields that nobody needs.
              </p>
              <p>
                And with one app, five endpoints and a small team, say “REST for everything, and I’d look again when a second app comes”. That’s a strong answer, too. All the rules from the first half stay the same in each style: repeats, clashes, pages, changes.
              </p>
            </>
          ),
        },
        {
          label: "All together",
          title: "“Design the API for food delivery”",
          state: { diagram: "worked" },
          body: (
            <>
              <p>Go through the picture, and say for each call what happens when things go wrong:</p>
              <ol>
                <li>
                  <strong>Place an order.</strong> POST with an idempotency key. 201, or 422 with a type such as “restaurant-closed”.
                </li>
                <li>
                  <strong>Read orders.</strong> A cursor with time and id, 100 at most, only those of this caller.
                </li>
                <li>
                  <strong>Change a dish.</strong> PATCH with If-Match. 412 if somebody was faster, 428 without a version.
                </li>
                <li>
                  <strong>Monthly report.</strong> 202 and a job, or a webhook when it’s done.
                </li>
                <li>
                  <strong>Follow the courier.</strong> Server-sent events, numbered.
                </li>
                <li>
                  <strong>Between services.</strong> gRPC with a deadline of 2 seconds and a request id.
                </li>
                <li>
                  <strong>For all of them:</strong> who’s calling, how often may they (429), and what do you do when it has to change?
                </li>
              </ol>
              <p>
                Then fix five weak spots at once in <Link href="/api-design/lab#c=ship-it">the API review</Link>. The <Link href="/api-design/reference/checklist">checklist</Link> has everything on one page.
              </p>
            </>
          ),
        },
      ],
    },
  ],
  lab: {
    blurb:
      "Fourteen weak spots in one food delivery API, in REST, GraphQL and gRPC. You see the real requests, the Java code or the .proto file. Change it, and 240 cases run again at once: bad networks, impatient people, old apps and strangers with large queries.",
    items: ["One tap, two pizzas", "The list that skips an order", "200 OK, and no food is coming", "The new app is fine, the old ones crash", "One small query, a million rows", "The courier is 850 minutes away", "Three servers, and one does all the work"],
  },
  reference,
  quiz,
  footnote:
    "API design, explained visually · Status codes, headers and rules were read in the HTTP standards and in the official documentation of GraphQL, gRPC, Protocol Buffers, Spring, Stripe, GitHub and Google in December 2026. How long a trip or a report takes, and how many calls a server takes, are examples. The 240 cases run in a small model, not on real servers.",
};
