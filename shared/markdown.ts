// Reading checkboxes out of a markdown file, for the to-do list and the roadmap: each heading starts a
// section, and each list item with a checkbox is a task under it. Checkboxes in code blocks are left out.
import type { FileSection, FileTask, StepState } from "./types.ts";

/** What the character between the brackets means, as in Obsidian and most task-list conventions. */
export function markState(mark: string): StepState {
  switch (mark) {
    case "x":
    case "X":
      return "done";
    case "/":
    case "~":
      return "running";
    case "-":
      return "dropped";
    case "!":
      return "blocked";
    case ">":
      return "next";
    default:
      return "planned";
  }
}

const HEADING = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const TASK = /^(\s*)(?:[-*+]|\d+[.)])\s+\[(.)\]\s+(.*)$/;
const FENCE = /^ {0,3}(```|~~~)/;
const STRUCK = /^~~(.+)~~$/;

/** Markdown inline syntax a task's title doesn't need: links keep their text, emphasis its words. */
export function plainText(s: string): string {
  return s
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(^|[^*\w])[*_]([^*_]+)[*_](?=[^*\w]|$)/g, "$1$2")
    .trim();
}

export function parseTasks(source: string): FileSection[] {
  const sections: FileSection[] = [];
  let current: FileSection = { title: "", line: 0, tasks: [] };
  let fence: string | null = null;
  // Indentation of the list items above, for nesting.
  const indents: number[] = [];
  const lines = source.split(/\r?\n/);
  lines.forEach((text, i) => {
    const f = FENCE.exec(text);
    if (f) {
      if (fence === null) fence = f[1];
      else if (f[1] === fence) fence = null;
      return;
    }
    if (fence !== null) return;
    const h = HEADING.exec(text);
    if (h) {
      if (current.tasks.length || current.title) sections.push(current);
      current = { title: plainText(h[2]), line: i + 1, tasks: [] };
      indents.length = 0;
      return;
    }
    const t = TASK.exec(text);
    if (!t) return;
    const indent = t[1].replace(/\t/g, "    ").length;
    while (indents.length && indents[indents.length - 1] >= indent) indents.pop();
    const depth = indents.length;
    indents.push(indent);
    let title = t[3].trim();
    let state = markState(t[2]);
    const struck = STRUCK.exec(title);
    if (struck) {
      title = struck[1];
      if (state !== "done") state = "dropped";
    }
    const task: FileTask = { line: i + 1, depth, mark: t[2], state, text: plainText(title) };
    current.tasks.push(task);
  });
  if (current.tasks.length) sections.push(current);
  return sections.filter((s) => s.tasks.length > 0);
}

/**
 * The file with the checkbox on `line` ticked or unticked, or null when that line no longer holds the
 * task it held when it was read (the file changed since): then nothing should be written.
 */
export function setTaskDone(source: string, line: number, text: string, done: boolean): string | null {
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const lines = source.split(/\r?\n/);
  const at = line - 1;
  if (at < 0 || at >= lines.length) return null;
  const t = TASK.exec(lines[at]);
  if (!t) return null;
  const title = t[3].trim();
  if (plainText(STRUCK.exec(title)?.[1] ?? title) !== text) return null;
  lines[at] = lines[at].replace(/\[(.)\]/, done ? "[x]" : "[ ]");
  return lines.join(eol);
}
