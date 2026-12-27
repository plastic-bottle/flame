// The dashboard's server: projects and what they hold (to-dos, roadmap, runs added by hand), and what
// it finds out about them (runs on their sources, git, files, Claude Code sessions). Claude Code
// conversations read it and keep it current through the text routes below, as the prompt (prompt.ts) says.
import fs from "node:fs";
import path from "node:path";
import express from "express";
import { z } from "zod";
import { BadRequestError, h, param, startApp } from "../core/server/http.ts";
import { openPath, revealPath } from "../core/server/system.ts";
import { STEP_STATES, type ProjectData, type ProjectSummary, type ProjectView, type RunSource, type Stage } from "../shared/types.ts";
import { detectSetup, inProject, newestResults, readTaskFiles, resolveIn, setFileTask } from "./files.ts";
import { fetchRepo, repoState, webUrl } from "./git.ts";
import { ROOT } from "./paths.ts";
import { followMachines } from "./runs/follow.ts";
import { projectRuns } from "./runs/index.ts";
import { projectSessions } from "./sessions.ts";
import { deleteProject, getProject, idFor, listProjects, newId, saveNew, updateProject } from "./store.ts";
import { run } from "./exec.ts";
import { jsonBody } from "./body.ts";
import { BLOCK_STATES } from "../shared/flow.ts";
import { announceChange, watchChanges } from "./changes.ts";
import { dashboardText, when } from "./dashboard.ts";
import { conversationPrompt } from "./prompt.ts";
import { addTodo, changeRun, changeTodo, FlowField, RunFields, setBlock, setStep, setWatchedEta, StepFields, TodoFields, unwatchMachine, upsertRun, watchMachine } from "./actions.ts";
import { toTime } from "./runs/command.ts";

const PORT = Number(process.env.PORT ?? 3230);
const app = express();

// A project's command source runs commands, so only this machine's own pages and programs may call:
// a request must be addressed to localhost (no other site's name pointed here), and one a web page
// sends must come from the dashboard's own page.
const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]"]);
const hostOf = (h: string | undefined) => (h ?? "").replace(/:\d+$/, "").toLowerCase();
app.use((req, res, next) => {
  const origin = req.headers.origin;
  let originOk = true;
  if (origin) {
    try {
      originOk = LOCAL.has(new URL(origin).hostname.toLowerCase());
    } catch {
      originOk = false;
    }
  }
  if (!LOCAL.has(hostOf(req.headers.host)) || !originOk) {
    res.status(403).json({ error: "Only pages on this computer can use the dashboard." });
    return;
  }
  next();
});

app.use(jsonBody(false));

/** The request's body, checked against `schema`; a mismatch is a 400 that says what's wrong. */
function body<T>(schema: z.ZodType<T>, value: unknown): T {
  const r = schema.safeParse(value ?? {});
  if (!r.success) {
    const i = r.error.issues[0];
    throw new BadRequestError(`${i.path.join(".") || "Request"}: ${i.message}`);
  }
  return r.data;
}

function view(d: ProjectData): ProjectView {
  return {
    ...d,
    todoFiles: readTaskFiles(d.project, d.project.todoFiles),
    roadmapFiles: readTaskFiles(d.project, d.project.roadmapFiles),
    missing: d.project.folders.filter((f) => !fs.existsSync(f)),
  };
}

function summary(d: ProjectData): ProjectSummary {
  const v = view(d);
  const steps = [...d.roadmap.flatMap((s) => s.steps.map((x) => ({ title: x.title, state: x.state }))), ...v.roadmapFiles.flatMap((f) => f.sections.flatMap((s) => s.tasks.map((t) => ({ title: t.text, state: t.state }))))].filter(
    (s) => s.state !== "dropped",
  );
  const fileTodos = v.todoFiles.flatMap((f) => f.sections.flatMap((s) => s.tasks)).filter((t) => t.state !== "done" && t.state !== "dropped").length;
  return {
    project: d.project,
    openTodos: d.todos.filter((t) => !t.done).length + fileTodos,
    steps: {
      done: steps.filter((s) => s.state === "done").length,
      total: steps.length,
      running: steps.filter((s) => s.state === "running").map((s) => s.title),
      next: steps.filter((s) => s.state === "next" || s.state === "planned").slice(0, 2).map((s) => s.title),
    },
  };
}

