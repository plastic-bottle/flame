# Flame

A dashboard for each research project, and an overview of them all. Claude Code conversations keep it
current: **Copy prompt** on a project gives one everything it needs (below).

- **Runs** going on now, wherever they are: pods in a RunPod account, any machine you reach over SSH
  (a pod's `IP:port`), apps on Modal, anything a command of your own can report (Slurm, W&B, a
  status script), and runs that you or a conversation add. Each shows its GPUs and how busy they are, what
  it costs an hour, how long it has run or when it should finish, and the SSH command to reach it.
  A machine whose GPUs sit idle while it bills is marked, and so is one that doesn't answer. A run
  Flame watches can't say when it will finish, so **Set ETA** in its details (or a conversation)
  says so; the ETA is dropped once the run ends or is gone.
- **The roadmap**: stages of steps, each planned, next, in progress, done, blocked or dropped, kept
  here or read from markdown files in the repository (`ROADMAP.md`). A step kept here shows where
  it's at in one line, with **Details** and **Results** behind buttons (paragraphs, lists and tables,
  and a link to the full report). In `set_step` these are `now` (90 characters at most), `note`,
  `results` and `report`. The details open with a picture of the step's stages, its `flow`: blocks from
  left to right, and splits into streams that go side by side (and join again). A block is stored as
  done, running or blocked; it shows as ready once everything before it is done. Under the picture is
  what's going on in the current blocks; click another to read its note.
- **The to-do list**: items added here (with who and when), and the open checkboxes of markdown files
  in the repository (`TODO.md`), which tick off in the file itself.
- **Git**, for each of the project's repositories: commits not pushed, commits to pull (as of the last
  fetch; **Fetch** fetches), changes not committed, and other branches with commits on no remote, such
  as an agent's worktree.
- **Results**: the newest files in the project's results folders. Click one to open it.
- **Claude Code**: the sessions that worked in the project's folders (and their worktrees), newest
  first, and which are working now.

The overview has a card per project: what's running and what it costs an hour, open to-dos, unpushed
and uncommitted work, roadmap progress and what's in progress, and anything that needs a look (an
idle or unreachable machine, a failed run, a source that can't be read).

A project that's over can be archived (its settings, or `PUT /api/projects/<id>/archive` with
`{"archived": true}`). It folds away under **Archived** in the sidebar and the overview, and its runs
and git are no longer checked except while it's open. Everything in it is kept, and **Restore** brings
it back.

## Running it

```sh
npm install     # once
npm start       # builds the page and opens http://localhost:3230
```

Or open it from Cerulean's start screen. `PORT` sets another port; `RESEARCH_DESK_DATA_DIR` another data
folder (for a test copy).

## Setting up a project

**New project** asks for a name and the project's folder. The folder's `TODO.md` and `ROADMAP.md` (or
`docs/…`) are used if they have checkboxes, and `results`, `docs/results` and `figures` if they
exist; its `origin` remote becomes a link. Everything else is in the project's settings (the gear),
and the places runs come from are added with **Add** in the Runs panel:

| Source | What it reads | Needs |
| --- | --- | --- |
| Machine over SSH | `nvidia-smi` (each GPU's use and memory), the processes on the GPUs, tmux sessions, uptime | Your SSH key on the machine. Paste the address as RunPod shows it: `203.0.113.7:37546` or `root@host -p 22`. Host keys are kept in the data folder, not your `known_hosts`, since pods reuse addresses. |
| RunPod account | Every pod (or those whose name contains a word): state, GPUs and their use, cost, SSH address | An API key in an environment variable, `RUNPOD_API_KEY` unless you name another (one per account). |
| Modal workspace | Running apps (`modal app list`) | The `modal` command line, signed in (`modal token new`). |
| Command | Whatever it prints (below), run in the project's main folder every 20 s at most | |

A command prints a JSON list of runs (or `{"runs": [...]}`), each with a `name` and any of `state`
(`running`, `queued`, `done`, `failed`…, Slurm's `R`/`PD` too), `detail`, `progress` (0.42, `"42%"`),
`eta` and `startedAt` (ISO dates or epoch seconds), `gpu`, `costPerHour`, `url`. Plain text works too:
its last line is shown as the progress (`tail -1 train.log`).

Markdown files: each heading starts a stage (or a group of to-dos), and each list item with a
checkbox is a step: `[ ]` planned, `[>]` next, `[/]` or `[~]` in progress, `[x]` done, `[!]` blocked,
`[-]` or ~~struck through~~ dropped. Checkboxes in code blocks are left out.

## Claude Code conversations

**Copy prompt** (at the top of a project) copies a prompt to paste into a Claude Code conversation,
in the app or the terminal. It tells the conversation what Flame is and what it already sees on its own
(git, the markdown files, the runs on its sources, results, sessions), so the conversation edits the
markdown files itself and reports the rest through these routes, which answer in a line of text:

```sh
curl -s localhost:3230/api/projects/<id>/dashboard        # runs, roadmap (with step ids), open to-dos, git
curl -s localhost:3230/api/projects/<id>/tools/report_run -d '{"name": "sft-8b", "state": "running", "progress": 0.4, "eta": "2026-12-15T03:30-05:00"}'
curl -s localhost:3230/api/projects/<id>/tools/add_todo -d '{"title": "Pick the judge", "owner": "me", "due": "2026-12-16"}'
curl -s localhost:3230/api/projects/<id>/tools/update_todo -d '{"todo": "Pick the judge", "done": true}'
curl -s localhost:3230/api/projects/<id>/tools/set_step -d '{"step": "Q2 follow-ups", "state": "running", "now": "Judging, 3 of 5 done"}'
curl -s localhost:3230/api/projects/<id>/tools/set_block -d '{"step": "Q2 follow-ups", "block": "large / Train", "state": "running"}'
curl -s localhost:3230/api/projects/<id>/tools/set_eta -d '{"run": "train-pod", "eta": "2026-12-21T04:00-05:00"}'   # a watched run, by name; null clears
```

A run reported again under the same name is updated. `set_step` with `"stage"` adds a step that isn't
there yet. The prompt sends each body as a heredoc (`--data-binary @- <<'EOF'`): on Windows, a `-d`
argument reaches curl in the old code page, which has no `→` or `≈` (a `×` or `é` that arrives that way
is still read right). An open dashboard shows each change at once. `GET /api/projects/<id>/prompt` is the prompt
itself.

A script can report its runs the same way (or with `POST /api/projects/<id>/runs` and a JSON body,
which answers with the run). A run reported this way that hasn't been updated for 45 minutes while
running shows its time in amber. Only requests from this computer to `localhost` are answered.

### Jobs that report their own progress

A job on a machine Flame reaches over SSH can keep its own bar moving, with no conversation open. It
writes a small JSON file in `~/.flame/` there. Flame keeps a connection open to the machine (also with
its window closed, as long as its server runs) and updates the reported run of the same name: how much
is done, the percentage and the ETA from its recent pace every 15 seconds, and a start or an end within
2. So a machine that stops itself after a job need only wait 30 seconds first, which also leaves time to
connect again if the connection had dropped. What a job last said stays when its pod is gone. A job
whose process disappears without saying how it ended is marked failed after 3 minutes. What you or a
conversation report in between stands until the job writes again.

`pod/flame_progress.py` (also at `GET /api/flame_progress.py`) writes the file: from inside a Python job,
or from outside one that's already running, by counting the rows it writes or reading its log. It needs
Python 3.8 and nothing else.

```sh
python flame_progress.py watch --name "Generate answers" --rows 'runs/gen/*.jsonl' --total 20000 --unit answers --pid 4242
```

```sh
# Where the machine is; the same label again replaces the address, for a new pod
curl -s localhost:3230/api/projects/<id>/tools/watch_machine -d '{"label": "B300 pod", "address": "203.0.113.7:37546"}'
curl -s localhost:3230/api/projects/<id>/tools/unwatch_machine -d '{"machine": "B300 pod"}'
```

## What's kept

`data/projects/<id>.json` holds each project's settings, to-dos, roadmap and the runs added by hand
or through the API. Deleting a project moves its file to `data/deleted/`; its folders are never touched.
Nothing is sent anywhere except to the services you add as sources (RunPod, Modal, your machines).

## Checking it

```sh
npm run typecheck
npm test          # the readers of markdown, git, ssh, RunPod, Modal and command output
```

## Files

```
server/index.ts        The API
server/store.ts        Projects on disk
server/files.ts        Markdown files, results, what a new project's folder has
server/git.ts          Git: unpushed, to pull, uncommitted, other branches
server/sessions.ts     Claude Code sessions, from ~/.claude/projects
server/dashboard.ts    The dashboard as text, for conversations
server/prompt.ts       The prompt Copy prompt copies
pod/flame_progress.py  What a job on a watched machine uses to say how far it is
server/changes.ts      Telling open pages that a conversation changed the project
server/runs/           Runs: RunPod, SSH, Modal, commands, and the ones added by hand
shared/                Types, and reading checkboxes out of markdown
client/src/            The page (React): App.tsx, components/, styles.css
core/                  Shared with Cherry and Iris: the design system (base.css), server and client helpers
```

## License

[MIT](LICENSE).
