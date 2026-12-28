/**
 * The first half of the API Lab: calls, lists, edits, errors and changes in a food delivery API. A setting changes both
 * the set-up on screen and what the 240 cases run into, so the two always say the same. The first option of every
 * setting is how the problem starts out. Rules and status codes are from the standards (docs/API-DESIGN-TOPIC.md);
 * loads and times are examples.
 */
import { dice } from "../design/kit.ts";
import { good, opts, text, wrong, type ApiProblem, type Setting, type Step } from "./kit.ts";

export const S = {
  retry: { key: "retry", label: "After a timeout, the app", options: [["again", "sends the order again"], ["stop", "shows an error"]] },
  key: { key: "key", label: "Idempotency key", options: [["none", "none"], ["try", "a new one for every try"], ["tap", "one for each tap on “Order”"]] },
  save: { key: "save", label: "When the key is saved", options: [["after", "after the order"], ["with", "together with the order"]] },
  page: { key: "page", label: "Where the next page starts", options: [["offset", "after so many rows (OFFSET)"], ["time", "after the last time"], ["cursor", "after the last time and id"]] },
  size: { key: "size", label: "Page size", options: [["any", "whatever the caller asks for"], ["max", "at most 100"]] },
  send: { key: "send", label: "The app sends", options: [["all", "PUT: the whole dish"], ["part", "PATCH: only what changed"]] },
  check: { key: "check", label: "Before it saves, the server", options: [["none", "checks nothing"], ["lock", "locks the dish for the first one"], ["etag", "compares the version (If-Match)"]] },
  old: { key: "old", label: "A caller who sends no version", options: [["let", "may write anyway"], ["stop", "gets 428"]] },
  status: { key: "status", label: "Status code when it fails", options: [["ok", "always 200"], ["500", "always 500"], ["right", "4xx: the caller, 5xx: us"]] },
  body: { key: "body", label: "The body of an error", options: [["text", "a sentence"], ["problem", "problem+json, with a type"]] },
  field: { key: "field", label: "The new price field", options: [["rename", "replaces the old one"], ["v2", "comes in a new version, /v2"], ["both", "stands beside the old one"]] },
  value: { key: "value", label: "The new status “picked_up”", options: [["all", "goes to everybody"], ["known", "goes to apps that know it"]] },
  off: { key: "off", label: "The old form is removed", options: [["week", "next week"], ["date", "on a date, with a warning"], ["zero", "when nobody uses it any more"]] },
} satisfies Record<string, Setting>;

