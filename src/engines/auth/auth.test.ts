import assert from "node:assert/strict";
import { test } from "node:test";
import { AuthLab, CHALLENGES, challengeSetup } from "./lab.ts";
import { DEFAULT_CONFIG, DEFAULT_FAULTS, NO_FAULTS, REQUESTS, SAFE, dayOfGuesses, diagnose, simulate, type AuthConfig, type AuthMetrics, type Faults } from "./sim.ts";

const run = (cfg: Partial<AuthConfig> = {}, faults: Partial<Faults> = {}) => simulate({ ...SAFE, ...cfg }, { ...NO_FAULTS, ...faults });

test("the same settings give the same day", () => {
  assert.deepEqual(run({}, DEFAULT_FAULTS), run({}, DEFAULT_FAULTS));
  assert.equal(run().requests.length, REQUESTS);
});

test("with every protection on, no attack works and nobody is turned away", () => {
  assert.equal(run().metrics.good, REQUESTS);
  const m = run({}, DEFAULT_FAULTS).metrics;
  assert.ok(m.attacks > 60 && m.worked === 0 && m.refused === 0 && m.checkMs <= 5, JSON.stringify(m));
});

test("the first version fails in every way the challenges teach", () => {
  const m = simulate(DEFAULT_CONFIG, DEFAULT_FAULTS).metrics;
  for (const k of ["takeovers", "takeoversPhished", "takeoversCode", "takeoversToken", "changes", "data", "secrets", "cracked", "stays", "refused"] as const) assert.ok(m[k] > 0, k);
});

test("without attacks, even the first version serves everybody", () => {
  assert.equal(simulate(DEFAULT_CONFIG, NO_FAULTS).metrics.good, REQUESTS);
});

test("weakening one protection brings back its own problem", () => {
  const cases: Array<[Partial<AuthConfig>, Partial<Faults>, (m: AuthMetrics) => number]> = [
    [{ hash: "fast" }, { tableLeak: 0.2 }, (m) => m.cracked],
    [{ hash: "salted" }, { tableLeak: 0.2 }, (m) => m.cracked],
    [{ factor: "none" }, { stolenPasswords: 0.2 }, (m) => m.takeovers],
    [{ factor: "sms" }, { phishing: 0.2 }, (m) => m.takeoversPhished],
    [{ factor: "app" }, { phishing: 0.2 }, (m) => m.takeoversPhished],
    [{ factor: "sms", attempts: "none" }, { stolenPasswords: 0.2 }, (m) => m.takeovers],
    [{ factor: "sms", attempts: "lockout" }, { stolenPasswords: 0.2 }, (m) => m.refused],
    [{ flow: "code" }, { stolenCodes: 0.2 }, (m) => m.takeoversCode],
    [{ flow: "secret" }, { stolenCodes: 0.2 }, (m) => m.takeoversCode],
    [{ redirect: "prefix" }, { stolenCodes: 0.2 }, (m) => m.takeoversCode],
    [{ store: "local" }, { badScript: 0.2 }, (m) => m.takeovers],
    [{ store: "memory" }, { badScript: 0.2 }, (m) => m.takeovers],
    [{ confirm: "code" }, { badScript: 0.2 }, (m) => m.changes],
    [{ csrf: "cors" }, { otherSite: 0.2 }, (m) => m.changes],
    [{ csrf: "lax" }, { otherSite: 0.2 }, (m) => m.changes],
    [{ verify: "header" }, { badTokens: 0.2 }, (m) => m.takeoversToken],
    [{ audience: false }, { badTokens: 0.2 }, (m) => m.takeoversToken],
    [{ keys: "cached" }, { keyChange: 0.7 }, (m) => m.refused],
    [{ keys: "ask" }, { checkDown: 0.5 }, (m) => m.refused],
    [{ revoke: "ask" }, { checkDown: 0.5 }, (m) => m.refused],
    [{ revoke: "none" }, { lostPhones: 0.2 }, (m) => m.stays],
    [{ revoke: "refresh", life: "hour" }, { lostPhones: 0.2 }, (m) => m.stays],
    [{ refresh: "once" }, { stolenRefresh: 0.2 }, (m) => m.stays],
    [{ refresh: "strict" }, { parallel: 0.2 }, (m) => m.refused],
    [{ owner: "uuid" }, { nosy: 0.2 }, (m) => m.data],
    [{ owner: "scope" }, { nosy: 0.2 }, (m) => m.data],
    [{ fields: false }, { nosy: 0.2 }, (m) => m.changes],
    [{ inside: "key" }, { insider: 0.2 }, (m) => m.data],
    [{ behalf: "same" }, { insider: 0.2 }, (m) => m.data],
    [{ webhook: "names" }, { badWebhooks: 0.2 }, (m) => m.secrets],
    [{ webhook: "resolve" }, { badWebhooks: 0.2 }, (m) => m.secrets],
  ];
  for (const [patch, faults, pick] of cases) {
    assert.equal(pick(run({}, faults).metrics), 0, `protected: ${JSON.stringify(patch)}`);
    assert.ok(pick(run(patch, faults).metrics) > 0, `without: ${JSON.stringify(patch)}`);
  }
});

