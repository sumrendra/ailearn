import type { KubectlContext, LogEvent } from "./types.ts";

export function formatAge(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  return `${Math.floor(s / 3600)}h`;
}

function formatTable(headers: string[], rows: string[][]): string {
  const widths = headers.map((h, i) => {
    let max = h.length;
    for (const r of rows) {
      if ((r[i] ?? "").length > max) max = r[i].length;
    }
    return max;
  });
  const formatRow = (cols: string[]): string =>
    cols
      .map((col, i) => (i === cols.length - 1 ? col : col.padEnd(widths[i] + 3, " ")))
      .join("");
  return [formatRow(headers), ...rows.map(formatRow)].join("\n");
}

function objectPrefix(kind: LogEvent["kind"]): string {
  switch (kind) {
    case "Pod":
      return "pod";
    case "Deployment":
      return "deployment";
    case "ReplicaSet":
      return "replicaset";
    case "Node":
      return "node";
    case "Service":
      return "service";
    case "HorizontalPodAutoscaler":
      return "horizontalpodautoscaler";
    case "PodDisruptionBudget":
      return "poddisruptionbudget";
    case "Cluster":
      return "cluster";
  }
}

function eventSource(kind: LogEvent["kind"], reason: string): string {
  if (reason === "FailedScheduling" || reason === "Scheduled") return "default-scheduler";
  if (reason === "ScalingReplicaSet") return "deployment-controller";
  if (reason === "SuccessfulCreate" || reason === "SuccessfulDelete") return "replicaset-controller";
  if (reason === "SuccessfulRescale") return "horizontal-pod-autoscaler";
  if (reason === "NodeNotReady" || reason === "NodeReady") return "node-controller";
  if (kind === "Pod") return "kubelet";
  return "controller-manager";
}

function formatServicePort(port: number, type: string): string {
  if (type === "NodePort" || type === "LoadBalancer") {
    const nodePort = 30000 + (port % 2767);
    return `${port}:${nodePort}/TCP`;
  }
  return `${port}/TCP`;
}

function unknownCmd(raw: string): string {
  return (
    `error: unknown command "${raw}". ` +
    "Supported commands: get (pods [-o wide], nodes, deploy, rs, svc, endpoints, hpa, pdb, events), " +
    "describe pod|svc <name>, top (pods, nodes), rollout status deployment/<name>."
  );
}

export function formatKubectl(ctx: KubectlContext, rawCommand: string): string {
  const trimmed = rawCommand.trim();
  if (!trimmed) return unknownCmd(rawCommand);

  const tokens = trimmed.split(/\s+/);
  if (tokens[0] === "kubectl") tokens.shift();
  if (!tokens.length) return unknownCmd(rawCommand);

  const verb = tokens[0];
  if (verb === "get") {
    return handleGet(ctx, tokens.slice(1), trimmed);
  }
  if (verb === "describe") {
    return handleDescribe(ctx, tokens.slice(1), trimmed);
  }
  if (verb === "top") {
    return handleTop(ctx, tokens.slice(1), trimmed);
  }
  if (verb === "rollout") {
    return handleRollout(ctx, tokens.slice(1), trimmed);
  }
  return unknownCmd(trimmed);
}

