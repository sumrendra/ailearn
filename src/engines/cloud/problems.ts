/**
 * The problems of the Cloud Lab. A setting changes both the set-up on screen and what the 240 cases run into, so the
 * two always say the same. The first option of every setting is how the problem starts out.
 * Limits and prices are the documented ones (docs/CLOUD-TOPIC.md); loads and start times are examples.
 */
import { dice } from "../design/kit.ts";
import { HOURS, MONTH_S, PRICE, good, total, usd, wrong, type BillLine, type Cfg, type CloudProblem, type Outcome, type Setting, type Step } from "./kit.ts";

const S = {
  login: { key: "login", label: "How the service proves who it is", options: [["key", "an access key in the code"], ["store", "the same key, in a secret store"], ["rotate", "a new key every 90 days"], ["role", "a role, no key at all"]] },
  policy: { key: "policy", label: "What it may do", options: [["all", "everything"], ["s3", "everything in S3"], ["read", "read from its bucket"], ["exact", "read and write in its bucket"]] },
  memory: { key: "memory", label: "Memory (and with it, CPU)", options: [["512", "512 MB"], ["1769", "1,769 MB, one full CPU"]] },
  start: { key: "start", label: "How a new environment starts", options: [["plain", "from zero"], ["ping", "from zero, with a ping every 5 minutes"], ["warm", "five are always kept ready"], ["snap", "from a snapshot (SnapStart)"]] },
  path: { key: "path", label: "Between functions and database", options: [["direct", "nothing, each one connects"], ["limit", "at most 80 functions"], ["bigger", "a database twice the size"], ["proxy", "a connection proxy"], ["queue", "a queue, and at most 50 workers"]] },
  timeout: { key: "timeout", label: "Hidden from others while in work", options: [["30", "30 seconds, the default"], ["360", "6 minutes"]] },
  del: { key: "del", label: "When the message is deleted", options: [["after", "after the work"], ["before", "before the work"]] },
  check: { key: "check", label: "When a message comes twice", options: [["none", "it’s paid twice"], ["fifo", "a FIFO queue"], ["key", "same payment id, paid once"]] },
  report: { key: "report", label: "One of ten messages fails", options: [["whole", "the batch fails"], ["partial", "only that one is reported"], ["one", "batches of one"]] },
  aside: { key: "aside", label: "After many failed tries", options: [["none", "it’s tried again"], ["dlq", "to a dead-letter queue after 5"]] },
  way: { key: "way", label: "How a photo gets to S3", options: [["lambda", "through the function"], ["server", "through our containers"], ["url", "directly, with a signed link"]] },
  access: { key: "access", label: "Who can read the bucket", options: [["public", "everybody"], ["private", "only we can"]] },
  life: { key: "life", label: "A signed link works for", options: [["7d", "7 days"], ["10m", "10 minutes"]] },
  standby: { key: "standby", label: "A copy in a second zone", options: [["none", "no"], ["multi", "a standby (Multi-AZ)"]] },
  reports: { key: "reports", label: "Where the reports read", options: [["main", "the main database"], ["standby", "the standby"], ["replica", "a read replica"]] },
  key: { key: "key", label: "Partition key", options: [["date", "the date"], ["shard", "the date plus a number 0–9"], ["order", "the order id"], ["customer", "the customer id"]] },
  index: { key: "index", label: "A second index", options: [["none", "none"], ["customer", "by customer"]] },
  place: { key: "place", label: "Where the containers are", options: [["private", "in private subnets"], ["public", "in public subnets"]] },
  route: { key: "route", label: "The way out", options: [["nat", "NAT gateway"], ["none", "none"], ["endpoint", "NAT, and an S3 endpoint"]] },
  cols: { key: "cols", label: "Columns", options: [["all", "SELECT *"], ["three", "the three it needs"]] },
  table: { key: "table", label: "The table", options: [["flat", "one big table"], ["day", "partitioned by day"]] },
  filter: { key: "filter", label: "The end of the query", options: [["none", "nothing"], ["limit", "LIMIT 100"], ["date", "WHERE: the last 7 days"]] },
  cap: { key: "cap", label: "A limit per query", options: [["none", "none"], ["100", "at most 100 GB"]] },
} satisfies Record<string, Setting>;

/** The text with some lines only there when a condition holds: “?name|text”. */
const text = (source: string, on: Readonly<Record<string, boolean>>): string =>
  source
    .replace(/^\n+|\s+$/g, "")
    .split("\n")
    .flatMap((l) => {
      const m = /^\?([\w-]+)\|(.*)$/.exec(l);
      return m ? (on[m[1]] ? [m[2]] : []) : [l];
    })
    .join("\n");
const opts = (c: Cfg): Record<string, boolean> => Object.fromEntries(Object.entries(c).map(([k, v]) => [`${k}-${v}`, true]));

/* ------------------------------------------------------------------ 1. the key in the old commit */
const keys: CloudProblem = {
  id: "keys",
  title: "The key in an old commit",
  pattern: "IAM · “how does your service log in to AWS?”",
  goal: "Nobody can use what they find in the repository, and the service can do its job and nothing else.",
  hint: "There are two questions: how does the service prove who it is, and what may it do then? The best secret is one that doesn’t exist.",
  win: "A role gives the service short-lived credentials that renew themselves, so there’s nothing to leak. And the policy names two actions on one bucket, so a bug in the service can’t reach the rest.",
  cases: "calls in the service’s name",
  settings: [S.login, S.policy],
  goals: [
    { label: "The key from the old commit is worth nothing", types: ["stolen"] },
    { label: "A bug in the service can’t reach other data", types: ["wide"] },
    { label: "The service can still read and write its files", types: ["denied"] },
  ],
  fixes: () => ({
    stolen: { fix: "give the service a role, and delete the key", key: "login" },
    wide: { fix: "allow only the two actions it needs, on its own bucket", key: "policy" },
    denied: { fix: "allow it to write to its bucket, too", key: "policy" },
  }),
  setup: (c) => {
    const actions = { all: ['"*"'], s3: ['"s3:*"'], read: ['"s3:GetObject"'], exact: ['"s3:GetObject"', '"s3:PutObject"'] }[c.policy]!;
    const on = c.policy === "all" || c.policy === "s3" ? '"*"' : '"arn:aws:s3:::receipts/*"';
    return text(
      `
?key|// application.properties, committed in 2024
?key|aws.accessKeyId=AKIA…EXAMPLE
?key|aws.secretKey=wJal…EXAMPLEKEY
?store|// application.properties: the key is now read from a secret store
?store|// the commit from 2024 is still there, and so is the key in it
?store|spring.config.import=aws-secretsmanager:receipts/aws-key
?rotate|// application.properties: a job writes a new key every 90 days
?rotate|aws.accessKeyId=AKIA…EXAMPLE2
?rotate|aws.secretKey=9fKq…EXAMPLEKEY
?role|// application.properties: nothing. The SDK finds the role by itself.

?user|resource "aws_iam_user" "receipts" {
?user|  name = "receipts"
?user|}
?role|resource "aws_iam_role" "receipts" {
?role|  name = "receipts"
?role|  assume_role_policy = jsonencode({
?role|    Version = "2012-10-17"
?role|    Statement = [{
?role|      Effect    = "Allow"
?role|      Principal = { Service = "ecs-tasks.amazonaws.com" }
?role|      Action    = "sts:AssumeRole"
?role|    }]
?role|  })
?role|}

?user|resource "aws_iam_user_policy" "receipts" {
?user|  user = aws_iam_user.receipts.name
?role|resource "aws_iam_role_policy" "receipts" {
?role|  role = aws_iam_role.receipts.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = [${actions.join(", ")}]
      Resource = ${on}
    }]
  })
}`,
      { [c.login]: true, user: c.login !== "role" },
    );
  },
  run: (c, n) => {
    const d = dice(n);
    const who = d.next();
    const may = (what: "get" | "put" | "other"): boolean => (what === "get" ? true : what === "put" ? c.policy !== "read" : c.policy === "all" || c.policy === "s3");
    if (who < 0.5) {
      const put = d.chance(0.5);
      const steps: Step[] = [
        { who: "Service", what: c.login === "role" ? "Gets credentials for its role. They run out by themselves" : "Uses its access key" },
        { who: "Service", what: put ? "Saves a new receipt: s3:PutObject" : "Reads a receipt: s3:GetObject" },
      ];
      if (may(put ? "put" : "get")) return good([...steps, { who: "IAM", what: "An Allow fits, no Deny. Done", tone: "fix" }]);
      return wrong("denied", "The service may read but not write, so no new receipt is saved. What isn’t allowed is denied.", [...steps, { who: "IAM", what: "No Allow for s3:PutObject. Access denied", tone: "bad" }]);
    }
    if (who < 0.75) {
      const day = d.int(1, 365);
      const steps: Step[] = [{ who: "A stranger", what: `Finds the commit from 2024 ${day} days after the code became public` }];
      const works = c.login === "key" || c.login === "store" || (c.login === "rotate" && day <= 90);
      if (!works) return good([...steps, { who: "IAM", what: c.login === "role" ? "This key was deleted. The service has no key at all" : "This key was replaced. It doesn’t work any more", tone: "fix" }]);
      const reach = c.policy === "all" ? "opens every service in the account" : c.policy === "s3" ? "copies every bucket" : "reads the receipts of all customers";
      return wrong("stolen", `Someone finds the key in an old commit and ${reach}. ${c.login === "rotate" ? "A key that is replaced every 90 days still works for up to 90." : "Old commits stay, and a key works until somebody deletes it."}`, [...steps, { who: "A stranger", what: "Uses the key from home. It still works", tone: "bad" }, { who: "A stranger", what: `Now ${reach}`, tone: "bad" }]);
    }
    const target = d.pick(["the customer list", "the backups", "the salary files"]);
    const steps: Step[] = [
      { who: "Attacker", what: "Finds a bug: the service opens any file whose name you send" },
      { who: "Attacker", what: `Asks for ${target}, in another bucket` },
    ];
    if (!may("other")) return good([...steps, { who: "IAM", what: "The role has no Allow for that bucket. Access denied", tone: "fix" }]);
    return wrong("wide", `A small bug in the service gives away ${target}, because the service may read every bucket.`, [...steps, { who: "IAM", what: `Action ${c.policy === "all" ? "“*”" : "“s3:*”"} on all resources: allowed`, tone: "bad" }]);
  },
  kpis: (c) => [
    { label: "Keys that can leak", value: c.login === "role" ? "0" : "1", tone: c.login === "role" ? "ok" : "bad" },
    { label: "A found key works for", value: { key: "ever", store: "ever", rotate: "up to 90 days", role: "no key" }[c.login]! },
    { label: "It can reach", value: { all: "the whole account", s3: "all buckets", read: "one bucket", exact: "one bucket" }[c.policy]!, tone: c.policy === "all" || c.policy === "s3" ? "bad" : undefined },
  ],
  google: "A service account attached to Cloud Run or GKE does the same. Don’t download its key file. For access from outside, use Workload Identity Federation.",
};

