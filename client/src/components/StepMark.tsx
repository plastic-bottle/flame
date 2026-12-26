// The mark that shows a state: a ring, filled in as things move.
import type { StepState } from "../../../shared/types.ts";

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
