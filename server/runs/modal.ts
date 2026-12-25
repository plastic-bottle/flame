// Apps in a Modal workspace, from `modal app list --json` (which signs in with your Modal token).
import type { Run, RunState } from "../../shared/types.ts";
import { lastError, run } from "../exec.ts";

type Json = Record<string, unknown>;

/** A key of Modal's JSON, whatever its spelling ("App ID", "app_id", "appId"). */
function field(o: Json, name: string): unknown {
  const want = name.toLowerCase().replace(/[^a-z]/g, "");
  for (const [k, v] of Object.entries(o)) if (k.toLowerCase().replace(/[^a-z]/g, "") === want) return v;
  return undefined;
}

export function parseModalApps(out: string, sourceId: string, match?: string, now = Date.now()): Run[] {
  const list = JSON.parse(out) as unknown;
  if (!Array.isArray(list)) throw new Error("Modal's app list wasn't a list.");
  const runs: Run[] = [];
  for (const a of list as Json[]) {
    const id = String(field(a, "App ID") ?? field(a, "id") ?? "");
    const name = String(field(a, "Description") ?? field(a, "name") ?? id);
    if (match && !name.toLowerCase().includes(match.toLowerCase())) continue;
    const st = String(field(a, "State") ?? "").toLowerCase();
    const tasks = Number(field(a, "Tasks") ?? 0) || 0;
    const stopped = String(field(a, "Stopped at") ?? "").trim();
    // Stopped apps are history; deployed ones with nothing running are only listed while they have tasks.
    if (st.includes("stop") || (stopped && stopped !== "None" && stopped !== "-")) continue;
    let state: RunState;
    if (st.includes("ephemeral") || st.includes("running")) state = "running";
    else if (st.includes("deployed")) state = tasks > 0 ? "running" : "idle";
    else if (st.includes("deploying") || st.includes("initializing")) state = "starting";
    else state = "unknown";
    if (state === "idle") continue;
    const created = Date.parse(String(field(a, "Created at") ?? ""));
    runs.push({
      key: `${sourceId}:${id || name}`,
      source: sourceId,
      where: "Modal",
      name,
      state,
      detail: [st, tasks ? `${tasks} ${tasks === 1 ? "container" : "containers"}` : ""].filter(Boolean).join(" · "),
      startedAt: Number.isFinite(created) ? created : undefined,
      url: id ? `https://modal.com/apps?search=${encodeURIComponent(id)}` : "https://modal.com/apps",
      updatedAt: now,
    });
  }
  return runs;
}

export async function listModal(sourceId: string, match?: string, env?: string): Promise<Run[]> {
  const r = await run("modal", ["app", "list", "--json", ...(env ? ["--env", env] : [])], {
    timeoutMs: 45_000,
    env: { ...process.env, PYTHONWARNINGS: "ignore", PYTHONIOENCODING: "utf-8" },
  });
  if (r.timedOut) throw new Error("Modal didn't answer in time.");
  if (r.code !== 0) {
    const err = lastError(r.stderr).replace(/^Error:\s*/, "");
    throw new Error(/token/i.test(err) ? `${err}. Sign in again with: modal token new` : err || "modal app list failed");
  }
  const start = r.stdout.indexOf("[");
  if (start < 0) throw new Error("Modal printed no list of apps.");
  return parseModalApps(r.stdout.slice(start), sourceId, match);
}
