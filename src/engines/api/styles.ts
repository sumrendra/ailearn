/**
 * The second half of the API Lab: long work, live news, GraphQL and gRPC in the same food delivery API.
 * How the problems work: see rest.ts.
 */
import { dice } from "../design/kit.ts";
import { good, opts, text, wrong, type ApiProblem, type Setting, type Step } from "./kit.ts";

export const T = {
  way: { key: "way", label: "The caller", options: [["wait", "waits for the report"], ["long", "waits up to 10 minutes"], ["job", "gets 202 and a job to ask about"]] },
  again: { key: "again", label: "A second click", options: [["new", "starts a second report"], ["same", "gets the job that’s running"]] },
  ask: { key: "ask", label: "It asks how far it is", options: [["fast", "every second"], ["told", "when Retry-After says so"]] },
  live: { key: "live", label: "How news gets to the app", options: [["poll30", "it asks every 30 seconds"], ["poll1", "it asks every second"], ["sse", "one open stream (SSE)"], ["ws", "a WebSocket"]] },
  back: { key: "back", label: "After a lost connection", options: [["now", "it starts with what comes next"], ["last", "it goes on after the last event"]] },
  calls: { key: "calls", label: "The home screen is loaded with", options: [["row", "7 calls, one after the other"], ["side", "7 calls, side by side where possible"], ["bff", "one call, made for this screen"], ["graph", "one GraphQL query"]] },
  fields: { key: "fields", label: "It gets", options: [["all", "everything there is"], ["need", "only what it shows"]] },
  load: { key: "load", label: "Reviews are loaded", options: [["each", "for each restaurant on its own"], ["join", "always, with a JOIN"], ["batch", "for all of them at once (batch)"]] },
  scope: { key: "scope", label: "The loader remembers rows", options: [["app", "for as long as the server runs"], ["request", "for one request"]] },
  cap: { key: "cap", label: "A query is stopped when", options: [["none", "never"], ["time", "it runs for 10 seconds"], ["depth", "it’s more than 5 levels deep"], ["known", "it’s not on our own list"], ["cost", "it could return over 10,000 rows"]] },
  first: { key: "first", label: "How many rows of a list", options: [["free", "the caller may leave it out"], ["must", "must be said, at most 100"]] },
  number: { key: "number", label: "The new field’s number", options: [["reuse", "4, it’s free now"], ["close", "all renumbered, without a gap"], ["next", "7, and 4 is reserved"]] },
  zero: { key: "zero", label: "The first status, number 0", options: [["real", "DELIVERED"], ["unknown", "STATUS_UNSPECIFIED"]] },
  out: { key: "out", label: "The new version goes out", options: [["rolling", "one server after the other"], ["together", "all at the same moment"]] },
  limit: { key: "limit", label: "Deadline", options: [["none", "none, the default"], ["each", "5 seconds in every service"], ["pass", "2 seconds, passed on"]] },
  tries: { key: "tries", label: "When a call fails", options: [["all", "try again, whatever it was"], ["never", "give up"], ["id", "try again in time, with an id"]] },
  lb: { key: "lb", label: "Who spreads the calls", options: [["service", "a normal Kubernetes Service"], ["more", "the same, with ten servers"], ["client", "the client (round robin)"], ["proxy", "a proxy that knows HTTP/2"]] },
  age: { key: "age", label: "A connection lives", options: [["ever", "for ever"], ["five", "five minutes at most"]] },
} satisfies Record<string, Setting>;

