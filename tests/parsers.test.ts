// What the dashboard reads from other programs and files: markdown checkboxes, git, ssh probes,
// RunPod's API, Modal's app list, a project's own status command, and request bodies.
import assert from "node:assert/strict";
import test from "node:test";
import { parseTasks, setTaskDone } from "../shared/markdown.ts";
import { parseLog, parseStatus, webUrl } from "../server/git.ts";
import { parseAddress, parseProbe, shortCommand } from "../server/runs/ssh.ts";
import { podToRun } from "../server/runs/runpod.ts";
import { parseModalApps } from "../server/runs/modal.ts";
import { parseCommandOutput } from "../server/runs/command.ts";
import { parseJsonBody } from "../server/body.ts";
import { BadRequestError } from "../core/server/http.ts";

test("markdown tasks: sections by heading, nesting, states from the mark, nothing from code blocks", () => {
  const md = [
    "# Plan",
    "Some prose with [x] in it.",
    "- [ ] Run the **judge** on [Q2](docs/q2.md)",
    "  - [x] Hand-label 30 items",
    "    * [/] Strict rule",
    "- [-] ~~Upper bound~~",
    "1. [!] Waiting on `27B` follow-ups",
    "```md",
    "- [ ] not a task",
    "```",
    "## Later ##",
    "- [ ] ~~Struck but open~~",
    "- [X] Done, capital X",
    "- [>] Next up",
  ].join("\r\n");
  const sections = parseTasks(md);
  assert.deepEqual(
    sections.map((s) => [s.title, s.tasks.map((t) => [t.line, t.depth, t.state, t.text])]),
    [
      [
        "Plan",
        [
          [3, 0, "planned", "Run the judge on Q2"],
          [4, 1, "done", "Hand-label 30 items"],
          [5, 2, "running", "Strict rule"],
          [6, 0, "dropped", "Upper bound"],
          [7, 0, "blocked", "Waiting on `27B` follow-ups"],
        ],
      ],
      [
        "Later",
        [
          [12, 0, "dropped", "Struck but open"],
          [13, 0, "done", "Done, capital X"],
          [14, 0, "next", "Next up"],
        ],
      ],
    ],
  );
  // Snake_case names keep their underscores.
  assert.equal(parseTasks("- [ ] run lean_final_same")[0].tasks[0].text, "run lean_final_same");
});

test("ticking a task in a file changes only its box, keeps line endings, and refuses a file that changed", () => {
  const md = "# T\r\n- [ ] One [link](x)\r\n- [x] Two\r\n";
  assert.equal(setTaskDone(md, 2, "One link", true), "# T\r\n- [x] One [link](x)\r\n- [x] Two\r\n");
  assert.equal(setTaskDone(md, 3, "Two", false), "# T\r\n- [ ] One [link](x)\r\n- [ ] Two\r\n");
  // The line moved or was rewritten since it was read: nothing is written.
  assert.equal(setTaskDone(md, 2, "Two", true), null);
  assert.equal(setTaskDone(md, 1, "T", true), null);
  assert.equal(setTaskDone(md, 9, "One link", true), null);
});

test("git status: branch, upstream, ahead/behind, and each kind of change", () => {
  const out = [
    "# branch.oid 1234",
    "# branch.head main",
    "# branch.upstream origin/main",
    "# branch.ab +2 -3",
    "1 .M N... 100644 100644 100644 aaa bbb src/a file.py",
    "1 A. N... 000000 100644 100644 000 ccc new.py",
    "1 D. N... 100644 000000 000000 ddd 000 gone.py",
    "2 R. N... 100644 100644 100644 eee eee R100 renamed.py",
    "old.py",
    "u UU N... 100644 100644 100644 100644 f1 f2 f3 conflict.py",
    "? notes/untracked file.txt",
    "",
  ].join("\0");
  const s = parseStatus(out);
  assert.deepEqual([s.branch, s.upstream, s.ahead, s.behind], ["main", "origin/main", 2, 3]);
  assert.deepEqual(
    s.changes.map((c) => [c.kind, c.staged, c.path]),
    [
      ["modified", false, "src/a file.py"],
      ["added", true, "new.py"],
      ["deleted", true, "gone.py"],
      ["renamed", true, "renamed.py"],
      ["conflict", false, "conflict.py"],
      ["untracked", false, "notes/untracked file.txt"],
    ],
  );
  assert.equal(parseStatus("# branch.head (detached)\0").branch, undefined);
  const log = parseLog("abc\x1f1700000000\x1fAda\x1ffix: a subject\x1fwith a separator\n");
  assert.deepEqual(log, [{ hash: "abc", at: 1700000000000, author: "Ada", subject: "fix: a subject\x1fwith a separator" }]);
});

