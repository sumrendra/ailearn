import Link from "next/link";
import type { ReactNode } from "react";
import { Callout, Prose } from "@/components/content";
import type { QuizQuestion, RefSection } from "../types";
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
    id: "names",
    title: "AWS and Google Cloud side by side",
    description: "Which AWS service is which on Google Cloud: Lambda, Fargate, EKS, S3, RDS, DynamoDB, SQS, SNS, Kinesis, IAM, VPC and the rest, and what’s different about each pair.",
    body: (
      <Prose>
        <p>The pairs follow Google’s own comparison list. They are close relatives, not twins, so the last column is the part worth knowing.</p>
        <Table
          head={["What it’s for", "AWS", "Google Cloud", "What’s different"]}
          rows={[
            ["A virtual machine", "EC2", "Compute Engine", "Little"],
            ["A container without a machine", "ECS on Fargate", "Cloud Run", "Cloud Run goes down to zero by itself, and one instance takes up to 80 requests at once by default"],
            ["Kubernetes", "EKS", "GKE", "GKE Autopilot runs the machines for you, as EKS on Fargate does"],
            ["A function for an event", "Lambda", "Cloud Run functions", "Lambda: one request at a time in each environment"],
            ["Files", "S3", "Cloud Storage", "Little. Both show a new file to every read at once"],
            ["Postgres and MySQL", "RDS", "Cloud SQL", "Both: the standby takes no queries"],
            ["The cloud’s own SQL database", "Aurora", "AlloyDB, Spanner", "Spanner writes in several regions, with SQL"],
            ["Rows by key, at any size", "DynamoDB", "Firestore, Bigtable", "Bigtable is for very many writes, Firestore for apps"],
            ["Cache", "ElastiCache", "Memorystore", "Little. Redis or Valkey in both"],
            ["A queue for jobs", "SQS", "Pub/Sub, Cloud Tasks", "Cloud Tasks calls your service, and at the speed you set"],
            ["News for many", "SNS", "Pub/Sub", "In Pub/Sub each subscription is its own queue"],
            ["A stream", "Kinesis, MSK (Kafka)", "Pub/Sub, Managed Kafka", "Kinesis has shards you count, Pub/Sub has none"],
            ["Analysis with SQL", "Athena, Redshift", "BigQuery", "BigQuery and Athena bill what a query reads"],
            ["Who may do what", "IAM roles", "IAM, service accounts", "Google gives rights to an account on a project or a thing. AWS writes them into policies"],
            ["Secrets", "Secrets Manager", "Secret Manager", "Little"],
            ["Private network", "VPC", "VPC", "On AWS in one region, subnets in one zone. On Google over all regions, subnets in one region"],
            ["CDN and names", "CloudFront, Route 53", "Cloud CDN, Cloud DNS", "Little"],
            ["Logs, numbers, alarms", "CloudWatch", "Cloud Logging, Cloud Monitoring", "Little"],
          ]}
        />
        <p>
          <a href="https://docs.cloud.google.com/docs/get-started/aws-azure-gcp-service-comparison">Google’s full list</a> also has Azure in it.
        </p>
      </Prose>
    ),
  },
  {
    id: "limits",
    title: "Numbers to know",
    description: "The limits of Lambda, SQS, S3, DynamoDB, RDS, Cloud Run and Pub/Sub that come up in interviews, and what each one means for your design.",
    body: (
      <Prose>
        <p>You don’t need all of them by heart. The ones in bold change designs. All were read in the documentation in December 2026.</p>
        <Table
          head={["Service", "Limit", "So"]}
          rows={[
            [b("Lambda"), <>{b("30 minutes")} for one run</>, "Longer work goes into a container, or into steps"],
            ["", <>{b("6 MB")} for a request and its answer</>, "Files go to S3 with a signed link"],
            ["", <>{b("1,000 at once")} per account and region, until you ask for more</>, "One busy function can take the room of all others. Reserve some for the important ones"],
            ["", "128 MB to 10 GB of memory. 1,769 MB is one full CPU", "More memory can cost the same, because it’s done sooner"],
            [b("SQS"), <>Hidden for {b("30 seconds")} by default, 12 hours at most</>, "Longer than your longest work. With Lambda, six times its timeout"],
            ["", "Kept for 4 days by default, 14 at most", "Dead-letter queue, with an alarm"],
            ["", "1 MB for a message", "Put the file into S3 and its name into the message"],
            ["", "FIFO: 300 calls a second per action, about 3,000 messages in batches, more in high-throughput mode", "FIFO only where order matters"],
            [b("S3"), "At least 3,500 writes and 11,000 reads a second for each prefix", "Rarely a problem. If it is, use more prefixes"],
            ["", "5 GB in one upload, 50 TB for one file", "Large files in parts"],
            ["", "A signed link works for up to 7 days, and never longer than the credentials that signed it", "A link signed by a role often ends earlier than you think"],
            [b("DynamoDB"), <>{b("1,000 writes and 3,000 reads a second")} for each partition</>, "A key with many different values"],
            ["", "400 KB for one row", "Large things go to S3"],
            [b("RDS"), "The standby takes over in 60 to 120 seconds, as a rule", "Short DNS cache, a pool that checks connections, retries"],
            [b("Cloud Run"), "80 requests at once per instance by default, 1,000 at most. 60 minutes for a request at most", "Is your code safe with many requests at once?"],
            [b("Pub/Sub"), "10 seconds to acknowledge by default, 600 at most. Kept for 7 days by default", "The client library makes the time longer while you work"],
          ]}
        />
        <Callout title="Numbers move">Limits change. In an interview “about 1,000 writes a second for each partition, I’d check the current number” is a perfect answer.</Callout>
      </Prose>
    ),
  },
  {
    id: "choose",
    title: "Which service, when?",
    description: "Short decision tables for compute, databases, messages and storage on AWS and Google Cloud, with the question that decides each one.",
    body: (
      <Prose>
        <h3>Run code</h3>
        <Table
          head={["If", "Then", "Because"]}
          rows={[
            ["It’s a normal API with steady traffic", "Fargate, Cloud Run", "Many requests per container, no machines to look after"],
            ["Something happens now and then", "Lambda, Cloud Run functions", "You pay for calls, not for waiting"],
            ["There are many services and a team for the platform", "EKS, GKE", "One way to run everything, and the tools around it"],
            ["It needs a special system, a GPU or a licence tied to a machine", "EC2, Compute Engine", "You control the machine, and look after it"],
          ]}
        />
        <h3>Keep data</h3>
        <Table
          head={["If", "Then", "Because"]}
          rows={[
            ["You’re not sure", "Postgres on RDS or Cloud SQL", "Any question, transactions, and everybody knows it"],
            ["Few kinds of questions, at a very large size", "DynamoDB, Bigtable", "The same speed at any size, if the key is right"],
            ["Reports over years of data", "Athena, Redshift, BigQuery", "Stored by column. Not for single rows"],
            ["Files, pictures, backups", "S3, Cloud Storage", "Cheap, and practically never lost"],
            ["The same answer again and again", "ElastiCache, Memorystore", "Memory. And it may be empty at any time"],
          ]}
        />
        <h3>Send messages</h3>
        <Table
          head={["If", "Then", "Because"]}
          rows={[
            ["One job for one worker", "SQS, Cloud Tasks", "Waits until someone has time"],
            ["Several systems want to know", "SNS with a queue for each, Pub/Sub", "One that’s down doesn’t stop the others"],
            ["Rules decide who gets what", "EventBridge", "Filters by content"],
            ["Read again later, in order, by several", "Kinesis, Kafka", <>A log keeps everything for a time. <Link href="/kafka">How that works</Link></>],
            ["Several steps, with waiting and undoing", "Step Functions, Workflows", <>You see where each one is. <Link href="/microservices">Sagas</Link></>],
          ]}
        />
      </Prose>
    ),
  },
  {
    id: "access",
    title: "IAM on one page",
    description: "Users, roles, policies and service accounts: how a request is decided, what a good policy looks like, and how pods, functions and CI jobs log in without keys.",
    body: (
      <Prose>
        <h3>The words</h3>
        <ul>
          <li>
            {b("User:")} a person with a long-lived login. Better: people come through your company’s login, and get a role.
          </li>
          <li>
            {b("Role:")} permissions that a person or a program puts on for a while. The credentials run out by themselves.
          </li>
          <li>
            {b("Trust policy:")} who may put the role on. {b("Permission policy:")} what it may do then. Many mix them up.
          </li>
          <li>
            {b("Service account")} (Google Cloud): the account of a program. You attach it to a service, and give it rights on a project or on one thing.
          </li>
        </ul>
        <h3>A policy that’s right</h3>
        <pre>
          <code>{`{
  "Effect": "Allow",
  "Action": ["s3:GetObject", "s3:PutObject"],
  "Resource": "arn:aws:s3:::receipts/*"
}`}</code>
        </pre>
        <p>
          Two actions, one bucket. A {c('"*"')} in Action or Resource is the first thing a reviewer asks about.
        </p>
        <h3>Who logs in how</h3>
        <Table
          head={["Who", "On AWS", "On Google Cloud"]}
          rows={[
            ["A container", "Task role (ECS)", "Service account of the Cloud Run service"],
            ["A pod", "EKS Pod Identity. Older: IRSA", "Workload Identity Federation for GKE"],
            ["A function", "Execution role", "Service account of the function"],
            ["A job in GitHub Actions", "A role that trusts GitHub’s tokens (OIDC)", "Workload Identity Federation"],
            ["A service in another account", "Puts on a role there", "Gets rights there for its service account"],
            ["A partner’s API", "Key in Secrets Manager", "Key in Secret Manager"],
          ]}
        />
        <Callout title="In every account">
          Three things to switch on in any account: a second factor for the root user, a log of all calls (CloudTrail), and a budget with an alarm.
        </Callout>
      </Prose>
    ),
  },
  {
    id: "network",
    title: "The network on one page",
    description: "VPC, public and private subnets, route tables, NAT, endpoints, security groups and load balancers, with the usual layout and the questions to find out why something can’t connect.",
    body: (
      <Prose>
        <Table
          head={["Word", "In one sentence"]}
          rows={[
            ["VPC", "Your own network in the cloud, with its own addresses"],
            ["Subnet", "A part of it. On AWS it’s in one zone, on Google Cloud in one region"],
            ["Route table", "Says where traffic goes. It makes a subnet public or private"],
            ["Internet gateway", "The door to the internet, in both directions"],
            ["NAT gateway", "Lets private things call out, and lets nobody in. Costs per hour and per gigabyte"],
            ["Gateway endpoint", "A free way to S3 and DynamoDB, without NAT"],
            ["Interface endpoint (PrivateLink)", "A private address for another service. Costs per hour and per gigabyte"],
            ["Security group", "Who may talk to this service. Remembers connections. Only allows"],
            ["Network ACL", "Rules for a whole subnet. Doesn’t remember, so answers need a rule, too"],
          ]}
        />
        <h3>The usual layout</h3>
        <ol>
          <li>Two or three zones, each with a public and a private subnet.</li>
          <li>Public: only the load balancer and the NAT gateways.</li>
          <li>Private: containers, functions that need the database, and the databases.</li>
          <li>The database’s group allows port 5432 from the service’s group, not from a range of addresses.</li>
        </ol>
        <h3>“My service can’t reach the database”</h3>
        <ol>
          <li>{b("Does it hang or fail at once?")} Hanging until a timeout is nearly always the network. “Refused” means you got there, and nothing listens on that port.</li>
          <li>Does the security group of the database allow the service’s group?</li>
          <li>Are both in the same VPC, or is there a route between them?</li>
          <li>Does the name lead to the right address?</li>
          <li>If you get “too many connections” or “wrong password”, the network is fine.</li>
        </ol>
        <p>
          Zones, load balancers and a second region are in <Link href="/system-design/explain">System design</Link>.
        </p>
      </Prose>
    ),
  },
  {
    id: "bill",
    title: "What’s on the bill",
    description: "Prices for Lambda, Fargate, NAT gateways, traffic and BigQuery as printed in December 2026, how to work out a month in your head, and the usual places where money leaks.",
    body: (
      <Prose>
        <p>Prices for regions in the US, as printed in December 2026. You don’t have to know them. You do have to know what is counted.</p>
        <Table
          head={["What", "What’s counted", "Price"]}
          rows={[
            ["Lambda", "Calls, and memory × time", "$0.20 for a million calls, $0.0000166667 for a GB-second"],
            ["Fargate", "CPU and memory while it’s on", "About $0.04 an hour for a CPU, $0.0045 for a GB"],
            ["NAT gateway", "Hours, and each gigabyte", "$0.045 an hour, $0.045 a gigabyte"],
            ["Traffic to the internet", "Each gigabyte out", "$0.09, the first 100 GB a month are free"],
            ["Endpoint for S3", "Nothing", "Free"],
            ["BigQuery on demand", "Bytes a query reads", "$6.25 for a TB, the first one each month is free"],
          ]}
        />
        <h3>In your head</h3>
        <p>
          A month has about 730 hours or 2.6 million seconds. So one request a second is 2.6 million a month, and something for 4.5 cents an hour is about $33. A function with 0.5 GB that runs for 100 ms costs about $1 for a million calls.
        </p>
        <h3>Where money leaks</h3>
        <ul>
          <li>{b("Traffic:")} NAT for S3, lots of talk between zones, no CDN in front of pictures.</li>
          <li>{b("Things that are on:")} test systems at night, databases that are far too big, old disks and addresses nobody uses.</li>
          <li>{b("Things that are kept:")} logs for ever, old versions in a bucket, backups of backups.</li>
          <li>{b("Queries:")} SELECT *, no partition, a dashboard that asks again every minute.</li>
        </ul>
        <p>
          For steady load there’s a discount if you commit to one or three years. And work that can be stopped at any time runs on Spot machines, which are far cheaper.
        </p>
        <p>
          The current prices: <a href="https://aws.amazon.com/lambda/pricing/">Lambda</a>, <a href="https://aws.amazon.com/fargate/pricing/">Fargate</a>, <a href="https://aws.amazon.com/vpc/pricing/">NAT and VPC</a>,{" "}
          <a href="https://cloud.google.com/bigquery/pricing">BigQuery</a>.
        </p>
      </Prose>
    ),
  },
];