/* ------------------------------------------------------------------ 6. long work */
export const exportJob: ApiProblem = {
  id: "export",
  title: "The report that never arrives",
  pattern: "Long work · “the request takes four minutes. What now?”",
  goal: "Every report arrives, it’s built once, and asking for it costs next to nothing.",
  hint: "The gateway in front of you closes a request after 30 seconds. Would ten minutes solve it? Think of a phone in a tunnel. What can you answer at once, before the report is done?",
  win: "The answer comes at once: 202 Accepted, and the address of a job. The report is built in the background. The app asks the job, at the pace that Retry-After gives, and gets a link when it’s done.",
  cases: "reports for the end of the month",
  settings: [T.way, T.again, T.ask],
  goals: [
    { label: "Every report arrives", types: ["cut", "dropped"] },
    { label: "No report is built twice", types: ["double"] },
    { label: "Few questions per report", types: ["noisy"] },
  ],
  fixes: () => {
    const job = { fix: "answer 202 at once, and build the report in the background", key: "way" };
    return { cut: job, dropped: job, double: { fix: "give the second click the job that’s running already", key: "again" }, noisy: { fix: "say in Retry-After when to ask again", key: "ask" } };
  },
  setup: (c) =>
    text(
      `
?wait|GET /v1/reports/2026-12              // gateway: 30 s at most
?long|GET /v1/reports/2026-12              // gateway and client: 600 s
?direct|
?direct|200 OK                               // … when it’s done
?direct|{ "orders": 91204, "sum": … }
?way-job|POST /v1/reports
?way-job|{ "month": "2026-12" }
?way-job|
?way-job|202 Accepted                         // after 40 ms
?way-job|Location: /v1/jobs/r-88
?ask-told|Retry-After: 20
?way-job|
?way-job|GET /v1/jobs/r-88
?way-job|{ "state": "running", "percent": 60 }
?way-job|{ "state": "done", "result": "https://files.example.com/…" }
?ask-fast|// the app asks every second

?again-new|// a second click: a second report
?again-same|// a second click: the same month is in work, so the same job`,
      { ...opts(c), wait: c.way === "wait", long: c.way === "long", direct: c.way !== "job" },
    ),
  run: (c, n) => {
    const d = dice(n);
    const s = Math.round(8 + 400 * d.next() ** 1.4);
    const impatient = d.chance(0.25) && s > 15;
    const drop = d.chance(0.35);
    const steps: Step[] = [{ who: "Owner", what: `Asks for the report. It takes ${s} s to build` }];
    if (c.way === "wait" && s > 30) return wrong("cut", `The report takes ${s} seconds, and the gateway gives up after 30. The server goes on building it, for nobody.`, [...steps, { who: "Gateway", what: "30 s are over: 504 Gateway Timeout", tone: "bad" }, { who: "Server", what: "Is done later. Nobody is there to take it", tone: "bad" }]);
    if (c.way === "long" && s > 30 && drop) return wrong("dropped", "The connection has to live for minutes. A tunnel, a closed laptop or a new version of the server ends it, and everything starts again.", [...steps, { who: "Phone", what: `Loses its network after ${Math.round(s / 2)} s`, tone: "bad" }, { who: "Owner", what: "Starts again from zero", tone: "bad" }]);
    if (c.way === "job") steps.push({ who: "Server", what: "202 after 40 ms: “look at /v1/jobs/r-88”", tone: "fix" });
    if (impatient) {
      steps.push({ who: "Owner", what: "Sees nothing yet, and clicks again" });
      if (c.again === "new") return wrong("double", "Somebody clicks twice, and the database builds the same report twice, side by side. Both are slower for it.", [...steps, { who: "Server", what: "Starts a second report", tone: "bad" }]);
      steps.push({ who: "Server", what: "This month is in work already. Answers with the same one", tone: "fix" });
    }
    if (c.way !== "job") return good([...steps, { who: "Server", what: `Answers after ${s} s` }]);
    if (c.ask === "fast" && s > 45) return wrong("noisy", `The app asks every second, ${s} times for one report. With 1,000 owners at the end of the month that’s 1,000 requests a second for nothing.`, [...steps, { who: "App", what: `Asks ${s} times: “done?” “No”`, tone: "bad" }]);
    return good([...steps, { who: "App", what: c.ask === "told" ? `Asks every 20 s, ${Math.ceil(s / 20)} times` : `Asks ${s} times` }, { who: "Owner", what: "Gets a link to the file" }]);
  },
  kpis: (c) => [
    { label: "The first answer comes after", value: c.way === "job" ? "40 ms" : "minutes", tone: c.way === "job" ? "ok" : "bad" },
    { label: "A request may take", value: { wait: "30 s", long: "10 minutes", job: "30 s" }[c.way]! },
    { label: "Questions for a 4-minute report", value: c.way !== "job" ? "none" : c.ask === "fast" ? "240" : "12", tone: c.way === "job" && c.ask === "fast" ? "bad" : undefined },
  ],
  spring: "Save the job in a table and put its id on a queue, in one go (an outbox). Then return ResponseEntity.accepted().location(…). Don’t start it with @Async only: a restart would lose it.",
};

/* ------------------------------------------------------------------ 7. live news */
const WATCHING = 50_000;
export const live: ApiProblem = {
  id: "live",
  title: "Where’s my courier?",
  pattern: "Live updates · “polling, SSE or WebSocket?”",
  goal: "50,000 people watch their courier. News is there within 3 seconds, the servers stay calm, and nobody misses “at your door”.",
  hint: "Divide: 50,000 people, one question every so many seconds. How many requests is that? And who has something to say here, both sides or only the server?",
  win: "Only the server has news, so one open stream is enough: server-sent events. A browser connects again by itself, and tells the server the last event it has seen. A WebSocket works as well, but there you write that part yourself.",
  cases: "pieces of news for customers",
  settings: [T.live, T.back],
  goals: [
    { label: "News is there within 3 seconds", types: ["late"] },
    { label: "At most 20,000 requests a second", types: ["load"] },
    { label: "Nothing is missed in a tunnel", types: ["gap"] },
  ],
  fixes: () => ({
    late: { fix: "let the server send news on an open stream", key: "live" },
    load: { fix: "keep one stream open instead of asking again and again", key: "live" },
    gap: { fix: "number the events, and go on after the last one seen", key: "back" },
  }),
  setup: (c) =>
    text(
      `
?poll30|// the app, every 30 seconds
?poll1|// the app, every second
?poll|GET /v1/orders/7714/courier
?poll|{ "lat": 52.52, "lng": 13.40, "state": "on_the_way" }
?poll|// always the latest state, so there’s nothing to catch up on
?live-sse|GET /v1/orders/7714/events
?live-sse|Accept: text/event-stream
?live-sse|
?live-sse|200 OK
?live-sse|Content-Type: text/event-stream
?live-sse|
?ssenum|id: 118
?live-sse|event: moved
?live-sse|data: { "lat": 52.52, "lng": 13.40 }
?ssenum|
?ssenum|// back after a tunnel, the browser sends by itself:
?ssenum|// Last-Event-ID: 118
?live-ws|GET /v1/orders/7714/socket
?live-ws|Upgrade: websocket
?live-ws|
?live-ws|101 Switching Protocols
?live-ws|
?live-ws|{ "type": "moved", "lat": 52.52, "lng": 13.40 }
?wsnum|
?wsnum|// back after a tunnel, our own code sends:
?wsnum|{ "type": "resume", "after": 118 }`,
      { ...opts(c), poll30: c.live === "poll30", poll1: c.live === "poll1", poll: c.live.startsWith("poll"), ssenum: c.live === "sse" && c.back === "last", wsnum: c.live === "ws" && c.back === "last" },
    ),
  run: (c, n) => {
    const d = dice(n);
    const tunnel = d.chance(0.15);
    const x = d.next();
    const news = tunnel ? "The courier is at the door" : d.pick(["The courier has moved", "The food is packed", "The courier has moved"]);
    const steps: Step[] = [{ who: "Courier", what: news }];
    if (c.live === "poll1") {
      steps.push({ who: "Apps", what: "50,000 of them ask every second" });
      if (x < 0.6) return wrong("load", "50,000 people times one question a second are 50,000 requests a second. The servers take 20,000, and nearly every answer is “nothing new”.", [...steps, { who: "Server", what: "Full. 503", tone: "bad" }]);
      return good([...steps, { who: "App", what: "Hears it a second later" }]);
    }
    if (c.live === "poll30") {
      const wait = 1 + Math.floor(x * 29);
      steps.push({ who: "App", what: `Asks again in ${wait} s` });
      if (wait <= 3) return good([...steps, { who: "App", what: `Hears it after ${wait} s` }]);
      return wrong("late", `The app asks every 30 seconds, so this piece of news is ${wait} seconds old. The courier is somewhere else by then.`, [...steps, { who: "App", what: `Hears it after ${wait} s`, tone: "bad" }]);
    }
    if (!tunnel) return good([...steps, { who: "Server", what: "Writes it into the open stream" }, { who: "App", what: "Hears it at once", tone: "fix" }]);
    steps.unshift({ who: "Phone", what: "Is in a tunnel. The connection is gone" });
    steps.push({ who: "Phone", what: c.live === "sse" ? "Has network again. The browser connects by itself" : "Has network again. Our code connects again" });
    if (c.back === "last") return good([...steps, { who: "App", what: "“My last event was 118”" }, { who: "Server", what: "Sends 119 and 120, and goes on from there", tone: "fix" }]);
    return wrong("gap", "The news came while the phone had no network. The new connection starts with what comes next, so “at the door” is never shown.", [...steps, { who: "Server", what: "Goes on with the next event. Nobody mentions the missed one", tone: "bad" }]);
  },
  kpis: (c) => [
    { label: "Requests a second", value: { poll30: Math.round(WATCHING / 30).toLocaleString("en-US"), poll1: "50,000", sse: "few", ws: "few" }[c.live]!, tone: c.live === "poll1" ? "bad" : undefined },
    { label: "News is late by", value: { poll30: "15 s on average", poll1: "half a second", sse: "almost nothing", ws: "almost nothing" }[c.live]!, tone: c.live === "poll30" ? "bad" : undefined },
    { label: "Open connections", value: c.live.startsWith("poll") ? "short ones" : "50,000" },
  ],
  spring: "Return an SseEmitter, or a Flux<ServerSentEvent> with WebFlux. An order’s news may come in at another server than the one with the open stream, so send it to all of them, through Redis or Kafka.",
};