/* ------------------------------------------------------------------ 1. ordered twice */
export const twice: ApiProblem = {
  id: "twice",
  title: "One tap, two pizzas",
  pattern: "REST · “the request timed out. May the client send it again?”",
  goal: "Every tap on “Order” leads to exactly one order, also when the network is bad.",
  hint: "After a timeout the app can’t know if the order arrived. So it has to ask again, and the server has to see that it’s the same order. What could it see that by?",
  win: "The app makes one key for each tap and sends it with every try. The server saves the key in the same transaction as the order. A second try finds the key and gets the first answer again.",
  cases: "taps on “Order”",
  settings: [S.retry, S.key, S.save],
  goals: [
    { label: "Nobody gets the order twice", types: ["double", "race"] },
    { label: "Nobody is left in the dark", types: ["dark"] },
  ],
  fixes: () => ({
    double: { fix: "send one key per tap, the same one with every try", key: "key" },
    race: { fix: "save the key and the order in one transaction", key: "save" },
    dark: { fix: "let the app send it again, with the same key", key: "retry" },
  }),
  setup: (c) =>
    text(
      `
// the app, when somebody taps “Order”
?tap|val key = UUID.randomUUID()          // once per tap
?retry-again|retry(times = 3) {
?retry-stop|try {                                 // timeout: “Please check your orders”
?try|  val key = UUID.randomUUID()        // new with every try
  api.post("/v1/orders", order)
?key|     .header("Idempotency-Key", key)
}

// the server
?key-none|@Transactional
?key-none|Order create(NewOrder body) {
?key-none|  return orders.save(body);
?key-none|}
?with|@Transactional
?with|Order create(String key, NewOrder body) {
?with|  if (!keys.insertIfAbsent(key))     // unique in the database
?with|    return keys.answerFor(key);     // waits for a first try in work
?with|  Order order = orders.save(body);
?with|  keys.saveAnswer(key, order);
?with|  return order;
?with|}
?after|Order create(String key, NewOrder body) {
?after|  if (keys.exists(key)) return keys.answerFor(key);
?after|  Order order = orders.save(body);  // first transaction
?after|  keys.save(key, order);            // second transaction
?after|  return order;
?after|}`,
      { ...opts(c), tap: c.key === "tap", try: c.key === "try", key: c.key !== "none", with: c.key !== "none" && c.save === "with", after: c.key !== "none" && c.save === "after" },
    ),
  run: (c, n) => {
    const d = dice(n);
    const x = d.next();
    const steps: Step[] = [{ who: "Customer", what: "Taps “Order”" }];
    if (x < 0.6) return good([...steps, { who: "Server", what: "Saves the order and answers 201" }, { who: "App", what: "“Thank you!”" }]);
    if (x < 0.75) {
      steps.push({ who: "Network", what: "The request never arrives" });
      if (c.retry === "stop") return wrong("dark", "The app gives up after a timeout. The customer doesn’t know if food is coming, and taps again or goes hungry.", [...steps, { who: "App", what: "“Something went wrong. Please check your orders”", tone: "bad" }]);
      return good([...steps, { who: "App", what: "Sends it again", tone: "fix" }, { who: "Server", what: "Saves the order and answers 201" }]);
    }
    if (x < 0.93) {
      steps.push({ who: "Server", what: "Saves the order" }, { who: "Network", what: "The answer gets lost. The app only sees a timeout" });
      if (c.retry === "stop") return wrong("dark", "The order is saved, but the app doesn’t know it and shows an error. The customer orders somewhere else, and both meals arrive.", [...steps, { who: "App", what: "“Something went wrong”", tone: "bad" }]);
      steps.push({ who: "App", what: c.key === "tap" ? "Sends it again, with the same key" : c.key === "try" ? "Sends it again, with a new key" : "Sends it again" });
      if (c.key === "tap") return good([...steps, { who: "Server", what: "Knows the key. Sends the first answer again", tone: "fix" }]);
      return wrong("double", c.key === "try" ? "Every try has its own key, so the server takes the second one for a new order." : "The first order was saved, only the answer got lost. The second try looks like a new order.", [...steps, { who: "Server", what: "Has never seen this one. Saves a second order", tone: "bad" }]);
    }
    const crash = x < 0.965;
    steps.push(crash ? { who: "Server", what: c.key !== "none" && c.save === "after" ? "Saves the order and dies before it saves the key" : "Saves the order and dies before it can answer" } : { who: "Server", what: "Is slow today, and still at work on it" });
    if (c.retry === "stop") return wrong("dark", "The app gives up and shows an error, although the order is there or about to be.", [...steps, { who: "App", what: "“Something went wrong”", tone: "bad" }]);
    steps.push({ who: "App", what: c.key === "tap" ? "Sends it again, with the same key" : "Sends it again" });
    if (c.key !== "tap") return wrong("double", "The second try looks like a new order, because nothing says that it’s the same one.", [...steps, { who: "Server", what: "Saves a second order", tone: "bad" }]);
    if (c.save === "after") return wrong("race", crash ? "The order was saved, but its key wasn’t. So the second try finds no key, and orders again." : "Both tries look for the key before one of them has saved it. Neither finds it, and both order.", [...steps, { who: "Server", what: "Finds no key. Saves a second order", tone: "bad" }]);
    return good([...steps, { who: "Server", what: crash ? "Order and key are there, or neither is. So there’s one order" : "The key is taken. Waits until the first try is done, and sends the same answer", tone: "fix" }]);
  },
  kpis: (c) => [
    { label: "Tries after a timeout", value: c.retry === "again" ? "up to 3" : "none", tone: c.retry === "stop" ? "bad" : undefined },
    { label: "The server knows a repeat", value: c.key === "tap" ? (c.save === "with" ? "always" : "nearly always") : "never", tone: c.key === "tap" && c.save === "with" ? "ok" : "bad" },
  ],
  spring: "A table with a unique column for the key, and one @Transactional method that writes both. If you call a payment provider in between, send your key along, because its work isn’t part of your transaction.",
};

