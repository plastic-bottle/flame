// Changes to a project that both the API (the page, agents elsewhere) and the project's own agent make:
// reporting a run, adding or ticking off a to-do, setting a roadmap step.
import { z } from "zod";
import { BadRequestError } from "../core/server/http.ts";
import { NOW_MAX, RUN_STATES, STEP_STATES, type ManualRun, type RunSource, type Step, type Todo } from "../shared/types.ts";
import { BLOCK_STATES, findBlocks, placeBlocks, repeatedPaths, type BlockState, type FlowBlock, type FlowSplit } from "../shared/flow.ts";
import { toProgress, toTime } from "./runs/command.ts";
import { parseAddress } from "./runs/ssh.ts";
import { newId, updateProject } from "./store.ts";

const Time = z.union([z.number(), z.string()]).nullable().optional();
export const RunFields = z.object({
  name: z.string().trim().min(1).describe("The run's name; reporting the same name again updates it."),
  where: z.string().trim().optional().describe('Where it runs ("2× B300 pod", "Modal", "laptop").'),
  state: z.string().trim().optional().describe(`One of ${RUN_STATES.join(", ")}.`),
  status: z.string().trim().optional().describe("Another name for state."),
  detail: z.string().optional().describe('What it is doing now ("generating owl answers", "step 1200/3000").'),
  progress: z.union([z.number(), z.string()]).nullable().optional().describe('From 0 to 1, or "42%".'),
  startedAt: Time.describe("When it started: an ISO date or epoch seconds."),
  eta: Time.describe("When it should finish: an ISO date (with its time zone) or epoch seconds."),
  url: z.string().trim().optional().describe("A link to its logs or dashboard."),
});
export type RunInput = z.infer<typeof RunFields>;

function applyRun(r: ManualRun, b: Partial<RunInput>) {
  const state = b.state ?? b.status;
  if (b.name !== undefined) r.name = b.name;
  if (b.where !== undefined) r.where = b.where || undefined;
  if (state !== undefined) {
    if (!(RUN_STATES as readonly string[]).includes(state)) throw new BadRequestError(`state: one of ${RUN_STATES.join(", ")}`);
    r.state = state as ManualRun["state"];
  }
  if (b.detail !== undefined) r.detail = b.detail || undefined;
  if (b.progress !== undefined) {
    r.progress = b.progress === null ? undefined : toProgress(b.progress);
    delete r.count; // it counted what the job last said
  }
  if (b.startedAt !== undefined) r.startedAt = b.startedAt === null ? undefined : toTime(b.startedAt);
  if (b.eta !== undefined) r.eta = b.eta === null ? undefined : toTime(b.eta);
  if (b.url !== undefined) r.url = b.url || undefined;
  r.updatedAt = Date.now();
}

/** Adds a run, or updates the one with the same name (however its name is written this time). */
export function upsertRun(projectId: string, b: RunInput): ManualRun {
  return updateProject(projectId, (d) => {
    const found = d.runs.find((x) => x.name.toLowerCase() === b.name.toLowerCase());
    if (found) {
      applyRun(found, { ...b, name: undefined });
      return found;
    }
    const r: ManualRun = { id: newId(), name: b.name, state: "running", createdAt: Date.now(), updatedAt: Date.now(), startedAt: Date.now() };
    applyRun(r, b);
    d.runs.push(r);
    return r;
  }).result;
}

export function changeRun(projectId: string, runId: string, b: Partial<RunInput>): ManualRun {
  return updateProject(projectId, (d) => {
    const r = d.runs.find((x) => x.id === runId);
    if (!r) throw new BadRequestError("That run is gone.");
    applyRun(r, b);
    return r;
  }).result;
}

/** Watches a machine over SSH. One label is one machine: given again, its address is replaced (a new pod has a new one). */
export function watchMachine(projectId: string, address: string, label: string): RunSource {
  if (!parseAddress(address)) throw new BadRequestError(`${address} isn't an address: give host:port, or user@host -p port.`);
  return updateProject(projectId, (d) => {
    const ssh = d.project.sources.filter((s) => s.kind === "ssh");
    const found = ssh.find((s) => s.label?.toLowerCase() === label.toLowerCase()) ?? ssh.find((s) => s.address === address);
    if (found) return Object.assign(found, { address, label, user: undefined });
    const s: RunSource = { id: newId(), kind: "ssh", address, label };
    d.project.sources.push(s);
    return s;
  }).result;
}

/** Stops watching a machine, by its label or address. The runs its jobs reported stay. */
export function unwatchMachine(projectId: string, which: string): string {
  return updateProject(projectId, (d) => {
    const want = which.toLowerCase();
    const s = d.project.sources.find((x) => x.kind === "ssh" && (x.label?.toLowerCase() === want || x.address.toLowerCase() === want));
    if (!s || s.kind !== "ssh") throw new BadRequestError(`No machine ${which} is watched.`);
    d.project.sources = d.project.sources.filter((x) => x !== s);
    for (const k of Object.keys(d.progressSeen)) if (k.startsWith(`${s.id}:`)) delete d.progressSeen[k];
    return s.label || s.address;
  }).result;
}

/** Sets when a run Flame watches should finish, by its key; null clears it. */
export function setWatchedEta(projectId: string, key: string, eta: number | null) {
  if (!key.includes(":") || key.startsWith("manual:")) throw new BadRequestError(`${key} isn't a watched run.`);
  updateProject(projectId, (d) => {
    if (eta === null) delete d.etas[key];
    else d.etas[key] = eta;
  });
}

export const TodoFields = z.object({
  title: z.string().trim().min(1),
  due: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional()
    .describe("A day, 2026-12-14."),
  owner: z.string().trim().optional().describe('Who\'s on it ("me", a teammate\'s name, "agent").'),
  note: z.string().optional(),
});
export type TodoInput = z.infer<typeof TodoFields>;