/* ------------------------------------------------------------------ 2. a slow first click */
const CALLS = 300_000;
const startS = (c: Cfg): number => ({ "512": { plain: 4.5, snap: 0.8 }, "1769": { plain: 2.4, snap: 0.4 } })[c.memory as "512" | "1769"][c.start === "snap" ? "snap" : "plain"];
const workS = (c: Cfg): number => (c.memory === "512" ? 0.4 : 0.12);
const gb = (c: Cfg): number => Number(c.memory) / 1024;
const cold: CloudProblem = {
  id: "cold",
  title: "The first click takes five seconds",
  pattern: "Lambda · “what is a cold start, and what do you do about it?”",
  goal: "Every answer comes in under a second, for at most $10 a month.",
  hint: "Where does the time go: into the start or into the work? More memory also means more CPU. And keeping things warm costs money around the clock.",
  win: "SnapStart starts Java from a stored picture of the started program, and for Java it costs nothing extra. The bigger memory setting costs almost the same, because the function gets more CPU and is done sooner.",
  cases: "requests on a quiet day",
  settings: [S.start, S.memory],
  goals: [{ label: "Every answer in under one second", types: ["cold"] }],
  maxBill: 10,
  fixes: (c) => ({
    cold: c.start === "snap" ? { fix: "give it more memory: it gets more CPU with it", key: "memory" } : { fix: "start new environments from a snapshot", key: "start" },
    bill: { fix: "don’t keep five ready day and night. Make the start itself short", key: "start" },
  }),
  setup: (c) =>
    text(
      `
resource "aws_lambda_function" "api" {
  function_name = "receipts-api"
  runtime       = "java21"
  handler       = "app.Handler::handleRequest"
  role          = aws_iam_role.api.arn
  filename      = "api.jar"
  memory_size   = ${c.memory}
  timeout       = 10
?snap|  publish       = true
?warm|  publish       = true
?snap|
?snap|  snap_start {
?snap|    apply_on = "PublishedVersions"
?snap|  }
}
?warm|
?warm|resource "aws_lambda_provisioned_concurrency_config" "api" {
?warm|  function_name                     = aws_lambda_function.api.function_name
?warm|  qualifier                         = aws_lambda_function.api.version
?warm|  provisioned_concurrent_executions = 5
?warm|}
?ping|
?ping|resource "aws_cloudwatch_event_rule" "ping" {
?ping|  name                = "keep-warm"
?ping|  schedule_expression = "rate(5 minutes)"
?ping|}
?ping|
?ping|resource "aws_cloudwatch_event_target" "ping" {
?ping|  rule = aws_cloudwatch_event_rule.ping.name
?ping|  arn  = aws_lambda_function.api.arn
?ping|}`,
      { [c.start]: true },
    ),
  run: (c, n) => {
    const d = dice(n);
    const x = d.next();
    const kind = x < 0.12 ? "pause" : x < 0.24 ? "together" : "warm";
    const isCold = kind !== "warm" && c.start !== "warm" && !(c.start === "ping" && kind === "pause");
    const work = workS(c) * (0.85 + d.next() * 0.3);
    const init = isCold ? startS(c) * (0.9 + d.next() * 0.2) : 0;
    const all = init + work;
    const s = (v: number) => `${v.toFixed(1)} s`;
    const steps: Step[] = [
      { who: "Request", what: kind === "pause" ? "Comes after a quiet half hour. No environment is left" : kind === "together" ? "Comes while the only environment is busy. One environment handles one request at a time" : "An environment is free" },
      isCold ? { who: "Lambda", what: `${c.start === "snap" ? "Starts a new one from the snapshot" : "Starts a new one: Java, Spring, your classes"}: ${s(init)}`, tone: all > 1 ? "bad" : undefined } : { who: "Lambda", what: c.start === "warm" && kind !== "warm" ? "One of the five that are kept ready takes it" : c.start === "ping" && kind === "pause" ? "The ping has kept one alive" : "It’s used again. No start", tone: "fix" },
      { who: "Function", what: `Works for ${s(work)}` },
    ];
    if (all <= 1) return good([...steps, { who: "Request", what: `Answered after ${s(all)}` }]);
    return wrong("cold", kind === "pause" ? `The first request after a quiet time waits ${s(all)}: a new environment has to start.` : `Two requests at once need two environments, and the second one has to start: ${s(all)}.`, [...steps, { who: "Request", what: `Answered after ${s(all)}`, tone: "bad" }]);
  },
  bill: (c): BillLine[] => {
    const run = CALLS * workS(c) * gb(c);
    return [
      { what: `${CALLS.toLocaleString("en-US")} calls`, usd: (CALLS / 1e6) * PRICE.lambdaPerMillion },
      { what: "Time they run", usd: run * (c.start === "warm" ? PRICE.warmRunGbS : PRICE.lambdaGbS) },
      ...(c.start === "warm" ? [{ what: "Five kept ready, day and night", usd: 5 * gb(c) * MONTH_S * PRICE.warmGbS }] : []),
    ];
  },
  kpis: (c) => [
    { label: "A new start takes", value: c.start === "warm" ? "0 s" : `${startS(c)} s` },
    { label: "The work takes", value: `${workS(c)} s` },
    { label: "Kept ready", value: c.start === "warm" ? "5" : c.start === "ping" ? "1" : "0" },
  ],
  google: "Cloud Run also starts from zero by default. Set a minimum of one instance. One instance takes up to 80 requests at once by default, so fewer starts are needed.",
};

