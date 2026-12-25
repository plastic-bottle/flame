// Where things are: the app's folder, and its data folder (RESEARCH_DESK_DATA_DIR for a test copy).
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const DATA_DIR = path.resolve(process.env.RESEARCH_DESK_DATA_DIR ?? path.join(ROOT, "data"));
export const PROJECTS_DIR = path.join(DATA_DIR, "projects");
/** Deleted projects, kept in case one was deleted by mistake. */
export const DELETED_DIR = path.join(DATA_DIR, "deleted");
/** Host keys of machines reached over SSH, apart from your own known_hosts (pods reuse addresses). */
export const KNOWN_HOSTS = path.join(DATA_DIR, "known_hosts");
/** Where Claude Code keeps its sessions (CLAUDE_PROJECTS_DIR for a test copy). */
export const CLAUDE_PROJECTS = path.resolve(process.env.CLAUDE_PROJECTS_DIR ?? path.join(os.homedir(), ".claude", "projects"));