function handleGet(ctx: KubectlContext, args: string[], raw: string): string {
  if (!args.length) return unknownCmd(raw);
  let wide = false;
  const positional: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "-o" && args[i + 1] === "wide") {
      wide = true;
      i++;
    } else if (a === "-o=wide") {
      wide = true;
    } else if (a.startsWith("-")) {
      return unknownCmd(raw);
    } else {
      positional.push(a);
    }
  }
  const kind = positional[0];
  const nameFilter = positional[1];
  if (!kind || positional.length > 2) return unknownCmd(raw);

  switch (kind) {
    case "pod":
    case "pods":
    case "po": {
      const pods = nameFilter ? ctx.pods.filter(p => p.name === nameFilter) : ctx.pods;
      if (nameFilter && !pods.length) {
        return `Error from server (NotFound): pods "${nameFilter}" not found`;
      }
      if (!pods.length) return "No resources found in default namespace.";
      if (wide) {
        return formatTable(
          ["NAME", "READY", "STATUS", "RESTARTS", "AGE", "IP", "NODE", "NOMINATED NODE", "READINESS GATES"],
          pods.map(p => [
            p.name,
            p.ready ? "1/1" : "0/1",
            p.status,
            String(p.restarts),
            formatAge(p.age),
            p.ip ?? "<none>",
            p.node ?? "<none>",
            "<none>",
            "<none>",
          ]),
        );
      }
      return formatTable(
        ["NAME", "READY", "STATUS", "RESTARTS", "AGE"],
        pods.map(p => [p.name, p.ready ? "1/1" : "0/1", p.status, String(p.restarts), formatAge(p.age)]),
      );
    }
    case "node":
    case "nodes":
    case "no": {
      if (wide) return unknownCmd(raw);
      const nodes = nameFilter ? ctx.nodes.filter(n => n.name === nameFilter) : ctx.nodes;
      if (nameFilter && !nodes.length) {
        return `Error from server (NotFound): nodes "${nameFilter}" not found`;
      }
      if (!nodes.length) return "No resources found";
      return formatTable(
        ["NAME", "STATUS", "ROLES", "AGE", "VERSION"],
        nodes.map(n => [
          n.name,
          n.cordoned ? `${n.status},SchedulingDisabled` : n.status,
          "worker",
          formatAge(n.age),
          "v1.31.0",
        ]),
      );
    }
    case "deploy":
    case "deployment":
    case "deployments": {
      if (wide) return unknownCmd(raw);
      const deps = nameFilter ? ctx.deployments.filter(d => d.name === nameFilter) : ctx.deployments;
      if (nameFilter && !deps.length) {
        return `Error from server (NotFound): deployments.apps "${nameFilter}" not found`;
      }
      if (!deps.length) return "No resources found in default namespace.";
      return formatTable(
        ["NAME", "READY", "UP-TO-DATE", "AVAILABLE", "AGE"],
        deps.map(d => [
          d.name,
          `${d.readyReplicas}/${d.replicas}`,
          String(d.updatedReplicas),
          String(d.availableReplicas),
          formatAge(d.age),
        ]),
      );
    }
    case "rs":
    case "replicaset":
    case "replicasets": {
      if (wide) return unknownCmd(raw);
      const rss = nameFilter ? ctx.replicaSets.filter(r => r.name === nameFilter) : ctx.replicaSets;
      if (nameFilter && !rss.length) {
        return `Error from server (NotFound): replicasets.apps "${nameFilter}" not found`;
      }
      if (!rss.length) return "No resources found in default namespace.";
      return formatTable(
        ["NAME", "DESIRED", "CURRENT", "READY", "AGE"],
        rss.map(r => [r.name, String(r.desired), String(r.current), String(r.ready), formatAge(r.age)]),
      );
    }
    case "svc":
    case "service":
    case "services": {
      if (wide) return unknownCmd(raw);
      const svcs = nameFilter ? ctx.services.filter(s => s.name === nameFilter) : ctx.services;
      if (nameFilter && !svcs.length) {
        return `Error from server (NotFound): services "${nameFilter}" not found`;
      }
      if (!svcs.length) return "No resources found in default namespace.";
      return formatTable(
        ["NAME", "TYPE", "CLUSTER-IP", "EXTERNAL-IP", "PORT(S)", "AGE"],
        svcs.map(s => [
          s.name,
          s.type,
          s.clusterIp,
          s.externalIp ?? "<none>",
          formatServicePort(s.port, s.type),
          formatAge(s.age),
        ]),
      );
    }
    case "hpa":
    case "hpas":
    case "horizontalpodautoscaler":
    case "horizontalpodautoscalers": {
      if (wide) return unknownCmd(raw);
      const hpas = nameFilter ? ctx.hpas.filter(h => h.name === nameFilter) : ctx.hpas;
      if (nameFilter && !hpas.length) {
        return `Error from server (NotFound): horizontalpodautoscalers.autoscaling "${nameFilter}" not found`;
      }
      if (!hpas.length) return "No resources found in default namespace.";
      return formatTable(
        ["NAME", "REFERENCE", "TARGETS", "MINPODS", "MAXPODS", "REPLICAS", "AGE"],
        hpas.map(h => [
          h.name,
          `Deployment/${h.deployment}`,
          `cpu: ${h.currentUtil === null ? "<unknown>" : `${Math.round(h.currentUtil)}%`}/${h.targetCpu}%`,
          String(h.min),
          String(h.max),
          String(h.currentReplicas),
          formatAge(h.age),
        ]),
      );
    }
    case "pdb":
    case "pdbs":
    case "poddisruptionbudget":
    case "poddisruptionbudgets": {
      if (wide) return unknownCmd(raw);
      const pdbs = nameFilter ? ctx.pdbs.filter(p => p.name === nameFilter) : ctx.pdbs;
      if (nameFilter && !pdbs.length) {
        return `Error from server (NotFound): poddisruptionbudgets.policy "${nameFilter}" not found`;
      }
      if (!pdbs.length) return "No resources found in default namespace.";
      return formatTable(
        ["NAME", "MIN AVAILABLE", "MAX UNAVAILABLE", "ALLOWED DISRUPTIONS", "AGE"],
        pdbs.map(p => [
          p.name,
          String(p.minAvailable),
          "N/A",
          String(p.disruptionsAllowed),
          formatAge(p.age),
        ]),
      );
    }
    case "ep":
    case "endpoints": {
      if (wide) return unknownCmd(raw);
      const svcs = nameFilter ? ctx.services.filter(s => s.name === nameFilter) : ctx.services;
      if (nameFilter && !svcs.length) {
        return `Error from server (NotFound): endpoints "${nameFilter}" not found`;
      }
      if (!svcs.length) return "No resources found in default namespace.";
      return [
        "Warning: v1 Endpoints is deprecated in v1.33+; use discovery.k8s.io/v1 EndpointSlice",
        formatTable(
          ["NAME", "ENDPOINTS", "AGE"],
          svcs.map(s => [s.name, endpointList(ctx, s.endpoints, s.port), formatAge(s.age)]),
        ),
      ].join("\n");
    }
    case "event":
    case "events":
    case "ev": {
      if (wide || nameFilter) return unknownCmd(raw);
      if (!ctx.events.length) return "No resources found in default namespace.";
      return formatTable(
        ["LAST SEEN", "TYPE", "REASON", "OBJECT", "MESSAGE"],
        ctx.events.map(e => [
          formatAge(ctx.t - e.t),
          e.level === "warn" || e.level === "bad" ? "Warning" : "Normal",
          e.reason,
          `${objectPrefix(e.kind)}/${e.object}`,
          e.msg,
        ]),
      );
    }
    default:
      return unknownCmd(raw);
  }
}

