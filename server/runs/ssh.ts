// A machine reached over SSH (a RunPod pod's "IP:port", a lab box): its GPUs and how busy they are, the
// processes using them, and its tmux sessions. Only reads; uses your SSH key, never a password, and keeps
// the machines' host keys apart from your own known_hosts (pods reuse addresses with new keys).
import type { GpuState, Job, Run } from "../../shared/types.ts";
import { lastError, run } from "../exec.ts";
import { KNOWN_HOSTS } from "../paths.ts";
import { parseProgressFiles, PROGRESS_SCRIPT, type ProgressFile } from "./progress.ts";

/** "203.0.113.7:37546", "root@host -p 22", "ssh root@host -p 22", "host" → user, host, port. */
export function parseAddress(address: string, user?: string): { user: string; host: string; port?: number } | null {
  let a = address.trim().replace(/^ssh\s+/, "");
  let port: number | undefined;
  const p = /\s-p\s*(\d+)/.exec(a);
  if (p) {
    port = Number(p[1]);
    a = a.replace(p[0], "");
  }
  a = a.trim();
  // One address, nothing else (anything more isn't an address this understands).
  if (!a || /\s/.test(a)) return null;
  let u = user;
  const at = a.lastIndexOf("@");
  if (at > 0) {
    u ??= a.slice(0, at);
    a = a.slice(at + 1);
  }
  const hp = /^(.+):(\d+)$/.exec(a);
  if (hp && !hp[1].includes(":")) {
    a = hp[1];
    port ??= Number(hp[2]);
  }
  // Neither may start with "-", which ssh would take for an option.
  const name = /^\w[\w.-]*$/;
  if (!name.test(a) || (u && !name.test(u))) return null;
  return { user: u || "root", host: a, port };
}

export const sshCommand = (t: { user: string; host: string; port?: number }) => `ssh ${t.user}@${t.host}${t.port && t.port !== 22 ? ` -p ${t.port}` : ""}`;

// Sections separated by @@: GPUs; the processes using them (pid, seconds running, command); tmux
// sessions (name, created); seconds since boot; the files its jobs keep on how far they are.
const SCRIPT = [
  "nvidia-smi --query-gpu=name,utilization.gpu,memory.used,memory.total --format=csv,noheader,nounits 2>/dev/null",
  "echo @@",
  "for p in $(nvidia-smi --query-compute-apps=pid --format=csv,noheader 2>/dev/null | sort -u); do ps -o pid=,etimes=,args= -p \"$p\" 2>/dev/null; done",
  "echo @@",
  "tmux ls -F '#{session_name} #{session_created}' 2>/dev/null",
  "echo @@",
  "cut -d' ' -f1 /proc/uptime 2>/dev/null",
  "echo @@",
  PROGRESS_SCRIPT,
].join("; ");

/** What the script printed. */
export function parseProbe(out: string, now = Date.now()) {
  const [gpuPart = "", procPart = "", tmuxPart = "", upPart = "", filePart = ""] = out.split(/^@@\s*$/m);
  const lines = (s: string) => s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const gpus: GpuState[] = lines(gpuPart).map((l) => {
    const [name, util, used, total] = l.split(",").map((x) => x.trim());
    const n = (x: string | undefined) => (x !== undefined && /^\d+(\.\d+)?$/.test(x) ? Number(x) : undefined);
    return { name: name.replace(/^NVIDIA\s+/, ""), util: n(util), memUsed: n(used), memTotal: n(total) };
  });
  const jobs: Job[] = [];
  for (const l of lines(procPart)) {
    const m = /^(\d+)\s+(\d+)\s+(.*)$/.exec(l);
    if (m) jobs.push({ kind: "gpu", elapsed: Number(m[2]), name: m[3] });
  }
  for (const l of lines(tmuxPart)) {
    const m = /^(.*)\s+(\d+)$/.exec(l);
    if (m) jobs.push({ kind: "tmux", name: m[1], elapsed: Math.max(0, Math.round(now / 1000 - Number(m[2]))) });
  }
  const up = Number(lines(upPart)[0]);
  return { gpus, jobs, uptime: Number.isFinite(up) ? up : undefined, files: parseProgressFiles(filePart, now) };
}

/** A command line, shortened to what says what it is: "python -m my_project train config_a …". */
export function shortCommand(args: string, max = 90): string {
  const s = args
    .replace(/(^|\s)\S*\/(python[\d.]*|bash|node|torchrun|accelerate)(?=\s)/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** ssh's arguments for a machine, up to the command to run there. */
export const sshArgs = (t: { user: string; host: string; port?: number }, more: string[] = []): string[] => [
  "-o", "BatchMode=yes",
  "-o", "ConnectTimeout=8",
  "-o", "StrictHostKeyChecking=no",
  // Quoted, with forward slashes: ssh splits this option's value at spaces and reads backslashes as escapes.
  "-o", `UserKnownHostsFile="${KNOWN_HOSTS.replace(/\\/g, "/")}"`,
  "-o", "LogLevel=ERROR",
  ...more,
  ...(t.port ? ["-p", String(t.port)] : []),
  `${t.user}@${t.host}`,
];

export async function probeSsh(sourceId: string, address: string, user: string | undefined, label: string | undefined): Promise<{ run: Run; files: ProgressFile[] }> {
  const target = parseAddress(address, user);
  const base: Run = { key: `${sourceId}:host`, source: sourceId, where: "SSH", name: label || address, state: "unknown", updatedAt: Date.now() };
  if (!target) return { run: { ...base, state: "failed", detail: "That address can't be read." }, files: [] };
  const r = await run("ssh", [...sshArgs(target), SCRIPT], { timeoutMs: 20_000 });
  const ssh = sshCommand(target);
  if (r.code === 255 || r.timedOut || r.code === null) {
    const why = r.timedOut ? "No answer" : lastError(r.stderr) || "Can't connect";
    return { run: { ...base, state: "unreachable", detail: why.replace(/^ssh:\s*/, ""), ssh }, files: [] };
  }
  const { gpus, jobs, uptime, files } = parseProbe(r.stdout);
  const gpuJobs = jobs.filter((j) => j.kind === "gpu");
  const busy = gpus.some((g) => (g.util ?? 0) >= 5) || gpuJobs.length > 0;
  const names = [...new Set(gpus.map((g) => g.name))];
  const main = [...gpuJobs].sort((a, b) => (b.elapsed ?? 0) - (a.elapsed ?? 0))[0];
  const tmux = jobs.filter((j) => j.kind === "tmux").map((j) => j.name);
  const machine: Run = {
    ...base,
    state: gpus.length === 0 ? "running" : busy ? "running" : "idle",
    detail: main ? shortCommand(main.name) : tmux.length ? `tmux: ${tmux.join(", ")}` : gpus.length ? "Nothing is using the GPUs" : undefined,
    startedAt: uptime !== undefined ? Date.now() - uptime * 1000 : undefined,
    gpu: names.length === 1 ? `${gpus.length > 1 ? `${gpus.length}× ` : ""}${names[0]}` : names.join(" + ") || undefined,
    gpus: gpus.length ? gpus : undefined,
    jobs: jobs.length ? jobs.map((j) => (j.kind === "gpu" ? { ...j, name: shortCommand(j.name, 200) } : j)) : undefined,
    ssh,
  };
  return { run: machine, files };
}
