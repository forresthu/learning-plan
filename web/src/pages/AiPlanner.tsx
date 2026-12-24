// "Plan with AI": describe what to learn → Gemini drafts tasks → review and edit → save.
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import {
  ALL_DAYS,
  PLAN_LEVELS,
  planRequest,
  scheduleTasks,
  type DraftTask,
  type PlanDraft,
  type PlanRequest,
  type ScheduleOptions,
} from "../../../shared/planner";
import { Button, EmptyState, ErrorText, Field, Input, Textarea } from "../components/ui";
import { ApiRequestError } from "../lib/api";
import { formatDate, formatMinutes, useToday } from "../lib/dates";
import { useAiStatus, useGeneratePlan, useSavePlan, useSubject } from "../lib/queries";

const DRAFT_KEY = "lp_ai_draft";
const DAY_LABELS = ["S", "M", "T", "W", "T", "F", "S"];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

interface FormState {
  subject: string;
  level: "" | (typeof PLAN_LEVELS)[number];
  goal: string;
  playlist_url: string;
  textbook: string;
  notes: string;
  start_date: string;
  due_date: string;
  time_unit: "day" | "week";
  time_amount: string;
  study_days: number[];
}

/** Draft plus the settings it was scheduled with, kept in sessionStorage so a reload doesn't lose it. */
interface Saved {
  draft: PlanDraft;
  options: ScheduleOptions;
  subjectId: string | null;
}

function loadSaved(subjectId: string | null): Saved | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? "null") as Saved | null;
    return s && s.subjectId === subjectId ? s : null;
  } catch {
    return null;
  }
}

export default function AiPlanner() {
  const [params] = useSearchParams();
  const subjectId = params.get("subject");
  const existing = useSubject(subjectId ?? "");
  const status = useAiStatus();
  const [saved, setSaved] = useState<Saved | null>(() => loadSaved(subjectId));

  useEffect(() => {
    if (saved) sessionStorage.setItem(DRAFT_KEY, JSON.stringify(saved));
    else sessionStorage.removeItem(DRAFT_KEY);
  }, [saved]);

  // Show the top of the page when switching between the form and the review.
  const hasDraft = !!saved;
  useEffect(() => {
    document.querySelector("main")?.scrollTo({ top: 0 });
  }, [hasDraft]);

  const existingName = subjectId ? existing.data?.name : undefined;

  return (
    <section className="mx-auto max-w-2xl">
      <div className="mb-4">
        <Link to={subjectId ? `/subjects/${subjectId}` : "/subjects"} className="text-sm text-slate-500 hover:text-slate-700">
          ← {subjectId ? (existingName ?? "Subject") : "Subjects"}
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">✨ Plan with AI</h1>
        <p className="text-sm text-slate-500">
          {saved ? "Review the plan. Nothing is saved until you press Save." : existingName ? `Add AI-planned tasks to ${existingName}.` : "Describe what you want to learn and the AI drafts a schedule for you to review."}
        </p>
      </div>

      {status.data && !status.data.enabled ? (
        <EmptyState title="The AI assistant isn't set up yet">
          <p>
            Add a Gemini API key to the server (<code>GEMINI_API_KEY</code>). See <code>docs/ai-planner.md</code>.
          </p>
        </EmptyState>
      ) : saved ? (
        <Review saved={saved} setSaved={setSaved} subjectId={subjectId} existingName={existingName} />
      ) : (
        <PlanForm subjectName={existingName} onDraft={setSaved} subjectId={subjectId} usage={status.data} />
      )}
    </section>
  );
}

// --- Step 1: the form ----------------------------------------------------------

