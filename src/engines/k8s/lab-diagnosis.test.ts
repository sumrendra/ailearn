import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { CHALLENGES, K8sCluster } from "./cluster.ts";
import { applyK8sOp, diagnoseK8s } from "./lab-diagnosis.ts";

function makeRandom(seed = 42): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function run(k: K8sCluster, seconds: number): void {
  for (let i = 0, n = Math.round(seconds / 0.1); i < n; i++) k.update(0.1);
}

/** Press the diagnosis box's button (or the control it lights up) every 2 s, like a player would. */
function followDiagnosis(id: string, seed: number): { won: boolean; trail: string[] } {
  const k = new K8sCluster({ random: makeRandom(seed) });
  k.startChallenge(id);
  const trail: string[] = [];
  for (let s = 0; s < 90; s += 2) {
    const snap = k.snapshot();
    if (snap.challenge?.won) return { won: true, trail };
    const d = diagnoseK8s(snap);
    if (d.fix) {
      trail.push(`${snap.t.toFixed(0)}s ${d.title} -> ${d.fix.label}`);
      const err = applyK8sOp(k, d.fix.op);
      assert.equal(err, null, `${id}: "${d.fix.label}" failed: ${err}`);
    }
    run(k, 2);
  }
  return { won: Boolean(k.snapshot().challenge?.won), trail };
}

describe("Kubernetes lab diagnosis", () => {
  for (const c of CHALLENGES) {
    it(`following the diagnosis wins "${c.title}"`, () => {
      for (const seed of [1, 2, 3]) {
        const r = followDiagnosis(c.id, seed);
        assert.ok(r.won, `${c.id} seed ${seed}:\n${r.trail.join("\n")}`);
      }
    });
  }

  it("calls the starter cluster healthy", () => {
    const k = new K8sCluster({ random: makeRandom(4) });
    run(k, 10);
    const d = diagnoseK8s(k.snapshot());
    assert.equal(d.level, "ok", d.title);
  });

  it("names a missing image and offers the rollback", () => {
    const k = new K8sCluster({ random: makeRandom(5) });
    run(k, 10);
    k.setImage("web", "web:1.0-typo");
    run(k, 6);
    const d = diagnoseK8s(k.snapshot());
    assert.match(d.why, /ImagePullBackOff/);
    assert.equal(d.fix?.focus, "rollback");
  });
});