/* ------------------------------------------------------------------ 2. pages */
export const pages: ApiProblem = {
  id: "pages",
  title: "The list that skips an order",
  pattern: "Paging · “offset or cursor?”",
  goal: "A restaurant’s cash system reads all orders of the day, page by page. It sees each one exactly once, and no call reads more than 100 rows.",
  hint: "While it reads, new orders come in and others are deleted. “Skip the first 50 rows”: are those still the same 50? And what if two orders come in the same millisecond?",
  win: "The next page starts after the last row you’ve seen, so nothing moves under your feet, and an index leads straight there. Time alone isn’t unique, so the id decides between equal ones. The caller gets both as one opaque cursor.",
  cases: "orders the cash system should see",
  settings: [S.page, S.size],
  goals: [
    { label: "Every order is seen once", types: ["again", "skipped", "tie"] },
    { label: "No call reads more than 100 rows", types: ["deep", "huge"] },
  ],
  fixes: () => {
    const page = { fix: "start after the last order seen, by time and id", key: "page" };
    return { again: page, skipped: page, tie: page, deep: page, huge: { fix: "allow at most 100 per page", key: "size" } };
  },
  setup: (c) =>
    text(
      `
?page-offset|GET /v1/orders?limit=50&offset=4000
?page-time|GET /v1/orders?limit=50&before=2026-12-28T18:04:11.120Z
?page-cursor|GET /v1/orders?limit=50&cursor=eyJ0IjoiMTg6MDQ6MTEuMTIwIiwiaWQiOjc3MTR9

{
  "data": [ … ],
?page-offset|  "total": 91204
?page-time|  "next_before": "2026-12-28T17:58:40.031Z"
?page-cursor|  "next_cursor": "eyJ0IjoiMTc6NTg6NDAuMDMxIiwiaWQiOjc2NjR9"
}

-- behind it
SELECT * FROM orders
WHERE restaurant_id = 12
?page-time|  AND created_at < :before
?page-cursor|  AND (created_at, id) < (:t, :id)
?page-offset|ORDER BY created_at DESC
?page-offset|OFFSET :offset
?page-time|ORDER BY created_at DESC
?page-cursor|ORDER BY created_at DESC, id DESC
?size-any|LIMIT :limit                    -- limit=100000 is possible
?size-max|LIMIT least(:limit, 100)`,
      opts(c),
    ),
  run: (c, n) => {
    const d = dice(n);
    const at = 1 + Math.floor(d.next() * 80);
    if (n % 15 === 0) {
      const steps: Step[] = [{ who: "Cash system", what: "Someone wants to save calls: limit=100000" }];
      if (c.size === "max") return good([...steps, { who: "Server", what: "Gives 100 and a hint where to go on", tone: "fix" }]);
      return wrong("huge", "One call may ask for 100,000 orders. The server puts them all into memory at once.", [...steps, { who: "Server", what: "Reads 91,204 orders into memory. All others wait", tone: "bad" }]);
    }
    const x = d.next();
    const steps: Step[] = [{ who: "Cash system", what: `Has read page ${at}, and asks for page ${at + 1}` }];
    if (c.page === "offset") {
      if (x < 0.14) return wrong("again", "New orders came in at the top, so all rows moved down. The last ones of the old page are now the first ones of the next.", [{ who: "Kitchen", what: "A new order comes in, at the top of the list" }, ...steps, { who: "Database", what: `Skips ${at * 50} rows. But they aren’t the same ${at * 50} any more`, tone: "bad" }, { who: "Cash system", what: "Books an order for the second time", tone: "bad" }]);
      if (x < 0.24) return wrong("skipped", "An order at the top was deleted, so all rows moved up. The one that slipped into the old page is never seen.", [{ who: "Kitchen", what: "Deletes a test order at the top of the list" }, ...steps, { who: "Database", what: `Skips ${at * 50} rows, and with them one that nobody has seen`, tone: "bad" }]);
      if (at >= 3) return wrong("deep", `To skip ${(at * 50).toLocaleString("en-US")} rows, the database has to read them first. Every page is slower than the one before.`, [...steps, { who: "Database", what: `Reads ${(at * 50 + 50).toLocaleString("en-US")} rows, throws ${(at * 50).toLocaleString("en-US")} away`, tone: "bad" }]);
      return good([...steps, { who: "Database", what: "Skips a few rows. Nothing has changed in between" }]);
    }
    if (x < 0.06) {
      steps.unshift({ who: "Kitchen", what: "Two orders come in the same millisecond, and the page ends between them" });
      if (c.page === "time") return wrong("tie", "Two orders have the same time, and the page ended between them. “Earlier than this time” leaves out the second one.", [...steps, { who: "Database", what: "Looks for earlier times only. The second order has the same time", tone: "bad" }]);
      return good([...steps, { who: "Database", what: "Same time, but a smaller id. It comes next", tone: "fix" }]);
    }
    return good([...steps, { who: "Database", what: "Goes to that place in the index, and reads 50 rows from there", tone: "fix" }]);
  },
  kpis: (c) => [
    { label: "Rows read for page 80", value: c.page === "offset" ? "4,000" : "50", tone: c.page === "offset" ? "bad" : "ok" },
    { label: "The largest page", value: c.size === "any" ? "no limit" : "100", tone: c.size === "any" ? "bad" : undefined },
    { label: "Jump to page 80", value: c.page === "offset" ? "possible" : "no, only “next”" },
  ],
  spring: "Spring Data has this built in: a repository method returns Window<Order> and takes a ScrollPosition.keyset(). Pageable uses OFFSET, and Page runs an extra COUNT for the total.",
};

