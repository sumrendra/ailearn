import Link from "next/link";
import { Term } from "@/components/content";
import { getTopic } from "@/topics/registry";
import type { TopicContent } from "@/topics/types";
import { quiz, reference } from "./reference";

/*
 * Numbers in the step text are what the diagram shows for each step's state
 * (checked by running src/engines/k8s/scene.ts). Change a state, re-check the text.
 * The simulation compresses time; real-world timings are given where they matter.
 * Typographic apostrophes (’) avoid the JSX entity/space quirk; spaces next to inline tags are {" "}.
 */

const web = "web";

export const content: TopicContent = {
  meta: getTopic("kubernetes")!,
  promise:
    "What a cluster is made of, how the scheduler places your pods, why a deleted pod comes back, how rolling updates, readiness probes and rollbacks keep users happy, and what happens when traffic spikes or a node dies. One live cluster, built up step by step.",
  facts: ["16 steps", "Cluster lab with kubectl", "For backend engineers"],
  parts: [
    {
      title: "Desired vs actual",
      scene: "k8s-cluster",
      steps: [
        {
          label: "The cluster",
          title: "Nodes run pods",
          state: {},
          body: (
            <>
              <p>
                A cluster is a set of machines called{" "}
                <Term def="A machine (VM or physical) in the cluster. Each runs a kubelet that starts and watches containers.">nodes</Term>.
                Here there are three, each with 4 CPUs and 8 GiB of memory.
              </p>
              <p>
                You never start containers on a node yourself. You run{" "}
                <Term def="The smallest thing Kubernetes runs: one or more containers that share a network address and start, stop and move together.">pods</Term>,
                and Kubernetes decides where they go. This app, <code>web</code>, runs as three identical pods, one per node. A Service
                spreads 60 requests a second over them: each dot is a request.
              </p>
            </>
          ),
        },
        {
          label: "The core idea",
          title: "You declare, controllers act",
          state: { focus: "control" },
          body: (
            <>
              <p>
                The top-left box is what you asked for: <em>web, 3 replicas, image web:1.0</em>. You write it down (as YAML) and send it to
                the{" "}
                <Term def="The cluster’s front door. Every change, from kubectl or a controller, is a request to it; it stores the result in etcd.">API server</Term>,
                which stores it. That’s the <strong>desired state</strong>.
              </p>
              <p>
                The top-right box is what’s actually running. Small programs called{" "}
                <Term def="A loop that watches one kind of object, compares desired with actual, and makes one change to close the gap. Then it repeats.">controllers</Term>{" "}
                compare the two, forever, and act whenever they differ. You never say “start a pod”; you say “there should be 3” and the
                controllers make it so.
              </p>
            </>
          ),
        },
        {
          label: "Self-healing",
          title: "Delete a pod, get a pod",
          state: {},
          predict: {
            question: "You delete one of web’s three pods by hand. What happens next?",
            options: [
              "web keeps running on two pods until you scale it again",
              "A new pod is created to replace it",
              "The Deployment shrinks to 2 replicas",
              "All three pods restart",
            ],
            answer: 1,
            whyTitle: "Desired says 3, actual says 2: a controller fixes it.",
            why: (
              <>
                Actual drops to 2 of 3 for a moment. The ReplicaSet controller notices and creates a new pod, the scheduler gives it a node,
                and about 6 seconds later it’s Ready. Nobody told it to: the gap between desired and actual is the instruction. To really
                have fewer pods, you change the desired state (<code>kubectl scale</code>).
              </>
            ),
            reveal: { script: [{ at: 1, op: { op: "deletePod", deployment: web, index: 0 } }] },
          },
        },
        {
          label: "Scheduling",
          title: "The scheduler places pods by what they request",
          state: { focus: "nodes", script: [{ at: 1, op: { op: "scale", deployment: web, replicas: 6 } }] },
          body: (
            <>
              <p>
                Now desired becomes 6. Three new pods are created with no node, and the{" "}
                <Term def="The control-plane component that picks a node for every new pod: it filters out nodes that can’t fit it, then scores the rest.">scheduler</Term>{" "}
                assigns each one: it skips nodes without room, then prefers the emptiest and spreads a deployment’s pods out. Each node
                ends up with two.
              </p>
              <p>
                “Room” means{" "}
                <Term def="The CPU and memory a pod reserves. The scheduler only places it where the sum of requests fits; actual usage doesn’t count.">requests</Term>,
                not actual usage. Each web pod requests 250m (a quarter of a CPU), so the CPU bars show requested capacity: 500m of 4
                CPUs per node.
              </p>
            </>
          ),
        },
        {
          label: "Scheduling",
          title: "Pending: nowhere to fit",
          state: {
            loop: 12,
            setup: [
              { op: "setResources", deployment: web, requests: { cpu: 1500, memory: 256 }, limits: null },
              { op: "scale", deployment: web, replicas: 8 },
            ],
            script: [{ at: 4, op: { op: "addNode", size: "medium" } }],
          },
          body: (
            <>
              <p>
                Now each pod requests 1.5 CPUs and we want 8. A 4-CPU node fits two, so three nodes fit six. The other two are{" "}
                <Term def="A pod the scheduler couldn’t place yet. It waits, and is retried whenever the cluster changes.">Pending</Term>,
                with the scheduler’s reason: <code>0/3 nodes are available: 3 Insufficient cpu.</code>
              </p>
              <p>
                The nodes are barely busy, but their CPU is fully <em>reserved</em>. At 4 seconds a fourth node joins, and the pending
                pods are scheduled onto it straight away. In a real cluster the{" "}
                <Term def="Adds nodes when pods are Pending for lack of room, and removes nodes that stay underused.">cluster autoscaler</Term>{" "}
                does this for you.
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "Shipping changes",
      scene: "k8s-cluster",
      steps: [
        {
          label: "Deployments",
          title: "Deployment → ReplicaSet → Pods",
          state: { focus: "nodes" },
          body: (
            <>
              <p>
                You rarely create pods directly. You create a{" "}
                <Term def="Desired state for a stateless app: which image, how many replicas, how to update. It manages ReplicaSets.">Deployment</Term>.
                For each version of its pod template it creates a{" "}
                <Term def="Keeps exactly N pods of one template running. Deployments create one per version.">ReplicaSet</Term>, and the
                ReplicaSet keeps N pods running.
              </p>
              <p>
                You can read it in pod names: <code>web-5k7bx6zskx-mkrl7</code> is deployment <code>web</code>, template hash{" "}
                <code>5k7bx6zskx</code>, and a random suffix. Change the template (a new image) and you get a new hash, so a new
                ReplicaSet.
              </p>
            </>
          ),
        },
        {
          label: "Rollouts",
          title: "A rolling update",
          state: { script: [{ at: 1, op: { op: "setImage", deployment: web, image: "web:1.1" } }] },
          body: (
            <>
              <p>
                We set the image to <code>web:1.1</code>. The Deployment creates a new ReplicaSet and swaps pods over gradually: start
                one new pod, wait until it’s Ready, remove one old pod, repeat. Old and new run side by side for about 20 seconds here.
              </p>
              <p>
                Two settings control the pace:{" "}
                <Term def="How many pods above the desired count may exist during an update.">maxSurge</Term> (here 1 extra pod) and{" "}
                <Term def="How many pods below the desired count may be unavailable during an update.">maxUnavailable</Term> (here 0).
                Together they mean capacity never drops, and the success rate stays at 100%.
              </p>
            </>
          ),
        },
        {
          label: "Rollouts",
          title: "Ready means ready to serve",
          state: { setup: [{ op: "setProbe", deployment: web, on: false }] },
          predict: {
            question:
              "web’s readiness probe is turned off, and each new version needs about 3 seconds to warm up after starting. You roll out web:1.1. What do users see?",
            options: [
              "Nothing: the rolling update waits for each new pod",
              "Some requests fail while each new pod warms up",
              "Every request fails until the rollout finishes",
              "The rollout refuses to start without a probe",
            ],
            answer: 1,
            whyTitle: "Without a probe, “started” counts as Ready.",
            why: (
              <>
                Without a{" "}
                <Term def="A check (for example, an HTTP request to /healthz) that must pass before a pod gets traffic.">readiness probe</Term>,
                Kubernetes marks a pod Ready the moment its container starts. The Service sends it a share of traffic before it can serve,
                and those requests fail: the success rate drops to about 80% during the rollout. With the probe on, traffic waits until the
                app says it’s ready.
              </>
            ),
            reveal: {
              setup: [{ op: "setProbe", deployment: web, on: false }],
              script: [{ at: 1, op: { op: "setImage", deployment: web, image: "web:1.1" } }],
            },
          },
        },
        {
          label: "Failure",
          title: "A bad release: CrashLoopBackOff",
          state: { script: [{ at: 1, op: { op: "setImage", deployment: web, image: "web:2.0-bad" } }] },
          body: (
            <>
              <p>
                Version 2.0 crashes a second after it starts. The kubelet restarts it, it crashes again, and the restarts get further apart:
                that’s{" "}
                <Term def="The container keeps exiting; the kubelet restarts it with growing delays (10 s, 20 s, 40 s… up to 5 minutes in a real cluster).">CrashLoopBackOff</Term>.
                Watch the restart count climb.
              </p>
              <p>
                The rollout <strong>stalls</strong> instead of carrying on. The new pod never becomes Ready, so with maxUnavailable 0 no
                old pod is removed. Users never notice: the three old pods keep serving every request.
              </p>
            </>
          ),
        },
        {
          label: "Failure",
          title: "Roll back",
          state: {
            script: [
              { at: 0.5, op: { op: "setImage", deployment: web, image: "web:2.0-bad" } },
              { at: 9, op: { op: "rollback", deployment: web } },
            ],
          },
          body: (
            <>
              <p>
                The same bad release, and at 9 seconds we run <code>kubectl rollout undo deployment/web</code>. The Deployment switches
                back to the previous template. Its ReplicaSet still exists, and its pods never stopped, so recovery is instant: the crashing
                pod is removed and nothing else changes.
              </p>
              <p>
                Deployments keep a short history of templates for exactly this. Run <code>kubectl get rs</code> in the{" "}
                <Link href="/kubernetes/lab">Cluster Lab</Link> to see the old ReplicaSet scaled to 0, waiting.
              </p>
            </>
          ),
        },
      ],
    },
    {
      title: "Traffic, scale and failure",
      scene: "k8s-cluster",
      steps: [
        {
          label: "Services",
          title: "A Service finds pods by label",
          state: { focus: "service" },
          body: (
            <>
              <p>
                Pods come and go, and each new one gets a new IP address. A{" "}
                <Term def="A stable name and address that spreads traffic over the Ready pods matching a label selector.">Service</Term>{" "}
                gives clients one stable address instead, and sends each request to one of the pods carrying the label{" "}
                <code>app=web</code>.
              </p>
              <p>
                Only <strong>Ready</strong> pods receive traffic. That’s why readiness probes matter, and why a crashing pod never got a
                single request in the last steps. The Service’s list of Ready pods is called its{" "}
                <Term def="The current list of Ready pod addresses behind a Service.">endpoints</Term>.
              </p>
            </>
          ),
        },
        {
          label: "Scaling",
          title: "Traffic quadruples: the autoscaler",
          state: {
            setup: [{ op: "createHpa", spec: { deployment: web, min: 3, max: 8, targetCpu: 70 } }],
            script: [{ at: 1, op: { op: "setTraffic", service: web, rps: 240 } }],
          },
          body: (
            <>
              <p>
                web has a{" "}
                <Term def="HorizontalPodAutoscaler: changes a Deployment’s replica count to keep average CPU (as a share of requests) near a target.">HorizontalPodAutoscaler</Term>:
                keep CPU near 70% of what the pods request, with 3 to 8 pods. At 1 second traffic jumps from 60 to 240 requests a second.
              </p>
              <p>
                The pods’ CPU shoots far past target and hits their limits, so they’re throttled and some requests fail (the success rate
                dips to about 92%). The HPA computes <code>3 × usage ÷ target</code>, which is more than 8, and scales straight to 8. Once
                the new pods are Ready the success rate recovers to 100%.
              </p>
            </>
          ),
        },
        {
          label: "Limits",
          title: "Over the memory limit: OOMKilled",
          state: { script: [{ at: 1, op: { op: "setImage", deployment: web, image: "web:1.2-leak" } }] },
          body: (
            <>
              <p>
                Version 1.2 leaks memory. Each pod has a{" "}
                <Term def="The most CPU or memory a container may use. Over the CPU limit it’s throttled; over the memory limit it’s killed.">limit</Term>{" "}
                of 512 Mi, and the leak reaches it about 10 seconds after a pod starts. The kernel kills the container:{" "}
                <Term def="The container was killed for using more memory than its limit. The kubelet restarts it.">OOMKilled</Term>.
              </p>
              <p>
                The pod restarts, leaks again and is killed again, in a loop. Unlike the crash two steps ago, these pods <em>pass</em>{" "}
                their readiness probe at first, so the rollout carries on replacing old pods before the problem shows. Watch the restarts climb and the Ready
                count fall. A limit protects the node’s other pods; the fix is in the code.
              </p>
            </>
          ),
        },
        {
          label: "Failure",
          title: "A node dies",
          state: { script: [{ at: 1, op: { op: "killNode", node: "node-1" } }] },
          body: (
            <>
              <p>
                At 1 second node-1 loses power. Nothing notices at first: its pod is still listed as Ready, gets a third of the traffic,
                and those requests fail. The success rate falls to about 75%.
              </p>
              <p>
                When the node misses its heartbeats it’s marked <strong>NotReady</strong> (about 4 seconds here, 40 seconds in a real
                cluster). Its pod leaves the Service’s endpoints and the errors stop. A few seconds later the pod is evicted and replaced on
                another node (5 seconds here, 5 minutes by default). Running several replicas on different nodes is what turns this from
                an outage into a blip.
              </p>
            </>
          ),
        },
        {
          label: "Maintenance",
          title: "Drain a node, safely",
          state: {
            setup: [{ op: "createPdb", spec: { deployment: web, minAvailable: 2 } }],
            script: [{ at: 1, op: { op: "drain", node: "node-1" } }],
          },
          body: (
            <>
              <p>
                Planned maintenance looks different. <code>kubectl drain node-1</code> first{" "}
                <Term def="Mark a node unschedulable: no new pods are placed on it, existing ones keep running.">cordons</Term> the node,
                then evicts its pods so they’re recreated elsewhere.
              </p>
              <p>
                A{" "}
                <Term def="PodDisruptionBudget: the minimum number of a deployment’s pods that must stay available during voluntary disruptions such as drains.">PodDisruptionBudget</Term>{" "}
                with <code>minAvailable: 2</code> makes each eviction wait until enough pods are Ready elsewhere. Here one pod can go at a
                time: Ready drops to 2, never lower, and the success rate stays at 100%.
              </p>
            </>
          ),
        },
        {
          label: "Summary",
          title: "Everything is a loop",
          state: { focus: "control" },
          body: (
            <>
              <p>
                Every behaviour you just watched is the same pattern: compare desired with actual, change one thing, repeat. The
                ReplicaSet controller replaced a deleted pod. The scheduler placed new ones. The Deployment controller ran rollouts and
                rollbacks. The HPA changed the desired count. The node controller evicted pods from a dead node.
              </p>
              <p>
                So your job is to describe the state you want, with honest requests, a readiness probe, several replicas and a budget for
                disruptions, and let the loops do the rest. Try breaking it in the{" "}
                <Link href="/kubernetes/lab">Cluster Lab</Link>, where every action has its <code>kubectl</code> command.
              </p>
            </>
          ),
        },
      ],
    },
  ],
  lab: {
    blurb:
      "A live cluster you can change: add nodes, deployments and services, roll out good and bad versions, kill pods and nodes, autoscale, and run kubectl against it.",
    items: ["Zero-downtime rollout", "Survive a node failure", "Recover from a bad rollout", "Fit the pending workload", "Handle a 4× traffic spike", "Drain a node safely"],
  },
  reference,
  quiz,
  footnote:
    "How Kubernetes runs your app, explained visually · The simulation compresses time (seconds instead of minutes) and simplifies networking and storage: it teaches the control loops, not a specific Kubernetes version.",
};