/* ------------------------------------------------------------------ 3. the sale and the database */
const DB_MAX = 100;
/** How many requests are in work when the n-th one of the sale comes. */
const crowd = (n: number): number => Math.round(40 + 360 * Math.exp(-(((n - 100) / 45) ** 2)));
const burst: CloudProblem = {
  id: "burst",
  title: "The sale starts, and the database says no",
  pattern: "Lambda and RDS · “your function scales. Does the database?”",
  goal: "No order gets lost when 400 requests come at once. The database takes 100 connections.",
  hint: "Every running function has its own connection. A limit protects the database, but what happens to the requests above it?",
  win: "Two good answers. A proxy shares a few connections among many functions, so the customer waits a little and gets the result. A queue takes everything and lets a fixed number of workers go through it, so the customer gets “order received”.",
  cases: "orders in the first minutes of the sale",
  settings: [S.path],
  goals: [
    { label: "The database never refuses a connection", types: ["refused"] },
    { label: "No order is turned away", types: ["throttled"] },
  ],
  fixes: () => ({
    refused: { fix: "put something between the functions and the database that shares a few connections, or a queue", key: "path" },
    throttled: { fix: "let the orders wait in a queue or at a proxy, instead of turning them away", key: "path" },
  }),
  setup: (c) =>
    text(
      `
resource "aws_db_instance" "orders" {
  identifier        = "orders"
  engine            = "postgres"
?small|  instance_class    = "db.t4g.medium"
?bigger|  instance_class    = "db.t4g.large"
  allocated_storage = 100
  // in its parameter group: max_connections = ${c.path === "bigger" ? 2 * DB_MAX : DB_MAX}
}

resource "aws_lambda_function" "order" {
  function_name = "place-order"
  // each environment opens one connection
?limit|  reserved_concurrent_executions = 80
?direct|  environment { variables = { DB_HOST = aws_db_instance.orders.address } }
?limit|  environment { variables = { DB_HOST = aws_db_instance.orders.address } }
?bigger|  environment { variables = { DB_HOST = aws_db_instance.orders.address } }
?queue|  environment { variables = { DB_HOST = aws_db_instance.orders.address } }
?proxy|  environment { variables = { DB_HOST = aws_db_proxy.orders.endpoint } }
}
?proxy|
?proxy|resource "aws_db_proxy" "orders" {
?proxy|  name           = "orders"
?proxy|  engine_family  = "POSTGRESQL"
?proxy|  role_arn       = aws_iam_role.proxy.arn
?proxy|  vpc_subnet_ids = var.private_subnets
?proxy|  auth { secret_arn = aws_secretsmanager_secret.db.arn }
?proxy|}
?queue|
?queue|resource "aws_sqs_queue" "orders" {
?queue|  name = "orders"
?queue|}
?queue|
?queue|resource "aws_lambda_event_source_mapping" "orders" {
?queue|  event_source_arn = aws_sqs_queue.orders.arn
?queue|  function_name    = aws_lambda_function.order.arn
?queue|  scaling_config { maximum_concurrency = 50 }
?queue|}`,
      { [c.path]: true, small: c.path !== "bigger" },
    ),
  run: (c, n) => {
    const d = dice(n);
    const load = crowd(n);
    const max = c.path === "bigger" ? 2 * DB_MAX : DB_MAX;
    const steps: Step[] = [{ who: "Order", what: `Comes in. ${load} orders are in work at this moment` }];
    if (c.path === "queue") {
      const wait = Math.max(0, Math.round((load - 50) / 12));
      return good([...steps, { who: "Queue", what: "Takes it. The customer sees “order received”", tone: "fix" }, { who: "Worker", what: `One of at most 50 saves it ${wait ? `${wait} s later` : "at once"}` }]);
    }
    if (c.path === "proxy") return good([...steps, { who: "Proxy", what: load > DB_MAX ? `All its connections are busy. It lets this one wait ${Math.round((load - DB_MAX) / 2)} ms` : "Has a free connection", tone: "fix" }, { who: "Database", what: "Saves the order" }]);
    if (c.path === "limit") {
      if (load > 80 && d.next() < (load - 80) / load) return wrong("throttled", `${load} orders at once, and only 80 functions may run. This customer gets “too many requests”, on the best day of the year.`, [...steps, { who: "Lambda", what: "80 are running already. Error 429", tone: "bad" }]);
      return good([...steps, { who: "Lambda", what: "One of at most 80 takes it" }, { who: "Database", what: "Saves the order" }]);
    }
    steps.push({ who: "Lambda", what: `Starts as many as it needs: ${load}` });
    if (load > max && d.next() < (load - max) / load) return wrong("refused", `${load} functions want ${load} connections, and the database takes ${max}. This order fails with “too many clients”.`, [...steps, { who: "Database", what: `“Too many clients already”: ${max} are connected`, tone: "bad" }]);
    return good([...steps, { who: "Database", what: "Connected. Saves the order" }]);
  },
  kpis: (c) => [
    { label: "Functions at the peak", value: String({ limit: 80, queue: 50 }[c.path] ?? crowd(100)) },
    { label: "Connections they need", value: String({ limit: 80, queue: 50, proxy: DB_MAX }[c.path] ?? crowd(100)), tone: c.path === "direct" || c.path === "bigger" ? "bad" : undefined },
    { label: "The database takes", value: String(c.path === "bigger" ? 2 * DB_MAX : DB_MAX) },
  ],
  google: "The same trap with Cloud Run and Cloud SQL: set a maximum number of instances and a small pool in each, or put Pub/Sub or Cloud Tasks in between.",
};

