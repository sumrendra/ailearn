/** Explain diagram of the cloud course: who calls whom, in which order, and how it ends. */
import type { SeqStep } from "../sequence.ts";
import { StoryPlayer, type Story } from "../story.ts";
import type { EngineOptions } from "../types.ts";

type Lane = "dev" | "repo" | "stranger" | "service" | "iam" | "s3" | "other" | "first" | "second" | "lambda" | "env1" | "env2" | "queue" | "workerA" | "workerB" | "bank" | "fn" | "dlq" | "person" | "phone" | "api";
const LABELS: Readonly<Record<Lane, string>> = {
  dev: "Developer",
  repo: "Repository",
  stranger: "Stranger",
  service: "Service",
  iam: "IAM",
  s3: "S3",
  other: "Other bucket",
  first: "Request 1",
  second: "Request 2",
  lambda: "Lambda",
  env1: "Environment 1",
  env2: "Environment 2",
  queue: "SQS",
  workerA: "Worker A",
  workerB: "Worker B",
  bank: "Bank",
  fn: "Function",
  dlq: "Dead letters",
  person: "On call",
  phone: "Phone",
  api: "Our API",
};
const s = (from: Lane, to: Lane, label: string, kind: SeqStep["kind"] = "call"): SeqStep => ({ from, to, label, kind });