// ------------------------------------------------------------------ projects

app.get("/api/projects", h((_req, res) => res.json(listProjects().map(summary))));

const Folder = z.string().trim().min(1);
app.post(
  "/api/projects",
  h(async (req, res) => {
    const b = body(z.object({ name: z.string().trim().min(1), folder: Folder.optional() }), req.body);
    const folder = b.folder ? path.resolve(b.folder) : undefined;
    if (folder && !fs.existsSync(folder)) throw new BadRequestError(`${folder} isn't there.`);
    const setup = folder ? detectSetup(folder) : { todoFiles: [], roadmapFiles: [], resultDirs: [] };
    let links: { label: string; url: string }[] = [];
    if (folder) {
      const remote = await run("git", ["remote", "get-url", "origin"], { cwd: folder, timeoutMs: 5000 });
      const web = remote.code === 0 ? webUrl(remote.stdout) : undefined;
      if (web) {
        const host = new URL(web).hostname.replace(/^www\./, "");
        const label = { "github.com": "GitHub", "gitlab.com": "GitLab", "bitbucket.org": "Bitbucket", "huggingface.co": "Hugging Face" }[host] ?? host;
        links = [{ label, url: web }];
      }
    }
    const id = idFor(b.name);
    const data: ProjectData = {
      project: {
        id,
        name: b.name,
        hue: [160, 200, 260, 330, 20, 45, 100, 290][listProjects().length % 8],
        folders: folder ? [folder] : [],
        links,
        ...setup,
        sources: [],
        sessions: true,
        createdAt: Date.now(),
      },
      todos: [],
      roadmap: [],
      runs: [],
      etas: {},
      progressSeen: {},
    };
    saveNew(data);
    res.json(view(data));
  }),
);

app.get("/api/projects/:id", h((req, res) => res.json(view(getProject(param(req, "id"))))));

app.delete(
  "/api/projects/:id",
  h((req, res) => {
    deleteProject(param(req, "id"));
    res.json({ ok: true });
  }),
);

/** Archives the project or brings it back. */
app.put(
  "/api/projects/:id/archive",
  h((req, res) => {
    const b = body(z.object({ archived: z.boolean() }), req.body);
    const { data } = updateProject(param(req, "id"), (d) => {
      if (b.archived) d.project.archivedAt ??= Date.now();
      else delete d.project.archivedAt;
    });
    res.json(view(data));
  }),
);

const Source: z.ZodType<RunSource> = z.discriminatedUnion("kind", [
  z.object({ id: z.string().optional().default(""), kind: z.literal("runpod"), match: z.string().trim().optional(), keyEnv: z.string().trim().optional() }),
  z.object({ id: z.string().optional().default(""), kind: z.literal("ssh"), address: z.string().trim().min(1), user: z.string().trim().optional(), label: z.string().trim().optional() }),
  z.object({ id: z.string().optional().default(""), kind: z.literal("modal"), match: z.string().trim().optional(), env: z.string().trim().optional() }),
  z.object({ id: z.string().optional().default(""), kind: z.literal("command"), command: z.string().trim().min(1), label: z.string().trim().optional() }),
]) as z.ZodType<RunSource>;

const Settings = z.object({
  name: z.string().trim().min(1),
  hue: z.number().int().min(0).max(359),
  folders: z.array(Folder),
  links: z.array(z.object({ label: z.string().trim().min(1), url: z.string().trim().url() })),
  todoFiles: z.array(z.string().trim().min(1)),
  roadmapFiles: z.array(z.string().trim().min(1)),
  resultDirs: z.array(z.string().trim().min(1)),
  sources: z.array(Source),
  sessions: z.boolean(),
});

app.put(
  "/api/projects/:id/settings",
  h((req, res) => {
    const b = body(Settings.partial(), req.body);
    const { data } = updateProject(param(req, "id"), (d) => {
      const sources = b.sources?.map((s) => ({ ...s, id: s.id || newId() }));
      Object.assign(d.project, b, sources ? { sources } : {}, b.folders ? { folders: b.folders.map((f) => path.resolve(f)) } : {});
    });
    res.json(view(data));
  }),
);

