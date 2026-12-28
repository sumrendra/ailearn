import Link from "next/link";
import type { ReactNode } from "react";
import { Callout, Prose } from "@/components/content";
import type { RefSection } from "../types";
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

const b = (s: string) => <strong>{s}</strong>;
const c = (s: string) => <code>{s}</code>;

export const reference: RefSection[] = [
  drill,
  {
    id: "checklist",
    title: "The checklist",
    description: "One page to go through before an API goes out, or in the last ten minutes of an API design interview: repeats, clashes, lists, errors, changes, long work, limits and access.",
    body: (
      <Prose>
        <p>For each endpoint, one question at a time. If you can’t answer one, that’s where the interviewer will ask.</p>
        <Table
          head={["Question", "A good answer"]}
          rows={[
            [b("What if it arrives twice?"), "Nothing happens the second time (PUT, DELETE), or there’s an idempotency key (POST)"],
            [b("What if two people do it at once?"), "ETag and If-Match: 412 if it has changed, 428 if the version is missing"],
            [b("How long can the list get?"), "A cursor from the first day, a stable order with the id at the end, 100 per page at most"],
            [b("How long can it take?"), "Below the limit of your gateway. Longer work: 202 and a job"],
            [b("What if it fails?"), "4xx: the caller changes something. 5xx: try again later. problem+json with a type"],
            [b("Who may do it?"), "The caller comes from the login. The right is checked for this one thing, not only for the endpoint"],
            [b("How often?"), "A limit per caller, 429 with Retry-After. In GraphQL, by cost and not by calls"],
            [b("How does it change?"), "Add beside the old one, move, count, remove. Say from the start that more fields and values will come"],
            [b("Who still uses it?"), "A number per caller and field or version. Without it, you’ll never dare to remove anything"],
            [b("How do others find out how it works?"), "An OpenAPI file, a GraphQL schema or a .proto file in the repository. The build compares it with the last version"],
          ]}
        />
      </Prose>
    ),
  },
  {
    id: "status-codes",
    title: "Status codes, HTTP and gRPC",
    description: "Which HTTP status code for which error, the gRPC code that belongs to it, and whether the caller should try again: 400, 401, 403, 404, 409, 412, 422, 428, 429, 500, 503 and 504.",
    body: (
      <Prose>
        <Table
          head={["HTTP", "gRPC", "It means", "Try again?"]}
          rows={[
            [c("200"), c("OK"), "Done, here it is", ""],
            [c("201"), c("OK"), "Made something new. Its address is in Location", ""],
            [c("202"), c("OK"), "Accepted, not done yet. Look at the job", "Ask the job"],
            [c("204"), c("OK"), "Done, nothing to say. Often after DELETE", ""],
            [c("304"), "", "Nothing has changed since your ETag. No body", ""],
            [c("400"), c("INVALID_ARGUMENT"), "I can’t read this, or a value is wrong", "No"],
            [c("401"), c("UNAUTHENTICATED"), "I don’t know who you are", "After logging in"],
            [c("403"), c("PERMISSION_DENIED"), "I know you, and you may not", "No"],
            [c("404"), c("NOT_FOUND"), "Not there. Also used when somebody shouldn’t learn that it exists", "No"],
            [c("409"), <>{c("ALREADY_EXISTS")}, {c("ABORTED")}</>, "It clashes with how things are now", "After looking again"],
            [c("412"), <>{c("ABORTED")}</>, "It has changed since you looked (If-Match)", "After loading it again"],
            [c("422"), c("FAILED_PRECONDITION"), "I can read it, but it can’t be done: the restaurant is closed", "Not until something changes"],
            [c("428"), "", "Send a version with this change", "With If-Match"],
            [c("429"), c("RESOURCE_EXHAUSTED"), "Too many requests", "After Retry-After"],
            [c("500"), <>{c("INTERNAL")}, {c("UNKNOWN")}</>, "A bug on our side", "Perhaps once, if it’s idempotent"],
            [c("503"), c("UNAVAILABLE"), "Not now", "Yes, with growing pauses"],
            [c("504"), c("DEADLINE_EXCEEDED"), "Took too long. The work may be done all the same", "Only if it’s idempotent, or with a key"],
          ]}
        />
        <Callout title="The pairs aren’t an exact match">Google’s own gateway turns FAILED_PRECONDITION into 400, for example. What matters is that you use a code the same way everywhere in your API.</Callout>
      </Prose>
    ),
  },
  {
    id: "methods",
    title: "HTTP methods",
    description: "GET, HEAD, QUERY, PUT, DELETE, PATCH and POST: which are safe, which are idempotent, and what a client may repeat by itself.",
    body: (
      <Prose>
        <Table
          head={["Method", "For", "Safe", "Idempotent", "Good to know"]}
          rows={[
            [c("GET"), "Read", "yes", "yes", "Can be cached. Never let it change anything: browsers fetch links in advance"],
            [c("HEAD"), "Read only the headers", "yes", "yes", "Is it there, and how large is it?"],
            [c("QUERY"), "Read, with a body", "yes", "yes", "For long searches. A standard since June 2026 (RFC 10008), so check that your tools know it"],
            [c("PUT"), "Put this whole thing here", "no", "yes", "What you leave out is gone"],
            [c("DELETE"), "Remove", "no", "yes", "The second one may answer 404"],
            [c("PATCH"), "Change a part", "no", "not promised", "Merge patch: null deletes a field, leaving it out keeps it"],
            [c("POST"), "Add one, or do something", "no", "no", "Needs an idempotency key"],
          ]}
        />
        <p>
          A client shouldn’t repeat a call by itself if it isn’t idempotent, unless it has another way to know that this is all right. An idempotency key is that other way. <Link href="/api-design/explain#7">See what a repeat does →</Link>
        </p>
      </Prose>
    ),
  },
  {
    id: "headers",
    title: "Headers that solve a problem",
    description: "Idempotency-Key, ETag, If-Match, If-None-Match, Retry-After, Location, Deprecation, Sunset, RateLimit and Last-Event-ID: what each one is for, and whether it’s a finished standard.",
    body: (
      <Prose>
        <Table
          head={["Header", "Who sends it", "What for", "Standard"]}
          rows={[
            [c("Idempotency-Key"), "Client", "The same key with every try of one action", "A draft. Widely used, for example by Stripe"],
            [c("ETag"), "Server", "The version of this answer", "RFC 9110"],
            [c("If-Match"), "Client", "Change it only if it’s still this version. Else 412", "RFC 9110"],
            [c("If-None-Match"), "Client", "Send it only if it has changed. Else 304", "RFC 9110"],
            [c("Location"), "Server", "Where the new thing is, or the job", "RFC 9110"],
            [c("Retry-After"), "Server", "Come back in so many seconds, or at this time", "RFC 9110"],
            [c("RateLimit"), "Server", "How much is left, and when it fills up again", "A draft. Many APIs still have X-RateLimit-… of their own"],
            [c("Deprecation"), "Server", "Old since this moment, in Unix seconds: @1798416000", "RFC 9745"],
            [c("Sunset"), "Server", "May be gone after this date", "RFC 8594"],
            [c("Last-Event-ID"), "Browser, by itself", "The last event it has seen, after a lost connection", "HTML standard"],
          ]}
        />
      </Prose>
    ),
  },
  {
    id: "changes",
    title: "What you may change",
    description: "Which API changes are safe and which break old callers, side by side for JSON over REST, GraphQL and Protocol Buffers.",
    body: (
      <Prose>
        <Table
          head={["Change", "REST with JSON", "GraphQL", "Protobuf"]}
          rows={[
            ["Add a field to the answer", "Safe, if readers skip what they don’t know", "Safe, nobody gets it without asking", "Safe, with a new number"],
            ["Add an optional field to the request", "Safe", "Safe", "Safe"],
            ["Add a required field to the request", b("Breaks"), b("Breaks"), "There are none in proto3. A new check in the code breaks callers all the same"],
            ["Rename a field", b("Breaks"), b("Breaks"), "Fine in the binary form, breaks JSON and the source code"],
            ["Remove a field", b("Breaks"), "Breaks whoever asks for it. You can count them", "Reserve its number and its name"],
            ["Change a type", b("Breaks"), b("Breaks"), "Don’t"],
            ["Add a value to a list (enum)", "Can break strict readers", "Can break strict readers", "Can surprise old readers. 0 is always UNSPECIFIED"],
            ["Change a default or a meaning", b("Breaks, without an error"), b("Breaks, without an error"), b("Breaks, without an error")],
          ]}
        />
        <Callout title="Let the build check it">Tools compare the new description with the last one and stop the build: openapi-diff or oasdiff for OpenAPI, GraphQL Inspector for a schema, buf breaking for .proto files. They can’t see the last row, so a person still has to look.</Callout>
      </Prose>
    ),
  },
  {
    id: "live-updates",
    title: "Five ways to deliver news",
    description: "Polling, long polling, server-sent events, WebSocket and webhooks compared: direction, delay, what happens after a lost connection, and when to use which.",
    body: (
      <Prose>
        <Table
          head={["Way", "Direction", "Delay", "After a lost connection", "Use it for"]}
          rows={[
            [b("Polling"), "Client asks", "Half the interval on average", "Nothing to do", "A job, a list, anything that may be 30 seconds old"],
            [b("Long polling"), "Client asks, server waits", "Small", "Ask again, from the last cursor", "When nothing else gets through"],
            [b("Server-sent events"), "Server to client", "Small", "The browser connects again and sends Last-Event-ID", "News, progress, words of a language model"],
            [b("WebSocket"), "Both", "Small", "You build it", "Chat, games, editing together"],
            [b("Webhook"), "Server to server", "Small", "The sender tries again. The receiver sees doubles", "Partners"],
          ]}
        />
        <ul>
          <li>Do the sum first: people divided by the interval is the number of requests a second. 50,000 people every 30 seconds are about 1,700.</li>
          <li>With HTTP/1.1, a browser opens only six connections to one address, and each open tab with a stream takes one. HTTP/2 allows about 100 streams in one connection.</li>
          <li>Open lines move slowly in a release: when a server stops, all its clients connect again at once. Let them wait a random moment.</li>
          <li>News arrives at any server, but the line is open at one. Redis or Kafka in between tells them all.</li>
        </ul>
      </Prose>
    ),
  },
  {
    id: "rest-graphql-grpc",
    title: "REST, GraphQL and gRPC side by side",
    description: "REST, GraphQL and gRPC compared for interviews: callers, contract, caching, errors, streaming, versions, load balancing and the typical mistake of each.",
    body: (
      <Prose>
        <Table
          head={["", "REST", "GraphQL", "gRPC"]}
          rows={[
            [b("Best for"), "Partners, the public, simple cases", "Several own apps with many screens", "Between your own services"],
            [b("Who picks the fields"), "The server", "The caller", "The server"],
            [b("Contract"), "OpenAPI, if you write it", "The schema, always there", "The .proto file, always there"],
            [b("On the wire"), "Mostly JSON, HTTP of any version", "JSON, one address", "Protobuf, HTTP/2"],
            [b("Caches"), "Browser and CDN", "In the app, by id. A CDN only with trusted documents", "None built in"],
            [b("Errors"), "Status code and problem+json", "Partly data, partly errors", "16 fixed codes and OK"],
            [b("Streams"), "Server-sent events beside it", "Subscriptions", "Built in, both ways"],
            [b("Changes"), "Add, or /v2", "Add, and @deprecated", "Add with new numbers"],
            [b("Browser"), "Yes", "Yes", "Only gRPC-Web, through a proxy"],
            [b("Typical mistake"), "200 with an error inside", "No limit on the cost of a query", "No deadline"],
          ]}
        />
        <p>
          A common picture: REST at the edge for partners, GraphQL in front of the own apps, gRPC behind both. <Link href="/api-design/explain#30">How to argue for it →</Link>
        </p>
      </Prose>
    ),
  },
  {
    id: "symptoms",
    title: "From symptom to cause",
    description: "Common API problems and where to look: duplicate orders, missing rows in a list, lost changes, 504 errors, N+1 queries, one busy gRPC pod, and what to do about each.",
    body: (
      <Prose>
        <Table
          head={["You see", "Often it’s", "Do this"]}
          rows={[
            ["Two orders, seconds apart, same content", "A repeat after a timeout", <Link key="a" href="/api-design/explain#6">An idempotency key</Link>],
            ["A partner’s total is a little too high or too low", "OFFSET paging while rows come and go", <Link key="b" href="/api-design/explain#11">A cursor with time and id</Link>],
            ["“I changed that yesterday, and it’s back”", "A PUT with an old copy", <Link key="c" href="/api-design/explain#9">ETag and If-Match</Link>],
            ["No errors in the monitoring, but complaints", "200 with an error inside. Or GraphQL, where errors come with 200", <Link key="d" href="/api-design/explain#4">Real codes. Count “errors” in GraphQL</Link>],
            ["504 on one endpoint, and the server is busy with it", "Work that’s longer than the gateway waits", <Link key="e" href="/api-design/explain#16">202 and a job</Link>],
            ["One GraphQL query, hundreds of small SELECTs", "N+1", <Link key="f" href="/api-design/explain#23">A DataLoader for each request</Link>],
            ["The database is full, with few requests", "One query with nested lists", <Link key="g" href="/api-design/explain#24">Limit the cost before running it</Link>],
            ["All services hang because one does", "No deadline", <Link key="h" href="/api-design/explain#28">One deadline, passed on</Link>],
            ["One of ten gRPC pods is hot", "One connection behind a normal Service", <Link key="i" href="/api-design/explain#29">Spread the calls, not the connections</Link>],
            ["Strange values after a release, and no error", "A field number that was used again", <Link key="j" href="/api-design/explain#27">New number, reserve the old one</Link>],
          ]}
        />
      </Prose>
    ),
  },
];
