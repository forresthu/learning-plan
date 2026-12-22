import { addDays, daysBetween, todayIn } from "../../../shared/schedule";
import { useUser } from "./auth";

/** Today's date in the signed-in user's timezone. */
export function useToday(): string {
  return todayIn(useUser().timezone);
}

const fmtDay = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const fmtDayYear = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** 'YYYY-MM-DD' → "Mon, Dec 28" (adds the year when it isn't this year). */
export function formatDate(date: string, today?: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  return today && date.slice(0, 4) !== today.slice(0, 4) ? fmtDayYear.format(d) : fmtDay.format(d);
}

/** Friendly due label: "Today", "Tomorrow", "Yesterday", "3 days overdue", weekday names within a week, else a date. */
export function dueLabel(date: string, today: string): string {
  const diff = daysBetween(today, date);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  if (diff < 0) return `${-diff} days overdue`;
  if (diff < 7) return new Intl.DateTimeFormat(undefined, { weekday: "long", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
  return formatDate(date, today);
}

export function formatMinutes(min: number): string {
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export { addDays, daysBetween };
