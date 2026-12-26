// The roadmap: stages, each a line of steps from planned to done. Stages kept here can be changed in
// place; stages read from the project's markdown files are shown as the files have them.
import { useState } from "react";
import type { FileTasks, Stage, Step, StepState } from "../../../shared/types.ts";
import { NOW_MAX, STEP_STATES } from "../../../shared/types.ts";
import { STEP_STATE_LABEL } from "../lib/format.ts";
import { Chevron, Icon } from "./Icon.tsx";
import { BlockText, CodeText, Dialog, ExternalLink, MenuButton, Panel, type MenuEntry } from "./ui.tsx";

interface Props {
  stages: Stage[];
  files: FileTasks[];
  onSave: (stages: Stage[]) => Promise<void>;
  onOpenFile: (file: string) => void;
  onToggleFileTask: (file: string, line: number, text: string, done: boolean) => void;
}

const tempId = () => `n${Math.random().toString(36).slice(2, 10)}`;

export function StepMark({ state }: { state: StepState }) {
  return (
    <svg className={`step-mark mark-${state}`} width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      {state === "done" ? (
        <>
          <circle cx="8" cy="8" r="7" className="fill" />
          <path d="M4.8 8.2l2.2 2.1 4.2-4.5" fill="none" stroke="white" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : state === "blocked" ? (
        <>
          <circle cx="8" cy="8" r="7" className="fill" />
          <path d="M8 4.3v4.4 M8 11.3v.2" stroke="white" strokeWidth="1.8" strokeLinecap="round" />
        </>
      ) : state === "running" ? (
        <>
          <circle cx="8" cy="8" r="6.25" className="ring" />
          <circle cx="8" cy="8" r="3" className="fill pulse" />
        </>
      ) : state === "dropped" ? (
        <>
          <circle cx="8" cy="8" r="6.25" className="ring" />
          <path d="M4.5 11.5l7-7" className="ring" />
        </>
      ) : (
        <circle cx="8" cy="8" r="6.25" className="ring" />
      )}
    </svg>
  );
}

export function RoadmapPanel(props: Props) {
  const [editing, setEditing] = useState<{ stage: string; step?: string; asStage?: boolean } | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const stages = props.stages;
  const fileStages = props.files.flatMap((f) => f.sections.map((s) => ({ file: f, section: s })));
  const all = [...stages.flatMap((s) => s.steps.map((x) => x.state)), ...fileStages.flatMap((f) => f.section.tasks.map((t) => t.state))].filter((s) => s !== "dropped");
  const done = all.filter((s) => s === "done").length;

  const save = (next: Stage[]) => void props.onSave(next);
  const changeStage = (id: string, f: (s: Stage) => Stage | null) => save(stages.map((s) => (s.id === id ? f(s) : s)).filter((s): s is Stage => s !== null));
  const changeStep = (stageId: string, stepId: string, f: (x: Step) => Step | null) =>
    changeStage(stageId, (s) => ({ ...s, steps: s.steps.map((x) => (x.id === stepId ? f(x) : x)).filter((x): x is Step => x !== null) }));
  const move = <T,>(list: T[], i: number, by: number) => {
    const j = i + by;
    if (j < 0 || j >= list.length) return list;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  };

  const editingStage = editing ? stages.find((s) => s.id === editing.stage) : undefined;
  const editingStep = editing?.step ? editingStage?.steps.find((x) => x.id === editing.step) : undefined;

  return (
    <Panel
      title="Roadmap"
      className="roadmap-panel"
      count={all.length > 0 ? `${done}/${all.length}` : undefined}
      actions={
        <button className="btn small ghost" onClick={() => setEditing({ stage: "", asStage: true })}>
          <Icon name="plus" size={13} />
          Stage
        </button>
      }
    >
      {stages.length === 0 && fileStages.length === 0 && <div className="panel-empty">No stages yet.</div>}
      {stages.map((stage, si) => (
        <div className="stage" key={stage.id}>
          <StageHead
            title={stage.title}
            steps={stage.steps.map((x) => x.state)}
            menu={[
              { label: "Rename…", onClick: () => setEditing({ stage: stage.id, asStage: true }) },
              { label: "Move up", disabled: si === 0, onClick: () => save(move(stages, si, -1)) },
              { label: "Move down", disabled: si === stages.length - 1, onClick: () => save(move(stages, si, 1)) },
              { sep: true, label: "" },
              {
                label: "Delete stage",
                danger: true,
                onClick: () => {
                  if (window.confirm(`Delete the stage “${stage.title}” and its ${stage.steps.length} steps?`)) changeStage(stage.id, () => null);
                },
              },
            ]}
          />
          <ol className="steps">
            {stage.steps.map((step, i) => (
              <li key={step.id} className={`step state-${step.state}`}>
                <MenuButton
                  className="step-mark-btn"
                  title={`${STEP_STATE_LABEL[step.state]}: change`}
                  label={<StepMark state={step.state} />}
                  entries={STEP_STATES.map((st) => ({
                    label: (
                      <span className="state-option">
                        <StepMark state={st} />
                        {STEP_STATE_LABEL[st]}
                      </span>
                    ),
                    active: st === step.state,
                    onClick: () => changeStep(stage.id, step.id, (x) => ({ ...x, state: st })),
                  }))}
                />
                <div className="step-text" onDoubleClick={() => setEditing({ stage: stage.id, step: step.id })}>
                  <span className="step-title">
                    <CodeText text={step.title} />
                  </span>
                  <StepInfo step={step} onOpenFile={props.onOpenFile} />
                </div>
                <MenuButton
                  className="btn small ghost icon step-more"
                  title="More"
                  label={<Icon name="more" size={14} />}
                  align="right"
                  entries={[
                    { label: "Change…", onClick: () => setEditing({ stage: stage.id, step: step.id }) },
                    { label: "Move up", disabled: i === 0, onClick: () => changeStage(stage.id, (s) => ({ ...s, steps: move(s.steps, i, -1) })) },
                    { label: "Move down", disabled: i === stage.steps.length - 1, onClick: () => changeStage(stage.id, (s) => ({ ...s, steps: move(s.steps, i, 1) })) },
                    { sep: true, label: "" },
                    { label: "Delete", danger: true, onClick: () => changeStep(stage.id, step.id, () => null) },
                  ]}
                />
              </li>
            ))}
          </ol>
          {adding === stage.id ? (
            <form
              className="step-add"
              onSubmit={(e) => {
                e.preventDefault();
                const input = e.currentTarget.elements.namedItem("title") as HTMLInputElement;
                const title = input.value.trim();
                if (title) changeStage(stage.id, (s) => ({ ...s, steps: [...s.steps, { id: tempId(), title, state: "planned" }] }));
                input.value = "";
              }}
            >
              <input name="title" className="input small" autoFocus aria-label="New step" onBlur={(e) => !e.currentTarget.value && setAdding(null)} onKeyDown={(e) => e.key === "Escape" && setAdding(null)} />
            </form>
          ) : (
            <button className="step-add-btn" onClick={() => setAdding(stage.id)}>
              <Icon name="plus" size={12} />
              Step
            </button>
          )}
        </div>
      ))}
      {fileStages.map(({ file, section }) => (
        <div className="stage from-file" key={`${file.file}:${section.line}`}>
          <StageHead
            title={section.title || file.file}
            steps={section.tasks.map((t) => t.state)}
            file={file.file}
            onOpen={() => props.onOpenFile(file.file)}
          />
          <ol className="steps">
            {section.tasks.map((t) => (
              <li key={t.line} className={`step state-${t.state}`} style={{ paddingLeft: t.depth * 18 }}>
                <button
                  className="step-mark-btn"
                  title={t.state === "done" ? "Mark as not done (in the file)" : "Mark as done (in the file)"}
                  onClick={() => props.onToggleFileTask(file.file, t.line, t.text, t.state !== "done")}
                >
                  <StepMark state={t.state} />
                </button>
                <div className="step-text">
                  <span className="step-title">
                    <CodeText text={t.text} />
                  </span>
                </div>
              </li>
            ))}
          </ol>
        </div>
      ))}
      {props.files
        .filter((f) => f.error)
        .map((f) => (
          <div key={f.file} className="file-error">
            {f.file}: {f.error}
          </div>
        ))}
      {editing?.asStage && (
        <StageDialog
          title={editingStage?.title ?? ""}
          isNew={!editingStage}
          onClose={() => setEditing(null)}
          onSave={(title) => {
            if (editingStage) changeStage(editingStage.id, (s) => ({ ...s, title }));
            else save([...stages, { id: tempId(), title, steps: [] }]);
            setEditing(null);
          }}
        />
      )}
      {editingStage && editingStep && (
        <StepDialog
          step={editingStep}
          onClose={() => setEditing(null)}
          onSave={(s) => {
            changeStep(editingStage.id, editingStep.id, (x) => ({ ...x, ...s }));
            setEditing(null);
          }}
        />
      )}
    </Panel>
  );
}

/** Where a step is at, and its detail and results, each behind its button. */
function StepInfo({ step, onOpenFile }: { step: Step; onOpenFile: (file: string) => void }) {
  const [open, setOpen] = useState<"note" | "results" | null>(null);
  // A few words of note need no button.
  const short = !step.now && step.note && step.note.length <= NOW_MAX && !step.note.includes("\n");
  const now = short ? step.note : step.now;
  const detail = short ? undefined : step.note;
  const results = step.results || step.report;
  const toggle = (which: "note" | "results", label: string) => (
    <button className="step-toggle" aria-expanded={open === which} onClick={() => setOpen(open === which ? null : which)}>
      <Chevron open={open === which} />
      {label}
    </button>
  );
  return (
    <>
      {now && (
        <span className="step-now">
          <CodeText text={now} />
        </span>
      )}
      {(detail || results) && (
        <div className="step-toggles" onDoubleClick={(e) => e.stopPropagation()}>
          {detail && toggle("note", "Details")}
          {results && toggle("results", "Results")}
        </div>
      )}
      {open === "note" && detail && (
        <div className="step-body">
          <BlockText text={detail} />
        </div>
      )}
      {open === "results" && results && (
        <div className="step-body">
          {step.results && <BlockText text={step.results} />}
          {step.report &&
            (/^https?:/.test(step.report) ? (
              <ExternalLink href={step.report}>Report</ExternalLink>
            ) : (
              <button className="file-tag" onClick={() => onOpenFile(step.report!)} title={`Open ${step.report}`}>
                {step.report}
              </button>
            ))}
        </div>
      )}
    </>
  );
}

function StageHead(props: { title: string; steps: StepState[]; menu?: MenuEntry[]; file?: string; onOpen?: () => void }) {
  const counted = props.steps.filter((s) => s !== "dropped");
  const done = counted.filter((s) => s === "done").length;
  const running = counted.filter((s) => s === "running").length;
  const pct = counted.length ? (done / counted.length) * 100 : 0;
  const runPct = counted.length ? (running / counted.length) * 100 : 0;
  return (
    <div className="stage-head">
      <h3 className="stage-title">
        <CodeText text={props.title} />
      </h3>
      {props.file && (
        <button className="file-tag" onClick={props.onOpen} title={`Open ${props.file}`}>
          {props.file}
        </button>
      )}
      <span className="spacer" />
      {counted.length > 0 && (
        <>
          <span className="stage-count">
            {done}/{counted.length}
          </span>
          <span className="stage-bar" aria-hidden="true">
            <span className="done" style={{ width: `${pct}%` }} />
            <span className="running" style={{ width: `${runPct}%` }} />
          </span>
        </>
      )}
      {props.menu && <MenuButton className="btn small ghost icon stage-more" title="Stage" label={<Icon name="more" size={14} />} entries={props.menu} align="right" />}
    </div>
  );
}

function StageDialog(props: { title: string; isNew: boolean; onClose: () => void; onSave: (title: string) => void }) {
  const [title, setTitle] = useState(props.title);
  return (
    <Dialog
      title={props.isNew ? "New stage" : "Rename stage"}
      onClose={props.onClose}
      actions={
        <>
          <button className="btn" onClick={props.onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!title.trim()} onClick={() => props.onSave(title.trim())}>
            {props.isNew ? "Add" : "Save"}
          </button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim()) props.onSave(title.trim());
        }}
      >
        <label className="field">
          <span>Name</span>
          <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
      </form>
    </Dialog>
  );
}

