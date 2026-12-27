// How far the jobs on a machine are, from the files they keep in ~/.flame there (pod/flame_progress.py
// writes them). Each updates the reported run of the same name, so what a job last said outlives its pod.
import { createHash } from "node:crypto";
import { ACTIVE_STATES, type ManualRun, type ProjectData, type RunState } from "../../shared/types.ts";
import { newId } from "../store.ts";
import { toProgress, toState, toTime } from "./command.ts";

/** Prints the machine's time, then each file: when it was written, whether its process lives (1, 0, or -), and its JSON. */
export const PROGRESS_SCRIPT = [
  "date +%s",
  `ls -t "$HOME"/.flame/*.json 2>/dev/null | head -n 30 | while read -r f; do p=$(grep -o '"pid": *[0-9]*' "$f" | grep -o '[0-9]*$' | head -n 1); a=-; if [ -n "$p" ]; then if [ -d "/proc/$p" ]; then a=1; else a=0; fi; fi; echo "@file $(stat -c %.3Y "$f") $a"; head -c 4000 "$f"; echo; done`,
].join("; ");

export interface ProgressFile {
  name: string;
  state: RunState;
  progress?: number;
  /** "213 / 20,000 answers". */
  count?: string;
  detail?: string;
  startedAt?: number;
  eta?: number;
  /** When it was written, by this computer's clock, and how long ago that is in seconds. */
  at: number;
  age: number;
  /** Its process is gone. */
  dead: boolean;
  /** When it was written by the machine's clock, then a hash of it: changes when the file does. */
  stamp: string;
}

export function parseProgressFiles(out: string, now = Date.now()): ProgressFile[] {
  const [head = "", ...parts] = out.split(/^@file /m);
  const clock = Number(head.trim());
  const files: ProgressFile[] = [];
  for (const part of parts) {
    const m = /^(\d+(?:\.\d+)?) ([01-])\r?\n([\s\S]*)$/.exec(part);
    if (!m || !Number.isFinite(clock)) continue;
    let j: Record<string, unknown>;
    try {
      j = JSON.parse(m[3]);
    } catch {
      continue; // not one of ours, or cut short
    }
    const name = typeof j?.name === "string" ? j.name.trim() : "";
    if (!name) continue;
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined);
    const done = num(j.done);
    const total = num(j.total) || undefined;
    const n = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 1 });
    const age = Math.max(0, clock - Number(m[1]));
    files.push({
      name,
      state: j.state === undefined ? "running" : toState(j.state),
      progress: done !== undefined && total ? Math.min(1, done / total) : toProgress(j.progress),
      count: done !== undefined && (total || done > 0) ? [n(done), ...(total ? ["/", n(total)] : []), ...(typeof j.unit === "string" && j.unit ? [j.unit] : [])].join(" ") : undefined,
      detail: typeof j.detail === "string" && j.detail.trim() ? j.detail.trim() : undefined,
      startedAt: toTime(j.startedAt),
      eta: toTime(j.eta),
      at: now - age * 1000,
      age,
      dead: m[2] === "0",
      stamp: `${m[1]}-${createHash("sha1").update(m[3].trim()).digest("hex").slice(0, 12)}`,
    });
  }
  return files;
}

/** A process gone this long without saying how it ended has died (a new one may be about to take over). */
const DEAD_AFTER_S = 180;
/** A file this old with no run of its name is a leftover. */
const LEFTOVER_S = 24 * 3600;
/** `at` is worked out anew at each look, give or take the time the answer took. */
const WOBBLE_MS = 5_000;

/**
 * Brings the project's reported runs up to date with a machine's files; says whether anything changed.
 * A file counts once each time it's written, so what someone reports (or deletes) after it stands
 * until the job writes again. An answer that took longer, or was kept, may hold an older file than
 * one already taken in: that one doesn't count, or a job that ended would be running again.
 */
export function applyProgress(d: ProjectData, sourceId: string, where: string, files: ProgressFile[]): boolean {
  let changed = false;
  for (const f of files) {
    const key = `${sourceId}:${f.name.toLowerCase()}`;
    const seen = d.progressSeen[key];
    let r = d.runs.find((x) => x.name.toLowerCase() === f.name.toLowerCase());
    const died = f.dead && ACTIVE_STATES.has(f.state) && f.age > DEAD_AFTER_S;
    if (seen === f.stamp) {
      if (died && r && ACTIVE_STATES.has(r.state) && r.updatedAt <= f.at + WOBBLE_MS) {
        r.state = "failed";
        changed = true;
      }
      continue;
    }
    if (seen?.includes("-") && Number.parseFloat(f.stamp) < Number.parseFloat(seen)) continue;
    d.progressSeen[key] = f.stamp;
    changed = true;
    // The first look at a file: someone may have said something newer, or it may be long over.
    if (seen === undefined && (r ? r.updatedAt > f.at + WOBBLE_MS : f.age > LEFTOVER_S)) continue;
    if (!r) d.runs.push((r = { id: newId(), name: f.name, where, state: f.state, createdAt: Date.now(), updatedAt: f.at } satisfies ManualRun));
    r.state = died ? "failed" : f.state;
    r.updatedAt = f.at;
    for (const k of ["progress", "count", "detail", "eta"] as const) if (f[k] !== undefined) Object.assign(r, { [k]: f[k] });
    r.startedAt ??= f.startedAt;
  }
  return changed;
}
