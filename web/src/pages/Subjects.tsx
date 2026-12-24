import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import type { SubjectWithStats } from "../../../shared/types";
import SubjectCard from "../components/SubjectCard";
import SubjectSheet from "../components/SubjectSheet";
import { Button, EmptyState, ErrorText } from "../components/ui";
import { useSubjects } from "../lib/queries";

const SORT_KEY = "lp_subjects_sort";
const byName = (a: SubjectWithStats, b: SubjectWithStats) =>
  a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
// created_at is an ISO UTC string, so it sorts as text.
const byCreated = (a: SubjectWithStats, b: SubjectWithStats) =>
  a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0;

const sorts = {
  oldest: { label: "Oldest first", compare: byCreated },
  newest: { label: "Newest first", compare: (a, b) => byCreated(b, a) },
  name: { label: "Name (A–Z)", compare: byName },
  name_desc: { label: "Name (Z–A)", compare: (a, b) => byName(b, a) },
} satisfies Record<string, { label: string; compare: (a: SubjectWithStats, b: SubjectWithStats) => number }>;
type SortName = keyof typeof sorts;

function savedSort(): SortName {
  const saved = localStorage.getItem(SORT_KEY);
  return saved && Object.hasOwn(sorts, saved) ? (saved as SortName) : "oldest";
}

export default function Subjects() {
  const [params, setParams] = useSearchParams();
  const archived = params.get("archived") === "1";
  const { data, isLoading, error } = useSubjects(archived);
  const [creating, setCreating] = useState(false);
  const [sort, setSort] = useState(savedSort);
  const navigate = useNavigate();
  const subjects = useMemo(() => data && [...data].sort(sorts[sort].compare), [data, sort]);

  function changeSort(next: SortName) {
    setSort(next);
    localStorage.setItem(SORT_KEY, next);
  }

  return (
    <section>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{archived ? "Archived subjects" : "Subjects"}</h1>
        {!archived && (
          <div className="flex gap-2">
            <Button variant="ai" onClick={() => navigate("/plan/new")}>
              ✨ Plan with AI
            </Button>
            <Button onClick={() => setCreating(true)}>+ New</Button>
          </div>
        )}
      </div>

      <ErrorText error={error} />
      {isLoading && <p className="text-slate-500">Loading…</p>}

      {data && data.length === 0 && (
        archived ? (
          <EmptyState title="No archived subjects" />
        ) : (
          <EmptyState title="No subjects yet">
            <p className="mb-4">Create a subject for each thing you're learning, then add tasks to it.</p>
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="ai" onClick={() => navigate("/plan/new")}>
                ✨ Plan one with AI
              </Button>
              <Button onClick={() => setCreating(true)}>Create your first subject</Button>
            </div>
          </EmptyState>
        )
      )}

      {data && data.length > 1 && (
        <label className="mb-3 flex items-center justify-end gap-2 text-sm text-slate-500">
          Sort by
          <select
            value={sort}
            onChange={(e) => changeSort(e.target.value as SortName)}
            className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-700"
          >
            {Object.entries(sorts).map(([value, { label }]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {subjects?.map((s) => <SubjectCard key={s.id} subject={s} />)}
      </div>

      <div className="mt-6 text-center">
        <button
          type="button"
          onClick={() => setParams(archived ? {} : { archived: "1" })}
          className="text-sm text-slate-500 underline-offset-2 hover:text-slate-700 hover:underline"
        >
          {archived ? "← Back to active subjects" : "Show archived subjects"}
        </button>
      </div>

      <SubjectSheet open={creating} onClose={() => setCreating(false)} onCreated={(s) => navigate(`/subjects/${s.id}`)} />
    </section>
  );
}