const STORIES = {
  "key-first": {
    title: "2024: the service needs an access key, and it’s in the code",
    lanes: ["dev", "repo", "stranger", "s3"],
    steps: [s("dev", "repo", "commit: key=wJalrEXAMPLE"), s("dev", "repo", "next commit: key removed")],
    end: { ok: true, label: "Removed", place: "newest version", db: "no key in it", text: "The key was in the code for ten minutes. Two years later the repository becomes public." },
  },
  key: {
    title: "The key in an old commit",
    lanes: ["dev", "repo", "stranger", "s3"],
    steps: [
      s("dev", "repo", "commit: key=wJalrEXAMPLE"),
      s("dev", "repo", "next commit: key removed"),
      s("stranger", "repo", "looks through old commits"),
      s("repo", "stranger", "wJalrEXAMPLE", "fail"),
      s("stranger", "s3", "list and copy everything", "fail"),
      s("s3", "stranger", "key is right, here it is", "fail"),
    ],
    end: { ok: false, label: "All files copied", place: "the key", db: "still works", text: "Deleting a line doesn’t delete it from the history. And an access key works until somebody switches it off." },
  },
  role: {
    title: "The service has a role instead of a key",
    lanes: ["service", "iam", "s3", "stranger"],
    steps: [
      s("service", "iam", "I run as “receipts”", "fix"),
      s("iam", "service", "short-lived credentials", "reply"),
      s("service", "s3", "PutObject"),
      s("s3", "service", "saved", "reply"),
      s("service", "service", "gets new ones in time, by itself", "note"),
      s("stranger", "stranger", "finds nothing in the code", "fix"),
    ],
    end: { ok: true, label: "Nothing to leak", place: "in the code", db: "no key", text: "AWS knows which container is asking, so it needs no password. The SDK does all of this without a line of code." },
  },
  decide: {
    title: "How IAM decides: a Deny wins, then an Allow is needed, else it’s no",
    lanes: ["service", "iam", "s3", "other"],
    steps: [
      s("service", "iam", "PutObject in “receipts”?"),
      s("iam", "iam", "a Deny? no. an Allow? yes", "fix"),
      s("iam", "s3", "go ahead", "reply"),
      s("service", "iam", "GetObject in “salaries”?"),
      s("iam", "iam", "a Deny? no. an Allow? no", "note"),
      s("iam", "service", "Access denied", "fix"),
    ],
    end: { ok: true, label: "Only what it needs", place: "a bug in the service", db: "reaches one bucket", text: "No is the default. So write down the two actions and the one bucket it needs, and stop there." },
  },
  "cold-first": {
    title: "A Java function on Lambda. Nobody has called it for an hour",
    lanes: ["first", "second", "lambda"],
    steps: [s("first", "lambda", "GET /receipts"), s("second", "lambda", "GET /receipts, a moment later")],
    end: { ok: true, label: "Two requests", place: "ready", db: "no environment", text: "Each environment works on one request at a time. How long do the two of them wait?" },
  },
  cold: {
    title: "Two requests, two cold starts",
    lanes: ["first", "second", "lambda", "env1", "env2"],
    steps: [
      s("first", "lambda", "GET /receipts"),
      s("lambda", "env1", "start: Java, Spring, 4.5 s", "fail"),
      s("second", "lambda", "GET /receipts"),
      s("lambda", "env2", "1 is busy. Start another", "fail"),
      s("env1", "first", "answer after 4.9 s", "reply"),
      s("env2", "second", "answer after 4.9 s", "reply"),
    ],
    end: { ok: false, label: "Both wait", place: "environments", db: "2, both started from zero", text: "One environment handles one request at a time. So it’s not only the first request of the day that waits." },
  },
  snap: {
    title: "The same with SnapStart and one full CPU",
    lanes: ["dev", "first", "second", "lambda", "env1", "env2"],
    steps: [
      s("dev", "lambda", "deploy: start once, take a picture", "fix"),
      s("first", "lambda", "GET /receipts"),
      s("lambda", "env1", "from the picture: 0.4 s", "fix"),
      s("second", "lambda", "GET /receipts"),
      s("lambda", "env2", "from the picture: 0.4 s", "fix"),
      s("env1", "first", "after 0.5 s", "reply"),
      s("env2", "second", "after 0.5 s", "reply"),
    ],
    end: { ok: true, label: "Under a second", place: "extra cost", db: "none, for Java", text: "The slow start happens once, when you deploy. Open connections and random numbers must be made fresh after it." },
  },
  "hide-first": {
    title: "SQS hides a message while someone works on it: 30 seconds by default",
    lanes: ["queue", "workerA", "workerB", "bank"],
    steps: [s("queue", "workerA", "pay supplier 7, hidden for 30 s"), s("workerA", "bank", "pay $900. Takes 45 s today")],
    end: { ok: true, label: "At work", place: "the message", db: "hidden, not deleted", text: "Worker A deletes the message when the bank has answered. That will be in 45 seconds." },
  },
  hide: {
    title: "Hidden for 30 seconds, and the work takes 45",
    lanes: ["queue", "workerA", "workerB", "bank"],
    steps: [
      s("queue", "workerA", "pay supplier 7, hidden for 30 s"),
      s("workerA", "bank", "pay $900"),
      s("queue", "queue", "30 s are over: visible again", "note"),
      s("queue", "workerB", "pay supplier 7", "fail"),
      s("workerB", "bank", "pay $900", "fail"),
      s("workerA", "queue", "done, delete it"),
    ],
    end: { ok: false, label: "Paid twice", place: "bank", db: "2 × $900", text: "SQS can’t see that A is still at work. It only sees that the time is up." },
  },
  once: {
    title: "Hidden for longer than the work, and a payment id for the rest",
    lanes: ["queue", "workerA", "workerB", "bank"],
    steps: [
      s("queue", "workerA", "pay supplier 7, hidden for 6 min", "fix"),
      s("workerA", "bank", "pay $900, id p-7"),
      s("workerA", "workerA", "dies before it can delete it", "fail"),
      s("queue", "workerB", "6 min over: pay supplier 7"),
      s("workerB", "bank", "pay $900, id p-7"),
      s("bank", "workerB", "p-7 is paid already", "fix"),
      s("workerB", "queue", "done, delete it"),
    ],
    end: { ok: true, label: "Paid once", place: "bank", db: "1 × $900", text: "The long time prevents most doubles. The id catches the rest, because “at least once” also means “sometimes twice”." },
  },
  poison: {
    title: "Ten messages in one call, and number 4 is broken",
    lanes: ["queue", "fn", "bank"],
    steps: [
      s("queue", "fn", "messages 1 to 10"),
      s("fn", "bank", "1, 2, 3: done"),
      s("fn", "fn", "4: exception", "fail"),
      s("fn", "queue", "the call failed", "fail"),
      s("queue", "fn", "messages 1 to 10, again", "fail"),
      s("fn", "bank", "1, 2, 3: again", "fail"),
    ],
    end: { ok: false, label: "Again and again", place: "after four days", db: "all ten deleted, unseen", text: "One broken message holds up nine good ones. 1 to 3 are done over and over, 5 to 10 never get their turn." },
  },
  dlq: {
    title: "Report only the bad one, and put it aside after five tries",
    lanes: ["queue", "fn", "dlq", "person"],
    steps: [
      s("queue", "fn", "messages 1 to 10"),
      s("fn", "queue", "all done but number 4", "fix"),
      s("queue", "fn", "number 4, four more times"),
      s("fn", "queue", "number 4 fails", "fail"),
      s("queue", "dlq", "number 4, after five tries", "fix"),
      s("dlq", "person", "alarm: 1 message", "event"),
    ],
    end: { ok: true, label: "Nine done, one seen", place: "dead letters", db: "number 4, for 14 days", text: "A person looks at it, fixes the cause, and sends it back to the queue. A dead-letter queue without an alarm is a bin." },
  },
  "photo-first": {
    title: "A phone uploads a photo: 14 MB",
    lanes: ["phone", "fn", "s3"],
    steps: [s("phone", "fn", "POST /photos, 14 MB")],
    end: { ok: true, label: "On its way", place: "the plan", db: "phone, function, S3", text: "The function should check who it is and save the photo in S3. In the test with 2 MB it worked." },
  },
  photo: {
    title: "The photo goes through the function",
    lanes: ["phone", "fn", "s3"],
    steps: [s("phone", "fn", "POST /photos, 14 MB"), s("fn", "phone", "413: at most 6 MB", "fail"), s("phone", "fn", "tries again", "fail"), s("fn", "phone", "413", "fail")],
    end: { ok: false, label: "Too big", place: "S3", db: "nothing", text: "A Lambda function takes 6 MB in one request. The code never runs, so your own log shows nothing." },
  },
  signed: {
    title: "The code signs a link, and the phone sends the file itself",
    lanes: ["phone", "api", "s3"],
    steps: [
      s("phone", "api", "I’d like to upload a photo"),
      s("api", "api", "who is it? may they?", "note"),
      s("api", "phone", "a link for one file, 10 minutes", "fix"),
      s("phone", "s3", "PUT, 14 MB", "fix"),
      s("s3", "phone", "saved", "reply"),
      s("s3", "api", "event: new file", "event"),
    ],
    end: { ok: true, label: "Saved", place: "through our code", db: "no byte of the photo", text: "Your code decides, S3 does the carrying. It takes 5 GB in one go, and more in parts." },
  },
} satisfies Record<string, Story<Lane>>;

export type StoryId = keyof typeof STORIES;
export const STORY_IDS = Object.keys(STORIES) as StoryId[];

export class CloudStoryScene extends StoryPlayer<StoryId, Lane> {
  constructor(options?: EngineOptions) {
    super(STORIES, LABELS, "key", options);
  }
}
