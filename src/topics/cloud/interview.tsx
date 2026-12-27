import { Drill, Prose } from "@/components/content";
import type { RefSection } from "../types";

export const drill: RefSection = {
  id: "interview-drill",
  title: "Interview drill",
  description: "Cloud questions from backend interviews: IAM roles, Lambda and containers, SQS and dead-letter queues, S3, Multi-AZ and read replicas, DynamoDB, VPC, cost and moving to AWS, each with a 30-second answer and a follow-up.",
  body: (
    <Prose>
      <p>Answer out loud first, then open the answer. Each question links to the step or lab challenge where you can see it happen.</p>

      <Drill
        q="How does your service get access to S3?"
        tests="Whether you say “role” before you say “key”."
        follow="And a job in GitHub Actions? (The same without a key: GitHub signs a token that says which repository is asking, and AWS gives a role for it.)"
        href="/cloud/explain#4"
        where="Explain: No key at all"
      >
        With a role. The container or function has a role attached, AWS gives it credentials that run out soon, and the SDK renews them. There’s no key in the code, in the image or in the settings. The role’s policy allows the two actions it needs on the one bucket. A Deny
        always wins, and what isn’t allowed is denied.
      </Drill>

      <Drill
        q="An access key was pushed to a public repository. What do you do?"
        tests="The order. Many start with cleaning up the Git history."
        follow="How do you prevent the next one? (No long-lived keys at all, and a scan for secrets before each push.)"
        href="/cloud/lab#c=keys"
        where="Lab: The key in an old commit"
      >
        First I switch off the key, within minutes, even if something breaks. Then I look in CloudTrail what was done with it, and check for new users, roles and machines. Then the service gets a role instead of a new key. Cleaning the history comes last, because the key must
        be treated as known.
      </Drill>

      <Drill
        q="When Lambda, when a container?"
        tests="Whether you decide by load and limits, or by taste."
        follow="Where’s the break-even? (Requests × time × memory against containers × hours. For 100 ms with 0.5 GB and two small containers it’s about 13 a second, all day.)"
        href="/cloud/explain#8"
        where="Explain: Two requests a second"
      >
        Lambda for events, small jobs, and traffic with long quiet times: I pay per call, and scaling is included. Containers for steady traffic, for work over 30 minutes, and when I want to keep connections open. A function works on one request at a time, a container on many,
        so with steady load the container is cheaper.
      </Drill>

      <Drill
        q="What is a cold start, and how do you get rid of it?"
        tests="Whether you know that it doesn’t only hit the first request of the day."
        follow="Why not just ping it? (That keeps one environment alive. Two requests at once need two.)"
        href="/cloud/lab#c=cold"
        where="Lab: The first click takes five seconds"
      >
        A new environment has to start, load Java and my classes, and only then handle the request. It happens after a quiet time, and each time more requests come at once than environments are free. For Java I use SnapStart and more memory, because CPU comes with it. If every
        millisecond counts, provisioned concurrency keeps some ready, for money. And I load less at the start.
      </Drill>

      <Drill
        q="Your Lambda functions bring down the database. Why, and what now?"
        tests="Whether you look for the part that doesn’t scale."
        follow="Why doesn’t a connection pool in the function help? (Each environment has its own pool and handles one request. 400 pools with one connection are 400 connections.)"
        href="/cloud/lab#c=burst"
        where="Lab: The sale starts, and the database says no"
      >
        Each environment opens its own connection, and Lambda can add 1,000 environments in ten seconds. The database allows a few hundred connections. As first aid I cap the function’s concurrency. Then RDS Proxy, which shares connections, if the caller needs the answer now, or
        a queue with a fixed number of workers, if it can wait.
      </Drill>

      <Drill
        q="Explain the visibility timeout of SQS."
        tests="Whether you know what goes wrong when it’s too short."
        follow="And if the work takes between one second and two hours? (Start short, and let the worker extend the time while it’s still busy.)"
        href="/cloud/lab#c=twice"
        where="Lab: Some suppliers get paid twice"
      >
        When a worker takes a message, SQS hides it from the others for that time, 30 seconds by default. If the worker doesn’t delete it in time, it shows up again. Too short: two workers do the same job. Too long: after a crash it takes that long until somebody tries again. A
        double is possible in any case, so the work has to be idempotent.
      </Drill>

      <Drill
        q="A FIFO queue delivers exactly once. So why do you need an id?"
        tests="Whether you believe the label."
        follow="Why not always use FIFO? (Order costs speed: 300 calls a second per action in the normal mode, and one stuck message holds up its whole group.)"
        href="/cloud/explain#13"
        where="Explain: Expect it twice"
      >
        FIFO drops a message that was sent twice within five minutes. But if my worker does its work and dies before deleting the message, the message comes back. Only my own check knows that the bank has paid already. So: the id is saved together with the result, or the bank
        checks it.
      </Drill>

      <Drill
        q="What is a dead-letter queue, and what do you do with the messages in it?"
        tests="The second half."
        follow="After how many tries? (With Lambda, AWS advises five or more, so that a short outage doesn’t fill it.)"
        href="/cloud/lab#c=poison"
        where="Lab: One bad message, nine good ones"
      >
        After a number of failed tries SQS moves a message to a second queue, so that it doesn’t block the others or vanish after a few days. There’s an alarm as soon as one is in there. Someone looks at the cause, fixes the code or the data, and sends the messages back. And the
        function reports failures one by one, or nine good messages go along with the bad one.
      </Drill>

      <Drill
        q="How do users upload a 2 GB video?"
        tests="Whether the bytes go through your servers."
        follow="How do you know when it’s there? (S3 sends an event to a queue, and a worker takes it from there. Don’t trust the app to tell you.)"
        href="/cloud/lab#c=upload"
        where="Lab: The photo that’s too big"
      >
        Straight to S3. My API checks the user and returns a presigned URL for one file, for ten minutes. For 2 GB I use an upload in parts, with a signed link for each part, so that a bad connection only repeats one part. The bucket is private, and a rule deletes unfinished
        uploads.
      </Drill>

      <Drill
        q="Multi-AZ or read replica?"
        tests="Whether you know that they solve different problems."
        follow="What does your Java service notice during the switch? (Broken connections, and a new address behind the same name. So a short DNS cache, a pool that checks connections, and a retry.)"
        href="/cloud/lab#c=standby"
        where="Lab: The standby that nobody can ask"
      >
        Multi-AZ is for failure: a standby in a second zone that has every saved change, takes no queries, and takes over by itself in one or two minutes. A read replica is for load: it answers queries, but it’s a bit behind. For an important database with heavy reports I want
        both.
      </Drill>

      <Drill
        q="How do you choose a partition key in DynamoDB?"
        tests="Whether you start from the questions."
        follow="The app also needs orders by status. (An index with status as key gets hot again: there are only five values. Add the day or a number, or ask only for open ones.)"
        href="/cloud/lab#c=hot"
        where="Lab: Everybody writes to “today”"
      >
        I write down the questions first. The key must be known when I ask, and it needs many different values, so that no partition gets more than 1,000 writes a second. The sort key gives the order inside. For the orders of a customer: customer id, then time. Dates, countries
        and status values are bad keys.
      </Drill>

      <Drill
        q="Explain the network of a typical web service on AWS."
        tests="Public and private, and what makes the difference."
        follow="Security group or network ACL? (A security group belongs to the service, and remembers connections. An ACL belongs to the subnet, and doesn’t. I nearly always use groups.)"
        href="/cloud/explain#23"
        where="Explain: A free way to S3"
      >
        One VPC, with a public and a private subnet in each of two or three zones. Only the load balancer is public. Containers and databases are private. The database’s security group takes calls only from the service’s group. Calls to the outside go through a NAT gateway, and
        S3 has a gateway endpoint, because it’s free.
      </Drill>

      <Drill
        q="The cloud bill has doubled. How do you go about it?"
        tests="Whether you measure first."
        follow="What do you check first? (NAT traffic, logs that are kept for ever, machines nobody uses, databases that are too big, and test systems that run at night.)"
        href="/cloud/lab#c=nat"
        where="Lab: $1,800 for reading our own files"
      >
        I look at the cost by service and by day, and find the day it began. Then what was deployed on that day. Tags show which team or service it is. Often it’s traffic, not machines. When I’ve fixed it, I set a budget with an alarm, so the next time we know after a day.
      </Drill>

      <Drill
        q="Your BigQuery costs explode. What do you change?"
        tests="Whether you know what you’re paying for."
        follow="People ask questions in plain language and a model writes the SQL. How do you keep that safe? (Read-only access, views with only the allowed columns, a dry run first, and a limit in bytes for each query.)"
        href="/cloud/lab#c=scan"
        where="Lab: A dashboard for $126,000"
      >
        On demand, BigQuery bills the bytes a query reads. So: name the columns instead of SELECT *, partition the table by date and filter on it, and cluster by what people filter on. LIMIT doesn’t help. Each query gets a maximum of bytes, and dashboards read a small table
        that’s filled once an hour.
      </Drill>

      <Drill
        q="How would you move an application from your own data centre to AWS?"
        tests="Whether you have a way back."
        follow="How do you move the database without a long break? (Copy it while it runs, keep sending the changes, compare, then stop writes for a few minutes and switch. Keep the old one in step until you’re sure.)"
        href="/system-design/reference/cloud"
        where="Reference: How provisioning works"
      >
        In steps, not in one night. First the network between both sides, the accounts and roles, all of it as Terraform. Then a service that few depend on, in containers, to learn. Then one after the other: a small share of the traffic goes to the new side, I compare errors and
        speed, and I can go back at any time. The database comes with its services, copied while it’s running. I measure before and after.
      </Drill>
    </Prose>
  ),
};