// ------------------------------------------------------------------ to-dos

app.post(
  "/api/projects/:id/todos",
  h((req, res) => {
    addTodo(param(req, "id"), body(TodoFields, req.body));
    res.json(view(getProject(param(req, "id"))));
  }),
);

app.patch(
  "/api/projects/:id/todos/:todo",
  h((req, res) => {
    changeTodo(param(req, "id"), param(req, "todo"), body(TodoFields.partial().extend({ done: z.boolean().optional() }), req.body));
    res.json(view(getProject(param(req, "id"))));
  }),
);

app.delete(
  "/api/projects/:id/todos/:todo",
  h((req, res) => {
    const { data } = updateProject(param(req, "id"), (d) => {
      d.todos = d.todos.filter((x) => x.id !== param(req, "todo"));
    });
    res.json(view(data));
  }),
);

/** Ticks or unticks a checkbox in one of the project's markdown files. */
app.post(
  "/api/projects/:id/file-task",
  h((req, res) => {
    const b = body(z.object({ file: z.string(), line: z.number().int().positive(), text: z.string(), done: z.boolean() }), req.body);
    const d = getProject(param(req, "id"));
    if (!setFileTask(d.project, b.file, b.line, b.text, b.done)) throw new BadRequestError(`${b.file} changed since it was read. Reload and try again.`);
    res.json(view(d));
  }),
);

// ------------------------------------------------------------------ roadmap

const Step = z.object({ id: z.string().optional(), title: z.string().trim().min(1), state: z.enum(STEP_STATES), now: z.string().optional(), note: z.string().optional(), results: z.string().optional(), report: z.string().optional(), flow: FlowField.optional() });
/** A step's texts, without the empty ones. */
const stepTexts = (x: z.infer<typeof Step>) => Object.fromEntries((["now", "note", "results", "report"] as const).flatMap((k) => (x[k]?.trim() ? [[k, x[k].trim()]] : [])));
const StageSchema = z.object({ id: z.string().optional(), title: z.string().trim().min(1), steps: z.array(Step) });

app.put(
  "/api/projects/:id/roadmap",
  h((req, res) => {
    const b = body(z.object({ stages: z.array(StageSchema) }), req.body);
    const { data } = updateProject(param(req, "id"), (d) => {
      d.roadmap = b.stages.map(
        (s): Stage => ({ id: s.id || newId(), title: s.title, steps: s.steps.map((x) => ({ id: x.id || newId(), title: x.title, state: x.state, ...stepTexts(x), ...(x.flow?.length ? { flow: x.flow } : {}) })) }),
      );
    });
    res.json(view(data));
  }),
);

/** Changes one step, without sending the whole roadmap. */
app.patch(
  "/api/projects/:id/roadmap/:step",
  h((req, res) => {
    setStep(param(req, "id"), param(req, "step"), body(StepFields, req.body));
    res.json(view(getProject(param(req, "id"))));
  }),
);

// ------------------------------------------------------------------ runs

app.get(
  "/api/projects/:id/runs",
  h(async (req, res) => res.json(await projectRuns(getProject(param(req, "id")), req.query.refresh === "1"))),
);

/** Adds a run, or updates the one with the same name: what a script calls as its run goes on. */
app.post(
  "/api/projects/:id/runs",
  h((req, res) => {
    res.json(upsertRun(param(req, "id"), body(RunFields, req.body)));
    announceChange(param(req, "id"));
  }),
);

app.patch(
  "/api/projects/:id/runs/:run",
  h((req, res) => res.json(changeRun(param(req, "id"), param(req, "run"), body(RunFields.partial(), req.body)))),
);

/** An ETA: an ISO date with its time zone, or epoch seconds (or ms); null clears it. */
const Eta = z.union([z.number(), z.string(), z.null()]).transform((v, ctx) => {
  if (v === null) return null;
  const t = toTime(v);
  if (t === undefined) {
    ctx.addIssue({ code: "custom", message: "an ISO date with its time zone, epoch seconds, or null" });
    return z.NEVER;
  }
  return t;
});