/* ------------------------------------------------------------------ 8. a chatty screen */
export const screen: ApiProblem = {
  id: "screen",
  title: "Seven calls for one screen",
  pattern: "Mobile · “the home screen is slow. What do you do?”",
  goal: "On a phone, also with a bad network, the home screen is there within a second and needs at most 50 KB.",
  hint: "A bad mobile network isn’t only slow in megabytes. Every trip to the server and back takes up to 0.4 seconds. How many trips one after the other does each way need?",
  win: "One trip, and only the fields on the screen. Who puts it together? Either an endpoint that you write for this screen (a “backend for frontend”), or a GraphQL query that the app writes itself. With one app, the endpoint is simpler. With many different screens, GraphQL pays off.",
  cases: "home screens on phones",
  settings: [T.calls, T.fields],
  goals: [
    { label: "There within a second", types: ["slow"] },
    { label: "At most 50 KB", types: ["heavy"] },
  ],
  fixes: (c) => ({
    slow: c.calls === "row" || c.calls === "side" ? { fix: "let the server put it together, so that one trip is enough", key: "calls" } : { fix: "send only the fields that the screen shows", key: "fields" },
    heavy: { fix: "send only the fields that the screen shows", key: "fields" },
  }),
  setup: (c) => {
    const q = c.fields === "need" ? "?fields=name,image,stars" : "";
    return text(
      `
?seven|GET /v1/me
?seven|GET /v1/me/addresses
?seven|GET /v1/restaurants${c.fields === "need" ? "?near=me&fields=name,image,stars" : "?near=me"}
?seven|GET /v1/orders${c.fields === "need" ? "?limit=1&fields=state" : "?limit=1"}
?seven|GET /v1/restaurants/12${q}
?seven|GET /v1/couriers/88${c.fields === "need" ? "?fields=name,lat,lng" : ""}
?seven|GET /v1/offers${c.fields === "need" ? "?fields=title" : ""}
?calls-row|// each one waits for the one before
?calls-side|// three rounds: me, then address and order, then the rest
?calls-bff|GET /v1/screens/home
?calls-bff|
?bffall|{ "me": { all 40 fields }, "restaurants": [ { all 60 fields }, … ], … }
?bffneed|{ "name": "Mia", "order": { "state": "cooking" },
?bffneed|  "restaurants": [ { "name": "Spice Garden", "image": …, "stars": 4.6 }, … ] }
?calls-graph|POST /graphql
?calls-graph|
?calls-graph|query Home {
?gall|  me { …everythingAboutMe }
?gall|  restaurants(near: ME, first: 20) { …everythingAboutRestaurants }
?gall|  offers { …everythingAboutOffers }
?gneed|  me { name  lastOrder { state  courier { name lat lng } } }
?gneed|  restaurants(near: ME, first: 20) { name image stars }
?gneed|  offers { title }
?calls-graph|}`,
      { ...opts(c), seven: c.calls === "row" || c.calls === "side", bffall: c.calls === "bff" && c.fields === "all", bffneed: c.calls === "bff" && c.fields === "need", gall: c.calls === "graph" && c.fields === "all", gneed: c.calls === "graph" && c.fields === "need" },
    );
  },
  run: (c, n) => {
    const d = dice(n);
    const rtt = Math.round(60 + 340 * d.next());
    const speed = Math.round(250 + 2000 * d.next());
    const kb = c.fields === "all" ? 310 : 24;
    const rounds = c.calls === "row" ? 7 : c.calls === "side" ? 3 : 1;
    const work = rounds === 1 ? 160 : 70 * rounds;
    const ms = rounds * rtt + work + (kb / speed) * 1000;
    const s = (x: number): string => `${(x / 1000).toFixed(1)} s`;
    const steps: Step[] = [
      { who: "Phone", what: `A trip to the server and back takes ${rtt} ms here` },
      { who: "App", what: rounds === 7 ? `7 calls in a row: 7 × ${rtt} ms, only for the way` : rounds === 3 ? `3 rounds: 3 × ${rtt} ms, only for the way` : "1 call" },
      { who: "Server", what: `Works for ${work} ms${rounds === 1 ? ", and collects everything itself, close to the data" : " in all"}` },
      { who: "Phone", what: `Loads ${kb} KB in ${Math.round((kb / speed) * 1000)} ms` },
    ];
    if (ms > 1000) return wrong("slow", rounds > 1 ? `With ${rtt} ms for each trip, ${rounds} trips one after the other take ${s(rounds * rtt)}. The server isn’t slow, the way is long.` : `One trip is enough now, but ${kb} KB take too long on a slow network. The screen shows a tenth of it.`, [...steps, { who: "Customer", what: `Sees the screen after ${s(ms)}`, tone: "bad" }]);
    if (kb > 50) return wrong("heavy", "310 KB for a screen that shows 24 KB of it. That costs battery and data volume, on every start of the app.", [...steps, { who: "Customer", what: `Sees it after ${s(ms)}, and pays for 310 KB`, tone: "bad" }]);
    return good([...steps, { who: "Customer", what: `Sees the screen after ${s(ms)}`, tone: "fix" }]);
  },
  kpis: (c) => [
    { label: "Trips one after the other", value: { row: "7", side: "3", bff: "1", graph: "1" }[c.calls]!, tone: c.calls === "row" ? "bad" : undefined },
    { label: "Loaded", value: c.fields === "all" ? "310 KB" : "24 KB", tone: c.fields === "all" ? "bad" : "ok" },
    { label: "A new field on the screen needs", value: { row: "maybe a new call", side: "maybe a new call", bff: "a change on the server", graph: "a change in the app" }[c.calls]! },
  ],
  spring: "For the endpoint: call the services side by side, with virtual threads or CompletableFuture, each with a time limit. If one of them fails, send the screen without that part. For GraphQL: spring-boot-starter-graphql.",
};

