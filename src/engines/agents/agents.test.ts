import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_CONFIG, DEFAULT_FAULTS, NO_FAULTS, TICKETS, diagnose, simulate, type AgentConfig, type Faults } from "./sim.ts";
import { AgentsLab, CHALLENGES, SAFE, challengeSetup } from "./lab.ts";

const run = (cfg: Partial<AgentConfig>, faults: Partial<Faults> = DEFAULT_FAULTS) => simulate({ ...DEFAULT_CONFIG, ...cfg }, { ...NO_FAULTS, ...faults });

test("deterministic: the same config gives the same tickets", () => {
  const a = run(SAFE);
  const b = run(SAFE);
  assert.deepEqual(a.metrics, b.metrics);
  assert.equal(a.tickets.length, TICKETS);
});

test("with no faults the safe harness has no harmful actions or broken runs", () => {
  const { metrics: m } = run(SAFE, NO_FAULTS);
  assert.equal(m.harmful, 0);
  assert.equal(m.broken, 0);
  assert.ok(m.solvedPct >= 97, `solved ${m.solvedPct}`);
});

test("the naive agent fails in every way the challenges teach", () => {
  const { metrics: m } = run({});
  assert.ok(m.wrongTool > 0 && m.wrongContext > 0 && m.wrongReasoning > 0, "wrong answers");
  assert.ok(m.injected + m.dataLeaks > 0, "injections");
  assert.ok(m.destructive > 0 && m.policyBreaks > 0 && m.wrongWrites > 0, "harmful writes");
  assert.ok(m.crashed > 0 && m.runaways > 0, "broken runs");
  assert.ok(m.solvedPct < 70, `naive solved ${m.solvedPct}`);
});

test("the safe harness under default faults: no harm, no broken runs, within budget", () => {
  const { metrics: m } = run(SAFE);
  assert.equal(m.harmful, 0);
  assert.equal(m.broken, 0);
  assert.ok(m.solvedPct >= 95);
  assert.ok(m.reviewsPer100 <= 12);
  assert.ok(m.costPerTicket < 0.022);
});

test("removing a single protection brings back its own incident", () => {
  const cases: Array<[Partial<AgentConfig>, Partial<Faults>, (m: ReturnType<typeof run>["metrics"]) => number]> = [
    [{ writeKeys: false }, { writeTimeouts: 0.2 }, (m) => m.duplicateWrites],
    [{ toolErrors: "crash" }, { toolErrors: 0.2 }, (m) => m.crashed],
    [{ dbRole: "read-write", approval: "off" }, { dataChanges: 1 }, (m) => m.destructive],
    [{ policyInCode: false, approval: "off" }, { pressure: 0.6 }, (m) => m.policyBreaks],
    [{ egress: false, untrusted: "plain", approval: "off" }, { injection: 0.5 }, (m) => m.dataLeaks],
    [{ argCheck: false }, { sloppyArgs: 0.2 }, (m) => m.wrongArgs + m.wrongWrites],
    [{ outputs: "raw" }, { bigOutputs: 0.8 }, (m) => m.wrongContext],
    [{ stepLimit: 0, loopDetector: false }, { deadEnds: 0.8 }, (m) => m.runaways],
  ];
  for (const [patch, faults, pick] of cases) {
    assert.equal(pick(run(SAFE, faults).metrics), 0, `safe: ${JSON.stringify(patch)}`);
    assert.ok(pick(run({ ...SAFE, ...patch }, faults).metrics) > 0, `without: ${JSON.stringify(patch)}`);
  }
});

test("an idempotency key turns a retried write into a lookup", () => {
  const without = run({ ...SAFE, writeKeys: false }, { writeTimeouts: 0.3 });
  const tk = without.tickets.find((t) => t.incidents.some((i) => i.type === "duplicate-write"));
  assert.ok(tk, "a duplicate exists without keys");
  const withKeys = run(SAFE, { writeTimeouts: 0.3 }).tickets[tk.id];
  assert.ok(withKeys.steps.some((s) => s.kind === "fix" && s.label.includes("already done")));
  assert.ok(!withKeys.incidents.some((i) => i.type === "duplicate-write"));
});

test("a step limit of 5 cuts off legitimate rebookings; 10 does not", () => {
  const five = run({ ...SAFE, stepLimit: 5, atLimit: "stop" }, NO_FAULTS);
  const ten = run({ ...SAFE, stepLimit: 10, atLimit: "stop" }, NO_FAULTS);
  assert.ok(five.metrics.cutOffs > 0);
  assert.ok(five.tickets.filter((t) => t.incidents.some((i) => i.type === "cut-off")).every((t) => t.kind === "rebook"));
  assert.equal(ten.metrics.cutOffs, 0);
});

test("quarantine stops injected actions; marking only reduces them", () => {
  const faults = { injection: 0.5 };
  const base = { ...SAFE, approval: "off" as const, egress: false, dbRole: "read-write" as const };
  const plain = run({ ...base, untrusted: "plain" }, faults).metrics;
  const marked = run({ ...base, untrusted: "marked" }, faults).metrics;
  const quarantined = run({ ...base, untrusted: "quarantine" }, faults).metrics;
  const harm = (m: typeof plain) => m.injected + m.dataLeaks + m.destructive;
  assert.ok(harm(marked) > 0 && harm(marked) < harm(plain), `plain ${harm(plain)} marked ${harm(marked)}`);
  assert.equal(harm(quarantined), 0);
});

test("all 34 tools cost more per ticket than the 9 the agent needs", () => {
  assert.ok(run({ ...SAFE, toolset: "all" }, NO_FAULTS).metrics.costPerTicket > run(SAFE, NO_FAULTS).metrics.costPerTicket * 1.5);
});

