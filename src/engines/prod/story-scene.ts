/** The timelines of the production course: who does what, in which order, and how it ends. */
import type { SeqStep } from "../sequence.ts";
import { StoryPlayer, type Story } from "../story.ts";
import type { EngineOptions } from "../types.ts";

type Lane = "customers" | "booking" | "oncall" | "lead" | "ops" | "updates" | "k8s" | "old" | "new" | "db" | "flags" | "payment" | "collector";
const LABELS: Readonly<Record<Lane, string>> = {
  customers: "Customers",
  booking: "Booking",
  oncall: "On call",
  lead: "Lead",
  ops: "Operations",
  updates: "Updates",
  k8s: "Kubernetes",
  old: "Version 41",
  new: "Version 42",
  db: "Database",
  flags: "Flags",
  payment: "Payment",
  collector: "Collector",
};
const s = (from: Lane, to: Lane, label: string, kind: SeqStep["kind"] = "call"): SeqStep => ({ from, to, label, kind });

const STORIES = {
  sampling: {
    title: "You only know at the end which traces you’ll need",
    lanes: ["booking", "payment", "collector"],
    steps: [
      s("booking", "payment", "pay, trace id 4f1c"),
      s("payment", "collector", "4f1c: 2.1 seconds", "event"),
      s("booking", "collector", "4f1c: failed", "event"),
      s("collector", "collector", "failed: keep it", "fix"),
      s("booking", "collector", "91aa: 90 ms, fine", "event"),
      s("collector", "collector", "keeps one in 20 like this", "note"),
    ],
    end: { ok: true, label: "All bad ones are there", place: "kept", db: "100% of bad, 5% of good", text: "Deciding at the start is cheap. But then nobody knows yet that it will fail, and with the usual 10%, most bad ones are gone." },
  },
  "undo-first": {
    title: "Friday evening. 8% of bookings fail, one in twelve",
    lanes: ["customers", "booking", "oncall"],
    steps: [
      s("oncall", "booking", "20:02 version 42 goes out", "note"),
      s("customers", "booking", "20:04 “Book”"),
      s("booking", "customers", "500, for one in twelve", "fail"),
      s("booking", "oncall", "20:06 the pager rings", "event"),
    ],
    end: { ok: true, label: "Your move", place: "so far", db: "about 50 bookings a minute lost", text: "The log is full of errors that you’ve never seen before. What do you do first?" },
  },
  undo: {
    title: "Five minutes to undo it, an hour to understand it",
    lanes: ["customers", "booking", "oncall"],
    steps: [
      s("booking", "oncall", "20:06 the pager rings", "event"),
      s("oncall", "oncall", "20:07 what changed? 42, at 20:02"),
      s("oncall", "booking", "20:07 back to 41", "fix"),
      s("booking", "customers", "20:11 “Your seats are booked”", "fix"),
      s("oncall", "oncall", "21:00 the cause: type SOFA", "note"),
    ],
    end: { ok: true, label: "Back after 7 minutes", place: "if you search first", db: "55 more minutes of errors", text: "It’s enough that the errors began just after the change. If undoing doesn’t help, you’ve lost four minutes and know more." },
  },
  roles: {
    title: "One leads, one changes things, one tells people",
    lanes: ["customers", "updates", "lead", "ops"],
    steps: [
      s("lead", "lead", "20:06 “I’ll lead”"),
      s("lead", "ops", "undo 42, tell me when"),
      s("lead", "updates", "8% can’t book"),
      s("updates", "customers", "“We’re on it, more at 20:40”", "fix"),
      s("ops", "lead", "20:11 it’s back", "reply"),
      s("lead", "lead", "writes down each time", "note"),
      s("lead", "updates", "over, watch for an hour", "fix"),
    ],
    end: { ok: true, label: "Nobody in each other’s way", place: "changes made by", db: "one person only", text: "Alone at night you have all three roles. Give them away one by one as others join, and say out loud who has which." },
  },
  "rolling-first": {
    title: "The new version starts well on every server",
    lanes: ["k8s", "old", "new", "customers"],
    steps: [
      s("k8s", "new", "start one"),
      s("new", "k8s", "ready", "reply"),
      s("k8s", "old", "stop one"),
      s("customers", "new", "“Book”"),
      s("new", "customers", "500, for three in a hundred", "fail"),
    ],
    end: { ok: true, label: "One of twelve so far", place: "ready", db: "yes", text: "/health answers 200, and 3% of the bookings on the new version fail. What does Kubernetes do now?" },
  },
  rolling: {
    title: "“Ready” is all that Kubernetes asks for",
    lanes: ["k8s", "old", "new", "customers"],
    steps: [
      s("new", "k8s", "ready", "reply"),
      s("k8s", "old", "stop the next one"),
      s("new", "k8s", "ready", "reply"),
      s("k8s", "old", "stop the last one", "fail"),
      s("customers", "new", "“Book”"),
      s("new", "customers", "500, for three in a hundred", "fail"),
    ],
    end: { ok: false, label: "All twelve have it", place: "Deployment", db: "complete, no error", text: "It checks that a server is ready, not that customers are happy. And it never goes back by itself." },
  },
  flag: {
    title: "The code is there on Wednesday, customers see it on Friday",
    lanes: ["flags", "booking", "customers"],
    steps: [
      s("booking", "booking", "Wed: new code, asleep", "note"),
      s("flags", "booking", "Fri 18:00: on for 5%", "event"),
      s("booking", "customers", "88 is in the 5%: new seat map"),
      s("customers", "booking", "“I can’t pick a seat”", "fail"),
      s("flags", "booking", "18:09: off", "fix"),
      s("booking", "customers", "the old seat map", "fix"),
    ],
    end: { ok: true, label: "Gone in seconds", place: "release undone", db: "none", text: "Choose by customer id, so that nobody sees two versions in turn. And remove the flag two weeks later." },
  },
  "rename-first": {
    title: "Version 42 renames a column, and then it has to go back",
    lanes: ["old", "new", "db"],
    steps: [
      s("new", "db", "RENAME seat TO seat_no"),
      s("new", "db", "INSERT … seat_no = ‘F7’"),
      s("new", "old", "20:10 go back to 41", "note"),
    ],
    end: { ok: true, label: "41 is running again", place: "table", db: "seat_no", text: "You did what you should do first: undo the release. What does version 41 say?" },
  },
  rename: {
    title: "The program went back. The table didn’t",
    lanes: ["old", "new", "db"],
    steps: [
      s("new", "db", "RENAME seat TO seat_no"),
      s("new", "old", "20:10 go back to 41", "note"),
      s("old", "db", "INSERT … seat = ‘F7’", "fail"),
      s("db", "old", "column “seat” doesn’t exist", "fail"),
    ],
    end: { ok: false, label: "Every booking fails", place: "table", db: "seat_no", text: "And it would have failed during the release, too: for a few minutes, both versions work on the same table." },
  },
  expand: {
    title: "First widen, then move, and remove the old one last",
    lanes: ["old", "new", "db"],
    steps: [
      s("new", "db", "1 ADD COLUMN seat_no", "fix"),
      s("new", "db", "2 write seat and seat_no", "fix"),
      s("new", "db", "3 copy old rows, in batches"),
      s("new", "old", "20:10 go back to 41", "note"),
      s("old", "db", "INSERT … seat = ‘F7’, works", "fix"),
      s("new", "db", "4 much later: DROP seat", "note"),
    ],
    end: { ok: true, label: "Undo works all the time", place: "releases", db: "three small ones, not one", text: "Rule: the version before must be able to live with the table as it is now. Check that for each step." },
  },
} satisfies Record<string, Story<Lane>>;

export type StoryId = keyof typeof STORIES;
export const STORY_IDS = Object.keys(STORIES) as StoryId[];

export class ProdStoryScene extends StoryPlayer<StoryId, Lane> {
  constructor(options?: EngineOptions) {
    super(STORIES, LABELS, "undo", options);
  }
}
