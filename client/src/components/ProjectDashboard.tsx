// One project's dashboard: runs and the roadmap on the left; to-dos, git, results and Claude Code
// sessions on the right. Copy prompt hands a Claude Code conversation what it needs to keep it current.
import { useEffect, useRef, useState } from "react";
import type { ProjectView, RepoState, ResultsReport, Run, RunSource, RunSourceKind, RunsReport, Session, Stage } from "../../../shared/types.ts";
import { api, type ProjectSettings, type TodoFields } from "../api.ts";
import { dateLabel } from "../lib/format.ts";
import { usePoll } from "../lib/poll.ts";
import { EtaDialog, RunDialog, SettingsDialog, SourceDialog } from "./Dialogs.tsx";
import { GitPanel } from "./GitPanel.tsx";
import { Icon } from "./Icon.tsx";
import { RoadmapPanel } from "./RoadmapPanel.tsx";
import { RunsPanel } from "./RunsPanel.tsx";
import { ResultsPanel, SessionsPanel } from "./SidePanels.tsx";
import { TodoPanel } from "./TodoPanel.tsx";
import { copyText, ExternalLink } from "./ui.tsx";

interface Props {
  view: ProjectView;
  runs: RunsReport | undefined;
  runsRefreshing: boolean;
  git: RepoState[] | undefined;
  setView: (v: ProjectView) => void;
  setGit: (repos: RepoState[]) => void;
  refreshRuns: (force?: boolean) => Promise<void>;
  onDeleted: () => void;
  toast: (message: string) => void;
}