/** "10.244.1.5:80,10.244.2.3:80 + 1 more..." like kubectl, or <none> when no Ready pod matches. */
function endpointList(ctx: KubectlContext, podNames: string[], port: number): string {
  const addrs = podNames
    .map(n => ctx.pods.find(p => p.name === n)?.ip)
    .filter((ip): ip is string => Boolean(ip))
    .map(ip => `${ip}:${port}`);
  if (!addrs.length) return "<none>";
  return addrs.length > 3 ? `${addrs.slice(0, 3).join(",")} + ${addrs.length - 3} more...` : addrs.join(",");
}

function describeService(ctx: KubectlContext, name: string): string {
  const s = ctx.services.find(x => x.name === name);
  if (!s) return `Error from server (NotFound): services "${name}" not found`;
  const lines = [
    `Name:              ${s.name}`,
    `Namespace:         default`,
    `Selector:          app=${s.selector}`,
    `Type:              ${s.type}`,
    `IP:                ${s.clusterIp}`,
  ];
  if (s.externalIp) lines.push(`LoadBalancer Ingress:  ${s.externalIp}`);
  lines.push(
    `Port:              <unset>  ${s.port}/TCP`,
    `TargetPort:        ${s.port}/TCP`,
    `Endpoints:         ${endpointList(ctx, s.endpoints, s.port)}`,
  );
  const evs = ctx.events.filter(e => e.kind === "Service" && e.object === s.name);
  lines.push(`Events:            ${evs.length ? "" : "<none>"}`);
  for (const e of evs) lines.push(`  ${e.level === "warn" || e.level === "bad" ? "Warning" : "Normal"}  ${e.reason}  ${formatAge(ctx.t - e.t)}  ${e.msg}`);
  return lines.join("\n");
}

