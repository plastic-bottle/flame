// Runs: what's going on now on every machine and service the project uses, finished ones folded away,
// and the sources they come from (each with its own error, if it has one).
import { useState } from "react";
import { useNow } from "../../../core/client/hooks.tsx";
import type { Run, RunSourceKind, RunsReport, SourceStatus } from "../../../shared/types.ts";
import { ACTIVE_STATES, clock, money, RUN_STATE_LABEL, span } from "../lib/format.ts";
import { Chevron, Icon } from "./Icon.tsx";
import { CopyButton, MenuButton, Panel } from "./ui.tsx";

interface Props {
  report: RunsReport | null;
  refreshing: boolean;
  onAddSource: (kind: RunSourceKind) => void;
  onEditSource: (id: string) => void;
  onAddRun: () => void;
  onEditRun: (run: Run) => void;
  /** Sets when a run Flame watches should finish. */
  onEditEta: (run: Run) => void;
}

/** A state worth a word next to the name (running runs say it with the dot alone). */
const FLAGGED = new Set(["queued", "starting", "idle", "unreachable", "failed", "paused", "unknown"]);
const STATE_CHIP: Record<string, string> = {
  idle: "sev-gap",
  unreachable: "sev-error",
  failed: "sev-error",
  queued: "sev-note",
  starting: "sev-note",
  paused: "muted-chip",
  unknown: "muted-chip",
};

export function RunsPanel(props: Props) {
  const now = useNow(15_000);
  const [showDone, setShowDone] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const runs = props.report?.runs ?? [];
  const active = runs.filter((r) => ACTIVE_STATES.has(r.state));
  const finished = runs.filter((r) => !ACTIVE_STATES.has(r.state));
  const perHour = active.reduce((sum, r) => sum + (r.costPerHour ?? 0), 0);
  const sources = props.report?.sources ?? [];

  const add = (
    <MenuButton
      className="btn small ghost"
      title="Add a run or a place runs come from"
      label={
        <>
          <Icon name="plus" size={13} />
          Add
        </>
      }
      align="right"
      entries={[
        { label: "Run…", onClick: props.onAddRun },
        { sep: true, label: "" },
        { label: "Machine over SSH…", onClick: () => props.onAddSource("ssh") },
        { label: "RunPod account…", onClick: () => props.onAddSource("runpod") },
        { label: "Modal workspace…", onClick: () => props.onAddSource("modal") },
        { label: "Command…", onClick: () => props.onAddSource("command") },
      ]}
    />
  );

  return (
    <Panel
      title="Runs"
      className="runs-panel"
      count={
        <>
          {active.length > 0 && <span>{active.length}</span>}
          {perHour > 0 && <span className="run-burn" title="What the running machines cost together">{money(perHour)}/h</span>}
        </>
      }
      actions={
        <>
          {props.refreshing && <span className="spinner small" aria-label="Checking" />}
          {add}
        </>
      }
      foot={sources.length > 0 && <SourceStrip sources={sources} onEdit={props.onEditSource} />}
    >
      {!props.report ? (
        <div className="panel-empty">
          <span className="spinner small" />
        </div>
      ) : runs.length === 0 ? (
        <div className="panel-empty">{sources.length ? "Nothing running." : "No runs yet. Add a machine, an account or a run with Add."}</div>
      ) : (
        <>
          {active.length === 0 && <div className="panel-empty">Nothing running.</div>}
          {active.map((r) => (
            <RunRow key={r.key} run={r} now={now} open={open === r.key} onToggle={() => setOpen(open === r.key ? null : r.key)} onEdit={() => props.onEditRun(r)} onEditEta={() => props.onEditEta(r)} />
          ))}
          {finished.length > 0 && (
            <div className="group">
              <button className="group-head" onClick={() => setShowDone(!showDone)} aria-expanded={showDone}>
                <Chevron open={showDone} />
                Finished <span className="group-count">{finished.length}</span>
              </button>
              {showDone &&
                finished.map((r) => <RunRow key={r.key} run={r} now={now} open={open === r.key} onToggle={() => setOpen(open === r.key ? null : r.key)} onEdit={() => props.onEditRun(r)} onEditEta={() => props.onEditEta(r)} />)}
            </div>
          )}
        </>
      )}
    </Panel>
  );
}

