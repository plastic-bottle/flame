// Runs from any command, for setups the other sources don't cover (Slurm, W&B, a project's own status
// script): it runs in the project's main folder and prints either JSON, a list of runs or
// {"runs": [...]}, each with at least a name, or plain text, whose last line is shown as the progress.
import type { Run, RunState } from "../../shared/types.ts";
import { RUN_STATES } from "../../shared/types.ts";
import { lastError, run } from "../exec.ts";

type Json = Record<string, unknown>;

const STATE_WORDS: Record<string, RunState> = {
  pending: "queued",
  waiting: "queued",
  configuring: "starting",
  completing: "running",
  active: "running",
  completed: "done",
  finished: "done",
  succeeded: "done",
  success: "done",
  error: "failed",
  crashed: "failed",
  cancelled: "stopped",
  canceled: "stopped",
  killed: "stopped",
  // Slurm's short codes
  r: "running",
  pd: "queued",
  cg: "running",
  cd: "done",
  f: "failed",
  ca: "stopped",
  to: "failed",
};

export function toState(v: unknown): RunState {
  const s = String(v ?? "").trim().toLowerCase();
  if ((RUN_STATES as readonly string[]).includes(s)) return s as RunState;
  return STATE_WORDS[s] ?? "unknown";
}

/** A time as epoch ms, from ms, seconds or a date string. */
export function toTime(v: unknown): number | undefined {
  if (typeof v === "number" && Number.isFinite(v)) return v < 1e12 ? v * 1000 : v;
  if (typeof v === "string" && v.trim()) {
    const t = Date.parse(v);
    return Number.isFinite(t) ? t : undefined;
  }
  return undefined;
}

/** A fraction from 0.42, "42%" or 42 (out of 100). */
export function toProgress(v: unknown): number | undefined {
  const n = typeof v === "string" ? Number(v.replace(/%\s*$/, "")) / (v.trim().endsWith("%") ? 100 : 1) : typeof v === "number" ? v : NaN;
  if (!Number.isFinite(n) || n < 0) return undefined;
  return Math.min(1, n > 1 ? n / 100 : n);
}

const s = (v: unknown) => (v === undefined || v === null || v === "" ? undefined : String(v));

export function parseCommandOutput(out: string, sourceId: string, label: string, ok: boolean, now = Date.now()): Run[] {
  const text = out.trim();
  let parsed: unknown;
  if (text.startsWith("[") || text.startsWith("{")) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = undefined;
    }
  }
  const list = Array.isArray(parsed) ? parsed : Array.isArray((parsed as Json | undefined)?.runs) ? ((parsed as Json).runs as unknown[]) : null;
  if (!list) {
    const last = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).pop();
    return [{ key: `${sourceId}:output`, source: sourceId, where: label, name: label, state: ok ? "running" : "failed", detail: last, updatedAt: now }];
  }
  return list
    .filter((r): r is Json => !!r && typeof r === "object")
    .map((r, i) => {
      const name = s(r.name) ?? s(r.id) ?? `Run ${i + 1}`;
      const cost = Number(r.costPerHour ?? r.cost);
      return {
        key: `${sourceId}:${s(r.id) ?? name}`,
        source: sourceId,
        where: s(r.where) ?? label,
        name,
        state: toState(r.state ?? r.status),
        detail: s(r.detail) ?? s(r.message),
        progress: toProgress(r.progress),
        startedAt: toTime(r.startedAt ?? r.started),
        eta: toTime(r.eta),
        gpu: s(r.gpu),
        costPerHour: Number.isFinite(cost) && cost > 0 ? cost : undefined,
        url: s(r.url),
        updatedAt: toTime(r.updatedAt) ?? now,
      };
    });
}

export async function runCommand(sourceId: string, command: string, label: string, cwd: string | undefined): Promise<Run[]> {
  const r = await run(command, [], { shell: true, cwd, timeoutMs: 30_000 });
  if (r.timedOut) throw new Error("The command took more than 30 seconds.");
  if (r.code !== 0 && !r.stdout.trim()) throw new Error(lastError(r.stderr) || `The command failed (exit code ${r.code}).`);
  return parseCommandOutput(r.stdout, sourceId, label, r.code === 0);
}