test("a remote's web page, from every way remotes are written", () => {
  for (const [remote, web] of [
    ["https://github.com/someone/project.git", "https://github.com/someone/project"],
    ["https://token@github.com/o/r", "https://github.com/o/r"],
    ["git@github.com:o/r.git\n", "https://github.com/o/r"],
    ["ssh://git@gitlab.example.com:2222/group/sub/r.git", "https://gitlab.example.com/group/sub/r"],
    ["C:/repos/local.git", undefined],
  ] as const) {
    assert.equal(webUrl(remote), web, remote);
  }
});

test("ssh addresses as people paste them", () => {
  assert.deepEqual(parseAddress("203.0.113.7:37546"), { user: "root", host: "203.0.113.7", port: 37546 });
  assert.deepEqual(parseAddress("ssh ubuntu@box.lab -p 2222"), { user: "ubuntu", host: "box.lab", port: 2222 });
  assert.deepEqual(parseAddress("root@203.0.113.7 -p 22", "me"), { user: "me", host: "203.0.113.7", port: 22 });
  assert.deepEqual(parseAddress("gpu-box"), { user: "root", host: "gpu-box", port: undefined });
  // Anything that isn't one address, or that ssh would read as an option, is refused.
  for (const bad of ["rm -rf /; x", "host extra", "-oProxyCommand=calc", "-v", "-u@host", ""]) assert.equal(parseAddress(bad), null, bad);
});

test("an ssh probe: GPUs, the processes on them, tmux sessions and uptime", () => {
  const now = 1_800_000_000_000;
  const out = [
    "NVIDIA B300 SXM6 AC, 97, 150000, 183359",
    "NVIDIA B300 SXM6 AC, 0, 3, 183359",
    "@@",
    "  4242   3600 /workspace/venv/bin/python -m my_project generate config_a --gpu 0",
    "@@",
    "gen 1799996400",
    "@@",
    "86400.12",
  ].join("\n");
  const p = parseProbe(out, now);
  assert.deepEqual(p.gpus, [
    { name: "B300 SXM6 AC", util: 97, memUsed: 150000, memTotal: 183359 },
    { name: "B300 SXM6 AC", util: 0, memUsed: 3, memTotal: 183359 },
  ]);
  assert.deepEqual(p.jobs, [
    { kind: "gpu", elapsed: 3600, name: "/workspace/venv/bin/python -m my_project generate config_a --gpu 0" },
    { kind: "tmux", name: "gen", elapsed: 3600 },
  ]);
  assert.equal(p.uptime, 86400.12);
  assert.equal(shortCommand(p.jobs[0].name), "python -m my_project generate config_a --gpu 0");
  // No GPU tools and no tmux: empty sections, not an error.
  assert.deepEqual(parseProbe("@@\n@@\n@@\n12\n", now), { gpus: [], jobs: [], uptime: 12, files: [] });
});

test("RunPod pods: state, hardware, cost, SSH, and idle GPUs that still bill", () => {
  const now = 1_800_000_000_000;
  const running = {
    id: "p1",
    name: "gen-pod",
    status: "RUNNING",
    cost: 18.58,
    gpu: { id: "NVIDIA B300 SXM6 AC", count: 2 },
    image: "runpod/pytorch",
    dataCenterId: "EU-NL-1",
    runtime: { uptime: 7200, gpus: [{ id: "g0", gpuUtilPercent: 95 }, { id: "g1", gpuUtilPercent: 88 }], ports: [{ private: 22, public: 37546, type: "tcp", ip: "203.0.113.7" }] },
  };
  const r = podToRun(running, "rp", now)!;
  assert.deepEqual(
    [r.key, r.state, r.gpu, r.costPerHour, r.startedAt, r.ssh, r.gpus?.map((g) => g.util)],
    ["rp:p1", "running", "2× B300", 18.58, now - 7_200_000, "root@203.0.113.7 -p 37546", [95, 88]],
  );
  const idle = podToRun({ ...running, runtime: { ...running.runtime, gpus: [{ gpuUtilPercent: 0 }, { gpuUtilPercent: 1 }] } }, "rp", now)!;
  assert.equal(idle.state, "idle");
  const direct = podToRun({ ...running, ssh: { direct: { ip: "1.2.3.4", port: 1022 } } }, "rp", now)!;
  assert.equal(direct.ssh, "root@1.2.3.4 -p 1022");
  // A stopped CPU pod: no cost (it no longer runs), no SSH, its vCPUs as hardware.
  const stopped = podToRun({ id: "p2", name: "cpu", status: "EXITED", cost: 0.2, cpu: { vcpuCount: 8 }, runtime: null }, "rp", now)!;
  assert.deepEqual([stopped.state, stopped.gpu, stopped.costPerHour, stopped.ssh], ["stopped", "8 vCPU", undefined, undefined]);
  assert.equal(podToRun({ id: "p3", status: "TERMINATED" }, "rp", now), null);
});