/* ------------------------------------------------------------------ 9. N+1 in GraphQL */
export const nplus: ApiProblem = {
  id: "nplus",
  title: "21 queries for one list",
  pattern: "GraphQL · “what is the N+1 problem, and how do you solve it?”",
  goal: "Each request needs at most 3 database queries, reads nothing that wasn’t asked for, and shows today’s reviews.",
  hint: "GraphQL calls your code for “reviews” once per restaurant. A JOIN would fix the number. But does everybody who asks for restaurants also want their reviews?",
  win: "A DataLoader waits until all 20 restaurants have said which reviews they need. Then it asks once: WHERE restaurant_id IN (…). If nobody asks for reviews, it never runs. It lives for one request, so nothing gets old, and nobody sees somebody else’s data.",
  cases: "queries for restaurants",
  settings: [T.load, T.scope],
  goals: [
    { label: "At most 3 database queries for each request", types: ["many"] },
    { label: "Nothing is read for nothing", types: ["extra"] },
    { label: "Everybody sees the current reviews", types: ["stale"] },
  ],
  fixes: () => {
    const batch = { fix: "collect the ids, and load all reviews with one query", key: "load" };
    return { many: batch, extra: batch, stale: { fix: "make a new loader for each request", key: "scope" } };
  },
  setup: (c) =>
    text(
      `
query {
  restaurants(first: 20) {
    name
    reviews(first: 3) { stars text }    # not every caller asks for this
  }
}

// the server
@QueryMapping
List<Restaurant> restaurants(@Argument int first) {
?plain|  return restaurants.findNearby(first);
?join|  return restaurants.findNearbyWithReviews(first);   // JOIN reviews
}
?each|
?each|@SchemaMapping        // runs once for each restaurant
?each|List<Review> reviews(Restaurant r) {
?each|  return reviews.findByRestaurant(r.id());
?each|}
?batch|
?batch|@BatchMapping         // runs once for all of them
?batch|Map<Restaurant, List<Review>> reviews(List<Restaurant> all) {
?batch|  return reviews.findByRestaurantIn(all);
?batch|}

?one|// loader: one for the whole server
?new|// loader: a new one for each request`,
      { ...opts(c), one: c.load === "batch" && c.scope === "app", new: c.load === "batch" && c.scope === "request", plain: c.load !== "join", join: c.load === "join", each: c.load === "each", batch: c.load === "batch" },
    ),
  run: (c, n) => {
    const d = dice(n);
    const asks = d.chance(0.6);
    const changed = d.chance(0.3);
    const steps: Step[] = [{ who: "App", what: asks ? "Asks for 20 restaurants, with 3 reviews each" : "Asks for the names of 20 restaurants" }];
    if (c.load === "join") {
      steps.push({ who: "Database", what: "1 query, always with the reviews" });
      if (asks) return good([...steps, { who: "Server", what: "Has everything it needs" }]);
      return wrong("extra", "This caller only wanted names. The JOIN reads the reviews of 20 restaurants anyway, and throws them away.", [...steps, { who: "Server", what: "Throws 4,300 reviews away", tone: "bad" }]);
    }
    steps.push({ who: "Database", what: "Query 1: 20 restaurants" });
    if (!asks) return good([...steps, { who: "Server", what: "Nobody asked for reviews, so none are read" }]);
    if (c.load === "each") return wrong("many", "One query for the list, and one more for each of the 20 restaurants: 21. With 100 restaurants it would be 101.", [...steps, { who: "Database", what: "Queries 2 to 21: the reviews of one restaurant each", tone: "bad" }, { who: "Customer", what: "Waits for 21 trips to the database", tone: "bad" }]);
    if (c.scope === "app" && changed) return wrong("stale", "The loader keeps what it has read for as long as the server runs. A new review came in an hour ago, and it isn’t shown.", [...steps, { who: "Loader", what: "Remembers these reviews from this morning. Asks nobody", tone: "bad" }]);
    return good([...steps, { who: "Loader", what: "Collects 20 ids" }, { who: "Database", what: "Query 2: reviews WHERE restaurant_id IN (20 ids)", tone: "fix" }]);
  },
  kpis: (c) => [
    { label: "Queries, with reviews", value: { each: "21", join: "1", batch: "2" }[c.load]!, tone: c.load === "each" ? "bad" : "ok" },
    { label: "Queries, names only", value: "1" },
    { label: "Reviews can be old by", value: c.load === "batch" && c.scope === "app" ? "days" : "nothing", tone: c.load === "batch" && c.scope === "app" ? "bad" : undefined },
  ],
  spring: "@BatchMapping makes the DataLoader for you, and it’s new for every request. Watch your JPA mapping as well: a lazy @OneToMany inside the batch brings the 21 queries back.",
};

