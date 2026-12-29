import assert from "node:assert/strict";
import { test } from "node:test";
import { checkSetups } from "../setups/testkit.ts";
import { evening } from "./act.ts";
import { budgetUsed } from "./kit.ts";
import { prodLab } from "./lab.ts";
import { firesAt, noticed } from "./watch.ts";

const { report } = prodLab;
checkSetups(prodLab);

const wrongOf = (id: string, cfg: Record<string, string>, type: string): number => report(id, cfg).cases.filter((x) => x?.type === type).length;

test("the burn rate limits are the ones from the SRE workbook: 2%, 5% and 10% of the budget", () => {
  const month = 30 * 24 * 60;
  for (const [rate, window, share] of [[14.4, 60, 0.02], [6, 360, 0.05], [1, 3 * 1440, 0.1]]) {
    assert.ok(Math.abs((rate * window) / month - share) < 1e-9);
    const e = 0.5;
    assert.ok(Math.abs(budgetUsed(e, firesAt(e, 1e9, rate * 0.001, window)!) - share) < 1e-9, "that much is gone when it fires");
  }
});

test("a full outage pages within a minute, 1.5% after nearly an hour, and less than that not by the fast rule", () => {
  const cfg = { rule: "burn", short: "yes", slow: "none" };
  assert.ok(noticed(cfg, { e: 1, min: 600 }).page! < 1);
  assert.equal(Math.round(noticed(cfg, { e: 0.015, min: 600 }).page!), 58);
  assert.equal(noticed(cfg, { e: 0.01, min: 600 }).page, null);
});

test("backoff alone doesn’t end a retry storm, a budget and a short queue do, even without help", () => {
  const last = (tries: string, queue: string, move = "none") => evening({ tries, queue, move }).at(-1)!.served;
  assert.ok(last("wait", "all") < 0.1);
  assert.ok(last("wait", "drop") < 0.95);
  assert.equal(evening({ tries: "budget", queue: "all", move: "none" })[108].served, 0, "a budget alone is too slow: old requests fill the queue");
  assert.ok(last("budget", "drop") > 0.999);
  const slow = evening({ tries: "three", queue: "all", move: "slow" });
  assert.ok(slow[130].served > 0.999 && slow.at(-1)!.served < 0.1, "letting them in slowly works once");
});

test("a restart helps when a server is stuck, and only then", () => {
  const r = report("rollback", { first: "restart", other: "menu", tell: "roles" });
  assert.ok(r.broken > 150 && r.broken < 240);
});

test("a canary that isn’t compared with the old version is wrong in both directions", () => {
  const cfg = { how: "canary", compare: "before", bake: "hour", back: "auto" };
  assert.ok(wrongOf("canary", cfg, "false") > 0 && wrongOf("canary", cfg, "hidden") > 0);
});
