import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { scheduleState, subjectHealth } from "../../../shared/schedule";
import type { Task } from "../../../shared/types";
import QuickAdd from "../components/QuickAdd";
import { subjectProgress } from "../components/SubjectCard";
import SubjectSheet from "../components/SubjectSheet";
import TaskRow from "../components/TaskRow";
import Materials from "../components/Materials";
import TaskSheet from "../components/TaskSheet";
import { Button, EmptyState, ErrorText, HealthBadge, ProgressBar } from "../components/ui";
import { formatDate, useToday } from "../lib/dates";
import { ApiRequestError } from "../lib/api";
import { useDeleteSubject, useSubject, useTasks, useUpdateSubject } from "../lib/queries";

type Group = { key: string; title: string; tasks: Task[]; tone?: string };

function groupTasks(tasks: Task[], today: string): { open: Group[]; finished: Task[] } {
  const overdue: Task[] = [];
  const dueToday: Task[] = [];
  const upcoming: Task[] = [];
  const undated: Task[] = [];
  const finished: Task[] = [];
  for (const t of tasks) {
    switch (scheduleState(t, today)) {
      case "overdue":
        overdue.push(t);
        break;
      case "due_today":
        dueToday.push(t);
        break;
      case "at_risk":
      case "upcoming":
        upcoming.push(t);
        break;
      case "unscheduled":
        undated.push(t);
        break;
      default:
        finished.push(t);
    }
  }
  finished.sort((a, b) => (b.completed_at ?? b.updated_at).localeCompare(a.completed_at ?? a.updated_at));
  return {
    open: [
      { key: "overdue", title: "Overdue", tasks: overdue, tone: "text-red-700" },
      { key: "today", title: "Today", tasks: dueToday, tone: "text-amber-800" },
      { key: "upcoming", title: "Upcoming", tasks: upcoming },
      { key: "undated", title: "No date", tasks: undated },
    ].filter((g) => g.tasks.length > 0),
    finished,
  };
}