/* ------------------------------------------------------------------ 3. two edits */
export const lost: ApiProblem = {
  id: "lost",
  title: "Two managers edit one menu",
  pattern: "ETag · “two people change the same thing”",
  goal: "No change disappears without somebody noticing, and nobody has to wait for a colleague.",
  hint: "Both managers opened the dish at ten o’clock. When the second one saves, how can the server know that they’ve seen an old version?",
  win: "With each dish the server sends its version, the ETag. Whoever saves sends it back in If-Match. If the dish has changed since, they get 412 and look at the new version first. Without If-Match: 428.",
  cases: "changes to a menu",
  settings: [S.send, S.check, S.old],
  goals: [
    { label: "No change is overwritten unseen", types: ["lost", "same"] },
    { label: "Nobody is locked out", types: ["locked"] },
    { label: "That’s true for old scripts, too", types: ["blind"] },
  ],
  fixes: (c) => {
    const etag = { fix: "send a version with each dish, and compare it before saving", key: "check" };
    return { lost: etag, same: etag, locked: { fix: "don’t lock. Compare versions when somebody saves", key: "check" }, blind: c.check === "etag" ? { fix: "refuse a change that comes without a version", key: "old" } : etag };
  },
  setup: (c) =>
    text(
      `
GET /v1/dishes/7
200 OK
?check-etag|ETag: "v41"
{ "name": "Dal", "price": 900, "spicy": true }

?check-lock|POST /v1/dishes/7/lock            // until they save or unlock
?check-lock|
?send-all|PUT /v1/dishes/7
?send-part|PATCH /v1/dishes/7
?send-part|Content-Type: application/merge-patch+json
?check-etag|If-Match: "v41"
?send-all|{ "name": "Dal", "price": 950, "spicy": true }
?send-part|{ "price": 950 }

?check-none|// saves whatever comes
?check-lock|// 423 if somebody else holds the lock
?check-etag|// UPDATE dishes SET …, version = 42 WHERE id = 7 AND version = 41
?check-etag|// 0 rows changed: 412 Precondition Failed
?old-let|// no version sent: saves without a check
?asks|// no If-Match: 428 Precondition Required
?idle|// asks for a version, but no answer ever has one, so this check stays off`,
      { ...opts(c), asks: c.old === "stop" && c.check === "etag", idle: c.old === "stop" && c.check !== "etag" },
    ),
  run: (c, n) => {
    const d = dice(n);
    const x = d.next();
    if (x < 0.5) return good([{ who: "Asha", what: "Opens the dal, changes the price, saves" }, { who: "Server", what: "Nobody else was in there. Saved" }]);
    if (x < 0.6) {
      const steps: Step[] = [{ who: "Asha", what: "Opens the dal, and changes the price to 950" }, { who: "An old script", what: "Sets the price to 900, as in its list from Monday" }];
      if (c.check === "etag" && c.old === "stop") return good([...steps, { who: "Server", what: "No If-Match: 428. The script has to look first", tone: "fix" }]);
      return wrong("blind", "An old script writes its price from Monday without having looked, and the server lets it.", [...steps, { who: "Server", what: c.check === "etag" ? "No version was sent, so nothing is compared. Saved" : c.check === "lock" ? "The script never asked for a lock. Saved" : "Saved", tone: "bad" }]);
    }
    if (x < 0.68) {
      const steps: Step[] = [{ who: "Asha", what: "Opens the dal and goes to lunch" }, { who: "Ben", what: "Wants to mark it as sold out, now" }];
      if (c.check === "lock") return wrong("locked", "One manager went to lunch with the dish open. Until they’re back, or the lock runs out, nobody can mark it as sold out.", [...steps, { who: "Server", what: "423: locked by Asha", tone: "bad" }]);
      return good([...steps, { who: "Server", what: "Saved. Asha’s page is old now, and that’s fine until they save" }]);
    }
    const same = x > 0.88;
    const steps: Step[] = [{ who: "Asha", what: "Opens the dal at 10:00" }];
    if (c.check === "lock") return good([...steps, { who: "Ben", what: "Wants to edit it, too, and sees “Asha is at work on it”" }, { who: "Ben", what: "Waits two minutes, and sees the new version", tone: "fix" }]);
    steps.push({ who: "Ben", what: "Opens it at 10:01" }, { who: "Asha", what: "Sets the price to 950, saves" }, { who: "Ben", what: same ? "Sets the price to 920, saves" : "Changes “spicy” to no, saves" });
    if (c.check === "etag") return good([...steps, { who: "Server", what: "Ben sent “v41”, but it’s at “v42”: 412", tone: "fix" }, { who: "Ben", what: "Sees Asha’s price, and decides again" }]);
    if (same) return wrong("same", "Both changed the price. The later one wins, and neither of them learns that there was another one.", [...steps, { who: "Server", what: "Saves 920. The 950 is gone, and nobody knows", tone: "bad" }]);
    if (c.send === "part") return good([...steps, { who: "Server", what: "Changes only “spicy”. The price stays at 950", tone: "fix" }]);
    return wrong("lost", "Ben sends the whole dish back, with the old price in it. So Asha’s new price is gone, although Ben only changed “spicy”.", [...steps, { who: "Server", what: "Saves all of it: the price is 900 again", tone: "bad" }]);
  },
  kpis: (c) => [
    { label: "Fields sent for one change", value: c.send === "all" ? "all of them" : "1" },
    { label: "A clash is noticed", value: c.check === "none" ? "never" : c.check === "lock" ? "before editing" : "when saving", tone: c.check === "none" ? "bad" : undefined },
    { label: "Others can edit meanwhile", value: c.check === "lock" ? "no" : "yes", tone: c.check === "lock" ? "bad" : undefined },
  ],
  spring: "@Version on the JPA entity does the comparing in the database. In the controller, compare If-Match with the version of the entity, return .eTag(…) with each answer, and turn OptimisticLockingFailureException into 412.",
};

