// Dialogs: a new project, a project's settings, a place runs come from, a run added by hand, and when
// a run Flame watches should finish.
import { useEffect, useState } from "react";
import type { ProjectView, Run, RunSource, RunSourceKind, RunState } from "../../../shared/types.ts";
import { RUN_STATES } from "../../../shared/types.ts";
import type { ProjectSettings, RunFields } from "../api.ts";
import { api } from "../api.ts";
import { fromLocalInput, RUN_STATE_LABEL, toLocalInput } from "../lib/format.ts";
import { Dialog } from "./ui.tsx";

const lines = (s: string) =>
  s
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

function Actions(props: { onClose: () => void; onSave: () => void; saveLabel?: string; disabled?: boolean; busy?: boolean; left?: React.ReactNode }) {
  return (
    <>
      {props.left}
      <span className="spacer" />
      <button className="btn" onClick={props.onClose}>
        Cancel
      </button>
      <button className="btn primary" onClick={props.onSave} disabled={props.disabled || props.busy}>
        {props.busy && <span className="spinner small light" />}
        {props.saveLabel ?? "Save"}
      </button>
    </>
  );
}

export function NewProjectDialog(props: { onClose: () => void; onCreate: (name: string, folder: string) => Promise<void> }) {
  const [name, setName] = useState("");
  const [folder, setFolder] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const create = async () => {
    if (!name.trim()) return;
    setBusy(true);
    setError("");
    try {
      await props.onCreate(name.trim(), folder.trim().replace(/^"|"$/g, ""));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return (
    <Dialog title="New project" onClose={props.onClose} actions={<Actions onClose={props.onClose} onSave={() => void create()} saveLabel="Create" disabled={!name.trim()} busy={busy} />}>
      <label className="field">
        <span>Name</span>
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void create()} />
      </label>
      <label className="field">
        <span>Folder</span>
        <input value={folder} onChange={(e) => setFolder(e.target.value)} placeholder="C:\Users\you\Documents\GitHub\repo" onKeyDown={(e) => e.key === "Enter" && void create()} />
      </label>
      {error && <div className="banner error">{error}</div>}
    </Dialog>
  );
}

const HUES = [160, 200, 230, 260, 290, 330, 0, 20, 45, 100];

export function SettingsDialog(props: { view: ProjectView; onClose: () => void; onSave: (s: Partial<ProjectSettings>) => Promise<void>; onArchive: () => void; onDelete: () => void }) {
  const p = props.view.project;
  const [name, setName] = useState(p.name);
  const [hue, setHue] = useState(p.hue);
  const [folders, setFolders] = useState(p.folders.join("\n"));
  const [links, setLinks] = useState(p.links.map((l) => `${l.label} ${l.url}`).join("\n"));
  const [todoFiles, setTodoFiles] = useState(p.todoFiles.join("\n"));
  const [roadmapFiles, setRoadmapFiles] = useState(p.roadmapFiles.join("\n"));
  const [resultDirs, setResultDirs] = useState(p.resultDirs.join("\n"));
  const [sessions, setSessions] = useState(p.sessions);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const save = async () => {
    const parsedLinks = lines(links).map((l) => {
      const m = /^(.*?)\s*(https?:\/\/\S+)$/.exec(l);
      if (!m) throw new Error(`Links: “${l}” has no address (https://…).`);
      return { label: m[1].replace(/[:\-–|]\s*$/, "").trim() || new URL(m[2]).hostname, url: m[2] };
    });
    await props.onSave({
      name: name.trim(),
      hue,
      folders: lines(folders).map((f) => f.replace(/^"|"$/g, "")),
      links: parsedLinks,
      todoFiles: lines(todoFiles),
      roadmapFiles: lines(roadmapFiles),
      resultDirs: lines(resultDirs),
      sessions,
    });
  };

  return (
    <Dialog
      title="Project settings"
      wide
      onClose={props.onClose}
      actions={
        <Actions
          onClose={props.onClose}
          disabled={!name.trim()}
          busy={busy}
          onSave={() => {
            setBusy(true);
            setError("");
            save().catch((err: Error) => {
              setError(err.message);
              setBusy(false);
            });
          }}
          left={
            <>
              <button className="btn ghost" onClick={props.onArchive}>
                {p.archivedAt ? "Restore project" : "Archive project"}
              </button>
              <button className="btn ghost danger-text" onClick={props.onDelete}>
                Delete project
              </button>
            </>
          }
        />
      }
    >
      <div className="row">
        <label className="field">
          <span>Name</span>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="field">
          <span>Color</span>
          <div className="hue-row" role="radiogroup" aria-label="Color">
            {HUES.map((h) => (
              <button
                key={h}
                role="radio"
                aria-checked={h === hue}
                aria-label={`Hue ${h}`}
                className={`hue ${h === hue ? "selected" : ""}`}
                style={{ "--h": h } as React.CSSProperties}
                onClick={() => setHue(h)}
              />
            ))}
          </div>
        </div>
      </div>
      <label className="field">
        <span>Folders</span>
        <textarea className="textarea mono" rows={2} value={folders} onChange={(e) => setFolders(e.target.value)} spellCheck={false} />
        <small className="muted">One per line. Files and folders below are in the first.</small>
      </label>
      <label className="field">
        <span>Links</span>
        <textarea className="textarea mono" rows={2} value={links} onChange={(e) => setLinks(e.target.value)} spellCheck={false} placeholder="Slides https://docs.google.com/…" />
      </label>
      <div className="row">
        <label className="field">
          <span>To-do files</span>
          <textarea className="textarea mono" rows={2} value={todoFiles} onChange={(e) => setTodoFiles(e.target.value)} spellCheck={false} placeholder="TODO.md" />
        </label>
        <label className="field">
          <span>Roadmap files</span>
          <textarea className="textarea mono" rows={2} value={roadmapFiles} onChange={(e) => setRoadmapFiles(e.target.value)} spellCheck={false} placeholder="ROADMAP.md" />
        </label>
        <label className="field">
          <span>Results folders</span>
          <textarea className="textarea mono" rows={2} value={resultDirs} onChange={(e) => setResultDirs(e.target.value)} spellCheck={false} placeholder="results" />
        </label>
      </div>
      <label className="field checkbox">
        <input type="checkbox" checked={sessions} onChange={(e) => setSessions(e.target.checked)} />
        <span>Claude Code sessions in these folders</span>
      </label>
      {error && <div className="banner error">{error}</div>}
    </Dialog>
  );
}

const KIND_TITLE: Record<RunSourceKind, string> = { ssh: "Machine over SSH", runpod: "RunPod account", modal: "Modal workspace", command: "Command" };

export function SourceDialog(props: { source: RunSource | { kind: RunSourceKind; id?: undefined }; onClose: () => void; onSave: (s: RunSource) => Promise<void>; onRemove?: () => void }) {
  const s = props.source as Partial<Record<string, string>> & { kind: RunSourceKind };
  const [f, setF] = useState<Record<string, string>>({
    address: s.address ?? "",
    user: s.user ?? "",
    label: s.label ?? "",
    match: s.match ?? "",
    keyEnv: s.keyEnv ?? "",
    env: s.env ?? "",
    command: s.command ?? "",
  });
  const [keySet, setKeySet] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const keyEnv = f.keyEnv.trim() || "RUNPOD_API_KEY";
  useEffect(() => {
    if (s.kind !== "runpod") return;
    const t = window.setTimeout(() => void api.envSet(keyEnv).then((r) => setKeySet(r.set), () => setKeySet(null)), 250);
    return () => window.clearTimeout(t);
  }, [s.kind, keyEnv]);

  const build = (): RunSource | null => {
    const id = props.source.id ?? "";
    const opt = (v: string) => v.trim() || undefined;
    switch (s.kind) {
      case "ssh":
        return f.address.trim() ? { id, kind: "ssh", address: f.address.trim(), user: opt(f.user), label: opt(f.label) } : null;
      case "runpod":
        return { id, kind: "runpod", match: opt(f.match), keyEnv: opt(f.keyEnv) };
      case "modal":
        return { id, kind: "modal", match: opt(f.match), env: opt(f.env) };
      case "command":
        return f.command.trim() ? { id, kind: "command", command: f.command.trim(), label: opt(f.label) } : null;
    }
  };
  const source = build();
  const save = async () => {
    if (!source) return;
    setBusy(true);
    setError("");
    try {
      await props.onSave(source);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={KIND_TITLE[s.kind]}
      onClose={props.onClose}
      actions={
        <Actions
          onClose={props.onClose}
          onSave={() => void save()}
          saveLabel={props.source.id ? "Save" : "Add"}
          disabled={!source}
          busy={busy}
          left={
            props.onRemove && (
              <button className="btn ghost danger-text" onClick={props.onRemove}>
                Remove
              </button>
            )
          }
        />
      }
    >
      {s.kind === "ssh" && (
        <>
          <label className="field">
            <span>Address</span>
            <input autoFocus className="mono" value={f.address} onChange={set("address")} placeholder="203.0.113.7:37546" spellCheck={false} />
          </label>
          <div className="row">
            <label className="field">
              <span>Name</span>
              <input value={f.label} onChange={set("label")} placeholder={f.address.trim() || undefined} />
            </label>
            <label className="field">
              <span>User</span>
              <input className="mono" value={f.user} onChange={set("user")} placeholder="root" spellCheck={false} />
            </label>
          </div>
          <small className="muted">Signs in with your SSH key, and only reads: GPUs, the processes using them, tmux sessions.</small>
        </>
      )}
      {s.kind === "runpod" && (
        <>
          <label className="field">
            <span>Pods whose name has</span>
            <input autoFocus value={f.match} onChange={set("match")} placeholder="All pods" />
          </label>
          <label className="field">
            <span>API key variable</span>
            <input className="mono" value={f.keyEnv} onChange={set("keyEnv")} placeholder="RUNPOD_API_KEY" spellCheck={false} />
            {keySet !== null && <small className={keySet ? "ok-text" : "error-text"}>{keySet ? `${keyEnv} is set` : `${keyEnv} isn't set in this app's environment`}</small>}
          </label>
        </>
      )}
      {s.kind === "modal" && (
        <>
          <label className="field">
            <span>Apps whose name has</span>
            <input autoFocus value={f.match} onChange={set("match")} placeholder="All apps" />
          </label>
          <label className="field">
            <span>Environment</span>
            <input value={f.env} onChange={set("env")} placeholder="Default" />
          </label>
        </>
      )}
      {s.kind === "command" && (
        <>
          <label className="field">
            <span>Command</span>
            <input autoFocus className="mono" value={f.command} onChange={set("command")} placeholder="python scripts/status.py --json" spellCheck={false} />
            <small className="muted">
              Runs in the project's folder. It prints JSON runs (<code>{'[{"name", "state", "progress", "eta"}]'}</code>), or a line of progress.
            </small>
          </label>
          <label className="field">
            <span>Name</span>
            <input value={f.label} onChange={set("label")} />
          </label>
        </>
      )}
      {error && <div className="banner error">{error}</div>}
    </Dialog>
  );
}

export function RunDialog(props: { run: Run | null; onClose: () => void; onSave: (r: RunFields & { name: string }) => Promise<void>; onDelete?: () => void }) {
  const r = props.run;
  const [name, setName] = useState(r?.name ?? "");
  const [where, setWhere] = useState(r?.where ?? "");
  const [state, setState] = useState<RunState>(r?.state ?? "running");
  const [detail, setDetail] = useState(r?.detail ?? "");
  const [progress, setProgress] = useState(r?.progress !== undefined ? String(Math.round(r.progress * 100)) : "");
  const [eta, setEta] = useState(toLocalInput(r?.eta));
  const [url, setUrl] = useState(r?.url ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      const pct = progress.trim() === "" ? null : Number(progress) / 100;
      await props.onSave({ name: name.trim(), where: where.trim(), state, detail, progress: pct, eta: fromLocalInput(eta), url: url.trim() });
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={r ? "Run" : "New run"}
      onClose={props.onClose}
      actions={
        <Actions
          onClose={props.onClose}
          onSave={() => void save()}
          saveLabel={r ? "Save" : "Add"}
          disabled={!name.trim()}
          busy={busy}
          left={
            props.onDelete && (
              <button className="btn ghost danger-text" onClick={props.onDelete}>
                Delete
              </button>
            )
          }
        />
      }
    >
      <div className="row">
        <label className="field">
          <span>Name</span>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          <span>Where</span>
          <input value={where} onChange={(e) => setWhere(e.target.value)} placeholder="2× B300, Modal, laptop…" />
        </label>
      </div>
      <div className="row">
        <label className="field">
          <span>State</span>
          <select value={state} onChange={(e) => setState(e.target.value as RunState)}>
            {RUN_STATES.filter((s) => s !== "unreachable").map((s) => (
              <option key={s} value={s}>
                {RUN_STATE_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Progress (%)</span>
          <input type="number" min={0} max={100} value={progress} onChange={(e) => setProgress(e.target.value)} />
        </label>
        <label className="field">
          <span>Expected to finish</span>
          <input type="datetime-local" value={eta} onChange={(e) => setEta(e.target.value)} />
        </label>
      </div>
      <label className="field">
        <span>What it's doing</span>
        <input value={detail} onChange={(e) => setDetail(e.target.value)} />
      </label>
      <label className="field">
        <span>Link</span>
        <input className="mono" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://wandb.ai/…" spellCheck={false} />
      </label>
      {error && <div className="banner error">{error}</div>}
    </Dialog>
  );
}

/** When a run Flame watches (a pod, a machine) should finish: it can't tell by itself. */
export function EtaDialog(props: { run: Run; onClose: () => void; onSave: (eta: number | null) => Promise<void> }) {
  const [eta, setEta] = useState(toLocalInput(props.run.eta));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async (value: number | null) => {
    setBusy(true);
    try {
      await props.onSave(value);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={props.run.name}
      onClose={props.onClose}
      actions={
        <Actions
          onClose={props.onClose}
          onSave={() => void save(fromLocalInput(eta))}
          disabled={!eta}
          busy={busy}
          left={
            props.run.eta && (
              <button className="btn ghost" onClick={() => void save(null)}>
                Clear
              </button>
            )
          }
        />
      }
    >
      <label className="field">
        <span>Expected to finish</span>
        <input type="datetime-local" autoFocus value={eta} onChange={(e) => setEta(e.target.value)} />
      </label>
      {error && <div className="banner error">{error}</div>}
    </Dialog>
  );
}
