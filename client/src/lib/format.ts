// How times, money and states are written on the page.
import type { RunState, StepState } from "../../../shared/types.ts";

/** "45 s", "12 min", "3 h 20 min", "2 d 4 h". */
export function span(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d} d ${h % 24} h` : `${d} d`;
}

/** "7:30 PM" today, "Tue 7:30 PM" within the week, "Dec 20, 7:30 PM" after. */
export function clock(at: number, now = Date.now()): string {
  const d = new Date(at);
  const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const today = new Date(now);
  if (d.toDateString() === today.toDateString()) return time;
  const days = Math.abs(at - now) / 86_400_000;
  if (days < 6) return `${d.toLocaleDateString(undefined, { weekday: "short" })} ${time}`;
  return `${d.toLocaleDateString(undefined, { month: "short", day: "numeric" })}, ${time}`;
}

/** "Dec 14" for a day ("2026-12-14"). */
export function dayLabel(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const now = new Date();
  const diff = Math.round((date.getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(y !== now.getFullYear() ? { year: "numeric" } : {}) });
}

/** The day (here) of a moment: "2026-12-14". */
function localDay(at: number): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** "Dec 14", "Today"… for a moment. */
export const dateLabel = (at: number) => dayLabel(localDay(at));

export function isPast(day: string): boolean {
  return day < localDay(Date.now());
}

export const money = (dollars: number) => (dollars >= 100 ? `$${Math.round(dollars)}` : `$${dollars.toFixed(2)}`);

export const RUN_STATE_LABEL: Record<RunState, string> = {
  queued: "Queued",
  starting: "Starting",
  running: "Running",
  idle: "Idle",
  paused: "Paused",
  done: "Done",
  failed: "Failed",
  stopped: "Stopped",
  unreachable: "Unreachable",
  unknown: "Unknown",
};

/** Runs still going (or holding a machine), as against finished ones. */
export { ACTIVE_STATES } from "../../../shared/types.ts";

export const STEP_STATE_LABEL: Record<StepState, string> = {
  planned: "Planned",
  next: "Next",
  running: "In progress",
  done: "Done",
  blocked: "Blocked",
  dropped: "Dropped",
};

/** A local "2026-12-13T19:30" for a datetime input, and back. */
export function toLocalInput(at: number | undefined): string {
  if (!at) return "";
  const d = new Date(at - new Date(at).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
}
export const fromLocalInput = (v: string): number | null => (v ? new Date(v).getTime() : null);
