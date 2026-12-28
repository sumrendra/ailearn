/** The maps of the API course: who relies on what, and which way calls go. How they are drawn: ../cards.ts */
import { CardsPlayer, b, uses, type Diagram } from "../cards.ts";
import type { EngineOptions } from "../types.ts";

export const DIAGRAMS = {
  promise: {
    title: "One food delivery API. Who relies on it?",
    boxes: [
      b("new", 20, 50, 190, "Our app, version 8", ["updated this week"]),
      b("old", 20, 130, 190, "Our app, version 5", ["not updated for a year"], { tone: "new", tag: "still out there" }),
      b("cash", 20, 210, 190, "A cash system", ["written by a partner"], { tone: "new", tag: "you can’t see its code" }),
      b("cour", 20, 290, 190, "Courier app", ["often without network"]),
      b("api", 300, 140, 160, "The API", ["the promise:", "names, fields, codes,", "what a repeat does"], { tone: "ok" }),
      b("in", 540, 150, 160, "Behind it", ["services, tables, code", "change them any day"], { tone: "dim" }),
    ],
    links: [uses("new", "api"), uses("old", "api"), uses("cash", "api"), uses("cour", "api"), uses("api", "in")],
    verdict: "What’s behind the API is yours. What’s in front of it belongs to programs that you can’t see and can’t update. So the promise has to be right first.",
  },
  names: {
    title: "Name the things. The method says what happens to them",
    boxes: [
      b("t", 20, 60, 200, "/v1/orders", ["all orders of this caller"]),
      b("o", 20, 165, 200, "/v1/orders/7714", ["one order"]),
      b("i", 20, 270, 200, "/v1/orders/7714/items", ["what’s in that order"]),
      b("g", 270, 60, 200, "GET", ["read, changes nothing"]),
      b("p", 500, 60, 200, "POST", ["add one: 201, and", "Location: …/7714"]),
      b("pa", 270, 165, 200, "PATCH", ["change some fields"]),
      b("d", 500, 165, 200, "DELETE", ["gone: 204, no body"]),
      b("c", 270, 270, 430, "An action that isn’t just a field?", ["POST /v1/orders/7714/cancellation", "it’s a thing as well: with a time, a reason, a state"], { tone: "new", tag: "cancel, refund, approve" }),
    ],
    links: [uses("t", "g"), uses("o", "pa")],
    verdict: "Not /getOrders or /cancelOrder?id=7714. Then a caller who knows one part of your API can guess the rest.",
  },
  rename: {
    title: "The price gets a currency, so “price” becomes “amount”",
    boxes: [
      b("was", 20, 60, 300, "Before", ["{ \"id\": \"7714\",", "  \"price\": 12.5,", "  \"status\": \"cooking\" }"]),
      b("is", 400, 60, 300, "From today on", ["{ \"id\": \"7714\",", "  \"amount\": { \"cents\": 1250, … },", "  \"status\": \"picked_up\" }"]),
      b("v8", 20, 220, 200, "Our app, version 8", ["reads “amount”"]),
      b("v5", 260, 220, 200, "Our app, version 5", ["reads “price”"]),
      b("cash", 500, 220, 200, "A cash system", ["knows four statuses"]),
    ],
    links: [uses("was", "is")],
    verdict: "The server is updated on Monday morning, in one go. The programs that call it aren’t.",
  },
  "rename-no": {
    title: "One small rename, two programs down",
    boxes: [
      b("was", 20, 60, 300, "Before", ["{ \"id\": \"7714\",", "  \"price\": 12.5,", "  \"status\": \"cooking\" }"], { tone: "dim" }),
      b("is", 400, 60, 300, "From today on", ["{ \"id\": \"7714\",", "  \"amount\": { \"cents\": 1250, … },", "  \"status\": \"picked_up\" }"]),
      b("v8", 20, 220, 200, "Our app, version 8", ["12.50 euros"], { tone: "ok" }),
      b("v5", 260, 220, 200, "Our app, version 5", ["“price”? it’s not there", "shows an empty screen"], { tone: "bad", tag: "field gone" }),
      b("cash", 500, 220, 200, "A cash system", ["“picked_up”? never heard", "stops with an error"], { tone: "bad", tag: "new value" }),
    ],
    links: [uses("is", "v8"), uses("is", "v5", undefined, "bad"), uses("is", "cash", undefined, "bad")],
    verdict: "Taking a field away breaks everybody who reads it. A new value breaks those who thought they knew them all.",
  },
  safe: {
    title: "Which changes can old programs live with?",
    boxes: [
      b("a", 20, 60, 215, "Safe", ["a new endpoint", "a new optional parameter", "a new field in the answer"], { tone: "ok", tag: "go ahead" }),
      b("m", 252, 60, 215, "It depends", ["a new value in a list", "a stricter check", "another order of rows", "another default"], { tone: "new", tag: "ask first who relies on it" }),
      b("x", 485, 60, 215, "Breaks somebody", ["remove or rename a field", "another type or meaning", "a new required field", "another status code"], { tone: "bad", tag: "needs a plan" }),
      b("u", 20, 220, 330, "Your half of the deal", ["say from the start: more fields and more", "values may come", "never change what a field means"], { tone: "dim" }),
      b("c", 370, 220, 330, "The caller’s half of the deal", ["skip fields that you don’t know", "have a plan for a value you don’t know", "don’t build on things that nobody promised"], { tone: "dim" }),
    ],
    verdict: "Adding is safe, taking away isn’t. And if enough people use an API, somebody relies on everything it does, also on what you never wrote down.",
  },
  expand: {
    title: "Add the new one, move everybody, then remove the old one",
    boxes: [
      b("a", 20, 70, 205, "1. Add", ["\"price\": 12.5", "\"amount\": { cents, currency }", "both, with the same value"], { tone: "ok", tag: "today" }),
      b("m", 258, 70, 205, "2. Move", ["new apps read “amount”", "count who still reads “price”", "Deprecation, Sunset, a mail"], { tone: "new", tag: "for months" }),
      b("r", 495, 70, 205, "3. Remove", ["when the counter stays", "near zero, or on the", "day you promised"], { tag: "last", tone: "dim" }),
      b("v", 20, 225, 443, "Too much has changed? A new version beside the old one", ["/v2/orders/7714        in the path: easy to see, most common", "X-API-Version: 2       in a header: the address stays the same", "Stripe-Version: 2026-12-16.endive   by date, for each customer"]),
      b("g", 495, 225, 205, "In GraphQL", ["no versions: add fields,", "mark old ones with", "@deprecated"]),
    ],
    links: [uses("a", "m"), uses("m", "r")],
    verdict: "Each version you keep is code that you test and run for years. So most changes should go the way on top, and a new version is for the rare big one.",
  },
  grpc: {
    title: "gRPC: one file describes the call, and both sides get their code from it",
    boxes: [
      b("f", 250, 50, 220, "dispatch.proto", ["service Dispatch {", "  rpc AssignCourier(Order)", "    returns (Courier); }"], { tone: "new", tag: "the contract" }),
      b("c", 20, 190, 190, "Order service (Java)", ["dispatch", "  .assignCourier(order)"]),
      b("s", 510, 190, 190, "Dispatch (Go)", ["func AssignCourier(…)"]),
      b("k", 20, 275, 680, "Four kinds of calls", ["one question, one answer · one question, a stream of answers", "a stream of questions, one answer · two streams at the same time"], { tone: "dim" }),
    ],
    links: [uses("f", "c", "makes the client"), uses("f", "s", "makes the server"), uses("c", "s", "HTTP/2, small binary messages", "ok")],
    verdict: "It looks like a method call, and that’s the danger: it’s still a network in between. It can be slow, it can fail, and it can run twice.",
  },
  wire: {
    title: "What’s really sent: numbers and values, no names",
    boxes: [
      b("n", 20, 60, 300, "Dispatch, new version", ["int32 distance_m = 4;", "// eta_minutes had number 4 before"]),
      b("w", 250, 175, 220, "On the wire", ["1: 88    4: 850    5: 1"], { tone: "new" }),
      b("o", 400, 270, 300, "Our app, old version", ["int32 eta_minutes = 4;"]),
    ],
    links: [uses("n", "w"), uses("w", "o")],
    verdict: "The new version wants to say: 850 metres away.",
  },
  "wire-no": {
    title: "Number 4 means two things at the same time",
    boxes: [
      b("n", 20, 60, 300, "Dispatch, new version", ["int32 distance_m = 4;", "// eta_minutes had number 4 before"], { tone: "bad", tag: "number used again" }),
      b("w", 250, 175, 220, "On the wire", ["1: 88    4: 850    5: 1"]),
      b("o", 400, 270, 300, "Our app, old version", ["“Your courier is 850 minutes away”"], { tone: "bad", tag: "no error, just wrong" }),
    ],
    links: [uses("n", "w"), uses("w", "o", undefined, "bad")],
    verdict: "Both are whole numbers, so nothing fails and nothing is logged. The reader simply gives the number its old meaning.",
  },
  deadline: {
    title: "One deadline for the whole way: 2 seconds",
    boxes: [
      b("a", 20, 60, 140, "App", ["waits 2.5 s"]),
      b("b", 215, 60, 150, "API", ["sets 2 s"], { tone: "ok", tag: "starts the clock" }),
      b("d", 420, 60, 130, "Dispatch", ["works 0.6 s"], { tone: "ok", tag: "2.0 s left" }),
      b("m", 590, 60, 110, "Maps", ["hangs"], { tone: "bad", tag: "1.4 s left" }),
      b("e", 20, 175, 330, "After 2 seconds", ["everybody stops at the same moment", "the API gets DEADLINE_EXCEEDED"], { tone: "ok" }),
      b("n", 370, 175, 330, "Without a deadline, the default", ["Maps hangs, so Dispatch waits,", "so the API waits, so all orders wait"], { tone: "bad" }),
      b("r", 20, 270, 680, "“Too late” isn’t “not done”", ["UNAVAILABLE: try again, a little later, with the same request id", "DEADLINE_EXCEEDED: the work may be done. Ask first, or send the same request id"], { tone: "new" }),
    ],
    links: [uses("a", "b"), uses("b", "d"), uses("d", "m")],
    verdict: "gRPC passes on what’s left of the time, not the 2 seconds. So even the last one knows when nobody is waiting.",
  },
  pinned: {
    title: "Three servers behind a normal Kubernetes Service",
    boxes: [
      b("a", 20, 160, 170, "Order service", ["3,000 calls a second", "over gRPC"]),
      b("s", 285, 160, 150, "Service", ["picks a server"]),
      b("p1", 530, 70, 170, "Dispatch 1", ["takes 1,500 a second"]),
      b("p2", 530, 165, 170, "Dispatch 2", ["takes 1,500 a second"]),
      b("p3", 530, 260, 170, "Dispatch 3", ["takes 1,500 a second"]),
    ],
    links: [uses("a", "s"), uses("s", "p1"), uses("s", "p2"), uses("s", "p3")],
    verdict: "Together they can take 4,500 calls a second. That should be enough for 3,000.",
  },
  "pinned-no": {
    title: "One connection, so one server",
    boxes: [
      b("a", 20, 160, 170, "Order service", ["3,000 calls a second", "in 1 connection"]),
      b("s", 285, 160, 150, "Service", ["picked once, at", "the connection"]),
      b("p1", 530, 70, 170, "Dispatch 1", ["gets all 3,000"], { tone: "bad", tag: "full" }),
      b("p2", 530, 165, 170, "Dispatch 2", ["0 calls"], { tone: "dim" }),
      b("p3", 530, 260, 170, "Dispatch 3", ["0 calls"], { tone: "dim" }),
    ],
    links: [uses("a", "s"), uses("s", "p1", undefined, "bad")],
    verdict: "gRPC sends all calls through one HTTP/2 connection and keeps it open. The Service only chooses when one is opened.",
  },
  which: {
    title: "Who calls you? That decides more than taste",
    boxes: [
      b("p", 20, 60, 215, "Strangers and partners", ["any language, any tool", "caches, curl, a browser"], { kind: "outside" }),
      b("a", 252, 60, 215, "Your own apps", ["many different screens,", "each with other fields"], { kind: "outside, but yours" }),
      b("s", 485, 60, 215, "Your own services", ["many small calls,", "in five languages"], { kind: "inside" }),
      b("r", 20, 185, 215, "REST", ["everybody knows it", "HTTP caches work", "− many trips, or too much"], { tone: "ok" }),
      b("g", 252, 185, 215, "GraphQL", ["one trip, only what’s needed", "− caching, limits, N+1", "  are your job now"], { tone: "ok" }),
      b("c", 485, 185, 215, "gRPC", ["small, fast, streams, code", "− browsers need a proxy", "− hard to read by eye"], { tone: "ok" }),
      b("n", 20, 295, 680, "Nobody waits for an answer?", ["Then it isn’t a call at all: a webhook to the outside, a queue or Kafka on the inside"], { tone: "dim" }),
    ],
    links: [uses("p", "r"), uses("a", "g"), uses("s", "c")],
    verdict: "Many companies use all three. With one app and one team, REST does everything here, and that’s a good answer, too.",
  },
  worked: {
    title: "“Design the API for a food delivery service”",
    boxes: [
      b("app", 20, 105, 140, "Our apps", ["customers, couriers"]),
      b("par", 20, 275, 140, "Partners", ["use REST as well"]),
      b("rest", 235, 50, 255, "REST /v1", ["POST /orders     with a key", "GET /orders      with a cursor", "PATCH /dishes/7  with If-Match", "POST /reports    202 and a job"], { tone: "ok" }),
      b("live", 235, 187, 255, "GET /orders/7714/events", ["server-sent events"], { tone: "ok" }),
      b("hook", 235, 268, 255, "Webhooks", ["“order placed”, signed,", "sent again until it’s taken"], { tone: "ok" }),
      b("ord", 560, 80, 140, "Orders"),
      b("dis", 560, 175, 140, "Dispatch", ["2 s deadline"]),
      b("kaf", 560, 275, 140, "Kafka", ["what happened"]),
    ],
    links: [uses("app", "rest"), uses("app", "live"), uses("hook", "par"), uses("rest", "ord"), uses("ord", "dis", "gRPC"), uses("dis", "kaf"), uses("kaf", "live"), uses("kaf", "hook")],
    verdict: "Four endpoints, and each one has its answer to “what if”: called twice, changed while I read, edited by two people, takes four minutes.",
  },
} satisfies Record<string, Diagram>;

export type DiagramId = keyof typeof DIAGRAMS;
export const DIAGRAM_IDS = Object.keys(DIAGRAMS) as DiagramId[];

export class ApiCardsScene extends CardsPlayer<DiagramId> {
  constructor(options?: EngineOptions) {
    super(DIAGRAMS, "promise", options);
  }
}
