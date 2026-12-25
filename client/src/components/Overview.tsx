// Every project at a glance: what's running and what it costs, what needs attention, open to-dos,
// unpushed work, and where the roadmap stands. Archived projects are listed under them, folded.
import { useNow } from "../../../core/client/hooks.tsx";
import type { ProjectSummary, RepoState, RunsReport } from "../../../shared/types.ts";
import { ACTIVE_STATES, dateLabel, money } from "../lib/format.ts";
import { StepMark } from "./RoadmapPanel.tsx";
import { Chevron, Icon } from "./Icon.tsx";
import { CodeText } from "./ui.tsx";

interface Props {
  projects: ProjectSummary[] | null;
  archived: ProjectSummary[];
  archivedOpen: boolean;
  onToggleArchived: () => void;
  runs: Record<string, RunsReport | undefined>;
  git: Record<string, RepoState[] | undefined>;
  onOpen: (id: string) => void;
  onNew: () => void;
}

export function Overview(props: Props) {
  useNow(30_000);
  return (
    <div className="overview">
      <div className="cards">
        {props.projects?.map((s) => <ProjectCard key={s.project.id} summary={s} runs={props.runs[s.project.id]} git={props.git[s.project.id]} onOpen={() => props.onOpen(s.project.id)} />)}
        <button className="card new-card" onClick={props.onNew}>
          <Icon name="plus" size={16} />
          New project
        </button>
      </div>
      {props.archived.length > 0 && (
        <section className="archived-section">
          <button className="archived-head" aria-expanded={props.archivedOpen} onClick={props.onToggleArchived}>
            Archived
            <span className="faint">{props.archived.length}</span>
            <Chevron open={props.archivedOpen} />
          </button>
          {props.archivedOpen && (
            <div className="archived-list">
              {props.archived.map((s) => (
                <button key={s.project.id} className="archived-row" onClick={() => props.onOpen(s.project.id)} style={{ "--h": s.project.hue } as React.CSSProperties}>
                  <span className="project-dot" />
                  <span className="project-name">{s.project.name}</span>
                  <span className="faint">{dateLabel(s.project.archivedAt!)}</span>
                </button>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function ProjectCard({ summary: s, runs, git, onOpen }: { summary: ProjectSummary; runs?: RunsReport; git?: RepoState[]; onOpen: () => void }) {
  const active = runs?.runs.filter((r) => ACTIVE_STATES.has(r.state)) ?? [];
  const going = active.filter((r) => r.state === "running" || r.state === "starting" || r.state === "queued");
  const perHour = active.reduce((n, r) => n + (r.costPerHour ?? 0), 0);
  const attention = [
    ...active.filter((r) => r.state === "idle").map((r) => ({ cls: "gap", text: `${r.name} is idle${r.costPerHour ? ` at ${money(r.costPerHour)}/h` : ""}` })),
    ...active.filter((r) => r.state === "unreachable").map((r) => ({ cls: "error", text: `${r.name} doesn't answer` })),
    ...(runs?.runs.filter((r) => r.state === "failed") ?? []).map((r) => ({ cls: "error", text: `${r.name} failed` })),
    ...(runs?.sources.filter((x) => !x.ok) ?? []).map((x) => ({ cls: "error", text: `${x.label}: ${x.error}` })),
  ];
  const toPush = git?.reduce((n, r) => n + r.ahead + r.branches.reduce((m, b) => m + b.ahead, 0), 0) ?? 0;
  const uncommitted = git?.reduce((n, r) => n + r.changes.length, 0) ?? 0;
  const toPull = git?.reduce((n, r) => n + r.behind, 0) ?? 0;
  const st = s.steps;
  return (
    <button className="card" onClick={onOpen} style={{ "--h": s.project.hue } as React.CSSProperties}>
      <div className="card-head">
        <span className="project-dot" />
        <span className="card-name">{s.project.name}</span>
      </div>
      <div className="card-stats">
        <Stat n={going.length} label="running" strong={going.length > 0} />
        {perHour > 0 && <span className="card-burn">{money(perHour)}/h</span>}
        <Stat n={s.openTodos} label="to-do" />
        {git && <Stat n={toPush} label="to push" />}
        {uncommitted > 0 && <Stat n={uncommitted} label="uncommitted" />}
        {toPull > 0 && <Stat n={toPull} label="to pull" />}
      </div>
      {st.total > 0 && (
        <div className="card-roadmap">
          <div className="card-progress">
            <span style={{ width: `${(st.done / st.total) * 100}%` }} />
          </div>
          <span className="faint">
            {st.done}/{st.total}
          </span>
        </div>
      )}
      {(st.running.length > 0 || st.next.length > 0) && (
        <ul className="card-steps">
          {st.running.slice(0, 2).map((t) => (
            <li key={`r${t}`}>
              <StepMark state="running" />
              <CodeText text={t} />
            </li>
          ))}
          {st.running.length === 0 &&
            st.next.slice(0, 1).map((t) => (
              <li key={`n${t}`} className="faint">
                <StepMark state="next" />
                <CodeText text={t} />
              </li>
            ))}
        </ul>
      )}
      {attention.slice(0, 3).map((a, i) => (
        <div key={i} className={`card-alert ${a.cls}`}>
          {a.text}
        </div>
      ))}
    </button>
  );
}

function Stat({ n, label, strong }: { n: number; label: string; strong?: boolean }) {
  return (
    <span className={`stat ${n === 0 ? "zero" : ""} ${strong ? "strong" : ""}`}>
      <b>{n}</b> {label}
    </span>
  );
}
