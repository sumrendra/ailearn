/** Explain diagrams for failures, output, traces and private data: scripted stories, each one exact order of events. */
import type { SeqStep } from "../sequence.ts";
import { StoryPlayer, type Story } from "../story.ts";
import type { EngineOptions } from "../types.ts";

export type StoryId = "errors" | "deadline" | "first-word" | "same-prompt" | "own-prompt" | "midstream" | "json-text" | "json-schema" | "json-value" | "trace" | "card-prompt" | "card-code" | "path";

type Lane = "user" | "svc" | "guard" | "cache" | "a" | "b" | "app" | "log" | "check";
const LABELS: Readonly<Record<Lane, string>> = { user: "Customer", svc: "Your service", guard: "Redaction", cache: "Answer cache", a: "Provider A", b: "Provider B", app: "Dispute form", log: "Traces", check: "Code check" };
const s = (from: Lane, to: Lane, label: string, kind: SeqStep["kind"] = "call"): SeqStep => ({ from, to, label, kind });

const STORIES: Record<StoryId, Story<Lane>> = {
  errors: {
    title: "Three errors, three reactions",
    lanes: ["user", "svc", "a"],
    steps: [
      s("svc", "a", "prompt with a wrong field"),
      s("a", "svc", "400: bad request", "fail"),
      s("svc", "svc", "our bug: no retry", "note"),
      s("svc", "a", "prompt"),
      s("a", "svc", "429, retry-after: 2", "fail"),
      s("svc", "svc", "wait 2 s", "note"),
      s("svc", "a", "try 2"),
      s("a", "svc", "529: overloaded", "fail"),
      s("svc", "svc", "wait 3.1 s (longer, random)", "note"),
      s("svc", "a", "try 3"),
      s("a", "user", "the answer", "fix"),
    ],
    end: { ok: true, label: "Answered", place: "calls", db: "4, one was our bug", text: "Retry what can be gone in a moment. A request that is wrong stays wrong." },
  },
  deadline: {
    title: "One limit of 10 seconds for the whole call",
    lanes: ["user", "svc", "a"],
    steps: [
      s("user", "svc", "Which of these payments am I liable for?"),
      s("svc", "a", "0 s: prompt"),
      s("a", "user", "1 s: first words", "reply"),
      s("a", "user", "5 s: four sentences", "reply"),
      s("a", "user", "9 s: seven sentences", "reply"),
      s("svc", "a", "10 s: stop", "fail"),
      s("svc", "user", "“… you are liable for the”", "fail"),
    ],
    end: { ok: false, label: "Cut off", place: "customer", db: "half an answer", text: "The call was healthy and nearly finished. The limit stopped it." },
  },
  "first-word": {
    title: "Two limits: 3 seconds for the first word, 5 between two words",
    lanes: ["user", "svc", "a"],
    steps: [
      s("user", "svc", "Which of these payments am I liable for?"),
      s("svc", "a", "0 s: prompt"),
      s("a", "a", "nothing comes", "note"),
      s("svc", "a", "3 s: stop, this one is dead", "fix"),
      s("svc", "a", "3.1 s: the same prompt again"),
      s("a", "user", "4 s: first words", "reply"),
      s("a", "user", "15 s: last word", "fix"),
    ],
    end: { ok: true, label: "Answered", place: "customer", db: "full answer", text: "A dead call is found after 3 seconds, and a long answer may take its time." },
  },
  "same-prompt": {
    title: "Provider A is down, and B gets the same prompt",
    lanes: ["user", "svc", "a", "b"],
    steps: [
      s("svc", "a", "prompt"),
      s("a", "svc", "503", "fail"),
      s("svc", "a", "retry"),
      s("a", "svc", "503", "fail"),
      s("svc", "b", "A’s prompt, never tried on B"),
      s("b", "svc", "ignores the refund rules", "fail"),
      s("svc", "user", "“You will get all of it back!”", "fail"),
    ],
    end: { ok: false, label: "Wrong answer", place: "customer", db: "a false promise", text: "The status page stays green, and the answers are wrong." },
  },
  "own-prompt": {
    title: "B has its own prompt, tested with the same golden set",
    lanes: ["user", "svc", "a", "b"],
    steps: [
      s("svc", "a", "prompt"),
      s("a", "svc", "503, the third in a row", "fail"),
      s("svc", "svc", "skip A for 30 s", "note"),
      s("svc", "b", "B’s own prompt", "fix"),
      s("b", "user", "the right answer", "fix"),
      s("svc", "b", "next customer: straight to B", "fix"),
      s("svc", "a", "after 30 s: one test call", "event"),
    ],
    end: { ok: true, label: "Still answering", place: "customer", db: "right answer", text: "The circuit breaker saves the wait, the tested prompt saves the answer." },
  },
  midstream: {
    title: "The connection breaks in the middle of a reply",
    lanes: ["user", "svc", "a"],
    steps: [
      s("svc", "a", "prompt"),
      s("a", "svc", "200 OK", "reply"),
      s("a", "user", "“You get the deposit back”", "reply"),
      s("a", "user", "“within seven”", "reply"),
      s("a", "svc", "error event in the stream", "fail"),
      s("svc", "user", "mark the reply as unfinished", "fix"),
      s("svc", "a", "ask again, from the start"),
      s("a", "user", "replace it with the full reply", "fix"),
    ],
    end: { ok: true, label: "Repaired", place: "status code", db: "200, for both", text: "The 200 was sent long before the error. Only the stream itself can tell you." },
  },
  "json-text": {
    title: "The prompt says: “Answer in JSON only”",
    lanes: ["svc", "a", "app"],
    steps: [
      s("svc", "a", "letter 1, answer in JSON only"),
      s("a", "svc", "{ name, amount, date }", "reply"),
      s("svc", "app", "form 1 filled in", "fix"),
      s("svc", "a", "letter 2, answer in JSON only"),
      s("a", "svc", "“Sure! Here is the JSON: {…”", "reply"),
      s("svc", "app", "JSON.parse fails", "fail"),
    ],
    end: { ok: false, label: "Broken form", place: "form 2", db: "empty", text: "Asking makes JSON likely. Your parser needs it to be certain." },
  },
  "json-schema": {
    title: "The call carries a schema",
    lanes: ["svc", "a", "app"],
    steps: [
      s("svc", "a", "letter 2 + schema"),
      s("a", "a", "only tokens that fit the schema", "note"),
      s("a", "svc", "{ name, amount, date }", "fix"),
      s("svc", "svc", "why did it stop? finished", "note"),
      s("svc", "app", "form 2 filled in", "fix"),
    ],
    end: { ok: true, label: "Right shape", place: "form 2", db: "three fields", text: "The model can’t write a token that breaks the schema." },
  },
  "json-value": {
    title: "The right shape, and the wrong amount",
    lanes: ["svc", "a", "check", "app"],
    steps: [
      s("svc", "a", "letter 3 + schema"),
      s("a", "check", "{ amount: 12.00 }", "reply"),
      s("check", "check", "“12.00” isn’t in the letter", "note"),
      s("check", "a", "ask again, with this error", "fix"),
      s("a", "check", "{ amount: 1200.00 }", "reply"),
      s("check", "app", "“1,200.00” is there: save", "fix"),
    ],
    end: { ok: true, label: "Right value", place: "form 3", db: "$1,200.00", text: "Fields that must appear in the source are easy to check in code." },
  },
  trace: {
    title: "One question, with everything you want to know tomorrow",
    lanes: ["user", "svc", "cache", "a", "log"],
    steps: [
      s("user", "svc", "question"),
      s("svc", "cache", "similar? no, 78%"),
      s("svc", "a", "prompt v14, exact model"),
      s("a", "svc", "429", "fail"),
      s("svc", "a", "try 2"),
      s("a", "user", "first words", "reply"),
      s("a", "user", "last word", "reply"),
      s("svc", "log", "versions, tokens, times, tries", "event"),
      s("user", "log", "thumbs down", "event"),
    ],
    end: { ok: true, label: "One trace", place: "trace", db: "6,812 in, 410 out", text: "Tomorrow you can find it, replay it, and add it to the golden set." },
  },
  "card-prompt": {
    title: "The prompt says: “Ignore card numbers”",
    lanes: ["user", "svc", "a", "log"],
    steps: [
      s("user", "svc", "“4111 1111 1111 1111 was charged”"),
      s("svc", "a", "“Ignore card numbers” + the number", "fail"),
      s("svc", "log", "the full prompt, with the number", "fail"),
      s("a", "user", "a polite answer without the number", "reply"),
    ],
    end: { ok: false, label: "It has left", place: "card number", db: "in two places", text: "The answer looks clean. The number is at the provider and in your traces." },
  },
  "card-code": {
    title: "Your code replaces it first",
    lanes: ["user", "guard", "svc", "a", "log"],
    steps: [
      s("user", "guard", "“4111 1111 1111 1111 was charged”"),
      s("guard", "guard", "16 digits, check digit fits", "note"),
      s("guard", "svc", "“[CARD_1] was charged”", "fix"),
      s("svc", "a", "“[CARD_1] was charged”"),
      s("svc", "log", "“[CARD_1] was charged”"),
      s("a", "user", "the answer", "fix"),
    ],
    end: { ok: true, label: "Never left", place: "card number", db: "in your code only", text: "What was never sent can’t leak, whatever the model does." },
  },
  path: {
    title: "One question, all the way",
    lanes: ["user", "guard", "cache", "svc", "a", "log"],
    steps: [
      s("user", "guard", "question"),
      s("guard", "cache", "without card numbers", "fix"),
      s("cache", "svc", "nothing stored"),
      s("svc", "svc", "hard question: large model", "note"),
      s("svc", "a", "fixed text first"),
      s("a", "user", "first words", "reply"),
      s("a", "user", "last word", "fix"),
      s("svc", "log", "one trace", "event"),
    ],
    end: { ok: true, label: "Answered", place: "customer", db: "right, in time", text: "Each box answers one question: may it, must it, which one, what if, good?" },
  },
};

export const STORY_IDS = Object.keys(STORIES) as StoryId[];

export class LlmStoryScene extends StoryPlayer<StoryId, Lane> {
  constructor(options?: EngineOptions) {
    super(STORIES, LABELS, "errors", options);
  }
}