function StepDialog(props: { step: Step; onClose: () => void; onSave: (s: Partial<Step>) => void }) {
  const [title, setTitle] = useState(props.step.title);
  const [now, setNow] = useState(props.step.now ?? "");
  const [note, setNote] = useState(props.step.note ?? "");
  const [results, setResults] = useState(props.step.results ?? "");
  const [report, setReport] = useState(props.step.report ?? "");
  const [state, setState] = useState<StepState>(props.step.state);
  const save = () => title.trim() && props.onSave({ title: title.trim(), now: now.trim() || undefined, note: note.trim() || undefined, results: results.trim() || undefined, report: report.trim() || undefined, state });
  return (
    <Dialog
      title="Step"
      onClose={props.onClose}
      actions={
        <>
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
        <span>Name</span>
        <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} />
      </label>
      <label className="field">
        <span>State</span>
        <select value={state} onChange={(e) => setState(e.target.value as StepState)}>
          {STEP_STATES.map((s) => (
            <option key={s} value={s}>
              {STEP_STATE_LABEL[s]}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Where it's at</span>
        <input value={now} maxLength={NOW_MAX} onChange={(e) => setNow(e.target.value)} />
      </label>
      <label className="field">
        <span>Details</span>
        <textarea className="textarea" rows={5} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <label className="field">
        <span>Results</span>
        <textarea className="textarea" rows={5} value={results} onChange={(e) => setResults(e.target.value)} />
      </label>
      <label className="field">
        <span>Report</span>
        <input className="mono" value={report} onChange={(e) => setReport(e.target.value)} placeholder="docs/results/report.md" spellCheck={false} />
      </label>
    </Dialog>
  );
}
