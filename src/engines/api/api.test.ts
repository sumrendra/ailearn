import assert from "node:assert/strict";
import { test } from "node:test";
import { checkSetups } from "../setups/testkit.ts";
import { apiLab } from "./lab.ts";

const { report } = apiLab;
checkSetups(apiLab);

const wrongOf = (id: string, cfg: Record<string, string>, type: string): number => report(id, cfg).cases.filter((x) => x?.type === type).length;

test("PATCH saves two different fields, but not two changes of the same one", () => {
  assert.equal(wrongOf("lost", { send: "part", check: "none", old: "let" }, "lost"), 0);
  assert.ok(wrongOf("lost", { send: "part", check: "none", old: "let" }, "same") > 0);
});

test("a cost limit needs the length of every list", () => {
  assert.ok(wrongOf("deep", { cap: "cost", first: "free" }, "flood") > 0);
  assert.equal(report("deep", { cap: "cost", first: "must" }).broken, 0);
});

test("a client that takes turns only finds new servers when it connects again, a proxy always does", () => {
  assert.ok(wrongOf("balance", { lb: "client", age: "ever" }, "idle") > 0);
  assert.equal(report("balance", { lb: "client", age: "five" }).broken, 0);
  assert.equal(report("balance", { lb: "proxy", age: "ever" }).broken, 0);
});

test("both good answers win where there are two", () => {
  const both: [string, Record<string, string>, Record<string, string>][] = [
    ["change", { field: "v2", value: "known", off: "zero" }, { field: "both", value: "known", off: "zero" }],
    ["live", { live: "sse", back: "last" }, { live: "ws", back: "last" }],
    ["screen", { calls: "bff", fields: "need" }, { calls: "graph", fields: "need" }],
  ];
  for (const [id, a, b] of both) for (const c of [a, b]) assert.ok(report(id, c).won, `${id} ${JSON.stringify(c)}`);
});