function PlanForm({
  subjectName,
  subjectId,
  onDraft,
  usage,
}: {
  subjectName?: string;
  subjectId: string | null;
  onDraft: (s: Saved) => void;
  usage?: { limit: number; used_today: number; app_limit_reached: boolean };
}) {
  const today = useToday();
  const [f, setF] = useState<FormState>(() => ({
    subject: "",
    level: "",
    goal: "",
    playlist_url: "",
    textbook: "",
    notes: "",
    start_date: today,
    due_date: "",
    time_unit: "week",
    time_amount: "5",
    study_days: [...ALL_DAYS],
  }));
  const [issues, setIssues] = useState<Record<string, string>>({});
  const generate = useGeneratePlan();

  // When adding to an existing subject, start from its name.
  useEffect(() => {
    if (subjectName) setF((s) => (s.subject ? s : { ...s, subject: subjectName }));
  }, [subjectName]);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((s) => ({ ...s, [k]: v }));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const input: PlanRequest = {
      subject: f.subject,
      level: f.level || undefined,
      goal: f.goal,
      playlist_url: f.playlist_url,
      textbook: f.textbook,
      notes: f.notes,
      start_date: f.start_date,
      due_date: f.due_date || undefined,
      time_unit: f.time_unit,
      time_amount: f.time_amount ? Number(f.time_amount) : undefined,
      study_days: f.study_days,
    };
    const check = planRequest.safeParse(input);
    if (!check.success) {
      setIssues(Object.fromEntries(check.error.issues.map((i) => [String(i.path[0] ?? "form"), i.message])));
      return;
    }
    setIssues({});
    generate.mutate(input, {
      onSuccess: (draft) =>
        onDraft({
          draft,
          subjectId,
          options: { start_date: f.start_date, due_date: f.due_date || null, time_unit: f.time_unit, time_amount: input.time_amount ?? null, study_days: f.study_days },
        }),
      onError: (err) => {
        const body = err instanceof ApiRequestError ? err : null;
        if (body?.status === 400) setIssues({ form: err.message });
      },
    });
  };

  const toggleDay = (d: number) =>
    set("study_days", f.study_days.includes(d) ? f.study_days.filter((x) => x !== d) : [...f.study_days, d].sort());

  const remaining = usage ? (usage.app_limit_reached ? 0 : Math.max(0, usage.limit - usage.used_today)) : null;

  return (
    <form onSubmit={submit} className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5" noValidate>
      <Field label="What do you want to learn?" error={issues.subject}>
        <Input value={f.subject} onChange={(e) => set("subject", e.target.value)} placeholder="e.g. Organic chemistry, Spanish, Linear algebra" autoFocus={!subjectName} maxLength={200} />
      </Field>

      <div className="grid gap-x-4 sm:grid-cols-2">
        <Field label="Your level">
          <select
            value={f.level}
            onChange={(e) => set("level", e.target.value as FormState["level"])}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base md:text-sm"
          >
            <option value="">Not specified</option>
            {PLAN_LEVELS.map((l) => (
              <option key={l} value={l}>
                {l[0].toUpperCase() + l.slice(1)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Exam or goal (optional)">
          <Input value={f.goal} onChange={(e) => set("goal", e.target.value)} placeholder="e.g. MCAT, AP Biology 5, B2 level" maxLength={300} />
        </Field>
      </div>

      <Field label="YouTube playlist (optional)" error={issues.playlist_url} hint="The AI plans tasks around its videos and links each video to its task.">
        <Input type="url" inputMode="url" value={f.playlist_url} onChange={(e) => set("playlist_url", e.target.value)} placeholder="https://www.youtube.com/playlist?list=…" maxLength={500} />
      </Field>
      <Field label="Textbook (optional)" hint="Title, author and edition. The AI follows its chapters.">
        <Input value={f.textbook} onChange={(e) => set("textbook", e.target.value)} placeholder="e.g. Campbell Biology, 12th edition" maxLength={300} />
      </Field>

      <fieldset className="mb-4 rounded-lg border border-slate-200 p-3">
        <legend className="px-1 text-sm font-medium text-slate-700">Schedule</legend>
        <div className="grid grid-cols-2 gap-x-4">
          <Field label="Start" error={issues.start_date}>
            <Input type="date" value={f.start_date} onChange={(e) => set("start_date", e.target.value)} />
          </Field>
          <Field label="Finish by" error={issues.due_date}>
            <Input type="date" value={f.due_date} min={f.start_date} onChange={(e) => set("due_date", e.target.value)} />
          </Field>
        </div>
        <Field label="Study time" error={issues.time_amount}>
          <div className="flex gap-2">
            <Input
              type="number"
              inputMode="decimal"
              min={0}
              step={0.5}
              value={f.time_amount}
              onChange={(e) => set("time_amount", e.target.value)}
              className="w-24"
              aria-label="Hours"
            />
            <select
              value={f.time_unit}
              onChange={(e) => set("time_unit", e.target.value as "day" | "week")}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-base md:text-sm"
              aria-label="Per"
            >
              <option value="week">hours per week</option>
              <option value="day">hours per study day</option>
            </select>
          </div>
        </Field>
        <div className="mb-1">
          <span className="mb-1 block text-sm font-medium text-slate-700">Study days</span>
          <div className="flex gap-1.5" role="group" aria-label="Study days">
            {DAY_LABELS.map((l, d) => {
              const on = f.study_days.includes(d);
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  aria-label={DAY_NAMES[d]}
                  onClick={() => toggleDay(d)}
                  className={`h-9 w-9 rounded-full text-sm font-medium ${on ? "bg-indigo-600 text-white" : "border border-slate-300 bg-white text-slate-500"}`}
                >
                  {l}
                </button>
              );
            })}
          </div>
          {issues.study_days && <span className="mt-1 block text-xs text-red-600">{issues.study_days}</span>}
        </div>
        <p className="mt-2 text-xs text-slate-500">Give a finish date, a study time, or both.</p>
      </fieldset>

      <Field label="Anything else? (optional)" hint="What you already know, topics to focus on or skip, preferred style…">
        <Textarea rows={3} value={f.notes} onChange={(e) => set("notes", e.target.value)} maxLength={2000} />
      </Field>

      {issues.form && <ErrorText error={issues.form} />}
      <ErrorText error={generate.error && !issues.form ? generate.error : null} />

      <Button type="submit" variant="primary" className="w-full" disabled={generate.isPending || remaining === 0}>
        {generate.isPending ? "Creating your plan… (up to a minute)" : "Create plan"}
      </Button>
      <p className="mt-3 text-center text-xs text-slate-500">
        What you enter here is sent to Google Gemini to draft the plan, so leave out anything private.{" "}
        <a href="/privacy.html" className="underline hover:text-slate-700">
          Privacy Policy
        </a>
      </p>
      {remaining != null && <p className="mt-2 text-center text-xs text-slate-400">{usage?.app_limit_reached ? "The app has reached its limit of AI plans for today. Try again tomorrow." : remaining === 0 ? "You've used today's AI plans." : `${remaining} AI ${remaining === 1 ? "plan" : "plans"} left today`}</p>}
    </form>
  );
}

// --- Step 2: review ----------------------------------------------------------------

function Review({
  saved,
  setSaved,
  subjectId,
  existingName,
}: {
  saved: Saved;
  setSaved: (s: Saved | null) => void;
  subjectId: string | null;
  existingName?: string;
}) {
  const today = useToday();
  const navigate = useNavigate();
  const save = useSavePlan();
  const { draft, options } = saved;
  const [datesStale, setDatesStale] = useState(false);
  const [openKey, setOpenKey] = useState<string | null>(null);

  const update = (patch: Partial<PlanDraft>) => setSaved({ ...saved, draft: { ...draft, ...patch } });
  const setTasks = (tasks: DraftTask[], stale = true) => {
    update({ tasks });
    if (stale) setDatesStale(true);
  };
  const patchTask = (key: string, patch: Partial<DraftTask>) => update({ tasks: draft.tasks.map((t) => (t.key === key ? { ...t, ...patch } : t)) });

  const total = useMemo(() => draft.tasks.reduce((s, t) => s + (t.estimate_minutes || 0), 0), [draft.tasks]);
  const lastDue = draft.tasks.reduce<string | null>((m, t) => (t.due_date && (!m || t.due_date > m) ? t.due_date : m), null);

  const reschedule = () => {
    const { tasks, summary } = scheduleTasks(draft.tasks, options);
    update({ tasks, schedule: summary });
    setDatesStale(false);
  };

  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= draft.tasks.length) return;
    const next = [...draft.tasks];
    [next[i], next[j]] = [next[j], next[i]];
    setTasks(next);
  };

  const addTask = () => {
    const key = `n${Date.now()}`;
    const last = draft.tasks[draft.tasks.length - 1];
    setTasks([...draft.tasks, { key, title: "New task", notes: "", estimate_minutes: 60, start_date: last?.due_date ?? null, due_date: last?.due_date ?? null, links: [] }]);
    setOpenKey(key);
  };

  const onSave = () =>
    save.mutate(
      {
        subject: subjectId ? { mode: "existing", id: subjectId } : { mode: "new", name: draft.subject.name, description: draft.subject.description, target_date: options.due_date ?? null },
        tasks: draft.tasks.map((t) => ({
          title: t.title,
          notes: t.notes,
          estimate_minutes: t.estimate_minutes || null,
          start_date: t.start_date && t.due_date && t.start_date > t.due_date ? t.due_date : t.start_date,
          due_date: t.due_date,
          links: t.links,
        })),
        subject_links: draft.subject_links,
      },
      {
        onSuccess: (r) => {
          setSaved(null);
          navigate(`/subjects/${r.subject_id}`, { replace: true });
        },
      },
    );

  const invalid = draft.tasks.length === 0 || draft.tasks.some((t) => !t.title.trim()) || (!subjectId && !draft.subject.name.trim());

  return (
    <div>
      {draft.warnings.length > 0 && (
        <ul className="mb-4 space-y-1 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
          {draft.warnings.map((w, i) => (
            <li key={i}>⚠️ {w}</li>
          ))}
        </ul>
      )}

      <div className="mb-4 rounded-xl border border-slate-200 bg-white p-4">
        {subjectId ? (
          <p className="text-sm text-slate-600">
            Tasks will be added to <strong>{existingName ?? "this subject"}</strong>.
          </p>
        ) : (
          <>
            <Field label="Subject name">
              <Input value={draft.subject.name} maxLength={100} onChange={(e) => update({ subject: { ...draft.subject, name: e.target.value } })} />
            </Field>
            <Field label="Description">
              <Textarea rows={2} maxLength={2000} value={draft.subject.description} onChange={(e) => update({ subject: { ...draft.subject, description: e.target.value } })} />
            </Field>
          </>
        )}
        <p className="text-sm text-slate-600">
          <strong>{draft.tasks.length}</strong> tasks · <strong>{formatMinutes(total)}</strong> of study
          {lastDue && (
            <>
              {" "}
              · finishes <strong>{formatDate(lastDue, today)}</strong>
            </>
          )}
          {options.due_date && <> (due {formatDate(options.due_date, today)})</>}
        </p>
        {draft.subject_links.length > 0 && (
          <p className="mt-1 truncate text-sm text-slate-500">
            🔗 {draft.subject_links.map((l) => l.title).join(", ")}
          </p>
        )}
      </div>

      {datesStale && (
        <div className="mb-3 flex items-center justify-between gap-2 rounded-lg bg-indigo-50 p-3 text-sm text-indigo-800">
          <span>Tasks changed. Recalculate dates to fit your schedule?</span>
          <Button variant="primary" className="shrink-0 px-3 py-1.5" onClick={reschedule}>
            Recalculate
          </Button>
        </div>
      )}

      <ol className="mb-3 space-y-2">
        {draft.tasks.map((t, i) => (
          <li key={t.key} className="rounded-xl border border-slate-200 bg-white">
            <div className="flex items-start gap-2 p-3">
              <span className="mt-2 w-6 shrink-0 text-right text-xs text-slate-400">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <input
                  value={t.title}
                  maxLength={200}
                  onChange={(e) => patchTask(t.key, { title: e.target.value })}
                  aria-label={`Task ${i + 1} title`}
                  className={`w-full rounded border-0 bg-transparent px-1 py-1 font-medium text-slate-900 focus:bg-slate-50 focus:ring-2 focus:ring-indigo-200 focus:outline-none ${t.title.trim() ? "" : "ring-2 ring-red-300"}`}
                />
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-xs text-slate-500">
                  <label className="flex items-center gap-1">
                    📅
                    <input
                      type="date"
                      value={t.due_date ?? ""}
                      onChange={(e) => patchTask(t.key, { due_date: e.target.value || null })}
                      aria-label={`Task ${i + 1} due date`}
                      className="rounded border border-slate-200 px-1 py-0.5 text-xs"
                    />
                  </label>
                  <label className="flex items-center gap-1">
                    ⏱
                    <input
                      type="number"
                      min={0}
                      step={5}
                      value={t.estimate_minutes}
                      onChange={(e) => {
                        patchTask(t.key, { estimate_minutes: Math.max(0, Math.round(Number(e.target.value) || 0)) });
                        setDatesStale(true);
                      }}
                      aria-label={`Task ${i + 1} minutes`}
                      className="w-16 rounded border border-slate-200 px-1 py-0.5 text-xs"
                    />
                    min
                  </label>
                  {t.links.length > 0 && <span>▶ {t.links.length} video{t.links.length > 1 ? "s" : ""}</span>}
                  <button type="button" className="text-indigo-600 hover:underline" onClick={() => setOpenKey(openKey === t.key ? null : t.key)}>
                    {openKey === t.key ? "Less" : "Details"}
                  </button>
                </div>
              </div>
              <div className="flex shrink-0 flex-col">
                <button type="button" className="px-2 text-slate-400 hover:text-slate-700 disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move task ${i + 1} up`}>
                  ▲
                </button>
                <button
                  type="button"
                  className="px-2 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                  disabled={i === draft.tasks.length - 1}
                  onClick={() => move(i, 1)}
                  aria-label={`Move task ${i + 1} down`}
                >
                  ▼
                </button>
              </div>
              <button
                type="button"
                className="mt-1 px-2 text-slate-400 hover:text-red-600"
                onClick={() => setTasks(draft.tasks.filter((x) => x.key !== t.key))}
                aria-label={`Remove task ${i + 1}`}
              >
                ✕
              </button>
            </div>
            {openKey === t.key && (
              <div className="border-t border-slate-100 px-3 pt-2 pb-3 sm:pl-11">
                <Textarea rows={3} value={t.notes} maxLength={20000} onChange={(e) => patchTask(t.key, { notes: e.target.value })} aria-label={`Task ${i + 1} notes`} placeholder="Notes" />
                {t.links.length > 0 && (
                  <ul className="mt-2 space-y-1 text-sm">
                    {t.links.map((l) => (
                      <li key={l.url} className="flex items-center gap-2">
                        <a href={l.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate text-indigo-600 hover:underline">
                          ▶ {l.title}
                        </a>
                        <button
                          type="button"
                          className="text-xs text-slate-400 hover:text-red-600"
                          onClick={() => patchTask(t.key, { links: t.links.filter((x) => x.url !== l.url) })}
                          aria-label={`Unlink ${l.title}`}
                        >
                          ✕
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {t.start_date && t.due_date && t.start_date !== t.due_date && (
                  <p className="mt-2 text-xs text-slate-500">
                    Starts {formatDate(t.start_date, today)}, due {formatDate(t.due_date, today)}
                  </p>
                )}
              </div>
            )}
          </li>
        ))}
      </ol>

      <Button variant="ghost" className="mb-6 w-full" onClick={addTask}>
        + Add a task
      </Button>

      <ErrorText error={save.error} />
      <div className="sticky bottom-2 flex gap-2 rounded-xl border border-slate-200 bg-white/95 p-3 shadow-sm backdrop-blur">
        <Button
          variant="ghost"
          onClick={() => {
            if (confirm("Discard this plan and start over?")) setSaved(null);
          }}
        >
          Start over
        </Button>
        <Button variant="primary" className="flex-1" disabled={invalid || save.isPending} onClick={onSave}>
          {save.isPending ? "Saving…" : `Save ${draft.tasks.length} tasks`}
        </Button>
      </div>
      <p className="mt-2 text-center text-xs text-slate-400">Drafted by {draft.model}. Check dates and details before saving.</p>
    </div>
  );
}

