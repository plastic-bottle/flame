// Opening a file in the system's default app, or showing it in the file manager.
import { spawn } from "node:child_process";
import path from "node:path";

// No windowsHide: on Windows it starts the program hidden, and Explorer (or the app it opens a file
// with) keeps its window hidden.
const detached = (cmd: string, args: string[]) => spawn(cmd, args, { detached: true, stdio: "ignore" }).unref();

export function openPath(file: string) {
  if (process.platform === "win32") detached("explorer.exe", [file]);
  else if (process.platform === "darwin") detached("open", [file]);
  else detached("xdg-open", [file]);
}

export function revealPath(file: string) {
  if (process.platform === "win32") detached("explorer.exe", [`/select,${file}`]);
  else if (process.platform === "darwin") detached("open", ["-R", file]);
  else detached("xdg-open", [path.dirname(file)]);
}
