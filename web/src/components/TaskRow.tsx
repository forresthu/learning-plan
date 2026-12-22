import { completedLate, scheduleState, type ScheduleState } from "../../../shared/schedule";
import type { Task } from "../../../shared/types";
import { dueLabel, formatMinutes } from "../lib/dates";
import { useUpdateTask } from "../lib/queries";

const badge: Record<ScheduleState, string> = {
  overdue: "bg-red-50 text-red-700",
  due_today: "bg-amber-50 text-amber-800",
  at_risk: "bg-orange-50 text-orange-700",
  upcoming: "bg-slate-100 text-slate-600",
  unscheduled: "",
  done: "bg-emerald-50 text-emerald-700",
  skipped: "bg-slate-100 text-slate-500",
};

export default function TaskRow({
  task,
  today,
  onOpen,
  subjectColor,
  subjectName,
}: {
  task: Task;
  today: string;
  onOpen: (t: Task) => void;
  subjectColor?: string;
  subjectName?: string;
}) {
  const update = useUpdateTask();
  const state = scheduleState(task, today);
  const finished = task.status === "done" || task.status === "skipped";

  return (
    <li className="flex items-start gap-3 border-b border-slate-100 bg-white px-3 py-3 last:border-b-0">
      <button
        type="button"
        role="checkbox"
        aria-checked={task.status === "done"}
        aria-label={task.status === "done" ? `Mark "${task.title}" not done` : `Mark "${task.title}" done`}
        onClick={() => update.mutate({ id: task.id, status: task.status === "done" ? "todo" : "done" })}
        className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition
          ${task.status === "done" ? "border-emerald-500 bg-emerald-500 text-white" : "border-slate-300 hover:border-emerald-500"}`}
      >
        {task.status === "done" && (
          <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden>
            <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </button>

      <button type="button" onClick={() => onOpen(task)} className="min-w-0 flex-1 text-left">
        <p className={`break-words ${finished ? "text-slate-400 line-through" : "text-slate-900"}`}>
          {task.priority === 1 && !finished && (
            <span className="mr-1 text-red-500" title="High priority" aria-label="High priority">
              ●
            </span>
          )}
          {task.title}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
          {subjectName && (
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: subjectColor }} aria-hidden />
              {subjectName}
            </span>
          )}
          {task.due_date && state !== "done" && state !== "skipped" && (
            <span className={`rounded px-1.5 py-0.5 font-medium ${badge[state]}`}>{dueLabel(task.due_date, today)}</span>
          )}
          {state === "done" && completedLate(task) && <span className="text-amber-700">done late</span>}
          {task.status === "skipped" && <span>skipped</span>}
          {task.status === "in_progress" && <span className="text-indigo-600">in progress</span>}
          {task.estimate_minutes != null && task.estimate_minutes > 0 && <span>⏱ {formatMinutes(task.estimate_minutes)}</span>}
          {task.notes && <span title="Has notes">📝</span>}
          {!!task.material_count && <span title={`${task.material_count} material(s)`}>📎{task.material_count}</span>}
          {task.reschedule_count > 0 && !finished && (
            <span title={`Rescheduled ${task.reschedule_count} time(s)`}>↻{task.reschedule_count}</span>
          )}
        </div>
      </button>
    </li>
  );
}
