// A project's runs: from each of its sources, plus the ones added by hand or by agents. Each source's
// answer is kept for a little while, so several projects (or a page polling) don't ask again at once.
import { ACTIVE_STATES, type ManualRun, type ProjectData, type Run, type RunSource, type RunsReport, type SourceStatus } from "../../shared/types.ts";
import { getProject, updateProject } from "../store.ts";
import { runCommand } from "./command.ts";
import { listModal } from "./modal.ts";
import { listPods, podToRun } from "./runpod.ts";
import { applyProgress, type ProgressFile } from "./progress.ts";
import { probeSsh } from "./ssh.ts";

const FRESH_MS = 20_000;
/** A refresh the user asked for still reuses an answer this new. */
const FORCED_FRESH_MS = 3_000;

interface Cached<T> {
  at: number;
  value: Promise<T>;
}
const cache = new Map<string, Cached<unknown>>();

function cached<T>(key: string, force: boolean, load: () => Promise<T>): Promise<T> {
  const c = cache.get(key) as Cached<T> | undefined;
  const age = c ? Date.now() - c.at : Infinity;
  if (c && age < (force ? FORCED_FRESH_MS : FRESH_MS)) return c.value;
  const value = load();
  cache.set(key, { at: Date.now(), value });
  value.catch(() => cache.delete(key)); // a failure is asked again next time
  return value;
}

export function sourceLabel(s: RunSource): string {
  switch (s.kind) {
    case "runpod":
      return `RunPod${s.match ? ` (${s.match})` : ""}${s.keyEnv && s.keyEnv !== "RUNPOD_API_KEY" ? ` · ${s.keyEnv}` : ""}`;
    case "ssh":
      return s.label || s.address;
    case "modal":
      return `Modal${s.match ? ` (${s.match})` : ""}${s.env ? ` · ${s.env}` : ""}`;
    case "command":
      return s.label || s.command;
  }
}

async function fromSource(s: RunSource, cwd: string | undefined, force: boolean, onFiles: (files: ProgressFile[]) => void): Promise<Run[]> {
  switch (s.kind) {
    case "runpod": {
      const env = s.keyEnv || "RUNPOD_API_KEY";
      const key = process.env[env];
      if (!key) throw new Error(`${env} isn't set in the environment.`);
      const pods = await cached(`runpod:${env}`, force, () => listPods(key, AbortSignal.timeout(20_000)));
      const m = s.match?.toLowerCase();
      return pods
        .filter((p) => !m || String(p.name ?? "").toLowerCase().includes(m))
        .map((p) => podToRun(p, s.id))
        .filter((r): r is Run => r !== null);
    }
    case "ssh": {
      const { run, files } = await cached(`ssh:${s.user ?? ""}@${s.address}`, force, () => probeSsh(s.id, s.address, s.user, s.label));
      onFiles(files);
      return [{ ...run, key: `${s.id}:host`, source: s.id, name: s.label || s.address }];
    }
    case "modal": {
      const runs = await cached(`modal:${s.env ?? ""}`, force, () => listModal("modal", undefined, s.env));
      const m = s.match?.toLowerCase();
      return runs.filter((r) => !m || r.name.toLowerCase().includes(m)).map((r) => ({ ...r, source: s.id, key: r.key.replace(/^modal:/, `${s.id}:`) }));
    }
    case "command":
      return cached(`command:${cwd ?? ""}:${s.command}`, force, () => runCommand(s.id, s.command, s.label || "Command", cwd));
  }
}

export function manualToRun(m: ManualRun): Run {
  return {
    key: `manual:${m.id}`,
    source: "manual",
    where: m.where || "",
    name: m.name,
    state: m.state,
    detail: m.detail,
    progress: m.progress,
    count: m.count,
    startedAt: m.startedAt,
    eta: m.eta,
    url: m.url,
    updatedAt: m.updatedAt,
    manual: true,
    manualId: m.id,
  };
}

export async function projectRuns(data: ProjectData, force = false): Promise<RunsReport> {
  const cwd = data.project.folders[0];
  const sources: SourceStatus[] = [];
  const runs: Run[] = [];
  const machines: { id: string; label: string; files: ProgressFile[] }[] = [];
  await Promise.all(
    data.project.sources.map(async (s) => {
      const label = sourceLabel(s);
      try {
        const found = await fromSource(s, cwd, force, (files) => machines.push({ id: s.id, label, files }));
        runs.push(...found);
        sources.push({ id: s.id, kind: s.kind, label, ok: true, checkedAt: Date.now(), count: found.length });
      } catch (err) {
        const message = (err as Error).name === "TimeoutError" ? "No answer in time." : (err as Error).message;
        sources.push({ id: s.id, kind: s.kind, label, ok: false, error: message, checkedAt: Date.now(), count: 0 });
      }
    }),
  );
  // In the order the sources are listed, then the ones added by hand.
  const order = new Map(data.project.sources.map((s, i) => [s.id, i]));
  runs.sort((a, b) => (order.get(a.source) ?? 0) - (order.get(b.source) ?? 0));
  sources.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  saveProgress(data.project.id, machines);
  runs.push(...reportedRuns(data).map(manualToRun));
  const { shown, ended } = applyEtas(runs, sources, data.etas, new Set(data.project.sources.map((s) => s.id)));
  if (ended.length) {
    try {
      updateProject(data.project.id, (d) => ended.forEach((k) => delete d.etas[k]));
    } catch {
      // the project was deleted meanwhile
    }
  }
  return { runs: shown, sources, checkedAt: Date.now() };
}

/** Takes a project's machines' progress files in, and saves it if they said anything new (which it returns). */
export function saveProgress(projectId: string, machines: { id: string; label: string; files: ProgressFile[] }[]): boolean {
  const take = (d: ProjectData) => machines.map((m) => applyProgress(d, m.id, m.label, m.files)).some(Boolean);
  try {
    // Tried on the copy just read: most looks find nothing new, and then nothing is written.
    return take(getProject(projectId)) && updateProject(projectId, take).result;
  } catch {
    return false; // the project was deleted meanwhile
  }
}

/** The project's reported runs as they are now. */
function reportedRuns(data: ProjectData): ManualRun[] {
  try {
    return getProject(data.project.id).runs;
  } catch {
    return data.runs; // the project was deleted meanwhile
  }
}

/**
 * Puts the ETAs set for watched runs on them (on copies: the sources' answers are cached), and says
 * which to drop: a run that has ended, or one that's gone from a source that answered or was removed.
 * A source that failed to answer keeps its runs' ETAs.
 */
export function applyEtas(runs: Run[], sources: SourceStatus[], etas: Record<string, number>, sourceIds: Set<string>): { shown: Run[]; ended: string[] } {
  const shown = runs.map((r) => (etas[r.key] !== undefined && ACTIVE_STATES.has(r.state) ? { ...r, eta: etas[r.key] } : r));
  const ended = Object.keys(etas).filter((key) => {
    const r = runs.find((x) => x.key === key);
    if (r) return !ACTIVE_STATES.has(r.state);
    const source = key.slice(0, key.indexOf(":"));
    return !sourceIds.has(source) || sources.some((s) => s.id === source && s.ok);
  });
  return { shown, ended };
}
