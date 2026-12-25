import { useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { Link } from "react-router";
import { taskCreate, TASK_STATUSES, type TaskStatus } from "../../../shared/schemas";
import type { Material, Task } from "../../../shared/types";
import { addDays, formatDate, useToday } from "../lib/dates";
import { useCreateTask, useDeleteTask, useSubjects, useUpdateTask } from "../lib/queries";
import Materials from "./Materials";
import Sheet from "./Sheet";
import { Button, ErrorText, Field, Input } from "./ui";
import NotesEditor from "./NotesEditor";

const STATUS_LABEL: Record<TaskStatus, string> = {
  todo: "To do",
  in_progress: "In progress",
  done: "Done",
  skipped: "Skipped",
};
const PRIORITIES = [
  { value: 1, label: "High" },
  { value: 2, label: "Normal" },
  { value: 3, label: "Low" },
] as const;

/** Create (no `task`) or edit a task. */
export default function TaskSheet({
  open,
  onClose,
  task,
  defaultSubjectId,
  defaultDueDate,
}: {
  open: boolean;
  onClose: () => void;
  task?: Task;
  defaultSubjectId?: string;
  defaultDueDate?: string;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={task ? "Edit task" : "New task"} wide>
      {open && <TaskForm task={task} defaultSubjectId={defaultSubjectId} defaultDueDate={defaultDueDate} onDone={onClose} />}
    </Sheet>
  );
}

function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="grid auto-cols-fr grid-flow-col gap-1 rounded-lg bg-slate-100 p-1">
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-md px-2 py-1.5 text-sm transition ${value === o.value ? "bg-white font-medium shadow-sm" : "text-slate-600"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function TaskForm({
  task,
  defaultSubjectId,
  defaultDueDate,
  onDone,
}: {
  task?: Task;
  defaultSubjectId?: string;
  defaultDueDate?: string;
  onDone: () => void;
}) {
  const today = useToday();
  const { data: subjects } = useSubjects(false);
  const [title, setTitle] = useState(task?.title ?? "");
  const [subjectId, setSubjectId] = useState(task?.subject_id ?? defaultSubjectId ?? "");
  const [status, setStatus] = useState<TaskStatus>(task?.status ?? "todo");
  const [priority, setPriority] = useState<1 | 2 | 3>(task?.priority ?? 2);
  const [startDate, setStartDate] = useState(task?.start_date ?? "");
  const [dueDate, setDueDate] = useState(task?.due_date ?? defaultDueDate ?? "");
  const [estimate, setEstimate] = useState(task?.estimate_minutes?.toString() ?? "");
  const [notes, setNotes] = useState(task?.notes ?? "");
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmDelete, setConfirmDelete] = useState(false);

  const create = useCreateTask();
  const update = useUpdateTask();
  const remove = useDeleteTask();
  const saving = create.isPending || update.isPending;

  // Where the cursor last was in the notes; null if they haven't been touched. Images go there, or else at the end.
  const notesCursor = useRef<number | null>(null);
  const latestNotes = useRef(notes);
  latestNotes.current = notes;

  function insertImage(m: Material) {
    const text = latestNotes.current;
    const editor = document.getElementById("task-notes");
    const typing = editor instanceof HTMLTextAreaElement && editor === document.activeElement;
    const at = Math.min((typing ? editor.selectionEnd : notesCursor.current) ?? text.length, text.length);
    const before = text.slice(0, at);
    const after = text.slice(at);
    const image = `![${m.title.replace(/[[\]\\]/g, "")}](/api/materials/${m.id}/image)`;
    const start = before + (before && !before.endsWith("\n") ? "\n\n" : "") + image + "\n\n".slice(after.match(/^\n{0,2}/)![0].length);
    latestNotes.current = start + after;
    notesCursor.current = start.length;
    // Changing the text moves the cursor to the end; put it back after the image, before the next image or keystroke.
    flushSync(() => setNotes(start + after));
    if (typing) editor.setSelectionRange(start.length, start.length);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const input = {
      subject_id: subjectId,
      title,
      status,
      priority,
      start_date: startDate || null,
      due_date: dueDate || null,
      estimate_minutes: estimate.trim() === "" ? null : Number(estimate),
      notes,
    };
    const parsed = taskCreate.safeParse(input);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0] ?? "form"), i.message])));
      return;
    }
    setErrors({});
    if (task) await update.mutateAsync({ id: task.id, ...input });
    else await create.mutateAsync(input);
    onDone();
  }

  async function doDelete() {
    if (!task) return;
    await remove.mutateAsync(task.id);
    onDone();
  }

  // An archived subject isn't in the active list; still show it for a task that belongs to it.
  const subjectMissing = subjectId && subjects && !subjects.some((s) => s.id === subjectId);

  if (!task && subjects && subjects.length === 0) {
    return (
      <div className="py-6 text-center">
        <p className="mb-2 font-medium text-slate-700">Create a subject first</p>
        <p className="mb-4 text-sm text-slate-500">Every task belongs to a subject, such as "Python" or "Spanish".</p>
        <Link to="/subjects" onClick={onDone} className="font-medium text-indigo-600 hover:underline">
          Go to Subjects →
        </Link>
      </div>
    );
  }

  return (
    <form
      onSubmit={(e) => void submit(e).catch(() => undefined)}
      noValidate
      className="lg:grid lg:h-full lg:grid-cols-[22rem_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)_auto] lg:gap-x-6"
    >
      {/* Desktop: details on the left; notes fill the right column. Phones: one column in this order. */}
      <div className="lg:min-h-0 lg:overflow-y-auto lg:pr-2">
      <ErrorText error={create.error ?? update.error ?? remove.error} />

      <Field label="Title" error={errors.title}>
        <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What will you do?" maxLength={200} autoFocus={!task} />
      </Field>

      <Field label="Subject" error={errors.subject_id ? "Choose a subject" : undefined}>
        <select
          value={subjectId}
          onChange={(e) => setSubjectId(e.target.value)}
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 focus:outline-none md:text-sm"
        >
          {!subjectId && <option value="">Choose a subject…</option>}
          {subjectMissing && <option value={subjectId}>(archived subject)</option>}
          {subjects?.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </Field>

      <div className="mb-4">
        <span className="mb-1 block text-sm font-medium text-slate-700">Status</span>
        <Segmented
          label="Status"
          value={status}
          onChange={setStatus}
          options={TASK_STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] }))}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Due date" error={errors.due_date}>
          <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
        </Field>
        <Field label="Start date" error={errors.start_date}>
          <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} max={dueDate || undefined} />
        </Field>
      </div>
      <div className="-mt-2 mb-4 flex flex-wrap gap-2">
        {[
          { label: "Today", days: 0 },
          { label: "Tomorrow", days: 1 },
          { label: "Next week", days: 7 },
        ].map((q) => {
          const iso = addDays(today, q.days);
          return (
            <button
              key={q.label}
              type="button"
              onClick={() => setDueDate(iso)}
              className={`rounded-full border px-3 py-1 text-xs ${dueDate === iso ? "border-indigo-500 bg-indigo-50 text-indigo-700" : "border-slate-300 text-slate-600"}`}
            >
              {q.label}
            </button>
          );
        })}
        {dueDate && (
          <button type="button" onClick={() => setDueDate("")} className="rounded-full px-3 py-1 text-xs text-slate-500 hover:bg-slate-100">
            Clear date
          </button>
        )}
      </div>

      <div className="mb-4">
        <span className="mb-1 block text-sm font-medium text-slate-700">Priority</span>
        <Segmented label="Priority" value={priority} onChange={setPriority} options={PRIORITIES} />
      </div>

      <Field label="Estimate (minutes)" error={errors.estimate_minutes}>
        <Input type="number" inputMode="numeric" min={0} step={5} value={estimate} onChange={(e) => setEstimate(e.target.value)} placeholder="e.g. 30" />
      </Field>

      </div>

      <div className="lg:flex lg:min-h-0 lg:flex-col">
      <div
        className="mb-4 lg:flex lg:min-h-0 lg:flex-1 lg:flex-col"
        onSelect={(e) => {
          if (e.target instanceof HTMLTextAreaElement) notesCursor.current = e.target.selectionEnd;
        }}
      >
        <label htmlFor="task-notes" className="mb-1 block text-sm font-medium text-slate-700">
          Notes
        </label>
        <NotesEditor id="task-notes" value={notes} onChange={setNotes} startInPreview={!!task} fill status={uploadStatus} />
        {errors.notes && <span className="mt-1 block text-xs text-red-600">{errors.notes}</span>}
      </div>

      <div className="mb-4 lg:max-h-56 lg:shrink-0 lg:overflow-y-auto">
        <span className="mb-1 block text-sm font-medium text-slate-700">Materials</span>
        {task ? (
          <Materials subjectId={task.subject_id} taskId={task.id} onInsertImage={insertImage} onUploadStatus={setUploadStatus} />
        ) : (
          <p className="text-sm text-slate-500">Add the task first, then attach links and files.</p>
        )}
      </div>

      {task && task.reschedule_count > 0 && task.original_due_date && (
        <p className="mb-4 text-xs text-slate-500">
          Rescheduled {task.reschedule_count} time{task.reschedule_count > 1 ? "s" : ""} · originally due{" "}
          {formatDate(task.original_due_date, today)}
        </p>
      )}
      </div>

      <div className="flex items-center gap-2 pt-2 lg:col-span-2 lg:border-t lg:border-slate-100 lg:pt-3">
        {task &&
          (confirmDelete ? (
            <>
              <Button variant="danger" onClick={() => void doDelete().catch(() => undefined)} disabled={remove.isPending}>
                Confirm delete
              </Button>
              <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
                Keep
              </Button>
            </>
          ) : (
            <Button variant="danger" onClick={() => setConfirmDelete(true)}>
              Delete
            </Button>
          ))}
        <div className="ml-auto flex gap-2">
          <Button onClick={onDone}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={saving}>
            {saving ? "Saving…" : task ? "Save" : "Add task"}
          </Button>
        </div>
      </div>
    </form>
  );
}
