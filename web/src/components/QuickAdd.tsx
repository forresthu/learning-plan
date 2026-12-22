import { useMemo, useRef, useState, type FormEvent } from "react";
import { matchSubject, parseQuickAdd, type QuickField } from "../../../shared/quickadd";
import { dueLabel, formatMinutes, useToday } from "../lib/dates";
import { useCreateTask, useSubjects } from "../lib/queries";

const LAST_SUBJECT_KEY = "lp_quickadd_subject";
const PRIORITY_LABEL = { 1: "High priority", 2: "Normal priority", 3: "Low priority" } as const;

/**
 * One-line task entry with shortcuts: "Read ch. 5 #python tomorrow !high 30m".
 * With `subjectId` (a subject's page) the subject is fixed unless #another is typed;
 * without it (Today page) a subject picker is shown, remembering the last one used.
 */
export default function QuickAdd({ subjectId, color }: { subjectId?: string; color?: string }) {
  const today = useToday();
  const { data: subjects } = useSubjects(false);
  const [text, setText] = useState("");
  const [due, setDue] = useState("");
  const [ignored, setIgnored] = useState<Set<QuickField>>(new Set());
  const [pickedSubject, setPickedSubject] = useState(() => localStorage.getItem(LAST_SUBJECT_KEY) ?? "");
  const [showHelp, setShowHelp] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const create = useCreateTask();

  const parsed = useMemo(() => parseQuickAdd(text, today, ignored), [text, today, ignored]);
  const hashSubject = parsed.subjectQuery !== undefined ? matchSubject(parsed.subjectQuery, subjects ?? []) : undefined;
  const fallbackId = subjectId ?? (subjects?.some((s) => s.id === pickedSubject) ? pickedSubject : subjects?.[0]?.id);
  const targetSubject = hashSubject ?? subjects?.find((s) => s.id === fallbackId);
  const unknownHash = parsed.subjectQuery !== undefined && !hashSubject;
  const effectiveDue = due || parsed.due_date || "";
  const canSubmit = parsed.title.length > 0 && !!targetSubject && !unknownHash && !create.isPending;

  function ignore(field: QuickField) {
    setIgnored((s) => new Set(s).add(field));
    inputRef.current?.focus();
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!canSubmit || !targetSubject) return;
    create.mutate(
      {
        subject_id: targetSubject.id,
        title: parsed.title,
        due_date: effectiveDue || null,
        ...(parsed.priority ? { priority: parsed.priority } : {}),
        ...(parsed.estimate_minutes ? { estimate_minutes: parsed.estimate_minutes } : {}),
      },
      {
        onSuccess: () => {
          if (!subjectId) localStorage.setItem(LAST_SUBJECT_KEY, targetSubject.id);
          setText("");
          setDue("");
          setIgnored(new Set());
          inputRef.current?.focus();
        },
      },
    );
  }

  if (subjects && subjects.length === 0 && !subjectId) return null;

  const chips: { field: QuickField; label: string; tone?: string }[] = [];
  for (const t of parsed.tokens) {
    if (t.field === "subject")
      chips.push(
        hashSubject
          ? { field: "subject", label: `📚 ${hashSubject.name}` }
          : { field: "subject", label: `No subject matches ${t.text}`, tone: "bg-red-50 text-red-700 ring-red-200" },
      );
    if (t.field === "due" && parsed.due_date)
      chips.push({ field: "due", label: `📅 ${dueLabel(parsed.due_date, today)}${due ? " (date box wins)" : ""}` });
    if (t.field === "priority" && parsed.priority) chips.push({ field: "priority", label: `⚡ ${PRIORITY_LABEL[parsed.priority]}` });
    if (t.field === "estimate" && parsed.estimate_minutes) chips.push({ field: "estimate", label: `⏱ ${formatMinutes(parsed.estimate_minutes)}` });
  }

  return (
    <form onSubmit={submit} className="mb-4">
      <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-2 shadow-sm focus-within:border-indigo-400 focus-within:ring-2 focus-within:ring-indigo-100">
        <span className="ml-1 text-xl leading-none" style={{ color: targetSubject?.color ?? color }} aria-hidden>
          +
        </span>
        <input
          ref={inputRef}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (!e.target.value) setIgnored(new Set());
          }}
          placeholder={subjectId ? "Add a task… try “tomorrow 30m”" : "Add a task… try “#subject friday !high”"}
          aria-label="New task"
          aria-describedby="quickadd-preview"
          maxLength={300}
          enterKeyHint="done"
          autoComplete="off"
          className="min-w-0 flex-1 bg-transparent py-1.5 text-base outline-none placeholder:text-slate-400 md:text-sm"
        />
        <input
          type="date"
          value={due}
          onChange={(e) => setDue(e.target.value)}
          aria-label="Due date (optional)"
          className={`w-[8.5rem] shrink-0 rounded-lg border border-slate-200 px-2 py-1 text-sm max-sm:hidden ${due ? "text-slate-700" : "text-slate-400"}`}
        />
        <button
          type="submit"
          disabled={!canSubmit}
          className="shrink-0 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white disabled:bg-slate-200 disabled:text-slate-400"
        >
          Add
        </button>
      </div>

      <div id="quickadd-preview" aria-live="polite" className="mt-1.5 flex flex-wrap items-center gap-1.5 px-1 text-xs">
        {!subjectId && !hashSubject && subjects && subjects.length > 0 && (
          <select
            value={fallbackId ?? ""}
            onChange={(e) => setPickedSubject(e.target.value)}
            aria-label="Subject"
            className="rounded-full border border-slate-200 bg-white py-0.5 pr-6 pl-2 text-xs text-slate-600"
          >
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                📚 {s.name}
              </option>
            ))}
          </select>
        )}
        {chips.map((c) => (
          <span key={c.field} className={`inline-flex items-center gap-1 rounded-full py-0.5 pr-1 pl-2 ring-1 ${c.tone ?? "bg-indigo-50 text-indigo-700 ring-indigo-100"}`}>
            {c.label}
            <button
              type="button"
              onClick={() => ignore(c.field)}
              aria-label={`Keep "${parsed.tokens.find((t) => t.field === c.field)?.text}" as text`}
              title="Keep as text"
              className="rounded-full px-1 opacity-60 hover:bg-white hover:opacity-100"
            >
              ✕
            </button>
          </span>
        ))}
        {text && chips.length > 0 && parsed.title && <span className="truncate text-slate-500">→ “{parsed.title}”</span>}
        <button
          type="button"
          onClick={() => setShowHelp((v) => !v)}
          aria-expanded={showHelp}
          className="ml-auto text-slate-400 hover:text-slate-700"
        >
          Shortcuts
        </button>
      </div>
      {showHelp && (
        <div className="mt-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
          <ul className="grid gap-1 sm:grid-cols-2">
            <li>
              <b>#py</b> subject (start of its name)
            </li>
            <li>
              <b>today</b>, <b>tomorrow</b>, <b>fri</b>, <b>next mon</b>
            </li>
            <li>
              <b>in 3 days</b>, <b>next week</b>, <b>dec 30</b>
            </li>
            <li>
              <b>!high</b> / <b>!!</b>, <b>!low</b>
            </li>
            <li>
              <b>30m</b>, <b>1h</b>, <b>1h30m</b> estimate
            </li>
            <li>Tap ✕ on a chip to keep the words in the title</li>
          </ul>
        </div>
      )}
      {create.error && <p className="mt-1 text-sm text-red-600">{create.error.message}</p>}
    </form>
  );
}
