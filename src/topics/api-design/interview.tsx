import { Drill, Prose } from "@/components/content";
import type { RefSection } from "../types";

export const drill: RefSection = {
  id: "interview-drill",
  title: "Interview drill",
  description: "API design questions from backend interviews: REST, GraphQL or gRPC, idempotency keys, cursor paging, ETags, versioning, long-running work, N+1, query limits, deadlines and protobuf, each with a 30-second answer and a follow-up.",
  body: (
    <Prose>
      <p>Answer out loud first, then open the answer. Each question links to the step or lab challenge where you can see it happen.</p>

      <Drill
        q="REST, GraphQL or gRPC: which one do you take?"
        tests="Whether you ask who’s calling, and whether you name the price of each."
        follow="And if you had only one team and one app? (REST for everything. Each further style is one more thing to run, secure and explain.)"
        href="/api-design/explain#30"
        where="Explain: Look at who’s calling"
      >
        That depends on the callers. REST for partners and the public, because every tool speaks it and HTTP caches work. GraphQL when several apps of our own need different fields for many screens, but then caching, query limits and N+1 are our job. gRPC between our services,
        for many small calls and code in several languages. Many companies use all three.
      </Drill>

      <Drill
        q="The client got a timeout on “create order”. May it try again?"
        tests="Whether you know that a timeout says nothing about what happened."
        follow="Where do you store the key? (In the same database and transaction as the order. In Redis beside it, a crash in between leaves an order without a key.)"
        href="/api-design/lab#c=twice"
        where="Lab: One tap, two pizzas"
      >
        Only if the server can recognise the second try. The request or the answer may have got lost, and the client can’t tell. So the client makes an idempotency key for each action and sends the same one with every try. The server saves the key and the order in one
        transaction, with a unique constraint. If the key is there already, it sends the first answer again.
      </Drill>

      <Drill
        q="What’s the difference between safe and idempotent?"
        tests="Precise words. Many mix them up."
        follow="The second DELETE returns 404. Is it still idempotent? (Yes. It’s about the state on the server, not about the answer.)"
        href="/api-design/explain#7"
        where="Explain: Safe, idempotent, or neither"
      >
        Safe means it changes nothing: GET, HEAD. Idempotent means that doing it twice leaves the same state as doing it once: all the safe ones, and PUT and DELETE. POST is neither. PATCH isn’t promised to be idempotent, but “set to 950” is, and “add 50” isn’t.
      </Drill>

      <Drill
        q="Offset or cursor paging?"
        tests="Whether you name both problems of offset: speed and moving rows."
        follow="Two rows have the same timestamp. What now? (Sort and compare by time and id together. The id decides between equal times.)"
        href="/api-design/lab#c=pages"
        where="Lab: The list that skips an order"
      >
        A cursor for anything that grows or changes. With offset, the database reads and drops all skipped rows, and when something is added or deleted, rows are shown twice or never. A cursor holds the place of the last row and an index leads there. The price: no jump to page 80
        and no cheap total. For a small admin table, offset is fine.
      </Drill>

      <Drill
        q="Two people edit the same thing. How do you stop them from overwriting each other?"
        tests="Whether you carry the version through the API, and don’t only say “@Version”."
        follow="Why not lock it? (The lock would live as long as a person thinks. They go to lunch, and nobody can work.)"
        href="/api-design/lab#c=lost"
        where="Lab: Two managers edit one menu"
      >
        With versions. Each answer has an ETag. Whoever saves sends it back in If-Match, and the server updates only if the version is still the same. Otherwise 412, and the client loads it again. If the header is missing, 428, so that old scripts can’t go around it.
      </Drill>

      <Drill
        q="Which status codes do you use, and what’s in the body?"
        tests="Whether you see that code, retry and alarm all hang on it."
        follow="409 or 422? (409 when it clashes with the current state and may work later. 422 when I can read the request, but can’t do what it says.)"
        href="/api-design/explain#4"
        where="Explain: Whose turn is it now?"
      >
        4xx if the caller has to change something, 5xx if it’s us. In detail 400, 401, 403, 404, 409, 422, 429, 500 and 503, the last ones with Retry-After where it helps. The body is problem+json: a type that programs can check, and a sentence for people. Never 200 with an error
        in it, and never a stack trace.
      </Drill>

      <Drill
        q="How do you change an API without breaking old clients?"
        tests="Whether you reach for /v2 at once, or first try to add."
        follow="When can you remove the old field? (When the counter per caller says that nobody reads it, or on a date that was promised long before.)"
        href="/api-design/lab#c=change"
        where="Lab: The new app is fine, the old ones crash"
      >
        I add and don’t take away: the new field stands beside the old one, clients move over, and I count who still uses the old one. Deprecation and Sunset headers and a mail announce the end. Only when a change is too big for that, there’s a new version, in the path, because it’s easy
        to see and to route.
      </Drill>

      <Drill
        q="A report takes four minutes. How does the endpoint look?"
        tests="Whether you raise the timeout, or change the shape of the call."
        follow="The user clicks twice. (The second POST finds the running job for the same month, and gets the same address.)"
        href="/api-design/lab#c=export"
        where="Lab: The report that never arrives"
      >
        POST /reports answers 202 at once, with the address of a job. A worker builds the report, and the client asks the job, as often as Retry-After says. At the end there’s a link to the file. For servers of partners I’d also offer a webhook. The job is stored before the 202 goes
        out, so a restart doesn’t lose it.
      </Drill>

      <Drill
        q="Polling, server-sent events or WebSocket?"
        tests="Whether you ask in which direction the news flows, and whether you do the sum."
        follow="What happens after a lost connection? (SSE sends Last-Event-ID by itself, and the server goes on from there. With a WebSocket I have to build that.)"
        href="/api-design/lab#c=live"
        where="Lab: Where’s my courier?"
      >
        If a delay of 30 seconds is fine, polling. It’s the simplest. If only the server has news, server-sent events: normal HTTP, and the browser connects again by itself. WebSocket if both sides talk all the time, such as in a chat. And I’d do the sum: 50,000 people who ask every
        second are 50,000 requests a second.
      </Drill>

      <Drill
        q="What is the N+1 problem in GraphQL, and how do you solve it?"
        tests="Whether you know the DataLoader, and why it lives for one request."
        follow="Why not one loader for the whole server? (It would show old data, and data that was loaded with somebody else’s rights.)"
        href="/api-design/lab#c=nplus"
        where="Lab: 21 queries for one list"
      >
        GraphQL calls the method for a field once per parent. 20 restaurants with reviews are 21 queries. A DataLoader collects the ids of all 20 and runs one query with IN. In Spring that’s @BatchMapping. A fixed JOIN would load the reviews even for those who didn’t ask.
      </Drill>

      <Drill
        q="How do you protect a public GraphQL endpoint?"
        tests="Whether you see that one call can cost a million rows."
        follow="Isn’t a depth limit enough? (No. 100 × 100 × 100 is only three levels deep.)"
        href="/api-design/lab#c=deep"
        where="Lab: One small query, a million rows"
      >
        I work out the cost before I run a query. For that, every list needs “first”, with 100 at most. What’s above the limit is refused. I also limit depth, aliases and time, and count points per hour instead of calls. If only our own apps call it, I allow only known queries.
        Permissions are checked where the data is loaded.
      </Drill>

      <Drill
        q="What happens in gRPC if you don’t set a deadline?"
        tests="Whether you know the default, and what DEADLINE_EXCEEDED doesn’t tell you."
        follow="After DEADLINE_EXCEEDED, may I try again? (Only with a request id that the server knows, because the work may be done.)"
        href="/api-design/lab#c=deadline"
        where="Lab: One map server hangs, and everybody waits"
      >
        The call can wait for ever, and everybody in front of it as well. So the first caller sets a deadline, and gRPC passes on what’s left. In Java that works as long as the next call is made in the same context. When the time is over, everybody stops, and nobody works for a caller
        who has gone.
      </Drill>

      <Drill
        q="How do you change a protobuf message?"
        tests="Whether you know that only the number is sent."
        follow="Why does an enum start with UNSPECIFIED? (0 is what you read when nothing was set. If 0 were “delivered”, every forgotten field would mean delivered.)"
        href="/api-design/lab#c=proto"
        where="Lab: The courier is 850 minutes away"
      >
        New fields get new numbers, and old readers skip them. A number is never used again, because old programs and stored messages still read it with the old meaning, without any error. When I remove a field, I reserve its number and its name. I don’t change types.
      </Drill>

      <Drill
        q="Your gRPC service has ten pods on Kubernetes, and only one is busy. Why?"
        tests="Whether you know that a Service spreads connections."
        follow="And after scaling up, the new pods stay idle? (The client only looks up addresses when it connects. A maximum connection age makes it do that.)"
        href="/api-design/lab#c=balance"
        where="Lab: Three servers, and one does all the work"
      >
        gRPC sends all calls through one long HTTP/2 connection, and a normal Service picks a pod when a connection is opened. So one pod gets everything. Either the client spreads the calls itself, with a headless Service and round robin, or a proxy that understands HTTP/2 does,
        such as Envoy or a service mesh.
      </Drill>

      <Drill
        q="Design the API for a food delivery service. You have 40 minutes."
        tests="The order: uses, things, calls, what if. And whether you get to “what if” at all."
        follow="A partner wants all orders of last year. (A job with 202 and a file, not 9,000 pages.)"
        href="/api-design/explain#31"
        where="Explain: “Design the API for food delivery”"
      >
        First I ask who calls it, and agree on four uses. Then the things: restaurants, dishes, orders, couriers. Then the calls with input, output and errors, in ten minutes. The rest of the time goes to the hard part: the order that comes twice, the list that moves, the two managers,
        the report that takes minutes, live news, limits, and how it changes later.
      </Drill>
    </Prose>
  ),
};
