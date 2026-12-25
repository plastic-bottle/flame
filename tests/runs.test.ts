// How the ETAs set for watched runs are shown and when they're dropped.
import assert from "node:assert/strict";
import test from "node:test";
import type { Run, RunState, SourceStatus } from "../shared/types.ts";
import { applyEtas } from "../server/runs/index.ts";

const run = (key: string, state: RunState, eta?: number): Run => ({ key, source: key.split(":")[0], where: "", name: key, state, ...(eta ? { eta } : {}) });
const source = (id: string, ok: boolean): SourceStatus => ({ id, kind: "runpod", label: id, ok, checkedAt: 0, count: 0 });

test("a watched run's ETA shows while it goes on, and is dropped once it ends or is gone from a source that answered", () => {
  const runs = [run("pods:a", "running"), run("pods:b", "stopped"), run("ssh:host", "unreachable"), run("pods:c", "running", 5)];
  const etas = { "pods:a": 100, "pods:b": 200, "ssh:host": 300, "pods:gone": 400, "down:x": 500, "removed:y": 600 };
  const { shown, ended } = applyEtas(runs, [source("pods", true), source("ssh", true), source("down", false)], etas, new Set(["pods", "ssh", "down"]));

  assert.deepEqual(
    shown.map((r) => [r.key, r.eta]),
    [
      ["pods:a", 100], // running
      ["pods:b", undefined], // ended: not shown
      ["ssh:host", 300], // doesn't answer, may still be going
      ["pods:c", 5], // the source's own ETA, none set
    ],
  );
  // Ended, gone from a source that answered, or from a source no longer in the settings; a failed source keeps its ETAs.
  assert.deepEqual(ended.sort(), ["pods:b", "pods:gone", "removed:y"]);
  assert.equal(runs[0].eta, undefined, "the cached run itself is left alone");
});