export function addTodo(projectId: string, b: TodoInput): Todo {
  return updateProject(projectId, (d) => {
    const t: Todo = { id: newId(), title: b.title, done: false, createdAt: Date.now(), ...(b.due ? { due: b.due } : {}), ...(b.owner ? { owner: b.owner } : {}), ...(b.note ? { note: b.note } : {}) };
    d.todos.push(t);
    return t;
  }).result;
}

/** Changes a to-do, found by its id or its exact title. */
export function changeTodo(projectId: string, which: string, b: Partial<TodoInput> & { done?: boolean }): Todo {
  return updateProject(projectId, (d) => {
    const t = d.todos.find((x) => x.id === which) ?? d.todos.find((x) => x.title.toLowerCase() === which.toLowerCase());
    if (!t) throw new BadRequestError(`No to-do ${which}.`);
    if (b.title !== undefined) t.title = b.title;
    if (b.due !== undefined) t.due = b.due;
    if (b.owner !== undefined) t.owner = b.owner || undefined;
    if (b.note !== undefined) t.note = b.note || undefined;
    if (b.done !== undefined && b.done !== t.done) {
      t.done = b.done;
      t.doneAt = b.done ? Date.now() : undefined;
    }
    return t;
  }).result;
}

/** One piece of a flow: a block ({name, state, note}) or a split ({streams}). One schema for both, so a mistake is named where it is. */
const FlowItem: z.ZodType<FlowBlock | FlowSplit> = z
  .strictObject({
    name: z.string().trim().min(1).max(40).optional(),
    state: z.enum(BLOCK_STATES, `one of ${BLOCK_STATES.join(", ")}, or left out (Flame works out which blocks are ready)`).optional(),
    note: z.string().trim().max(400).optional(),
    get streams() {
      return z
        .array(z.strictObject({ name: z.string().trim().min(1).max(40), flow: z.array(FlowItem).min(1) }))
        .min(2)
        .optional();
    },
  })
  .refine((x) => !!x.name !== !!x.streams && !(x.streams && (x.state || x.note)), "a block ({name, state, note}) or a split ({streams: [{name, flow}, …]})") as unknown as z.ZodType<FlowBlock | FlowSplit>;

export const FlowField = z.array(FlowItem).superRefine((flow, ctx) => {
  const twice = repeatedPaths(flow);
  if (twice.length) ctx.addIssue({ code: "custom", message: `two blocks are called ${twice[0]}: give each its own name` });
  if (placeBlocks(flow).length > 60) ctx.addIssue({ code: "custom", message: "at most 60 blocks" });
});

export const StepFields = z.object({
  flow: FlowField.nullable().optional(),
  state: z.enum(STEP_STATES).optional(),
  now: z.string().trim().max(NOW_MAX, `at most ${NOW_MAX} characters: put the rest in note (detail) or results`).optional(),
  note: z.string().optional(),
  results: z.string().optional(),
  report: z.string().optional(),
  title: z.string().trim().min(1).optional(),
});

/**
 * Sets a roadmap step, found by its id or its exact name. With `stage`, a step that isn't there is added
 * at the end of that stage (made if it isn't there either).
 */
export function setStep(projectId: string, which: string, b: z.infer<typeof StepFields>, stage?: string): Step {
  return updateProject(projectId, (d) => {
    const want = which.toLowerCase();
    let step = d.roadmap.flatMap((s) => s.steps).find((x) => x.id === which || x.title.toLowerCase() === want);
    if (!step) {
      if (!stage) throw new BadRequestError(`No step ${which} in the roadmap.`);
      let s = d.roadmap.find((x) => x.title.toLowerCase() === stage.toLowerCase());
      if (!s) {
        s = { id: newId(), title: stage, steps: [] };
        d.roadmap.push(s);
      }
      step = { id: newId(), title: which, state: "planned" };
      s.steps.push(step);
    }
    if (b.state) step.state = b.state;
    if (b.title) step.title = b.title;
    for (const k of ["now", "note", "results", "report"] as const) if (b[k] !== undefined) step[k] = b[k].trim() || undefined;
    if (b.flow !== undefined) step.flow = b.flow?.length ? b.flow : undefined;
    return step;
  }).result;
}

/** Sets one block of a step's flow; says what it did and what's going on now. */
export function setBlock(projectId: string, which: string, blockName: string, b: { state?: BlockState | null; note?: string }): string {
  return updateProject(projectId, (d) => {
    const want = which.toLowerCase();
    const step = d.roadmap.flatMap((s) => s.steps).find((x) => x.id === which || x.title.toLowerCase() === want);
    if (!step) throw new BadRequestError(`No step ${which} in the roadmap.`);
    if (!step.flow) throw new BadRequestError(`${step.title} has no flow yet: give it one with set_step.`);
    const found = findBlocks(step.flow, blockName);
    if (found.length !== 1) {
      const options = (found.length ? found : placeBlocks(step.flow)).map((x) => x.path).join(", ");
      throw new BadRequestError(found.length ? `${blockName} could be any of: ${options}.` : `No block ${blockName}. The blocks are: ${options}.`);
    }
    const { block, path } = found[0];
    if (b.state !== undefined) block.state = b.state ?? undefined;
    if (b.note !== undefined) block.note = b.note.trim() || undefined;
    const after = placeBlocks(step.flow);
    const now = (["running", "blocked", "ready"] as const).flatMap((v) => {
      const at = after.filter((x) => x.view === v).map((x) => x.path);
      return at.length ? [`${v}: ${at.join(", ")}`] : [];
    });
    return `${path}: ${after.find((x) => x.path === path)!.view}. Now ${now.join("; ") || "all done"}.`;
  }).result;
}