function RunRow({ run: r, now, open, onToggle, onEdit, onEditEta }: { run: Run; now: number; open: boolean; onToggle: () => void; onEdit: () => void; onEditEta: () => void }) {
  const active = ACTIVE_STATES.has(r.state);
  // Manual runs say how long ago they were last reported: a run nobody has reported on for a while may have died.
  const stale = r.manual && active && r.updatedAt !== undefined && now - r.updatedAt > 45 * 60_000;
  const time =
    r.eta && active
      ? { text: `ETA ${clock(r.eta, now)}`, title: `Expected to finish ${new Date(r.eta).toLocaleString()} (in ${span(r.eta - now)})` }
      : r.startedAt && active
        ? { text: span(now - r.startedAt), title: `Started ${new Date(r.startedAt).toLocaleString()}` }
        : r.updatedAt && !active
          ? { text: clock(r.updatedAt, now), title: `Last seen ${new Date(r.updatedAt).toLocaleString()}` }
          : null;
  const spent = r.costPerHour && r.startedAt && r.state !== "stopped" ? r.costPerHour * ((now - r.startedAt) / 3_600_000) : undefined;
  return (
    <div className={`run ${open ? "open" : ""}`}>
      <div className={`run-row state-${r.state}`} onClick={onToggle} role="button" tabIndex={0} aria-expanded={open} onKeyDown={(e) => e.key === "Enter" && onToggle()}>
        <span className="run-dot" title={RUN_STATE_LABEL[r.state]} aria-label={RUN_STATE_LABEL[r.state]} />
        <div className="run-main">
          <div className="run-line">
            <span className="run-name">{r.name}</span>
            {r.where && r.where !== r.name && <span className="run-where">{r.where}</span>}
            {FLAGGED.has(r.state) && <span className={`chip ${STATE_CHIP[r.state] ?? "muted-chip"}`}>{RUN_STATE_LABEL[r.state]}</span>}
          </div>
          {r.detail && <div className="run-detail" title={r.detail}>{r.detail}</div>}
          {r.progress === undefined && r.count && <div className="run-progress">{r.count}</div>}
          {r.progress !== undefined && (
            <div className="run-progress" title={`${Math.round(r.progress * 100)}%`}>
              <div className="progress-bar">
                <div style={{ width: `${Math.round(r.progress * 100)}%` }} />
              </div>
              <span>
                {Math.round(r.progress * 100)}%{r.count && ` · ${r.count}`}
              </span>
            </div>
          )}
        </div>
        <div className="run-side">
          {r.gpu && <span className="run-gpu">{r.gpu}</span>}
          {r.gpus && r.gpus.some((g) => g.util !== undefined) && <GpuMeter run={r} />}
          {r.costPerHour !== undefined && (
            <span className="run-cost" title={spent !== undefined ? `${money(spent)} since it started` : undefined}>
              {money(r.costPerHour)}/h
            </span>
          )}
          {time && (
            <span className={`run-time ${stale ? "stale" : ""}`} title={stale ? `Last reported ${span(now - r.updatedAt!)} ago` : time.title}>
              {time.text}
            </span>
          )}
        </div>
      </div>
      {open && <RunDetail run={r} now={now} onEdit={onEdit} onEditEta={onEditEta} stale={!!stale} />}
    </div>
  );
}

