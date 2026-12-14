import { K8sCluster } from "../src/engines/k8s/cluster.ts";

function step(k8s, seconds, dt = 0.1) {
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) {
    k8s.update(dt);
  }
}

function dump(k8s, label) {
  const snap = k8s.snapshot();
  console.log(`\n=== t=${snap.t.toFixed(1)}s | ${label} ===`);
  console.log(k8s.describe());
  console.log("\n$ kubectl get pods -o wide");
  console.log(k8s.kubectl("get pods -o wide"));
  console.log("\n$ kubectl get deploy");
  console.log(k8s.kubectl("get deploy"));

  const evs = k8s.drainEvents();
  if (evs.length) {
    console.log("\nEvents:");
    for (const ev of evs) {
      console.log(`  [${ev.t.toFixed(1)}s] ${ev.level || "info"} ${ev.kind}/${ev.object} (${ev.reason}): ${ev.msg}`);
    }
  }
}

const k8s = new K8sCluster();
dump(k8s, "Initial starter cluster");

step(k8s, 7);
dump(k8s, "Starter steady state (3/3 Ready)");

k8s.setImage("web", "web:1.1");
step(k8s, 3);
dump(k8s, "Rolling out web:1.1 (mid-rollout)");

step(k8s, 23);
dump(k8s, "Rollout complete (web:1.1)");

k8s.killNode("node-1");
step(k8s, 4.5);
dump(k8s, "After killing node-1 (NotReady detected)");

step(k8s, 6);
dump(k8s, "Pods evicted from node-1 and rescheduled");

step(k8s, 7);
dump(k8s, "Cluster healed back to 3/3 Ready");