/* ------------------------------------------------------------------ 4. paid twice */
const twice: CloudProblem = {
  id: "twice",
  title: "Some suppliers get paid twice",
  pattern: "SQS · “what is the visibility timeout?”",
  goal: "Every payment goes out once: none is lost, none is doubled, and no two workers do the same one.",
  hint: "SQS hides a message while someone works on it, and shows it again when the time is up. Compare that time with how long the work takes. And what if a worker dies right after paying?",
  win: "The message stays hidden for longer than the longest work, and it’s deleted only when the work is done. That still means “at least once”: a worker can die after paying. The payment id covers that case, because the bank pays each id once.",
  cases: "payments from the queue",
  settings: [S.timeout, S.del, S.check],
  goals: [
    { label: "No payment is lost", types: ["lost"] },
    { label: "No payment goes out twice", types: ["twice"] },
    { label: "No two workers do the same one", types: ["both"] },
  ],
  fixes: (c) => ({
    lost: { fix: "delete the message after the work, not before", key: "del" },
    twice: c.check === "key" ? { fix: "hide the message for longer than the work takes", key: "timeout" } : { fix: "send the payment id along, so that the bank pays each one once", key: "check" },
    both: { fix: "hide the message for longer than the work takes", key: "timeout" },
  }),
  setup: (c) =>
    text(
      `
resource "aws_sqs_queue" "payments" {
?plain|  name                       = "payments"
?check-fifo|  name                       = "payments.fifo"
?check-fifo|  fifo_queue                 = true
  visibility_timeout_seconds = ${c.timeout}
}

// PaymentWorker.java
void handle(Message m) {
?del-before|  sqs.deleteMessage(r -> r.queueUrl(url).receiptHandle(m.receiptHandle()));
  Payment p = parse(m.body());
?nokey|  bank.pay(p.supplier(), p.cents());                  // 5 to 110 seconds
?check-key|  bank.pay(p.supplier(), p.cents(), p.id());          // the bank pays each id once
?del-after|  sqs.deleteMessage(r -> r.queueUrl(url).receiptHandle(m.receiptHandle()));
}`,
      { ...opts(c), plain: c.check !== "fifo", nokey: c.check !== "key" },
    ),
  run: (c, n) => {
    const d = dice(n);
    const secs = d.next() < 0.7 ? d.int(5, 28) : d.int(31, 110);
    const dies = d.chance(0.06) ? d.pick(["early", "late"] as const) : null;
    const hide = Number(c.timeout);
    const once = c.check === "key";
    const steps: Step[] = [{ who: "Worker A", what: `Takes the message. It’s hidden for ${hide === 30 ? "30 seconds" : "6 minutes"}` }];
    if (c.del === "before") {
      steps.push({ who: "Worker A", what: "Deletes it, then starts to work" });
      if (dies === "early") return wrong("lost", "The worker died in the middle of its work. The message was deleted already, so nobody will ever pay this one.", [...steps, { who: "Worker A", what: "Dies before it has paid", tone: "bad" }, { who: "Queue", what: "Knows nothing about this payment any more", tone: "bad" }]);
      return good([...steps, { who: "Bank", what: `Pays, after ${secs} seconds` }]);
    }
    if (dies) {
      steps.push({ who: "Worker A", what: dies === "late" ? `Pays after ${secs} seconds, and dies before it can delete the message` : "Dies before it has paid", tone: "bad" }, { who: "Queue", what: "The time is up. It shows the message again" });
      if (dies === "early") return good([...steps, { who: "Worker B", what: "Takes it, pays, deletes it", tone: "fix" }]);
      if (once) return good([...steps, { who: "Worker B", what: "Takes it and sends the same payment id" }, { who: "Bank", what: "Knows this id. “Already paid”", tone: "fix" }]);
      return wrong("twice", "The worker paid and died before it could delete the message. The next one pays again. No timeout helps against that.", [...steps, { who: "Worker B", what: "Takes it and pays again", tone: "bad" }]);
    }
    if (secs > hide) {
      steps.push({ who: "Queue", what: `30 seconds are over. It shows the message again${c.check === "fifo" ? ". A FIFO queue does that, too" : ""}` }, { who: "Worker B", what: "Takes it and starts the same work", tone: "bad" }, { who: "Worker A", what: `Is done after ${secs} seconds` });
      if (once) return wrong("both", `The work takes ${secs} seconds, and after 30 a second worker starts the same one. The bank pays once, but you do everything twice.`, [...steps, { who: "Bank", what: "Pays the first one, refuses the second", tone: "fix" }]);
      return wrong("twice", `The work takes ${secs} seconds. After 30 the message comes back, a second worker takes it, and the supplier is paid twice.`, [...steps, { who: "Bank", what: "Pays both", tone: "bad" }]);
    }
    return good([...steps, { who: "Bank", what: `Pays, after ${secs} seconds` }, { who: "Worker A", what: "Deletes the message" }]);
  },
  kpis: (c) => [
    { label: "The longest work takes", value: "110 s" },
    { label: "A message stays hidden", value: `${c.timeout} s`, tone: c.timeout === "30" ? "bad" : undefined },
    { label: "SQS promises", value: "at least once" },
  ],
  google: "Pub/Sub calls it the acknowledgement deadline: 10 seconds by default, 600 at most. The client library makes it longer while it works. It’s “at least once”, too.",
};

/* ------------------------------------------------------------------ 5. one bad message */
const poison: CloudProblem = {
  id: "poison",
  title: "One bad message, nine good ones",
  pattern: "SQS and Lambda · “what is a dead-letter queue?”",
  goal: "Good messages are handled once. Bad ones are kept for a person to look at.",
  hint: "The function gets ten messages at a time. What does SQS do with all ten if it throws? And what happens to a message that can never succeed?",
  win: "The function reports only the message that failed, so nine are done. After five tries the bad one moves to a second queue, where it waits, with an alarm on it, until someone looks.",
  cases: "messages, in batches of ten",
  settings: [S.report, S.aside],
  goals: [
    { label: "Good messages are handled once", types: ["again", "with"] },
    { label: "Bad ones are kept and seen", types: ["gone"] },
  ],
  fixes: () => ({
    again: { fix: "report only the message that failed", key: "report" },
    with: { fix: "report only the message that failed", key: "report" },
    gone: { fix: "move it to a dead-letter queue after a few tries", key: "aside" },
  }),
  setup: (c) =>
    text(
      `
resource "aws_sqs_queue" "mails" {
  name                       = "mails"
  message_retention_seconds  = 345600             // 4 days, the default
  visibility_timeout_seconds = 180                // 6 × the function’s timeout
?aside-dlq|  redrive_policy = jsonencode({
?aside-dlq|    deadLetterTargetArn = aws_sqs_queue.mails_failed.arn
?aside-dlq|    maxReceiveCount     = 5
?aside-dlq|  })
}
?aside-dlq|
?aside-dlq|resource "aws_sqs_queue" "mails_failed" {
?aside-dlq|  name                      = "mails-failed"
?aside-dlq|  message_retention_seconds = 1209600          // 14 days
?aside-dlq|}

resource "aws_lambda_event_source_mapping" "mails" {
  event_source_arn = aws_sqs_queue.mails.arn
  function_name    = aws_lambda_function.mails.arn
  batch_size       = ${c.report === "one" ? 1 : 10}
?report-partial|  function_response_types = ["ReportBatchItemFailures"]
}

// MailHandler.java
?throws|for (var m : event.getRecords()) send(m);        // one exception ends it all
?report-partial|var failed = new ArrayList<BatchItemFailure>();
?report-partial|for (var m : event.getRecords()) {
?report-partial|  try { send(m); }
?report-partial|  catch (Exception e) { failed.add(new BatchItemFailure(m.getMessageId())); }
?report-partial|}
?report-partial|return new SQSBatchResponse(failed);`,
      { ...opts(c), throws: c.report !== "partial" },
    ),
  run: (c, n) => {
    // which ones are bad: about every other batch has one
    const badAt = (batch: number): number | null => (dice(batch + 900).chance(0.5) ? dice(batch + 400).int(3, 9) : null);
    const batch = Math.floor((n - 1) / 10);
    const place = ((n - 1) % 10) + 1;
    const bad = badAt(batch);
    const steps: Step[] = [{ who: "SQS", what: c.report === "one" ? "Gives it to a function on its own" : `Hands it over as number ${place} of ten` }];
    if (place === bad) {
      steps.push({ who: "Function", what: "Fails: the address is empty. It will fail every time", tone: "bad" });
      if (c.aside === "dlq") return good([...steps, { who: "SQS", what: "Tries five times, then moves it to mails-failed", tone: "fix" }, { who: "Alarm", what: "“1 message in mails-failed.” Somebody looks at it", tone: "fix" }]);
      return wrong("gone", "This message can never succeed. It’s tried again and again for four days. Then SQS deletes it, and nobody has seen it.", [...steps, { who: "SQS", what: "Shows it again after 3 minutes, for four days" }, { who: "SQS", what: "The four days are over. It’s deleted", tone: "bad" }]);
    }
    if (bad === null || c.report !== "whole") {
      if (bad !== null && c.report === "partial") return good([...steps, { who: "Function", what: "Sends the mail" }, { who: "Function", what: `Reports only number ${bad}. The other nine are deleted`, tone: "fix" }]);
      return good([...steps, { who: "Function", what: "Sends the mail" }, { who: "SQS", what: "Deletes it" }]);
    }
    if (place < bad) steps.push({ who: "Function", what: "Sends the mail" }, { who: "Function", what: `Number ${bad} throws, so the whole batch counts as failed`, tone: "bad" });
    else steps.push({ who: "Function", what: `Number ${bad} throws. It never gets to this one`, tone: "bad" });
    if (c.aside === "dlq") return wrong("with", `The batch failed five times because of one bad message, and then all of them went to the dead-letter queue. ${place < bad ? "This customer got five mails." : "This customer got none."}`, [...steps, { who: "SQS", what: "After five tries all ten go to mails-failed", tone: "bad" }]);
    return wrong("again", place < bad ? "The mail was sent. Then another message failed, the whole batch came back, and this customer got the same mail again and again." : "A bad message sits in front of it. The batch fails each time before this one gets its turn.", [...steps, { who: "SQS", what: "Shows all ten again after 3 minutes", tone: "bad" }]);
  },
  kpis: (c) => [
    { label: "Messages per call", value: c.report === "one" ? "1" : "10" },
    { label: "Function calls for 1 million", value: c.report === "one" ? "1,000,000" : "100,000" },
    { label: "A bad message ends", value: c.aside === "dlq" ? "in a queue for people" : "deleted, unseen", tone: c.aside === "dlq" ? "ok" : "bad" },
  ],
  google: "Pub/Sub has dead-letter topics: after 5 to 100 tries, as you choose. There each message is acknowledged on its own.",
};