function handleDescribe(ctx: KubectlContext, args: string[], raw: string): string {
  if (args.length !== 2) return unknownCmd(raw);
  const [kind, name] = args;
  if (kind === "svc" || kind === "service" || kind === "services") return describeService(ctx, name);
  if (kind !== "pod" && kind !== "pods" && kind !== "po") return unknownCmd(raw);

  const pod = ctx.pods.find(p => p.name === name);
  if (!pod) {
    return `Error from server (NotFound): pods "${name}" not found`;
  }

  const lines = [
    `Name:             ${pod.name}`,
    `Namespace:        default`,
    `Node:             ${pod.node ?? "<none>"}`,
    `Status:           ${pod.phase}`,
    `Pod Status:       ${pod.status}`,
    `IP:               ${pod.ip ?? "<none>"}`,
    `Labels:           app=${pod.deployment}`,
    `Controlled By:    ReplicaSet/${pod.replicaSet}`,
    `Containers:`,
    `  ${pod.deployment}:`,
    `    Image:          ${pod.image}`,
    `    Ready:          ${pod.ready}`,
    `    Restart Count:  ${pod.restarts}`,
    ...(pod.lastState
      ? [
          `    Last State:     Terminated`,
          `      Reason:       ${pod.lastState.reason}`,
          `      Exit Code:    ${pod.lastState.exitCode}`,
        ]
      : []),
    `    Requests:       cpu=${pod.requests.cpu}m, memory=${pod.requests.memory}Mi`,
    `    Limits:         ${pod.limits ? `cpu=${pod.limits.cpu}m, memory=${pod.limits.memory}Mi` : "<none>"}`,
    ...(pod.livenessProbe ? [`    Liveness:       http-get http://:80/livez delay=0s period=10s #failure=3`] : []),
    ...(pod.readinessProbe ? [`    Readiness:      http-get http://:80/ready delay=0s period=5s #failure=3`] : []),
    ...(pod.startupProbe ? [`    Startup:        http-get http://:80/livez delay=0s period=5s #failure=12`] : []),
    ...(pod.preStopS > 0 ? [`    PreStop:        exec [sleep ${pod.preStopS}]`] : []),
  ];
  if (pod.reason) {
    lines.push(`Reason:           ${pod.reason}`);
  }

  const podEvents = ctx.events.filter(e => e.kind === "Pod" && e.object === pod.name);
  lines.push("Events:");
  if (!podEvents.length) {
    lines.push("  <none>");
  } else {
    const table = formatTable(
      ["Type", "Reason", "Age", "From", "Message"],
      podEvents.map(e => [
        e.level === "warn" || e.level === "bad" ? "Warning" : "Normal",
        e.reason,
        formatAge(ctx.t - e.t),
        eventSource(e.kind, e.reason),
        e.msg,
      ]),
    );
    for (const row of table.split("\n")) {
      lines.push(`  ${row}`);
    }
  }
  return lines.join("\n");
}

function handleTop(ctx: KubectlContext, args: string[], raw: string): string {
  if (args.length !== 1) return unknownCmd(raw);
  const kind = args[0];
  if (kind === "pod" || kind === "pods" || kind === "po") {
    const running = ctx.pods.filter(p => p.node !== null && p.phase === "Running");
    if (!running.length) return "error: metrics not available yet";
    return formatTable(
      ["NAME", "CPU(cores)", "MEMORY(bytes)"],
      running.map(p => [p.name, `${Math.round(p.cpu)}m`, `${Math.round(p.memory)}Mi`]),
    );
  }
  if (kind === "node" || kind === "nodes" || kind === "no") {
    if (!ctx.nodes.length) return "error: metrics not available yet";
    return formatTable(
      ["NAME", "CPU(cores)", "CPU%", "MEMORY(bytes)", "MEMORY%"],
      ctx.nodes.map(n => {
        if (n.status === "NotReady") {
          return [n.name, "<unknown>", "<unknown>", "<unknown>", "<unknown>"];
        }
        const cpuPct = Math.round((n.used.cpu / n.allocatable.cpu) * 100);
        const memPct = Math.round((n.used.memory / n.allocatable.memory) * 100);
        return [n.name, `${Math.round(n.used.cpu)}m`, `${cpuPct}%`, `${Math.round(n.used.memory)}Mi`, `${memPct}%`];
      }),
    );
  }
  return unknownCmd(raw);
}

function handleRollout(ctx: KubectlContext, args: string[], raw: string): string {
  if (args[0] !== "status") return unknownCmd(raw);
  let targetName: string | null = null;
  if (args.length === 2) {
    const slash = args[1].indexOf("/");
    if (slash > 0) {
      const kind = args[1].slice(0, slash);
      if (kind === "deployment" || kind === "deploy" || kind === "deployments") {
        targetName = args[1].slice(slash + 1);
      }
    }
  } else if (args.length === 3) {
    const kind = args[1];
    if (kind === "deployment" || kind === "deploy" || kind === "deployments") {
      targetName = args[2];
    }
  }
  if (!targetName) return unknownCmd(raw);
  const deploy = ctx.deployments.find(d => d.name === targetName);
  if (!deploy) {
    return `Error from server (NotFound): deployments.apps "${targetName}" not found`;
  }
  return deploy.rolloutStatus;
}
