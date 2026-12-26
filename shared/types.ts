// What the server and the page share: projects as stored, and what the server finds out about them
// (runs, git, files, Claude Code sessions).
import type { Flow } from "./flow.ts";

/** A link shown with the project (the GitHub repo, W&B, the slides, Hugging Face…). */
export interface Link {
  label: string;
  url: string;
}

/**
 * Where a project's runs are found. Each kind is checked on its own; one that fails says why and the
 * others still show.
 */
export type RunSource =
  /** Pods in a RunPod account, read with the API key in the environment variable `keyEnv`. */
  | { id: string; kind: "runpod"; match?: string; keyEnv?: string }
  /** A machine reached over SSH (a pod's "IP:port"): its GPUs, what runs on them, its tmux sessions. */
  | { id: string; kind: "ssh"; address: string; user?: string; label?: string }
  /** Apps in a Modal workspace, read with the `modal` command line. */
  | { id: string; kind: "modal"; match?: string; env?: string }
  /** Any command that prints runs as JSON (or one line of progress), run in the project's main folder. */
  | { id: string; kind: "command"; command: string; label?: string };

export type RunSourceKind = RunSource["kind"];

export interface Project {
  id: string;
  name: string;
  /** The project's color, as a hue (0–359). */
  hue: number;
  /** The project's folders (git repositories, usually); the first is the main one. */
  folders: string[];
  links: Link[];
  /** Markdown files whose checkboxes are listed with the to-do list (relative to the main folder). */
  todoFiles: string[];
  /** Markdown files read as roadmaps: headings are stages, checkboxes are steps. */
  roadmapFiles: string[];
  /** Folders whose newest files are listed as results. */
  resultDirs: string[];
  sources: RunSource[];
  /** Whether to list the Claude Code sessions that worked in the project's folders. */
  sessions: boolean;
  createdAt: number;
  /** When the project was archived: it's kept, but out of the way and no longer checked. */
  archivedAt?: number;
}

export interface Todo {
  id: string;
  title: string;
  done: boolean;
  createdAt: number;
  doneAt?: number;
  /** A day, "2026-12-14". */
  due?: string | null;
  /** Who's on it ("me", a teammate, an agent). */
  owner?: string;
  note?: string;
}

export const STEP_STATES = ["planned", "next", "running", "done", "blocked", "dropped"] as const;
export type StepState = (typeof STEP_STATES)[number];

export interface Step {
  id: string;
  title: string;
  state: StepState;
  /** Where it's at, in a few words ("Waiting on a review"): always shown. */
  now?: string;
  /** Its stages, drawn in its details. */
  flow?: Flow;
  /** The rest of the story: what's done, what's left, open choices. Paragraphs, "- " lists, tables. */
  note?: string;
  /** What it found, written the same way. */
  results?: string;
  /** The full write-up: a file in the project, or a link. */
  report?: string;
}

/** The longest `now` the API takes: it's one line, not the story. */
export const NOW_MAX = 90;

export interface Stage {
  id: string;
  title: string;
  steps: Step[];
}

/** A run in one of these states is still going (or may be: a machine that doesn't answer). */
export const ACTIVE_STATES: ReadonlySet<RunState> = new Set(["queued", "starting", "running", "idle", "unreachable", "unknown"]);

export const RUN_STATES = ["queued", "starting", "running", "idle", "paused", "done", "failed", "stopped", "unreachable", "unknown"] as const;
export type RunState = (typeof RUN_STATES)[number];

/** A run added by hand, or through the API (a Claude Code conversation, a script). */
export interface ManualRun {
  id: string;
  name: string;
  where?: string;
  state: RunState;
  detail?: string;
  /** 0 to 1. */
  progress?: number;
  /** What the progress counts, when the job itself says: "213 / 20,000 answers". */
  count?: string;
  startedAt?: number;
  /** When it's expected to finish. */
  eta?: number;
  url?: string;
  createdAt: number;
  updatedAt: number;
}

/** Everything stored for a project (data/projects/<id>.json). */
export interface ProjectData {
  project: Project;
  todos: Todo[];
  roadmap: Stage[];
  runs: ManualRun[];
  /**
   * When runs Flame watches (pods, machines, apps) should finish, set by hand or by a conversation,
   * by run key. Each is dropped once its run has ended or is gone.
   */
  etas: Record<string, number>;
  /** The last version read of each progress file on a watched machine, by "<source id>:<run name>". */
  progressSeen: Record<string, string>;
}