/** Sets when a run Flame watches should finish, by its key. */
app.put(
  "/api/projects/:id/etas",
  h((req, res) => {
    const b = body(z.object({ run: z.string().min(1), eta: Eta }), req.body);
    setWatchedEta(param(req, "id"), b.run, b.eta);
    res.json({ ok: true });
  }),
);

app.delete(
  "/api/projects/:id/runs/:run",
  h((req, res) => {
    updateProject(param(req, "id"), (d) => {
      d.runs = d.runs.filter((x) => x.id !== param(req, "run"));
    });
    res.json({ ok: true });
  }),
);

// ------------------------------------------------------------------ for Claude Code conversations
// What the prompt tells a conversation to use: the dashboard as text, and changes that each answer in
// a line. A body is read as JSON whatever its type, so curl needs no Content-Type header.

const text = (res: express.Response, s: string) => res.type("text/plain; charset=utf-8").send(s);

app.get("/api/projects/:id/prompt", h((req, res) => text(res, conversationPrompt(view(getProject(param(req, "id"))), PORT))));

app.get(
  "/api/projects/:id/dashboard",
  h(async (req, res) => {
    const d = getProject(param(req, "id"));
    const [runs, git] = await Promise.all([projectRuns(d), Promise.all(d.project.folders.map(repoState))]);
    text(res, dashboardText(view(d), runs, git));
  }),
);

/** A tool: `work` changes the project and says what it did; open pages are told. */
const tool = (name: string, work: (projectId: string, b: unknown) => string | Promise<string>) =>
  app.post(
    `/api/projects/:id/tools/${name}`,
    jsonBody(true),
    h(async (req, res) => {
      const id = param(req, "id");
      text(res, await work(id, req.body));
      announceChange(id);
    }),
  );

tool("report_run", (id, b) => {
  const r = upsertRun(id, body(RunFields, b));
  return `Reported ${r.name}: ${r.state}.`;
});
tool("set_eta", async (id, b) => {
  const { run, eta } = body(z.object({ run: z.string().trim().min(1), eta: Eta }), b);
  const { runs } = await projectRuns(getProject(id));
  const r = runs.find((x) => x.key === run) ?? runs.find((x) => x.name.toLowerCase() === run.toLowerCase());
  if (!r) throw new BadRequestError(`No run ${run} on the dashboard.`);
  if (r.manualId) changeRun(id, r.manualId, { eta });
  else setWatchedEta(id, r.key, eta);
  return eta === null ? `${r.name}: no ETA.` : `${r.name}: expected to finish ${when(eta)}.`;
});
/** What a machine says right now, for the agent that just hooked it up. */
async function machineText(id: string, label: string): Promise<string> {
  const d = getProject(id);
  const source = d.project.sources.find((s) => s.kind === "ssh" && s.label === label);
  const { runs } = await projectRuns(d, true);
  const m = runs.find((r) => r.source === source?.id);
  if (!m || m.state === "unreachable" || m.state === "failed") return `It doesn't answer: ${m?.detail ?? "no answer"}`;
  const jobs = Object.keys(getProject(id).progressSeen).filter((k) => k.startsWith(`${source!.id}:`)).map((k) => k.slice(source!.id.length + 1));
  const said = runs.filter((r) => r.manual && jobs.includes(r.name.toLowerCase())).map((r) => `${r.name} [${r.state}${r.count ? `, ${r.count}` : r.progress !== undefined ? `, ${Math.round(r.progress * 100)}%` : ""}]`);
  return `It answers${m.gpu ? ` (${m.gpu})` : ""}. ${said.length ? `Progress files: ${said.join("; ")}.` : "No progress files in ~/.flame there yet."}`;
}
tool("watch_machine", async (id, b) => {
  const { address, label } = body(z.object({ address: z.string().trim().min(1), label: z.string().trim().min(1).max(60) }), b);
  watchMachine(id, address, label);
  return `Watching ${label} at ${address}. ${await machineText(id, label)}`;
});
tool("unwatch_machine", async (id, b) => {
  const { machine } = body(z.object({ machine: z.string().trim().min(1) }), b);
  await projectRuns(getProject(id), true); // its jobs' last words
  return `No longer watching ${unwatchMachine(id, machine)}. The runs its jobs reported stay.`;
});
tool("add_todo", (id, b) => {
  const t = addTodo(id, body(TodoFields, b));
  return `Added "${t.title}" (id ${t.id}).`;
});
tool("update_todo", (id, b) => {
  const { todo, ...rest } = body(TodoFields.partial().extend({ todo: z.string().trim().min(1), done: z.boolean().optional() }), b);
  const t = changeTodo(id, todo, rest);
  return `${t.title}: ${t.done ? "done" : "open"}.`;
});
tool("set_step", (id, b) => {
  const { step, stage, ...rest } = body(StepFields.extend({ step: z.string().trim().min(1), stage: z.string().trim().min(1).optional() }), b);
  const x = setStep(id, step, rest, stage);
  return `${x.title}: ${x.state}.`;
});
tool("set_block", (id, b) => {
  const { step, block, ...rest } = body(z.object({ step: z.string().trim().min(1), block: z.string().trim().min(1), state: z.enum(BLOCK_STATES).nullable().optional(), note: z.string().max(400).optional() }), b);
  return setBlock(id, step, block, rest);
});

