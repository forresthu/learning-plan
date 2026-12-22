import { useCallback, useMemo, useRef, useState } from "react";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import listPlugin from "@fullcalendar/list";
import interactionPlugin, { type DateClickArg } from "@fullcalendar/interaction";
import type { DatesSetArg, EventClickArg, EventDropArg, EventInput } from "@fullcalendar/core";
import { scheduleState } from "../../../shared/schedule";
import type { SubjectWithStats, Task } from "../../../shared/types";
import TaskRow from "../components/TaskRow";
import TaskSheet from "../components/TaskSheet";
import { Button, ErrorText } from "../components/ui";
import { addDays, useToday } from "../lib/dates";
import { useSubjects, useTasks, useUpdateTask } from "../lib/queries";

type ViewName = "dayGridMonth" | "dayGridWeek" | "agenda";
const VIEWS: { name: ViewName; label: string }[] = [
  { name: "dayGridMonth", label: "Month" },
  { name: "dayGridWeek", label: "Week" },
  { name: "agenda", label: "Agenda" },
];
const VIEW_KEY = "lp_calendar_view";

function initialView(): ViewName {
  const saved = localStorage.getItem(VIEW_KEY) as ViewName | null;
  if (saved && VIEWS.some((v) => v.name === saved)) return saved;
  return window.matchMedia("(min-width: 768px)").matches ? "dayGridMonth" : "agenda";
}

