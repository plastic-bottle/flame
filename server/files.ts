// A project's files: its markdown to-do and roadmap files, its newest results, and what a new project's
// folder already has (so a new project starts with them filled in).
import fs from "node:fs";
import path from "node:path";
import { isInside } from "../core/server/jsonStore.ts";
import { parseTasks, setTaskDone } from "../shared/markdown.ts";
import type { FileTasks, Project, ResultFile, ResultsReport } from "../shared/types.ts";

/** A path from the project's settings: relative ones are in the main folder. */
export function resolveIn(project: Project, p: string): string {
  const main = project.folders[0];
  return path.isAbsolute(p) || !main ? path.resolve(p) : path.resolve(main, p);
}

export function readTaskFiles(project: Project, files: string[]): FileTasks[] {
  return files.map((file) => {
    const full = resolveIn(project, file);
    try {
      return { file, path: full, sections: parseTasks(fs.readFileSync(full, "utf8")) };
    } catch (err) {
      const missing = (err as NodeJS.ErrnoException).code === "ENOENT";
      return { file, path: full, sections: [], error: missing ? "Not found" : (err as Error).message };
    }
  });
}

/** Ticks or unticks a checkbox in one of the project's to-do or roadmap files. */
export function setFileTask(project: Project, file: string, line: number, text: string, done: boolean): boolean {
  if (![...project.todoFiles, ...project.roadmapFiles].includes(file)) return false;
  const full = resolveIn(project, file);
  const source = fs.readFileSync(full, "utf8");
  const next = setTaskDone(source, line, text, done);
  if (next === null) return false;
  fs.writeFileSync(full, next);
  return true;
}

const SKIP = new Set(["node_modules", "__pycache__", ".venv", "venv", ".git", ".pytest_cache", ".mypy_cache"]);
const MAX_ENTRIES = 5000;

/** The newest files under the project's results folders. */
export function newestResults(project: Project, limit = 12): ResultsReport {
  const files: ResultFile[] = [];
  const missing: string[] = [];
  let seen = 0;
  const main = project.folders[0] ?? "";
  const walk = (dir: string, depth: number) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (++seen > MAX_ENTRIES) return;
      if (e.name.startsWith(".") || SKIP.has(e.name)) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (depth < 4) walk(full, depth + 1);
      } else if (e.isFile()) {
        try {
          const st = fs.statSync(full);
          files.push({ path: full, rel: main && isInside(main, full) ? path.relative(main, full) : full, size: st.size, mtime: st.mtimeMs });
        } catch {
          // gone since it was listed
        }
      }
    }
  };
  for (const d of project.resultDirs) {
    const full = resolveIn(project, d);
    if (!fs.existsSync(full)) missing.push(d);
    else walk(full, 0);
  }
  files.sort((a, b) => b.mtime - a.mtime);
  return { files: files.slice(0, limit), missing };
}

/** Whether `p` is in one of the project's folders or results folders (what the page may open). */
export function inProject(project: Project, p: string): boolean {
  const roots = [...project.folders, ...project.resultDirs.map((d) => resolveIn(project, d))];
  return roots.some((r) => isInside(r, p));
}

const TODO_NAMES = ["TODO.md", "todo.md", "TASKS.md", "docs/TODO.md"];
const ROADMAP_NAMES = ["ROADMAP.md", "roadmap.md", "PLAN.md", "docs/ROADMAP.md", "docs/roadmap.md", "docs/plan.md"];
const RESULT_NAMES = ["results", "docs/results", "figures", "reports", "outputs"];

/** What a new project in `folder` starts with: the files and folders it has that the dashboard reads. */
export function detectSetup(folder: string) {
  const has = (p: string) => fs.existsSync(path.join(folder, p));
  const hasTasks = (p: string) => {
    try {
      return parseTasks(fs.readFileSync(path.join(folder, p), "utf8")).length > 0;
    } catch {
      return false;
    }
  };
  // On Windows "TODO.md" and "todo.md" are the same file.
  const once = (names: string[]) => names.filter((n, i) => names.findIndex((m) => m.toLowerCase() === n.toLowerCase()) === i);
  return {
    todoFiles: once(TODO_NAMES.filter(hasTasks)),
    roadmapFiles: once(ROADMAP_NAMES.filter(hasTasks)),
    resultDirs: once(RESULT_NAMES.filter(has)),
  };
}
