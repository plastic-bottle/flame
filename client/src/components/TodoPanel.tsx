// The to-do list: what's added here (soonest due first), then the open checkboxes of the project's
// markdown files, which tick off in the file itself.
import { useState } from "react";
import type { FileTasks, Todo } from "../../../shared/types.ts";
import type { TodoFields } from "../api.ts";
import { dayLabel, isPast, STEP_STATE_LABEL } from "../lib/format.ts";
import { Chevron, Icon } from "./Icon.tsx";
import { CodeText, Dialog, Panel } from "./ui.tsx";

interface Props {
  todos: Todo[];
  files: FileTasks[];
  onAdd: (title: string) => Promise<void>;
  onChange: (id: string, t: TodoFields) => void;
  onDelete: (id: string) => void;
  onToggleFileTask: (file: string, line: number, text: string, done: boolean) => void;
  onOpenFile: (file: string) => void;
}

const byDue = (a: Todo, b: Todo) => (a.due ?? "9999") .localeCompare(b.due ?? "9999") || a.createdAt - b.createdAt;

export function TodoPanel(props: Props) {
  const [showDone, setShowDone] = useState(false);
  const [editing, setEditing] = useState<Todo | null>(null);
  const [title, setTitle] = useState("");
  const open = props.todos.filter((t) => !t.done).sort(byDue);
  const done = props.todos.filter((t) => t.done).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0));
  const fileOpen = props.files.map((f) => ({ file: f, tasks: f.sections.flatMap((s) => s.tasks.map((t) => ({ ...t, section: s.title }))).filter((t) => t.state !== "done" && t.state !== "dropped") }));
  const count = open.length + fileOpen.reduce((n, f) => n + f.tasks.length, 0);

  return (
    <Panel title="To-do" className="todo-panel" count={count || undefined}>
      <form
        className="todo-add"
        onSubmit={(e) => {
          e.preventDefault();
          const t = title.trim();
          if (!t) return;
          setTitle("");
          void props.onAdd(t);
        }}
      >
        <Icon name="plus" size={13} />
        <input className="todo-add-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Add a to-do" aria-label="Add a to-do" />
      </form>
      {open.map((t) => (
        <TodoRow key={t.id} todo={t} onToggle={() => props.onChange(t.id, { done: true })} onEdit={() => setEditing(t)} onDelete={() => props.onDelete(t.id)} />
      ))}
      {fileOpen.map(
        ({ file, tasks }) =>
          (tasks.length > 0 || file.error) && (
            <div className="group" key={file.file}>
              <div className="group-head static">
                <button className="file-tag" onClick={() => props.onOpenFile(file.file)} title={`Open ${file.file}`}>
                  {file.file}
                </button>
                {file.error && <span className="error-text small">{file.error}</span>}
              </div>
              {tasks.map((t) => (
                <div key={t.line} className="todo-row" style={{ paddingLeft: 12 + t.depth * 18 }}>
                  <input
                    type="checkbox"
                    className="todo-check"
                    checked={false}
                    onChange={() => props.onToggleFileTask(file.file, t.line, t.text, true)}
                    aria-label={`Done: ${t.text}`}
                  />
                  <span className="todo-title" title={t.section ? `${t.section} · line ${t.line}` : `Line ${t.line}`}>
                    <CodeText text={t.text} />
                  </span>
                  {t.state !== "planned" && <span className={`chip ${t.state === "blocked" ? "sev-gap" : "running"}`}>{STEP_STATE_LABEL[t.state]}</span>}
                </div>
              ))}
            </div>
          ),
      )}
      {count === 0 && done.length === 0 && <div className="panel-empty">Nothing to do.</div>}
      {done.length > 0 && (
        <div className="group">
          <button className="group-head" onClick={() => setShowDone(!showDone)} aria-expanded={showDone}>
            <Chevron open={showDone} />
            Done <span className="group-count">{done.length}</span>
          </button>
          {showDone &&
            done.map((t) => <TodoRow key={t.id} todo={t} onToggle={() => props.onChange(t.id, { done: false })} onEdit={() => setEditing(t)} onDelete={() => props.onDelete(t.id)} />)}
        </div>
      )}
      {editing && (
        <TodoDialog
          todo={editing}
          onClose={() => setEditing(null)}
          onSave={(f) => {
            props.onChange(editing.id, f);
            setEditing(null);
          }}
          onDelete={() => {
            props.onDelete(editing.id);
            setEditing(null);
          }}
        />
      )}
    </Panel>
  );
}

function TodoRow({ todo: t, onToggle, onEdit, onDelete }: { todo: Todo; onToggle: () => void; onEdit: () => void; onDelete: () => void }) {
  const late = !t.done && !!t.due && isPast(t.due);
  return (
    <div className={`todo-row ${t.done ? "done" : ""}`} onDoubleClick={onEdit}>
      <input type="checkbox" className="todo-check" checked={t.done} onChange={onToggle} aria-label={`Done: ${t.title}`} />
      <span className="todo-title" title={t.note || t.title}>
        <CodeText text={t.title} />
      </span>
      {t.owner && <span className="owner">{t.owner}</span>}
      {t.due && <span className={`todo-due ${late ? "late" : ""}`}>{dayLabel(t.due)}</span>}
      <span className="row-actions">
        <button className="file-action" title="Change" aria-label="Change" onClick={onEdit}>
          <Icon name="pencil" size={13} />
        </button>
        <button className="file-action" title="Delete" aria-label="Delete" onClick={onDelete}>
          <Icon name="trash" size={13} />
        </button>
      </span>
    </div>
  );
}

function TodoDialog(props: { todo: Todo; onClose: () => void; onSave: (t: TodoFields) => void; onDelete: () => void }) {
  const [title, setTitle] = useState(props.todo.title);
  const [owner, setOwner] = useState(props.todo.owner ?? "");
  const [due, setDue] = useState(props.todo.due ?? "");
  const [note, setNote] = useState(props.todo.note ?? "");
  const save = () => title.trim() && props.onSave({ title: title.trim(), owner: owner.trim(), due: due || null, note });
  return (
    <Dialog
      title="To-do"
      onClose={props.onClose}
      actions={
        <>
          <button className="btn ghost danger-text" onClick={props.onDelete}>
            Delete
          </button>
          <span className="spacer" />
          <button className="btn" onClick={props.onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!title.trim()} onClick={save}>
            Save
          </button>
        </>
      }
    >
      <label className="field">
        <span>To-do</span>
        <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} />
      </label>
      <div className="row">
        <label className="field">
          <span>Who</span>
          <input value={owner} onChange={(e) => setOwner(e.target.value)} />
        </label>
        <label className="field">
          <span>Due</span>
          <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        </label>
      </div>
      <label className="field">
        <span>Note</span>
        <textarea className="textarea" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
    </Dialog>
  );
}