/* ------------------------------------------------------------------ 10. a query that asks for too much */
export const deep: ApiProblem = {
  id: "deep",
  title: "One small query, a million rows",
  pattern: "GraphQL · “how do you protect a public endpoint?”",
  goal: "No query can read more than 10,000 rows, and partners can still write their own queries.",
  hint: "This query is only three levels deep, and it asks for 100 × 100 × 100 rows. What would you have to know before it runs to refuse it?",
  win: "Multiply before you run it: rows of the outer list times rows of the inner list. That only works if every list says how long it may be, so “first” is required. GitHub does it like this: 1 to 100 per list, and at most 500,000 nodes in one call.",
  cases: "queries from partners and strangers",
  settings: [T.cap, T.first],
  goals: [
    { label: "No query reads more than 10,000 rows", types: ["flood"] },
    { label: "Normal queries of partners go through", types: ["blocked"] },
  ],
  fixes: (c) => ({
    flood: c.cap === "cost" ? { fix: "require “first” on every list, so that you can multiply", key: "first" } : { fix: "work out how many rows it could return, and refuse it before it runs", key: "cap" },
    blocked: { fix: "limit the rows, not the levels", key: "cap" },
  }),
  setup: (c) =>
    text(
      `
type Query {
?first-free|  restaurants(first: Int): [Restaurant!]!
?first-must|  restaurants(first: Int!): [Restaurant!]!     # 1 to 100
}
type Restaurant {
?first-free|  orders(first: Int): [Order!]!
?first-must|  orders(first: Int!): [Order!]!
}

?none|// before a query runs: nothing
?time|// before a query runs: nothing. After 10 seconds it’s cancelled
?depth|// before a query runs: count the levels
?depth|new MaxQueryDepthInstrumentation(5)
?known|// before a query runs: is its hash on our list?
?known|// queries that our own apps don’t send are refused
?cost|// before a query runs: multiply the lists
?cost|// restaurants(100) × orders(100) × items(100) = 1,000,000
?cost|new MaxQueryComplexityInstrumentation(10_000, rowsPerField)`,
      { ...opts(c), [c.cap]: true },
    ),
  run: (c, n) => {
    const d = dice(n);
    const x = d.next();
    const stop = (text: string, steps: Step[]) => good([...steps, { who: "Server", what: text, tone: "fix" }]);
    if (x < 0.68) {
      const rows = d.int(3, 60) * 20;
      const steps: Step[] = [{ who: "Partner", what: `Asks for ${rows} orders with their dishes. 3 levels` }];
      if (c.cap === "known") return wrong("blocked", "A list of allowed queries is right for your own apps. A partner writes new queries every day, and all of them are refused.", [...steps, { who: "Server", what: "Isn’t on the list. Refused", tone: "bad" }]);
      return good([...steps, { who: "Server", what: `${rows} rows, 12 ms` }]);
    }
    if (x < 0.78) {
      const steps: Step[] = [{ who: "Partner", what: "Asks for one order, its restaurant, its owner, their city, its country, its currency. 6 levels, 6 rows" }];
      if (c.cap === "known" || c.cap === "depth") return wrong("blocked", c.cap === "depth" ? "Six levels, but only one row on each. It’s a cheap query, and the depth limit refuses it." : "It isn’t on the list, so it’s refused.", [...steps, { who: "Server", what: c.cap === "depth" ? "More than 5 levels. Refused" : "Isn’t on the list. Refused", tone: "bad" }]);
      return good([...steps, { who: "Server", what: "6 rows, 4 ms" }]);
    }
    const circle = x > 0.9;
    const silent = d.chance(0.5);
    const steps: Step[] = [{ who: "Stranger", what: circle ? "Asks for restaurants, their orders, their restaurants, their orders … 12 levels" : silent ? "Asks for all restaurants, all orders, all dishes, without “first”. 3 levels" : "Asks for 100 restaurants, 100 orders each, 100 dishes each. 3 levels" }];
    if (c.cap === "known") return stop("Isn’t on the list. Refused before it runs", steps);
    if (c.cap === "depth" && circle) return stop("More than 5 levels. Refused before it runs", steps);
    if (c.first === "must" && silent && !circle) return stop("“first” is missing. Refused before it runs", steps);
    if (c.cap === "cost" && (!silent || c.first === "must")) return stop("Could return over 10,000 rows. Refused before it runs", steps);
    const text = c.cap === "cost" ? "The query doesn’t say how long its lists are, so the server can’t multiply. It counts each list as one row, and lets it through." : c.cap === "time" ? "It’s stopped after ten seconds. Until then it has kept the database busy, and the stranger simply sends the next one." : c.cap === "depth" ? "Only three levels, so the depth limit lets it through. But 100 × 100 × 100 is a million." : "Three nested lists of 100 are a million rows, in a query of three lines.";
    return wrong("flood", text, [...steps, { who: "Database", what: c.cap === "time" ? "Reads for 10 seconds" : "Reads about a million rows", tone: "bad" }, { who: "All others", what: "Wait", tone: "bad" }]);
  },
  kpis: (c) => [
    { label: "The largest query can read", value: c.cap === "cost" && c.first === "must" ? "10,000 rows" : c.cap === "known" ? "what our apps need" : "a million rows", tone: (c.cap === "cost" && c.first === "must") || c.cap === "known" ? "ok" : "bad" },
    { label: "It’s refused", value: { none: "never", time: "after 10 s", depth: "before it runs", known: "before it runs", cost: "before it runs" }[c.cap]! },
    { label: "Partners write their own", value: c.cap === "known" ? "no" : "yes", tone: c.cap === "known" ? "bad" : undefined },
  ],
  spring: "GraphQL Java has both checks as an Instrumentation bean: MaxQueryComplexityInstrumentation and MaxQueryDepthInstrumentation. Use them together with a time limit. For your own apps only, a list of known queries is the strongest.",
};

