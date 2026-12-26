// An experiment's flow: its blocks from left to right, streams above each other, and under the
// picture what's going on in the current ones (or in the block that was clicked).
import { Fragment, useState } from "react";
import { isDone, isSplit, placeBlocks, type BlockView, type Flow, type FlowBlock, type PlacedBlock } from "../../../shared/flow.ts";
import type { StepState } from "../../../shared/types.ts";
import { StepMark } from "./StepMark.tsx";
import { CodeText } from "./ui.tsx";

const VIEW_LABEL: Record<BlockView, string> = { done: "Done", running: "Running", ready: "Ready", waiting: "Waiting", blocked: "Blocked" };
const VIEW_MARK: Record<BlockView, StepState> = { done: "done", running: "running", ready: "next", waiting: "planned", blocked: "blocked" };
const CURRENT: BlockView[] = ["running", "blocked", "ready"];

export function FlowPicture({ flow }: { flow: Flow }) {
  const [picked, setPicked] = useState<string | null>(null);
  const placed = placeBlocks(flow);
  const byBlock = new Map(placed.map((p) => [p.block, p]));
  const chosen = placed.filter((p) => p.path === picked);
  const shown = chosen.length ? chosen : CURRENT.flatMap((v) => placed.filter((p) => p.view === v));
  return (
    <div className="flow-wrap">
      <div className="flow-scroll">
        <FlowLine flow={flow} byBlock={byBlock} picked={chosen.length ? picked : null} onPick={(path) => setPicked(path === picked ? null : path)} />
      </div>
      {shown.length > 0 && (
        <dl className="flow-now">
          {shown.map((p) => (
            <div key={p.path} className={`view-${p.view}`}>
              <dt>
                <span className="flow-state">{VIEW_LABEL[p.view]}</span>
                {p.path}
              </dt>
              {p.block.note && (
                <dd>
                  <CodeText text={p.block.note} />
                </dd>
              )}
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

interface LineProps {
  flow: Flow;
  byBlock: Map<FlowBlock, PlacedBlock>;
  picked: string | null;
  onPick: (path: string) => void;
}

function FlowLine(props: LineProps) {
  const { flow, byBlock, picked, onPick } = props;
  return (
    <div className="flow-line">
      {flow.map((x, i) => (
        <Fragment key={i}>
          {i > 0 && <span className={`flow-link ${isDone(flow[i - 1]) ? "done" : ""}`} />}
          {isSplit(x) ? (
            <div className={`flow-split ${i > 0 ? "forks" : ""} ${i < flow.length - 1 ? "joins" : ""}`}>
              {x.streams.map((s) => (
                <div key={s.name} className="flow-stream" role="group" aria-label={s.name}>
                  <span className="flow-stream-name">{s.name}</span>
                  <FlowLine {...props} flow={s.flow} />
                </div>
              ))}
            </div>
          ) : (
            <Block placed={byBlock.get(x)!} picked={byBlock.get(x)!.path === picked} onPick={onPick} />
          )}
        </Fragment>
      ))}
    </div>
  );
}

function Block({ placed: p, picked, onPick }: { placed: PlacedBlock; picked: boolean; onPick: (path: string) => void }) {
  const inside = (
    <>
      <StepMark state={VIEW_MARK[p.view]} />
      <span>
        {p.block.name}
        {CURRENT.includes(p.view) && <span className="flow-state">{VIEW_LABEL[p.view]}</span>}
      </span>
    </>
  );
  const className = `flow-block view-${p.view} ${picked ? "picked" : ""}`;
  const title = `${p.path}: ${VIEW_LABEL[p.view].toLowerCase()}`;
  return p.block.note ? (
    <button className={className} title={title} aria-pressed={picked} onClick={() => onPick(p.path)}>
      {inside}
    </button>
  ) : (
    <span className={className} title={title}>
      {inside}
    </span>
  );
}
