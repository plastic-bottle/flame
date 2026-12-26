// An experiment's flow: which blocks are ready, how an agent names one, and what's refused.
import assert from "node:assert/strict";
import test from "node:test";
import { findBlocks, flowText, placeBlocks, type Flow } from "../shared/flow.ts";
import { FlowField } from "../server/actions.ts";

const flow: Flow = [
  { name: "Generate", state: "done" },
  {
    streams: [
      { name: "small", flow: [{ name: "Train", state: "done" }, { name: "Evaluate" }] },
      { name: "large", flow: [{ streams: [{ name: "tuned", flow: [{ name: "Judge", state: "running" }] }, { name: "base", flow: [{ name: "Judge", state: "done" }] }] }, { name: "Train" }] },
    ],
  },
  { name: "Report" },
];

test("a block is ready once everything before it is done, a split counts as done when all its streams are", () => {
  assert.equal(flowText(flow), "Generate [done] → (small: Train [done] → Evaluate [ready]; large: (tuned: Judge [running]; base: Judge [done]) → Train [waiting]) → Report [waiting]");
  const set = (which: string, state?: "done" | "running" | "blocked") => (findBlocks(flow, which)[0].block.state = state);
  set("tuned/judge", "done");
  assert.equal(findBlocks(flow, "large / Train")[0].view, "ready");
  set("Evaluate", "done");
  set("large/train", "blocked");
  assert.deepEqual(
    placeBlocks(flow).filter((b) => b.view !== "done").map((b) => [b.path, b.view]),
    [["large / Train", "blocked"], ["Report", "waiting"]],
  );
  set("large/train", "done");
  assert.equal(findBlocks(flow, "report")[0].view, "ready");
});

test("a block's name alone is enough only when one block has it", () => {
  assert.deepEqual(findBlocks(flow, "Train").map((b) => b.path), ["small / Train", "large / Train"]);
  assert.deepEqual(findBlocks(flow, "EVALUATE").map((b) => b.path), ["small / Evaluate"]);
  assert.deepEqual(findBlocks(flow, "Publish"), []);
  // A whole path wins over a longer one that ends the same way.
  assert.equal(findBlocks([{ name: "Train" }, { streams: [{ name: "a", flow: [{ name: "Train" }] }, { name: "b", flow: [{ name: "x" }] }] }], "train").length, 1);
});

test("a flow an agent sends: nested ones pass, mistakes are refused where they are", () => {
  assert.ok(FlowField.safeParse(flow).success);
  const bad: [unknown, string][] = [
    [[{ name: "Train", state: "ready" }], "0.state"],
    [[{ streams: [{ name: "a", flow: [{ name: "x", colour: "red" }] }, { name: "b", flow: [{ name: "x" }] }] }], "0.streams.0.flow.0"],
    [[{ name: "Train", streams: [{ name: "a", flow: [{ name: "x" }] }, { name: "b", flow: [{ name: "x" }] }] }], "0"],
    [[{ streams: [{ name: "only", flow: [{ name: "x" }] }] }], "0.streams"],
    [[{ name: "Train" }, { name: "train " }], ""],
  ];
  for (const [value, where] of bad) assert.equal(FlowField.safeParse(value).error?.issues[0].path.join("."), where, JSON.stringify(value));
});