/* ------------------------------------------------------------------ 11. protobuf */
export const proto: ApiProblem = {
  id: "proto",
  title: "The courier is 850 minutes away",
  pattern: "Protobuf · “how do you change a message?”",
  goal: "Old and new services understand each other while the new version goes out, and for old messages, too.",
  hint: "On the wire there’s no field name, only a number and a value. What does an old service think when number 4 suddenly means something else?",
  win: "A number belongs to one meaning for ever. The new field gets a new number, and old services skip what they don’t know. The old number is reserved, so that nobody takes it by mistake next year. And 0 means “not said”.",
  cases: "messages between old and new services",
  settings: [T.number, T.zero, T.out],
  goals: [
    { label: "No number is read as something else", types: ["mixed", "shifted"] },
    { label: "“Not said” isn’t taken for a status", types: ["zero"] },
  ],
  fixes: () => {
    const next = { fix: "give the new field a new number, and reserve the old one", key: "number" };
    return { mixed: next, shifted: next, zero: { fix: "make 0 mean “not said”", key: "zero" } };
  },
  setup: (c) =>
    text(
      `
// before:  int32 eta_minutes = 4;
//          Status status = 5;   string phone = 6;

message Courier {
?number-next|  reserved 4;
?number-next|  reserved "eta_minutes";
  int64 id = 1;
  double lat = 2;
  double lng = 3;
?number-reuse|  int32 distance_m = 4;   // new, instead of eta_minutes
?number-close|  Status status = 4;
?number-close|  string phone = 5;
?number-close|  int32 distance_m = 6;      // new
?keep|  Status status = 5;
?keep|  string phone = 6;
?number-next|  int32 distance_m = 7;      // new
}

enum Status {
?zero-real|  DELIVERED = 0;
?zero-real|  ON_THE_WAY = 1;
?zero-unknown|  STATUS_UNSPECIFIED = 0;
?zero-unknown|  ON_THE_WAY = 1;
?zero-unknown|  DELIVERED = 2;
}

# Kubernetes
?out-rolling|strategy: { type: RollingUpdate }
?out-together|strategy: { type: Recreate }       # a short outage for everybody`,
      { ...opts(c), keep: c.number !== "close" },
    ),
  run: (c, n) => {
    const d = dice(n);
    const x = d.next();
    if (x < 0.2) {
      const steps: Step[] = [{ who: "Dispatch", what: "Sends a courier, and forgets to set the status" }, { who: "Protobuf", what: "Sends nothing for it. The reader gets the default: number 0" }];
      if (c.zero === "unknown") return good([...steps, { who: "App", what: "STATUS_UNSPECIFIED. Shows “no news yet”", tone: "fix" }]);
      return wrong("zero", "A status that was never set is read as number 0, and 0 is DELIVERED. The customer sees “delivered” and has no food.", [...steps, { who: "App", what: "0 is DELIVERED. “Enjoy your meal!”", tone: "bad" }]);
    }
    if (x < 0.5) return good([{ who: "Dispatch (new)", what: "Sends distance_m = 850" }, { who: "App (new)", what: "“850 metres away”" }]);
    const stored = x > 0.85;
    if (c.out === "together" && !stored) return good([{ who: "Kubernetes", what: "Stops all old ones, then starts the new ones. A minute without service" }, { who: "Dispatch (new)", what: "Sends distance_m = 850" }, { who: "App (new)", what: "“850 metres away”" }]);
    const steps: Step[] = [stored ? { who: "Kafka", what: "Has a message from yesterday, written by the old version: eta_minutes = 12" } : { who: "Dispatch (new)", what: "Sends distance_m = 850" }];
    const reader = stored ? "App (new)" : "App (old)";
    if (c.number === "reuse") return wrong("mixed", stored ? "An old message has 12 minutes in number 4. The new version reads number 4 as metres: “12 metres away”." : "The new service writes 850 metres into number 4. The old one still reads minutes there: “850 minutes away”.", [...steps, { who: reader, what: stored ? "Number 4 is the distance. “12 metres away”" : "Number 4 is the time. “850 minutes away”", tone: "bad" }]);
    if (c.number === "close") return wrong("shifted", "To close the gap, status and phone moved to other numbers. For the wire that’s like deleting fields and making new ones, so old and new read past each other.", [...steps, { who: reader, what: stored ? "Number 4 is the status. Status 12 doesn’t exist" : "Number 4 is the time. “1 minute away”, but that was the status", tone: "bad" }]);
    return good([...steps, { who: reader, what: stored ? "Number 4 is reserved, so it’s skipped. No distance: shows the map only" : "Doesn’t know number 7, and skips it. Shows the map only", tone: "fix" }]);
  },
  kpis: (c) => [
    { label: "Meanings of number 4", value: c.number === "next" ? "1" : "2", tone: c.number === "next" ? "ok" : "bad" },
    { label: "Outage for the update", value: c.out === "together" ? "about a minute" : "none", tone: c.out === "together" ? "bad" : undefined },
    { label: "Status 0 means", value: c.zero === "real" ? "delivered" : "not said" },
  ],
  spring: "Let a tool watch it: “buf breaking” compares the .proto files with the last version in CI, and fails the build when a number changes its meaning. For Kafka, the schema registry does the same.",
};

