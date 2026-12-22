import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { HL_END, HL_START, type DriveContentHit, type SearchEntity, type SearchHit } from "../../../shared/types";
import { materialIcon } from "../components/Materials";
import TaskSheet from "../components/TaskSheet";
import { EmptyState, ErrorText } from "../components/ui";
import { dueLabel, useToday } from "../lib/dates";
import { useDriveContentSearch, useSearch, useSubjects, useTask } from "../lib/queries";

const RECENT_KEY = "lp_recent_searches";
const MAX_RECENT = 8;

function loadRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

function saveRecent(q: string) {
  const list = [q, ...loadRecent().filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, MAX_RECENT);
  localStorage.setItem(RECENT_KEY, JSON.stringify(list));
}

/** Renders text with HL_START/HL_END markers as <mark> elements (no HTML parsing involved). */
function Highlighted({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let rest = text;
  let key = 0;
  while (rest) {
    const start = rest.indexOf(HL_START);
    if (start === -1) {
      parts.push(rest);
      break;
    }
    const end = rest.indexOf(HL_END, start);
    if (start > 0) parts.push(rest.slice(0, start));
    const marked = rest.slice(start + 1, end === -1 ? undefined : end);
    parts.push(
      <mark key={key++} className="rounded-sm bg-amber-100 px-0.5 text-inherit">
        {marked}
      </mark>,
    );
    if (end === -1) break;
    rest = rest.slice(end + 1);
  }
  return <>{parts}</>;
}

const TABS: { type?: SearchEntity; label: string }[] = [
  { label: "All" },
  { type: "task", label: "Tasks" },
  { type: "material", label: "Materials" },
  { type: "subject", label: "Subjects" },
];

const STATUS_LABEL: Record<string, string> = { todo: "To do", in_progress: "In progress", done: "Done", skipped: "Skipped" };

export default function Search() {
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const type = (params.get("type") as SearchEntity | null) ?? undefined;
  const subject = params.get("subject") ?? undefined;
  const archived = params.get("archived") === "1";

  const [text, setText] = useState(q);
  const [recent, setRecent] = useState(loadRecent);
  const [openTaskId, setOpenTaskId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const today = useToday();
  const qc = useQueryClient();

  const { data: subjects } = useSubjects(archived);
  const search = useSearch({ q, type, subject, archived });
  const driveSearch = useDriveContentSearch(q, type === undefined || type === "material");
  const openTask = useTask(openTaskId);

  function update(next: Record<string, string | undefined>) {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    setParams(p, { replace: true });
  }

  // Follow the URL when it changes from outside (back/forward, a recent-search tap).
  useEffect(() => setText(q), [q]);

  // Search as you type, after a short pause.
  useEffect(() => {
    const t = text.trim();
    if (t === q) return;
    const id = setTimeout(() => update({ q: t || undefined }), 250);
    return () => clearTimeout(id);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps

  // Remember a search once it has produced results and the user has paused on it.
  useEffect(() => {
    if (!q || !search.data || search.data.query !== q || search.data.hits.length === 0) return;
    const id = setTimeout(() => {
      saveRecent(q);
      setRecent(loadRecent());
    }, 1500);
    return () => clearTimeout(id);
  }, [q, search.data]);

  const data = search.data; // while the next results load, the previous ones stay (dimmed)
  const counts = data?.counts ?? { task: 0, material: 0, subject: 0 };
  const total = counts.task + counts.material + counts.subject;
  const hitIds = new Set(data?.hits.filter((h) => h.type === "material").map((h) => h.id));
  const driveOnly = (driveSearch.data ?? []).filter((d) => !hitIds.has(d.material_id));

  return (
    <section>
      <h1 className="mb-3 text-2xl font-semibold">Search</h1>

      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          update({ q: text.trim() || undefined });
          inputRef.current?.blur(); // closes the phone keyboard
        }}
        className="relative mb-3"
      >
        <span aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-400">
          🔍
        </span>
        <input
          ref={inputRef}
          type="search"
          enterKeyHint="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Search tasks, notes, materials…"
          aria-label="Search"
          autoFocus={!q}
          maxLength={200}
          className="w-full rounded-xl border border-slate-300 bg-white py-3 pr-10 pl-10 text-base shadow-sm
                     focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 focus:outline-none
                     [&::-webkit-search-cancel-button]:hidden"
        />
        {text && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setText("");
              update({ q: undefined });
              inputRef.current?.focus();
            }}
            className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            ✕
          </button>
        )}
      </form>

      {q && (
        <>
          <div className="mb-2 flex gap-1 overflow-x-auto" role="tablist" aria-label="Result type">
            {TABS.map((t) => {
              const n = t.type ? counts[t.type] : total;
              const active = type === t.type;
              return (
                <button
                  key={t.label}
                  role="tab"
                  aria-selected={active}
                  onClick={() => update({ type: t.type })}
                  className={`shrink-0 rounded-full px-3 py-1.5 text-sm ${active ? "bg-indigo-600 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"}`}
                >
                  {t.label} <span className={active ? "text-indigo-100" : "text-slate-400"}>{n}</span>
                </button>
              );
            })}
          </div>
          <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
            <select
              value={subject ?? ""}
              onChange={(e) => update({ subject: e.target.value || undefined })}
              aria-label="Filter by subject"
              className="max-w-[60%] rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
            >
              <option value="">All subjects</option>
              {subjects?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.archived ? " (archived)" : ""}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-1.5 text-slate-600">
              <input type="checkbox" checked={archived} onChange={(e) => update({ archived: e.target.checked ? "1" : undefined })} />
              Include archived
            </label>
            {search.isFetching && <span className="text-xs text-slate-400">Searching…</span>}
          </div>
        </>
      )}

      <ErrorText error={search.error} />

      {!q ? (
        <Intro
          recent={recent}
          onPick={(r) => {
            setText(r);
            update({ q: r });
          }}
          onClear={() => {
            localStorage.removeItem(RECENT_KEY);
            setRecent([]);
          }}
        />
      ) : data && data.hits.length === 0 && driveOnly.length === 0 && !search.isFetching ? (
        <EmptyState title={`No results for "${q}"`}>
          {subject || type || !archived ? (
            <p>Try removing filters{!archived ? ", including archived subjects," : ""} or searching for fewer words.</p>
          ) : (
            <p>Try fewer words, or the start of a word.</p>
          )}
        </EmptyState>
      ) : (
        <>
          {data && data.hits.length > 0 && (
            <ul className={`divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white ${search.isPlaceholderData ? "opacity-60" : ""}`}>
              {data.hits.map((h) => (
                <ResultRow key={`${h.type}-${h.id}`} hit={h} today={today} onOpenTask={setOpenTaskId} showType={!type} />
              ))}
            </ul>
          )}
          {data && data.hits.length >= 50 && <p className="mt-2 text-center text-xs text-slate-500">Showing the top 50. Add words to narrow it down.</p>}

          {driveOnly.length > 0 && <DriveResults hits={driveOnly} />}
        </>
      )}

      <TaskSheet
        open={openTaskId !== null && !!openTask.data}
        task={openTask.data}
        onClose={() => {
          setOpenTaskId(null);
          void qc.invalidateQueries({ queryKey: ["search"] }); // the task may have been renamed or deleted
        }}
      />
      <ErrorText error={openTask.error} />
    </section>
  );
}