// ------------------------------------------------------------------ markdown files

/** A checkbox in a markdown file ("- [ ] Run the judge"). */
export interface FileTask {
  /** 1-based line in the file. */
  line: number;
  /** Nesting depth (0 for a top-level item). */
  depth: number;
  /** The character between the brackets (" ", "x", "/", "-", "!"). */
  mark: string;
  state: StepState;
  text: string;
}

/** The tasks under one heading of a markdown file. */
export interface FileSection {
  title: string;
  line: number;
  tasks: FileTask[];
}

export interface FileTasks {
  /** As given in the project ("TODO.md"). */
  file: string;
  /** Full path. */
  path: string;
  sections: FileSection[];
  error?: string;
}

/** A project with what its markdown files say. */
export interface ProjectView extends ProjectData {
  todoFiles: FileTasks[];
  roadmapFiles: FileTasks[];
  /** Folders that aren't there. */
  missing: string[];
}

/** What the overview shows of each project. */
export interface ProjectSummary {
  project: Project;
  openTodos: number;
  steps: { done: number; total: number; running: string[]; next: string[] };
}

// ------------------------------------------------------------------ runs

export interface GpuState {
  name: string;
  /** Percent. */
  util?: number;
  /** MiB. */
  memUsed?: number;
  memTotal?: number;
}

/** A process or tmux session on a machine. */
export interface Job {
  name: string;
  /** Seconds it has been running. */
  elapsed?: number;
  /** "gpu" for a process using a GPU, "tmux" for a session. */
  kind: "gpu" | "tmux" | "task";
}

export interface Run {
  /** Unique within the project: `<source id>:<id>`. */
  key: string;
  /** The source's id, or "manual". */
  source: string;
  /** "RunPod", "Modal", the machine's address… */
  where: string;
  name: string;
  state: RunState;
  detail?: string;
  progress?: number;
  count?: string;
  startedAt?: number;
  eta?: number;
  /** When its source last said something about it (manual runs: when it was last reported). */
  updatedAt?: number;
  /** Dollars an hour. */
  costPerHour?: number;
  /** "2× B300". */
  gpu?: string;
  gpus?: GpuState[];
  /** "root@203.0.113.7 -p 37546", for SSH. */
  ssh?: string;
  url?: string;
  jobs?: Job[];
  /** A run added by hand or through the API: it can be changed and deleted here. */
  manual?: boolean;
  manualId?: string;
}

export interface SourceStatus {
  id: string;
  kind: RunSourceKind;
  label: string;
  ok: boolean;
  error?: string;
  checkedAt: number;
  count: number;
}

export interface RunsReport {
  runs: Run[];
  sources: SourceStatus[];
  checkedAt: number;
}

// ------------------------------------------------------------------ git

export interface Commit {
  hash: string;
  subject: string;
  author: string;
  /** ms */
  at: number;
}

export type ChangeKind = "modified" | "added" | "deleted" | "renamed" | "untracked" | "conflict";

export interface Change {
  path: string;
  kind: ChangeKind;
  staged: boolean;
}

/** A branch other than the checked-out one with commits on no remote. */
export interface BranchAhead {
  name: string;
  ahead: number;
  upstream?: string;
  at: number;
}

export interface RepoState {
  folder: string;
  name: string;
  ok: boolean;
  error?: string;
  branch?: string;
  /** "origin/main" */
  upstream?: string;
  ahead: number;
  behind: number;
  /** Commits on the checked-out branch that aren't pushed (on no remote when it has no upstream). */
  unpushed: Commit[];
  changes: Change[];
  branches: BranchAhead[];
  /** When the remote was last fetched: how fresh `behind` is. */
  fetchedAt?: number;
  /** The remote on the web ("https://github.com/owner/repo"). */
  webUrl?: string;
  head?: Commit;
}

// ------------------------------------------------------------------ results and sessions

export interface ResultFile {
  path: string;
  /** Relative to the results folder's parent project folder. */
  rel: string;
  size: number;
  mtime: number;
}

export interface ResultsReport {
  files: ResultFile[];
  missing: string[];
}

/** A Claude Code session that worked in one of the project's folders. */
export interface Session {
  id: string;
  title: string;
  /** The worktree branch, for a session in a worktree. */
  branch?: string;
  lastActive: number;
  /** Written to in the last two minutes. */
  active: boolean;
}