/* ------------------------------------------------------------------ 6. photos */
const upload: CloudProblem = {
  id: "upload",
  title: "The photo that’s too big",
  pattern: "S3 · “how do users upload large files?”",
  goal: "Photos and videos up to 60 MB arrive, and nobody else can open them.",
  hint: "Does the file have to go through your code at all? Your code only has to decide who may upload what, and where to.",
  win: "Your code checks who is asking and signs a link for exactly one file. The phone then sends the file straight to S3, so size and slow phones are no longer your problem. The link is short-lived, and the bucket is closed to everybody else.",
  cases: "uploads and curious visitors",
  settings: [S.way, S.access, S.life],
  goals: [
    { label: "Every upload arrives", types: ["big", "memory"] },
    { label: "Nobody else can open a photo", types: ["open", "old"] },
  ],
  fixes: () => ({
    big: { fix: "let the phone send the file straight to S3, with a signed link", key: "way" },
    memory: { fix: "let the phone send the file straight to S3, with a signed link", key: "way" },
    open: { fix: "close the bucket to the public", key: "access" },
    old: { fix: "let the links run out after a few minutes", key: "life" },
  }),
  setup: (c) =>
    text(
      `
// PhotoController.java
?way-lambda|void upload(APIGatewayProxyRequestEvent r) {           // at most 6 MB
?way-lambda|  byte[] photo = Base64.getDecoder().decode(r.getBody());
?way-lambda|  s3.putObject(b -> b.bucket("photos").key(newKey()), RequestBody.fromBytes(photo));
?way-lambda|}
?way-server|void upload(MultipartFile photo) throws IOException {   // held in memory
?way-server|  s3.putObject(b -> b.bucket("photos").key(newKey()),
?way-server|      RequestBody.fromBytes(photo.getBytes()));
?way-server|}
?way-url|URL uploadLink(User user) {
?way-url|  var ask = PutObjectPresignRequest.builder()
?way-url|      .signatureDuration(${c.life === "7d" ? "Duration.ofDays(7)" : "Duration.ofMinutes(10)"})
?way-url|      .putObjectRequest(b -> b.bucket("photos").key(newKeyFor(user)))
?way-url|      .build();
?way-url|  return presigner.presignPutObject(ask).url();
?way-url|}

URL viewLink(String key) {
?access-public|  return publicUrl("photos", key);                     // the plain address
?access-private|  var ask = GetObjectPresignRequest.builder()
?access-private|      .signatureDuration(${c.life === "7d" ? "Duration.ofDays(7)" : "Duration.ofMinutes(10)"})
?access-private|      .getObjectRequest(b -> b.bucket("photos").key(key))
?access-private|      .build();
?access-private|  return presigner.presignGetObject(ask).url();
}

resource "aws_s3_bucket_public_access_block" "photos" {
  bucket                  = aws_s3_bucket.photos.id
  block_public_acls       = ${c.access === "private"}
  block_public_policy     = ${c.access === "private"}
  ignore_public_acls      = ${c.access === "private"}
  restrict_public_buckets = ${c.access === "private"}
}`,
      opts(c),
    ),
  run: (c, n) => {
    const d = dice(n);
    const x = d.next();
    if (x < 0.72) {
      const mb = d.next() < 0.45 ? d.int(1, 5) : d.int(7, 60);
      const steps: Step[] = [{ who: "Phone", what: `Wants to upload ${mb} MB` }];
      if (c.way === "url") return good([...steps, { who: "Our code", what: `Knows the user, signs a link for one file, good for ${c.life === "7d" ? "7 days" : "10 minutes"}`, tone: "fix" }, { who: "Phone", what: "Sends the file straight to S3" }]);
      if (c.way === "lambda") {
        if (mb > 6) return wrong("big", `A Lambda function takes at most 6 MB in a request. This upload has ${mb} MB and never reaches the code.`, [...steps, { who: "Lambda", what: "Request too large. Error 413", tone: "bad" }]);
        return good([...steps, { who: "Function", what: "Gets it and passes it on to S3" }]);
      }
      if (mb > 30 && d.chance(0.35)) return wrong("memory", `Ten people upload videos at once, and each container holds them in memory. One of them runs out of it, and all its uploads are gone.`, [...steps, { who: "Container", what: "Already holds nine other files" }, { who: "Container", what: "Out of memory. It’s stopped", tone: "bad" }]);
      return good([...steps, { who: "Container", what: `Holds ${mb} MB in memory, then sends it on to S3` }]);
    }
    if (x < 0.86) {
      const steps: Step[] = [{ who: "A stranger", what: "Tries the plain address of someone’s photo" }];
      if (c.access === "private") return good([...steps, { who: "S3", what: "Access denied", tone: "fix" }]);
      return wrong("open", "The bucket is public. Whoever has or guesses the address sees the photo, and so do search engines.", [...steps, { who: "S3", what: "The bucket is public. Here you are", tone: "bad" }]);
    }
    const days = d.int(1, 5);
    const steps: Step[] = [{ who: "A stranger", what: `Finds a link to a photo in a chat, ${days} ${days === 1 ? "day" : "days"} old` }];
    if (c.access === "public") return wrong("open", "The bucket is public, so an old link works for everybody and for ever.", [...steps, { who: "S3", what: "The bucket is public. Here you are", tone: "bad" }]);
    if (c.life === "10m") return good([...steps, { who: "S3", what: "This link ran out after 10 minutes. Access denied", tone: "fix" }]);
    return wrong("old", `A signed link works for whoever has it. This one is good for 7 days, and it’s only ${days} ${days === 1 ? "day" : "days"} old.`, [...steps, { who: "S3", what: "The signature is right. Here you are", tone: "bad" }]);
  },
  kpis: (c) => [
    { label: "The largest upload", value: { lambda: "6 MB", server: "until memory is full", url: "5 GB" }[c.way]!, tone: c.way === "lambda" ? "bad" : undefined },
    { label: "Goes through our code", value: c.way === "url" ? "only the link" : "every byte" },
    { label: "Open to the public", value: c.access === "public" ? "yes" : "no", tone: c.access === "public" ? "bad" : "ok" },
  ],
  google: "Cloud Storage has signed URLs that work the same way, and “public access prevention” for the bucket.",
};