function Intro({ recent, onPick, onClear }: { recent: string[]; onPick: (q: string) => void; onClear: () => void }) {
  return (
    <div>
      {recent.length > 0 && (
        <div className="mb-6">
          <div className="mb-2 flex items-center justify-between px-1">
            <h2 className="text-sm font-semibold text-slate-600">Recent</h2>
            <button type="button" onClick={onClear} className="text-xs text-slate-500 hover:text-slate-800">
              Clear
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {recent.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => onPick(r)}
                className="rounded-full bg-white px-3 py-1.5 text-sm text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
              >
                {r}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
        <p className="mb-2 font-medium text-slate-700">Searches task titles and notes, materials and subjects.</p>
        <ul className="list-inside list-disc space-y-1">
          <li>
            Matches the start of words: <code className="rounded bg-slate-100 px-1">func</code> finds "functions".
          </li>
          <li>
            Use quotes for an exact phrase: <code className="rounded bg-slate-100 px-1">"list comprehension"</code>
          </li>
          <li>
            Put a minus before a word to leave it out: <code className="rounded bg-slate-100 px-1">python -django</code>
          </li>
          <li>Text inside your uploaded Drive files is searched too.</li>
        </ul>
        <p className="mt-3 hidden text-xs text-slate-500 md:block">
          Tip: press <kbd className="rounded border border-slate-300 px-1">/</kbd> anywhere to jump here.
        </p>
      </div>
    </div>
  );
}

function SubjectTag({ subject }: { subject: SearchHit["subject"] }) {
  if (!subject) return null;
  return (
    <span className="inline-flex min-w-0 items-center gap-1">
      <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: subject.color }} />
      <span className="truncate">
        {subject.name}
        {subject.archived ? " (archived)" : ""}
      </span>
    </span>
  );
}

