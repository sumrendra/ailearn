/**
 * The lab's kubectl prompt: read commands go to K8sCluster.kubectl(); a small set of everyday write
 * commands (scale, set image, rollout undo, delete, cordon/drain, autoscale, expose, create) are parsed
 * here and mapped onto the cluster's mutators, with kubectl-style replies.
 */
import type { K8sCluster } from "./cluster.ts";
import type { ServiceType } from "./types.ts";

export interface CommandResult {
  output: string;
  /** True when the command changed the cluster. */
  changed: boolean;
}

export const COMMAND_HELP = `Read:   get pods [-o wide] | get nodes | get deploy | get rs | get svc | get endpoints | get hpa | get pdb | get events
        describe pod <name> | describe svc <name> | top pods | top nodes | rollout status deployment/<name>
Change: scale deployment/<name> --replicas=<n>
        set image deployment/<name> <container>=<image>
        set selector svc/<name> app=<label>
        rollout undo deployment/<name>
        delete pod|deployment|svc|hpa|pdb <name>
        cordon|uncordon|drain <node>
        autoscale deployment <name> --min=<n> --max=<n> --cpu-percent=<n>
        create deployment <name> --image=<image> [--replicas=<n>]
        expose deployment <name> --port=80 [--type=LoadBalancer]
        create pdb <name> --selector=app=<name> --min-available=<n>`;

const DEPLOY = /^(?:deployment|deployments|deploy)(?:\.apps)?$/;

/** Splits "deployment/web" or ["deployment", "web"] into a name, if the kind matches. */
function target(words: string[], kind: RegExp): { name: string; rest: string[] } | null {
  const [a, b, ...rest] = words;
  if (!a) return null;
  if (a.includes("/")) {
    const [k, n] = a.split("/");
    return kind.test(k) && n ? { name: n, rest: b ? [b, ...rest] : rest } : null;
  }
  return kind.test(a) && b ? { name: b, rest } : null;
}

function flags(words: string[]): Map<string, string> {
  const out = new Map<string, string>();
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (!w.startsWith("--")) continue;
    const eq = w.indexOf("=");
    if (eq > 0) out.set(w.slice(2, eq), w.slice(eq + 1));
    else if (words[i + 1] && !words[i + 1].startsWith("--")) out.set(w.slice(2), words[++i]);
    else out.set(w.slice(2), "true");
  }
  return out;
}

function intFlag(f: Map<string, string>, key: string): number | null {
  const v = f.get(key);
  if (v == null || !/^\d+$/.test(v)) return null;
  return Number(v);
}

const fail = (msg: string): CommandResult => ({ output: `error: ${msg}`, changed: false });
const done = (err: string | null, ok: string): CommandResult => (err ? fail(err) : { output: ok, changed: true });

