import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import SubjectCard from "../components/SubjectCard";
import SubjectSheet from "../components/SubjectSheet";
import { Button, EmptyState, ErrorText } from "../components/ui";
import { useSubjects } from "../lib/queries";

export default function Subjects() {
  const [params, setParams] = useSearchParams();
  const archived = params.get("archived") === "1";
  const { data, isLoading, error } = useSubjects(archived);
  const [creating, setCreating] = useState(false);
  const navigate = useNavigate();

  return (
    <section>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{archived ? "Archived subjects" : "Subjects"}</h1>
        {!archived && (
          <div className="flex gap-2">
            <Button onClick={() => navigate("/plan/new")}>✨ Plan with AI</Button>
            <Button variant="primary" onClick={() => setCreating(true)}>
              + New
            </Button>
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
              <Button variant="primary" onClick={() => setCreating(true)}>
                Create your first subject
              </Button>
              <Button onClick={() => navigate("/plan/new")}>✨ Plan one with AI</Button>
            </div>
          </EmptyState>
        )
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {data?.map((s) => <SubjectCard key={s.id} subject={s} />)}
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