/** Local calendar date of a Date as 'YYYY-MM-DD' (FullCalendar gives local-midnight Dates for all-day events). */
function localIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function Calendar() {
  const today = useToday();
  const calRef = useRef<FullCalendar>(null);
  const [view, setView] = useState<ViewName>(initialView);
  const [title, setTitle] = useState("");
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const [subjectFilter, setSubjectFilter] = useState<string>("");
  const [openTask, setOpenTask] = useState<Task | null>(null);
  const [newTaskDate, setNewTaskDate] = useState<string | null>(null);

  const activeQ = useSubjects(false);
  const archivedQ = useSubjects(true);
  const subjects = useMemo(() => {
    const m = new Map<string, SubjectWithStats>();
    for (const s of [...(activeQ.data ?? []), ...(archivedQ.data ?? [])]) m.set(s.id, s);
    return m;
  }, [activeQ.data, archivedQ.data]);

  // Wait for FullCalendar to report its visible range before fetching.
  const tasksQ = useTasks({ ...(range ?? { from: today, to: today }), subject: subjectFilter || undefined }, range !== null);
  const openQ = useTasks({ open: "1", subject: subjectFilter || undefined });
  const undated = useMemo(() => (openQ.data ?? []).filter((t) => !t.due_date), [openQ.data]);
  const update = useUpdateTask();

  const events: EventInput[] = useMemo(
    () =>
      (range ? tasksQ.data ?? [] : [])
        .filter((t) => t.due_date)
        .map((t) => {
          const color = subjects.get(t.subject_id)?.color ?? "#64748b";
          const state = scheduleState(t, today);
          return {
            id: t.id,
            title: t.title,
            start: t.due_date!,
            allDay: true,
            backgroundColor: `${color}22`,
            borderColor: color,
            textColor: "#1e293b",
            classNames: [`is-${state.replace("_", "-")}`],
            extendedProps: { task: t },
          };
        }),
    [tasksQ.data, subjects, today, range],
  );

  const onDatesSet = useCallback((arg: DatesSetArg) => {
    setTitle(arg.view.title);
    // FullCalendar's end is exclusive.
    setRange({ from: localIso(arg.start), to: addDays(localIso(arg.end), -1) });
  }, []);

  const onEventDrop = useCallback(
    (arg: EventDropArg) => {
      const task = arg.event.extendedProps.task as Task;
      if (!arg.event.start) return arg.revert();
      update.mutate({ id: task.id, due_date: localIso(arg.event.start) }, { onError: () => arg.revert() });
    },
    [update],
  );

  const onEventClick = useCallback((arg: EventClickArg) => {
    arg.jsEvent.preventDefault();
    setOpenTask(arg.event.extendedProps.task as Task);
  }, []);

  const onDateClick = useCallback((arg: DateClickArg) => setNewTaskDate(arg.dateStr.slice(0, 10)), []);

  const api = () => calRef.current?.getApi();
  const changeView = (v: ViewName) => {
    setView(v);
    localStorage.setItem(VIEW_KEY, v);
    api()?.changeView(v);
  };

  const subjectList = activeQ.data ?? [];

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Calendar</h1>
        <div className="grid grid-flow-col gap-1 rounded-lg bg-slate-100 p-1" role="radiogroup" aria-label="Calendar view">
          {VIEWS.map((v) => (
            <button
              key={v.name}
              type="button"
              role="radio"
              aria-checked={view === v.name}
              onClick={() => changeView(v.name)}
              className={`rounded-md px-3 py-1 text-sm ${view === v.name ? "bg-white font-medium shadow-sm" : "text-slate-600"}`}
            >
              {v.label}
            </button>
          ))}
        </div>
      </div>

      {/* Navigation + subject filter */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <Button className="px-3 py-1.5" aria-label="Previous" onClick={() => api()?.prev()}>
            ‹
          </Button>
          <Button className="px-3 py-1.5" onClick={() => api()?.today()}>
            Today
          </Button>
          <Button className="px-3 py-1.5" aria-label="Next" onClick={() => api()?.next()}>
            ›
          </Button>
        </div>
        <h2 className="order-first w-full truncate text-base font-medium text-slate-700 sm:order-none sm:w-auto sm:min-w-0 sm:flex-1">{title}</h2>
        <select
          value={subjectFilter}
          onChange={(e) => setSubjectFilter(e.target.value)}
          aria-label="Filter by subject"
          className="ml-auto max-w-[50%] rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
        >
          <option value="">All subjects</option>
          {subjectList.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>

      <ErrorText error={tasksQ.error ?? update.error} />

      <div className="lp-calendar rounded-xl border border-slate-200 bg-white p-1 md:p-2">
        <FullCalendar
          ref={calRef}
          plugins={[dayGridPlugin, listPlugin, interactionPlugin]}
          initialView={view}
          views={{ agenda: { type: "list", duration: { weeks: 2 }, listDayFormat: { weekday: "long", month: "short", day: "numeric" }, listDaySideFormat: false } }}
          headerToolbar={false}
          displayEventTime={false}
          now={today}
          height="auto"
          events={events}
          datesSet={onDatesSet}
          editable
          eventDurationEditable={false}
          longPressDelay={350}
          eventLongPressDelay={350}
          dayMaxEvents={view === "dayGridMonth" ? 3 : false}
          eventDrop={onEventDrop}
          eventClick={onEventClick}
          dateClick={onDateClick}
          fixedWeekCount={false}
          noEventsContent="Nothing scheduled in these two weeks."
          eventContent={(arg) => {
            const t = arg.event.extendedProps.task as Task;
            const done = t.status === "done";
            return (
              <span className="flex min-w-0 items-center gap-1 overflow-hidden">
                {done && <span aria-label="Done">✓</span>}
                {t.priority === 1 && !done && <span className="text-red-500" aria-label="High priority">●</span>}
                <span className="truncate">{arg.event.title}</span>
              </span>
            );
          }}
        />
      </div>
      <p className="mt-2 px-1 text-xs text-slate-500">
        Tap a day to add a task, tap a task to edit it. Drag a task to another day to reschedule it (long-press on phones).
      </p>

      {undated.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-1 px-1 text-sm font-semibold text-slate-600">
            Not scheduled <span className="font-normal text-slate-400">{undated.length}</span>
          </h2>
          <p className="mb-2 px-1 text-xs text-slate-500">Open one to give it a date.</p>
          <ul className="overflow-hidden rounded-xl border border-slate-200">
            {undated.map((t) => (
              <TaskRow
                key={t.id}
                task={t}
                today={today}
                onOpen={setOpenTask}
                subjectName={subjects.get(t.subject_id)?.name}
                subjectColor={subjects.get(t.subject_id)?.color}
              />
            ))}
          </ul>
        </section>
      )}

      <TaskSheet open={openTask !== null} onClose={() => setOpenTask(null)} task={openTask ?? undefined} />
      <TaskSheet
        open={newTaskDate !== null}
        onClose={() => setNewTaskDate(null)}
        defaultDueDate={newTaskDate ?? undefined}
        defaultSubjectId={subjectFilter || undefined}
      />
    </div>
  );
}
