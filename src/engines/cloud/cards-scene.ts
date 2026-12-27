/** The maps of the cloud course: what stands where, and which way things go. How they are drawn: ../cards.ts */
import { CardsPlayer, b, uses, type Diagram } from "../cards.ts";
import type { EngineOptions } from "../types.ts";

export const DIAGRAMS = {
  map: {
    title: "The same building blocks in both clouds",
    boxes: [
      b("run", 20, 50, 210, "Run code", ["AWS: Lambda, ECS, EKS", "GCP: Cloud Run, GKE"]),
      b("files", 255, 50, 210, "Keep files", ["AWS: S3", "GCP: Cloud Storage"]),
      b("rows", 490, 50, 210, "Keep rows, with SQL", ["AWS: RDS, Aurora", "GCP: Cloud SQL, AlloyDB"]),
      b("keys", 20, 150, 210, "Find by key, any size", ["AWS: DynamoDB", "GCP: Firestore, Bigtable"]),
      b("queue", 255, 150, 210, "Hand over work", ["AWS: SQS, SNS, Kinesis", "GCP: Pub/Sub"]),
      b("ask", 490, 150, 210, "Ask billions of rows", ["AWS: Athena, Redshift", "GCP: BigQuery"]),
      b("who", 20, 250, 210, "Who may do what", ["AWS: IAM roles", "GCP: service accounts"]),
      b("net", 255, 250, 210, "Private network", ["AWS: VPC in one region", "GCP: VPC over all regions"]),
      b("see", 490, 250, 210, "See what happens", ["AWS: CloudWatch", "GCP: Cloud Monitoring"]),
    ],
    verdict: "Name the block first and the service second: “a queue, so SQS, or Pub/Sub on Google”. Then one sentence about its limit, and one about what it costs.",
  },
  layers: {
    title: "The same Java service, run in three ways. Who looks after what?",
    boxes: [
      b("vm", 20, 60, 210, "Virtual machine", ["you: code, scaling", "you: Java, Linux, patches", "they: the hardware", "you pay: while it’s on"], { kind: "EC2 · Compute Engine" }),
      b("box", 255, 60, 210, "Container", ["you: code, image, scaling", "they: Linux, patches", "they: the hardware", "you pay: while it runs"], { kind: "Fargate · Cloud Run", tone: "ok", tag: "the usual start" }),
      b("fn", 490, 60, 210, "Function", ["you: code", "they: Java, scaling", "they: Linux, hardware", "you pay: per call"], { kind: "Lambda · Cloud Run functions" }),
      b("fit1", 20, 230, 210, "Good for", ["special software, GPUs,", "things that need the disk"], { tone: "dim" }),
      b("fit2", 255, 230, 210, "Good for", ["a service with steady", "traffic, such as an API"], { tone: "dim" }),
      b("fit3", 490, 230, 210, "Good for", ["events, small jobs, long", "quiet times, sudden peaks"], { tone: "dim" }),
    ],
    verdict: "Further right means less work and less freedom. Kubernetes (EKS, GKE) belongs to the containers: more power, and more to look after.",
  },
  sale: {
    title: "The sale begins. Each function opens its own connection",
    boxes: [
      b("c", 20, 160, 130, "Customers", ["400 at once"]),
      b("f", 235, 150, 190, "Lambda", ["scales by itself", "400 at once"]),
      b("d", 520, 150, 170, "Database", ["100 connections", "at most"]),
    ],
    links: [uses("c", "f"), uses("f", "d", "one each")],
    verdict: "Lambda scales well. What about the thing behind it?",
  },
  "sale-no": {
    title: "400 functions, 400 connections, and room for 100",
    boxes: [
      b("c", 20, 160, 130, "Customers", ["300 see an error"], { tone: "bad" }),
      b("f", 235, 150, 190, "Lambda", ["scales by itself", "400 at once"]),
      b("d", 520, 150, 170, "Database", ["100 are connected", "300: too many clients"], { tone: "bad", tag: "full" }),
    ],
    links: [uses("c", "f"), uses("f", "d", "one each", "bad")],
    verdict: "One part scales in seconds, the next one doesn’t scale at all. The slower part decides, so always ask what stands behind a function.",
  },
  "sale-ok": {
    title: "Two ways to put something in between",
    boxes: [
      b("f", 20, 70, 160, "Lambda", ["400 at once"]),
      b("p", 270, 70, 180, "RDS Proxy", ["shares connections", "lets the rest wait"], { tone: "ok", tag: "the answer is needed now" }),
      b("d", 540, 145, 150, "Database", ["never more", "than it takes"]),
      b("g", 20, 240, 160, "Lambda", ["says “received”"]),
      b("q", 220, 240, 130, "SQS", ["keeps the rest"], { tone: "ok", tag: "it may take a bit" }),
      b("w", 390, 240, 130, "Workers", ["at most 50"]),
    ],
    links: [uses("f", "p"), uses("p", "d", undefined, "ok"), uses("g", "q"), uses("q", "w"), uses("w", "d", undefined, "ok")],
    verdict: "Ask one question: does the customer need the result now? Yes: a proxy. No: a queue, with a fixed number of workers behind it.",
  },
  messages: {
    title: "“Order placed.” Who wants to know, and how?",
    boxes: [
      b("o", 20, 165, 120, "Orders", ["order placed"]),
      b("sqs", 270, 50, 198, "SQS: one job, done by one", ["gone when it’s done"]),
      b("sns", 270, 125, 198, "SNS: tell all of them", ["each one gets a copy"]),
      b("bus", 270, 200, 198, "EventBridge: by its content", ["rules pick who gets what"]),
      b("kin", 270, 275, 198, "Kinesis or Kafka: a log", ["stays, in order, read again"]),
      b("a", 520, 50, 170, "One of the workers", ["packs the parcel"]),
      b("e", 520, 125, 170, "Mail, stock, points", ["with a queue for each"]),
      b("f", 520, 200, 170, "Fraud check", ["only above $1,000"]),
      b("r", 520, 275, 170, "Reports, search", ["read last week again"]),
    ],
    links: [uses("o", "sqs"), uses("o", "sns"), uses("o", "bus"), uses("o", "kin"), uses("sqs", "a"), uses("sns", "e"), uses("bus", "f"), uses("kin", "r")],
    verdict: "One job for one worker: a queue. News for many: SNS with one queue for each reader. Read it again later, in order: a log. On Google, Pub/Sub does most of this.",
  },
  copies: {
    title: "Two kinds of copies, for two different problems",
    boxes: [
      b("s", 20, 165, 130, "Orders", ["write and read"]),
      b("m", 235, 155, 190, "Main database", ["zone A"]),
      b("st", 500, 60, 190, "Standby (Multi-AZ)", ["zone B, always the same", "takes no queries", "takes over by itself"], { tone: "ok", tag: "if a zone goes down" }),
      b("rr", 500, 230, 190, "Read replica", ["a little behind", "takes queries", "takes over by hand"], { tone: "new", tag: "if there’s much reading" }),
      b("rep", 235, 262, 190, "Reports", ["read only"]),
    ],
    links: [uses("s", "m"), uses("m", "st", "waits for it", "ok"), uses("m", "rr", "sends it on"), uses("rep", "rr")],
    verdict: "“Is the standby idle, then?” Yes, that’s what you pay for. It has every saved order, so nothing is missing when it takes over.",
  },
  "orders-table": {
    title: "A table for orders in DynamoDB. 4,000 new ones a second at the peak",
    boxes: [
      b("s", 20, 160, 150, "Shop", ["4,000 writes a second"]),
      b("t", 290, 145, 210, "Table “orders”", ["partition key: the date", "then: the order id"]),
      b("l", 560, 155, 130, "One partition", ["1,000 writes a", "second, at most"], { tone: "dim" }),
    ],
    links: [uses("s", "t")],
    verdict: "DynamoDB cuts the table into partitions, by the partition key. Rows with the same key live together. It’s December 28.",
  },
  "orders-hot": {
    title: "All orders of today have the same key",
    boxes: [
      b("s", 20, 160, 150, "Shop", ["4,000 writes a second"]),
      b("p1", 400, 50, 250, "Partition “2026-12-26”", ["0 writes a second"], { tone: "dim" }),
      b("p2", 400, 125, 250, "Partition “2026-12-27”", ["0 writes a second"], { tone: "dim" }),
      b("p3", 400, 215, 250, "Partition “2026-12-28”", ["4,000 wanted, 1,000 possible", "the rest: try again later"], { tone: "bad", tag: "hot" }),
    ],
    links: [uses("s", "p3", "all of them", "bad")],
    verdict: "The table has room, but not where everybody writes. Paying for more doesn’t help: the limit is per partition.",
  },
  "orders-spread": {
    title: "Partition key: the customer. Then: the time of the order",
    boxes: [
      b("s", 20, 100, 150, "Shop", ["4,000 writes a second"]),
      b("m", 20, 240, 150, "“My orders”", ["knows the customer"]),
      b("p1", 400, 50, 250, "Customer 1007", ["12 orders, newest first"], { tone: "ok", tag: "one short read" }),
      b("p2", 400, 135, 250, "Customer 2213", ["3 orders"]),
      b("p3", 400, 220, 250, "Customer 9120", ["41 orders"]),
      b("p4", 400, 295, 250, "… and a million more", [], { tone: "dim" }),
    ],
    links: [uses("s", "p1"), uses("s", "p2"), uses("s", "p3"), uses("m", "p1", "query", "ok")],
    verdict: "Many different values, so the writes spread. And it’s the value the app has in its hand when it asks. Those are the two tests for a good key.",
  },
  net: {
    title: "Containers in a private subnet read 40,000 GB a month from S3",
    boxes: [
      b("c", 20, 160, 170, "Containers", ["private subnet", "no public address"]),
      b("n", 280, 160, 160, "NAT gateway", ["the way out", "lets nobody in"]),
      b("s", 530, 70, 160, "S3", ["our own files"]),
      b("i", 530, 250, 160, "Internet", ["the partner bank"]),
    ],
    links: [uses("c", "n"), uses("n", "s", "40,000 GB"), uses("n", "i", "50 GB")],
    verdict: "Safe, and it works. The containers can call out, and nobody can call in. What’s on the bill?",
  },
  "net-paid": {
    title: "Every gigabyte through the NAT gateway costs 4.5 cents",
    boxes: [
      b("c", 20, 160, 170, "Containers", ["private subnet", "no public address"]),
      b("n", 280, 160, 160, "NAT gateway", ["$33 to have it", "$1,802 for traffic"], { tone: "bad", tag: "$1,835 a month" }),
      b("s", 530, 70, 160, "S3", ["our own files"]),
      b("i", 530, 250, 160, "Internet", ["the partner bank"]),
    ],
    links: [uses("c", "n"), uses("n", "s", "$1,800", "bad"), uses("n", "i", "$2")],
    verdict: "S3 has public addresses, so without another route the traffic goes to the NAT gateway. You pay for a way out to read your own files.",
  },
  "net-free": {
    title: "A gateway endpoint: S3 gets its own entry in the route table",
    boxes: [
      b("c", 20, 160, 170, "Containers", ["private subnet", "no public address"]),
      b("e", 280, 70, 160, "S3 endpoint", ["free"], { tone: "new", tag: "new" }),
      b("n", 280, 240, 160, "NAT gateway", ["$33 to have it", "$2 for traffic"], { tone: "ok", tag: "$35 a month" }),
      b("s", 530, 70, 160, "S3", ["our own files"]),
      b("i", 530, 240, 160, "Internet", ["the partner bank"]),
    ],
    links: [uses("c", "e", "40,000 GB", "ok"), uses("e", "s", undefined, "ok"), uses("c", "n", "50 GB"), uses("n", "i")],
    verdict: "Two more lines of Terraform, and $1,800 less. It exists for S3 and DynamoDB. For other AWS services there are endpoints too, but those cost money.",
  },
  "scan-table": {
    title: "A dashboard on 3 TB of orders: 40 columns, 3 years",
    boxes: [
      b("q", 20, 150, 220, "The dashboard", ["SELECT * FROM orders", "LIMIT 100"]),
      b("t", 420, 90, 260, "Table “orders”", ["order_time", "city", "cents", "… and 37 more columns", "each one stored on its own", "3 years, 3 TB"]),
    ],
    links: [uses("q", "t")],
    verdict: "BigQuery takes $6.25 for each terabyte that a query reads. It returns 100 rows. How much does it read?",
  },
  "scan-all": {
    title: "LIMIT cuts the answer. It doesn’t cut the reading",
    boxes: [
      b("q", 20, 150, 220, "The dashboard", ["SELECT * FROM orders", "LIMIT 100"], { tone: "bad", tag: "$18.75 each time" }),
      b("t", 420, 90, 260, "Table “orders”", ["order_time          read", "city                read", "cents               read", "… and 37 more       read", "", "3 of 3 TB"], { tone: "bad" }),
    ],
    links: [uses("q", "t", "reads it all", "bad")],
    verdict: "3 TB × $6.25, for 100 rows. With 225 looks a day that’s more than $126,000 a month. The free first terabyte is gone after a third of a query.",
  },
  "scan-little": {
    title: "Three columns, seven days, and a limit for everybody",
    boxes: [
      b("q", 20, 130, 250, "The dashboard", ["SELECT order_time, city, cents", "WHERE order_time >= 7 days ago", "maximum bytes billed: 100 GB"], { tone: "ok", tag: "2 cents" }),
      b("d1", 460, 60, 230, "1,088 older days", ["skipped"], { tone: "dim" }),
      b("d2", 460, 170, 230, "The last 7 days", ["order_time          read", "city                read", "cents               read", "… and 37 more    skipped"], { tone: "ok", tag: "3 GB" }),
    ],
    links: [uses("q", "d2", undefined, "ok")],
    verdict: "The table is split by day, so whole days are skipped. Columns nobody asked for are skipped, too. And a query over the limit fails before it costs anything.",
  },
  worked: {
    title: "“Design a service where people upload receipts and get their money back”",
    boxes: [
      b("p", 20, 70, 130, "Phone"),
      b("a", 20, 200, 160, "API on Fargate", ["two zones", "a role, no keys"]),
      b("s", 270, 60, 146, "S3, private", ["signed links, 10 min"]),
      b("d", 270, 205, 170, "Postgres on RDS", ["Multi-AZ, 1 replica"]),
      b("q", 520, 60, 170, "SQS", ["and a dead-letter queue"]),
      b("w", 520, 190, 170, "Worker", ["reads the receipt", "pays each id once"]),
      b("n", 270, 295, 170, "NAT, S3 endpoint", ["only the bank outside"]),
    ],
    links: [uses("p", "a", "asks for a link"), uses("p", "s", "the photo"), uses("s", "q", "“new file”"), uses("q", "w"), uses("w", "d"), uses("a", "d"), uses("w", "n", "pays")],
    verdict: "Six boxes, and for each one you can say why it’s there, what its limit is, and what happens when it fails. That’s the whole answer.",
  },
} satisfies Record<string, Diagram>;

export type DiagramId = keyof typeof DIAGRAMS;
export const DIAGRAM_IDS = Object.keys(DIAGRAMS) as DiagramId[];

export class CloudCardsScene extends CardsPlayer<DiagramId> {
  constructor(options?: EngineOptions) {
    super(DIAGRAMS, "map", options);
  }
}