export function runCommand(cluster: K8sCluster, input: string): CommandResult {
  const line = input.trim().replace(/^kubectl\s+/, "").replace(/\s+/g, " ");
  if (!line) return { output: "", changed: false };
  if (line === "help" || line === "--help" || line === "-h") return { output: COMMAND_HELP, changed: false };
  const words = line.split(" ");
  const [verb, ...args] = words;

  switch (verb) {
    case "scale": {
      const t = target(args, DEPLOY);
      const n = intFlag(flags(args), "replicas");
      if (!t || n == null) return fail("usage: scale deployment/<name> --replicas=<n>");
      return done(cluster.scale(t.name, n), `deployment.apps/${t.name} scaled`);
    }
    case "set": {
      if (args[0] === "selector") {
        const t = target(args.slice(1), /^(?:svc|service|services)$/);
        const sel = t?.rest.find((w) => w.includes("="));
        if (!t || !sel || !sel.startsWith("app=")) return fail("usage: set selector svc/<name> app=<label>");
        return done(cluster.setSelector(t.name, sel), `service/${t.name} selector updated`);
      }
      if (args[0] !== "image") return fail('only "set image" and "set selector" are supported');
      const t = target(args.slice(1), DEPLOY);
      const pair = t?.rest.find((w) => w.includes("="));
      const image = pair?.split("=")[1];
      if (!t || !image) return fail("usage: set image deployment/<name> <container>=<image>");
      return done(cluster.setImage(t.name, image), `deployment.apps/${t.name} image updated`);
    }
    case "rollout": {
      if (args[0] === "undo") {
        const t = target(args.slice(1), DEPLOY);
        if (!t) return fail("usage: rollout undo deployment/<name>");
        return done(cluster.rollback(t.name), `deployment.apps/${t.name} rolled back`);
      }
      return { output: cluster.kubectl(line), changed: false };
    }
    case "delete": {
      const [kind, name] = args;
      if (!kind || !name) return fail("usage: delete pod|deployment|svc|hpa|pdb <name>");
      if (kind === "pod" || kind === "pods" || kind === "po") return done(cluster.deletePod(name), `pod "${name}" deleted`);
      if (DEPLOY.test(kind)) return done(cluster.deleteDeployment(name), `deployment.apps "${name}" deleted`);
      if (kind === "svc" || kind === "service" || kind === "services") return done(cluster.deleteService(name), `service "${name}" deleted`);
      if (kind === "hpa" || kind === "horizontalpodautoscaler") return done(cluster.deleteHpa(name), `horizontalpodautoscaler.autoscaling "${name}" deleted`);
      if (kind === "pdb" || kind === "poddisruptionbudget") return done(cluster.deletePdb(name), `poddisruptionbudget.policy "${name}" deleted`);
      return fail(`the lab can't delete "${kind}"`);
    }
    case "cordon":
    case "uncordon": {
      const name = args[0]?.replace(/^node\//, "");
      if (!name) return fail(`usage: ${verb} <node>`);
      return done(verb === "cordon" ? cluster.cordon(name) : cluster.uncordon(name), `node/${name} ${verb}ed`);
    }
    case "drain": {
      const name = args[0]?.replace(/^node\//, "");
      if (!name) return fail("usage: drain <node>");
      return done(cluster.drain(name), `node/${name} cordoned\nevicting pods from node/${name}: watch the board and the events`);
    }
    case "autoscale": {
      const t = target(args, DEPLOY);
      const f = flags(args);
      const min = intFlag(f, "min") ?? 1;
      const max = intFlag(f, "max");
      const cpu = intFlag(f, "cpu-percent") ?? 80;
      if (!t || max == null) return fail("usage: autoscale deployment <name> --min=<n> --max=<n> --cpu-percent=<n>");
      return done(cluster.createHpa({ deployment: t.name, min, max, targetCpu: cpu }), `horizontalpodautoscaler.autoscaling/${t.name} autoscaled`);
    }
    case "expose": {
      const t = target(args, DEPLOY);
      const f = flags(args);
      const type = (f.get("type") ?? "ClusterIP") as ServiceType;
      if (!t) return fail("usage: expose deployment <name> --port=80 [--type=LoadBalancer]");
      if (!["ClusterIP", "NodePort", "LoadBalancer"].includes(type)) return fail(`unsupported service type "${type}"`);
      return done(
        cluster.createService({ name: f.get("name") ?? t.name, selector: t.name, type, port: intFlag(f, "port") ?? 80, rps: 60 }),
        `service/${f.get("name") ?? t.name} exposed`,
      );
    }
    case "create": {
      const [kind, name, ...rest] = args;
      const f = flags(rest);
      if (kind && DEPLOY.test(kind)) {
        const image = f.get("image");
        if (!name || !image) return fail("usage: create deployment <name> --image=<image> [--replicas=<n>]");
        return done(cluster.createDeployment({ name, image, replicas: intFlag(f, "replicas") ?? 1 }), `deployment.apps/${name} created`);
      }
      if (kind === "pdb" || kind === "poddisruptionbudget") {
        const sel = f.get("selector")?.replace(/^app=/, "");
        const min = intFlag(f, "min-available");
        if (!name || !sel || min == null) return fail("usage: create pdb <name> --selector=app=<name> --min-available=<n>");
        return done(cluster.createPdb({ name, deployment: sel, minAvailable: min }), `poddisruptionbudget.policy/${name} created`);
      }
      return fail("the lab can create: deployment, pdb");
    }
    case "apply":
      return fail("the lab has no files to apply: use create, expose, scale and set image, or the buttons");
    default:
      return { output: cluster.kubectl(line), changed: false };
  }
}
