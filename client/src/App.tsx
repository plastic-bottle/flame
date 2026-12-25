// The app: the projects in a sidebar, and either the overview of them all or one project's dashboard.
// Runs and git are checked for every project (for the sidebar and the overview); the open project's
// own data is read again every few seconds, and at once when a conversation changes it.
import { useCallback, useState } from "react";
import { useStored } from "../../core/client/hooks.tsx";
import { timeAgo } from "../../core/shared/format.ts";
import { useNow } from "../../core/client/hooks.tsx";
import type { ProjectSummary, ProjectView, RepoState, RunsReport } from "../../shared/types.ts";
import { api } from "./api.ts";
import { NewProjectDialog } from "./components/Dialogs.tsx";
import { Chevron, Icon } from "./components/Icon.tsx";
import { Overview } from "./components/Overview.tsx";
import { ProjectDashboard } from "./components/ProjectDashboard.tsx";
import { ACTIVE_STATES } from "./lib/format.ts";
import { usePoll } from "./lib/poll.ts";

export function App() {
  const [selected, setSelected] = useStored<string | null>("desk.project", null);
  const [sidebar, setSidebar] = useStored("desk.sidebar", true);
  const [archivedOpen, setArchivedOpen] = useStored("desk.archivedOpen", false);
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [view, setView] = useState<ProjectView | null>(null);
  const [runs, setRuns] = useState<Record<string, RunsReport | undefined>>({});
  const [git, setGit] = useState<Record<string, RepoState[] | undefined>>({});
  const [refreshing, setRefreshing] = useState<Record<string, boolean>>({});
  const [creating, setCreating] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const now = useNow(15_000);

  const showToast = useCallback((m: string) => {
    setToast(m);
    window.setTimeout(() => setToast((t) => (t === m ? null : t)), 6000);
  }, []);

  const loadProjects = useCallback(
    () =>
      api.projects().then(
        (p) => {
          setProjects(p);
          setError(null);
          return p;
        },
        (err: Error) => {
          setError(err.message);
          return null;
        },
      ),
    [],
  );

  const refreshRuns = useCallback(async (id: string, force = false) => {
    setRefreshing((r) => ({ ...r, [id]: true }));
    try {
      const report = await api.runs(id, force);
      setRuns((r) => ({ ...r, [id]: report }));
    } catch {
      // shown as stale until the next check
    } finally {
      setRefreshing((r) => ({ ...r, [id]: false }));
    }
  }, []);
  const refreshGit = useCallback((id: string) => api.git(id).then((g) => setGit((x) => ({ ...x, [id]: g })), () => undefined), []);

  const live = projects?.filter((s) => !s.project.archivedAt) ?? [];
  const archived = (projects?.filter((s) => s.project.archivedAt) ?? []).sort((a, b) => b.project.archivedAt! - a.project.archivedAt!);
  const current = projects?.find((p) => p.project.id === selected) ? selected : null;
  // Archived projects aren't checked, unless one is open.
  const ids = [...live.map((s) => s.project.id), ...(current && !live.some((s) => s.project.id === current) ? [current] : [])].join("|");
  usePoll(() => void loadProjects(), 20_000, []);
  usePoll(() => ids && ids.split("|").forEach((id) => void refreshRuns(id)), 30_000, [ids]);
  usePoll(() => ids && ids.split("|").forEach((id) => void refreshGit(id)), 60_000, [ids]);

  usePoll(
    () => {
      if (!current) return setView(null);
      void api.project(current).then(
        (v) => setView(v),
        (err: Error) => showToast(err.message),
      );
    },
    15_000,
    [current],
  );

  const changeView = (v: ProjectView) => {
    setView(v);
    void loadProjects();
  };

  const refreshAll = () => {
    if (!current) {
      ids.split("|").forEach((id) => id && void refreshRuns(id, true));
      return;
    }
    void refreshRuns(current, true);
    void refreshGit(current);
    void api.project(current).then(setView);
  };

  const lastChecked = current ? runs[current]?.checkedAt : Math.min(...live.map((s) => runs[s.project.id]?.checkedAt ?? Infinity));
  const anyRefreshing = current ? refreshing[current] : live.some((s) => refreshing[s.project.id]);

  const row = (s: ProjectSummary) => {
    const r = runs[s.project.id];
    const going = r?.runs.filter((x) => x.state === "running" || x.state === "starting").length ?? 0;
    const trouble = (r?.runs.some((x) => x.state === "idle" || x.state === "unreachable" || x.state === "failed") ?? false) || (r?.sources.some((x) => !x.ok) ?? false);
    const active = r?.runs.filter((x) => ACTIVE_STATES.has(x.state)).length ?? 0;
    return (
      <button
        key={s.project.id}
        className={`project-row ${current === s.project.id ? "active" : ""} ${s.project.archivedAt ? "archived" : ""}`}
        onClick={() => setSelected(s.project.id)}
        style={{ "--h": s.project.hue } as React.CSSProperties}
      >
        <span className="project-dot" />
        <span className="project-name">{s.project.name}</span>
        {trouble && <span className="trouble" title="Something needs a look" aria-label="Something needs a look" />}
        {going > 0 && (
          <span className="running-count" title={`${going} running${active > going ? `, ${active} in all` : ""}`}>
            {going}
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="app">
      <header className="topbar">
        <button className={`btn small ghost icon ${sidebar ? "active" : ""}`} title={sidebar ? "Hide the projects" : "Show the projects"} onClick={() => setSidebar(!sidebar)}>
          <Icon name="sidebar" size={15} />
        </button>
        <button className="brand brand-button" onClick={() => setSelected(null)} title="All projects">
          <span className="logo">∇</span>
          <span className="brand-name">Flame</span>
        </button>
        <span className="spacer" />
        {Number.isFinite(lastChecked) && lastChecked && (
          <span className="save-state" title={new Date(lastChecked).toLocaleString()}>
            Checked {timeAgo(lastChecked, now)}
          </span>
        )}
        <button className="btn small ghost icon" title="Check everything again" aria-label="Check everything again" onClick={refreshAll} disabled={anyRefreshing}>
          {anyRefreshing ? <span className="spinner small" /> : <Icon name="sync" size={15} />}
        </button>
      </header>
      <div className="workspace">
        {sidebar && (
          <nav className="sidebar" aria-label="Projects">
            <div className="sidebar-head">
              Projects
              <span className="spacer" />
              <button className="btn small ghost icon" title="New project" aria-label="New project" onClick={() => setCreating(true)}>
                <Icon name="plus" size={14} />
              </button>
            </div>
            <button className={`project-row ${!current ? "active" : ""}`} onClick={() => setSelected(null)}>
              <Icon name="chart" size={14} />
              <span className="project-name">Overview</span>
            </button>
            {live.map(row)}
            {archived.length > 0 && (
              <>
                <button className="sidebar-head sidebar-toggle" aria-expanded={archivedOpen} onClick={() => setArchivedOpen(!archivedOpen)}>
                  Archived
                  <span className="sidebar-count">{archived.length}</span>
                  <span className="spacer" />
                  <Chevron open={archivedOpen} size={11} />
                </button>
                {archived.filter((s) => archivedOpen || s.project.id === current).map(row)}
              </>
            )}
          </nav>
        )}
        <main className="main">
          {error && !projects ? (
            <div className="fatal">
              <h2>Can't reach the server</h2>
              <p className="muted">{error}</p>
            </div>
          ) : current && view && view.project.id === current ? (
            <ProjectDashboard
              key={current}
              view={view}
              runs={runs[current]}
              runsRefreshing={!!refreshing[current]}
              git={git[current]}
              setView={changeView}
              setGit={(g) => setGit((x) => ({ ...x, [current]: g }))}
              refreshRuns={(force) => refreshRuns(current, force)}
              onDeleted={() => {
                setSelected(null);
                void loadProjects();
              }}
              toast={showToast}
            />
          ) : current ? (
            <div className="empty-state">
              <span className="spinner" />
            </div>
          ) : projects && projects.length === 0 ? (
            <div className="empty-state">
              <p>No projects yet.</p>
              <button className="btn primary" onClick={() => setCreating(true)}>
                <Icon name="plus" size={14} />
                New project
              </button>
            </div>
          ) : (
            <Overview
              projects={projects && live}
              archived={archived}
              archivedOpen={archivedOpen}
              onToggleArchived={() => setArchivedOpen(!archivedOpen)}
              runs={runs}
              git={git}
              onOpen={setSelected}
              onNew={() => setCreating(true)}
            />
          )}
        </main>
      </div>
      {creating && (
        <NewProjectDialog
          onClose={() => setCreating(false)}
          onCreate={async (name, folder) => {
            const v = await api.createProject(name, folder);
            setCreating(false);
            await loadProjects();
            setView(v);
            setSelected(v.project.id);
          }}
        />
      )}
      {toast && (
        <div className="toast" role="status" onClick={() => setToast(null)}>
          {toast}
        </div>
      )}
    </div>
  );
}
