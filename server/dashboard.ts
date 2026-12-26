// The dashboard as text, for Claude Code conversations (see prompt.ts): what they read before they
// start, and whenever they need to know how the project stands.
import { flowText, placeBlocks } from "../shared/flow.ts";
import type { ProjectView, RepoState, RunsReport } from "../shared/types.ts";

const ago = (at: number) => {
  const m = Math.round((Date.now() - at) / 60_000);
  return m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};
const ENDED = new Set(["done", "failed", "stopped"]);
export const when = (at: number) => new Date(at).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });

/** The dashboard as text: runs, the roadmap with step ids, open to-dos, git. */
export function dashboardText(v: ProjectView, runs: RunsReport, git: RepoState[]): string {
  const p = v.project;
  const lines: string[] = [`Project "${p.name}" (id ${p.id}). Folders: ${p.folders.join("; ") || "none"}. Now: ${when(Date.now())}.`, "", "## Runs"];
  if (!runs.runs.length) lines.push("None.");
  for (const r of runs.runs) {
    const parts = [
      `[${r.state}] ${r.name}${r.where && r.where !== r.name ? ` (${r.where})` : ""}`,
      r.gpu,
      r.gpus?.some((g) => g.util !== undefined) ? `GPU use ${r.gpus.map((g) => `${g.util ?? "?"}%`).join(", ")}` : undefined,
      r.detail,
      r.progress !== undefined ? `${Math.round(r.progress * 100)}% done${r.count ? ` (${r.count})` : ""}` : r.count,
      r.startedAt ? `started ${ago(r.startedAt)}` : undefined,
      r.eta && !ENDED.has(r.state) ? `expected to finish ${when(r.eta)}` : undefined,
      r.costPerHour ? `$${r.costPerHour.toFixed(2)}/h` : undefined,
      r.ssh,
      r.manual && r.updatedAt ? `last reported ${ago(r.updatedAt)}` : undefined,
    ].filter(Boolean);
    lines.push(`- ${parts.join("; ")}`);
    for (const j of r.jobs ?? []) lines.push(`  - ${j.kind}: ${j.name}`);
  }
  for (const s of runs.sources.filter((x) => !x.ok)) lines.push(`- Source "${s.label}" can't be read: ${s.error}`);

  lines.push("", "## Roadmap");
  if (!v.roadmap.length && !v.roadmapFiles.some((f) => f.sections.length)) lines.push("Empty.");
  for (const s of v.roadmap) {
    lines.push(`### ${s.title}`);
    for (const x of s.steps) {
      lines.push(`- [${x.state}] ${x.title} (id ${x.id})${x.now ? `: ${x.now}` : ""}`);
      if (x.flow) {
        lines.push(`  flow: ${flowText(x.flow)}`);
        for (const b of placeBlocks(x.flow)) if (b.block.note) lines.push(`    ${b.path}: ${b.block.note}`);
      }
      for (const k of ["note", "results", "report"] as const) if (x[k]) lines.push(`  ${k}: ${x[k].replace(/\n/g, "\n    ")}`);
    }
  }
  for (const f of v.roadmapFiles) {
    for (const s of f.sections) {
      lines.push(`### ${s.title || f.file} (from ${f.file}; edit the file to change these)`);
      for (const t of s.tasks) lines.push(`${"  ".repeat(t.depth)}- [${t.state}] ${t.text} (line ${t.line})`);
    }
  }

  lines.push("", "## To-do");
  const open = v.todos.filter((t) => !t.done);
  if (!open.length) lines.push("Nothing open here.");
  for (const t of open) lines.push(`- ${t.title} (id ${t.id})${t.owner ? `, ${t.owner}` : ""}${t.due ? `, due ${t.due}` : ""}${t.note ? `: ${t.note}` : ""}`);
  for (const f of v.todoFiles) {
    // Open tasks, each indented under its open ancestors only (one whose parent is ticked off moves out).
    const shown: string[] = [];
    for (const sec of f.sections) {
      const above: { depth: number; open: boolean }[] = [];
      for (const t of sec.tasks) {
        while (above.length && above[above.length - 1].depth >= t.depth) above.pop();
        const open = t.state !== "done" && t.state !== "dropped";
        if (open) shown.push(`${"  ".repeat(above.filter((x) => x.open).length)}- [${t.state}] ${t.text} (line ${t.line})`);
        above.push({ depth: t.depth, open });
      }
    }
    if (shown.length) lines.push(`From ${f.file} (edit the file to change these):`, ...shown);
  }

  lines.push("", "## Git");
  for (const r of git) {
    if (!r.ok) {
      lines.push(`- ${r.folder}: ${r.error}`);
      continue;
    }
    lines.push(
      `- ${r.name} on ${r.branch ?? "a detached HEAD"}${r.upstream ? ` (tracks ${r.upstream})` : ""}: ${r.ahead} to push, ${r.behind} to pull as of the last fetch${r.fetchedAt ? ` (${ago(r.fetchedAt)})` : ""}, ${r.changes.length} uncommitted changes`,
    );
    for (const c of r.unpushed.slice(0, 10)) lines.push(`  - unpushed ${c.hash.slice(0, 7)} ${c.subject}`);
    for (const b of r.branches) lines.push(`  - branch ${b.name}: ${b.ahead} commits on no remote`);
  }
  return lines.join("\n");
}