/** One bar per GPU, as full as the GPU is busy. */
function GpuMeter({ run }: { run: Run }) {
  const gpus = run.gpus ?? [];
  const title = gpus
    .map((g, i) => `GPU ${i}: ${g.util ?? "?"}%${g.memUsed !== undefined && g.memTotal ? `, ${(g.memUsed / 1024).toFixed(0)} of ${(g.memTotal / 1024).toFixed(0)} GB` : ""}`)
    .join("\n");
  return (
    <span className="gpu-meter" title={title} aria-label={title}>
      {gpus.map((g, i) => (
        <span key={i} className="gpu-bar">
          <span style={{ height: `${Math.max(6, g.util ?? 0)}%` }} className={(g.util ?? 0) < 5 ? "low" : ""} />
        </span>
      ))}
    </span>
  );
}

function RunDetail({ run: r, now, onEdit, onEditEta, stale }: { run: Run; now: number; onEdit: () => void; onEditEta: () => void; stale: boolean }) {
  return (
    <div className="run-detail-box">
      {r.jobs && r.jobs.length > 0 && (
        <ul className="run-jobs">
          {r.jobs.map((j, i) => (
            <li key={i}>
              <span className="job-kind">{j.kind === "tmux" ? "tmux" : j.kind === "gpu" ? "GPU" : "task"}</span>
              <code className="job-name" title={j.name}>
                {j.name}
              </code>
              {j.elapsed !== undefined && <span className="job-time">{span(j.elapsed * 1000)}</span>}
            </li>
          ))}
        </ul>
      )}
      {r.gpus && r.gpus.some((g) => g.memTotal) && (
        <div className="run-facts">
          {r.gpus.map((g, i) => (
            <span key={i}>
              GPU {i} · {g.util ?? "?"}% · {g.memUsed !== undefined && g.memTotal ? `${(g.memUsed / 1024).toFixed(0)}/${(g.memTotal / 1024).toFixed(0)} GB` : ""}
            </span>
          ))}
        </div>
      )}
      <div className="run-facts">
        {r.startedAt && <span>Started {clock(r.startedAt, now)}</span>}
        {r.eta && <span>ETA {new Date(r.eta).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}</span>}
        {r.updatedAt && r.manual && <span className={stale ? "error-text" : ""}>Reported {span(now - r.updatedAt)} ago</span>}
        {r.costPerHour && r.startedAt && r.state !== "stopped" && <span>{money(r.costPerHour * ((now - r.startedAt) / 3_600_000))} so far</span>}
      </div>
      <div className="run-actions">
        {r.ssh && <CopyButton text={r.ssh} label={r.ssh} title="Copy the SSH command" />}
        {r.url && (
          <a className="btn small ghost" href={r.url} target="_blank" rel="noreferrer">
            Open
            <Icon name="external" size={12} />
          </a>
        )}
        {r.manual && (
          <button className="btn small ghost" onClick={onEdit}>
            <Icon name="pencil" size={13} />
            Change
          </button>
        )}
        {!r.manual && ACTIVE_STATES.has(r.state) && (
          <button className="btn small ghost" onClick={onEditEta}>
            <Icon name="pencil" size={13} />
            {r.eta ? "Change ETA" : "Set ETA"}
          </button>
        )}
      </div>
    </div>
  );
}

const KIND_LABEL: Record<RunSourceKind, string> = { runpod: "RunPod", ssh: "SSH", modal: "Modal", command: "Command" };

function SourceStrip({ sources, onEdit }: { sources: SourceStatus[]; onEdit: (id: string) => void }) {
  const failed = sources.filter((s) => !s.ok);
  return (
    <footer className="run-sources">
      <div className="source-list">
        {sources.map((s) => (
          <button key={s.id} className={`source ${s.ok ? "ok" : "bad"}`} onClick={() => onEdit(s.id)} title={s.ok ? `${KIND_LABEL[s.kind]}: ${s.label}` : s.error}>
            <span className="dot" />
            {s.label}
          </button>
        ))}
      </div>
      {failed.map((s) => (
        <div key={s.id} className="source-error">
          {s.label}: {s.error}
        </div>
      ))}
    </footer>
  );
}
