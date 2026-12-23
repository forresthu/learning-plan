import { Link } from "react-router";
import type { SubjectWithStats } from "../../../shared/types";
import { dueLabel, formatDate, useToday } from "../lib/dates";
import { subjectHealth } from "../../../shared/schedule";
import { HealthBadge, ProgressBar } from "./ui";

export function subjectProgress(s: SubjectWithStats) {
  const countable = s.stats.total - s.stats.skipped;
  return { countable, ratio: countable > 0 ? s.stats.done / countable : 0 };
}

export default function SubjectCard({ subject }: { subject: SubjectWithStats }) {
  const today = useToday();
  const { stats } = subject;
  const { countable, ratio } = subjectProgress(subject);
  const health = subjectHealth(stats);

  return (
    <Link
      to={`/subjects/${subject.id}`}
      className="block min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-slate-300 hover:shadow active:bg-slate-50"
    >
      <div className="mb-3 flex items-start gap-3">
        <span className="mt-1 h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: subject.color }} aria-hidden />
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold">{subject.name}</h3>
          {subject.description && <p className="line-clamp-1 text-sm text-slate-500">{subject.description}</p>}
        </div>
        {health.health !== "no_plan" && <HealthBadge health={health.health} label={health.label} />}
      </div>

      <ProgressBar value={ratio} color={subject.color} marker={health.expectedRatio} />

      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-slate-500">
        <span>
          {countable === 0 ? "No tasks yet" : `${stats.done} of ${countable} done · ${Math.round(ratio * 100)}%`}
        </span>
        <span className="flex flex-wrap gap-x-3">
          {stats.next_due_date && <span>Next: {dueLabel(stats.next_due_date, today)}</span>}
          {subject.target_date && <span>Target: {formatDate(subject.target_date, today)}</span>}
        </span>
      </div>
    </Link>
  );
}