function ResultRow({ hit: h, today, onOpenTask, showType }: { hit: SearchHit; today: string; onOpenTask: (id: string) => void; showType: boolean }) {
  const finished = h.status === "done" || h.status === "skipped";
  const overdue = h.type === "task" && !finished && h.due_date && h.due_date < today;

  const body = (
    <>
      <span aria-hidden className="mt-0.5 w-6 shrink-0 text-center text-lg leading-none">
        {h.type === "task" ? (finished ? "✅" : "⭕") : h.type === "material" ? materialIcon({ kind: h.kind as "link", mime_type: h.mime_type ?? null }) : "📚"}
      </span>
      <span className="min-w-0 flex-1">
        <span className={`block truncate text-sm font-medium ${finished ? "text-slate-500 line-through" : "text-slate-900"}`}>
          <Highlighted text={h.title} />
        </span>
        {h.snippet && (
          <span className="mt-0.5 line-clamp-2 block text-sm text-slate-600">
            <Highlighted text={h.snippet} />
          </span>
        )}
        <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
          {showType && <span className="font-medium uppercase tracking-wide text-slate-400">{h.type}</span>}
          {h.type !== "subject" && <SubjectTag subject={h.subject} />}
          {h.type === "task" && finished && <span>{STATUS_LABEL[h.status!]}</span>}
          {h.type === "task" && !finished && h.due_date && (
            <span className={overdue ? "font-medium text-red-600" : ""}>{dueLabel(h.due_date, today)}</span>
          )}
          {h.type === "material" && h.url && <span className="truncate">{h.kind === "link" ? safeHost(h.url) : "Google Drive"}</span>}
        </span>
      </span>
    </>
  );

  const cls = "flex w-full items-start gap-3 px-3 py-3 text-left hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none";
  return (
    <li>
      {h.type === "task" ? (
        <button type="button" className={cls} onClick={() => onOpenTask(h.id)}>
          {body}
        </button>
      ) : h.type === "subject" ? (
        <Link to={`/subjects/${h.id}`} className={cls}>
          {body}
        </Link>
      ) : h.url ? (
        <a href={h.url} target="_blank" rel="noopener noreferrer" className={cls}>
          {body}
        </a>
      ) : (
        <div className={cls}>{body}</div>
      )}
    </li>
  );
}

function safeHost(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function DriveResults({ hits }: { hits: DriveContentHit[] }) {
  return (
    <div className="mt-6">
      <h2 className="mb-1 px-1 text-sm font-semibold text-slate-600">Found inside Drive files</h2>
      <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white">
        {hits.map((d) => (
          <li key={d.material_id}>
            <a
              href={d.url ?? "#"}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-start gap-3 px-3 py-3 hover:bg-slate-50"
            >
              <span aria-hidden className="mt-0.5 w-6 shrink-0 text-center text-lg leading-none">
                {materialIcon({ kind: "drive_file", mime_type: d.mime_type })}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-slate-900">{d.title}</span>
                <span className="mt-1 flex items-center gap-2 text-xs text-slate-500">
                  <SubjectTag subject={d.subject ? { ...d.subject, archived: false } : null} />
                  <span>Google Drive</span>
                </span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