/* ------------------------------------------------------------------ 4. errors */
export const errors: ApiProblem = {
  id: "errors",
  title: "200 OK, and no food is coming",
  pattern: "Status codes · “what do you return when it fails?”",
  goal: "The app says “Thank you” only when it’s true, tries again only when that can help, and can tell the customer what to do.",
  hint: "Three readers see your answer before a person does: the HTTP library, the retry code and the monitoring. All three look at the status code. Who could fix the problem: the caller, or you?",
  win: "4xx says: change something before you try again. 5xx says: it’s our fault, it may work later. And application/problem+json has a type that a program can check, beside a sentence for people.",
  cases: "orders that couldn’t be placed",
  settings: [S.status, S.body],
  goals: [
    { label: "No “Thank you” for an order that failed", types: ["thanks"] },
    { label: "It tries again only when that can help", types: ["useless"] },
    { label: "The app knows what to tell the customer", types: ["vague"] },
  ],
  fixes: () => ({
    thanks: { fix: "say it in the status code: 4xx or 5xx", key: "status" },
    useless: { fix: "use 4xx when the caller has to change something", key: "status" },
    vague: { fix: "send a type that a program can check", key: "body" },
  }),
  setup: (c) => {
    const line = { ok: "HTTP/1.1 200 OK", "500": "HTTP/1.1 500 Internal Server Error", right: "HTTP/1.1 422 Unprocessable Content" }[c.status];
    return text(
      `
POST /v1/orders                       // the restaurant has closed
${line}
?body-text|Content-Type: application/json
?body-text|{ "message": "Sorry, Spice Garden is closed at the moment." }
?body-problem|Content-Type: application/problem+json
?body-problem|{
?body-problem|  "type": "https://api.example.com/problems/restaurant-closed",
?body-problem|  "title": "The restaurant is closed",
?body-problem|  "status": ${{ ok: 200, "500": 500, right: 422 }[c.status]},
?body-problem|  "detail": "Spice Garden opens again at 17:00.",
?body-problem|  "opensAt": "2026-12-28T17:00:00Z"
?body-problem|}

POST /v1/orders                       // our database is down
?status-ok|HTTP/1.1 200 OK
?status-500|HTTP/1.1 500 Internal Server Error
?status-right|HTTP/1.1 503 Service Unavailable
?status-right|Retry-After: 5`,
      opts(c),
    );
  },
  run: (c, n) => {
    const d = dice(n);
    const x = d.next();
    const kind = x < 0.25 ? "ours" : x < 0.7 ? "closed" : "address";
    const steps: Step[] = [{ who: "App", what: "POST /v1/orders" }, { who: "Server", what: { ours: "The database is down", closed: "The restaurant has just closed", address: "The house number is missing" }[kind] }];
    if (c.status === "ok") return wrong("thanks", "The body says that it failed, but the status is 200. The app’s HTTP library takes that for a success, and so does the monitoring.", [...steps, { who: "Server", what: "200 OK, with the error in the body" }, { who: "App", what: "“Thank you! Your food is on its way”", tone: "bad" }]);
    if (kind === "ours") return good([...steps, { who: "Server", what: c.status === "right" ? "503, Retry-After: 5" : "500" }, { who: "App", what: "Tries again a little later, and it works", tone: "fix" }]);
    if (c.status === "500") return wrong("useless", `${kind === "closed" ? "A closed restaurant" : "A missing house number"} comes back as 500, “our fault”. So the app sends the same thing three more times, and somebody on call is woken up.`, [...steps, { who: "Server", what: "500" }, { who: "App", what: "Tries the same thing three more times", tone: "bad" }, { who: "Monitoring", what: "Error rate is up. Wakes somebody", tone: "bad" }]);
    steps.push({ who: "Server", what: kind === "closed" ? "422" : "400" });
    if (c.body === "problem") return good([...steps, { who: "App", what: kind === "closed" ? "Knows the type, and shows “Opens at 17:00” and three others nearby" : "Knows the type, and marks the field for the house number", tone: "fix" }]);
    return wrong("vague", "The app sees “your fault” and a sentence in English. It can’t build on a sentence, because the words may change tomorrow.", [...steps, { who: "App", what: "“Something is wrong with your order”", tone: "bad" }]);
  },
  kpis: (c) => [
    { label: "Our monitoring sees", value: { ok: "no errors at all", "500": "every typo", right: "only our faults" }[c.status]!, tone: c.status === "right" ? "ok" : "bad" },
    { label: "Tries for a closed restaurant", value: { ok: "1", "500": "4", right: "1" }[c.status]!, tone: c.status === "500" ? "bad" : undefined },
    { label: "A program can read", value: c.body === "text" ? "only the code" : "code and type" },
  ],
  spring: "Return a ProblemDetail from an @ExceptionHandler in a @RestControllerAdvice. For Spring’s own errors, set spring.mvc.problemdetails.enabled=true. Never put a stack trace or SQL into the detail.",
};

