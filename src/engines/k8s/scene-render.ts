/**
 * Pure SVG renderer for the "How Kubernetes runs your app" Explain diagram (`viewBox="0 0 720 420"`).
 * Renders Control Plane (Desired ↔ Actual), Services, Nodes + Pods grid, Pending tray,
 * Event ticker, live traffic dots, focus dimming, and top status banner.
 */
import type { Theme } from "../types.ts";
import type { FocusZone, K8sSceneView, K8sTickerEvent } from "./scene.ts";
import type { DeploymentView, HpaView, NodeView, PodStatus, PodView } from "./types.ts";

const W = 720;
const H = 420;
const MONO = 'font-family="ui-monospace,SFMono-Regular,Menlo,monospace"';

const BROKEN_STATUSES = new Set<PodStatus>([
  "CrashLoopBackOff",
  "Error",
  "OOMKilled",
  "ImagePullBackOff",
  "ErrImagePull",
]);

interface BoxRect {
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const r = (n: number): number => Math.round(n * 10) / 10;

function esc(value: unknown): string {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function truncate(text: string, maxChars: number): string {
  if (maxChars <= 1) return text.slice(0, Math.max(0, maxChars));
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars - 1)}…`;
}

function podSuffix(name: string): string {
  const idx = name.lastIndexOf("-");
  return idx >= 0 ? name.slice(idx + 1) : name;
}

function shortenK8sName(name: string): string {
  const podMatch = /^(.+)-[bcdfghjklmnpqrstvwxz2456789]{10}-([bcdfghjklmnpqrstvwxz2456789]{5})$/.exec(name);
  if (podMatch) {
    return `${podMatch[1]}-…-${podMatch[2]}`;
  }
  const rsMatch = /^(.+)-[bcdfghjklmnpqrstvwxz2456789]{10}$/.exec(name);
  if (rsMatch) {
    return `${rsMatch[1]}-…${name.slice(-3)}`;
  }
  return truncate(name, 16);
}

function currentRsNameOf(d: DeploymentView): string | null {
  const byRev = d.replicaSets.filter(rs => rs.revision === d.revision);
  if (byRev.length === 1) return byRev[0].name;
  const byImg = d.replicaSets.filter(rs => rs.image === d.image);
  if (byImg.length > 0) return byImg[byImg.length - 1].name;
  return null;
}

function isDeploymentRolling(d: DeploymentView): boolean {
  if (d.rolloutComplete) return false;
  if (d.updatedReplicas < d.replicas) return true;
  return d.replicaSets.some(rs => rs.revision !== d.revision && (rs.desired > 0 || rs.pods.length > 0));
}

function wrapFocus(content: string, zone: Exclude<FocusZone, null>, activeFocus: FocusZone): string {
  if (!content) return "";
  if (activeFocus !== null && activeFocus !== zone) {
    return `<g opacity="0.35">${content}</g>`;
  }
  return content;
}

function formatSuccessRate(rate: number): string {
  if (rate >= 0.9995) return "100%";
  return `${(rate * 100).toFixed(1)}%`;
}

function formatCpuAllocatable(millicores: number): string {
  return millicores % 1000 === 0 ? String(millicores / 1000) : `${millicores}m`;
}

function formatTickerLine(ev: K8sTickerEvent): string {
  const shortObj = shortenK8sName(ev.object);
  if (ev.reason === "Scheduled") {
    const m = /\bto (node-\d+)/.exec(ev.msg);
    const dest = m ? ` → ${m[1]}` : "";
    return truncate(`${ev.reason} · ${shortObj}${dest}`, 33);
  }
  if (ev.reason === "SuccessfulCreate" || ev.reason === "SuccessfulDelete") {
    const m = /\bpod:\s*(\S+)/.exec(ev.msg);
    const target = m ? shortenK8sName(m[1]) : shortObj;
    return truncate(`${ev.reason} · ${target}`, 33);
  }
  return truncate(`${ev.reason} · ${shortObj}`, 33);
}

function formatPendingReason(raw: string | null, maxChars: number): string {
  const base = raw ?? "Waiting for scheduler";
  const compact = base.length > maxChars
    ? base.replace(" nodes are available: ", " nodes: ").replace(/\.$/, "")
    : base;
  return truncate(compact, maxChars);
}

function renderControlPlane(view: K8sSceneView, c: Theme): string {
  const { deployments, hpas, unscheduledPods, nodes } = view.snapshot;
  const allPods = [...nodes.flatMap(n => n.pods), ...unscheduledPods];

  const desiredX = 12;
  const boxY = 12;
  const boxW = 282;
  const boxH = 80;
  const actualX = 426;

  const isSteady =
    deployments.every(d => d.readyReplicas === d.replicas && d.rolloutComplete) &&
    unscheduledPods.length === 0 &&
    !nodes.some(n => n.status !== "Ready" || n.draining) &&
    !allPods.some(p => p.terminating || !p.ready);
  const reconciling = deployments.length > 0 && !isSteady;

  let out = "";
  out += `<rect x="${desiredX}" y="${boxY}" width="${boxW}" height="${boxH}" rx="9" fill="${c.surface}" stroke="${c.line}" stroke-width="1.3"/>`;
  out += `<rect x="${actualX}" y="${boxY}" width="${boxW}" height="${boxH}" rx="9" fill="${c.surface}" stroke="${c.line}" stroke-width="1.3"/>`;
  out += `<text x="${desiredX + 12}" y="31" font-size="11.5" font-weight="600" fill="${c.ink}">Desired</text>`;
  out += `<text x="${actualX + 12}" y="31" font-size="11.5" font-weight="600" fill="${c.ink}">Actual</text>`;

  // Reconcile loop in the middle (x = 294..426, center = 360)
  const loopStroke = reconciling ? c.accent : c.line;
  const loopTextFill = reconciling ? c.accent : c.muted;
  const loopSw = reconciling ? 1.8 : 1.3;
  out += `<path d="M 314 43 Q 360 31 404 42" fill="none" stroke="${loopStroke}" stroke-width="${loopSw}" stroke-linecap="round"/>`;
  out += `<polygon points="407,43 400,39 401,45" fill="${loopStroke}"/>`;
  out += `<path d="M 406 63 Q 360 75 316 64" fill="none" stroke="${loopStroke}" stroke-width="${loopSw}" stroke-linecap="round"/>`;
  out += `<polygon points="313,63 320,67 319,61" fill="${loopStroke}"/>`;
  out += `<text x="360" y="56" text-anchor="middle" font-size="8.8" font-weight="${reconciling ? "600" : "500"}" ${MONO} fill="${loopTextFill}">controllers reconcile</text>`;

  if (deployments.length === 0) {
    out += `<text x="${desiredX + 12}" y="54" font-size="10" ${MONO} fill="${c.muted}">No deployments</text>`;
    out += `<text x="${actualX + 12}" y="54" font-size="10" ${MONO} fill="${c.muted}">—</text>`;
    return out;
  }

  type ControlRow =
    | { kind: "deploy"; deploy: DeploymentView }
    | { kind: "hpa"; hpa: HpaView; deploy: DeploymentView };

  const rows: ControlRow[] = [];
  for (const d of deployments) {
    rows.push({ kind: "deploy", deploy: d });
    const hpa = hpas.find(h => h.deployment === d.name);
    if (hpa) rows.push({ kind: "hpa", hpa, deploy: d });
  }

  const maxRows = 4;
  const overflow = rows.length > maxRows ? rows.length - (maxRows - 1) : 0;
  const visibleRows = overflow > 0 ? rows.slice(0, maxRows - 1) : rows;
  const totalLines = visibleRows.length + (overflow > 0 ? 1 : 0);

  const startY = totalLines <= 2 ? 51 : totalLines === 3 ? 47 : 45;
  const stepY = totalLines <= 2 ? 18 : totalLines === 3 ? 14 : 12;
  const fs = totalLines <= 2 ? 10.5 : totalLines === 3 ? 9.8 : 9.2;

  visibleRows.forEach((row, idx) => {
    const ry = r(startY + idx * stepY);
    if (row.kind === "deploy") {
      const d = row.deploy;
      const repLabel = d.replicas === 1 ? "1 replica" : `${d.replicas} replicas`;
      const desiredLine = truncate(`${d.name} · ${repLabel} · ${d.image}`, 40);
      out += `<text x="${desiredX + 12}" y="${ry}" font-size="${fs}" ${MONO} fill="${c.ink}">${esc(desiredLine)}</text>`;

      const deployPods = allPods.filter(p => p.deployment === d.name);
      const pendingCount = unscheduledPods.filter(p => p.deployment === d.name).length;
      const brokenCount = deployPods.filter(p => !p.terminating && BROKEN_STATUSES.has(p.status)).length;
      const terminatingCount = deployPods.filter(p => p.terminating).length;
      const currentRs = currentRsNameOf(d);
      const newInFlight = currentRs
        ? deployPods.filter(p => !p.terminating && p.replicaSet === currentRs && !p.ready && p.node !== null).length
        : 0;

      const readyMismatch = d.readyReplicas !== d.replicas;
      const readyCol = readyMismatch ? c.warn : d.replicas > 0 ? c.ok : c.muted;
      const rolling = isDeploymentRolling(d);

      let tspans = `<tspan fill="${readyCol}" font-weight="${readyMismatch ? "600" : "500"}">${d.readyReplicas}/${d.replicas} ready</tspan>`;
      if (rolling && brokenCount === 0) {
        const updatingCount = newInFlight > 0
          ? newInFlight
          : Math.max(terminatingCount, Math.max(0, d.replicas - d.updatedReplicas));
        if (updatingCount > 0) {
          tspans += `<tspan fill="${c.warn}"> · ${updatingCount} updating</tspan>`;
        }
      }
      if (brokenCount > 0) {
        tspans += `<tspan fill="${c.bad}" font-weight="600"> · ${brokenCount} failing</tspan>`;
      }
      if (pendingCount > 0) {
        tspans += `<tspan fill="${c.warn}" font-weight="600"> · ${pendingCount} Pending</tspan>`;
      } else if (d.rolloutComplete && terminatingCount > 0) {
        tspans += `<tspan fill="${c.warn}"> · ${terminatingCount} term</tspan>`;
      }
      const prefixLabel = deployments.length > 1 ? `<tspan fill="${c.muted}">${esc(truncate(d.name, 9))} </tspan>` : "";
      out += `<text x="${actualX + 12}" y="${ry}" font-size="${fs}" ${MONO}>${prefixLabel}${tspans}</text>`;
    } else {
      const h = row.hpa;
      const hpaText = truncate(`HPA ${h.min}–${h.max} · CPU ${h.targetCpu}%`, 40);
      out += `<text x="${desiredX + 12}" y="${ry}" font-size="${r(Math.max(8.5, fs - 0.8))}" ${MONO} fill="${c.accent}">${esc(hpaText)}</text>`;

      const utilStr = h.currentUtil !== null ? `CPU ${h.currentUtil}%` : "CPU —";
      const utilCol = h.currentUtil !== null && h.currentUtil > h.targetCpu ? c.warn : c.muted;
      const desiredCol = h.desiredReplicas !== row.deploy.readyReplicas ? c.warn : c.muted;
      out += `<text x="${actualX + 12}" y="${ry}" font-size="${r(Math.max(8.5, fs - 0.8))}" ${MONO}><tspan fill="${utilCol}">${esc(utilStr)}</tspan><tspan fill="${desiredCol}"> · target ${h.desiredReplicas}</tspan></text>`;
    }
  });

  if (overflow > 0) {
    const ry = r(startY + visibleRows.length * stepY);
    out += `<text x="${desiredX + 12}" y="${ry}" font-size="${fs}" ${MONO} fill="${c.muted}">+${overflow} more</text>`;
    out += `<text x="${actualX + 12}" y="${ry}" font-size="${fs}" ${MONO} fill="${c.muted}">+${overflow} more</text>`;
  }

  return out;
}

function renderServices(
  view: K8sSceneView,
  c: Theme,
): { markup: string; svcPos: Map<string, BoxRect> } {
  const { services } = view.snapshot;
  const svcPos = new Map<string, BoxRect>();
  const y = 104;
  const h = 30;

  if (services.length === 0) {
    const w = 280;
    const x = r((W - w) / 2);
    const markup =
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="15" fill="${c.surface}" stroke="${c.line}" stroke-width="1.2" stroke-dasharray="4 3"/>` +
      `<text x="${W / 2}" y="123" text-anchor="middle" font-size="10" ${MONO} fill="${c.muted}">No services</text>`;
    return { markup, svcPos };
  }

  const count = services.length;
  const gap = count >= 4 ? 6 : count === 3 ? 10 : 12;
  const w = count === 1 ? 340 : (696 - (count - 1) * gap) / count;
  const startX = count === 1 ? (W - w) / 2 : 12;
  const fs = count >= 3 ? 9.2 : 10.5;
  const maxNameChars = count >= 3 ? 10 : 18;

  let markup = "";
  services.forEach((s, i) => {
    const x = r(startX + i * (w + gap));
    const rw = r(w);
    const cx = r(x + rw / 2);
    const cy = r(y + h / 2);
    svcPos.set(s.name, { x, y, w: rw, h, cx, cy });

    const rateCol = s.successRate >= 0.99 ? c.ok : s.successRate >= 0.95 ? c.warn : c.bad;
    const rateLabel = `${formatSuccessRate(s.successRate)} ok`;
    const svcLabel = `Service ${truncate(s.name, maxNameChars)} · ${Math.round(s.rps)} req/s · `;

    markup += `<rect x="${x}" y="${y}" width="${rw}" height="${h}" rx="15" fill="${c.surface}" stroke="${c.line}" stroke-width="1.3"/>`;
    markup += `<text x="${cx}" y="122.5" text-anchor="middle" font-size="${fs}" ${MONO}><tspan fill="${c.ink}">${esc(svcLabel)}</tspan><tspan fill="${rateCol}" font-weight="600">${esc(rateLabel)}</tspan></text>`;
  });

  return { markup, svcPos };
}