test("a form on another site needs a cookie to abuse", () => {
  assert.equal(run({ store: "local", csrf: "none" }, { otherSite: 0.2 }).metrics.changes, 0);
  assert.ok(run({ store: "bff", csrf: "none" }, { otherSite: 0.2 }).metrics.changes > 0);
});

test("a salt costs the attacker a factor of 1,000, a slow hash millions", () => {
  assert.ok(Math.abs(dayOfGuesses("fast") - dayOfGuesses("salted") - 3) < 1e-9);
  assert.ok(dayOfGuesses("salted") - dayOfGuesses("slow") > 7);
});

test("every incident has a diagnosis in plain words, and its fix is a real setting", () => {
  const patches: Array<Partial<AuthConfig>> = [{}, { hash: "salted" }, { attempts: "ip" }, { attempts: "lockout" }, { factor: "sms" }, { factor: "app", attempts: "lockout" }, { flow: "implicit" }, { flow: "secret" }, { store: "memory" }, { store: "bff" }, { store: "bff", csrf: "cors", confirm: "code" }, { store: "bff", csrf: "lax" }, { verify: "decode" }, { keys: "cached" }, { keys: "ask", revoke: "ask" }, { revoke: "ask" }, { revoke: "refresh" }, { revoke: "refresh", life: "hour" }, { refresh: "once" }, { refresh: "strict" }, { owner: "uuid" }, { owner: "scope" }, { inside: "key", behalf: "same" }, { webhook: "names" }, { webhook: "resolve" }];
  for (const patch of patches) {
    const cfg = { ...DEFAULT_CONFIG, ...patch };
    for (const q of simulate(cfg, DEFAULT_FAULTS).requests) {
      assert.ok(q.text && q.steps.length > 1, `${q.kind} has a trace`);
      assert.ok(q.steps.every((s, i) => !i || s.t >= q.steps[i - 1].t), "in order");
      assert.ok(q.steps.every((s) => s.label.length <= 60), `short labels: ${q.steps.map((s) => s.label).join(" | ")}`);
      for (const i of q.incidents) {
        const d = diagnose(i, cfg);
        assert.ok(d.problem && d.fix && d.key, i.cause);
        assert.notDeepEqual(cfg[d.key], SAFE[d.key], `${i.cause}: ${d.key} is already at its best (${JSON.stringify(patch)})`);
      }
    }
  }
});

test("following the diagnosis from the first version ends in a day without a scratch", () => {
  const lab = new AuthLab();
  lab.startChallenge("ship-it");
  for (let n = 0; n < 40 && !lab.snapshot().challenge?.won; n++) {
    const s = lab.snapshot();
    if (!s.problems.length) break;
    lab.select(s.problems[0].examples[0]);
    const key = lab.snapshot().diagnosis?.key;
    assert.ok(key);
    assert.equal(lab.configure({ [key]: SAFE[key] }), null);
  }
  assert.ok(lab.snapshot().challenge?.won, JSON.stringify(lab.snapshot().metrics));
});

test("challenges start unsolved, and the safe settings solve them", () => {
  for (const { id } of CHALLENGES) {
    const c = challengeSetup(id);
    assert.ok(c);
    assert.ok(!c.passes(simulate(c.config, c.faults).metrics, c.config), `${id} starts unsolved`);
    const best = { ...SAFE, ...Object.fromEntries(c.locked.map((k) => [k, c.config[k]])) } as AuthConfig;
    assert.ok(c.passes(simulate(best, c.faults).metrics, best), `${id} can be solved`);
  }
});
