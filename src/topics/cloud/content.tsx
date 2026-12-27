import Link from "next/link";
import { Term } from "@/components/content";
import { getTopic } from "@/topics/registry";
import type { TopicContent } from "@/topics/types";
import { quiz, reference } from "./reference";

/*
 * The maps are in src/engines/cloud/cards-scene.ts, the calls between services in story-scene.ts, the costs in
 * cost-scene.ts. Limits and prices were read in the official documentation in December 2026: see docs/CLOUD-TOPIC.md.
 * Typographic apostrophes (’) avoid the JSX entity/space quirk.
 */
export const content: TopicContent = {
  meta: getTopic("cloud")!,
  promise:
    "Nobody asks you for a list of 200 AWS services. They ask: how does your service log in, what happens when 400 functions open 400 connections, why was the supplier paid twice, and why is the bill so high? This course answers those questions with about fifteen services, and gives the Google Cloud name for each.",
  facts: ["26 steps", "Cloud Lab with 11 challenges", "Limits and prices from the official documentation, December 2026"],
  parts: [
    {
      title: "The map",
      scene: "cloud-cards",
      steps: [
        {
          label: "The blocks",
          title: "Nine blocks, two sets of names",
          state: { diagram: "map" },
          body: (
            <>
              <p>
                AWS and Google Cloud each have hundreds of services. A normal backend uses nine kinds of them, and you know most from{" "}
                <Link href="/system-design">System design</Link>: something that runs code, a database, a queue, a network.
              </p>
              <p>In an interview, answer in this order:</p>
              <ol>
                <li>
                  <strong>The block, and why.</strong> “The mail can wait, so I put a queue there.”
                </li>
                <li>
                  <strong>The service.</strong> “On AWS that’s SQS.”
                </li>
                <li>
                  <strong>Its limit, and what happens there.</strong> “It delivers at least once, so the worker has to cope with doubles.”
                </li>
                <li>
                  <strong>What it costs you</strong>, in money or in work.
                </li>
              </ol>
              <p>If you’ve only used one of the two clouds, say so, and use its names. Nobody minds, as long as the reasons are right.</p>
            </>
          ),
        },
        {
          label: "Who does the work",
          title: "Machine, container or function?",
          state: { diagram: "layers" },
          body: (
            <>
              <p>The same Java service can run in three ways. The difference is who looks after what:</p>
              <ul>
                <li>
                  <strong>Virtual machine</strong> (EC2, Compute Engine): you get a computer. Updates, security patches and scaling are your job.
                </li>
                <li>
                  <strong>Container</strong> (<Term def="Runs a container without you having a machine for it. You say how much CPU and memory it gets. ECS or EKS decides when and how many.">Fargate</Term>, Cloud Run): you bring an image. The machine below is their job.
                </li>
                <li>
                  <strong>Function</strong> (Lambda, Cloud Run functions): you bring code for one event. It runs when something happens, and stops.
                </li>
              </ul>
              <p>
                For a normal API, start with a container. Move to a function for small jobs and events, and to a machine only when something forces you. “Do we need Kubernetes?” is the same question again: with a few services, ECS or Cloud Run is less work.{" "}
                <Link href="/kubernetes">Kubernetes, explained →</Link>
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "Access",
      scene: "cloud-story",
      steps: [
        {
          label: "A key in the code",
          title: "It was there for ten minutes",
          state: { story: "key-first" },
          predict: {
            question: "An access key was committed by mistake and removed ten minutes later. Two years after that the repository becomes public. What can a stranger do with it?",
            options: ["Nothing, the line was removed", "Nothing, such keys run out after a year", "Everything the key was allowed to do", "Only read the code"],
            answer: 2,
            whyTitle: "Everything. Git keeps old versions, and a key has no end date.",
            why: <>Programs search public repositories for such keys all day long. And moving the key into a secret store afterwards doesn’t help: the old one still works.</>,
            reveal: { story: "key" },
          },
          fix: (
            <>
              <p>
                <strong>Now:</strong> switch off the key, today. Then look in <Term def="AWS’s log of all calls: who did what, when, and from where. On Google Cloud: Cloud Audit Logs.">CloudTrail</Term> what was done with it. Removing it from the Git history comes last.
              </p>
              <p>
                <strong>For good:</strong> have no key at all. That’s the next step.
              </p>
            </>
          ),
        },
        {
          label: "Roles",
          title: "No key at all",
          state: { story: "role" },
          body: (
            <>
              <p>
                A <strong>role</strong> is a set of permissions that a program can put on. You say “containers of this service have the role receipts”. AWS knows which container is asking, and gives it credentials that run out soon. The AWS SDK fetches new ones by itself.
              </p>
              <p>It works nearly everywhere, and interviewers like to go through the cases:</p>
              <ul>
                <li>On ECS, Lambda or EC2: a role for the task, the function or the machine.</li>
                <li>On EKS: a role for each pod (EKS Pod Identity), not one for the whole node.</li>
                <li>From GitHub Actions: GitHub vouches for the job, and AWS gives it a role. No key in the CI settings.</li>
                <li>
                  On Google Cloud: a <strong>service account</strong> attached to the service. Don’t download its key file.
                </li>
              </ul>
              <p>What’s left are secrets of others, such as the key of a payment provider. Those go into Secrets Manager, and the role may read just this one.</p>
            </>
          ),
        },
        {
          label: "Permissions",
          title: "No, unless someone says yes",
          state: { story: "decide" },
          body: (
            <>
              <p>IAM decides each call in the same way:</p>
              <ol>
                <li>
                  Is there a <strong>Deny</strong> that fits? Then it’s no, whatever else is written.
                </li>
                <li>
                  Is there an <strong>Allow</strong> that fits? Then it’s yes.
                </li>
                <li>Neither? Then it’s no.</li>
              </ol>
              <p>
                So a good policy is short: the two actions the service needs, on the one bucket it uses. Interviewers call this <strong>least privilege</strong>. If someone finds a bug in the service later, this list is all they get.
              </p>
              <p>
                <Link href="/cloud/lab#c=keys">Write the policy yourself →</Link>
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "Functions",
      scene: "cloud-story",
      steps: [
        {
          label: "Cold start",
          title: "Two clicks after a quiet hour",
          state: { story: "cold-first" },
          predict: {
            question: "Nobody has called this Java function for an hour. Now two requests come, one right after the other. A start takes 4.5 seconds. Who waits?",
            options: ["Only the first one", "Both", "Nobody, Lambda is always on", "Only the second one"],
            answer: 1,
            whyTitle: "Both. The first environment is busy, so the second request needs its own.",
            why: (
              <>
                A Lambda <strong>environment</strong> is a small container with your code in it. It handles one request at a time. When all are busy, the next request starts a new one, and that’s a <strong>cold start</strong>. Afterwards an environment is used again, so AWS says it hits less than 1% of calls.
              </>
            ),
            reveal: { story: "cold" },
          },
          fix: (
            <>
              <p>The common tricks, and what they are worth:</p>
              <ul>
                <li>
                  <strong>A ping every five minutes</strong> keeps one alive. The second request at the same moment still waits.
                </li>
                <li>
                  <strong>Provisioned concurrency</strong> keeps some ready all the time. That works, and you pay for them at night, too.
                </li>
                <li>
                  <strong>SnapStart</strong> makes the start itself short. For Java that’s the first thing to try, see the next step.
                </li>
              </ul>
            </>
          ),
        },
        {
          label: "SnapStart",
          title: "Start once, and take a picture",
          state: { story: "snap" },
          body: (
            <>
              <p>
                With <strong>SnapStart</strong>, Lambda starts your program once when you deploy, and saves a picture of its memory. Each new environment continues from there. It works for Java, Python and .NET, and for Java it has no extra price.
              </p>
              <p>
                Two things to know: whatever was made before the picture is the same in all copies, so make random numbers and connections afterwards. And it can’t be combined with provisioned concurrency.
              </p>
              <p>
                Then give it <strong>more memory</strong>, even if it doesn’t need it: CPU grows with memory, and 1,769 MB is one full CPU. The work is done sooner, so the bill hardly changes. In the lab it’s $1.10 instead of $1.06.
              </p>
              <p>
                <strong>The limits people ask for:</strong> 30 minutes for one run, 10 GB of memory, 6 MB for a request, 1,000 at once per account and region until you ask for more.
              </p>
              <p>
                <Link href="/cloud/lab#c=cold">Get under one second for $10 →</Link>
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "Cost",
      scene: "cloud-cost",
      steps: [
        {
          label: "Little traffic",
          title: "Two requests a second",
          state: { rate: 2 },
          body: (
            <>
              <p>
                With Lambda you pay per call and for the time it runs. With containers you pay for the time they’re on, whether anybody comes or not. And you want at least two of them, in two zones.
              </p>
              <p>
                So with little traffic, or long quiet times, the function is cheaper. It also needs less care: no scaling rules, no health checks, no base image to update.
              </p>
            </>
          ),
        },
        {
          label: "Much traffic",
          title: "A hundred requests a second, all day",
          state: { rate: 100 },
          body: (
            <>
              <p>
                Now it’s the other way round: one environment of a function works on one request at a time, but a container works on many. While one request waits for the database, it handles others.
              </p>
              <p>
                The lines cross at about 13 requests a second in this example. Your numbers will be different, so <strong>say how you’d find out</strong>: requests a month × time × memory on one side, containers × hours on the other. (The load balancer or API gateway in front costs extra in both cases.)
              </p>
              <p>
                Three more reasons for a container: it runs longer than 30 minutes, it keeps connections open, or the traffic is steady. <strong>Cloud Run</strong> is in between: containers that can go down to zero, with up to 80 requests at once in each by default.
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "Load",
      scene: "cloud-cards",
      steps: [
        {
          label: "Lambda and a database",
          title: "The sale begins",
          state: { diagram: "sale" },
          predict: {
            question: "At eight o’clock 400 customers order at the same moment. Lambda starts 400 functions, and each one opens a connection. The database takes 100. What happens?",
            options: ["Lambda stops at 100 by itself", "The database gets slower, but all orders go through", "About 300 customers see an error", "RDS gets bigger by itself"],
            answer: 2,
            whyTitle: "About 300 see an error. The function scales, the database doesn’t.",
            why: <>A normal connection pool doesn’t help here: each environment has its own, and it can’t share with the others. 400 pools with one connection each are still 400 connections.</>,
            reveal: { diagram: "sale-no" },
          },
          fix: (
            <>
              <p>
                <strong>Now:</strong> limit the function to 80 at once (<Term def="A cap for one function, and at the same time a guarantee: other functions can’t use up this share. It costs nothing.">reserved concurrency</Term>). The database lives, but some customers are turned away.
              </p>
              <p>
                <strong>For good:</strong> put something in between that can wait, as in the next step.
              </p>
            </>
          ),
        },
        {
          label: "Proxy or queue",
          title: "Let them wait, not fail",
          state: { diagram: "sale-ok" },
          body: (
            <>
              <p>
                <strong>RDS Proxy</strong> has a small number of connections to the database and lends them to the functions for a moment. AWS recommends it for functions in production. It’s the right answer when the customer needs the result at once.
              </p>
              <p>
                A <strong>queue</strong> is right when “order received” is enough for now. SQS takes all 400, and a fixed number of workers goes through them.
              </p>
              <p>
                The same idea appears everywhere in cloud questions: <strong>find the part that doesn’t scale, and protect it.</strong> It may also be a partner’s API that allows 50 calls a second.
              </p>
              <p>
                <Link href="/cloud/lab#c=burst">Get through the sale →</Link>
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "Queues",
      scene: "cloud-story",
      steps: [
        {
          label: "SQS",
          title: "Hidden, not gone",
          state: { story: "hide-first" },
          predict: {
            question: "SQS hides a message for 30 seconds while a worker has it. The bank takes 45 seconds today. What happens after 30?",
            options: ["SQS sees that the worker is busy and waits", "The message is deleted", "The message shows up again, and a second worker pays, too", "The worker gets an error"],
            answer: 2,
            whyTitle: "The supplier is paid twice. SQS only knows that the time is up.",
            why: (
              <>
                The 30 seconds are the <strong>visibility timeout</strong>. SQS can’t tell a slow worker from a dead one. So when the time is up it gives the message to somebody else, and that’s what you want if the worker has died.
              </>
            ),
            reveal: { story: "hide" },
          },
          fix: (
            <>
              <p>
                <strong>Now:</strong> make the time longer than the longest work. With Lambda, AWS says at least six times the function’s timeout.
              </p>
              <p>
                <strong>For good:</strong> make a second payment harmless, with an id. That’s the next step.
              </p>
            </>
          ),
        },
        {
          label: "At least once",
          title: "Expect it twice",
          state: { story: "once" },
          body: (
            <>
              <p>
                However long the timeout is, a worker can die right after paying and before deleting. Then the message comes again. SQS promises <strong>at least once</strong>, and so do Pub/Sub, SNS and most others.
              </p>
              <p>
                So the work has to be <strong>idempotent</strong>: doing it twice has the same result as once. Send an id along that the bank or your own table knows already. It’s the same idea as in <Link href="/payments">Payments</Link>.
              </p>
              <p>
                <strong>“Doesn’t a FIFO queue solve that?”</strong> A popular follow-up. FIFO keeps the order within a group, and drops a message that was <em>sent</em> twice within five minutes. But when the time is up it hands a message out again, like any other queue.
              </p>
              <p>
                <Link href="/cloud/lab#c=twice">Pay every supplier once →</Link>
              </p>
            </>
          ),
        },
        {
          label: "A bad message",
          title: "One broken, nine held up",
          state: { story: "poison" },
          body: (
            <>
              <p>
                Lambda gets messages in batches, ten at a time by default. If the function throws, <strong>the whole batch counts as failed</strong>. All ten come back, also the three that were done.
              </p>
              <p>
                And number 4 can never succeed, because its address is empty. People call it a <strong>poison message</strong>. After four days SQS deletes it, and nobody has ever seen it.
              </p>
            </>
          ),
          fix: (
            <>
              <p>
                Two settings: tell SQS which ones failed, and put a message aside after a few tries. The next step shows both.
              </p>
            </>
          ),
        },
        {
          label: "Dead letters",
          title: "Put it aside, and tell someone",
          state: { story: "dlq" },
          body: (
            <>
              <p>
                With <code>ReportBatchItemFailures</code> the function returns the ids of the messages that failed. SQS deletes the other nine.
              </p>
              <p>
                With a <strong>dead-letter queue</strong> and <code>maxReceiveCount = 5</code>, SQS moves a message after five tries to a second queue. Keep messages there for longer, 14 days is the most, and put an alarm on it.
              </p>
              <p>
                Say the last step, too, because many forget it: fix the cause, then send the messages back to the first queue.
              </p>
              <p>
                <Link href="/cloud/lab#c=poison">Save the nine →</Link>
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "Topics",
      scene: "cloud-cards",
      steps: [
        {
          label: "Queue, topic, log",
          title: "Who should hear about it?",
          state: { diagram: "messages" },
          body: (
            <>
              <p>“SQS, SNS, EventBridge or Kinesis?” One question at a time:</p>
              <ul>
                <li>
                  <strong>One job, done by one worker?</strong> SQS.
                </li>
                <li>
                  <strong>Several systems want to know?</strong> SNS, with an SQS queue for each. If one of them is down, its messages wait in its own queue.
                </li>
                <li>
                  <strong>It depends on what’s inside?</strong> EventBridge sends each event where a rule says.
                </li>
                <li>
                  <strong>A stream that is read again, in order, by several?</strong> Kinesis, or Kafka (MSK is Kafka run by AWS).
                </li>
              </ul>
              <p>
                On Google Cloud, <strong>Pub/Sub</strong> is topic and queue in one: each subscription gets its own copy. The difference between a queue and a log is explained in <Link href="/kafka">Kafka</Link>.
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "Files",
      scene: "cloud-story",
      steps: [
        {
          label: "S3",
          title: "14 megabytes",
          state: { story: "photo-first" },
          predict: {
            question: "An app sends photos to a Lambda function, which saves them in S3. With a 2 MB photo it works. What happens with 14 MB?",
            options: ["It takes longer", "An error, and the function’s log shows nothing", "S3 refuses it", "Lambda splits it into parts"],
            answer: 1,
            whyTitle: "An error, and an empty log. The request never gets to your code.",
            why: <>Lambda takes at most 6 MB in one request. With containers there’s no such limit, but then every byte goes through your memory, and slow phones keep your connections busy.</>,
            reveal: { story: "photo" },
          },
          fix: <p>Don’t send the file through your code at all. Your code only has to decide who may upload. The next step shows how.</p>,
        },
        {
          label: "Signed links",
          title: "The phone sends it straight to S3",
          state: { story: "signed" },
          body: (
            <>
              <p>
                Your code checks who’s asking and signs a link: <strong>this one file, this action, ten minutes</strong>. That’s a <strong>presigned URL</strong>. The bucket stays closed to everybody else. Downloads work the same way.
              </p>
              <p>Three details that come up next:</p>
              <ul>
                <li>Whoever has the link can use it, so keep it short-lived.</li>
                <li>Above 100 MB, upload in parts. Then only a failed part is sent again.</li>
                <li>S3 can tell you when the file is there. Let that event go into a queue, and make the small picture from there.</li>
              </ul>
              <p>
                S3 itself: after a successful write, every read sees the new version. It’s built not to lose files (eleven nines), which isn’t the same as always being reachable (99.99%).
              </p>
              <p>
                <Link href="/cloud/lab#c=upload">Take the 60 MB video →</Link>
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "Databases",
      scene: "cloud-cards",
      steps: [
        {
          label: "RDS",
          title: "Standby or read replica?",
          state: { diagram: "copies" },
          body: (
            <>
              <p>One of the most asked AWS questions, because both are “a copy of the database”:</p>
              <ul>
                <li>
                  <strong>Standby (Multi-AZ):</strong> an order counts as saved only when the standby has it, too. If the zone fails, RDS switches over by itself, usually in one to two minutes. You can’t send queries to it.
                </li>
                <li>
                  <strong>Read replica:</strong> gets the changes a moment later. It’s there for reports and reading. It can take over, but someone has to decide that, and the last moments may be missing.
                </li>
              </ul>
              <p>
                A detail that shows experience: at a switch the <em>name</em> of the database points to a new address. Java may remember the old one, so set its DNS cache to 60 seconds or less, and let the connection pool replace dead connections.
              </p>
              <p>
                There’s also a Multi-AZ <em>cluster</em> with two standbys that do take queries. And <strong>Aurora</strong> is AWS’s own version of Postgres and MySQL, with shared storage under all copies.
              </p>
              <p>
                <Link href="/cloud/lab#c=standby">Survive the evening →</Link>
              </p>
            </>
          ),
        },
        {
          label: "DynamoDB",
          title: "One key for a whole day",
          state: { diagram: "orders-table" },
          predict: {
            question: "Orders go into a DynamoDB table with the date as partition key. In the sale 4,000 come in each second. What happens?",
            options: ["DynamoDB spreads them over all partitions", "Many are turned away, although the table has room", "It works, but costs more", "The date is changed to a number"],
            answer: 1,
            whyTitle: "Many are turned away. They all want the same partition.",
            why: (
              <>
                One partition takes about 1,000 writes and 3,000 reads a second. All orders of today have the same key, so they all belong together. That’s a <strong>hot partition</strong>.
              </>
            ),
            reveal: { diagram: "orders-hot" },
          },
          fix: (
            <>
              <p>
                <strong>Now:</strong> add a number from 0 to 9 to the date. Ten partitions share the writes, and to read a day you ask ten times.
              </p>
              <p>
                <strong>For good:</strong> choose the key from the question the app asks most, as in the next step.
              </p>
            </>
          ),
        },
        {
          label: "The right key",
          title: "Start from the questions",
          state: { diagram: "orders-spread" },
          body: (
            <>
              <p>
                With SQL you design the table first and ask later. With DynamoDB you <strong>write down the questions first</strong>. “The orders of a customer, newest first” gives the key: customer, then time.
              </p>
              <p>
                For a second question, such as “find an order by its id”, add an <strong>index</strong> (GSI). It’s a copy of the table with another key, a moment behind, and you pay for its writes, too.
              </p>
              <p>
                <strong>When not to use it?</strong> When the questions change all the time, when you need joins or reports, or when one Postgres is enough. That’s most new projects. Take it for simple questions at any size, with the same speed every time.
              </p>
              <p>
                <Link href="/cloud/lab#c=hot">Cool down the partition →</Link>
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "The bill",
      scene: "cloud-cards",
      steps: [
        {
          label: "Private network",
          title: "The way out, and its price",
          state: { diagram: "net" },
          predict: {
            question: "The NAT gateway costs 4.5 cents an hour to have, and 4.5 cents for each gigabyte. The containers read 40,000 GB a month from S3. What’s the bill?",
            options: ["About $33", "About $180", "About $1,800", "Nothing, S3 is AWS as well"],
            answer: 2,
            whyTitle: "About $1,835 a month, for reading your own files.",
            why: <>From a private subnet, S3 is outside, like the rest of the internet. So all of it goes through the NAT gateway, and the gateway counts every gigabyte.</>,
            reveal: { diagram: "net-paid" },
          },
          fix: <p>Give S3 its own way, which is free. That’s the next step. Moving the containers into a public subnet would be cheap, too, but then each of them has an address on the internet.</p>,
        },
        {
          label: "Endpoints",
          title: "A free way to S3",
          state: { diagram: "net-free" },
          body: (
            <>
              <p>
                A <strong>gateway endpoint</strong> is one more line in the route table: “traffic for S3 goes this way”. It costs nothing. The NAT gateway stays for the real internet.
              </p>
              <p>The network in five sentences, as you’d say it in an interview:</p>
              <ul>
                <li>
                  A <strong>VPC</strong> is my own network. It has subnets, each in one zone.
                </li>
                <li>
                  A subnet is <strong>public</strong> if its route table leads to the internet gateway. Only the load balancer is in there.
                </li>
                <li>
                  Services and databases are in <strong>private</strong> subnets, and call out through NAT.
                </li>
                <li>
                  <strong>Security groups</strong> say who may talk to whom: “the database takes calls only from the service’s group”. They remember a connection, so answers get back without a rule.
                </li>
                <li>
                  Traffic out to the internet costs about 9 cents a gigabyte, so a CDN saves money, too.
                </li>
              </ul>
              <p>
                <Link href="/cloud/lab#c=nat">Cut the bill →</Link>
              </p>
            </>
          ),
        },
        {
          label: "BigQuery",
          title: "Only 100 rows, please",
          state: { diagram: "scan-table" },
          predict: {
            question: "A dashboard asks BigQuery for SELECT * … LIMIT 100, on a table of 3 TB. BigQuery takes $6.25 for each terabyte it reads. What does one look cost?",
            options: ["Nearly nothing, it’s 100 rows", "About $19", "About 6 cents", "BigQuery is free for dashboards"],
            answer: 1,
            whyTitle: "About $19. It reads the whole table and then gives you 100 rows.",
            why: <>You pay for what is read, not for what comes back. And with SELECT * it reads all 40 columns, although the dashboard shows three.</>,
            reveal: { diagram: "scan-all" },
          },
          fix: <p>Make it read less: fewer columns, fewer days. The next step does both, and it adds a limit for the day when somebody forgets.</p>,
        },
        {
          label: "Read less",
          title: "From $19 to 2 cents",
          state: { diagram: "scan-little" },
          body: (
            <>
              <p>BigQuery keeps each column on its own. That’s why it’s so fast for “sum of this column”, and why these three things help:</p>
              <ol>
                <li>
                  <strong>Name the columns.</strong> Three of forty, and here that’s 15% of the bytes.
                </li>
                <li>
                  <strong>Partition by day, and filter on the day.</strong> 7 of 1,095 days. One without the other does nothing. <Term def="Inside a partition, rows with similar values are stored next to each other, by up to four columns. Then BigQuery can skip blocks.">Clustering</Term> helps further.
                </li>
                <li>
                  <strong>Set maximum bytes billed.</strong> A query above it fails, and costs nothing. A dry run tells you before how much would be read.
                </li>
              </ol>
              <p>
                This matters even more when a language model writes the SQL: it doesn’t know what a query costs. Give it a read-only role, the limit, and views with only the columns it may see.
              </p>
              <p>
                <Link href="/cloud/lab#c=scan">Tame the dashboard →</Link>
              </p>
            </>
          ),
        },
        {
          label: "All together",
          title: "A small design, with reasons",
          state: { diagram: "worked" },
          body: (
            <>
              <p>
                “People upload receipts and get their money back.” Go through the picture and say for each box why it’s there. Then answer the five questions that come in nearly every cloud interview:
              </p>
              <ol>
                <li>
                  <strong>How does it log in?</strong> A role, with two actions on one bucket.
                </li>
                <li>
                  <strong>Which limit do you hit first?</strong> File size, so files go straight to S3. Then database connections.
                </li>
                <li>
                  <strong>What happens twice?</strong> Every message can. Each payment has an id.
                </li>
                <li>
                  <strong>What if a zone goes down?</strong> Containers in two zones, a standby for the database, one to two minutes.
                </li>
                <li>
                  <strong>What’s on the bill?</strong> Database and containers, mostly. NAT only for the bank, because S3 has its endpoint.
                </li>
              </ol>
              <p>
                Then fix the five weak spots in <Link href="/cloud/lab#c=ship-it">Ship it</Link>. If you know Google Cloud better, say it with those names: <Link href="/cloud/reference/names">all of them side by side</Link>.
              </p>
            </>
          ),
        },
      ],
    },
  ],
  lab: {
    blurb:
      "Eleven small set-ups on AWS and Google Cloud, each with a weak spot that interviewers like. You see the real Terraform, SQL or Java. Change it, and 240 cases run again at once, with the bill for a month from the official prices.",
    items: ["The key in an old commit", "The first click takes five seconds", "The sale starts, and the database says no", "Some suppliers get paid twice", "Everybody writes to “today”", "$1,800 for reading our own files", "A dashboard for $126,000"],
  },
  reference,
  quiz,
  footnote:
    "Cloud services, explained visually · Limits and prices were read in the official AWS and Google Cloud documentation in December 2026, for regions in the US. They change, and other regions cost more. How long a start or a piece of work takes, how much traffic comes and how many connections the database allows are examples. The 240 cases run in a small model, not on a real cloud account.",
};
