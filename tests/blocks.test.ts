// The markdown a roadmap step's detail and results are written in.
import assert from "node:assert/strict";
import test from "node:test";
import { parseBlocks } from "../shared/blocks.ts";

test("step text: paragraphs, lists and tables, with ragged rows squared and a lone | left as text", () => {
  const source = "No change.\r\n- small\n- large\n\n- apart\n| | tuned | base |\n|---|:-:|---|\n| Accuracy | 71.3% |\n| a | b | c | d |\nAfter\nx | y";
  assert.deepEqual(parseBlocks(source), [
    { kind: "text", text: "No change." },
    { kind: "list", items: ["small", "large"] },
    { kind: "list", items: ["apart"] },
    { kind: "table", head: ["", "tuned", "base"], rows: [["Accuracy", "71.3%", ""], ["a", "b", "c"]] },
    { kind: "text", text: "After" },
    { kind: "text", text: "x | y" },
  ]);
});
