// Git: for each of the project's repositories, what isn't pushed, what's waiting to be pulled (as of
// the last fetch), what isn't committed, and other branches with work on no remote.
import { useState } from "react";
import { timeAgo } from "../../../core/shared/format.ts";
import type { Change, RepoState } from "../../../shared/types.ts";
import { Chevron, Icon } from "./Icon.tsx";
import { ExternalLink, Panel } from "./ui.tsx";

interface Props {
  repos: RepoState[] | null;
  fetching: boolean;
  error?: string;
  onFetch: () => void;
}

export function GitPanel(props: Props) {
  const repos = props.repos;
  const outstanding = (repos ?? []).reduce((n, r) => n + r.ahead + r.branches.reduce((m, b) => m + b.ahead, 0), 0);
  return (
    <Panel
      title="Git"
      className="git-panel"
      count={outstanding ? `${outstanding} to push` : undefined}
      actions={
        repos &&
        repos.some((r) => r.ok && (r.webUrl || r.upstream)) && (
          <button className="btn small ghost" onClick={props.onFetch} disabled={props.fetching} title="Fetch every remote, to see what's waiting to be pulled">
            {props.fetching ? <span className="spinner small" /> : <Icon name="sync" size={13} />}
            Fetch
          </button>
        )
      }
    >
      {!repos ? (
        <div className="panel-empty">
          <span className="spinner small" />
        </div>
      ) : repos.length === 0 ? (
        <div className="panel-empty">No folders. Add one in the project's settings.</div>
      ) : (
        repos.map((r) => <Repo key={r.folder} repo={r} />)
      )}
      {props.error && <div className="source-error">{props.error}</div>}
    </Panel>
  );
}

const CHANGE_LETTER: Record<Change["kind"], string> = { modified: "M", added: "A", deleted: "D", renamed: "R", untracked: "?", conflict: "U" };

function Repo({ repo: r }: { repo: RepoState }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const toggle = (k: string) => setOpen((o) => ({ ...o, [k]: !o[k] }));
  if (!r.ok) {
    return (
      <div className="repo">
        <div className="repo-head">
          <span className="repo-name" title={r.folder}>
            {r.name}
          </span>
          <span className="error-text small">{r.error}</span>
        </div>
      </div>
    );
  }
  const clean = r.ahead === 0 && r.behind === 0 && r.changes.length === 0 && r.branches.length === 0;
  const staged = r.changes.filter((c) => c.staged).length;
  return (
    <div className="repo">
      <div className="repo-head">
        <span className="repo-name" title={r.folder}>
          {r.name}
        </span>
        <span className="branch-name">
          <Icon name="branch" size={12} />
          {r.branch ?? "detached"}
        </span>
        <span className="spacer" />
        {r.webUrl && (
          <ExternalLink href={r.webUrl} className="btn small ghost icon" title={r.webUrl}>
            {null}
          </ExternalLink>
        )}
      </div>
      {r.ahead > 0 && (
        <>
          <button className="git-line up" onClick={() => toggle("up")} aria-expanded={!!open.up}>
            <Chevron open={!!open.up} />
            <Icon name="up" size={13} />
            <b>{r.ahead}</b> to push
            <span className="faint">{r.upstream ? `to ${r.upstream}` : "on no remote"}</span>
          </button>
          {open.up && (
            <ul className="commit-list">
              {r.unpushed.map((c) => (
                <li key={c.hash} title={`${c.author}, ${new Date(c.at).toLocaleString()}`}>
                  <code className="hash">{c.hash.slice(0, 7)}</code>
                  <span className="commit-subject">{c.subject}</span>
                  <span className="faint">{timeAgo(c.at)}</span>
                </li>
              ))}
              {r.ahead > r.unpushed.length && <li className="faint">and {r.ahead - r.unpushed.length} more</li>}
            </ul>
          )}
        </>
      )}
      {r.behind > 0 && (
        <div className="git-line down">
          <span className="chevron-gap" />
          <Icon name="down" size={13} />
          <b>{r.behind}</b> to pull
          <span className="faint">from {r.upstream}</span>
        </div>
      )}
      {r.changes.length > 0 && (
        <>
          <button className="git-line changes" onClick={() => toggle("changes")} aria-expanded={!!open.changes}>
            <Chevron open={!!open.changes} />
            <Icon name="pencil" size={13} />
            <b>{r.changes.length}</b> not committed
            {staged > 0 && <span className="faint">{staged} staged</span>}
          </button>
          {open.changes && (
            <ul className="change-list">
              {r.changes.slice(0, 60).map((c) => (
                <li key={c.path} className={`change-${c.kind}`}>
                  <code className="change-kind" title={c.kind}>
                    {CHANGE_LETTER[c.kind]}
                  </code>
                  <span className="change-path">{c.path}</span>
                </li>
              ))}
              {r.changes.length > 60 && <li className="faint">and {r.changes.length - 60} more</li>}
            </ul>
          )}
        </>
      )}
      {r.branches.map((b) => (
        <div key={b.name} className="git-line branch" title={b.upstream ? `Tracks ${b.upstream}` : "Never pushed"}>
          <span className="chevron-gap" />
          <Icon name="branch" size={13} />
          <span className="branch-label">{b.name}</span>
          <b>{b.ahead}</b> to push
          <span className="faint">{timeAgo(b.at)}</span>
        </div>
      ))}
      {clean && (
        <div className="git-line quiet">
          <span className="chevron-gap" />
          {r.upstream ? `Up to date with ${r.upstream}` : r.webUrl ? "Nothing outstanding" : "No remote"}
        </div>
      )}
      <div className="repo-foot">
        {r.head && (
          <span title={`${r.head.subject}\n${r.head.author}, ${new Date(r.head.at).toLocaleString()}`}>
            Last commit {timeAgo(r.head.at)}
          </span>
        )}
        {(r.webUrl || r.upstream) && <span title="What's waiting to be pulled is as of then">{r.fetchedAt ? `Fetched ${timeAgo(r.fetchedAt)}` : "Never fetched"}</span>}
      </div>
    </div>
  );
}
