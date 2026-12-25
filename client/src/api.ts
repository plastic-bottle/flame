// The server's API, typed.
import type { ManualRun, ProjectSummary, ProjectView, RepoState, ResultsReport, RunSource, RunsReport, Session, Stage, StepState, Todo } from "../../shared/types.ts";

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method };
  if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers = { "Content-Type": "application/json" };
  }
  const res = await fetch(url, init);
  if (!res.ok) {
    let message = `${res.status} ${res.statusText}`;
    try {
      const j = await res.json();
      if (j?.error) message = j.error;
    } catch {
      // not JSON
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

const p = (id: string) => `/api/projects/${encodeURIComponent(id)}`;

/** A route that answers in plain text. */
async function reqText(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return res.text();
}

export interface ProjectSettings {
  name: string;
  hue: number;
  folders: string[];
  links: { label: string; url: string }[];
  todoFiles: string[];
  roadmapFiles: string[];
  resultDirs: string[];
  sources: RunSource[];
  sessions: boolean;
}

export type TodoFields = Partial<Pick<Todo, "title" | "owner" | "note" | "done">> & { due?: string | null };

export interface RunFields {
  name?: string;
  where?: string;
  state?: ManualRun["state"];
  detail?: string;
  progress?: number | null;
  startedAt?: number | null;
  eta?: number | null;
  url?: string;
}

export const api = {
  projects: () => req<ProjectSummary[]>("GET", "/api/projects"),
  createProject: (name: string, folder?: string) => req<ProjectView>("POST", "/api/projects", { name, folder: folder || undefined }),
  project: (id: string) => req<ProjectView>("GET", p(id)),
  deleteProject: (id: string) => req<{ ok: boolean }>("DELETE", p(id)),
  prompt: (id: string) => reqText(`${p(id)}/prompt`),
  archive: (id: string, archived: boolean) => req<ProjectView>("PUT", `${p(id)}/archive`, { archived }),
  saveSettings: (id: string, s: Partial<ProjectSettings>) => req<ProjectView>("PUT", `${p(id)}/settings`, s),

  addTodo: (id: string, t: TodoFields & { title: string }) => req<ProjectView>("POST", `${p(id)}/todos`, t),
  setTodo: (id: string, todo: string, t: TodoFields) => req<ProjectView>("PATCH", `${p(id)}/todos/${todo}`, t),
  deleteTodo: (id: string, todo: string) => req<ProjectView>("DELETE", `${p(id)}/todos/${todo}`),
  setFileTask: (id: string, t: { file: string; line: number; text: string; done: boolean }) => req<ProjectView>("POST", `${p(id)}/file-task`, t),

  saveRoadmap: (id: string, stages: Stage[]) => req<ProjectView>("PUT", `${p(id)}/roadmap`, { stages }),
  setStep: (id: string, step: string, s: { state?: StepState; note?: string }) => req<ProjectView>("PATCH", `${p(id)}/roadmap/${step}`, s),

  runs: (id: string, refresh = false) => req<RunsReport>("GET", `${p(id)}/runs${refresh ? "?refresh=1" : ""}`),
  addRun: (id: string, r: RunFields & { name: string }) => req<ManualRun>("POST", `${p(id)}/runs`, r),
  setRun: (id: string, run: string, r: RunFields) => req<ManualRun>("PATCH", `${p(id)}/runs/${run}`, r),
  deleteRun: (id: string, run: string) => req<{ ok: boolean }>("DELETE", `${p(id)}/runs/${run}`),
  setEta: (id: string, run: string, eta: number | null) => req<{ ok: boolean }>("PUT", `${p(id)}/etas`, { run, eta }),

  git: (id: string) => req<RepoState[]>("GET", `${p(id)}/git`),
  fetchGit: (id: string) => req<{ errors: { folder: string; error: string }[]; repos: RepoState[] }>("POST", `${p(id)}/git/fetch`),
  results: (id: string) => req<ResultsReport>("GET", `${p(id)}/results`),
  sessions: (id: string) => req<Session[]>("GET", `${p(id)}/sessions`),
  open: (id: string, path: string, reveal = false) => req<{ ok: boolean }>("POST", `${p(id)}/open`, { path, reveal }),
  envSet: (name: string) => req<{ set: boolean }>("GET", `/api/env/${encodeURIComponent(name)}`),
};
