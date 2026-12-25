// Small JSON files on disk, written atomically so a crash mid-write never leaves half a file.
import fs from "node:fs";
import path from "node:path";

export function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8").replace(/^﻿/, "")) as T;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") console.error(`Could not read ${file}:`, (err as Error).message);
    return fallback;
  }
}

export function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, file);
}

/** Whether `p` is `root` or inside it (case-insensitively on Windows). */
export function isInside(root: string, p: string): boolean {
  const norm = (s: string) => (process.platform === "win32" ? path.resolve(s).toLowerCase() : path.resolve(s));
  const rel = path.relative(norm(root), norm(p));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}
