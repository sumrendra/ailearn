import Link from "next/link";
import { Callout, Prose } from "@/components/content";
import type { QuizQuestion, RefSection } from "../types";

export const reference: RefSection[] = [
  {
    id: "objects",
    title: "Objects cheat sheet",
    description:
      "Core Kubernetes objects from Pods and Deployments to Services, Secrets, HPAs, and PDBs: what each does, when to use it, and one gotcha.",
    body: (
      <Prose>
        <p>
          Every Kubernetes object declares part of your desired state; controllers watch the API server and reconcile
          the cluster until reality matches.
        </p>
        <table>
          <thead>
            <tr>
              <th>Object</th>
              <th>What it is</th>
              <th>When to use it</th>
              <th>Gotcha</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <strong>Pod</strong>
              </td>
              <td>Smallest unit: one or more containers sharing an IP and volumes</td>
              <td>Rarely created directly; let a controller own pods</td>
              <td>Ephemeral: a bare pod deleted or evicted from a dead node never comes back</td>
            </tr>
            <tr>
              <td>
                <strong>ReplicaSet</strong>
              </td>
              <td>Keeps N identical pods running from a pod template</td>
              <td>Owned by a Deployment; rarely edited by hand</td>
              <td>Editing its template doesn’t update already-running pods</td>
            </tr>
            <tr>
              <td>
                <strong>Deployment</strong>
              </td>
              <td>Manages ReplicaSets for rolling updates and rollbacks</td>
              <td>Default choice for stateless APIs, web apps, and workers</td>
              <td>Pod names and IPs rotate on every rollout or reschedule</td>
            </tr>
            <tr>
              <td>
                <strong>StatefulSet</strong>
              </td>
              <td>Runs pods with stable ordinal names and per-pod volumes</td>
              <td>Databases, Kafka brokers, or workloads needing sticky identity</td>
              <td>Scaling down or deleting leaves PersistentVolumeClaims behind</td>
            </tr>
            <tr>
              <td>
                <strong>DaemonSet</strong>
              </td>
              <td>Schedules one pod copy onto every matching node</td>
              <td>Node agents: log shippers, metrics exporters, CNI plugins</td>
              <td>No replicas field; every matching node gets one copy automatically</td>
            </tr>
            <tr>
              <td>
                <strong>Job / CronJob</strong>
              </td>
              <td>Runs pods to completion once or on a cron schedule</td>
              <td>Migrations, batch runs, backups, periodic cleanup</td>
              <td>
                Needs{" "}<code>restartPolicy: OnFailure</code>{" "}or{" "}<code>Never</code>; CronJobs can overlap
              </td>
            </tr>
            <tr>
              <td>
                <strong>Service</strong>
              </td>
              <td>Stable virtual IP and DNS name over matching pods</td>
              <td>Internal or external access across pod restarts</td>
              <td>Zero endpoints if selector labels mismatch or pods aren’t Ready</td>
            </tr>
            <tr>
              <td>
                <strong>Ingress</strong>
              </td>
              <td>HTTP/HTTPS host, path, and TLS routing rules to Services</td>
              <td>Sharing one external entry point across HTTP services</td>
              <td>Inert alone; needs an Ingress controller (nginx, Traefik, ALB)</td>
            </tr>
            <tr>
              <td>
                <strong>ConfigMap</strong>
              </td>
              <td>Non-sensitive key-value config injected as env or files</td>
              <td>Environment flags and app config decoupled from images</td>
              <td>Env vars don’t hot-reload in running containers; restart pods</td>
            </tr>
            <tr>
              <td>
                <strong>Secret</strong>
              </td>
              <td>Stores passwords, tokens, and TLS keys for pods</td>
              <td>Credentials (ideally synced from a secret manager)</td>
              <td>Base64-encoded, not encrypted in etcd unless encryption is on</td>
            </tr>
            <tr>
              <td>
                <strong>PersistentVolumeClaim</strong>
              </td>
              <td>Request for durable storage bound to a PersistentVolume</td>
              <td>State that must survive pod restarts and rescheduling</td>
              <td>
                Most cloud block{" "}<code>ReadWriteOnce</code>{" "}disks attach to one node only
              </td>
            </tr>
            <tr>
              <td>
                <strong>Namespace</strong>
              </td>
              <td>Virtual partition scoping names, RBAC, and quotas</td>
              <td>Isolating teams, environments, or system add-ons</td>
              <td>Doesn’t block cross-namespace network traffic without NetworkPolicy</td>
            </tr>
            <tr>
              <td>
                <strong>HorizontalPodAutoscaler</strong>
              </td>
              <td>
                Adjusts replicas (<code>autoscaling/v2</code>) from CPU or custom metrics
              </td>
              <td>Handling variable traffic without manual scaling</td>
              <td>Requires pod resource requests and spare node capacity</td>
            </tr>
            <tr>
              <td>
                <strong>PodDisruptionBudget</strong>
              </td>
              <td>
                Caps voluntary evictions (<code>policy/v1</code>) via min available or max unavailable
              </td>
              <td>Protecting availability during drains and node upgrades</td>
              <td>Guards voluntary evictions only, not crashes or hardware failure</td>
            </tr>
          </tbody>
        </table>
      </Prose>
    ),
  },
  {
    id: "scheduling",
    title: "Scheduling and resources",
    description:
      "Requests vs limits (throttling vs OOMKilled), scheduler filtering and scoring, QoS classes, Pending causes, taints, and node affinity.",
    body: (
      <Prose>
        <p>
          Kubernetes separates what a container reserves to land on a node from the ceiling enforced while it runs. Test
          node packing and memory leaks in the{" "}<Link href="/kubernetes/lab">Cluster Lab</Link>.
        </p>
        <h4>Requests vs limits</h4>
        <ul>
          <li>
            <strong>Requests:</strong>{" "}minimum CPU and memory reserved for scheduling.{" "}<code>kube-scheduler</code>{" "}
            sums pod{" "}<code>requests</code>—not live usage—against each node’s allocatable capacity.
          </li>
          <li>
            <strong>Limits:</strong>{" "}hard runtime ceiling enforced by Linux cgroups on the node. Exceeding a{" "}
            <strong>CPU limit</strong>{" "}throttles the container (slower responses); exceeding a{" "}
            <strong>memory limit</strong>{" "}triggers{" "}<code>OOMKilled</code>{" "}(exit code{" "}<code>137</code>) and
            a restart. Without a memory limit, a leaking pod can fill the node and trigger node-level eviction.
          </li>
        </ul>
        <h4>How the scheduler picks a node</h4>
        <p>
          For each unscheduled pod,{" "}<code>kube-scheduler</code>{" "}runs two phases:
        </p>
        <ol>
          <li>
            <strong>Filter:</strong>{" "}drops{" "}<code>NotReady</code>{" "}or cordoned nodes, nodes lacking enough
            unreserved CPU/memory, and nodes failing taint or affinity rules.
          </li>
          <li>
            <strong>Score:</strong>{" "}ranks remaining nodes (balancing free resources and spreading a Deployment’s pods
            across nodes) and binds the pod to the highest-scoring node.
          </li>
        </ol>
        <h4>QoS classes</h4>
        <p>Kubelet assigns every pod a Quality of Service class that sets node-pressure eviction order:</p>
        <table>
          <thead>
            <tr>
              <th>QoS class</th>
              <th>How a pod gets it</th>
              <th>Eviction priority under memory pressure</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <strong>Guaranteed</strong>
              </td>
              <td>
                Every container sets equal{" "}<code>requests</code>{" "}and{" "}<code>limits</code>{" "}for CPU and memory
              </td>
              <td>Evicted last</td>
            </tr>
            <tr>
              <td>
                <strong>Burstable</strong>
              </td>
              <td>At least one container sets a CPU or memory request or limit, but not Guaranteed</td>
              <td>Evicted after BestEffort</td>
            </tr>
            <tr>
              <td>
                <strong>BestEffort</strong>
              </td>
              <td>No container sets any CPU or memory request or limit</td>
              <td>Evicted first</td>
            </tr>
          </tbody>
        </table>
        <h4>Why Pending happens</h4>
        <p>
          A pod stays{" "}<code>Pending</code>{" "}with a{" "}<code>FailedScheduling</code>{" "}event when zero nodes pass
          filtering—most often{" "}<code>Insufficient cpu</code>{" "}or{" "}<code>Insufficient memory</code>, all nodes
          cordoned or{" "}<code>NotReady</code>, an unbound PersistentVolumeClaim, or unmatched placement rules.
        </p>
        <h4>Taints, tolerations, and node affinity</h4>
        <p>
          <strong>Taints and tolerations</strong>{" "}let nodes repel pods. A node taint (<code>key=value:effect</code>)
          blocks pods unless they carry a matching{" "}<code>toleration</code>{" "}(which permits scheduling there, without
          forcing it).{" "}<code>NoSchedule</code>{" "}blocks new pods,{" "}<code>PreferNoSchedule</code>{" "}discourages
          them, and{" "}<code>NoExecute</code>{" "}also evicts existing pods without the toleration (used for{" "}
          <code>NotReady</code>{" "}nodes).
        </p>
        <p>
          <strong>Node affinity</strong>{" "}attracts pods to nodes with matching labels, using either a hard rule (
          <code>requiredDuringSchedulingIgnoredDuringExecution</code>) or a soft scoring preference (
          <code>preferredDuringSchedulingIgnoredDuringExecution</code>). Pair node affinity with taints when dedicated
          workloads must run only on specific nodes.
        </p>
      </Prose>
    ),
  },
  {
    id: "rollouts",
    title: "Rollouts and probes",
    description:
      "RollingUpdate vs Recreate, maxSurge and maxUnavailable with a worked example, readiness vs liveness vs startup probes, and rollbacks.",
    body: (
      <Prose>
        <p>
          Deployments update pods by creating a new ReplicaSet and shifting capacity across. Watch every tick in the{" "}
          <Link href="/kubernetes/lab">Cluster Lab</Link>.
        </p>
        <h4>RollingUpdate vs Recreate</h4>
        <p>
          <strong>RollingUpdate</strong>{" "}(default) replaces pods gradually so traffic stays served.{" "}
          <strong>Recreate</strong>{" "}terminates every old pod before starting new ones, causing downtime—used only
          when two versions can’t share storage or state.
        </p>
        <h4>maxSurge and maxUnavailable (worked example)</h4>
        <p>
          Kubernetes defaults to{" "}<code>maxSurge: 25%</code>{" "}(rounds up) and{" "}<code>maxUnavailable: 25%</code>{" "}
          (rounds down). With{" "}<code>replicas: 4</code>,{" "}<code>maxSurge</code>{" "}is{" "}
          <code>ceil(4 × 0.25) = 1</code>{" "}(at most 5 pods total) and{" "}<code>maxUnavailable</code>{" "}is{" "}
          <code>floor(4 × 0.25) = 1</code>{" "}(at least 3 Ready pods at all times). Kubernetes scales the old
          ReplicaSet down by 1 (keeping 3 Ready) and starts up to 2 new pods (<code>3 + 2 = 5</code>), retiring another
          old pod only after a new pod passes readiness.
        </p>
        <h4>Probes</h4>
        <table>
          <thead>
            <tr>
              <th>Probe</th>
              <th>Question it answers</th>
              <th>What happens when it fails</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <strong>Readiness</strong>
              </td>
              <td>Is the container ready for traffic?</td>
              <td>Removed from Service endpoints (no new traffic); container isn’t restarted</td>
            </tr>
            <tr>
              <td>
                <strong>Liveness</strong>
              </td>
              <td>Is the process alive and unstuck?</td>
              <td>Kubelet kills and restarts the container</td>
            </tr>
            <tr>
              <td>
                <strong>Startup</strong>
              </td>
              <td>Has a slow app finished booting?</td>
              <td>Holds off readiness/liveness; restarts container only after failure threshold</td>
            </tr>
          </tbody>
        </table>
        <Callout kind="pitfall" title="Keep liveness minimal">
          <p>
            Put dependency checks (like a database ping) in{" "}<strong>readiness</strong>, not{" "}
            <strong>liveness</strong>. Putting downstream dependencies in liveness turns a brief database blip into
            cluster-wide container restarts.
          </p>
        </Callout>
        <h4>Stalled rollouts and rollbacks</h4>
        <p>
          If a new image crashes or fails readiness, the Deployment halts after starting at most{" "}
          <code>maxSurge + maxUnavailable</code>{" "}broken pods. Because new pods never become Ready, old pods aren’t
          scaled down further, leaving healthy capacity serving while the rollout stalls.
        </p>
        <ul>
          <li>
            <code>kubectl rollout status deploy/web</code>{" "}— watch rollout progress or see where it stalled.
          </li>
          <li>
            <code>kubectl rollout history deploy/web</code>{" "}— list stored revisions.
          </li>
          <li>
            <code>kubectl rollout undo deploy/web</code>{" "}— revert to the previous ReplicaSet immediately.
          </li>
        </ul>
      </Prose>
    ),
  },
  {
    id: "networking",
    title: "Services and networking",
    description:
      "Labels and selectors, ClusterIP vs NodePort vs LoadBalancer vs headless Services, Ready endpoints, cluster DNS, Ingress, and kube-proxy.",
    body: (
      <Prose>
        <p>
          Pod IPs disappear whenever pods reschedule. A{" "}<strong>Service</strong>{" "}gives clients one stable virtual
          address backed by{" "}<strong>labels and selectors</strong>—try breaking a selector or probe in the{" "}
          <Link href="/kubernetes/lab">Cluster Lab</Link>.
        </p>
        <h4>Labels, selectors, and Ready endpoints</h4>
        <p>
          A Service watches pods whose labels match its{" "}<code>spec.selector</code>{" "}(for example{" "}
          <code>app: web</code>) and writes only{" "}<strong>Ready, non-terminating</strong>{" "}pod IPs into its
          EndpointSlices (shown by{" "}<code>kubectl get endpoints</code>). Pending, crashing, or unready pods are left
          out so traffic skips them.
        </p>
        <h4>Service types</h4>
        <table>
          <thead>
            <tr>
              <th>Type</th>
              <th>How it works</th>
              <th>When to use it</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <code>ClusterIP</code>{" "}(default)
              </td>
              <td>Virtual IP reachable only inside the cluster</td>
              <td>Service-to-service traffic inside the cluster</td>
            </tr>
            <tr>
              <td>
                <code>NodePort</code>
              </td>
              <td>Opens a fixed port (30000–32767) on every node’s IP</td>
              <td>Local testing (minikube) or custom external load balancers</td>
            </tr>
            <tr>
              <td>
                <code>LoadBalancer</code>
              </td>
              <td>Provisions an external cloud LB forwarding to nodes/pods</td>
              <td>Public TCP/UDP endpoints or an Ingress controller’s front door</td>
            </tr>
            <tr>
              <td>
                <strong>Headless</strong>{" "}(<code>clusterIP: None</code>)
              </td>
              <td>No virtual IP; DNS returns each backing pod’s IP directly</td>
              <td>StatefulSets, Kafka brokers, or client-side load balancing</td>
            </tr>
          </tbody>
        </table>
        <h4>Cluster DNS, Ingress, and kube-proxy</h4>
        <ul>
          <li>
            <strong>Cluster DNS:</strong>{" "}CoreDNS creates{" "}<code>&lt;service&gt;.&lt;namespace&gt;.svc.cluster.local</code>{" "}
            (for example{" "}<code>web.default.svc.cluster.local</code>). Same-namespace callers can simply use{" "}
            <code>http://web</code>.
          </li>
          <li>
            <strong>Ingress vs Service:</strong>{" "}Services balance L4 TCP/UDP packets to pods.{" "}
            <strong>Ingress</strong>{" "}sits at L7 (HTTP/HTTPS) in front of Services to route by host and URL path and
            terminate TLS—requiring an Ingress controller to enforce rules.
          </li>
          <li>
            <strong>kube-proxy:</strong>{" "}runs on every node, watching Services and EndpointSlices to program{" "}
            <code>iptables</code>{" "}or{" "}<code>IPVS</code>{" "}rules that forward virtual Service IPs straight to
            healthy pod IPs.
          </li>
        </ul>
      </Prose>
    ),
  },
  {
    id: "scaling",
    title: "Scaling and disruptions",
    description:
      "HPA formula, resource requests, scale-down stabilisation, cluster autoscaler, VPA, and PodDisruptionBudgets during kubectl drain.",
    body: (
      <Prose>
        <p>
          Kubernetes scales pods automatically from metrics, scales nodes when pods wait for room, and protects running
          capacity during maintenance. Experiment with spikes and drains in the{" "}
          <Link href="/kubernetes/lab">Cluster Lab</Link>.
        </p>
        <h4>HorizontalPodAutoscaler (HPA)</h4>
        <p>
          Every 15 s by default (compressed to 3 s in the lab), an{" "}<code>autoscaling/v2</code>{" "}HPA calculates:
        </p>
        <pre>
          <code>{"desiredReplicas = ceil(currentReplicas × (currentUtil / targetUtil))"}</code>
        </pre>
        <ul>
          <li>
            <strong>Requires requests:</strong>{" "}utilisation is{" "}<code>actualUsage ÷ resources.requests</code>. Without
            container{" "}<code>requests</code>, HPA reports{" "}<code>&lt;unknown&gt;</code>{" "}and won’t scale.
          </li>
          <li>
            <strong>Tolerance &amp; stabilisation:</strong>{" "}changes within ±10% of the target are ignored to stop
            jitter. Scale-down keeps the highest recommendation across a stabilisation window (default{" "}
            <strong>5 min</strong>; 12 s in the lab) so brief dips don’t flap pods.
          </li>
        </ul>
        <h4>Cluster autoscaler and VPA</h4>
        <ul>
          <li>
            <strong>Cluster autoscaler:</strong>{" "}adds worker nodes when pods stay{" "}<code>Pending</code>{" "}for
            missing CPU or memory (minutes in cloud clusters; 8 s in the lab), and removes underutilised nodes later.
          </li>
          <li>
            <strong>VPA (VerticalPodAutoscaler):</strong>{" "}adjusts container CPU and memory requests/limits over time
            instead of changing replica count (don’t run VPA{" "}<code>Auto</code>{" "}on CPU alongside an HPA on CPU).
          </li>
        </ul>
        <h4>Disruptions and PodDisruptionBudgets (PDB)</h4>
        <p>
          <strong>Involuntary disruptions</strong>{" "}(node crashes, hardware failure, OOM) happen without warning.{" "}
          <strong>Voluntary disruptions</strong>{" "}(node upgrades,{" "}<code>kubectl drain</code>, autoscaler scale-in)
          go through the Eviction API and honour{" "}<code>policy/v1</code>{" "}<strong>PodDisruptionBudgets</strong>.
        </p>
        <p>
          A PDB sets either{" "}<code>minAvailable</code>{" "}or{" "}<code>maxUnavailable</code>{" "}over a pod selector.
          Running{" "}<code>kubectl drain &lt;node&gt;</code>{" "}first{" "}<strong>cordons</strong>{" "}the node (marks it{" "}
          <code>SchedulingDisabled</code>), then evicts its pods. If evicting a pod would drop Ready replicas below the
          PDB’s floor, the API rejects the eviction and{" "}<code>drain</code>{" "}waits until replacements become Ready
          elsewhere.
        </p>
      </Prose>
    ),
  },
  {
    id: "troubleshooting",
    title: "Troubleshooting",
    description:
      "Common pod statuses from Pending and CrashLoopBackOff to OOMKilled and stuck Terminating, likely causes, first commands, and debugging order.",
    body: (
      <Prose>
        <p>
          Pod phases are coarse; the{" "}<code>STATUS</code>{" "}column and{" "}<code>Events</code>{" "}table tell you which
          component is stuck. Rehearse these failures in the{" "}<Link href="/kubernetes/lab">Cluster Lab</Link>.
        </p>
        <table>
          <thead>
            <tr>
              <th>Status</th>
              <th>Likely cause</th>
              <th>First command to run</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <code>Pending</code>
              </td>
              <td>Insufficient requested CPU/memory, cordoned/NotReady nodes, taint mismatch, or unbound PVC</td>
              <td>
                <code>kubectl describe pod &lt;name&gt;</code>
              </td>
            </tr>
            <tr>
              <td>
                <code>ContainerCreating</code>
              </td>
              <td>Pulling a large image, waiting on ConfigMap/Secret/PVC mount, or CNI setup</td>
              <td>
                <code>kubectl describe pod &lt;name&gt;</code>
              </td>
            </tr>
            <tr>
              <td>
                <code>CrashLoopBackOff</code>
              </td>
              <td>Process exits repeatedly (bad config, panic, failing liveness probe); backoff caps at 5 min (16 s in lab)</td>
              <td>
                <code>kubectl logs &lt;name&gt; --previous</code>
              </td>
            </tr>
            <tr>
              <td>
                <code>ImagePullBackOff</code>{" "}/{" "}<code>ErrImagePull</code>
              </td>
              <td>Typo in image or tag, missing private registry secret, or registry unreachable</td>
              <td>
                <code>kubectl describe pod &lt;name&gt;</code>
              </td>
            </tr>
            <tr>
              <td>
                <code>OOMKilled</code>
              </td>
              <td>Container exceeded its memory limit (exit code 137)</td>
              <td>
                <code>kubectl describe pod &lt;name&gt;</code>
              </td>
            </tr>
            <tr>
              <td>
                <code>Evicted</code>
              </td>
              <td>Node hit MemoryPressure/DiskPressure or stayed NotReady past eviction timeout</td>
              <td>
                <code>kubectl describe node &lt;node&gt;</code>
              </td>
            </tr>
            <tr>
              <td>
                <code>Terminating</code>{" "}(stuck)
              </td>
              <td>App ignores SIGTERM during grace period, node is NotReady, or an unresolved finalizer</td>
              <td>
                <code>kubectl describe pod &lt;name&gt;</code>
              </td>
            </tr>
            <tr>
              <td>
                <code>Running</code>{" "}(0/1 Ready)
              </td>
              <td>Container is up, but readiness probe fails so Service endpoints exclude it</td>
              <td>
                <code>kubectl describe pod &lt;name&gt;</code>
              </td>
            </tr>
          </tbody>
        </table>
        <h4>Four-step debugging order</h4>
        <ol>
          <li>
            <code>kubectl get pods -o wide</code>{" "}— spot status,{" "}<code>READY</code>{" "}count, restarts, and node
            placement.
          </li>
          <li>
            <code>kubectl describe pod &lt;name&gt;</code>{" "}— read exit reasons (<code>OOMKilled</code>,{" "}
            <code>137</code>) and bottom{" "}<code>Events</code>.
          </li>
          <li>
            <code>kubectl logs &lt;name&gt; --previous</code>{" "}— read stdout/stderr from the container that just
            crashed.
          </li>
          <li>
            <code>kubectl get events --sort-by=.lastTimestamp</code>{" "}— check cluster-wide warnings (node pressure,
            PDBs, HPA).
          </li>
        </ol>
      </Prose>
    ),
  },
  {
    id: "kubectl",
    title: "kubectl and Helm",
    description:
      "The 15 essential kubectl commands for inspecting, applying, debugging, scaling, rolling back, and draining, plus Helm charts, releases, and values.",
    body: (
      <Prose>
        <p>
          Every{" "}<code>kubectl</code>{" "}command talks to the API server—never directly to worker nodes.
        </p>
        <h4>15 essential kubectl commands</h4>
        <table>
          <thead>
            <tr>
              <th>Command</th>
              <th>What it shows or does</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <code>kubectl get pods -o wide</code>
              </td>
              <td>Lists pods with Ready ratio, status, restarts, IP, and node</td>
            </tr>
            <tr>
              <td>
                <code>kubectl get deploy,rs,svc</code>
              </td>
              <td>Shows Deployments, ReplicaSets, and Services in one view</td>
            </tr>
            <tr>
              <td>
                <code>kubectl get events --sort-by=.lastTimestamp</code>
              </td>
              <td>Lists recent cluster warnings and scheduling events in order</td>
            </tr>
            <tr>
              <td>
                <code>kubectl get endpoints &lt;svc&gt;</code>
              </td>
              <td>Shows Ready pod IPs currently backing a Service</td>
            </tr>
            <tr>
              <td>
                <code>kubectl apply -f &lt;file.yaml&gt;</code>
              </td>
              <td>Creates or updates desired state from a manifest</td>
            </tr>
            <tr>
              <td>
                <code>kubectl delete -f &lt;file.yaml&gt;</code>
              </td>
              <td>Deletes the objects defined in a manifest</td>
            </tr>
            <tr>
              <td>
                <code>kubectl describe pod &lt;name&gt;</code>
              </td>
              <td>Shows spec, container exit state, and pod Events</td>
            </tr>
            <tr>
              <td>
                <code>kubectl logs &lt;pod&gt; --previous</code>
              </td>
              <td>Prints logs from the previous crashed container run</td>
            </tr>
            <tr>
              <td>
                <code>kubectl logs -f deploy/&lt;name&gt;</code>
              </td>
              <td>Streams live stdout/stderr from a Deployment’s pod</td>
            </tr>
            <tr>
              <td>
                <code>kubectl exec -it &lt;pod&gt; -- sh</code>
              </td>
              <td>Opens an interactive shell inside a running container</td>
            </tr>
            <tr>
              <td>
                <code>kubectl port-forward svc/&lt;name&gt; 8080:80</code>
              </td>
              <td>Forwards local port 8080 directly to a cluster Service</td>
            </tr>
            <tr>
              <td>
                <code>kubectl scale deploy/&lt;name&gt; --replicas=4</code>
              </td>
              <td>Changes a Deployment’s desired replica count</td>
            </tr>
            <tr>
              <td>
                <code>kubectl rollout status deploy/&lt;name&gt;</code>
              </td>
              <td>Watches a Deployment rollout until complete or stalled</td>
            </tr>
            <tr>
              <td>
                <code>kubectl rollout undo deploy/&lt;name&gt;</code>
              </td>
              <td>Rolls back to the previous ReplicaSet revision</td>
            </tr>
            <tr>
              <td>
                <code>kubectl drain &lt;node&gt; --ignore-daemonsets</code>
              </td>
              <td>Cordons a node and evicts pods (honouring PDBs) for maintenance</td>
            </tr>
          </tbody>
        </table>
        <h4>Helm basics</h4>
        <p>
          Helm packages parameterised Kubernetes YAML so one codebase deploys cleanly to dev, staging, and production:
        </p>
        <ul>
          <li>
            <strong>Chart:</strong>{" "}a bundle of templates (<code>templates/</code>), metadata (<code>Chart.yaml</code>),
            and defaults (<code>values.yaml</code>).
          </li>
          <li>
            <strong>Release:</strong>{" "}one installed instance of a chart in a namespace, with tracked revision history.
          </li>
          <li>
            <strong>Values:</strong>{" "}environment overrides passed via{" "}<code>-f values-prod.yaml</code>{" "}or{" "}
            <code>--set</code>.
          </li>
        </ul>
        <pre>
          <code>
            <span className="c">{"# Install, upgrade idempotently, and roll back"}</span>
            {"\nhelm install web ./chart -f values-dev.yaml\n"}
            {"helm upgrade --install web ./chart -f values-prod.yaml --atomic --wait\n"}
            {"helm rollback web 1\n"}
          </code>
        </pre>
        <p>
          <strong>When Helm is worth it:</strong>{" "}installing third-party add-ons (Ingress controllers, Prometheus) or
          deploying one service across multiple environments with{" "}<code>--atomic --wait</code>{" "}auto-rollbacks. Skip
          Helm for a single small app where plain{" "}<code>kubectl apply</code>{" "}or Kustomize is simpler. Never store
          plaintext secrets in{" "}<code>values.yaml</code>.
        </p>
      </Prose>
    ),
  },
  {
    id: "try-it",
    title: "Try it on a real cluster",
    description:
      "Install kubectl and minikube on macOS, apply a Deployment and Service, watch pods, break and roll back a deploy, scale, clean up, or use kind.",
    body: (
      <Prose>
        <p>
          Run these commands on your Mac terminal with Docker Desktop running (leave ~4 GB RAM free for minikube).
        </p>
        <h4>1. Install tools and start a cluster</h4>
        <pre>
          <code>
            {"brew install kubectl minikube\n"}
            {"kubectl version --client && minikube version\n"}
            {"minikube start --driver=docker\n"}
            {"kubectl get nodes"}
            <span className="c">{"   # expect minikube STATUS Ready"}</span>
          </code>
        </pre>
        <h4>2. Apply a Deployment and Service</h4>
        <p>
          Save this 27-line manifest as{" "}<code>web.yaml</code>:
        </p>
        <pre>
          <code>
            {"apiVersion: apps/v1\n"}
            {"kind: Deployment\n"}
            {"metadata:\n"}
            {"  name: web\n"}
            {"spec:\n"}
            {"  replicas: 2\n"}
            {"  selector:\n"}
            {"    matchLabels: { app: web }\n"}
            {"  template:\n"}
            {"    metadata:\n"}
            {"      labels: { app: web }\n"}
            {"    spec:\n"}
            {"      containers:\n"}
            {"        - name: nginx\n"}
            {"          image: nginx:1.27\n"}
            {"          ports: [{ containerPort: 80 }]\n"}
            {"          readinessProbe:\n"}
            {"            httpGet: { path: /, port: 80 }\n"}
            {"---\n"}
            {"apiVersion: v1\n"}
            {"kind: Service\n"}
            {"metadata:\n"}
            {"  name: web\n"}
            {"spec:\n"}
            {"  type: NodePort\n"}
            {"  selector: { app: web }\n"}
            {"  ports: [{ port: 80, targetPort: 80 }]"}
          </code>
        </pre>
        <p>Apply it, watch the two pods become Ready, and open a local tunnel to the Service:</p>
        <pre>
          <code>
            {"kubectl apply -f web.yaml\n"}
            {"kubectl get pods -l app=web -w"}
            <span className="c">{"   # Ctrl-C once both show 1/1 Running"}</span>
            {"\nminikube service web --url"}
            <span className="c">{"        # keep running while visiting the URL"}</span>
          </code>
        </pre>
        <h4>3. Break a rollout on purpose, then undo it</h4>
        <p>
          Push a failing rollout, see how Kubernetes protects existing pods, inspect the events, and roll back. A
          non-existent image tag fails with{" "}<code>ImagePullBackOff</code>; a process that starts and exits non-zero
          enters{" "}<code>CrashLoopBackOff</code>:
        </p>
        <pre>
          <code>
            <span className="c">{"# Option A: bad image tag -> ImagePullBackOff"}</span>
            {"\nkubectl set image deployment/web nginx=nginx:does-not-exist-tag\n\n"}
            <span className="c">{"# Option B: crashing startup command -> CrashLoopBackOff"}</span>
            {"\n"}
            <span className="c">
              {"# kubectl patch deploy web -p '{\"spec\":{\"template\":{\"spec\":{\"containers\":[{\"name\":\"nginx\",\"command\":[\"sh\",\"-c\",\"exit 1\"]}]}}}}'"}
            </span>
            {"\n\nkubectl get pods -l app=web"}
            <span className="c">{"         # new pod stalls; old pods stay Running"}</span>
            {"\nkubectl describe pod "}
            {"<broken-pod>"}
            <span className="c">{"     # read Events (and logs --previous for CrashLoopBackOff)"}</span>
            {"\nkubectl rollout undo deployment/web\n"}
            {"kubectl rollout status deployment/web"}
          </code>
        </pre>
        <h4>4. Scale and clean up</h4>
        <pre>
          <code>
            {"kubectl scale deployment/web --replicas=4\n"}
            {"kubectl get pods -l app=web\n\n"}
            {"minikube stop"}
            <span className="c">{"     # pause cluster, keep state"}</span>
            {"\nminikube delete"}
            <span className="c">{"   # remove cluster completely"}</span>
          </code>
        </pre>
        <Callout kind="note" title="Alternative: kind (Kubernetes IN Docker)">
          <p>
            If you want fast, disposable or multi-node clusters (for example in CI), install{" "}<code>kind</code>{" "}
            instead:{" "}<code>brew install kind &amp;&amp; kind create cluster</code>{" "}(and{" "}
            <code>kind delete cluster</code>{" "}when done).{" "}<code>minikube</code>{" "}is usually friendlier first up
            because{" "}<code>minikube service</code>{" "}handles macOS Docker tunnels automatically.
          </p>
        </Callout>
      </Prose>
    ),
  },
  {
    id: "glossary",
    title: "Glossary",
    description:
      "Concise definitions of core Kubernetes terms from cluster, control plane, etcd, and pods to probes, rolling updates, OOMKilled, HPA, PDBs, and taints.",
    body: (
      <Prose>
        <dl>
          <dt>Cluster</dt>
          <dd>The control plane plus all worker nodes acting together as one container platform.</dd>
          <dt>Node</dt>
          <dd>A physical or virtual worker machine where Kubernetes schedules and runs pods.</dd>
          <dt>Control plane</dt>
          <dd>The brain of the cluster (API server, etcd, scheduler, controller manager) that maintains desired state.</dd>
          <dt>API server</dt>
          <dd>The front door (kube-apiserver) that validates, serves, and persists every cluster read and write.</dd>
          <dt>etcd</dt>
          <dd>Distributed key-value store holding all Kubernetes objects and cluster state.</dd>
          <dt>Scheduler</dt>
          <dd>Control-plane component (kube-scheduler) that filters and scores nodes to place Pending pods.</dd>
          <dt>Controller</dt>
          <dd>Control loop watching one resource type and nudging actual state toward desired state.</dd>
          <dt>kubelet</dt>
          <dd>Agent on every node that starts containers, runs probes, and reports pod and node health.</dd>
          <dt>kube-proxy</dt>
          <dd>Node network agent maintaining forwarding rules from Service ClusterIPs to healthy pod IPs.</dd>
          <dt>Pod</dt>
          <dd>Smallest deployable unit: one or more co-located containers sharing an IP address and volumes.</dd>
          <dt>Container</dt>
          <dd>A running instance of an image inside a pod, isolated with its own filesystem and process tree.</dd>
          <dt>ReplicaSet</dt>
          <dd>Controller that keeps a fixed number of identical pods running from one pod template.</dd>
          <dt>Deployment</dt>
          <dd>Controller managing ReplicaSets to deliver declarative rolling updates and rollbacks.</dd>
          <dt>Desired state</dt>
          <dd>The target specification you declare in YAML (replicas, image, probes, ports) for controllers to enforce.</dd>
          <dt>Reconcile loop</dt>
          <dd>Continuous observe → diff → act cycle controllers run so reality converges on desired state.</dd>
          <dt>Label</dt>
          <dd>
            Key-value tag on an object (such as{" "}<code>app: web</code>) used to group and match resources.
          </dd>
          <dt>Selector</dt>
          <dd>Label filter on a Service, Deployment, or PDB that picks which pods it owns or routes to.</dd>
          <dt>Service</dt>
          <dd>Stable virtual IP and internal DNS name balancing traffic across Ready pods matching its selector.</dd>
          <dt>Endpoint</dt>
          <dd>A backing Ready pod IP and port listed in a Service’s EndpointSlices.</dd>
          <dt>Ingress</dt>
          <dd>HTTP/HTTPS routing rules mapping hostnames and URL paths to Services, enforced by an Ingress controller.</dd>
          <dt>Request</dt>
          <dd>Guaranteed CPU or memory reserved for a container; used by the scheduler and HPA percentages.</dd>
          <dt>Limit</dt>
          <dd>Maximum CPU or memory a container may use; CPU is throttled, memory triggers OOMKilled.</dd>
          <dt>Pending</dt>
          <dd>Pod status while waiting for the scheduler to find a node or for a PVC to bind.</dd>
          <dt>Readiness probe</dt>
          <dd>Check telling Kubernetes whether a container is ready to receive Service traffic.</dd>
          <dt>Liveness probe</dt>
          <dd>Check telling kubelet whether a container is healthy or stuck and needs a restart.</dd>
          <dt>Rolling update</dt>
          <dd>Gradual Deployment rollout replacing old pods with new ones without dropping the app.</dd>
          <dt>maxSurge</dt>
          <dd>Maximum extra pods above desired replicas allowed temporarily during a rolling update.</dd>
          <dt>maxUnavailable</dt>
          <dd>Maximum pods allowed to be unavailable during a rolling update.</dd>
          <dt>CrashLoopBackOff</dt>
          <dd>Status when a container repeatedly starts and exits, pausing with exponential backoff between restarts.</dd>
          <dt>OOMKilled</dt>
          <dd>Kernel termination (exit code 137) when a container exceeds its memory limit.</dd>
          <dt>HPA</dt>
          <dd>HorizontalPodAutoscaler: adjusts pod replicas automatically from CPU, memory, or custom metrics.</dd>
          <dt>Cluster autoscaler</dt>
          <dd>Node scaler that adds nodes when pods are Pending for capacity and removes idle nodes later.</dd>
          <dt>PodDisruptionBudget</dt>
          <dd>Policy setting minimum available or maximum unavailable pods during voluntary evictions like drain.</dd>
          <dt>Cordon</dt>
          <dd>
            Marking a node{" "}<code>SchedulingDisabled</code>{" "}so new pods won’t land there while existing pods stay.
          </dd>
          <dt>Drain</dt>
          <dd>Cordoning a node and gracefully evicting its pods (respecting PDBs) before maintenance.</dd>
          <dt>Taint</dt>
          <dd>Property on a node that repels pods unless they carry a matching toleration.</dd>
          <dt>Toleration</dt>
          <dd>Pod setting permitting scheduling onto (or remaining on) a node with a matching taint.</dd>
          <dt>Namespace</dt>
          <dd>Virtual cluster partition isolating object names, quotas, and access permissions.</dd>
          <dt>Manifest</dt>
          <dd>YAML or JSON file declaring Kubernetes objects to apply to the API server.</dd>
        </dl>
      </Prose>
    ),
  },
];

