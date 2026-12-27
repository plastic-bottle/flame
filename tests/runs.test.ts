// How the ETAs set for watched runs are shown and when they're dropped, and how the progress files on a
// watched machine become the project's runs.
import assert from "node:assert/strict";
import test from "node:test";
import type { ManualRun, ProjectData, Run, RunState, SourceStatus } from "../shared/types.ts";
import { takeAnswers } from "../server/runs/follow.ts";
import { applyEtas } from "../server/runs/index.ts";
import { applyProgress, parseProgressFiles } from "../server/runs/progress.ts";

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

const NOW = 1_800_000_000_000;
const CLOCK = 5_000; // the machine's own clock, nothing like this one's
/** What the probe prints for files of [age in seconds, process alive, JSON]. */
const files = (...list: [number, "1" | "0" | "-", unknown][]) => parseProgressFiles([`${CLOCK}\n`, ...list.map(([age, up, j]) => `@file ${CLOCK - age} ${up}\n${typeof j === "string" ? j : JSON.stringify(j)}\n`)].join(""), NOW);

test("progress files: counts, times by this computer's clock, and anything that isn't one left out", () => {
  const got = files([60, "1", { name: "gen", done: 213, total: 20000, unit: "answers", eta: 1_800_003_600 }], [5, "0", { name: "eval", state: "done", progress: "50%" }], [5, "-", { name: "count", done: 1200 }], [1, "1", '{"name": "cut sho'], [1, "1", { done: 3 }]);
  assert.deepEqual(
    got.map((f) => [f.name, f.state, f.progress, f.count, f.at - NOW, f.dead]),
    [
      ["gen", "running", 213 / 20000, "213 / 20,000 answers", -60_000, false],
      ["eval", "done", 0.5, undefined, -5_000, true],
      ["count", "running", undefined, "1,200", -5_000, false],
    ],
  );
  assert.equal(got[0].eta, 1_800_003_600_000);
  assert.deepEqual(parseProgressFiles(""), []);
});

test("a job's file updates the run of its name each time it's written, and what's said or deleted after it stands", () => {
  const reported: ManualRun = { id: "r1", name: "Gen", state: "running", detail: "On GPU 1", progress: 0, createdAt: 0, updatedAt: NOW - 600_000 };
  const d = { runs: [reported], progressSeen: {} } as unknown as ProjectData;
  const look = (...list: Parameters<typeof files>) => applyProgress(d, "pod", "B300", files(...list));
  const gen = (done: number, state = "running") => ({ name: "gen", state, done, total: 100 });

  assert.equal(look([60, "1", gen(40)]), true);
  assert.deepEqual([d.runs.length, reported.progress, reported.detail, reported.updatedAt], [1, 0.4, "On GPU 1", NOW - 60_000]);
  assert.equal(look([60, "1", gen(40)]), false, "the same file again says nothing new");

  // Someone corrects it; the job's next write counts again.
  Object.assign(reported, { state: "paused", updatedAt: NOW });
  assert.equal(look([60, "1", gen(40)]), false);
  assert.equal(reported.state, "paused");
  look([1, "1", gen(50)]);
  assert.deepEqual([reported.state, reported.progress], ["running", 0.5]);

  // Deleted here while its file is still there: it stays deleted until the job says more.
  d.runs = [];
  assert.equal(look([1, "1", gen(50)]), false);
  assert.equal(look([1, "1", gen(60)]), true);
  assert.deepEqual(d.runs.map((r) => [r.name, r.where, r.progress]), [["gen", "B300", 0.6]]);
});

test("an answer that arrives late with an older file doesn't bring back a job that ended", () => {
  const d = { runs: [], progressSeen: {} } as unknown as ProjectData;
  const early = files([9, "1", { name: "gen", done: 90, total: 100 }]);
  const end = files([1.5, "0", { name: "gen", state: "done", done: 100, total: 100 }]);
  applyProgress(d, "pod", "B300", early);
  assert.equal(applyProgress(d, "pod", "B300", end), true);
  assert.equal(applyProgress(d, "pod", "B300", early), false);
  assert.deepEqual(d.runs.map((r) => [r.state, r.progress]), [["done", 1]]);
  assert.equal(applyProgress(d, "pod", "B300", files([0.5, "1", { name: "gen", done: 0, total: 100 }])), true, "but the job may start again");
  assert.equal(d.runs[0].state, "running");
});

test("answers over an open connection are read whole, however they arrive", () => {
  const one = `5000\n@file 4990.123 1\n{"name": "gen", "done": 1}\n@end\n`;
  let buffer = "";
  const got: string[] = [];
  for (const chunk of `${one}${one.replace('"done": 1', '"done": 2')}5015\n@fi`.match(/[\s\S]{1,7}/g)!) {
    const { answers, rest } = takeAnswers(buffer + chunk);
    buffer = rest;
    got.push(...answers);
  }
  assert.deepEqual(got.map((a) => parseProgressFiles(a).map((f) => f.count)), [["1"], ["2"]]);
  assert.equal(buffer, "5015\n@fi");
});

test("a job that died is marked failed after a while, unless someone has said otherwise; leftovers make no runs", () => {
  const d = { runs: [], progressSeen: {} } as unknown as ProjectData;
  const gen = { name: "gen", done: 60, total: 100 };
  applyProgress(d, "pod", "B300", files([30, "0", gen]));
  assert.equal(d.runs[0].state, "running", "another process may be taking over");
  const later = (age: number) => parseProgressFiles(`${CLOCK + age}\n@file ${CLOCK - 30} 0\n${JSON.stringify(gen)}\n`, NOW + age * 1000);
  assert.equal(applyProgress(d, "pod", "B300", later(100)), false);
  assert.equal(applyProgress(d, "pod", "B300", later(200)), true);
  assert.equal(d.runs[0].state, "failed");
  Object.assign(d.runs[0], { state: "running", updatedAt: NOW + 210_000 });
  assert.equal(applyProgress(d, "pod", "B300", later(220)), false, "someone knows better");

  const fresh = { runs: [{ id: "r", name: "old", state: "done", createdAt: 0, updatedAt: NOW - 1000 }], progressSeen: {} } as unknown as ProjectData;
  applyProgress(fresh, "pod", "B300", files([90, "0", { name: "old", done: 1, total: 2 }], [2 * 86_400, "0", { name: "last week", state: "done" }]));
  assert.deepEqual(fresh.runs.map((r) => [r.name, r.state]), [["old", "done"]]);
});