/* ------------------------------------------------------------------ 5. a breaking change */
export const change: ApiProblem = {
  id: "change",
  title: "The new app is fine, the old ones crash",
  pattern: "Versioning · “how do you change an API without breaking anyone?”",
  goal: "Prices get a currency, and orders get a new status. No app that works today stops working.",
  hint: "You can update your server today. Can you update the phones, too? Some people haven’t done it for a year. What would an old app make of the new answer?",
  win: "Adding is safe, renaming and removing aren’t. So the new field stands beside the old one. New values go only to apps that know them. The old form goes when your numbers say that nobody uses it. A /v2 works as well, but then you run two APIs.",
  cases: "calls from apps, old and new",
  settings: [S.field, S.value, S.off],
  goals: [
    { label: "Old apps still find their price", types: ["gone"] },
    { label: "Old apps can cope with every status", types: ["unknown"] },
    { label: "Nobody is cut off later", types: ["cut"] },
  ],
  fixes: () => ({
    gone: { fix: "add the new field beside the old one", key: "field" },
    unknown: { fix: "send the new status only to apps that know it", key: "value" },
    cut: { fix: "count who still uses the old form, and wait", key: "off" },
  }),
  setup: (c) =>
    text(
      `
?old|GET /v1/orders/7714                   // what every old app calls
?field-rename|GET /v1/orders/7714                   // for everybody, from today
{
  "id": "7714",
?old|  "price": 12.5,
?field-both|  "amount": { "cents": 1250, "currency": "EUR" },
?field-rename|  "amount": { "cents": 1250, "currency": "EUR" },
?value-all|  "status": "picked_up"
?value-known|  "status": "cooking"                 // “picked_up” from app 8.0 on
}
?field-v2|
?field-v2|GET /v2/orders/7714                   // new apps
?field-v2|{ "id": "7714", "amount": { "cents": 1250, "currency": "EUR" }, "status": "picked_up" }

?off-week|// the old form is removed on 4 January
?off-date|Deprecation: @1798416000              // since 28 December 2026
?off-date|Sunset: Mon, 28 Jun 2027 00:00:00 GMT
?off-zero|Deprecation: @1798416000              // since 28 December 2026
?off-zero|// removed when the counter “old form used” stays near zero`,
      { ...opts(c), old: c.field !== "rename" },
    ),
  run: (c, n) => {
    const d = dice(n);
    const x = d.next();
    if (x < 0.45) return good([{ who: "New app", what: c.field === "v2" ? "GET /v2/orders/7714" : "GET /v1/orders/7714" }, { who: "New app", what: "Reads “amount”: 12.50 euros" }]);
    const who = x < 0.8 ? "App from last year" : "Partner’s program";
    const steps: Step[] = [{ who, what: "GET /v1/orders/7714" }];
    if (c.field === "rename") return wrong("gone", "The field “price” has a new name, and an old app looks for the old one. It shows no price at all, or crashes.", [...steps, { who, what: "Looks for “price”. It isn’t there", tone: "bad" }]);
    steps.push({ who, what: "Reads “price” as always" });
    if (n % 5 === 0 && c.value === "all") return wrong("unknown", "The order has the status “picked_up”. An old app only knows the four from last year, and has no plan for a fifth.", [...steps, { who, what: "“picked_up”? Not in its list. It crashes", tone: "bad" }]);
    if (n % 5 === 0) steps.push({ who: "Server", what: "This caller doesn’t know “picked_up”. Sends “cooking”", tone: "fix" });
    const late = d.next();
    if (late < 0.4) {
      if (c.off === "week") return wrong("cut", "One week later the old form is gone, and this app hasn’t been updated.", [...steps, { who: "Next week", what: "The old form is removed. The app stops working", tone: "bad" }]);
      if (c.off === "date" && late < 0.07) return wrong("cut", "It was told: with a mail, and with a header in each answer. But nobody reads them there, and on the day it stops working.", [...steps, { who: "In June", what: "The date is reached. The app stops working", tone: "bad" }]);
    }
    return good(steps);
  },
  kpis: (c) => [
    { label: "Calls that need the old form", value: "55%" },
    { label: "Versions to look after", value: c.field === "v2" ? "2" : "1" },
    { label: "Fields for one price", value: c.field === "both" ? "2, for a while" : "1" },
  ],
  spring: "Since Spring Framework 7, @GetMapping has a version attribute. The version comes from the path, a header, a query parameter or the media type, and a deprecation handler sends the two headers for you.",
};