function renderPodChip(
  pod: PodView,
  px: number,
  py: number,
  pw: number,
  ph: number,
  deployMap: ReadonlyMap<string, DeploymentView>,
  c: Theme,
): string {
  const rx = ph < 26 ? 4 : 6;
  const x = r(px);
  const y = r(py);
  const w = r(pw);
  const h = r(ph);
  const cx = r(x + w / 2);

  const isBroken = BROKEN_STATUSES.has(pod.status);
  const isTerminating = pod.terminating || pod.status === "Terminating";
  const isWarming = !isTerminating && !isBroken && (pod.status === "ContainerCreating" || (pod.status === "Running" && !pod.ready));

  const deploy = deployMap.get(pod.deployment);
  const isRolling = deploy ? isDeploymentRolling(deploy) : false;
  const currentRs = deploy ? currentRsNameOf(deploy) : null;
  const isOldRs = isRolling && currentRs !== null && pod.replicaSet !== currentRs;

  const suffix = podSuffix(pod.name);
  const titleText = `${pod.name} (${pod.image}, ${pod.status})`;

  let rectMarkup = "";
  let opAttr = "";
  if (isTerminating) {
    opAttr = ' opacity="0.45"';
    rectMarkup = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${c.surface}" stroke="${c.muted}" stroke-width="1.2" stroke-dasharray="3 2"/>`;
  } else if (isBroken) {
    rectMarkup =
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${c.surface}"/>` +
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${c.bad}" fill-opacity="0.14" stroke="${c.bad}" stroke-width="1.4"/>`;
  } else if (isWarming) {
    rectMarkup = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${c.accentSoft}" stroke="${c.accent}" stroke-width="1.5"/>`;
  } else {
    const strokeCol = isOldRs ? c.muted : c.ok;
    const strokeW = isOldRs ? 1.2 : 1.5;
    const tintOp = isOldRs ? 0.08 : 0.16;
    rectMarkup =
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${c.surface}"/>` +
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${c.ok}" fill-opacity="${tintOp}" stroke="${strokeCol}" stroke-width="${strokeW}"/>`;
  }

  let textMarkup = "";
  if (isBroken) {
    const sufY = r(y + (h >= 30 ? h * 0.44 : h * 0.46));
    const stY = r(y + (h >= 30 ? h * 0.78 : h * 0.84));
    const sufFs = h < 25 ? 8.5 : 10;
    const maxStatusChars = Math.max(10, Math.floor((w - 2) / 3.3));
    const stFs = w < 66 ? 6.2 : 7.5;
    textMarkup += `<text x="${cx}" y="${sufY}" text-anchor="middle" font-size="${sufFs}" font-weight="600" ${MONO} fill="${c.bad}">${esc(suffix)}</text>`;
    textMarkup += `<text x="${cx}" y="${stY}" text-anchor="middle" font-size="${stFs}" font-weight="600" fill="${c.bad}">${esc(truncate(pod.status, maxStatusChars))}</text>`;
  } else if (h >= 30) {
    const sufY = r(y + h * 0.44);
    const subY = r(y + h * 0.78);
    const maxSubChars = Math.max(5, Math.floor((w - 8) / 4.9));
    const subText = isTerminating
      ? "Terminating"
      : isWarming && !isRolling
        ? (pod.status === "ContainerCreating" ? "Creating" : "Warming")
        : w >= 120
          ? `${pod.deployment} · ${pod.image}`
          : pod.image;
    const sufCol = isTerminating ? c.muted : c.ink;
    const subCol = isWarming ? c.accent : c.muted;
    textMarkup += `<text x="${cx}" y="${sufY}" text-anchor="middle" font-size="10.2" font-weight="600" ${MONO} fill="${sufCol}">${esc(suffix)}</text>`;
    textMarkup += `<text x="${cx}" y="${subY}" text-anchor="middle" font-size="7.8" ${MONO} fill="${subCol}">${esc(truncate(subText, maxSubChars))}</text>`;
  } else {
    const sufY = r(y + h / 2 + 3);
    const sufCol = isTerminating ? c.muted : c.ink;
    textMarkup += `<text x="${cx}" y="${sufY}" text-anchor="middle" font-size="8.8" font-weight="600" ${MONO} fill="${sufCol}">${esc(suffix)}</text>`;
  }

  return `<g${opAttr} data-pod="${esc(pod.name)}" data-rs="${esc(pod.replicaSet)}" data-status="${esc(pod.status)}"><title>${esc(titleText)}</title>${rectMarkup}${textMarkup}</g>`;
}