/* ------------------------------------------------------------------ 7. the standby */
const standby: CloudProblem = {
  id: "standby",
  title: "The standby that nobody can ask",
  pattern: "RDS · “Multi-AZ or a read replica?”",
  goal: "Orders stay fast while the reports run, and a lost zone costs at most two minutes.",
  hint: "Two different problems: too much reading, and a zone that fails. One kind of copy is for reading, the other one is for taking over.",
  win: "A standby gets every change before the order counts as saved, and takes over by itself, but you can’t ask it anything. A read replica answers questions, but it’s a little behind. They solve different problems, so here you need both.",
  cases: "minutes of one evening",
  settings: [S.reports, S.standby],
  goals: [
    { label: "Orders are fast while the reports run", types: ["slow"] },
    { label: "The reports arrive", types: ["noreport"] },
    { label: "A lost zone costs at most two minutes", types: ["down"], allow: 2 },
  ],
  fixes: () => ({
    slow: { fix: "let the reports read from a read replica", key: "reports" },
    noreport: { fix: "let the reports read from a read replica. A standby can’t be asked", key: "reports" },
    down: { fix: "add a standby in a second zone (Multi-AZ)", key: "standby" },
  }),
  setup: (c) =>
    text(
      `
resource "aws_db_instance" "orders" {
  identifier              = "orders"
  engine                  = "postgres"
  instance_class          = "db.m7g.large"
  allocated_storage       = 200
  backup_retention_period = 7
?standby-none|  multi_az                = false
?standby-multi|  multi_az                = true
}
?reports-replica|
?reports-replica|resource "aws_db_instance" "orders_read" {
?reports-replica|  identifier          = "orders-read"
?reports-replica|  replicate_source_db = aws_db_instance.orders.identifier
?reports-replica|  instance_class      = "db.m7g.large"
?reports-replica|}

// application.properties of the report job
?reports-main|spring.datasource.url=jdbc:postgresql://orders.….rds.amazonaws.com/shop
?reports-standby|spring.datasource.url=jdbc:postgresql://<the standby has no address>/shop
?reports-replica|spring.datasource.url=jdbc:postgresql://orders-read.….rds.amazonaws.com/shop`,
      opts(c),
    ),
  run: (c, n) => {
    const clock = `${20 + Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
    const minute = `${clock.replace(/^24/, "00")}`;
    if (n > 60 && n <= 120) {
      const steps: Step[] = [{ who: minute, what: "The reports of the day are running" }];
      if (c.reports === "main") return wrong("slow", "The reports read the whole table on the same database that takes the orders. Every customer waits.", [...steps, { who: "Main database", what: "Reads millions of rows for the report, and takes orders on the side", tone: "bad" }, { who: "Customer", what: "Waits 6 seconds for “thank you”", tone: "bad" }]);
      if (c.reports === "standby") return wrong("noreport", c.standby === "multi" ? "The standby copies and waits. It takes no queries at all until it takes over." : "There’s no standby to ask. And if there was one, it wouldn’t take queries.", [...steps, { who: "Report job", what: "Can’t connect. No report", tone: "bad" }]);
      return good([...steps, { who: "Read replica", what: "Reads for the report. It’s a second or so behind, and that’s fine here", tone: "fix" }, { who: "Main database", what: "Has time for the orders" }]);
    }
    if (n > 180) {
      const since = n - 180;
      const steps: Step[] = [{ who: minute, what: `The zone of the main database went down ${since === 1 ? "a moment" : `${since - 1} ${since === 2 ? "minute" : "minutes"}`} ago` }];
      if (c.standby === "multi") {
        if (since <= 2) return wrong("down", "RDS switches to the standby by itself. That usually takes one to two minutes.", [...steps, { who: "RDS", what: "Points the same address at the standby", tone: "fix" }, { who: "Customer", what: "Gets an error and tries again" }]);
        return good([...steps, { who: "The old standby", what: "Is the main database now. No order is missing", tone: "fix" }]);
      }
      if (c.reports === "replica" && since > 25) return good([...steps, { who: "On call", what: "Made the read replica the main database, by hand. The last second of orders is missing" }]);
      return wrong("down", c.reports === "replica" ? "Nothing takes over by itself. Somebody has to wake up and promote the read replica by hand." : "The only database was in that zone. Now someone restores last night’s backup, and that takes hours.", [...steps, { who: "Customer", what: "“Service not available”", tone: "bad" }]);
    }
    return good([{ who: minute, what: "A normal minute. Orders come in and are saved" }, ...(c.standby === "multi" ? [{ who: "Standby", what: "Has each order before the customer sees “thank you”" }] : [])]);
  },
  kpis: (c) => [
    { label: "Databases you pay for", value: String(1 + Number(c.standby === "multi") + Number(c.reports === "replica")) },
    { label: "If the zone goes down", value: c.standby === "multi" ? "1 to 2 minutes" : c.reports === "replica" ? "about 25 minutes" : "hours", tone: c.standby === "multi" ? "ok" : "bad" },
    { label: "Copies you can ask", value: c.reports === "replica" ? "1" : "0" },
  ],
  google: "Cloud SQL works the same way: “high availability” is a standby that can’t be asked (it takes over in about a minute), read replicas are separate.",
};

/* ------------------------------------------------------------------ 8. today's partition */
const PART_MAX = 1000;
const writes = (n: number): number => Math.round(500 + 3500 * Math.exp(-(((n - 120) / 60) ** 2)));
const hot: CloudProblem = {
  id: "hot",
  title: "Everybody writes to “today”",
  pattern: "DynamoDB · “how do you choose the partition key?”",
  goal: "4,000 orders a second are saved, and a customer’s orders come up without reading the whole table.",
  hint: "Rows with the same partition key live together, and one partition takes 1,000 writes a second. Then look at the question the app asks most: which key does it have in its hand?",
  win: "Choose the key from the questions. The app asks “the orders of this customer”, so the customer id is the key: many different values, and one query finds them. With the order id as key, an index by customer does it, too.",
  cases: "seconds of the sale: writes, and customers who look",
  settings: [S.key, S.index],
  goals: [
    { label: "No write is turned away", types: ["throttled"] },
    { label: "A customer’s orders come from one query", types: ["scan"] },
  ],
  fixes: (c) => ({
    throttled: { fix: "take a key with many different values, such as the customer", key: "key" },
    scan: c.key === "date" ? { fix: "use the customer id as the key", key: "key" } : { fix: "add an index by customer", key: "index" },
  }),
  setup: (c) => {
    const [hash, range] = { date: ["orderDate", "orderId"], shard: ["dateShard", "orderId"], order: ["orderId", ""], customer: ["customerId", "orderTime"] }[c.key]!;
    const names = [hash, range, ...(c.index === "customer" ? ["customerId", "orderTime"] : [])].filter((x, i, all) => x && all.indexOf(x) === i);
    return text(
      `
resource "aws_dynamodb_table" "orders" {
  name         = "orders"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "${hash}"${c.key === "shard" ? '             // "2026-12-28#7"' : c.key === "date" ? '             // "2026-12-28"' : ""}
?range|  range_key    = "${range}"
${names.map((x) => `\n  attribute {\n    name = "${x}"\n    type = "S"\n  }`).join("")}
?index-customer|
?index-customer|  global_secondary_index {
?index-customer|    name            = "by-customer"
?index-customer|    hash_key        = "customerId"
?index-customer|    range_key       = "orderTime"
?index-customer|    projection_type = "ALL"
?index-customer|  }
}

// “My orders”
?scan|dynamo.scan(r -> r.tableName("orders")
?scan|    .filterExpression("customerId = :c")…);        // reads everything, then filters
?query|dynamo.query(r -> r.tableName("orders")${c.key === "customer" ? "" : '.indexName("by-customer")'}
?query|    .keyConditionExpression("customerId = :c")…);`,
      { ...opts(c), range: range !== "", scan: c.key !== "customer" && c.index === "none", query: c.key === "customer" || c.index === "customer" },
    ).replace(/\n{3,}/g, "\n\n");
  },
  run: (c, n) => {
    const d = dice(n);
    if (n % 3 === 0) {
      const steps: Step[] = [{ who: "Customer", what: "Opens “My orders”" }];
      if (c.key === "customer") return good([...steps, { who: "DynamoDB", what: "Goes to this customer’s partition and reads 12 orders", tone: "fix" }]);
      if (c.index === "customer") return good([...steps, { who: "DynamoDB", what: "Goes to the index by customer and reads 12 orders", tone: "fix" }, { who: "DynamoDB", what: "The index is a moment behind the table" }]);
      return wrong("scan", `The key is ${{ date: "the date", shard: "the date with a number", order: "the order id" }[c.key]}, and the app only knows the customer. So it reads 90 million orders to find 12.`, [...steps, { who: "DynamoDB", what: "Has no key for “customer”. Reads the whole table", tone: "bad" }, { who: "Customer", what: "Gives up after 30 seconds", tone: "bad" }]);
    }
    const w = writes(n);
    const perPart = c.key === "date" ? w : c.key === "shard" ? w / 10 : 5;
    const steps: Step[] = [{ who: "Shop", what: `Saves an order. ${w.toLocaleString("en-US")} a second are coming in` }];
    if (perPart > PART_MAX && d.next() < (perPart - PART_MAX) / perPart) return wrong("throttled", `All orders of today have the same key, so all ${w.toLocaleString("en-US")} a second go to one partition. It takes 1,000. The others stand idle.`, [...steps, { who: "DynamoDB", what: "Partition “2026-12-28” is full. Try again later", tone: "bad" }]);
    return good([...steps, { who: "DynamoDB", what: c.key === "date" ? "Saved in the partition of today" : c.key === "shard" ? `Saved in one of ten partitions of today, about ${Math.round(perPart)} a second each` : "Saved. The orders are spread over many partitions" }]);
  },
  kpis: (c) => [
    { label: "Writes at the peak", value: "4,000 a second" },
    { label: "The busiest partition gets", value: { date: "4,000 a second", shard: "400 a second", order: "very few", customer: "very few" }[c.key]!, tone: c.key === "date" ? "bad" : undefined },
    { label: "“My orders” reads", value: c.key === "customer" || c.index === "customer" ? "12 orders" : "90 million", tone: c.key === "customer" || c.index === "customer" ? "ok" : "bad" },
  ],
  google: "The same thinking for the row key in Bigtable and the primary key in Spanner: no dates or counters at the front.",
};

/* ------------------------------------------------------------------ 9. the bill */
const S3_GB = 40_000;
const nat: CloudProblem = {
  id: "nat",
  title: "$1,800 for reading our own files",
  pattern: "VPC and cost · “why is the NAT gateway so expensive?”",
  goal: "The bill drops below $50 a month, the partner bank can still be reached, and nothing opens up.",
  hint: "The containers read 40,000 GB a month from S3. Which way does it go? NAT charges for every gigabyte that passes. S3 is an AWS service, so does it have to leave by that door?",
  win: "A gateway endpoint is a direct way from your network to S3. It’s free, and it’s an entry in the route table. The NAT gateway stays for what really goes to the internet, and that is little.",
  cases: "events in a month",
  settings: [S.place, S.route],
  goals: [
    { label: "Our own files take the free way", types: ["paid"] },
    { label: "The partner bank can be reached", types: ["noway"] },
    { label: "A mistake in a rule opens nothing", types: ["open"] },
  ],
  maxBill: 50,
  fixes: () => ({
    paid: { fix: "add a gateway endpoint for S3", key: "route" },
    noway: { fix: "keep the NAT gateway for the internet, and add an endpoint for S3", key: "route" },
    open: { fix: "put the containers back into private subnets", key: "place" },
    bill: { fix: "add a gateway endpoint for S3", key: "route" },
  }),
  setup: (c) =>
    text(
      `
resource "aws_ecs_service" "reports" {
  name          = "reports"
  desired_count = 8
  network_configuration {
?place-private|    subnets          = var.private_subnets
?place-public|    subnets          = var.public_subnets
?place-public|    assign_public_ip = true
    security_groups  = [aws_security_group.reports.id]
  }
}
?gate|
?gate|resource "aws_nat_gateway" "main" {
?gate|  subnet_id     = var.public_subnets[0]
?gate|  allocation_id = aws_eip.nat.id
?gate|}
?gate|
?gate|resource "aws_route" "out" {
?gate|  route_table_id         = aws_route_table.private.id
?gate|  destination_cidr_block = "0.0.0.0/0"
?gate|  nat_gateway_id         = aws_nat_gateway.main.id
?gate|}
?route-endpoint|
?route-endpoint|resource "aws_vpc_endpoint" "s3" {
?route-endpoint|  vpc_id            = aws_vpc.main.id
?route-endpoint|  service_name      = "com.amazonaws.us-east-2.s3"
?route-endpoint|  vpc_endpoint_type = "Gateway"
?route-endpoint|  route_table_ids   = [aws_route_table.private.id]
?route-endpoint|}`,
      { ...opts(c), gate: c.route !== "none" },
    ),
  run: (c, n) => {
    const d = dice(n);
    const x = d.next();
    const out = c.place === "public" || c.route !== "none";
    if (x < 0.7) {
      const size = Math.round((S3_GB / 168) * (0.8 + d.next() * 0.4));
      const steps: Step[] = [{ who: "Container", what: `Reads ${size} GB of our files from S3` }];
      if (c.place === "public") return good([...steps, { who: "Network", what: "Goes out through the internet gateway. No charge for S3 in the same region" }]);
      if (c.route === "endpoint") return good([...steps, { who: "Network", what: "The route table sends S3 traffic to the endpoint. Free", tone: "fix" }]);
      if (c.route === "none") return wrong("noway", "Without a NAT gateway and without an endpoint, a private subnet has no way out. Not even to S3.", [...steps, { who: "Network", what: "No route. The call hangs until it times out", tone: "bad" }]);
      return wrong("paid", `Files from our own bucket go through the NAT gateway, and it charges $0.045 for every gigabyte: ${usd(size * PRICE.natGb)} for this read.`, [...steps, { who: "Network", what: "S3 has a public address, so it goes to the NAT gateway" }, { who: "NAT gateway", what: `${size} GB × $0.045 = ${usd(size * PRICE.natGb)}`, tone: "bad" }]);
    }
    if (x < 0.86) {
      const steps: Step[] = [{ who: "Container", what: "Calls the partner bank on the internet" }];
      if (!out) return wrong("noway", "The partner bank is on the internet, and the private subnet has no way out any more.", [...steps, { who: "Network", what: "No route. The call hangs until it times out", tone: "bad" }]);
      return good([...steps, { who: "Network", what: c.place === "public" ? "Goes out through the internet gateway" : "Goes out through the NAT gateway. A few kilobytes" }]);
    }
    const steps: Step[] = [
      { who: "Someone", what: "Opens port 8080 “just for a test” and forgets it" },
      { who: "A scanner", what: "Tries the port from the internet" },
    ];
    if (c.place === "private") return good([...steps, { who: "Network", what: "The containers have no public address. Nothing to reach", tone: "fix" }]);
    return wrong("open", "In a public subnet each container has its own public address. One wrong rule, and the internet is in.", [...steps, { who: "Container", what: "Answers", tone: "bad" }]);
  },
  bill: (c): BillLine[] => [
    ...(c.route !== "none" ? [{ what: "NAT gateway, per hour", usd: HOURS * PRICE.natHour }] : []),
    ...(c.route !== "none" && c.place === "private" ? [{ what: c.route === "nat" ? "NAT gateway, 40,000 GB from S3" : "NAT gateway, 50 GB to the internet", usd: (c.route === "nat" ? S3_GB + 50 : 50) * PRICE.natGb }] : []),
    ...(c.route === "endpoint" ? [{ what: "Gateway endpoint for S3", usd: 0 }] : []),
    ...(c.place === "public" ? [{ what: "8 public addresses", usd: 8 * HOURS * 0.005 }] : []),
  ],
  kpis: (c) => [
    { label: "Read from S3", value: "40,000 GB" },
    { label: "Of that, through NAT", value: c.place === "private" && c.route === "nat" ? "all of it" : "nothing", tone: c.place === "private" && c.route === "nat" ? "bad" : "ok" },
    { label: "Reachable from outside", value: c.place === "public" ? "8 containers" : "nothing", tone: c.place === "public" ? "bad" : undefined },
  ],
  google: "Turn on “Private Google Access” for the subnet. Then Cloud Storage and BigQuery are reached without Cloud NAT.",
};

/* ------------------------------------------------------------------ 10. BigQuery */
const TIB = 3;
const DAYS = 1095;
const scanned = (c: Cfg): number => TIB * (c.cols === "three" ? 0.15 : 1) * (c.table === "day" && c.filter === "date" ? 7 / DAYS : 1);
const capped = (c: Cfg, tib: number): boolean => c.cap === "100" && tib * 1099.5 > 100;
const size = (tib: number): string => (tib >= 1 ? `${tib.toFixed(1)} TB` : `${Math.round(tib * 1024)} GB`);
const PER_DAY = 225;
const scan: CloudProblem = {
  id: "scan",
  title: "A dashboard for $126,000",
  pattern: "BigQuery · “how do you keep the cost of a query down?”",
  goal: "The dashboard costs at most $200 a month, and one careless query can’t cost more than a coffee.",
  hint: "BigQuery charges for what it reads, not for what it returns. It stores each column on its own. Which of the settings really make it read less?",
  win: "Three things make it read less: only the columns you need, a table that is split by day, and a filter on that day. LIMIT cuts the answer, not the reading. And a byte limit stops the careless query before it costs anything.",
  cases: "queries in a day",
  settings: [S.cols, S.table, S.filter, S.cap],
  goals: [
    { label: "A dashboard query costs at most 5 cents", types: ["dear", "capped"] },
    { label: "A careless query is stopped", types: ["typo"] },
  ],
  maxBill: 200,
  fixes: (c) => {
    const less = c.table === "flat" ? { fix: "split the table by day", key: "table" } : c.filter !== "date" ? { fix: "ask only for the days you need, so that it skips the rest", key: "filter" } : { fix: "ask only for the columns you need", key: "cols" };
    return { dear: less, capped: less, bill: less, typo: { fix: "set a limit for the bytes a query may read", key: "cap" } };
  },
  setup: (c) =>
    text(
      `
CREATE TABLE shop.orders (
  order_time TIMESTAMP, customer_id STRING, city STRING, cents INT64,
  …                                       -- 36 more columns, 3 TB in 3 years
?table-flat|);
?table-day|)
?table-day|PARTITION BY DATE(order_time);

-- the dashboard, every few minutes
?cols-all|SELECT *
?cols-three|SELECT order_time, city, cents
FROM shop.orders
?filter-limit|LIMIT 100
?filter-date|WHERE order_time >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 7 DAY)