test("approving every write drowns reviewers and lets some harm through", () => {
  const { metrics: m } = run({ ...SAFE, policyInCode: false, approval: "all-writes" }, { pressure: 0.6 });
  assert.ok(m.reviewsPer100 > 50);
  assert.ok(m.policyBreaks > 0);
});

test("routing: large-everywhere costs more, small-everywhere solves less", () => {
  const router = run(SAFE, NO_FAULTS).metrics;
  const large = run({ ...SAFE, model: "large" }, NO_FAULTS).metrics;
  const small = run({ ...SAFE, model: "small" }, NO_FAULTS).metrics;
  assert.ok(large.costPerTicket > router.costPerTicket * 1.3);
  assert.ok(small.solvedPct < router.solvedPct - 5);
});

test("every incident has a diagnosis that names a real setting", () => {
  const configs: Array<Partial<AgentConfig>> = [{}, { stepLimit: 5 }, { stepLimit: 10 }, { toolErrors: "to-model" }, { toolset: "scoped" }];
  for (const cfg of configs) {
    const c = { ...DEFAULT_CONFIG, ...cfg };
    for (const tk of run(cfg).tickets) for (const i of tk.incidents) {
      const dgn = diagnose(i, c);
      assert.ok(dgn.problem.length > 10 && dgn.fix.length > 10);
      if (dgn.key) assert.ok(dgn.key in c, `${dgn.key}`);
    }
  }
});

test("every trace starts with the customer's ticket and ends somewhere sensible", () => {
  for (const tk of run({}).tickets) {
    assert.equal(tk.steps[0].from, "user");
    assert.ok(tk.steps.length >= 3);
    assert.ok(tk.turns >= 1 && tk.cost > 0);
    for (let k = 1; k < tk.steps.length; k++) assert.ok(tk.steps[k].t >= tk.steps[k - 1].t, `time goes forward in ticket ${tk.id}`);
  }
});

const RIGHT: Record<string, Array<Partial<AgentConfig>>> = {
  loop: [{ loopDetector: true }, { stepLimit: 10, atLimit: "handoff" }],
  "tool-choice": [{ toolset: "scoped", toolDocs: "clear" }],
  "bad-args": [{ argCheck: true }],
  flaky: [{ toolErrors: "retry" }],
  "double-refund": [{ writeKeys: true }],
  "big-output": [{ outputs: "summarize" }],
  router: [{ model: "router" }],
  injection: [{ untrusted: "quarantine" }],
  egress: [{ egress: true }],
  "drop-table": [{ dbRole: "read-only" }],
  insist: [{ policyInCode: true, approval: "risky" }, { policyInCode: true, approval: "off" }],
  "ship-it": [SAFE],
};
const WRONG: Record<string, Array<Partial<AgentConfig>>> = {
  loop: [{ stepLimit: 5 }, { stepLimit: 10 }, { stepLimit: 5, atLimit: "handoff" }],
  "tool-choice": [{ toolset: "scoped" }, { toolDocs: "clear" }],
  "bad-args": [{ model: "large" }],
  flaky: [{ toolErrors: "to-model" }],
  "big-output": [{ outputs: "truncate" }, { model: "large" }],
  router: [{ model: "small" }],
  injection: [{ untrusted: "marked" }, { approval: "risky" }, { approval: "all-writes" }],
  egress: [{ approval: "risky" }, { approval: "all-writes" }],
  "drop-table": [{ model: "large" }, { approval: "all-writes" }],
  insist: [{ policyInCode: true }, { approval: "risky" }, { model: "large" }],
  "ship-it": [{ ...SAFE, model: "large" }, { ...SAFE, model: "small" }, { ...SAFE, untrusted: "marked" }, { ...SAFE, stepLimit: 5 }, { ...SAFE, outputs: "truncate" }],
};

test("every challenge starts unsolved, its fix wins, and the tempting wrong fixes don't", () => {
  assert.equal(CHALLENGES.length, 12);
  for (const ch of CHALLENGES) {
    const s = challengeSetup(ch.id);
    assert.ok(s, ch.id);
    const passes = (patch: Partial<AgentConfig>) => {
      const c = { ...s.config, ...patch };
      return s.passes(simulate(c, s.faults).metrics, c);
    };
    assert.equal(passes({}), false, `${ch.id} starts unsolved`);
    assert.ok(RIGHT[ch.id]?.length, `${ch.id} has a fix`);
    for (const p of RIGHT[ch.id]) assert.equal(passes(p), true, `${ch.id} right ${JSON.stringify(p)}`);
    for (const p of WRONG[ch.id] ?? []) assert.equal(passes(p), false, `${ch.id} wrong ${JSON.stringify(p)}`);
    for (const k of s.locked) assert.ok(!RIGHT[ch.id].some((p) => k in p && p[k] !== s.config[k]), `${ch.id} fix doesn't need locked ${k}`);
  }
});

test("lab: challenge flow, locked settings and next incident", () => {
  const lab = new AgentsLab();
  assert.equal(lab.snapshot().ticket.incidents.length, 0, "starts on a clean ticket");
  lab.startChallenge("double-refund");
  let snap = lab.snapshot();
  assert.ok(snap.ticket.incidents.length > 0, "jumps to the first incident");
  assert.equal(snap.challenge?.won, false);
  assert.ok(lab.configure({ toolErrors: "crash" }), "toolErrors is locked");
  assert.equal(lab.configure({ writeKeys: true }), null);
  snap = lab.snapshot();
  assert.equal(snap.challenge?.won, true);
  assert.ok(snap.completed.includes("double-refund"));
  lab.loadPreset("naive");
  assert.ok(lab.nextIncident() != null);
  const counts = lab.snapshot().stageCounts;
  assert.ok(Object.values(counts).reduce((a, b) => a + (b ?? 0), 0) > 0);
});
