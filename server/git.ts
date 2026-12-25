// What's outstanding in a project's git repositories: commits not pushed, commits to pull (as of the
// last fetch), uncommitted changes, and other branches (agents' worktrees) with commits on no remote.
// Read-only, and without taking git's index lock, so it never gets in the way of an agent committing.
import fs from "node:fs";
import path from "node:path";
import type { BranchAhead, Change, ChangeKind, Commit, RepoState } from "../shared/types.ts";
import { lastError, run } from "./exec.ts";

const ENV = { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0", LC_ALL: "C" };

const git = (cwd: string, args: string[], timeoutMs = 15_000) => run("git", ["-c", "core.quotepath=off", ...args], { cwd, env: ENV, timeoutMs });

/** `git status --porcelain=v2 --branch -z`, read. */
export function parseStatus(out: string) {
  let branch: string | undefined;
  let upstream: string | undefined;
  let ahead = 0;
  let behind = 0;
  const changes: Change[] = [];
  const fields = out.split("\0");
  for (let i = 0; i < fields.length; i++) {
    const f = fields[i];
    if (!f) continue;
    if (f.startsWith("# branch.head ")) branch = f.slice(14);
    else if (f.startsWith("# branch.upstream ")) upstream = f.slice(18);
    else if (f.startsWith("# branch.ab ")) {
      const m = /\+(\d+) -(\d+)/.exec(f);
      if (m) [ahead, behind] = [Number(m[1]), Number(m[2])];
    } else if (f.startsWith("1 ") || f.startsWith("2 ")) {
      const parts = f.split(" ");
      const xy = parts[1];
      const p = parts.slice(f.startsWith("1 ") ? 8 : 9).join(" ");
      if (f.startsWith("2 ")) i++; // the original path of a rename follows
      const staged = xy[0] !== ".";
      const code = staged ? xy[0] : xy[1];
      const kind: ChangeKind = f.startsWith("2 ") ? "renamed" : code === "A" ? "added" : code === "D" ? "deleted" : "modified";
      changes.push({ path: p, kind, staged });
    } else if (f.startsWith("u ")) changes.push({ path: f.split(" ").slice(10).join(" "), kind: "conflict", staged: false });
    else if (f.startsWith("? ")) changes.push({ path: f.slice(2), kind: "untracked", staged: false });
  }
  if (branch === "(detached)") branch = undefined;
  return { branch, upstream, ahead, behind, changes };
}

const SEP = "\x1f";
const LOG_FORMAT = `--format=%H${SEP}%ct${SEP}%an${SEP}%s`;

export function parseLog(out: string): Commit[] {
  return out
    .split("\n")
    .filter((l) => l.includes(SEP))
    .map((l) => {
      const [hash, ct, author, ...subject] = l.split(SEP);
      return { hash, at: Number(ct) * 1000, author, subject: subject.join(SEP) };
    });
}

/** The repository's page on the web, from its remote's address (GitHub, GitLab, Bitbucket…). */
export function webUrl(remote: string): string | undefined {
  const r = remote.trim();
  const scp = /^[\w.-]+@([\w.-]+):(.+?)(?:\.git)?\/?$/.exec(r);
  if (scp) return `https://${scp[1]}/${scp[2]}`;
  const ssh = /^ssh:\/\/(?:[\w.-]+@)?([\w.-]+)(?::\d+)?\/(.+?)(?:\.git)?\/?$/.exec(r);
  if (ssh) return `https://${ssh[1]}/${ssh[2]}`;
  const http = /^https?:\/\/(?:[^@/]+@)?([^/]+)\/(.+?)(?:\.git)?\/?$/.exec(r);
  if (http) return `https://${http[1]}/${http[2]}`;
  return undefined;
}

export async function repoState(folder: string): Promise<RepoState> {
  const name = path.basename(folder);
  const base: RepoState = { folder, name, ok: false, ahead: 0, behind: 0, unpushed: [], changes: [], branches: [] };
  if (!fs.existsSync(folder)) return { ...base, error: "Folder not found" };
  const status = await git(folder, ["status", "--porcelain=v2", "--branch", "-z"]);
  if (status.code !== 0) {
    const err = lastError(status.stderr);
    return { ...base, error: /not a git repository/i.test(err) ? "Not a git repository" : err || "git failed" };
  }
  const s = parseStatus(status.stdout);
  const [remotes, gitDir, headLog] = await Promise.all([
    git(folder, ["remote"]),
    git(folder, ["rev-parse", "--git-common-dir"]),
    git(folder, ["log", "-1", LOG_FORMAT]),
  ]);
  const remoteNames = remotes.stdout.split("\n").map((r) => r.trim()).filter(Boolean);
  const hasRemote = remoteNames.length > 0;

  // What isn't pushed: past the upstream, or with no upstream, on no remote at all.
  let unpushed: Commit[] = [];
  let ahead = s.ahead;
  if (s.branch && (s.upstream || hasRemote)) {
    const range = s.upstream ? ["@{upstream}..HEAD"] : ["HEAD", "--not", "--remotes"];
    const [log, count] = await Promise.all([git(folder, ["log", LOG_FORMAT, "-n", "30", ...range]), git(folder, ["rev-list", "--count", ...range])]);
    unpushed = parseLog(log.stdout);
    ahead = Number(count.stdout.trim()) || unpushed.length;
  }

  // Other branches with commits on no remote (or, without remotes, none are counted: nothing is pushed anywhere).
  const branches: BranchAhead[] = [];
  if (hasRemote) {
    const refs = await git(folder, ["for-each-ref", "--sort=-committerdate", "--count=40", `--format=%(refname:short)${SEP}%(upstream:short)${SEP}%(committerdate:unix)`, "refs/heads"]);
    const others = refs.stdout
      .split("\n")
      .filter((l) => l.includes(SEP))
      .map((l) => l.split(SEP))
      .filter(([b]) => b !== s.branch);
    const counts = await Promise.all(others.map(([b]) => git(folder, ["rev-list", "--count", b, "--not", "--remotes"])));
    others.forEach(([b, up, at], i) => {
      const n = Number(counts[i].stdout.trim());
      if (n > 0) branches.push({ name: b, ahead: n, upstream: up || undefined, at: Number(at) * 1000 });
    });
  }

  let fetchedAt: number | undefined;
  try {
    const dir = path.resolve(folder, gitDir.stdout.trim());
    fetchedAt = fs.statSync(path.join(dir, "FETCH_HEAD")).mtimeMs;
  } catch {
    // never fetched
  }
  let web: string | undefined;
  if (hasRemote) {
    const remote = remoteNames.includes("origin") ? "origin" : remoteNames[0];
    const url = await git(folder, ["remote", "get-url", remote]);
    web = webUrl(url.stdout);
  }
  return {
    ...base,
    ok: true,
    branch: s.branch,
    upstream: s.upstream,
    ahead,
    behind: s.behind,
    unpushed,
    changes: s.changes,
    branches,
    fetchedAt,
    webUrl: web,
    head: parseLog(headLog.stdout)[0],
  };
}

/** Fetches every remote, so "to pull" is up to date. */
export async function fetchRepo(folder: string): Promise<string | null> {
  const r = await git(folder, ["fetch", "--all", "--prune", "--quiet"], 90_000);
  if (r.timedOut) return "Fetching took too long.";
  return r.code === 0 ? null : lastError(r.stderr) || "git fetch failed";
}