test("Modal apps: running ones kept, stopped and idle deployed ones left out, filtered by name", () => {
  const out = JSON.stringify([
    { "App ID": "ap-1", Description: "aisf-observer", State: "ephemeral", Tasks: "4", "Created at": "2026-12-06 14:00:00-05:00", "Stopped at": "None" },
    { "App ID": "ap-2", Description: "aisf-8b-server", State: "deployed", Tasks: "0", "Created at": "2026-12-06 13:00:00-05:00", "Stopped at": "None" },
    { "App ID": "ap-3", Description: "aisf-baseline", State: "stopped", Tasks: "0", "Created at": "2026-12-06 12:00:00-05:00", "Stopped at": "2026-12-06 12:30:00-05:00" },
    { "App ID": "ap-4", Description: "other", State: "deployed", Tasks: "1", "Created at": "2026-12-06 12:00:00-05:00", "Stopped at": "None" },
  ]);
  const runs = parseModalApps(out, "m", undefined, 0);
  assert.deepEqual(
    runs.map((r) => [r.key, r.name, r.state, r.detail]),
    [
      ["m:ap-1", "aisf-observer", "running", "ephemeral · 4 containers"],
      ["m:ap-4", "other", "running", "deployed · 1 container"],
    ],
  );
  assert.deepEqual(
    parseModalApps(out, "m", "AISF", 0).map((r) => r.name),
    ["aisf-observer"],
  );
});

test("a status command's output: JSON runs in their many spellings, or a line of progress", () => {
  const now = 1000;
  const json = JSON.stringify({
    runs: [
      { name: "lean_final owl", status: "RUNNING", progress: "42%", eta: "2026-12-13T19:30:00Z", gpu: "1× B300" },
      { id: "123", state: "PD" },
      { name: "eval", status: "completed", progress: 1, startedAt: 1765000000 },
    ],
  });
  const runs = parseCommandOutput(json, "c", "Slurm", true, now);
  assert.deepEqual(
    runs.map((r) => [r.key, r.name, r.state, r.progress, r.eta, r.startedAt, r.gpu]),
    [
      ["c:lean_final owl", "lean_final owl", "running", 0.42, Date.parse("2026-12-13T19:30:00Z"), undefined, "1× B300"],
      ["c:123", "123", "queued", undefined, undefined, undefined, undefined],
      ["c:eval", "eval", "done", 1, undefined, 1765000000000, undefined],
    ],
  );
  const text = parseCommandOutput("loading model\nstep 1200/3000 loss 0.41\n\n", "c", "train.log", true, now);
  assert.deepEqual(text.map((r) => [r.name, r.state, r.detail]), [["train.log", "running", "step 1200/3000 loss 0.41"]]);
  assert.equal(parseCommandOutput("[not json", "c", "x", false, now)[0].state, "failed");
});

test("a request body: UTF-8 as sent, Windows-1252 when it isn't UTF-8 (curl -d on Windows), and a 400 for what isn't JSON", () => {
  const cases: [string, Buffer, unknown][] = [
    ["UTF-8", Buffer.from('{"where": "2× H100 → bf16"}', "utf8"), { where: "2× H100 → bf16" }],
    ["JSON escapes", Buffer.from('{"where": "2\\u00d7 H100"}', "latin1"), { where: "2× H100" }],
    ["a Windows command line's 0xD7 and 0xB7", Buffer.from([...Buffer.from('{"where": "2'), 0xd7, 0x20, 0xb7, ...Buffer.from(' ok"}')]), { where: "2× · ok" }],
    ["nothing", Buffer.alloc(0), undefined],
  ];
  for (const [label, raw, want] of cases) assert.deepEqual(parseJsonBody(raw), want, label);
  assert.throws(() => parseJsonBody(Buffer.from("{oops")), BadRequestError);
});
