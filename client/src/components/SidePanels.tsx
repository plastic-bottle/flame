// The smaller panels: the newest results, and the Claude Code sessions that worked on the project.
import { useState } from "react";
import { formatSize, timeAgo } from "../../../core/shared/format.ts";
import type { ResultsReport, Session } from "../../../shared/types.ts";
import { Icon } from "./Icon.tsx";
import { Panel } from "./ui.tsx";

const sep = /[\\/]/;

export function ResultsPanel(props: { report: ResultsReport | null; dirs: string[]; onOpen: (path: string, reveal?: boolean) => void }) {
  const r = props.report;
  return (
    <Panel title="Results" className="results-panel">
      {!r ? (
        <div className="panel-empty">
          <span className="spinner small" />
        </div>
      ) : r.files.length === 0 ? (
        <div className="panel-empty">{props.dirs.length ? "No files yet." : "No results folders. Add them in the project's settings."}</div>
      ) : (
        r.files.map((f) => {
          const parts = f.rel.split(sep);
          const name = parts.pop();
          return (
            <div key={f.path} className="file-row result-row" onClick={() => props.onOpen(f.path)} title={`${f.path}\n${formatSize(f.size)}`}>
              <Icon name={/\.(png|jpe?g|svg|gif|pdf)$/i.test(f.rel) ? "chart" : "file"} size={14} />
              <span className="file-label">
                <span className="result-dir">{parts.length ? `${parts.join("/")}/` : ""}</span>
                {name}
              </span>
              <span className="file-actions">
                <button
                  className="file-action"
                  title="Show in folder"
                  aria-label="Show in folder"
                  onClick={(e) => {
                    e.stopPropagation();
                    props.onOpen(f.path, true);
                  }}
                >
                  <Icon name="folder" size={13} />
                </button>
              </span>
              <span className="row-time">{timeAgo(f.mtime)}</span>
            </div>
          );
        })
      )}
      {r?.missing.map((m) => (
        <div key={m} className="file-error">
          {m}: not found
        </div>
      ))}
    </Panel>
  );
}

const SHOWN = 6;

export function SessionsPanel(props: { sessions: Session[] | null }) {
  const [all, setAll] = useState(false);
  const s = props.sessions;
  const active = s?.filter((x) => x.active).length ?? 0;
  return (
    <Panel title="Claude Code" className="sessions-panel" count={active ? `${active} working` : undefined}>
      {!s ? (
        <div className="panel-empty">
          <span className="spinner small" />
        </div>
      ) : s.length === 0 ? (
        <div className="panel-empty">No sessions in these folders.</div>
      ) : (
        <>
          {(all ? s : s.slice(0, SHOWN)).map((x) => (
            <div key={x.id} className={`session-row ${x.active ? "active" : ""}`} title={`Session ${x.id}`}>
              <span className="session-dot" aria-label={x.active ? "Working now" : undefined} />
              <span className="session-title">{x.title}</span>
              {x.branch && (
                <span className="branch-name" title={x.branch}>
                  <Icon name="branch" size={12} />
                  {x.branch.replace(/^claude\//, "")}
                </span>
              )}
              <span className="row-time">{x.active ? "now" : timeAgo(x.lastActive)}</span>
            </div>
          ))}
          {s.length > SHOWN && (
            <button className="step-add-btn" onClick={() => setAll(!all)}>
              {all ? "Fewer" : `${s.length - SHOWN} more`}
            </button>
          )}
        </>
      )}
    </Panel>
  );
}