export function ProjectDashboard(props: Props) {
  const v = props.view;
  const p = v.project;
  const id = p.id;
  const [results, setResults] = useState<ResultsReport | null>(null);
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [fetching, setFetching] = useState(false);
  const [gitError, setGitError] = useState<string>();
  const [settings, setSettings] = useState(false);
  const [source, setSource] = useState<RunSource | { kind: RunSourceKind } | null>(null);
  const [run, setRun] = useState<Run | "new" | null>(null);
  const [etaRun, setEtaRun] = useState<Run | null>(null);

  const [copied, setCopied] = useState(false);

  // A conversation changed the project (a run, a to-do, the roadmap): show it at once.
  const latest = useRef(props);
  latest.current = props;
  useEffect(() => {
    const changes = new EventSource(`/api/projects/${encodeURIComponent(id)}/changes`);
    changes.onmessage = () => {
      void api.project(id).then(latest.current.setView, () => undefined);
      void latest.current.refreshRuns();
    };
    return () => changes.close();
  }, [id]);

  const copyPrompt = async () => {
    try {
      await copyText(await api.prompt(id));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      props.toast((err as Error).message);
    }
  };

  usePoll(() => void api.results(id).then(setResults, () => undefined), 60_000, [id, p.resultDirs.join("|")]);
  usePoll(() => void (p.sessions ? api.sessions(id).then(setSessions, () => undefined) : setSessions([])), 60_000, [id, p.sessions]);

  /** Runs a change; its answer (the project) replaces what's shown, and a failure says why. */
  const change = async (work: Promise<ProjectView | unknown>) => {
    try {
      const r = await work;
      if (r && typeof r === "object" && "project" in r) props.setView(r as ProjectView);
    } catch (err) {
      props.toast((err as Error).message);
    }
  };

  const saveSettings = async (s: Partial<ProjectSettings>) => {
    const next = await api.saveSettings(id, s);
    props.setView(next);
    void props.refreshRuns(true);
    void api.git(id).then(props.setGit);
    void api.results(id).then(setResults);
  };

  const saveSource = async (s: RunSource) => {
    const sources = s.id ? p.sources.map((x) => (x.id === s.id ? s : x)) : [...p.sources, s];
    await saveSettings({ sources });
    setSource(null);
  };

  const archive = (archived: boolean) => change(api.archive(id, archived));

  const openFile = (path: string, reveal = false) => void api.open(id, path, reveal).catch((err: Error) => props.toast(err.message));
  const toggleFileTask = (file: string, line: number, text: string, done: boolean) => void change(api.setFileTask(id, { file, line, text, done }));

  return (
    <div className="project-layout" style={{ "--h": p.hue } as React.CSSProperties}>
      <div className="dash-scroll">
        <div className="dashboard">
          <div className="dash-head">
            <span className="project-dot big" />
            <div className="dash-title">
              <h1 title={p.name}>{p.name}</h1>
              {p.folders[0] && (
                <button className="dash-folder" onClick={() => openFile(p.folders[0])} title="Open the folder">
                  {p.folders[0]}
                </button>
              )}
            </div>
            <span className="spacer" />
            {p.links.map((l) => (
              <ExternalLink key={l.url} href={l.url}>
                {l.label}
              </ExternalLink>
            ))}
            <button className="btn small" onClick={() => void copyPrompt()} title="For a Claude Code conversation: how to read this dashboard and keep it current">
              <Icon name="copy" size={13} />
              {copied ? "Copied" : "Copy prompt"}
            </button>
            <button className="btn small ghost icon" title="Project settings" aria-label="Project settings" onClick={() => setSettings(true)}>
              <Icon name="gear" size={15} />
            </button>
          </div>
          {p.archivedAt && (
            <div className="banner info dash-banner archived-banner">
              Archived {dateLabel(p.archivedAt).replace(/^(Today|Yesterday)$/, (d) => d.toLowerCase())}
              <span className="spacer" />
              <button className="btn small" onClick={() => void archive(false)}>
                Restore
              </button>
            </div>
          )}
          {v.missing.length > 0 && <div className="banner warn dash-banner">Not found: {v.missing.join(", ")}</div>}
          <div className="dash">
            <div className="dash-col">
              <RunsPanel
                report={props.runs ?? null}
                refreshing={props.runsRefreshing}
                onAddSource={(kind) => setSource({ kind })}
                onEditSource={(sid) => setSource(p.sources.find((s) => s.id === sid) ?? null)}
                onAddRun={() => setRun("new")}
                onEditRun={(r) => setRun(r)}
                onEditEta={(r) => setEtaRun(r)}
              />
              <RoadmapPanel
                stages={v.roadmap}
                files={v.roadmapFiles}
                onSave={(stages: Stage[]) => {
                  props.setView({ ...v, roadmap: stages });
                  return change(api.saveRoadmap(id, stages));
                }}
                onOpenFile={(f) => openFile(f)}
                onToggleFileTask={toggleFileTask}
              />
            </div>
            <div className="dash-col">
              <TodoPanel
                todos={v.todos}
                files={v.todoFiles}
                onAdd={(title) => change(api.addTodo(id, { title }))}
                onChange={(tid, t: TodoFields) => {
                  props.setView({
                    ...v,
                    todos: v.todos.map((x) => (x.id === tid ? { ...x, ...t, due: t.due === null ? undefined : (t.due ?? x.due), doneAt: t.done ? Date.now() : x.doneAt } : x)),
                  });
                  void change(api.setTodo(id, tid, t));
                }}
                onDelete={(tid) => void change(api.deleteTodo(id, tid))}
                onToggleFileTask={toggleFileTask}
                onOpenFile={(f) => openFile(f)}
              />
              <GitPanel
                repos={props.git ?? null}
                fetching={fetching}
                error={gitError}
                onFetch={() => {
                  setFetching(true);
                  setGitError(undefined);
                  api
                    .fetchGit(id)
                    .then((r) => {
                      props.setGit(r.repos);
                      if (r.errors.length) setGitError(r.errors.map((e) => `${e.folder}: ${e.error}`).join("\n"));
                    })
                    .catch((err: Error) => setGitError(err.message))
                    .finally(() => setFetching(false));
                }}
              />
              <ResultsPanel report={results} dirs={p.resultDirs} onOpen={openFile} />
              {p.sessions && (
                <SessionsPanel sessions={sessions} />
              )}
            </div>
          </div>
        </div>
      </div>

      {settings && (
        <SettingsDialog
          view={v}
          onClose={() => setSettings(false)}
          onSave={async (s) => {
            await saveSettings(s);
            setSettings(false);
          }}
          onArchive={() => {
            setSettings(false);
            void archive(!p.archivedAt);
          }}
          onDelete={() => {
            if (!window.confirm(`Delete “${p.name}” from the dashboard? Its folders and files aren't touched.`)) return;
            void api.deleteProject(id).then(props.onDeleted, (err: Error) => props.toast(err.message));
          }}
        />
      )}
      {source && (
        <SourceDialog
          source={source}
          onClose={() => setSource(null)}
          onSave={saveSource}
          onRemove={
            "id" in source && source.id
              ? () => {
                  void saveSettings({ sources: p.sources.filter((x) => x.id !== source.id) }).then(
                    () => setSource(null),
                    (err: Error) => props.toast(err.message),
                  );
                }
              : undefined
          }
        />
      )}
      {etaRun && (
        <EtaDialog
          run={etaRun}
          onClose={() => setEtaRun(null)}
          onSave={async (eta) => {
            await api.setEta(id, etaRun.key, eta);
            setEtaRun(null);
            await props.refreshRuns();
          }}
        />
      )}
      {run && (
        <RunDialog
          run={run === "new" ? null : run}
          onClose={() => setRun(null)}
          onSave={async (r) => {
            if (run !== "new" && run.manualId) await api.setRun(id, run.manualId, r);
            else await api.addRun(id, r);
            setRun(null);
            await props.refreshRuns(true);
          }}
          onDelete={
            run !== "new" && run.manualId
              ? () => {
                  void api
                    .deleteRun(id, run.manualId!)
                    .then(() => props.refreshRuns(true))
                    .then(
                      () => setRun(null),
                      (err: Error) => props.toast(err.message),
                    );
                }
              : undefined
          }
        />
      )}
    </div>
  );
}