/* ------------------------------------------------------------------ 12. deadlines */
export const deadline: ApiProblem = {
  id: "deadline",
  title: "One map server hangs, and everybody waits",
  pattern: "gRPC · “what happens if you don’t set a deadline?”",
  goal: "The app gets an answer or a clear error within 2.5 seconds. And no order gets two couriers.",
  hint: "The app calls the API, the API calls Dispatch, Dispatch calls Maps. If Maps hangs, how long does each of them wait? And when a call was too slow: did it do nothing, or did it finish after all?",
  win: "The first caller sets 2 seconds, and gRPC passes on what’s left of them. When they’re over, everybody stops. A deadline doesn’t say that nothing has happened, so a second try carries the same request id, and only starts if there’s time left.",
  cases: "orders that need a courier",
  settings: [T.limit, T.tries],
  goals: [
    { label: "An answer or an error within 2.5 seconds", types: ["hang", "late"] },
    { label: "Nobody gets two couriers", types: ["two"] },
    { label: "A short hiccup isn’t shown to customers", types: ["gaveup"] },
  ],
  fixes: () => {
    const pass = { fix: "set one deadline at the start, and pass it on", key: "limit" };
    const id = { fix: "try again only while there’s time, and with the same request id", key: "tries" };
    return { hang: pass, late: pass, two: id, gaveup: id };
  },
  setup: (c) =>
    text(
      `
// API, when an order comes in
?limit-none|dispatch.assignCourier(request);   // no deadline: waits for ever
?limit-each|dispatch.withDeadlineAfter(5, SECONDS).assignCourier(request);
?limit-pass|dispatch.withDeadlineAfter(2, SECONDS).assignCourier(request);

// Dispatch, while it works on that
?limit-none|maps.route(from, to);              // waits for ever, too
?limit-each|maps.withDeadlineAfter(5, SECONDS).route(from, to);
?limit-pass|maps.route(from, to);              // gRPC passes on the time that’s left

// when a call fails
?tries-all|retry(5) on any status, each with a new deadline
?tries-never|show “Something went wrong”
?tries-id|request.request_id = "o-7714";     // the server knows it on a second try
?tries-id|retry on UNAVAILABLE, while there is time left`,
      opts(c),
    ),
  run: (c, n) => {
    const d = dice(n);
    const x = d.next();
    const steps: Step[] = [{ who: "API", what: "Asks Dispatch for a courier" }];
    if (x < 0.66) return good([...steps, { who: "Dispatch", what: "Asks Maps for the way, picks a courier" }, { who: "API", what: `Has the answer after ${d.int(120, 480)} ms` }]);
    if (x < 0.8) {
      steps.push({ who: "Dispatch", what: "Asks Maps for the way. Maps hangs" });
      if (c.limit === "pass") return good([...steps, { who: "All three", what: "2 s are over. Everybody stops", tone: "fix" }, { who: "API", what: "DEADLINE_EXCEEDED. “It takes a little longer today”" }]);
      if (c.limit === "each") return wrong("late", "Each service has its own 5 seconds and doesn’t know about the others. The customer has long gone when the error arrives.", [...steps, { who: "Dispatch", what: "Gives up after 5 s", tone: "bad" }, { who: "API", what: c.tries === "all" ? "Tries again, with 5 new seconds, and again …" : "Has an error after 5 s", tone: "bad" }]);
      return wrong("hang", "gRPC sets no deadline by itself. Dispatch waits for Maps, the API waits for Dispatch, and each waiting call holds on to its memory and its thread.", [...steps, { who: "Dispatch", what: "Waits", tone: "bad" }, { who: "API", what: "Waits. More orders come in, and they all wait", tone: "bad" }]);
    }
    if (x < 0.9) {
      steps.push({ who: "Dispatch", what: "Is just restarting: UNAVAILABLE" });
      if (c.tries === "never") return wrong("gaveup", "One server was restarting for a moment. A second try would have reached another one, but there is none.", [...steps, { who: "Customer", what: "“Something went wrong”", tone: "bad" }]);
      return good([...steps, { who: "API", what: "Waits 100 ms and tries again. Another server takes it", tone: "fix" }]);
    }
    steps.push({ who: "Dispatch", what: "Is slow today. It sends Ravi, but that takes 3 s" });
    if (c.limit !== "pass") return wrong("late", "The answer takes 3 seconds, and nothing says that this is too long.", [...steps, { who: "API", what: "Has the answer after 3 s", tone: "bad" }]);
    steps.push({ who: "API", what: "DEADLINE_EXCEEDED after 2 s. But Ravi is on the way" });
    if (c.tries === "all") return wrong("two", "“Too late” doesn’t mean “not done”. The second try has no id, so Dispatch sends a second courier.", [...steps, { who: "API", what: "Tries again, with 2 new seconds" }, { who: "Dispatch", what: "A new request. Sends Lena, too", tone: "bad" }]);
    return good([...steps, { who: "API", what: c.tries === "id" ? "No time left. Asks later about request o-7714, and finds Ravi" : "Shows “we’re looking for a courier”, and asks for the state later", tone: "fix" }]);
  },
  kpis: (c) => [
    { label: "The longest wait", value: c.limit === "none" ? "no end" : c.limit === "pass" ? (c.tries === "all" ? "2 s, up to 5 times" : "2 s") : c.tries === "all" ? "5 s, up to 5 times" : "5 s", tone: c.limit === "pass" ? undefined : "bad" },
    { label: "Maps learns that nobody waits", value: c.limit === "pass" ? "yes" : "no", tone: c.limit === "pass" ? "ok" : "bad" },
    { label: "A repeat is recognised", value: c.tries === "id" ? "yes" : c.tries === "never" ? "there’s none" : "no", tone: c.tries === "all" ? "bad" : undefined },
  ],
  spring: "gRPC for Java passes the deadline on as long as you make the next call in the same Context. If you go to another thread, wrap the executor (Context.currentContextExecutor). Set the default deadline and the retry policy in one place, for all clients.",
};