# how it’s started
bq query --use_legacy_sql=false${c.cap === "100" ? " --maximum_bytes_billed=100000000000" : ""} …`,
      opts(c),
    ),
  run: (c, n) => {
    if (n % 16 === 0) {
      const steps: Step[] = [
        { who: "Someone new", what: "Types SELECT * FROM shop.orders, to have a look" },
        { who: "BigQuery", what: "No filter, all columns: it would read 3.0 TB" },
      ];
      if (c.cap === "100") return good([...steps, { who: "BigQuery", what: "That’s more than 100 GB. Stopped before it starts, no charge", tone: "fix" }]);
      return wrong("typo", `Someone types SELECT * to have a look at the table. It reads everything: ${usd(TIB * PRICE.bigQueryTib)} for one look.`, [...steps, { who: "The bill", what: `3 × $6.25 = $${(TIB * PRICE.bigQueryTib).toFixed(2)}`, tone: "bad" }]);
    }
    const tib = scanned(c);
    const cost = tib * PRICE.bigQueryTib;
    const steps: Step[] = [
      { who: "Dashboard", what: c.filter === "date" ? "Asks for the last 7 days" : c.filter === "limit" ? "Asks for 100 rows" : "Asks for everything, and picks 7 days itself" },
      { who: "BigQuery", what: `Reads ${c.cols === "all" ? "all 40 columns" : "3 of 40 columns"}, ${c.table === "day" && c.filter === "date" ? "7 of 1,095 days" : "all 1,095 days"}: ${size(tib)}` },
    ];
    if (capped(c, tib)) return wrong("capped", `The dashboard itself reads ${size(tib)}, so the limit stops it, too. It has to read less first.`, [...steps, { who: "BigQuery", what: "More than 100 GB. Stopped", tone: "bad" }]);
    if (cost <= 0.05) return good([...steps, { who: "The bill", what: `${(cost * 100).toFixed(1)} cents`, tone: "fix" }]);
    const why = c.filter === "limit" ? "LIMIT 100 cuts the answer, not the reading." : c.filter === "date" && c.table === "flat" ? "The filter is right, but the table is in one piece, so it has to look at every row." : c.table === "day" && c.filter === "date" ? "Only 7 days, but all 40 columns of them." : "It reads three years to show seven days.";
    return wrong("dear", `${why} That’s ${size(tib)} and $${cost.toFixed(2)}, each time somebody looks.`, [...steps, { who: "The bill", what: `$${cost.toFixed(2)} for this one query`, tone: "bad" }]);
  },
  bill: (c): BillLine[] => {
    const tib = scanned(c);
    return [
      { what: `The dashboard, ${(PER_DAY * 30).toLocaleString("en-US")} queries`, usd: capped(c, tib) ? 0 : PER_DAY * 30 * tib * PRICE.bigQueryTib },
      { what: "Careless queries, 1 a month", usd: c.cap === "100" ? 0 : TIB * PRICE.bigQueryTib },
    ];
  },
  kpis: (c) => [
    { label: "One dashboard query reads", value: size(scanned(c)), tone: scanned(c) * PRICE.bigQueryTib > 0.05 ? "bad" : "ok" },
    { label: "And costs", value: `$${(scanned(c) * PRICE.bigQueryTib).toFixed(2)}` },
    { label: "A careless one can cost", value: c.cap === "100" ? "nothing" : `$${(TIB * PRICE.bigQueryTib).toFixed(2)}`, tone: c.cap === "100" ? "ok" : "bad" },
  ],
  google: "This one is Google Cloud. On AWS, Athena works the same way: you pay per terabyte read, and partitions and column files (Parquet) make it less.",
};

/* ------------------------------------------------------------------ 11. all together */
interface Part {
  p: CloudProblem;
  /** What is already right in this part. */
  fixed: Cfg;
}
const PARTS: readonly Part[] = [
  { p: keys, fixed: { policy: "exact" } },
  { p: upload, fixed: { access: "private", life: "10m" } },
  { p: twice, fixed: { timeout: "360", del: "after" } },
  { p: standby, fixed: { reports: "replica" } },
  { p: nat, fixed: { place: "private" } },
];
const shipIt: CloudProblem = {
  id: "ship-it",
  title: "Ship it: the review before launch",
  pattern: "Architecture review · “what would you change?”",
  goal: "Five weak spots in one set-up. Fix them all, for less than $50 of network cost.",
  hint: "Go through it like a request does: who may do what, where do the files go, what happens twice, what happens when a zone is lost, and which way does the traffic take?",
  win: "Those are the five questions of nearly every cloud interview: access, limits, doing things twice, losing a zone, and the bill. Name the building block first, then the service, then what it costs you.",
  cases: "cases from all five parts",
  settings: [S.login, S.way, S.check, S.standby, S.route],
  goals: [
    { label: "No key that can leak", types: ["stolen"] },
    { label: "Every upload arrives", types: ["big", "memory"] },
    { label: "No payment goes out twice", types: ["twice"] },
    { label: "A lost zone costs at most two minutes", types: ["down"], allow: 2 },
    { label: "Our own files take the free way", types: ["paid", "noway"] },
  ],
  maxBill: 50,
  fixes: (c) => Object.assign({}, ...PARTS.map(({ p, fixed }) => p.fixes({ ...c, ...fixed }))),
  setup: (c) => PARTS.map(({ p, fixed }) => p.setup({ ...c, ...fixed })).join("\n\n"),
  run: (c, n): Outcome => {
    const { p, fixed } = PARTS[(n - 1) % PARTS.length];
    return p.run({ ...c, ...fixed }, n);
  },
  bill: (c) => nat.bill!({ ...c, place: "private" }),
  kpis: (c) => [
    { label: "Keys that can leak", value: c.login === "role" ? "0" : "1", tone: c.login === "role" ? "ok" : "bad" },
    { label: "The largest upload", value: { lambda: "6 MB", server: "until memory is full", url: "5 GB" }[c.way]! },
    { label: "If the zone goes down", value: c.standby === "multi" ? "1 to 2 minutes" : "about 25 minutes", tone: c.standby === "multi" ? "ok" : "bad" },
  ],
  google: "The same five questions, with service accounts, signed URLs, Pub/Sub, Cloud SQL with high availability, and Private Google Access.",
};

export const PROBLEMS: readonly CloudProblem[] = [keys, cold, burst, twice, poison, upload, standby, hot, nat, scan, shipIt];
export const problem = (id: string): CloudProblem => {
  const p = PROBLEMS.find((x) => x.id === id);
  if (!p) throw new Error(`no problem ${id}`);
  return p;
};
/** The first option of every setting. */
export const startCfg = (p: CloudProblem): Cfg => Object.fromEntries(p.settings.map((s) => [s.key, s.options[0][0]]));
export const billOf = (p: CloudProblem, c: Cfg): number | null => (p.bill ? total(p.bill(c)) : null);
