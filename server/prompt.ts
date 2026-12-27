// The prompt a project's Copy prompt button copies: pasted into a Claude Code conversation, it tells
// the conversation what Flame is, what Flame sees on its own, and how to keep the rest current through
// the API (the text routes under /api/projects/<id>/, in index.ts).
import { NOW_MAX, RUN_STATES, STEP_STATES, type ProjectView, type RunSource } from "../shared/types.ts";
import { ROOT } from "./paths.ts";

/** States a conversation reports; the others are what Flame works out itself. */
const REPORTED = RUN_STATES.filter((s) => s !== "unreachable" && s !== "unknown");

const list = (xs: string[], and = "and") => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} ${and} ${xs[xs.length - 1]}`);

function sourceText(s: RunSource): string {
  switch (s.kind) {
    case "runpod":
      return s.match ? `RunPod pods whose name contains "${s.match}"` : "the pods in a RunPod account";
    case "ssh":
      return `the machine at ${s.user ? `${s.user}@` : ""}${s.address} over SSH (its GPUs, GPU processes and tmux sessions)`;
    case "modal":
      return s.match ? `Modal apps whose name contains "${s.match}"` : "Modal apps";
    case "command":
      return `the runs the command \`${s.command}\` prints`;
  }
}

export function conversationPrompt(v: ProjectView, port: number): string {
  const p = v.project;
  const api = `localhost:${port}/api/projects/${p.id}`;
  const sees: string[] = [];
  if (p.folders.length) sees.push("- Git in those folders: unpushed commits, commits to pull, uncommitted changes, other branches.");
  const files = [...p.roadmapFiles.map((f) => `the roadmap in ${f}`), ...p.todoFiles.map((f) => `the to-do checkboxes in ${f}`)];
  if (files.length)
    sees.push(
      `- ${list(files).replace(/^t/, "T")}. Change those by editing the files: each heading starts a stage or group, and a checkbox is a step: [ ] planned, [>] next, [/] in progress, [x] done, [!] blocked, [-] dropped.`,
    );
  sees.push(
    p.sources.length
      ? `- Runs on ${list(p.sources.map(sourceText))}: their state, GPUs, cost, and what their jobs say of their own progress. Not when they'll finish: set that with set_eta (below).`
      : "- No runs: it watches no pods or machines for this project yet, so it knows only the runs you report.",
  );
  if (p.resultDirs.length) sees.push(`- The newest files in ${list(p.resultDirs)}.`);
  if (p.sessions) sees.push("- The Claude Code sessions in these folders, this one included.");

  /** A call to one of the tools, its body sent as a heredoc so nothing in it is mangled. */
  const call = (tool: string, body: object) => [`curl -s ${api}/tools/${tool} --data-binary @- <<'EOF'`, JSON.stringify(body).replace(/":/g, '": ').replace(/,"/g, ', "'), "EOF"];

  return [
    `This conversation works on the research project "${p.name}", whose dashboard is Flame: an app on this computer that the user keeps open to see how the project stands. Keep it current as you work, and read it whenever you need to know where things are.`,
    "",
    `Project id: ${p.id}. Folders: ${p.folders.length ? list(p.folders.map((f, i) => (i === 0 && p.folders.length > 1 ? `${f} (the main one)` : f))) : "none"}.`,
    "",
    "What Flame sees on its own, so you don't report it:",
    ...sees,
    "",
    "Everything else reaches it through its API, with curl from the Bash tool (PowerShell mangles the JSON). Send each body as a heredoc, as below, so that quotes, apostrophes and characters like × or → arrive intact. Each call answers in a line of text, or with an error that says what's wrong.",
    "",
    "Read the dashboard (runs, the roadmap with each step's id, open to-dos, git) before you start, and whenever you need to know how things stand:",
    "```sh",
    `curl -s ${api}/dashboard`,
    "```",
    "",
    "Report each run you start or look after that Flame doesn't watch (training, evaluation, generation, a script on a pod): when it starts, when its progress or expected end changes, and when it ends. Reporting the same name again updates that run.",
    "```sh",
    ...call("report_run", { name: "sft-8b", where: "2× H100 pod", state: "running", detail: "step 1200/3000", progress: 0.4, eta: "2026-12-15T03:30-05:00" }),
    "```",
    `Only "name" is needed. state is ${list(REPORTED.map(String), "or")}. progress is from 0 to 1, or "40%". eta (when it should finish) and startedAt are ISO dates with their time zone, or epoch seconds. url links to its logs.`,
    "",
    "Better, have a long job on a machine you reach over SSH say how far it is itself: the bar then moves with no conversation open, and what it last said stays when the machine is gone. Flame keeps a connection open to it and reads the files in ~/.flame there, and each updates the run of the same name (so report the run first, with its detail, then leave progress and eta to the job).",
    `- Put the helper on the machine: curl -s localhost:${port}/api/flame_progress.py. It's one Python file with no dependencies; its first lines show how a job uses it, and how to follow a job that's already running from outside, by counting the rows it writes or reading its log.`,
    "- Tell Flame where the machine is, and stop when it's gone. One label is one machine: a new pod under the same label takes the old one's place.",
    "```sh",
    ...call("watch_machine", { label: "2× B300 pod", address: "203.0.113.7:37546" }),
    ...call("unwatch_machine", { machine: "2× B300 pod" }),
    "```",
    "- If the machine stops itself after a job, have it wait 30 seconds first, so Flame sees how the job ended.",
    "",
    ...(p.sources.length
      ? [
          "When you know when a run Flame watches will finish (a job you started on one of its pods or machines), set it, naming the run as the dashboard does; null clears it. It's dropped once the run ends. (For a run you report, put eta in report_run.)",
          "```sh",
          ...call("set_eta", { run: "train-pod", eta: "2026-12-15T04:00-05:00" }),
          "```",
          "",
        ]
      : []),
    "Add to-dos for the user, a teammate or yourself, and tick them off when they're done (by id or exact title):",
    "```sh",
    ...call("add_todo", { title: "Pick the judge", owner: "me", due: "2026-12-16", note: "compare them on 50 items first" }),
    ...call("update_todo", { todo: "Pick the judge", done: true }),
    "```",
    "",
    `Move the roadmap steps kept in Flame (not in a file) as the work moves: ${list(STEP_STATES.map(String), "or")}. Each text has its place, and a call changes only the fields it names:`,
    `- now: where it's at, in a few words (at most ${NOW_MAX} characters). The only text always shown, so change it whenever that changes, and put nothing else in it.`,
    "- flow: its stages as a picture, at the top of its details. Two pieces make it up (below).",
    "- note: the rest of the detail, under the picture: setup, open choices, what the flow can't show. Not results, and not what a block's note says.",
    "- results: what it found, behind another button. Put numbers that compare conditions in a table.",
    "- report: the full write-up, a file in the project or a link.",
    'note and results take paragraphs, "- " lists and markdown tables (\\n between lines); write them to be skimmed, and rewrite them rather than adding on. With "stage", a step that isn\'t there yet is added to that stage.',
    "```sh",
    ...call("set_step", { step: "Q2 follow-ups", state: "running", now: "Judging, 3 of 5 done", note: "- Done: generation\n- Left: judge q4 and q5, then train", results: "| | tuned | base |\n|---|---|---|\n| Accuracy | 71% | 52% |", report: "docs/results/q2.md" }),
    "```",
    "",
    "Give every experiment with more than one stage a flow. It's a list, drawn left to right, of blocks and splits, which nest as you need:",
    '- a block, one stage: {"name": "Train", "state": "running", "note": "step 400/1000, about 2 h left"}. state is done, running or blocked; leave it out otherwise, and Flame shows the block as ready once everything before it is done, else as waiting. note says what is happening in it now (or what came of it), in a sentence or two; the notes of the current blocks are shown under the picture.',
    '- a split, parts that go in parallel: {"streams": [{"name": "small", "flow": […]}, {"name": "large", "flow": […]}]}. What follows a split waits for all its streams. If parts share no stage, the flow is just one split.',
    "Keep names short, and make a stream only for a part that can be at a different stage than the others.",
    "```sh",
    ...call("set_step", {
      step: "Q2 follow-ups",
      flow: [
        { name: "Generate", state: "done" },
        {
          streams: [
            { name: "small", flow: [{ name: "Train", state: "done" }, { name: "Evaluate", state: "running", note: "300 of 500 answers scored" }] },
            { name: "large", flow: [{ name: "Train", note: "Waiting for a free GPU" }, { name: "Evaluate" }] },
          ],
        },
        { name: "Report" },
      ],
    }),
    "```",
    "As work moves, set just the block that changed (state null takes it back to ready or waiting). Name it by its streams, or by its name alone if only one has it; the answer says what's current now:",
    "```sh",
    ...call("set_block", { step: "Q2 follow-ups", block: "large / Train", state: "running", note: "On GPU 1, done about 9 PM" }),
    "```",
    "",
    `If Flame doesn't answer, it isn't running: say so once (it opens from Cerulean, or with \`npm start\` in ${ROOT}) and go on without it.`,
  ].join("\n");
}