/* ------------------------------------------------------------------ 13. one busy server */
const TAKES = 1500;
export const balance: ApiProblem = {
  id: "balance",
  title: "Three servers, and one does all the work",
  pattern: "gRPC on Kubernetes · “why is only one pod busy?”",
  goal: "The calls are spread over all servers, also over the new ones that come at the peak.",
  hint: "A Kubernetes Service picks a pod when a connection is opened. With HTTP/1.1 there are many connections. How many does a gRPC client open?",
  win: "Somebody has to spread the calls, not the connections. Either the client does it: it knows all addresses and takes turns. Or a proxy that understands HTTP/2 does, such as Envoy or a service mesh. A client only learns about new pods when it connects again, so its connections need an end.",
  cases: "calls in a busy hour",
  settings: [T.lb, T.age],
  goals: [
    { label: "No server gets more than it can take", types: ["hot"] },
    { label: "New servers get work, too", types: ["idle"] },
  ],
  fixes: () => ({
    hot: { fix: "let the client or a proxy spread the calls, not the connections", key: "lb" },
    idle: { fix: "close connections after a few minutes, so that clients look for new servers", key: "age" },
  }),
  setup: (c) =>
    text(
      `
kind: Service
metadata: { name: dispatch }
?normal|spec: { clusterIP: 10.0.0.12 }   # one address, picks a pod per connection
?lb-client|spec: { clusterIP: None }        # headless: DNS gives all pod addresses
?lb-proxy|spec: { clusterIP: 10.0.0.12 }   # Envoy is in front, spreads each call

replicas: ${c.lb === "more" ? 10 : 3}

// the client
?lb-client|ManagedChannelBuilder.forTarget("dns:///dispatch:9090")
?lb-client|  .defaultLoadBalancingPolicy("round_robin")
?direct|ManagedChannelBuilder.forTarget("dispatch:9090")
?lb-proxy|ManagedChannelBuilder.forTarget("envoy:9090")

// the server
?age-ever|// connections stay open
?age-five|builder.maxConnectionAge(5, MINUTES)`,
      { ...opts(c), normal: c.lb === "service" || c.lb === "more", direct: c.lb === "service" || c.lb === "more" },
    ),
  run: (c, n) => {
    const d = dice(n);
    const peak = n > 150;
    const rate = peak ? 5400 : 3000;
    const pods = c.lb === "more" ? 10 : peak ? 5 : 3;
    const steps: Step[] = [{ who: "API", what: `Calls Dispatch. ${rate.toLocaleString("en-US")} calls a second, ${pods} servers` }];
    const over = (load: number): boolean => load > TAKES && d.next() < (load - TAKES) / load;
    if (c.lb === "service" || c.lb === "more") {
      if (over(rate)) return wrong("hot", `The client has one connection, and the Service gave it to one server. So all ${rate.toLocaleString("en-US")} calls go there. It takes ${TAKES.toLocaleString("en-US")}, and the other ${pods - 1} do nothing.`, [...steps, { who: "Service", what: "Picked server 1 when the connection was opened" }, { who: "Server 1", what: `Gets all ${rate.toLocaleString("en-US")}. Full`, tone: "bad" }, { who: "The others", what: "Have nothing to do", tone: "bad" }]);
      return good([...steps, { who: "Server 1", what: "Takes it, just" }]);
    }
    if (c.lb === "proxy") return good([...steps, { who: "Envoy", what: `Looks at each call, and gives it to one of ${pods}`, tone: "fix" }, { who: "Server", what: `About ${Math.round(rate / pods).toLocaleString("en-US")} a second each` }]);
    if (peak && c.age === "ever") {
      if (over(rate / 3)) return wrong("idle", `Two new servers have started for the peak, but the client looked up the addresses this morning. It still takes turns between the old three: ${Math.round(rate / 3).toLocaleString("en-US")} a second each, and they take ${TAKES.toLocaleString("en-US")}.`, [...steps, { who: "Client", what: "Knows three addresses, from this morning" }, { who: "Server 2", what: "1,800 a second. Full", tone: "bad" }, { who: "Servers 4 and 5", what: "Have nothing to do", tone: "bad" }]);
      return good([...steps, { who: "Client", what: "Takes turns between three old addresses" }]);
    }
    return good([...steps, { who: "Client", what: `Knows ${pods} addresses, and takes turns`, tone: "fix" }, { who: "Server", what: `About ${Math.round(rate / pods).toLocaleString("en-US")} a second each` }]);
  },
  kpis: (c) => [
    { label: "Calls at the peak", value: "5,400 a second" },
    { label: "The busiest server gets", value: c.lb === "service" || c.lb === "more" ? "all 5,400" : c.lb === "client" && c.age === "ever" ? "1,800" : "1,080", tone: c.lb === "proxy" || (c.lb === "client" && c.age === "five") ? "ok" : "bad" },
    { label: "One server takes", value: "1,500 a second" },
  ],
  spring: "Set the target to dns:///… and the policy to round_robin in the client’s channel, and the maximum connection age on the server. With Istio or Linkerd you need neither: the proxy beside each pod does it.",
};

