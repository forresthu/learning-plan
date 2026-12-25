// AI plan builder: request/response shapes and the date scheduler.
// The scheduler is shared so the review screen can recalculate dates after edits
// without calling the AI again.
import { z } from "zod";
import { isoDate } from "./schemas";
import { addDays, daysBetween } from "./schedule";

export const PLAN_LEVELS = ["beginner", "intermediate", "advanced"] as const;
/** 0 = Sunday … 6 = Saturday (Date.getUTCDay()). */
export const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6] as const;
export const MAX_PLAN_TASKS = 150;

const optionalShort = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => (s === "" ? undefined : s))
    .optional();

/** The playlist id from a YouTube URL (or a bare id), or null. */
export function playlistIdFrom(input: string): string | null {
  const s = input.trim();
  if (/^[A-Za-z0-9_-]{10,64}$/.test(s)) return s;
  try {
    // Links are often pasted without https://.
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    if (!/(^|\.)youtube\.com$|(^|\.)youtu\.be$/.test(u.hostname)) return null;
    const id = u.searchParams.get("list");
    return id && /^[A-Za-z0-9_-]{10,64}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

/** What the user fills in on the "Create with AI" form. */
export const planRequest = z
  .object({
    subject: z.string().trim().min(1, "Tell the assistant what you want to learn").max(200),
    level: z.enum(PLAN_LEVELS).optional(),
    goal: optionalShort(300), // exam or goal, e.g. "AP Biology exam, score 5"
    playlist_url: optionalShort(500).refine((s) => !s || playlistIdFrom(s) !== null, {
      message: "Paste a YouTube playlist link (it contains list=…). Links to a single video or channel don't work.",
    }),
    textbook: optionalShort(300),
    notes: optionalShort(2000), // anything else: focus areas, what they already know
    start_date: isoDate,
    due_date: isoDate.optional(),
    /** Study time: minutes per study day, or hours per week. */
    time_unit: z.enum(["day", "week"]).default("week"),
    time_amount: z.number().min(0).max(168).optional(),
    study_days: z.array(z.number().int().min(0).max(6)).min(1, "Pick at least one study day").max(7).default([...ALL_DAYS]),
  })
  .refine((r) => !r.due_date || r.due_date >= r.start_date, { message: "Due date must be after the start date", path: ["due_date"] })
  .refine((r) => !!r.due_date || !!r.time_amount, {
    message: "Give a due date, a study time, or both",
    path: ["time_amount"],
  })
  .refine((r) => !r.due_date || daysBetween(r.start_date, r.due_date) <= 730, { message: "Plans can span at most 2 years", path: ["due_date"] })
  .refine((r) => r.time_unit !== "day" || (r.time_amount ?? 0) <= 16, { message: "At most 16 hours a day", path: ["time_amount"] });

export type PlanRequest = z.input<typeof planRequest>;
export type PlanRequestParsed = z.output<typeof planRequest>;

export interface PlanLink {
  url: string;
  title: string;
}

export interface DraftTask {
  /** Client-side key only. */
  key: string;
  title: string;
  notes: string;
  estimate_minutes: number;
  start_date: string | null;
  due_date: string | null;
  links: PlanLink[];
}

export interface PlanDraft {
  subject: { name: string; description: string };
  tasks: DraftTask[];
  /** Links for the whole subject (e.g. the playlist itself). */
  subject_links: PlanLink[];
  schedule: ScheduleSummary;
  /** Things the user should know (playlist not readable, plan too big for the time, …). */
  warnings: string[];
  model: string;
}

export interface ScheduleSummary {
  total_minutes: number;
  /** Study minutes available between start and due date, or null if no due date or no study time. */
  available_minutes: number | null;
  finish_date: string | null;
  /** "pack" = filled study days in order; "spread" = spread across the days up to the due date. */
  mode: "pack" | "spread";
  fits: boolean;
}

export interface ScheduleOptions {
  start_date: string;
  due_date?: string | null;
  time_unit: "day" | "week";
  time_amount?: number | null;
  study_days: number[];
}

/** Minutes of study on each study day, or null if the user gave no study time. */
export function minutesPerStudyDay(o: ScheduleOptions): number | null {
  if (!o.time_amount) return null;
  const days = Math.max(1, new Set(o.study_days).size);
  return o.time_unit === "day" ? Math.round(o.time_amount * 60) : Math.round((o.time_amount * 60) / days);
}

function isStudyDay(date: string, days: Set<number>) {
  return days.has(new Date(`${date}T00:00:00Z`).getUTCDay());
}

/** Study days from start to end inclusive. */
export function studyDaysBetween(start: string, end: string, days: number[]): string[] {
  const set = new Set(days);
  const out: string[] = [];
  for (let d = start; d <= end && out.length < 800; d = addDays(d, 1)) if (isStudyDay(d, set)) out.push(d);
  return out;
}

/**
 * Gives each task a start and due date, in order.
 * - With study time: fill each study day with that many minutes; a task is due the day it finishes.
 *   If that runs past the due date, spread the tasks across the study days up to the due date instead.
 * - With only a due date: spread the tasks across the study days, in proportion to their length.
 */
export function scheduleTasks<T extends { estimate_minutes: number }>(
  tasks: T[],
  o: ScheduleOptions,
): { tasks: (T & { start_date: string | null; due_date: string | null })[]; summary: ScheduleSummary } {
  const total = tasks.reduce((s, t) => s + Math.max(0, t.estimate_minutes), 0);
  const perDay = minutesPerStudyDay(o);
  const window = o.due_date ? studyDaysBetween(o.start_date, o.due_date, o.study_days) : null;
  const available = perDay != null && window ? perDay * window.length : null;

  if (tasks.length === 0) {
    return { tasks: [], summary: { total_minutes: 0, available_minutes: available, finish_date: null, mode: "pack", fits: true } };
  }

  if (perDay != null && perDay > 0) {
    const packed = pack(tasks, o, perDay);
    const finish = packed[packed.length - 1].due_date;
    if (!o.due_date || (finish && finish <= o.due_date)) {
      return { tasks: packed, summary: { total_minutes: total, available_minutes: available, finish_date: finish, mode: "pack", fits: true } };
    }
  }

  // Spread across the window (only a due date, or not enough time to pack before it).
  const days = window && window.length > 0 ? window : [o.due_date ?? o.start_date];
  const spread = spreadTasks(tasks, days, total);
  return {
    tasks: spread,
    summary: {
      total_minutes: total,
      available_minutes: available,
      finish_date: spread[spread.length - 1].due_date,
      mode: "spread",
      fits: available == null || total <= available,
    },
  };
}

function pack<T extends { estimate_minutes: number }>(tasks: T[], o: ScheduleOptions, perDay: number) {
  const set = new Set(o.study_days);
  let day = o.start_date;
  let guard = 0;
  while (!isStudyDay(day, set) && guard++ < 7) day = addDays(day, 1);
  let left = perDay; // minutes left on `day`
  const nextDay = () => {
    let g = 0;
    do day = addDays(day, 1);
    while (!isStudyDay(day, set) && g++ < 7);
    left = perDay;
  };
  return tasks.map((t) => {
    if (left <= 0) nextDay();
    const start = day;
    let need = Math.max(0, t.estimate_minutes);
    while (need > left) {
      need -= left;
      nextDay();
    }
    left -= need;
    return { ...t, start_date: start, due_date: day };
  });
}

function spreadTasks<T extends { estimate_minutes: number }>(tasks: T[], days: string[], total: number) {
  let cum = 0;
  const n = tasks.length;
  return tasks.map((t, i) => {
    const before = cum;
    cum += Math.max(0, t.estimate_minutes);
    // Fraction of the plan finished after this task; with no estimates, count tasks instead.
    const fStart = total > 0 ? before / total : i / n;
    const fEnd = total > 0 ? cum / total : (i + 1) / n;
    const startIdx = Math.min(days.length - 1, Math.floor(fStart * days.length));
    const endIdx = Math.min(days.length - 1, Math.max(startIdx, Math.ceil(fEnd * days.length) - 1));
    return { ...t, start_date: days[startIdx], due_date: days[endIdx] };
  });
}

// --- Saving a reviewed plan --------------------------------------------------

const httpsLink = z.object({
  url: z
    .string()
    .trim()
    .max(2000)
    .refine((s) => {
      try {
        const u = new URL(s);
        return u.protocol === "https:" || u.protocol === "http:";
      } catch {
        return false;
      }
    }, "Links must start with https://"),
  title: z.string().trim().min(1).max(200),
});

export const planSave = z.object({
  subject: z.discriminatedUnion("mode", [
    z.object({
      mode: z.literal("new"),
      name: z.string().trim().min(1, "Name is required").max(100),
      description: z.string().trim().max(2000).optional(),
      target_date: isoDate.nullable().optional(),
    }),
    z.object({ mode: z.literal("existing"), id: z.string().min(1).max(64) }),
  ]),
  tasks: z
    .array(
      z
        .object({
          title: z.string().trim().min(1, "Every task needs a title").max(200),
          notes: z.string().max(20_000).optional(),
          estimate_minutes: z.number().int().min(0).max(100_000).nullable().optional(),
          start_date: isoDate.nullable().optional(),
          due_date: isoDate.nullable().optional(),
          links: z.array(httpsLink).max(20).default([]),
        })
        .refine((t) => !t.start_date || !t.due_date || t.start_date <= t.due_date, {
          message: "Start date must be on or before the due date",
          path: ["start_date"],
        }),
    )
    .min(1, "Keep at least one task")
    .max(MAX_PLAN_TASKS),
  subject_links: z.array(httpsLink).max(20).default([]),
});

export type PlanSave = z.input<typeof planSave>;

export interface PlanSaveResult {
  subject_id: string;
  tasks_created: number;
  materials_created: number;
}

export interface AiStatus {
  /** False until GEMINI_API_KEY is set. */
  enabled: boolean;
  model: string;
  limit: number;
  used_today: number;
  /** Everyone together has used up the app's AI plans for today. */
  app_limit_reached: boolean;
}
