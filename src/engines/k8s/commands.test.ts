import { test } from "node:test";
import assert from "node:assert/strict";
import { K8sCluster } from "./cluster.ts";
import { runCommand } from "./commands.ts";

const settled = () => {
  const c = new K8sCluster();
  for (let i = 0; i < 160; i++) c.update(0.05);
  return c;
};
const deploy = (c: K8sCluster, name = "web") => c.snapshot().deployments.find((d) => d.name === name);

test("read commands pass through to kubectl", () => {
  const c = settled();
  const r = runCommand(c, "kubectl get pods");
  assert.equal(r.changed, false);
  assert.match(r.output, /^NAME\s+READY\s+STATUS/);
  assert.match(runCommand(c, "get nodes").output, /node-1/);
});

test("scale, set image and rollout undo", () => {
  const c = settled();
  assert.deepEqual(runCommand(c, "kubectl scale deployment/web --replicas=5"), { output: "deployment.apps/web scaled", changed: true });
  assert.equal(deploy(c)?.replicas, 5);
  assert.equal(runCommand(c, "scale deploy web --replicas 4").changed, true);
  assert.equal(deploy(c)?.replicas, 4);
  assert.equal(runCommand(c, "set image deployment/web web=web:1.1").output, "deployment.apps/web image updated");
  assert.equal(deploy(c)?.image, "web:1.1");
  assert.equal(runCommand(c, "rollout undo deployment/web").changed, true);
  assert.equal(deploy(c)?.image, "web:1.0");
});

test("delete a pod: the ReplicaSet replaces it", () => {
  const c = settled();
  const pod = c.snapshot().nodes.flatMap((n) => n.pods)[0];
  assert.ok(pod);
  assert.equal(runCommand(c, `delete pod ${pod.name}`).output, `pod "${pod.name}" deleted`);
  for (let i = 0; i < 160; i++) c.update(0.05);
  assert.equal(deploy(c)?.readyReplicas, 3);
});

test("cordon, autoscale, expose, create, pdb", () => {
  const c = settled();
  assert.equal(runCommand(c, "cordon node-1").output, "node/node-1 cordoned");
  assert.equal(c.snapshot().nodes[0].cordoned, true);
  assert.equal(runCommand(c, "uncordon node/node-1").changed, true);
  assert.equal(runCommand(c, "autoscale deployment web --min=2 --max=6 --cpu-percent=70").changed, true);
  assert.equal(c.snapshot().hpas.length, 1);
  assert.equal(runCommand(c, "create deployment api --image=api:1.0 --replicas=2").output, "deployment.apps/api created");
  assert.equal(runCommand(c, "expose deployment api --port=80 --type=LoadBalancer").output, "service/api exposed");
  assert.ok(c.snapshot().services.some((s) => s.name === "api" && s.type === "LoadBalancer"));
  assert.equal(runCommand(c, "create pdb web-pdb --selector=app=web --min-available=2").changed, true);
  assert.equal(c.snapshot().pdbs[0]?.minAvailable, 2);
});

test("bad input gets a helpful error and changes nothing", () => {
  const c = settled();
  const before = c.structureKey();
  for (const cmd of ["scale deployment/web", "scale deployment/nope --replicas=2", "set image deployment/web", "delete widget x", "apply -f x.yaml"]) {
    const r = runCommand(c, cmd);
    assert.equal(r.changed, false, cmd);
    assert.match(r.output, /^error: /, cmd);
  }
  assert.equal(c.structureKey(), before);
  assert.match(runCommand(c, "help").output, /scale deployment/);
});

test("set selector repoints a service and get endpoints shows it", () => {
  const c = settled();
  assert.equal(runCommand(c, "set selector svc/web app=nope").changed, true);
  assert.match(runCommand(c, "get endpoints web").output, /web\s+<none>/);
  assert.equal(runCommand(c, "kubectl set selector service web app=web").output, "service/web selector updated");
  assert.match(runCommand(c, "get ep web").output, /:80/);
  assert.match(runCommand(c, "describe svc web").output, /Selector:\s+app=web/);
  assert.match(runCommand(c, "set selector svc/web web").output, /^error: usage/);
});
