// Keeps a connection open to each watched machine, over which it sends its jobs' progress files as they
// change: a job that ends is seen within seconds, so its machine can stop itself right after. The
// periodic look (index.ts) goes on as before, for the GPUs and for when this connection is down.
import { spawn, type ChildProcess } from "node:child_process";
import type { RunSource } from "../../shared/types.ts";
import { announceChange } from "../changes.ts";
import { listProjects } from "../store.ts";
import { saveProgress } from "./index.ts";
import { parseProgressFiles, PROGRESS_SCRIPT } from "./progress.ts";
import { parseAddress, sshArgs } from "./ssh.ts";

// Every 2 seconds: has a job started or ended? Then the files at once, otherwise every 15 seconds. That
// regular print is also what ends the loop on the machine once nobody listens.
const SCRIPT = `last=; at=0; while :; do s=$(grep -o '"state": *"[^"]*"' "$HOME"/.flame/*.json 2>/dev/null); now=$(date +%s); if [ "$s" != "$last" ] || [ $((now - at)) -ge 15 ]; then last=$s; at=$now; ${PROGRESS_SCRIPT}; echo @end; fi; sleep 2; done`;

/** The whole answers in what has arrived so far, and the start of the next one. */
export function takeAnswers(buffer: string): { answers: string[]; rest: string } {
  const parts = buffer.split(/^@end\r?\n/m);
  return { rest: parts.pop() ?? "", answers: parts };
}

type SshSource = Extract<RunSource, { kind: "ssh" }>;
const keyOf = (s: SshSource) => `${s.user ?? ""}@${s.address}`;

/** Every project's watched machines, by address: several projects may watch one. */
function watched(): Map<string, { projectId: string; source: SshSource }[]> {
  const machines = new Map<string, { projectId: string; source: SshSource }[]>();
  for (const d of listProjects()) {
    if (d.project.archivedAt) continue;
    for (const source of d.project.sources) {
      if (source.kind !== "ssh") continue;
      const list = machines.get(keyOf(source)) ?? [];
      list.push({ projectId: d.project.id, source });
      machines.set(keyOf(source), list);
    }
  }
  return machines;
}

interface Connection {
  child?: ChildProcess;
  /** Connections in a row that said nothing. */
  failed: number;
  retryAt: number;
}
const connections = new Map<string, Connection>();

function connect(key: string, source: SshSource, c: Connection) {
  const target = parseAddress(source.address, source.user);
  if (!target) return;
  const child = spawn("ssh", [...sshArgs(target, ["-o", "ServerAliveInterval=10", "-o", "ServerAliveCountMax=3"]), SCRIPT], { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
  c.child = child;
  let buffer = "";
  child.stdout!.setEncoding("utf8").on("data", (chunk: string) => {
    const { answers, rest } = takeAnswers(buffer + chunk);
    buffer = rest;
    if (!answers.length || connections.get(key) !== c) return;
    c.failed = 0;
    const files = parseProgressFiles(answers[answers.length - 1]);
    for (const m of watched().get(key) ?? []) if (saveProgress(m.projectId, [{ id: m.source.id, label: m.source.label || m.source.address, files }])) announceChange(m.projectId);
  });
  const over = () => {
    if (c.child !== child) return;
    c.child = undefined;
    c.retryAt = Date.now() + Math.min(60_000, 5_000 * 2 ** c.failed++);
  };
  child.on("error", over);
  child.on("close", over);
}

/** Opens the connections that are missing and closes those to machines nobody watches any more. */
export function followMachines() {
  const machines = watched();
  for (const [key, c] of connections) {
    if (machines.has(key)) continue;
    connections.delete(key);
    c.child?.kill();
  }
  for (const [key, [{ source }]] of machines) {
    let c = connections.get(key);
    if (!c) connections.set(key, (c = { failed: 0, retryAt: 0 }));
    if (!c.child && Date.now() >= c.retryAt) connect(key, source, c);
  }
}