export const quiz: QuizQuestion[] = [
  {
    label: "Reconciliation",
    question:
      "A Deployment specifies 3 replicas of web. You delete one pod with kubectl delete pod, and seconds later a new pod appears. Why, and what reduces the count to 2?",
    options: [
      {
        text: "kubelet restarts deleted pods automatically; deleting a node stops it",
        why: "kubelet only restarts crashing containers inside an existing pod, not deleted pod objects. Removing a node leaves desired replicas at 3 so the replacement just moves elsewhere.",
      },
      {
        text: "The ReplicaSet controller saw 2 pods instead of 3 and created a replacement; updating Deployment replicas to 2 reduces it",
        why: "Deleting a pod changes reality, not desired state. The ReplicaSet controller reconciles actual (2) back to desired (3); you must lower spec.replicas on the Deployment.",
        right: true,
      },
      {
        text: "etcd restores deleted pod records; deleting the ReplicaSet stops it",
        why: "etcd holds desired state rather than resurrecting deleted pods, and deleting a Deployment’s ReplicaSet just causes the Deployment controller to recreate it.",
      },
    ],
  },
  {
    label: "Scheduling",
    question:
      "Your 3 worker nodes sit at only 15% actual CPU usage, yet a new pod stays Pending with FailedScheduling: Insufficient cpu. What is the scheduler checking?",
    options: [
      {
        text: "Allocatable node CPU minus the sum of CPU requests already promised to scheduled pods",
        why: "kube-scheduler reserves capacity based on pod requests, not live utilisation. Over-sized requests lock up CPU on paper even while containers sit mostly idle.",
        right: true,
      },
      {
        text: "Each node’s sum of CPU limits, which cannot exceed physical cores",
        why: "CPU limits are enforced at runtime via throttling and can exceed node cores across pods; only requests count toward scheduling capacity.",
      },
      {
        text: "Average CPU usage reported by Metrics Server over the last 5 minutes",
        why: "Default scheduling relies on static resource requests declared in pod specs, not real-time Metrics Server readings.",
      },
    ],
  },
  {
    label: "Rollouts",
    question:
      "A Deployment has 3 healthy v1 pods and rolls out a broken v2 image that crashes on startup, with maxSurge: 1 and maxUnavailable: 0. Assuming spare node capacity, what do users see?",
    options: [
      {
        text: "A full outage once all 3 pods swap onto v2 and enter CrashLoopBackOff",
        why: "With maxUnavailable: 0, the Deployment controller cannot terminate any healthy v1 pod until a v2 pod becomes Ready.",
      },
      {
        text: "Roughly a third of requests fail because the surging v2 pod receives traffic",
        why: "A crashing v2 pod never passes readiness, so Service endpoints exclude it and send all traffic to the 3 healthy v1 pods.",
      },
      {
        text: "No outage: 1 failing v2 pod stalls the rollout while all 3 v1 pods keep serving",
        why: "maxSurge: 1 allows 1 v2 pod to start, and maxUnavailable: 0 holds all 3 v1 pods until v2 is Ready. The rollout stalls safely until you run rollout undo.",
        right: true,
      },
    ],
  },
  {
    label: "Probes",
    question:
      "A web server needs 4 seconds after starting to load routes, and its Deployment has no readinessProbe configured. What happens to traffic during a rolling update?",
    options: [
      {
        text: "Requests hit each new pod as soon as its container starts and fail during those 4 seconds",
        why: "Without a readiness probe, Kubernetes treats a running container as Ready immediately, adding its IP to Service endpoints before the process is listening.",
        right: true,
      },
      {
        text: "Kubernetes waits a default 30-second warmup before sending traffic to any new pod",
        why: "30 seconds is the default termination grace period on shutdown, not a startup delay; without a readiness probe, endpoints include the pod right away.",
      },
      {
        text: "kube-proxy queues requests for new pods until port 80 begins accepting connections",
        why: "kube-proxy routes packets directly from Service EndpointSlices without buffering; connections to an unready port are refused.",
      },
    ],
  },
  {
    label: "Node failure",
    question:
      "A Deployment runs 3 replicas spread across 3 nodes. Node 1 loses power abruptly. What happens over the next few minutes?",
    options: [
      {
        text: "Nothing happens until an operator deletes Node 1 from the cluster",
        why: "Once heartbeats stop, Kubernetes marks Node 1 NotReady and replaces its lost pods automatically without operator intervention.",
      },
      {
        text: "Node 1 becomes NotReady (~40 s), then after the eviction timeout (~5 min) the ReplicaSet schedules a replacement on Node 2 or 3",
        why: "Because the node vanished silently, the control plane waits through node-monitor-grace-period (~40 s) and the NotReady eviction timeout (~5 min) before evicting the pod and scheduling a new one (compressed to seconds in the Cluster Lab).",
        right: true,
      },
      {
        text: "All 3 pods are restarted across Nodes 2 and 3 to rebalance the Deployment",
        why: "Healthy pods on Nodes 2 and 3 keep serving uninterrupted; only the pod lost on Node 1 is replaced.",
      },
    ],
  },
  {
    label: "Disruptions",
    question:
      "A Deployment has 3 Ready replicas and a PodDisruptionBudget with minAvailable: 3. You run kubectl drain node-1 (which holds one of the pods). What happens?",
    options: [
      {
        text: "node-1 drains immediately and a replacement pod boots afterwards",
        why: "kubectl drain uses the Eviction API, which checks the PDB before evicting. With 3 Ready and minAvailable: 3, allowed disruptions is 0.",
      },
      {
        text: "node-1 is cordoned, then drain hangs because the PDB allows zero disruptions",
        why: "drain marks node-1 unschedulable and keeps retrying the eviction, which fails because dropping to 2 Ready pods would violate minAvailable: 3. Raise replicas to 4 or lower minAvailable to 2.",
        right: true,
      },
      {
        text: "kubectl drain ignores PodDisruptionBudgets unless --strict is passed",
        why: "kubectl drain respects PDBs by default through the Eviction API; only direct kubectl delete pod bypasses PDB protection.",
      },
    ],
  },
];
