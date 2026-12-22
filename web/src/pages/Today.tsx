import QuickAdd from "../components/QuickAdd";
import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { scheduleState, subjectHealth } from "../../../shared/schedule";
import type { SubjectWithStats, Task } from "../../../shared/types";
import TaskRow from "../components/TaskRow";
import TaskSheet from "../components/TaskSheet";
import { Button, EmptyState, ErrorText, HealthBadge } from "../components/ui";
import { addDays, dueLabel, formatDate, useToday } from "../lib/dates";
import { useBulkTasks, useSubjects, useTasks } from "../lib/queries";

const UPCOMING_DAYS = 7;

function useSubjectMap() {
  const active = useSubjects(false);
  const archived = useSubjects(true);
  const map = useMemo(() => {
    const m = new Map<string, SubjectWithStats>();
    for (const s of [...(active.data ?? []), ...(archived.data ?? [])]) m.set(s.id, s);
    return m;
  }, [active.data, archived.data]);
  return { map, active: active.data ?? [] };
}

function Section({
  title,
  count,
  tone = "text-slate-700",
  actions,
  children,
}: {
  title: string;
  count?: number;
  tone?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="mb-6">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
        <h2 className={`font-semibold ${tone}`}>
          {title} {count != null && <span className="font-normal text-slate-400">{count}</span>}
        </h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

export default function Today() {
  const today = useToday();
  const horizon = addDays(today, UPCOMING_DAYS);
  // Open tasks up to a week ahead (includes all overdue), plus everything due today so finished ones show as ticked.
  const openQ = useTasks({ open: "1", to: horizon });
  const todayQ = useTasks({ from: today, to: today });
  const { map: subjects, active } = useSubjectMap();
  const bulk = useBulkTasks();
  const [openTask, setOpenTask] = useState<Task | null>(null);
  const [creating, setCreating] = useState(false);

  const { overdue, dueToday, doneToday, upcomingByDay } = useMemo(() => {
    const overdue: Task[] = [];
    const dueToday: Task[] = [];
    const byDay = new Map<string, Task[]>();
    for (const t of openQ.data ?? []) {
      const s = scheduleState(t, today);
      if (s === "overdue") overdue.push(t);
      else if (s === "due_today") dueToday.push(t);
      else if (t.due_date) byDay.set(t.due_date, [...(byDay.get(t.due_date) ?? []), t]);
    }
    const doneToday = (todayQ.data ?? []).filter((t) => t.status === "done" || t.status === "skipped");
    return { overdue, dueToday, doneToday, upcomingByDay: [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)) };
  }, [openQ.data, todayQ.data, today]);

  const behind = active.filter((s) => subjectHealth(s.stats).health === "behind");
  const loading = openQ.isLoading || todayQ.isLoading;
  const totalToday = dueToday.length + doneToday.length;
  const upcomingCount = upcomingByDay.reduce((n, [, ts]) => n + ts.length, 0);
  const rowProps = (t: Task) => ({
    task: t,
    today,
    onOpen: setOpenTask,
    subjectName: subjects.get(t.subject_id)?.name,
    subjectColor: subjects.get(t.subject_id)?.color,
  });

  const moveOverdue = (patch: { due_date: string } | { shift_days: number }) =>
    bulk.mutate({ ids: overdue.map((t) => t.id), ...patch });

  return (
    <div>
      <header className="mb-5 flex items-start justify-between gap-3">
        <div>
          <p className="text-sm text-slate-500">{formatDate(today)}</p>
          <h1 className="text-2xl font-semibold">Today</h1>
          {!loading && (
            <p className="mt-1 text-sm text-slate-600">
              {totalToday === 0 ? "Nothing due today" : `${doneToday.length} of ${totalToday} done today`}
              {overdue.length > 0 && <span className="text-red-700"> · {overdue.length} overdue</span>}
            </p>
          )}
        </div>
        <Button variant="primary" onClick={() => setCreating(true)}>
          + Task
        </Button>
      </header>

      <QuickAdd />

      <ErrorText error={openQ.error ?? todayQ.error ?? bulk.error} />
      {loading && <p className="text-slate-500">Loading…</p>}

      {overdue.length > 0 && (
        <Section
          title="Overdue"
          count={overdue.length}
          tone="text-red-700"
          actions={
            <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto" role="group" aria-label="Reschedule all overdue tasks">
              <span className="self-center text-xs text-slate-500">Move all:</span>
              <Button className="px-2.5 py-1 text-xs" disabled={bulk.isPending} onClick={() => moveOverdue({ due_date: today })}>
                Today
              </Button>
              <Button className="px-2.5 py-1 text-xs" disabled={bulk.isPending} onClick={() => moveOverdue({ due_date: addDays(today, 1) })}>
                Tomorrow
              </Button>
              <Button className="px-2.5 py-1 text-xs" disabled={bulk.isPending} onClick={() => moveOverdue({ shift_days: 7 })}>
                +1 week
              </Button>
            </div>
          }
        >
          <ul className="overflow-hidden rounded-xl border border-red-200">
            {overdue.map((t) => (
              <TaskRow key={t.id} {...rowProps(t)} />
            ))}
          </ul>
        </Section>
      )}

      {!loading && (
        <Section title="Due today" count={totalToday} tone="text-amber-800">
          {totalToday === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-300 bg-white p-4 text-sm text-slate-500">
              Nothing due today.{" "}
              <button type="button" className="text-indigo-600 hover:underline" onClick={() => setCreating(true)}>
                Add a task
              </button>
            </p>
          ) : (
            <ul className="overflow-hidden rounded-xl border border-slate-200">
              {dueToday.map((t) => (
                <TaskRow key={t.id} {...rowProps(t)} />
              ))}
              {doneToday.map((t) => (
                <TaskRow key={t.id} {...rowProps(t)} />
              ))}
            </ul>
          )}
        </Section>
      )}

      {upcomingCount > 0 && (
        <Section title="Next 7 days" count={upcomingCount}>
          <div className="space-y-3">
            {upcomingByDay.map(([day, tasks]) => (
              <div key={day}>
                <h3 className="mb-1 px-1 text-xs font-medium tracking-wide text-slate-500 uppercase">
                  {dueLabel(day, today)}
                  {dueLabel(day, today) !== formatDate(day, today) && <span className="ml-1 normal-case">· {formatDate(day, today)}</span>}
                </h3>
                <ul className="overflow-hidden rounded-xl border border-slate-200">
                  {tasks.map((t) => (
                    <TaskRow key={t.id} {...rowProps(t)} />
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Section>
      )}

      {behind.length > 0 && (
        <Section title="Subjects behind schedule" count={behind.length}>
          <ul className="space-y-2">
            {behind.map((s) => {
              const h = subjectHealth(s.stats);
              return (
                <li key={s.id}>
                  <Link
                    to={`/subjects/${s.id}`}
                    className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 hover:border-slate-300"
                  >
                    <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: s.color }} aria-hidden />
                    <span className="min-w-0 flex-1 truncate font-medium">{s.name}</span>
                    <HealthBadge health={h.health} label={h.label} />
                  </Link>
                </li>
              );
            })}
          </ul>
        </Section>
      )}

      {!loading && overdue.length === 0 && totalToday === 0 && upcomingCount === 0 && (
        <EmptyState title={active.length === 0 ? "Welcome! Start by creating a subject." : "Your week is clear"}>
          {active.length === 0 ? (
            <Link to="/subjects" className="text-indigo-600 hover:underline">
              Go to Subjects →
            </Link>
          ) : (
            "No tasks due in the next 7 days. Plan something on the Calendar or in a subject."
          )}
        </EmptyState>
      )}

      <TaskSheet open={openTask !== null} onClose={() => setOpenTask(null)} task={openTask ?? undefined} />
      <TaskSheet open={creating} onClose={() => setCreating(false)} defaultDueDate={today} />
    </div>
  );
}
