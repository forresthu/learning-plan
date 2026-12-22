// Schedule rules (PLAN.md §4). Status is computed from dates, never stored.
import type { Task } from "./types";

export type ScheduleState = "done" | "skipped" | "overdue" | "due_today" | "at_risk" | "upcoming" | "unscheduled";

const AT_RISK_DAYS = 2;

/** Today's date ('YYYY-MM-DD') in an IANA timezone. */
export function todayIn(timeZone: string, now = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/** Adds days to a 'YYYY-MM-DD' date. */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Whole days from a to b (b - a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

export function scheduleState(task: Pick<Task, "status" | "due_date">, today: string): ScheduleState {
  if (task.status === "done") return "done";
  if (task.status === "skipped") return "skipped";
  if (!task.due_date) return "unscheduled";
  if (task.due_date < today) return "overdue";
  if (task.due_date === today) return "due_today";
  if (task.status === "todo" && daysBetween(today, task.due_date) <= AT_RISK_DAYS) return "at_risk";
  return "upcoming";
}

/** Was a done task finished after its due date? */
export function completedLate(task: Pick<Task, "status" | "due_date" | "completed_at">): boolean {
  return task.status === "done" && !!task.due_date && !!task.completed_at && task.completed_at.slice(0, 10) > task.due_date;
}

export type Health = "complete" | "behind" | "ahead" | "on_track" | "no_plan";

/**
 * How a subject is doing against its plan.
 * Planned = non-skipped tasks due before today; behind = any of those still open (overdue).
 */
export function subjectHealth(stats: {
  total: number;
  done: number;
  skipped: number;
  overdue: number;
  planned_to_date: number;
}): { health: Health; label: string; expectedRatio: number } {
  const countable = stats.total - stats.skipped;
  const expectedRatio = countable > 0 ? Math.min(1, stats.planned_to_date / countable) : 0;
  if (countable === 0) return { health: "no_plan", label: "No tasks yet", expectedRatio };
  if (stats.done >= countable) return { health: "complete", label: "Complete", expectedRatio };
  if (stats.overdue > 0) {
    return { health: "behind", label: `Behind · ${stats.overdue} overdue`, expectedRatio };
  }
  if (stats.done > stats.planned_to_date) {
    return { health: "ahead", label: `Ahead by ${stats.done - stats.planned_to_date}`, expectedRatio };
  }
  return { health: "on_track", label: "On track", expectedRatio };
}
