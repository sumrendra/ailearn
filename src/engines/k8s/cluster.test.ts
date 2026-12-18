import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { CHALLENGES, IMAGES, K8sCluster, podTemplateHash, SCENARIOS, TIMING } from "./cluster.ts";

function makeRandom(seed = 42): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function run(cluster: K8sCluster, seconds: number, dt = 1 / 60): void {
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) {
    cluster.update(dt);
  }
}

describe("K8sCluster", () => {
  it("loads starter scenario and reaches 3/3 Ready within ~6.5s", () => {
    const k8s = new K8sCluster({ random: makeRandom(1) });
    const initial = k8s.snapshot();
    assert.equal(initial.nodes.length, 3);
    assert.deepEqual(
      initial.nodes.map(n => ({ name: n.name, size: n.size, cost: n.cost, status: n.status })),
      [
        { name: "node-1", size: "medium", cost: 80, status: "Ready" },
        { name: "node-2", size: "medium", cost: 80, status: "Ready" },
        { name: "node-3", size: "medium", cost: 80, status: "Ready" },
      ],
    );
    assert.equal(initial.totalCost, 240);
    assert.equal(initial.deployments.length, 1);
    assert.equal(initial.deployments[0].name, "web");
    assert.equal(initial.deployments[0].replicas, 3);
    assert.equal(initial.deployments[0].readyReplicas, 0);
    assert.equal(initial.unscheduledPods.length, 3);
    assert.deepEqual(initial.deployments[0].strategy, { maxSurge: 1, maxUnavailable: 0 });

    run(k8s, 7);
    const ready = k8s.snapshot();
    assert.equal(ready.deployments[0].readyReplicas, 3);
    assert.equal(ready.deployments[0].rolloutComplete, true);
    assert.equal(ready.unscheduledPods.length, 0);
    // Pods spread across all 3 nodes
    assert.deepEqual(
      ready.nodes.map(n => n.pods.length),
      [1, 1, 1],
    );
    assert.equal(ready.services[0].endpoints.length, 3);

    // Wait 5s window to clear startup failures and verify 100% traffic
    run(k8s, 5);
    const steady = k8s.snapshot();
    assert.equal(steady.services[0].successRate, 1);
    assert.equal(steady.services[0].p50Ms, 20);
  });

  it("exposes scenarios and challenges and loads empty and busy scenarios", () => {
    assert.deepEqual(
      SCENARIOS.map(s => s.id),
      ["starter", "empty", "busy"],
    );
    assert.deepEqual(
      CHALLENGES.map(c => c.id),
      ["zero-downtime", "node-failure", "bad-deploy", "fit-it", "spike", "drain-safely", "no-endpoints", "oom-kills", "graceful-shutdown", "slow-start"],
    );
    assert.ok(IMAGES["web:1.0"] && IMAGES["web:2.0-bad"] && IMAGES["web:1.2-leak"] && IMAGES["web:1.0-typo"]);

    const k8s = new K8sCluster({ random: makeRandom(2) });
    k8s.load("empty");
    let snap = k8s.snapshot();
    assert.equal(snap.nodes.length, 3);
    assert.equal(snap.deployments.length, 0);
    assert.equal(snap.services.length, 0);

    k8s.load("busy");
    run(k8s, 7);
    snap = k8s.snapshot();
    assert.equal(snap.nodes.length, 3);
    assert.equal(snap.deployments.length, 3);
    assert.equal(snap.unscheduledPods.length, 0);
    for (const d of snap.deployments) {
      assert.equal(d.readyReplicas, d.replicas);
    }
  });

  it("self-heals when deletePod removes a pod", () => {
    const k8s = new K8sCluster({ random: makeRandom(3) });
    run(k8s, 7);
    const victim = k8s.snapshot().nodes[0].pods[0].name;
    k8s.drainEvents();

    assert.equal(k8s.deletePod(victim), null);
    // Replacement created immediately by ReplicaSet controller on next update
    run(k8s, 0.1);
    const mid = k8s.snapshot();
    const allPods = [...mid.nodes.flatMap(n => n.pods), ...mid.unscheduledPods];
    assert.ok(allPods.some(p => p.name === victim && p.terminating));
    assert.ok(allPods.some(p => p.name !== victim && !p.terminating && p.deployment === "web"));

    // Replacement finishes starting & probing (cached image on node -> 4.5s)
    run(k8s, 6);
    const after = k8s.snapshot();
    assert.equal(after.deployments[0].readyReplicas, 3);
    const afterPods = after.nodes.flatMap(n => n.pods);
    assert.equal(afterPods.some(p => p.name === victim), false);
    const evs = k8s.drainEvents();
    assert.ok(evs.some(e => e.reason === "Killing" && e.object === victim));
    assert.ok(evs.some(e => e.reason === "SuccessfulCreate"));
  });

  it("marks excess pods Pending with FailedScheduling and schedules when a node is added", () => {
    const k8s = new K8sCluster({ random: makeRandom(4) });
    run(k8s, 7);
    // 3 medium nodes = 12,000m CPU; web requests 250m -> fits 48 pods. Scale to 50 -> 2 Pending!
    assert.equal(k8s.scale("web", 50), null);
    k8s.drainEvents();
    run(k8s, 1);

    const pendingSnap = k8s.snapshot();
    assert.equal(pendingSnap.unscheduledPods.length, 2);
    for (const p of pendingSnap.unscheduledPods) {
      assert.equal(p.status, "Pending");
      assert.equal(p.reason, "0/3 nodes are available: 3 Insufficient cpu.");
    }
    assert.ok(k8s.drainEvents().some(e => e.reason === "FailedScheduling" && e.level === "warn"));

    assert.equal(k8s.addNode("small"), null);
    run(k8s, 7);
    const afterAdd = k8s.snapshot();
    assert.equal(afterAdd.unscheduledPods.length, 0);
    assert.equal(afterAdd.deployments[0].readyReplicas, 50);
  });

  it("enforces maxSurge and maxUnavailable at every tick during rolling updates", () => {
    // Test default strategy (maxSurge=1, maxUnavailable=0)
    const k1 = new K8sCluster({ random: makeRandom(5) });
    run(k1, 7);
    assert.equal(k1.setImage("web", "web:1.1"), null);

    for (let i = 0; i < 300; i++) {
      k1.update(0.1);
      const snap = k1.snapshot();
      const d = snap.deployments[0];
      const totalPods = snap.nodes.reduce((a, n) => a + n.pods.filter(p => !p.terminating).length, 0) + snap.unscheduledPods.length; // terminating pods do not count towards maxSurge, as in Kubernetes
      assert.ok(totalPods <= d.replicas + d.strategy.maxSurge, `totalPods ${totalPods} exceeded R+S`);
      assert.ok(d.readyReplicas >= d.replicas - d.strategy.maxUnavailable, `ready ${d.readyReplicas} < R-U`);
      if (d.rolloutComplete) break;
    }
    assert.equal(k1.snapshot().deployments[0].rolloutComplete, true);
    assert.equal(k1.snapshot().deployments[0].image, "web:1.1");

    // Test custom strategy (maxSurge=0, maxUnavailable=1)
    const k2 = new K8sCluster({ random: makeRandom(6) });
    run(k2, 7);
    assert.equal(k2.setStrategy("web", { maxSurge: 0, maxUnavailable: 1 }), null);
    assert.equal(k2.setImage("web", "web:1.1"), null);

    for (let i = 0; i < 300; i++) {
      k2.update(0.1);
      const snap = k2.snapshot();
      const d = snap.deployments[0];
      const totalPods = snap.nodes.reduce((a, n) => a + n.pods.filter(p => !p.terminating).length, 0) + snap.unscheduledPods.length; // terminating pods do not count towards maxSurge, as in Kubernetes
      assert.ok(totalPods <= d.replicas + d.strategy.maxSurge, `totalPods ${totalPods} exceeded R+S`);
      assert.ok(d.readyReplicas >= d.replicas - d.strategy.maxUnavailable, `ready ${d.readyReplicas} < R-U`);
      if (d.rolloutComplete) break;
    }
    assert.equal(k2.snapshot().deployments[0].rolloutComplete, true);
  });

  it("causes failed requests during rollout with readinessProbe off, zero failures with probe on", () => {
    // Probe OFF
    const noProbe = new K8sCluster({ random: makeRandom(7) });
    assert.equal(noProbe.setProbe("web", false), null);
    run(noProbe, 12);
    const beforeNoProbeFail = noProbe.snapshot().services[0].failed;
    assert.equal(noProbe.setImage("web", "web:1.1"), null);
    run(noProbe, 25);
    const afterNoProbe = noProbe.snapshot();
    assert.ok(afterNoProbe.services[0].failed > beforeNoProbeFail, "expected failed requests when probe is off");

    // Probe ON
    const withProbe = new K8sCluster({ random: makeRandom(7) });
    run(withProbe, 12);
    const beforeWithProbeFail = withProbe.snapshot().services[0].failed;
    assert.equal(withProbe.setImage("web", "web:1.1"), null);
    run(withProbe, 25);
    const afterWithProbe = withProbe.snapshot();
    assert.equal(afterWithProbe.services[0].failed, beforeWithProbeFail, "expected 0 failed requests with probe on");
    assert.equal(afterWithProbe.services[0].successRate, 1);
  });

  it("handles bad image CrashLoopBackOff with growing backoff, rollout stall, and rollback recovery", () => {
    const k8s = new K8sCluster({ random: makeRandom(8) });
    run(k8s, 12);
    k8s.drainEvents();

    assert.equal(k8s.setImage("web", "web:2.0-bad"), null);

    let sawError = false;
    const backoffEvents: string[] = [];
    for (let i = 0; i < 200; i++) {
      k8s.update(0.1);
      const snap = k8s.snapshot();
      const badPods = [...snap.nodes.flatMap(n => n.pods), ...snap.unscheduledPods].filter(
        p => p.image === "web:2.0-bad",
      );
      if (badPods.some(p => p.status === "Error")) sawError = true;
      for (const ev of k8s.drainEvents()) {
        if (ev.reason === "BackOff" && ev.msg.includes("Back-off restarting")) {
          backoffEvents.push(ev.msg);
        }
      }
    }

    assert.equal(sawError, true);
    assert.ok(backoffEvents.some(m => m.includes("(2s)")));
    assert.ok(backoffEvents.some(m => m.includes("(4s)")));
    assert.ok(backoffEvents.some(m => m.includes("(8s)")));

    // Rollout must stall while keeping all 3 old web:1.0 pods Ready
    const stalled = k8s.snapshot();
    assert.equal(stalled.deployments[0].rolloutComplete, false);
    assert.equal(stalled.deployments[0].readyReplicas, 3);
    assert.equal(stalled.services[0].successRate, 1);

    // Rollback recovers cleanly
    assert.equal(k8s.rollback("web"), null);
    run(k8s, 5);
    const recovered = k8s.snapshot();
    assert.equal(recovered.deployments[0].image, "web:1.0");
    assert.equal(recovered.deployments[0].rolloutComplete, true);
    assert.equal(recovered.deployments[0].readyReplicas, 3);
  });

  it("triggers OOMKilled with memory limit and node eviction without a limit on leak image", () => {
    const withLimit = new K8sCluster({ random: makeRandom(9) });
    withLimit.load("empty");
    assert.equal(
      withLimit.createDeployment({
        name: "leaky",
        image: "web:1.2-leak",
        replicas: 1,
        requests: { cpu: 250, memory: 256 },
        limits: { cpu: 500, memory: 512 },
        readinessProbe: true,
      }),
      null,
    );
    withLimit.drainEvents();

    let sawOom = false;
    let sawCrashLoop = false;
    for (let i = 0; i < 300; i++) {
      withLimit.update(0.1);
      const snap = withLimit.snapshot();
      const pod = snap.nodes.flatMap(n => n.pods)[0];
      if (pod?.status === "OOMKilled") sawOom = true;
      if (pod?.status === "CrashLoopBackOff") sawCrashLoop = true;
    }
    assert.equal(sawOom, true);
    assert.equal(sawCrashLoop, true);
    assert.ok(withLimit.drainEvents().some(e => e.reason === "OOMKilling"));

    // Without memory limit -> grows until node memory exhausted and evicts pod
    const noLimit = new K8sCluster({ random: makeRandom(9) });
    noLimit.load("empty");
    // Swap to 1 small node (4096Mi) so 120Mi + 40Mi/s hits 4096Mi around ~99s after start
    noLimit.removeNode("node-2");
    noLimit.removeNode("node-3");
    noLimit.removeNode("node-1");
    noLimit.addNode("small");
    assert.equal(
      noLimit.createDeployment({
        name: "leaky-nolim",
        image: "web:1.2-leak",
        replicas: 1,
        requests: { cpu: 250, memory: 256 },
        limits: null,
        readinessProbe: true,
      }),
      null,
    );
    noLimit.drainEvents();
    run(noLimit, 110, 0.1);
    assert.ok(noLimit.drainEvents().some(e => e.reason === "Evicted" && e.msg.includes("low on resource: memory")));
  });

  it("transitions missing image tags through ErrImagePull to ImagePullBackOff and never starts", () => {
    const k8s = new K8sCluster({ random: makeRandom(10) });
    k8s.load("empty");
    assert.equal(
      k8s.createDeployment({
        name: "typo",
        image: "web:1.0-typo",
        replicas: 1,
      }),
      null,
    );

    let sawErr = false;
    let sawBackOff = false;
    for (let i = 0; i < 100; i++) {
      k8s.update(0.1);
      const pod = k8s.snapshot().nodes.flatMap(n => n.pods)[0];
      if (pod?.status === "ErrImagePull") sawErr = true;
      if (pod?.status === "ImagePullBackOff") sawBackOff = true;
      assert.notEqual(pod?.phase, "Running");
      assert.equal(pod?.ready ?? false, false);
    }
    assert.equal(sawErr, true);
    assert.equal(sawBackOff, true);
  });

  it("handles killNode -> NotReady -> pod eviction -> reschedule, and restartNode", () => {
    const k8s = new K8sCluster({ random: makeRandom(11) });
    run(k8s, 7);
    const podOnNode1 = k8s.snapshot().nodes[0].pods[0].name;
    k8s.drainEvents();

    assert.equal(k8s.killNode("node-1"), null);
    // Before 4s: still Ready
    run(k8s, TIMING.nodeMonitorGraceS - 0.5);
    assert.equal(k8s.snapshot().nodes[0].status, "Ready");

    // After 4s: NotReady
    run(k8s, 0.6);
    assert.equal(k8s.snapshot().nodes[0].status, "NotReady");
    assert.ok(k8s.drainEvents().some(e => e.reason === "NodeNotReady" && e.object === "node-1"));

    // After +5s: pod evicted & replaced elsewhere
    run(k8s, TIMING.podEvictionTimeoutS + 0.5);
    const mid = k8s.snapshot();
    assert.equal(mid.nodes[0].pods.length, 0);
    assert.equal(
      mid.nodes.flatMap(n => n.pods).some(p => p.name === podOnNode1),
      false,
    );

    // Replacement becomes Ready on node-2 or node-3
    run(k8s, 7);
    const finalSnap = k8s.snapshot();
    assert.equal(finalSnap.deployments[0].readyReplicas, 3);

    // Restart node-1 brings it back Ready
    assert.equal(k8s.restartNode("node-1"), null);
    assert.equal(k8s.snapshot().nodes[0].status, "Ready");
  });

  it("respects PodDisruptionBudgets during drain and drains before removeNode", () => {
    const k8s = new K8sCluster({ random: makeRandom(12) });
    run(k8s, 7);
    // Create PDB requiring minAvailable: 3 when 3 pods are Ready -> disruptionsAllowed = 0
    assert.equal(k8s.createPdb({ selector: "web", minAvailable: 3 }), null);
    k8s.drainEvents();

    assert.equal(k8s.drain("node-1"), null);
    run(k8s, 1);
    assert.equal(k8s.snapshot().nodes[0].cordoned, true);
    assert.equal(k8s.snapshot().nodes[0].pods.length, 1);
    assert.ok(
      k8s
        .drainEvents()
        .some(e => e.msg === "Cannot evict pod as it would violate the pod's disruption budget."),
    );

    // Scale to 4 -> 4th pod lands on node-2/node-3 -> disruptionsAllowed becomes 1 -> drain completes & replacement starts!
    assert.equal(k8s.scale("web", 4), null);
    run(k8s, 10);
    const afterScale = k8s.snapshot();
    assert.equal(afterScale.nodes[0].pods.length, 0);
    assert.equal(afterScale.nodes[0].draining, false);
    assert.equal(afterScale.deployments[0].readyReplicas, 4);

    // removeNode drains first then removes node
    assert.equal(k8s.deletePdb("web"), null);
    assert.equal(k8s.removeNode("node-2"), null);
    // While terminating (preStop sleep 2 s, then 2 s to shut down), node-2 is still draining
    run(k8s, 0.5);
    assert.ok(k8s.snapshot().nodes.some(n => n.name === "node-2" && n.draining));
    run(k8s, 4.5);
    assert.equal(k8s.snapshot().nodes.some(n => n.name === "node-2"), false);
  });

  it("scales HPA up under load and down after stabilization window", () => {
    const k8s = new K8sCluster({ random: makeRandom(13) });
    run(k8s, 7);
    assert.equal(k8s.createHpa({ deployment: "web", min: 2, max: 10, targetCpu: 70 }), null);
    // 180 rps across 3 pods = 60 rps/pod -> 620m demand capped at 500m limit -> 200% util -> scales up!
    assert.equal(k8s.setTraffic("web", 180), null);
    run(k8s, 15);
    const scaledUp = k8s.snapshot();
    assert.ok(scaledUp.deployments[0].replicas >= 6, `expected HPA scale up, got ${scaledUp.deployments[0].replicas}`);
    assert.ok(scaledUp.deployments[0].replicas <= 10);

    // Drop traffic to 10 rps -> should NOT scale down immediately (12s stabilization), then scales down after 12s
    const peakReplicas = scaledUp.deployments[0].replicas;
    assert.equal(k8s.setTraffic("web", 10), null);
    run(k8s, 6);
    assert.equal(k8s.snapshot().deployments[0].replicas, peakReplicas);

    run(k8s, 12);
    assert.ok(
      k8s.snapshot().deployments[0].replicas < peakReplicas,
      `expected HPA scale down after stabilization, still ${k8s.snapshot().deployments[0].replicas}`,
    );
  });

  it("provisions nodes via cluster autoscaler for Pending pods and respects maxNodes", () => {
    const k8s = new K8sCluster({ random: makeRandom(14) });
    k8s.load("empty");
    k8s.removeNode("node-2");
    k8s.removeNode("node-3");
    k8s.removeNode("node-1");
    k8s.addNode("small"); // 2000m CPU
    assert.equal(k8s.setAutoscaler({ enabled: true, maxNodes: 2, nodeSize: "small" }), null);
    assert.equal(
      k8s.createDeployment({
        name: "api",
        image: "api:1.0",
        replicas: 4,
        requests: { cpu: 1000, memory: 512 },
        limits: { cpu: 1500, memory: 1024 },
      }),
      null,
    );

    run(k8s, 1);
    assert.equal(k8s.snapshot().unscheduledPods.length, 2);
    assert.equal(k8s.snapshot().autoscaler.provisioning, true);

    run(k8s, TIMING.autoscalerProvisionS + 1);
    const afterScale = k8s.snapshot();
    assert.equal(afterScale.nodes.length, 2);
    assert.equal(afterScale.unscheduledPods.length, 0);

    // Scaling to 6 leaves 2 Pending without exceeding maxNodes=2
    assert.equal(k8s.scale("api", 6), null);
    run(k8s, TIMING.autoscalerProvisionS + 2);
    assert.equal(k8s.snapshot().nodes.length, 2);
    assert.equal(k8s.snapshot().unscheduledPods.length, 2);
  });

  it("formats kubectl tables with exact column headers and handles all commands", () => {
    const k8s = new K8sCluster({ random: makeRandom(15) });
    assert.equal(k8s.createHpa({ deployment: "web", min: 2, max: 6, targetCpu: 70 }), null);
    assert.equal(k8s.createPdb({ selector: "web", minAvailable: 2 }), null);
    run(k8s, 7);

    const podsHeader = k8s.kubectl("get pods").split("\n")[0].trim().split(/\s{2,}/);
    assert.deepEqual(podsHeader, ["NAME", "READY", "STATUS", "RESTARTS", "AGE"]);

    const podsWideHeader = k8s.kubectl("get pods -o wide").split("\n")[0].trim().split(/\s{2,}/);
    assert.deepEqual(podsWideHeader, [
      "NAME",
      "READY",
      "STATUS",
      "RESTARTS",
      "AGE",
      "IP",
      "NODE",
      "NOMINATED NODE",
      "READINESS GATES",
    ]);

    const nodesHeader = k8s.kubectl("get nodes").split("\n")[0].trim().split(/\s{2,}/);
    assert.deepEqual(nodesHeader, ["NAME", "STATUS", "ROLES", "AGE", "VERSION"]);

    const deployHeader = k8s.kubectl("get deploy").split("\n")[0].trim().split(/\s{2,}/);
    assert.deepEqual(deployHeader, ["NAME", "READY", "UP-TO-DATE", "AVAILABLE", "AGE"]);

    const rsHeader = k8s.kubectl("get rs").split("\n")[0].trim().split(/\s{2,}/);
    assert.deepEqual(rsHeader, ["NAME", "DESIRED", "CURRENT", "READY", "AGE"]);

    const svcHeader = k8s.kubectl("get svc").split("\n")[0].trim().split(/\s{2,}/);
    assert.deepEqual(svcHeader, ["NAME", "TYPE", "CLUSTER-IP", "EXTERNAL-IP", "PORT(S)", "AGE"]);

    const hpaHeader = k8s.kubectl("get hpa").split("\n")[0].trim().split(/\s{2,}/);
    assert.deepEqual(hpaHeader, ["NAME", "REFERENCE", "TARGETS", "MINPODS", "MAXPODS", "REPLICAS", "AGE"]);

    const pdbHeader = k8s.kubectl("get pdb").split("\n")[0].trim().split(/\s{2,}/);
    assert.deepEqual(pdbHeader, [
      "NAME",
      "MIN AVAILABLE",
      "MAX UNAVAILABLE",
      "ALLOWED DISRUPTIONS",
      "AGE",
    ]);

    const eventsHeader = k8s.kubectl("get events").split("\n")[0].trim().split(/\s{2,}/);
    assert.deepEqual(eventsHeader, ["LAST SEEN", "TYPE", "REASON", "OBJECT", "MESSAGE"]);

    const topPodsHeader = k8s.kubectl("top pods").split("\n")[0].trim().split(/\s{2,}/);
    assert.deepEqual(topPodsHeader, ["NAME", "CPU(cores)", "MEMORY(bytes)"]);

    const topNodesHeader = k8s.kubectl("top nodes").split("\n")[0].trim().split(/\s{2,}/);
    assert.deepEqual(topNodesHeader, ["NAME", "CPU(cores)", "CPU%", "MEMORY(bytes)", "MEMORY%"]);

    const podName = k8s.snapshot().nodes[0].pods[0].name;
    const desc = k8s.kubectl(`describe pod ${podName}`);
    assert.ok(desc.includes(`Name:             ${podName}`));
    assert.ok(desc.includes("Events:"));

    assert.equal(k8s.kubectl("rollout status deployment/web"), 'deployment "web" successfully rolled out');
    assert.ok(k8s.kubectl("frobnicate").startsWith('error: unknown command "frobnicate"'));
  });

  it("generates accurate 2-space YAML manifests for Deployment, Service, HPA, PDB, and Pod", () => {
    const k8s = new K8sCluster({ random: makeRandom(16) });
    assert.equal(k8s.createHpa({ deployment: "web", min: 2, max: 6, targetCpu: 70 }), null);
    assert.equal(k8s.createPdb({ selector: "web", minAvailable: 2 }), null);
    run(k8s, 7);

    const deployYaml = k8s.toYaml("Deployment", "web");
    assert.ok(deployYaml.includes("apiVersion: apps/v1"));
    assert.ok(deployYaml.includes("kind: Deployment"));
    assert.ok(deployYaml.includes("      maxSurge: 1"));
    assert.ok(deployYaml.includes("      maxUnavailable: 0"));
    assert.ok(deployYaml.includes("              cpu: 250m"));
    assert.ok(deployYaml.includes("              memory: 256Mi"));
    assert.ok(deployYaml.includes("          readinessProbe:"));
    assert.ok(deployYaml.includes("            httpGet:"));

    const svcYaml = k8s.toYaml("Service", "web");
    assert.ok(svcYaml.includes("apiVersion: v1"));
    assert.ok(svcYaml.includes("type: LoadBalancer"));

    const hpaYaml = k8s.toYaml("HorizontalPodAutoscaler", "web");
    assert.ok(hpaYaml.includes("apiVersion: autoscaling/v2"));
    assert.ok(hpaYaml.includes("averageUtilization: 70"));

    const pdbYaml = k8s.toYaml("PodDisruptionBudget", "web-pdb");
    assert.ok(pdbYaml.includes("apiVersion: policy/v1"));
    assert.ok(pdbYaml.includes("minAvailable: 2"));

    const podName = k8s.snapshot().nodes[0].pods[0].name;
    const podYaml = k8s.toYaml("Pod", podName);
    assert.ok(podYaml.includes("kind: Pod"));
    assert.ok(podYaml.includes("status:\n  phase: Running"));
  });

  it("is deterministic with seeded PRNG, returns deep-copied snapshots, and has no Math.random", () => {
    const a = new K8sCluster({ random: makeRandom(777) });
    const b = new K8sCluster({ random: makeRandom(777) });
    run(a, 10);
    run(b, 10);
    a.setImage("web", "web:1.1");
    b.setImage("web", "web:1.1");
    run(a, 27);
    run(b, 27);

    assert.deepEqual(a.snapshot(), b.snapshot());
    assert.equal(a.structureKey(), b.structureKey());

    // Snapshot mutation isolation & steady structureKey
    const snap = a.snapshot();
    const keyBefore = a.structureKey();
    snap.nodes[0].status = "NotReady";
    snap.nodes[0].pods.push(snap.nodes[1].pods[0]);
    snap.deployments[0].replicas = 999;
    snap.completed.push("fake");
    run(a, 3);
    assert.equal(a.structureKey(), keyBefore);
    assert.equal(a.snapshot().nodes[0].status, "Ready");
    assert.equal(a.snapshot().deployments[0].replicas, 3);

    // No Math.random in any engine source file
    const dir = dirname(fileURLToPath(import.meta.url));
    for (const file of ["cluster.ts", "kubectl.ts", "yaml.ts", "types.ts"]) {
      const src = readFileSync(join(dir, file), "utf8");
      assert.equal(src.includes("Math.random"), false, `${file} must not contain Math.random`);
    }

    // Deterministic podTemplateHash using k8s alphabet
    const h1 = podTemplateHash({
      image: "web:1.0",
      requests: { cpu: 250, memory: 256 },
      limits: { cpu: 500, memory: 512 },
      readinessProbe: true,
    });
    const h2 = podTemplateHash({
      image: "web:1.0",
      requests: { cpu: 250, memory: 256 },
      limits: { cpu: 500, memory: 512 },
      readinessProbe: true,
    });
    assert.equal(h1, h2);
    assert.match(h1, /^[bcdfghjklmnpqrstvwxz2456789]{9,10}$/);
  });

  it("orders ReplicaSet scale-down deletions: unscheduled first, then not-ready, then newest", () => {
    const k8s = new K8sCluster({ random: makeRandom(18) });
    k8s.load("empty");
    k8s.removeNode("node-2");
    k8s.removeNode("node-3");
    // 1 medium node (4000m CPU)
    assert.equal(
      k8s.createDeployment({
        name: "app",
        image: "web:1.0",
        replicas: 1,
        requests: { cpu: 1500, memory: 256 },
        limits: { cpu: 2000, memory: 512 },
      }),
      null,
    );
    run(k8s, 7);
    const oldestPod = k8s.snapshot().nodes[0].pods[0].name;

    // Add a 2nd pod (becomes Ready later -> newer), and a 3rd pod (Pending, unscheduled!)
    assert.equal(k8s.scale("app", 2), null);
    run(k8s, 7);
    const newerPod = k8s.snapshot().nodes[0].pods.find(p => p.name !== oldestPod)?.name;
    assert.ok(newerPod);

    assert.equal(k8s.scale("app", 3), null);
    run(k8s, 1);
    const pendingPod = k8s.snapshot().unscheduledPods[0]?.name;
    assert.ok(pendingPod);

    // Scale down 3 -> 2 must delete the unscheduled pendingPod first
    assert.equal(k8s.scale("app", 2), null);
    run(k8s, 0.1);
    assert.equal(k8s.snapshot().unscheduledPods.length, 0);

    // Scale down 2 -> 1 must delete the newer Ready pod, preserving oldestPod
    assert.equal(k8s.scale("app", 1), null);
    run(k8s, 3);
    assert.deepEqual(
      k8s.snapshot().nodes[0].pods.map(p => p.name),
      [oldestPod],
    );
  });

  it("never lets any challenge win by idling 60s", () => {
    for (const ch of CHALLENGES) {
      const k8s = new K8sCluster({ random: makeRandom(100) });
      k8s.startChallenge(ch.id);
      run(k8s, 60, 0.1);
      const snap = k8s.snapshot();
      assert.equal(snap.challenge?.won, false, `challenge "${ch.id}" must not win by idling`);
    }
  });

  it("solves challenge: zero-downtime", () => {
    // Failing path: rolling out without turning probe on fails
    const failK8s = new K8sCluster({ random: makeRandom(201) });
    failK8s.startChallenge("zero-downtime");
    assert.equal(failK8s.setImage("web", "web:1.1"), null);
    run(failK8s, 30, 0.1);
    assert.equal(failK8s.snapshot().challenge?.won, false);
    assert.ok(failK8s.snapshot().challenge?.failMsg !== null);

    // Winning path: enable probe, use maxUnavailable=0, then roll out web:1.1
    const winK8s = new K8sCluster({ random: makeRandom(201) });
    winK8s.startChallenge("zero-downtime");
    assert.equal(winK8s.setProbe("web", true), null);
    assert.equal(winK8s.setStrategy("web", { maxSurge: 1, maxUnavailable: 0 }), null);
    assert.equal(winK8s.setImage("web", "web:1.1"), null);
    run(winK8s, 35, 0.1);
    const snap = winK8s.snapshot();
    assert.equal(snap.challenge?.won, true);
    assert.ok(snap.completed.includes("zero-downtime"));
  });

  it("solves challenge: node-failure", () => {
    // Failing path: killing node running the single web pod fails
    const failK8s = new K8sCluster({ random: makeRandom(202) });
    failK8s.startChallenge("node-failure");
    const webNode = failK8s.snapshot().nodes.find(n => n.pods.some(p => p.deployment === "web"));
    assert.ok(webNode);
    assert.equal(failK8s.killNode(webNode.name), null);
    run(failK8s, 40, 0.1);
    assert.equal(failK8s.snapshot().challenge?.won, false);
    assert.ok(failK8s.snapshot().challenge?.failMsg !== null);

    // Winning path: scale to 2 replicas spread across nodes, wait Ready, then kill a web node
    const winK8s = new K8sCluster({ random: makeRandom(202) });
    winK8s.startChallenge("node-failure");
    assert.equal(winK8s.scale("web", 2), null);
    run(winK8s, 8, 0.1);
    const targetNode = winK8s.snapshot().nodes.find(n => n.pods.some(p => p.deployment === "web"));
    assert.ok(targetNode);
    assert.equal(winK8s.killNode(targetNode.name), null);
    run(winK8s, 30, 0.1);
    const snap = winK8s.snapshot();
    assert.equal(snap.challenge?.won, true);
    assert.ok(snap.completed.includes("node-failure"));
  });

  it("solves challenge: bad-deploy", () => {
    const winK8s = new K8sCluster({ random: makeRandom(203) });
    winK8s.startChallenge("bad-deploy");
    assert.equal(winK8s.snapshot().deployments[0].readyReplicas, 2);
    assert.equal(winK8s.rollback("web"), null);
    run(winK8s, 15, 0.1);
    const snap = winK8s.snapshot();
    assert.equal(snap.challenge?.won, true);
    assert.ok(snap.completed.includes("bad-deploy"));
  });

  it("solves challenge: fit-it", () => {
    // Adding a 4th small node ($160) still leaves 2500m analytics Pending
    const failK8s = new K8sCluster({ random: makeRandom(204) });
    failK8s.startChallenge("fit-it");
    assert.equal(failK8s.addNode("small"), null);
    run(failK8s, 8, 0.1);
    assert.equal(failK8s.snapshot().challenge?.won, false);
    assert.equal(failK8s.snapshot().unscheduledPods.length, 1);

    // Solution A: swap 3 small nodes for 1 large node ($160/mo)
    const winK8s = new K8sCluster({ random: makeRandom(204) });
    winK8s.startChallenge("fit-it");
    assert.equal(winK8s.addNode("large"), null);
    assert.equal(winK8s.removeNode("node-1"), null);
    assert.equal(winK8s.removeNode("node-2"), null);
    assert.equal(winK8s.removeNode("node-3"), null);
    run(winK8s, 15, 0.1);
    const snap = winK8s.snapshot();
    assert.equal(snap.totalCost, 160);
    assert.equal(snap.unscheduledPods.length, 0);
    assert.equal(snap.challenge?.won, true);
    assert.ok(snap.completed.includes("fit-it"));
  });

  it("solves challenge: spike", () => {
    // HPA without autoscaler/extra node cannot hold >=99% during spike
    const noNode = new K8sCluster({ random: makeRandom(205) });
    noNode.startChallenge("spike");
    assert.equal(noNode.createHpa({ deployment: "web", min: 3, max: 12, targetCpu: 70 }), null);
    run(noNode, 50, 0.1);
    assert.equal(noNode.snapshot().challenge?.won, false);

    // HPA + Cluster Autoscaler (maxNodes: 5) wins!
    const winK8s = new K8sCluster({ random: makeRandom(205) });
    winK8s.startChallenge("spike");
    assert.equal(winK8s.createHpa({ deployment: "web", min: 3, max: 12, targetCpu: 70 }), null);
    assert.equal(winK8s.setAutoscaler({ enabled: true, maxNodes: 5, nodeSize: "small" }), null);
    run(winK8s, 45, 0.1);
    const snap = winK8s.snapshot();
    assert.equal(snap.challenge?.won, true);
    assert.ok(snap.completed.includes("spike"));
  });

  it("solves challenge: no-endpoints", () => {
    const k8s = new K8sCluster({ random: makeRandom(207) });
    k8s.startChallenge("no-endpoints");
    let snap = k8s.snapshot();
    assert.equal(snap.deployments[0].readyReplicas, 3);
    assert.deepEqual(snap.services[0].endpoints, []);
    assert.match(k8s.kubectl("get endpoints web"), /web\s+<none>/);
    assert.match(k8s.kubectl("describe svc web"), /Selector:\s+app=web-app/);
    run(k8s, 5, 0.1);
    assert.ok(k8s.snapshot().services[0].successRate < 0.05);

    // Restarting the pods changes the deployment and fixes nothing
    const touched = new K8sCluster({ random: makeRandom(207) });
    touched.startChallenge("no-endpoints");
    assert.equal(touched.setResources("web", { cpu: 500, memory: 256 }, { cpu: 1000, memory: 512 }), null);
    run(touched, 20, 0.1);
    assert.equal(touched.snapshot().challenge?.won, false);
    assert.match(touched.snapshot().challenge?.failMsg ?? "", /deployment was changed/);

    // Fix in place: point the selector at app=web
    assert.equal(k8s.setSelector("web", "app=web"), null);
    assert.match(k8s.kubectl("get endpoints web"), /10\.244\.\d+\.\d+:80/);
    run(k8s, 16, 0.1);
    snap = k8s.snapshot();
    assert.equal(snap.challenge?.won, true);

    // Delete and re-expose also works
    const recreate = new K8sCluster({ random: makeRandom(207) });
    recreate.startChallenge("no-endpoints");
    assert.equal(recreate.deleteService("web"), null);
    assert.equal(recreate.createService({ name: "web", selector: "web", type: "LoadBalancer", port: 80, rps: 60 }), null);
    run(recreate, 16, 0.1);
    assert.equal(recreate.snapshot().challenge?.won, true);
  });

  it("solves challenge: oom-kills", () => {
    const k8s = new K8sCluster({ random: makeRandom(208) });
    k8s.startChallenge("oom-kills");
    let snap = k8s.snapshot();
    const apiPod = snap.nodes.flatMap(n => n.pods).find(p => p.image === "api:2.0");
    const webPod = snap.nodes.flatMap(n => n.pods).find(p => p.image === "web:1.2-leak");
    assert.ok(apiPod && webPod);
    assert.deepEqual(apiPod.lastState, { reason: "OOMKilled", exitCode: 137 });
    assert.equal(webPod.lastState?.reason, "OOMKilled");
    assert.match(k8s.kubectl(`describe pod ${apiPod.name}`), /Last State:\s+Terminated\n\s+Reason:\s+OOMKilled\n\s+Exit Code:\s+137/);

    // Wrong fix for the leak: a bigger web limit only delays the kill, and the lab says so
    const bigger = new K8sCluster({ random: makeRandom(208) });
    bigger.startChallenge("oom-kills");
    assert.equal(bigger.setResources("api", { cpu: 250, memory: 1024 }, { cpu: 500, memory: 1024 }), null);
    assert.equal(bigger.setResources("web", { cpu: 250, memory: 1024 }, { cpu: 500, memory: 2048 }), null);
    run(bigger, 60, 0.1);
    assert.equal(bigger.snapshot().challenge?.won, false);
    assert.match(bigger.snapshot().challenge?.failMsg ?? "", /only delays/);

    // Wrong fix for api: rolling it back breaks the rule
    const rolled = new K8sCluster({ random: makeRandom(208) });
    rolled.startChallenge("oom-kills");
    assert.equal(rolled.rollback("api"), null);
    assert.equal(rolled.rollback("web"), null);
    run(rolled, 40, 0.1);
    assert.equal(rolled.snapshot().challenge?.won, false);
    assert.match(rolled.snapshot().challenge?.failMsg ?? "", /api must stay on api:2\.0/);

    // Right fixes: give api:2.0 the memory it needs, roll web back off the leak
    assert.equal(k8s.setResources("api", { cpu: 250, memory: 1024 }, { cpu: 500, memory: 1024 }), null);
    assert.equal(k8s.rollback("web"), null);
    run(k8s, 45, 0.1);
    snap = k8s.snapshot();
    assert.equal(snap.challenge?.won, true, snap.challenge?.failMsg ?? "");
    assert.ok(snap.completed.includes("oom-kills"));
  });

  it("keeps sending traffic to a terminating pod for the endpoint lag; a preStop sleep covers it", () => {
    const failuresDuringScaleDown = (preStopS: number) => {
      const k = new K8sCluster({ random: makeRandom(301) });
      k.load("empty");
      k.createDeployment({ name: "web", image: "web:1.0", replicas: 6, preStopS });
      k.createService({ name: "web", selector: "web", type: "LoadBalancer", port: 80, rps: 90 });
      run(k, 10, 0.1);
      const before = k.snapshot().services[0].failed;
      k.scale("web", 3);
      run(k, 8, 0.1);
      return k.snapshot().services[0].failed - before;
    };
    assert.ok(failuresDuringScaleDown(0) > 30, "no preStop: requests routed to stopped pods fail");
    assert.equal(failuresDuringScaleDown(2), 0);
  });

  it("solves challenge: graceful-shutdown", () => {
    const naive = new K8sCluster({ random: makeRandom(209) });
    naive.startChallenge("graceful-shutdown");
    assert.equal(naive.scale("web", 3), null);
    run(naive, 8, 0.1);
    assert.equal(naive.setImage("web", "web:1.1"), null);
    run(naive, 25, 0.1);
    assert.equal(naive.snapshot().challenge?.won, false);
    assert.match(naive.snapshot().challenge?.failMsg ?? "", /failed since your first change/);

    const k = new K8sCluster({ random: makeRandom(209) });
    k.startChallenge("graceful-shutdown");
    assert.equal(k.setPreStop("web", 2), null);
    run(k, 30, 0.1);
    assert.match(k.toYaml("Deployment", "web"), /preStop:\n\s+exec:\n\s+command: \["sleep", "2"\]/);
    assert.equal(k.scale("web", 3), null);
    run(k, 8, 0.1);
    assert.equal(k.setImage("web", "web:1.1"), null);
    run(k, 30, 0.1);
    assert.equal(k.snapshot().challenge?.won, true, k.snapshot().challenge?.failMsg ?? "");
  });

  it("solves challenge: slow-start", () => {
    const k = new K8sCluster({ random: makeRandom(210) });
    k.startChallenge("slow-start");
    run(k, 12, 0.1);
    const pod = k.snapshot().nodes.flatMap(n => n.pods).find(p => p.deployment === "orders");
    assert.ok(pod);
    const desc = k.kubectl(`describe pod ${pod.name}`);
    assert.match(desc, /Liveness:\s+http-get/);
    assert.ok(k.kubectl("get events").includes("failed liveness probe, will be restarted"));
    assert.equal(k.snapshot().challenge?.won, false);

    const off = new K8sCluster({ random: makeRandom(210) });
    off.startChallenge("slow-start");
    assert.equal(off.setLiveness("orders", false), null);
    run(off, 40, 0.1);
    assert.equal(off.snapshot().challenge?.won, false);
    assert.match(off.snapshot().challenge?.failMsg ?? "", /Keep the liveness probe/);

    const fix = new K8sCluster({ random: makeRandom(210) });
    fix.startChallenge("slow-start");
    assert.equal(fix.setStartupProbe("orders", true), null);
    run(fix, 40, 0.1);
    assert.equal(fix.snapshot().challenge?.won, true, fix.snapshot().challenge?.failMsg ?? "");
  });

  it("solves challenge: drain-safely", () => {
    // Draining without scaling/PDB drops Ready pods below 2 -> fails
    const failK8s = new K8sCluster({ random: makeRandom(206) });
    failK8s.startChallenge("drain-safely");
    const nodeWithWeb = failK8s.snapshot().nodes.find(n => n.pods.some(p => p.deployment === "web"));
    assert.ok(nodeWithWeb);
    assert.equal(failK8s.drain(nodeWithWeb.name), null);
    run(failK8s, 5, 0.1);
    assert.equal(failK8s.snapshot().challenge?.won, false);
    assert.ok(failK8s.snapshot().challenge?.failMsg !== null);

    // Winning path: scale to 3, create PDB minAvailable=2, drain node
    const winK8s = new K8sCluster({ random: makeRandom(206) });
    winK8s.startChallenge("drain-safely");
    assert.equal(winK8s.scale("web", 3), null);
    run(winK8s, 8, 0.1);
    assert.equal(winK8s.createPdb({ selector: "web", minAvailable: 2 }), null);
    assert.equal(winK8s.drain("node-1"), null);
    run(winK8s, 8, 0.1);
    const snap = winK8s.snapshot();
    assert.equal(snap.challenge?.won, true);
    assert.ok(snap.completed.includes("drain-safely"));
  });

  it("validates mutator inputs and produces plain-English describe()", () => {
    const k8s = new K8sCluster({ random: makeRandom(19) });
    assert.ok(k8s.removeNode("node-99") !== null);
    assert.ok(k8s.killNode("node-99") !== null);
    assert.ok(k8s.restartNode("node-1") !== null);
    assert.ok(k8s.scale("web", -1) !== null);
    assert.ok(k8s.setStrategy("web", { maxSurge: 0, maxUnavailable: 0 }) !== null);
    assert.ok(k8s.rollback("web") !== null);
    assert.ok(k8s.createService({ name: "web", selector: "web" }) !== null);
    assert.ok(k8s.setTraffic("web", -5) !== null);
    assert.ok(k8s.createHpa({ deployment: "web", min: 5, max: 2, targetCpu: 70 }) !== null);

    run(k8s, 7);
    const summary = k8s.describe();
    assert.ok(summary.includes("3 nodes"));
    assert.ok(summary.includes("3 of 3 web pods ready"));
  });

  it("throttles CPU above limit, drops excess above 1.5x limit, and samples flows within ~12/s", () => {
    const k8s = new K8sCluster({ random: makeRandom(20) });
    run(k8s, 12);
    k8s.drainFlows();

    // 3 web pods, each limit 500m -> 1.5x limit = 750m -> 73 rps/pod.
    // Set 180 rps -> 60 rps/pod -> 620m demand: throttled (p50Ms > 20) with 0 failures!
    assert.equal(k8s.setTraffic("web", 180), null);
    run(k8s, 2);
    const throttled = k8s.snapshot().services[0];
    assert.ok(throttled.p50Ms > 20, `expected throttled p50Ms > 20, got ${throttled.p50Ms}`);
    assert.equal(throttled.successRate, 1);

    // Flow sampling cap (~12/s per service) over 2s -> <= 25 flows
    const flows = k8s.drainFlows();
    assert.ok(flows.length > 0 && flows.length <= 26, `expected <= 26 flows in 2s, got ${flows.length}`);
    assert.ok(flows.every(f => f.service === "web" && typeof f.pod === "string" && f.ok === true));

    // Set 300 rps -> 100 rps/pod -> 1020m demand > 750m -> excess fails!
    assert.equal(k8s.setTraffic("web", 300), null);
    run(k8s, 6);
    const overloaded = k8s.snapshot().services[0];
    assert.ok(overloaded.successRate < 0.85, `expected degraded successRate, got ${overloaded.successRate}`);
  });

  it("supports setResources rolling update, deletions, and challenge restart/stop lifecycle", () => {
    const k8s = new K8sCluster({ random: makeRandom(21) });
    run(k8s, 7);
    assert.equal(
      k8s.setResources("web", { cpu: 300, memory: 256 }, { cpu: 600, memory: 512 }),
      null,
    );
    assert.equal(k8s.snapshot().deployments[0].revision, 2);
    run(k8s, 25);
    assert.equal(k8s.snapshot().deployments[0].rolloutComplete, true);
    assert.equal(k8s.snapshot().deployments[0].requests.cpu, 300);

    // Challenge restart & stop lifecycle
    k8s.startChallenge("bad-deploy");
    assert.equal(k8s.snapshot().challenge?.id, "bad-deploy");
    k8s.rollback("web");
    k8s.restartChallenge();
    assert.equal(k8s.snapshot().deployments[0].image, "web:2.0-bad");
    k8s.stopChallenge();
    assert.equal(k8s.snapshot().challenge, null);

    // Cleanup mutators
    assert.equal(k8s.deleteService("web"), null);
    assert.equal(k8s.deleteDeployment("web"), null);
    assert.equal(k8s.snapshot().deployments.length, 0);
    assert.equal(k8s.snapshot().services.length, 0);
  });
});