/** Says "changed" each time a conversation (or a script) changes the project, for its open pages. */
app.get(
  "/api/projects/:id/changes",
  h((req, res) => {
    getProject(param(req, "id"));
    watchChanges(param(req, "id"), res);
  }),
);

// ------------------------------------------------------------------ git, results, sessions

app.get(
  "/api/projects/:id/git",
  h(async (req, res) => {
    const d = getProject(param(req, "id"));
    res.json(await Promise.all(d.project.folders.map(repoState)));
  }),
);

app.post(
  "/api/projects/:id/git/fetch",
  h(async (req, res) => {
    const d = getProject(param(req, "id"));
    const errors = (await Promise.all(d.project.folders.map(async (f) => ({ folder: f, error: await fetchRepo(f) })))).filter((e) => e.error);
    res.json({ errors, repos: await Promise.all(d.project.folders.map(repoState)) });
  }),
);

app.get("/api/projects/:id/results", h((req, res) => res.json(newestResults(getProject(param(req, "id")).project))));

app.get(
  "/api/projects/:id/sessions",
  h((req, res) => {
    const d = getProject(param(req, "id"));
    res.json(d.project.sessions ? projectSessions(d.project.folders) : []);
  }),
);

/** Opens one of the project's files in its app, or shows it in its folder. */
app.post(
  "/api/projects/:id/open",
  h((req, res) => {
    const b = body(z.object({ path: z.string().min(1), reveal: z.boolean().optional() }), req.body);
    const d = getProject(param(req, "id"));
    const full = resolveIn(d.project, b.path);
    if (!inProject(d.project, full)) throw new BadRequestError("Only the project's own files can be opened.");
    if (!fs.existsSync(full)) throw new BadRequestError(`${b.path} isn't there.`);
    (b.reveal ? revealPath : openPath)(full);
    res.json({ ok: true });
  }),
);

/** Which environment variables are set (never their values), for the RunPod source's settings. */
app.get(
  "/api/env/:name",
  h((req, res) => {
    const name = param(req, "name");
    if (!/^[A-Z0-9_]+$/i.test(name)) throw new BadRequestError("Not a variable name.");
    res.json({ set: !!process.env[name] });
  }),
);

/** What a job on a watched machine uses to say how far it is: conversations copy it there. */
app.get("/api/flame_progress.py", h((_req, res) => text(res, fs.readFileSync(path.join(ROOT, "pod", "flame_progress.py"), "utf8").replace(/\r\n/g, "\n"))));

// Machines are looked at with no page open too: a job may end, and its pod stop itself, overnight.
let looking = false;
setInterval(() => {
  if (looking) return;
  looking = true;
  const watching = listProjects().filter((d) => !d.project.archivedAt && d.project.sources.some((s) => s.kind === "ssh"));
  void Promise.allSettled(watching.map((d) => projectRuns(d))).finally(() => (looking = false));
}, 60_000).unref();
// Between those looks, they say themselves when a job starts, moves on or ends.
setInterval(followMachines, 5_000).unref();

app.use("/api", (req, res) => void res.status(404).json({ error: `No route ${req.method} ${req.originalUrl}.` }));

startApp(app, { port: PORT, clientDir: path.join(ROOT, "dist", "client"), name: "Flame" });
