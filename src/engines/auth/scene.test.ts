import assert from "node:assert/strict";
import { describe, it, test } from "node:test";
import type { Engine, Theme } from "../types.ts";
import { challengeSetup } from "./lab.ts";
import { PASSWORDS, PasswordScene } from "./password-scene.ts";
import { dayOfGuesses, simulate, type AuthConfig } from "./sim.ts";
import { StayScene, type Way } from "./stay-scene.ts";
import { AuthStoryScene, STORY_IDS } from "./story-scene.ts";
import { TokenScene, type TokenState } from "./token-scene.ts";

const THEME: Theme = { ink: "#1a1c20", muted: "#767b84", line: "#e2e0d8", lane: "#efede6", surface: "#ffffff", accent: "#3451d1", accent2: "#c2410c", accentSoft: "#e9edfb", warn: "#c2410c", bad: "#b42318", ok: "#15803d" };

function inBounds(svg: string): void {
  assert.doesNotMatch(svg, /NaN|Infinity|undefined/);
  for (const [, name, raw] of svg.matchAll(/\b(x|x1|x2|cx|y|y1|y2|cy|width|height)="(-?[\d.]+)"/g)) {
    const max = name.startsWith("y") || name === "cy" || name === "height" ? 420 : 720;
    assert.ok(Number(raw) >= 0 && Number(raw) <= max, `${name}=${raw}`);
  }
}
function plays<S>(make: (o?: { reducedMotion: boolean }) => Engine<S>, state: Partial<S>): void {
  const e = make();
  e.setState(state);
  for (let i = 0; i < 260; i++) {
    e.update(0.1);
    if (i % 4 === 0) inBounds(e.render(THEME));
  }
  const still = make({ reducedMotion: true });
  still.setState(state);
  const a = still.render(THEME);
  inBounds(a);
  // words such as "169.254.169.254/…" are meant to end this way
  assert.doesNotMatch(a, /[^\s(>/]…<\/text>/, "nothing cut off");
  still.update(1);
  assert.equal(still.render(THEME), a, "stands still");
  assert.ok(still.describe().length > 20);
}

describe("auth-story scene", () => {
  for (const story of STORY_IDS) it(story, () => plays((o) => new AuthStoryScene(o), { story }));
});

describe("auth-password scene", () => {
  for (const hash of ["fast", "salted", "slow"] as const) it(hash, () => plays((o) => new PasswordScene(o), { hash }));
  it("a better hash saves more passwords, and never the common one", () => {
    const found = (["fast", "salted", "slow"] as const).map((h) => PASSWORDS.filter((p) => p.need < dayOfGuesses(h)).length);
    assert.deepEqual(found, [4, 3, 1]);
  });
});

describe("auth-token scene", () => {
  for (const token of ["good", "changed", "alg", "partner"] as const) for (const checks of ["none", "trusting", "full"] as const) it(`${token}, ${checks}`, () => plays((o) => new TokenScene(o), { token, checks }));
  it("only full checks are right about every token", () => {
    const right = (checks: TokenState["checks"]) => (["good", "changed", "alg", "partner"] as const).map((token) => {
      const e = new TokenScene();
      e.setState({ token, checks });
      return e.metrics().right;
    });
    assert.deepEqual([right("none"), right("trusting"), right("full")], [[true, false, false, false], [true, true, false, false], [true, true, true, true]]);
  });
});

describe("auth-stay scene", () => {
  const all: Way[] = ["screen", "day", "short", "list", "ask"];
  for (let n = 1; n <= all.length; n++) it(`${n} rows`, () => plays((o) => new StayScene(o), { ways: all.slice(0, n) }));
});

test("the notes on the guided challenges quote the lab correctly", () => {
  const m = (id: string, patch: Partial<AuthConfig>) => {
    const c = challengeSetup(id)!;
    return simulate({ ...c.config, ...patch }, c.faults).metrics;
  };
  assert.equal(m("stolen-passwords", { attempts: "lockout" }).refused, 33);
  assert.deepEqual([m("leaked-table", { hash: "salted" }).cracked, m("leaked-table", {}).leaked], [38, 55]);
  assert.equal(m("other-site", { csrf: "lax" }).changes, 14);
  assert.equal(m("logged-out", { revoke: "ask" }).refused, 7);
  assert.equal(m("stolen-refresh", { refresh: "strict" }).refused, 39);
  assert.deepEqual([m("other-account", { owner: "uuid" }).data, m("other-account", {}).data], [14, 30]);
});
