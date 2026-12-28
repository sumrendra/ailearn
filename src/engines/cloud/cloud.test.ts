import assert from "node:assert/strict";
import { test } from "node:test";
import { checkSetups } from "../setups/testkit.ts";
import { billOf } from "./kit.ts";
import { cloudLab } from "./lab.ts";

const { problem } = cloudLab;
checkSetups(cloudLab);

test("bills come from the printed prices", () => {
  const nat = problem("nat");
  // 730 h × $0.045 + 40,050 GB × $0.045
  assert.equal(billOf(nat, { place: "private", route: "nat" })!.toFixed(2), "1835.10");
  assert.equal(billOf(nat, { place: "private", route: "endpoint" })!.toFixed(2), "35.10");
  const cold = problem("cold");
  const less = billOf(cold, { start: "snap", memory: "512" })!;
  const more = billOf(cold, { start: "snap", memory: "1769" })!;
  assert.ok(more / less < 1.1, "more memory is done sooner, so it costs about the same");
});

test("LIMIT doesn’t make BigQuery read less, and a filter only does on a table split by day", () => {
  const cost = (table: string, filter: string) => billOf(problem("scan"), { cols: "all", table, filter, cap: "none" })!;
  assert.equal(cost("day", "limit"), cost("flat", "none"));
  assert.equal(cost("flat", "date"), cost("flat", "none"));
  assert.ok(cost("day", "date") < cost("flat", "none") / 100);
});
