// The Claude Code sessions that worked in a project's folders (and their worktrees), newest first, from
// the transcripts Claude Code keeps in ~/.claude/projects. Only each file's ends are read: transcripts
// run to many megabytes.
import fs from "node:fs";
import path from "node:path";
import type { Session } from "../shared/types.ts";
import { CLAUDE_PROJECTS } from "./paths.ts";

/** Claude Code's folder name for a working folder: every character but letters and digits becomes "-". */
export const encodeFolder = (folder: string) => path.resolve(folder).replace(/[^a-zA-Z0-9]/g, "-");

function readSlice(file: string, from: number, length: number): string {
  const fd = fs.openSync(file, "r");
  try {
    const buf = Buffer.alloc(length);
    const n = fs.readSync(fd, buf, 0, length, from);
    return buf.toString("utf8", 0, n);
  } finally {
    fs.closeSync(fd);
  }
}

/** The last value of a JSON string field in `text` ("customTitle":"…"). */
function lastString(text: string, field: string): string | undefined {
  const re = new RegExp(`"${field}":"((?:[^"\\\\]|\\\\.)*)"`, "g");
  let found: string | undefined;
  for (let m = re.exec(text); m; m = re.exec(text)) found = m[1];
  if (found === undefined) return undefined;
  try {
    return JSON.parse(`"${found}"`) as string;
  } catch {
    return found;
  }
}

/** The first thing the user typed, for a session with no title. */
function firstPrompt(head: string): string | undefined {
  for (const line of head.split("\n")) {
    if (!line.includes('"type":"user"')) continue;
    try {
      const rec = JSON.parse(line) as { isMeta?: boolean; message?: { content?: unknown } };
      if (rec.isMeta) continue;
      const c = rec.message?.content;
      const text = typeof c === "string" ? c : Array.isArray(c) ? (c.find((x: { type?: string }) => x?.type === "text") as { text?: string } | undefined)?.text : undefined;
      if (text && !text.startsWith("<")) return text.replace(/\s+/g, " ").trim();
    } catch {
      // a line cut off at the end of the slice
    }
  }
  return undefined;
}

export function readSession(file: string, now = Date.now()): Session | null {
  let st: fs.Stats;
  try {
    st = fs.statSync(file);
  } catch {
    return null;
  }
  const size = st.size;
  const tailLen = Math.min(size, 256 * 1024);
  const tail = readSlice(file, size - tailLen, tailLen);
  let title = lastString(tail, "customTitle") || lastString(tail, "aiTitle");
  let head = "";
  if (!title && size > tailLen) {
    head = readSlice(file, 0, Math.min(size, 256 * 1024));
    title = lastString(head, "customTitle") || lastString(head, "aiTitle");
  }
  if (!title) title = firstPrompt(head || tail);
  if (!title) return null;
  const short = title.length > 90 ? `${title.slice(0, 89)}…` : title;
  return {
    id: path.basename(file, ".jsonl"),
    title: short,
    branch: lastString(tail, "gitBranch"),
    lastActive: st.mtimeMs,
    active: now - st.mtimeMs < 2 * 60_000,
  };
}

export function projectSessions(folders: string[], limit = 12): Session[] {
  let dirs: string[];
  try {
    dirs = fs.readdirSync(CLAUDE_PROJECTS);
  } catch {
    return [];
  }
  const wanted = folders.map(encodeFolder);
  // The folder itself, and its worktrees (<folder>/.claude/worktrees/<name>).
  const mine = dirs.filter((d) => wanted.some((w) => d.toLowerCase() === w.toLowerCase() || d.toLowerCase().startsWith(`${w.toLowerCase()}--claude-worktrees-`)));
  const files: { file: string; mtime: number; worktree: boolean }[] = [];
  for (const d of mine) {
    const dir = path.join(CLAUDE_PROJECTS, d);
    const worktree = d.toLowerCase().includes("--claude-worktrees-");
    for (const name of fs.readdirSync(dir)) {
      if (!name.endsWith(".jsonl")) continue;
      try {
        files.push({ file: path.join(dir, name), mtime: fs.statSync(path.join(dir, name)).mtimeMs, worktree });
      } catch {
        // gone
      }
    }
  }
  files.sort((a, b) => b.mtime - a.mtime);
  const sessions: Session[] = [];
  for (const f of files) {
    if (sessions.length >= limit) break;
    const s = readSession(f.file);
    // The branch says something only for a session in a worktree of its own.
    if (s) sessions.push(f.worktree ? s : { ...s, branch: undefined });
  }
  return sessions;
}
