// Tells a project's open pages when something changed it from outside (a conversation reporting a
// run, ticking off a to-do…), so they show it at once rather than at their next check.
import type { Response } from "express";

const pages = new Map<string, Set<Response>>();

/** Keeps `res` open as an event stream that says "changed" each time the project changes. */
export function watchChanges(projectId: string, res: Response) {
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive", "X-Accel-Buffering": "no" });
  res.write(": open\n\n");
  let set = pages.get(projectId);
  if (!set) pages.set(projectId, (set = new Set()));
  set.add(res);
  res.on("close", () => {
    set.delete(res);
    if (!set.size) pages.delete(projectId);
  });
}

export function announceChange(projectId: string) {
  for (const res of pages.get(projectId) ?? []) res.write("data: changed\n\n");
}
