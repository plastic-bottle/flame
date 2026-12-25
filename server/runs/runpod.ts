// Pods in a RunPod account, from RunPod's REST API (v2), with the API key from an environment variable.
// One account's list is fetched once for every project that watches it.
import type { GpuState, Run, RunState } from "../../shared/types.ts";

const API = "https://api.runpod.io/v2/pods";
const CONSOLE = "https://console.runpod.io/pods";

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | undefined => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : undefined);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : undefined);
const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);

function stateOf(status: string | undefined): RunState {
  switch ((status ?? "").toUpperCase()) {
    case "RUNNING":
      return "running";
    case "PROVISIONING":
    case "STARTING":
    case "CREATED":
      return "starting";
    case "EXITED":
    case "STOPPED":
      return "stopped";
    case "ERROR":
      return "failed";
    case "TERMINATED":
      return "done";
    default:
      return "unknown";
  }
}

/** "NVIDIA B300 SXM6 AC" → "B300"; "NVIDIA H100 80GB HBM3" → "H100 80GB". */
export function shortGpu(id: string): string {
  return id
    .replace(/^NVIDIA\s+/i, "")
    .replace(/^GeForce\s+/i, "")
    .replace(/\s+(SXM\d*|PCIe|NVL|HBM\d*e?|AC)\b/gi, "")
    .trim();
}

/** "IP:port" of the pod's SSH, from `ssh.direct` or the port mapped to 22. */
function sshOf(pod: Json): string | undefined {
  const direct = pod.ssh && obj(pod.ssh)?.direct;
  if (typeof direct === "string" && direct) return direct.includes("ssh ") ? direct : `root@${direct.replace(/:(\d+)$/, " -p $1")}`;
  const d = obj(direct);
  if (d) {
    const ip = str(d.ip) ?? str(d.host);
    const port = num(d.port);
    if (ip) return `${str(d.user) ?? "root"}@${ip}${port ? ` -p ${port}` : ""}`;
  }
  const ports = obj(pod.runtime)?.ports;
  if (Array.isArray(ports)) {
    for (const p of ports.map(obj)) {
      if (p && num(p.private) === 22 && (str(p.ip) || str(p.host)) && num(p.public)) return `root@${str(p.ip) ?? str(p.host)} -p ${num(p.public)}`;
    }
  }
  return undefined;
}

/** A pod as a run. Terminated pods are left out (they no longer exist, and no longer bill). */
export function podToRun(pod: Json, sourceId: string, now = Date.now()): Run | null {
  const status = str(pod.status) ?? str(pod.desiredStatus);
  if ((status ?? "").toUpperCase() === "TERMINATED") return null;
  const id = str(pod.id) ?? "";
  const gpu = obj(pod.gpu);
  const gpuId = str(gpu?.id) ?? str(gpu?.displayName);
  const count = num(gpu?.count) ?? num(pod.gpuCount);
  const runtime = obj(pod.runtime);
  const state = stateOf(status);
  const uptime = num(runtime?.uptime) ?? num(runtime?.uptimeInSeconds);
  const started = state === "running" ? (uptime !== undefined ? now - uptime * 1000 : Date.parse(str(pod.startedAt) ?? str(pod.lastStartedAt) ?? "")) : NaN;
  const gpus: GpuState[] = [];
  if (Array.isArray(runtime?.gpus)) {
    for (const g of runtime.gpus.map(obj)) {
      if (!g) continue;
      gpus.push({ name: gpuId ? shortGpu(gpuId) : "GPU", util: num(g.gpuUtilPercent) ?? num(g.util), memUsed: undefined, memTotal: undefined });
    }
  }
  const cpu = obj(pod.cpu);
  const hardware = gpuId ? `${count && count > 1 ? `${count}× ` : ""}${shortGpu(gpuId)}` : cpu ? `${num(cpu.vcpuCount) ?? "?"} vCPU` : undefined;
  const cost = num(pod.cost) ?? num(pod.costPerHr);
  const util = gpus.map((g) => g.util).filter((u): u is number => u !== undefined);
  return {
    key: `${sourceId}:${id}`,
    source: sourceId,
    where: "RunPod",
    name: str(pod.name) ?? id,
    // A running pod whose GPUs do nothing still bills: say so.
    state: state === "running" && util.length > 0 && Math.max(...util) < 5 ? "idle" : state,
    detail: [str(pod.image), str(pod.dataCenterId)].filter(Boolean).join(" · ") || undefined,
    startedAt: Number.isFinite(started) ? started : undefined,
    costPerHour: state === "running" || state === "starting" ? cost : undefined,
    gpu: hardware,
    gpus: gpus.length ? gpus : undefined,
    ssh: state === "running" ? sshOf(pod) : undefined,
    url: id ? `${CONSOLE}?id=${encodeURIComponent(id)}` : CONSOLE,
    updatedAt: now,
  };
}

/** Every pod in the account (following pages, if the list has more than one). */
export async function listPods(key: string, signal?: AbortSignal): Promise<Json[]> {
  const pods: Json[] = [];
  const seen = new Set<string>();
  let url = API;
  for (let page = 0; page < 10; page++) {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${key}` }, signal });
    if (res.status === 401 || res.status === 403) throw new Error("RunPod refused the API key.");
    if (!res.ok) throw new Error(`RunPod answered ${res.status}.`);
    const body = (await res.json()) as unknown;
    const list = Array.isArray(body) ? body : obj(body)?.pods;
    if (!Array.isArray(list)) throw new Error("RunPod's answer had no list of pods.");
    let fresh = 0;
    for (const p of list.map(obj)) {
      const id = str(p?.id);
      if (!p || !id || seen.has(id)) continue;
      seen.add(id);
      pods.push(p);
      fresh++;
    }
    const pg = obj(obj(body)?.pagination);
    const cursor = str(pg?.nextCursor);
    if (!pg?.hasNextPage || !cursor || fresh === 0) break;
    url = `${API}?cursor=${encodeURIComponent(cursor)}`;
  }
  return pods;
}
