// An experiment's flow, drawn in its details: blocks one after another, and splits into named streams
// that go side by side and join again. Only what's done, running or blocked is stored; which blocks
// are ready (everything before them is done) or still waiting follows from that.

export const BLOCK_STATES = ["done", "running", "blocked"] as const;
export type BlockState = (typeof BLOCK_STATES)[number];
/** With the states worked out from the blocks before. */
export type BlockView = BlockState | "ready" | "waiting";

export interface FlowBlock {
  name: string;
  state?: BlockState;
  /** What's happening in it, or what came of it: shown under the picture. */
  note?: string;
}
export interface FlowStream {
  name: string;
  flow: Flow;
}
export interface FlowSplit {
  streams: FlowStream[];
}
export type Flow = (FlowBlock | FlowSplit)[];

export const isSplit = (x: FlowBlock | FlowSplit): x is FlowSplit => "streams" in x;

export const isDone = (x: FlowBlock | FlowSplit): boolean => (isSplit(x) ? x.streams.every((s) => s.flow.every(isDone)) : x.state === "done");

export interface PlacedBlock {
  block: FlowBlock;
  /** Its streams and name, as an agent names it: "large / Train". */
  path: string;
  view: BlockView;
}

/** Every block in order, with its path and its state, ready and waiting included. */
export function placeBlocks(flow: Flow, within: string[] = [], startable = true): PlacedBlock[] {
  const out: PlacedBlock[] = [];
  for (const x of flow) {
    if (isSplit(x)) for (const s of x.streams) out.push(...placeBlocks(s.flow, [...within, s.name], startable));
    else out.push({ block: x, path: [...within, x.name].join(" / "), view: x.state ?? (startable ? "ready" : "waiting") });
    startable &&= isDone(x);
  }
  return out;
}

const norm = (path: string) =>
  path
    .split("/")
    .map((p) => p.trim().toLowerCase())
    .join("/");

/** The blocks `which` can mean: the one with that whole path, or else those whose path ends with it. */
export function findBlocks(flow: Flow, which: string): PlacedBlock[] {
  const all = placeBlocks(flow);
  const want = norm(which);
  const exact = all.filter((b) => norm(b.path) === want);
  return exact.length ? exact : all.filter((b) => norm(b.path).endsWith(`/${want}`));
}

/** The paths used by more than one block: an agent couldn't say which it means. */
export function repeatedPaths(flow: Flow): string[] {
  const seen = new Set<string>();
  return placeBlocks(flow)
    .map((b) => b.path)
    .filter((p) => seen.size === seen.add(norm(p)).size);
}

/** The flow in a line of text: "Judge [done] → (small: Train [ready]; large: Train [ready])". */
export function flowText(flow: Flow): string {
  const views = new Map(placeBlocks(flow).map((b) => [b.block, b.view]));
  const line = (f: Flow): string => f.map((x) => (isSplit(x) ? `(${x.streams.map((s) => `${s.name}: ${line(s.flow)}`).join("; ")})` : `${x.name} [${views.get(x)}]`)).join(" → ");
  return line(flow);
}