export default function SubjectDetail() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const today = useToday();
  const subjectQ = useSubject(id);
  const tasksQ = useTasks({ subject: id });
  const updateSubject = useUpdateSubject();
  const deleteSubject = useDeleteSubject();

  const [editing, setEditing] = useState(false);
  const [openTask, setOpenTask] = useState<Task | null>(null);
  const [newTask, setNewTask] = useState(false);
  const [showFinished, setShowFinished] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const groups = useMemo(() => groupTasks(tasksQ.data ?? [], today), [tasksQ.data, today]);

  if (subjectQ.error instanceof ApiRequestError && subjectQ.error.status === 404) {
    return (
      <EmptyState title="Subject not found">
        <Link to="/subjects" className="text-indigo-600 hover:underline">
          Back to subjects
        </Link>
      </EmptyState>
    );
  }
  if (subjectQ.isLoading) return <p className="text-slate-500">Loading…</p>;
  const subject = subjectQ.data;
  if (!subject) return <ErrorText error={subjectQ.error} />;

  const { countable, ratio } = subjectProgress(subject);
  const { stats } = subject;
  const health = subjectHealth(stats);

  return (
    <section>
      <Link to={subject.archived ? "/subjects?archived=1" : "/subjects"} className="mb-3 inline-block text-sm text-slate-500 hover:text-slate-700">
        ← Subjects
      </Link>

      {/* Header */}
      <div className="mb-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex items-start gap-3">
          <span className="mt-2 h-3.5 w-3.5 shrink-0 rounded-full" style={{ backgroundColor: subject.color }} aria-hidden />
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-semibold break-words">{subject.name}</h1>
            {subject.description && <p className="mt-1 whitespace-pre-line text-slate-600">{subject.description}</p>}
          </div>
          <Button variant="ghost" className="-mr-2 shrink-0 px-3" onClick={() => setEditing(true)}>
            Edit
          </Button>
        </div>

        <ProgressBar value={ratio} color={subject.color} marker={health.expectedRatio} />
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
          {health.health !== "no_plan" && <HealthBadge health={health.health} label={health.label} />}
          <span>{countable === 0 ? "No tasks yet" : `${stats.done} of ${countable} done (${Math.round(ratio * 100)}%)`}</span>
          {health.expectedRatio > 0 && (
            <span className="text-slate-500">Plan: {Math.round(health.expectedRatio * 100)}% by now</span>
          )}
          {stats.due_soon > 0 && <span>{stats.due_soon} due this week</span>}
          {subject.target_date && <span>Target {formatDate(subject.target_date, today)}</span>}
          {subject.archived && <span className="rounded bg-slate-100 px-2 text-slate-500">Archived</span>}
        </div>
      </div>

      {!subject.archived && <QuickAdd subjectId={subject.id} color={subject.color} />}

      <ErrorText error={tasksQ.error} />
      {tasksQ.isLoading && <p className="text-slate-500">Loading tasks…</p>}

      {tasksQ.data && tasksQ.data.length === 0 && (
        <EmptyState title="No tasks yet">Add the first one above, e.g. "Read chapter 1".</EmptyState>
      )}

      {groups.open.map((g) => (
        <div key={g.key} className="mb-4">
          <h2 className={`mb-1 px-1 text-sm font-semibold ${g.tone ?? "text-slate-600"}`}>
            {g.title} <span className="font-normal text-slate-400">{g.tasks.length}</span>
          </h2>
          <ul className="overflow-hidden rounded-xl border border-slate-200">
            {g.tasks.map((t) => (
              <TaskRow key={t.id} task={t} today={today} onOpen={setOpenTask} />
            ))}
          </ul>
        </div>
      ))}

      {groups.finished.length > 0 && (
        <div className="mb-4">
          <button
            type="button"
            onClick={() => setShowFinished((v) => !v)}
            aria-expanded={showFinished}
            className="mb-1 px-1 text-sm font-semibold text-slate-600"
          >
            {showFinished ? "▾" : "▸"} Done <span className="font-normal text-slate-400">{groups.finished.length}</span>
          </button>
          {showFinished && (
            <ul className="overflow-hidden rounded-xl border border-slate-200">
              {groups.finished.map((t) => (
                <TaskRow key={t.id} task={t} today={today} onOpen={setOpenTask} />
              ))}
            </ul>
          )}
        </div>
      )}

      {!subject.archived && (
        <div className="mb-8 flex gap-2">
          <Button variant="secondary" className="flex-1" onClick={() => setNewTask(true)}>
            + Add task with details
          </Button>
          <Button variant="secondary" onClick={() => navigate(`/plan/new?subject=${subject.id}`)}>
            ✨ Add with AI
          </Button>
        </div>
      )}

      <section aria-labelledby="materials-heading" className="mb-6">
        <h2 id="materials-heading" className="mb-1 px-1 text-sm font-semibold text-slate-600">
          Materials
        </h2>
        <Materials subjectId={subject.id} readOnly={!!subject.archived} />
      </section>

      {/* Subject actions */}
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-4">
        <Button
          onClick={() => updateSubject.mutate({ id: subject.id, archived: !subject.archived })}
          disabled={updateSubject.isPending}
        >
          {subject.archived ? "Unarchive subject" : "Archive subject"}
        </Button>
        {confirmDelete ? (
          <>
            <span className="text-sm text-slate-600">
              Delete "{subject.name}" and its {stats.total} task{stats.total === 1 ? "" : "s"}? Its materials are removed from the app (files stay in your Google Drive). This can't be undone.
            </span>
            <Button
              variant="danger"
              disabled={deleteSubject.isPending}
              onClick={() => deleteSubject.mutate(subject.id, { onSuccess: () => navigate("/subjects", { replace: true }) })}
            >
              Delete permanently
            </Button>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
          </>
        ) : (
          <Button variant="danger" onClick={() => setConfirmDelete(true)}>
            Delete subject
          </Button>
        )}
      </div>
      <ErrorText error={updateSubject.error ?? deleteSubject.error} />

      <SubjectSheet open={editing} onClose={() => setEditing(false)} subject={subject} />
      <TaskSheet open={openTask !== null} onClose={() => setOpenTask(null)} task={openTask ?? undefined} />
      <TaskSheet open={newTask} onClose={() => setNewTask(false)} defaultSubjectId={subject.id} />
    </section>
  );
}
