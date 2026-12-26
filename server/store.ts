// The projects, one JSON file each in data/projects. Every change reads, changes and writes the file in
// one go (synchronously), so changes from the page and from agents through the API never interleave.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { NotFoundError } from "../core/server/http.ts";
import { readJson, writeJson } from "../core/server/jsonStore.ts";
import type { ProjectData } from "../shared/types.ts";
import { DELETED_DIR, PROJECTS_DIR } from "./paths.ts";

export const newId = () => crypto.randomBytes(4).toString("hex");

const fileOf = (id: string) => path.join(PROJECTS_DIR, `${id}.json`);

/** Fills in what an older or hand-written file leaves out. */
function complete(d: ProjectData): ProjectData {
  const p = d.project;
  return {
    project: {
      ...p,
      hue: p.hue ?? 160,
      folders: p.folders ?? [],
      links: p.links ?? [],
      todoFiles: p.todoFiles ?? [],
      roadmapFiles: p.roadmapFiles ?? [],
      resultDirs: p.resultDirs ?? [],
      sources: p.sources ?? [],
      sessions: p.sessions ?? true,
      createdAt: p.createdAt ?? Date.now(),
    },
    todos: d.todos ?? [],
    roadmap: d.roadmap ?? [],
    runs: d.runs ?? [],
    etas: d.etas ?? {},
    progressSeen: d.progressSeen ?? {},
  };
}

export function listProjects(): ProjectData[] {
  let names: string[] = [];
  try {
    names = fs.readdirSync(PROJECTS_DIR).filter((n) => n.endsWith(".json"));
  } catch {
    return [];
  }
  return names
    .map((n) => readJson<ProjectData | null>(path.join(PROJECTS_DIR, n), null))
    .filter((d): d is ProjectData => !!d?.project?.id)
    .map(complete)
    .sort((a, b) => a.project.createdAt - b.project.createdAt);
}

export function getProject(id: string): ProjectData {
  if (!/^[a-z0-9-]+$/.test(id)) throw new NotFoundError(`No project ${id}.`);
  const d = readJson<ProjectData | null>(fileOf(id), null);
  if (!d?.project) throw new NotFoundError(`No project ${id}.`);
  return complete(d);
}

/** Changes a project: `change` edits the data in place (or returns a value to pass back). */
export function updateProject<T = void>(id: string, change: (d: ProjectData) => T): { data: ProjectData; result: T } {
  const data = getProject(id);
  const result = change(data);
  writeJson(fileOf(id), data);
  return { data, result };
}

export function saveNew(data: ProjectData) {
  writeJson(fileOf(data.project.id), data);
}

/** An id for a new project, from its name: "Fine-tuning on Lean proofs" → "fine-tuning-on-lean-proofs". */
export function idFor(name: string): string {
  const base =
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40)
      .replace(/-+$/, "") || "project";
  let id = base;
  for (let n = 2; fs.existsSync(fileOf(id)); n++) id = `${base}-${n}`;
  return id;
}

/** Moves the project's file to data/deleted, where it can be brought back by hand. */
export function deleteProject(id: string) {
  getProject(id);
  fs.mkdirSync(DELETED_DIR, { recursive: true });
  fs.renameSync(fileOf(id), path.join(DELETED_DIR, `${id}-${Date.now()}.json`));
}