function renderNodes(
  view: K8sSceneView,
  c: Theme,
): { markup: string; podPos: Map<string, BoxRect> } {
  const { nodes, deployments } = view.snapshot;
  const podPos = new Map<string, BoxRect>();
  const y = 146;
  const h = 220;

  if (nodes.length === 0) {
    const w = 280;
    const x = r((W - w) / 2);
    const markup =
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="9" fill="${c.surface}" stroke="${c.line}" stroke-width="1.3" stroke-dasharray="4 3"/>` +
      `<text x="${W / 2}" y="260" text-anchor="middle" font-size="11" ${MONO} fill="${c.muted}">No nodes available</text>`;
    return { markup, podPos };
  }

  const deployMap = new Map<string, DeploymentView>();
  for (const d of deployments) deployMap.set(d.name, d);

  const count = nodes.length;
  const gap = count > 5 ? 6 : count === 5 ? 8 : count === 4 ? 10 : count === 3 ? 12 : 16;
  const colW = count === 1 ? 380 : count === 2 ? 336 : (696 - (count - 1) * gap) / count;
  const startX = count <= 2 ? (W - (count * colW + (count - 1) * gap)) / 2 : 12;

  let markup = "";
  nodes.forEach((node: NodeView, i: number) => {
    const nx = r(startX + i * (colW + gap));
    const nw = r(colW);
    const isNotReady = node.status !== "Ready";
    const padX = count >= 4 ? 8 : 10;
    const innerW = nw - padX * 2;

    const borderCol = isNotReady ? c.bad : node.cordoned ? c.warn : c.line;
    const borderSw = isNotReady ? 1.5 : 1.3;
    const borderDash = isNotReady ? ' stroke-dasharray="5 3"' : "";
    const statusText = isNotReady ? "NotReady" : node.cordoned ? "SchedulingDisabled" : "Ready";
    const statusCol = isNotReady ? c.bad : node.cordoned ? c.warn : c.ok;

    let nodeMarkup = `<rect x="${nx}" y="${y}" width="${nw}" height="${h}" rx="9" fill="${c.surface}" stroke="${borderCol}" stroke-width="${borderSw}"${borderDash}/>`;

    // Header: name + size + status
    nodeMarkup += `<text x="${r(nx + padX)}" y="163" font-size="${count >= 5 ? 11 : 12}" font-weight="600" fill="${isNotReady ? c.muted : c.ink}">${esc(node.name)}</text>`;
    nodeMarkup += `<text x="${r(nx + nw - padX)}" y="163" text-anchor="end" font-size="9.5" ${MONO} fill="${c.muted}">${esc(node.size)}</text>`;
    nodeMarkup += `<text x="${r(nx + padX)}" y="176" font-size="${count >= 5 ? 8.8 : 9.5}" font-weight="600" ${MONO} fill="${statusCol}">${esc(statusText)}</text>`;

    // CPU requested bar
    const allocCpu = Math.max(1, node.allocatable.cpu);
    const cpuRatio = clamp(node.requested.cpu / allocCpu, 0, 1);
    const cpuCol = cpuRatio > 0.9 ? c.bad : cpuRatio >= 0.7 ? c.warn : c.ok;
    const cpuLabel = `cpu ${node.requested.cpu}m/${formatCpuAllocatable(node.allocatable.cpu)}`;
    nodeMarkup += `<text x="${r(nx + padX)}" y="190" font-size="8.8" ${MONO} fill="${c.muted}">${esc(cpuLabel)}</text>`;
    if (nw >= 180) {
      nodeMarkup += `<text x="${r(nx + nw - padX)}" y="190" text-anchor="end" font-size="8.8" ${MONO} fill="${cpuRatio >= 0.7 ? cpuCol : c.muted}">${Math.round((node.requested.cpu / allocCpu) * 100)}%</text>`;
    }

    const barW = r(innerW);
    const fillW = r(barW * cpuRatio);
    nodeMarkup += `<rect x="${r(nx + padX)}" y="195" width="${barW}" height="4" rx="2" fill="${c.lane}"/>`;
    if (fillW > 0) {
      nodeMarkup += `<rect x="${r(nx + padX)}" y="195" width="${fillW}" height="4" rx="2" fill="${cpuCol}"/>`;
    }

    // Pods grid (newest last -> oldest first by descending age)
    const sortedPods = [...node.pods].sort((a, b) => b.age - a.age);
    if (sortedPods.length > 0) {
      const gridTop = 206;
      const gridH = 152;
      const pCount = sortedPods.length;
      const cols =
        pCount <= 3
          ? nw >= 260
            ? 2
            : 1
          : pCount <= 4
            ? nw < 110
              ? 1
              : 2
            : pCount <= 12
              ? nw >= 260
                ? 3
                : 2
              : Math.min(4, Math.ceil(Math.sqrt(pCount)));
      const rows = Math.ceil(pCount / cols);
      const colGap = cols >= 3 ? 4 : 6;
      const rowGap = rows >= 5 ? 4 : 6;
      const chipW = Math.max(1, (innerW - (cols - 1) * colGap) / cols);
      const chipH = Math.max(1, Math.min(38, (gridH - (rows - 1) * rowGap) / rows));

      sortedPods.forEach((pod, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const px = nx + padX + col * (chipW + colGap);
        const py = gridTop + row * (chipH + rowGap);
        podPos.set(pod.name, {
          x: r(px),
          y: r(py),
          w: r(chipW),
          h: r(chipH),
          cx: r(px + chipW / 2),
          cy: r(py + chipH / 2),
        });
        nodeMarkup += renderPodChip(pod, px, py, chipW, chipH, deployMap, c);
      });
    } else {
      nodeMarkup += `<text x="${r(nx + nw / 2)}" y="280" text-anchor="middle" font-size="9.5" ${MONO} fill="${c.muted}">empty</text>`;
    }

    markup += isNotReady ? `<g opacity="0.52">${nodeMarkup}</g>` : nodeMarkup;
  });

  return { markup, podPos };
}

function renderPendingTray(view: K8sSceneView, c: Theme): string {
  const { unscheduledPods } = view.snapshot;
  if (unscheduledPods.length === 0) return "";

  const y = 372;
  const h = 26;
  const x = 12;
  const w = 696;

  let out = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="7" fill="${c.surface}"/>`;
  out += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="7" fill="${c.warn}" fill-opacity="0.06" stroke="${c.warn}" stroke-opacity="0.7" stroke-width="1.2"/>`;
  out += `<text x="20" y="388.5" font-size="10.5" font-weight="600" fill="${c.warn}">Pending</text>`;

  const chipsStartX = 72;
  const maxChips = 10;
  const hasOverflow = unscheduledPods.length > maxChips;
  const visiblePods = hasOverflow ? unscheduledPods.slice(0, maxChips - 1) : unscheduledPods;
  const slotCount = visiblePods.length + (hasOverflow ? 1 : 0);
  const availChipsW = 486 - chipsStartX;
  const chipGap = 4;
  const chipW = Math.min(44, (availChipsW - (slotCount - 1) * chipGap) / slotCount);
  const chipY = 376;
  const chipH = 18;

  visiblePods.forEach((pod, idx) => {
    const cx = r(chipsStartX + idx * (chipW + chipGap));
    const cw = r(chipW);
    const suffix = podSuffix(pod.name);
    out += `<g><title>${esc(pod.name)}</title><rect x="${cx}" y="${chipY}" width="${cw}" height="${chipH}" rx="4" fill="${c.warn}" fill-opacity="0.14" stroke="${c.warn}" stroke-width="1"/><text x="${r(cx + cw / 2)}" y="388" text-anchor="middle" font-size="8.5" font-weight="600" ${MONO} fill="${c.warn}">${esc(suffix)}</text></g>`;
  });

  if (hasOverflow) {
    const ox = r(chipsStartX + visiblePods.length * (chipW + chipGap));
    const ow = r(chipW);
    const extra = unscheduledPods.length - visiblePods.length;
    out += `<rect x="${ox}" y="${chipY}" width="${ow}" height="${chipH}" rx="4" fill="${c.warn}" fill-opacity="0.14" stroke="${c.warn}" stroke-width="1"/><text x="${r(ox + ow / 2)}" y="388" text-anchor="middle" font-size="8.5" font-weight="600" ${MONO} fill="${c.warn}">+${extra}</text>`;
  }

  const chipsEndX = chipsStartX + slotCount * chipW + (slotCount - 1) * chipGap;
  const availReasonW = Math.max(120, 700 - (chipsEndX + 10));
  const maxReasonChars = Math.max(22, Math.floor(availReasonW / 5.4));
  const sampleReason = unscheduledPods.find(p => p.reason !== null)?.reason ?? null;
  const reasonText = formatPendingReason(sampleReason, maxReasonChars);
  out += `<text x="700" y="388.5" text-anchor="end" font-size="9" ${MONO} fill="${c.warn}">${esc(reasonText)}</text>`;

  return out;
}

function renderDots(
  view: K8sSceneView,
  svcPos: ReadonlyMap<string, BoxRect>,
  podPos: ReadonlyMap<string, BoxRect>,
  c: Theme,
): string {
  let out = "";
  for (const dot of view.dots) {
    const svc = svcPos.get(dot.service);
    if (!svc) continue;

    const x0 = clamp(svc.cx + dot.spread * Math.min(28, svc.w * 0.22), svc.x + 8, svc.x + svc.w - 8);
    const y0 = svc.y + svc.h;

    let x1 = x0;
    let y1 = svc.y + svc.h + 18;
    if (dot.pod !== null) {
      const pod = podPos.get(dot.pod);
      if (!pod) continue;
      x1 = pod.cx;
      y1 = pod.cy;
    }

    const p = clamp(dot.progress, 0, 1);
    const cx = r(clamp(x0 + (x1 - x0) * p, 4, W - 4));
    const cy = r(clamp(y0 + (y1 - y0) * p, 4, H - 4));
    const col = dot.ok ? c.accent : c.bad;

    out += `<circle cx="${cx}" cy="${cy}" r="3.5" fill="${col}" stroke="${c.surface}" stroke-width="0.9"/>`;
  }
  return out;
}

function renderTicker(view: K8sSceneView, c: Theme): string {
  const y = 400;
  const h = 18;
  const items = [...view.ticker].reverse().slice(0, 3);

  if (items.length === 0) {
    return (
      `<rect x="12" y="${y}" width="696" height="${h}" rx="5" fill="${c.lane}" stroke="${c.line}" stroke-width="1"/>` +
      `<text x="22" y="412.5" font-size="10" ${MONO} fill="${c.muted}">No recent events</text>`
    );
  }

  const slotGap = 8;
  const slotW = r((696 - slotGap * 2) / 3);
  let out = "";
  items.forEach((ev, idx) => {
    const sx = r(12 + idx * (slotW + slotGap));
    const dotCol =
      ev.level === "bad" ? c.bad : ev.level === "warn" ? c.warn : ev.level === "ok" ? c.ok : c.accent;
    const textCol =
      ev.level === "bad" ? c.bad : ev.level === "warn" ? c.warn : idx === 0 ? c.ink : c.muted;
    const line = formatTickerLine(ev);

    out += `<rect x="${sx}" y="${y}" width="${slotW}" height="${h}" rx="5" fill="${c.lane}" stroke="${c.line}" stroke-width="1"/>`;
    out += `<circle cx="${r(sx + 9)}" cy="409" r="2.5" fill="${dotCol}"/>`;
    out += `<text x="${r(sx + 16)}" y="412.5" font-size="10" ${MONO} fill="${textCol}">${esc(line)}</text>`;
  });
  return out;
}

function renderBanner(banner: string, c: Theme): string {
  const isBad =
    banner.includes("NotReady") ||
    banner.includes("stuck") ||
    banner.includes("failing") ||
    banner.includes("CrashLoopBackOff") ||
    banner.includes("OOMKilled") ||
    banner.includes("ImagePullBackOff");
  const isWarn = !isBad && banner.includes("Draining");
  const fill = isBad ? c.bad : isWarn ? c.warn : c.accent;

  const bw = clamp(Math.round(banner.length * 6.3 + 28), 200, 680);
  const bx = r((W - bw) / 2);
  return `<rect x="${bx}" y="2" width="${bw}" height="19" rx="9.5" fill="${fill}"/><text x="${W / 2}" y="14.8" text-anchor="middle" font-size="10.8" font-weight="600" fill="${c.surface}">${esc(banner)}</text>`;
}

/** Pure SVG renderer for `K8sSceneView` within `viewBox="0 0 720 420"`. */
export function renderK8s(view: K8sSceneView, theme: Theme): string {
  const c: Theme = {
    ink: esc(theme.ink),
    muted: esc(theme.muted),
    line: esc(theme.line),
    lane: esc(theme.lane),
    surface: esc(theme.surface),
    accent: esc(theme.accent),
    accent2: esc(theme.accent2),
    accentSoft: esc(theme.accentSoft),
    warn: esc(theme.warn),
    bad: esc(theme.bad),
    ok: esc(theme.ok),
  };

  const controlMarkup = renderControlPlane(view, c);
  const { markup: serviceMarkup, svcPos } = renderServices(view, c);
  const { markup: nodesMarkup, podPos } = renderNodes(view, c);
  const pendingMarkup = renderPendingTray(view, c);
  const dotsMarkup = renderDots(view, svcPos, podPos, c);
  const tickerMarkup = renderTicker(view, c);

  let out = "";
  out += wrapFocus(controlMarkup, "control", view.focus);
  out += wrapFocus(serviceMarkup, "service", view.focus);
  out += wrapFocus(nodesMarkup, "nodes", view.focus);
  out += wrapFocus(pendingMarkup, "pending", view.focus);
  out += wrapFocus(dotsMarkup, "service", view.focus);
  out += view.focus !== null ? `<g opacity="0.35">${tickerMarkup}</g>` : tickerMarkup;

  if (view.banner) {
    out += renderBanner(view.banner, c);
  }

  return out;
}
