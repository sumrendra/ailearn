import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { normalise, search, type SearchEntry } from "./search.ts";
import { parseProgress } from "./progress.ts";

const e = (kind: SearchEntry["kind"], title: string, topic: string, text = ""): SearchEntry => ({ kind, title, topic, text, href: `/${title}` });
const INDEX = [
  e("step", "When a consumer dies", "Kafka", "Consumer groups"),
  e("term", "Consumer group", "Kafka", "Consumers that share the work"),
  e("term", "Idempotency key", "Payments", "A unique ID per attempt"),
  e("reference", "Idempotency", "Payments", ""),
  e("challenge", "The tail’s fault", "RAG", "don’t retry"),
];

describe("search", () => {
  it("puts an exact title first, then prefix matches", () => {
    assert.deepEqual(search(INDEX, "idempotency").map((x) => x.title), ["Idempotency", "Idempotency key"]);
  });
  it("needs every word, wherever it is", () => {
    assert.deepEqual(search(INDEX, "kafka dies").map((x) => x.title), ["When a consumer dies"]);
    assert.deepEqual(search(INDEX, "kafka idempotency"), []);
  });
  it("ignores case, curly quotes and dashes", () => {
    assert.equal(search(INDEX, "DON'T")[0]?.topic, "RAG");
    assert.equal(normalise("Dead‑letter  Queue"), "dead letter queue");
  });
  it("returns nothing for an empty query", () => assert.deepEqual(search(INDEX, "  "), []));
});

describe("saved progress", () => {
  it("keeps valid entries and drops anything else", () => {
    assert.deepEqual(parseProgress('{"kafka":{"step":7,"wins":["lose",3]},"rag":{"step":-1},"x":5}'), { kafka: { step: 7, wins: ["lose"] }, rag: {} });
    for (const bad of [null, "", "not json", "[]", "null", "3"]) assert.deepEqual(parseProgress(bad), {});
  });
});