export const quiz: QuizQuestion[] = [
  {
    label: "Access",
    question: "A container has to read files from S3. How does it log in?",
    options: [
      { text: "With an access key from an environment variable", why: "Better than in the code, but it’s still a key that lives for years and can leak." },
      { text: "With a role attached to it", why: "It gets credentials that run out soon and renew themselves. There’s nothing to leak.", right: true },
      { text: "With an access key from Secrets Manager", why: "That’s for secrets of others. For AWS itself you don’t need a key at all." },
    ],
  },
  {
    label: "Permissions",
    question: "One policy allows s3:*, another one denies s3:DeleteObject. May the role delete a file?",
    options: [
      { text: "Yes, the Allow covers everything", why: "A Deny always wins, whatever else is allowed." },
      { text: "It depends on which policy is newer", why: "The order doesn’t matter." },
      { text: "No", why: "First every Deny is checked. Only then an Allow is looked for.", right: true },
    ],
  },
  {
    label: "Cold start",
    question: "Three requests reach a Lambda function at the same moment, and one environment is free. How many cold starts?",
    options: [
      { text: "None", why: "One environment handles one request at a time." },
      { text: "Two", why: "One takes the free environment, and the other two each need a new one.", right: true },
      { text: "One, which then handles both", why: "That’s how Cloud Run works, with up to 80 at once by default. A Lambda environment takes one." },
    ],
  },
  {
    label: "Databases",
    question: "Lambda opens too many database connections. The customer needs the answer at once. What do you add?",
    options: [
      { text: "RDS Proxy", why: "It shares a few connections between many functions, and lets the rest wait a moment.", right: true },
      { text: "A queue", why: "Good if “order received” is enough. Here the customer waits for the result." },
      { text: "A bigger pool in each function", why: "Each environment has its own pool, so that makes it worse." },
    ],
  },
  {
    label: "SQS",
    question: "The visibility timeout is 30 seconds, and the work takes 45. What happens?",
    options: [
      { text: "The message is lost", why: "It’s only hidden, not deleted." },
      { text: "A second worker starts the same work", why: "After 30 seconds the message shows up again, although the first worker is still busy.", right: true },
      { text: "SQS waits for the worker", why: "SQS doesn’t know if a worker is slow or dead." },
    ],
  },
  {
    label: "Dead letters",
    question: "One of ten messages in a batch always fails. The function throws an exception. What comes back?",
    options: [
      { text: "Only the bad one", why: "Only if the function reports it by id, with ReportBatchItemFailures." },
      { text: "Nothing, the batch is deleted", why: "A failed batch isn’t deleted." },
      { text: "All ten", why: "An exception fails the whole batch, also the messages that were done.", right: true },
    ],
  },
  {
    label: "Files",
    question: "Users upload videos of 500 MB. What’s the best way?",
    options: [
      { text: "The phone sends them to S3 with a signed link, in parts", why: "No byte goes through your code, and a bad connection repeats only one part.", right: true },
      { text: "Through the API into S3", why: "Then your containers carry 500 MB for each user, and slow phones block them." },
      { text: "Through Lambda, with more memory", why: "The limit is 6 MB for a request. Memory doesn’t change that." },
    ],
  },
  {
    label: "Copies",
    question: "Heavy reports slow down the orders. You have a Multi-AZ standby (single). What do you do?",
    options: [
      { text: "Run the reports on the standby", why: "It takes no queries. It only waits to take over." },
      { text: "Add a read replica for the reports", why: "It answers queries, and it’s fine that it is a moment behind.", right: true },
      { text: "Switch to the standby during the reports", why: "Then the standby is the main database, with the same problem." },
    ],
  },
  {
    label: "Network",
    question: "A private service reads 40 TB a month from S3, and the NAT gateway costs $1,800. What’s the fix?",
    options: [
      { text: "Move the service into a public subnet", why: "Cheap, but then every container has an address on the internet." },
      { text: "Compress the files", why: "It helps a bit. You’d still pay for a way that you don’t need." },
      { text: "A gateway endpoint for S3", why: "It’s free, and only one more route.", right: true },
    ],
  },
  {
    label: "BigQuery",
    question: "Which change makes this query cheaper: SELECT * FROM orders LIMIT 10?",
    options: [
      { text: "LIMIT 1", why: "LIMIT cuts the answer, not what is read." },
      { text: "Name two columns instead of *", why: "Each column is stored on its own, and only the named ones are read.", right: true },
      { text: "ORDER BY order_time", why: "Sorting doesn’t make it read less." },
    ],
  },
];
