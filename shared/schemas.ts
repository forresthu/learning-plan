// Request validation shared by the Worker (enforced) and the web client (form checks).
import { z } from "zod";

/** 'YYYY-MM-DD' that is a real calendar date. */
export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
  }, "Not a valid date");

const optionalText = (max: number) =>
  z
    .string()
    .max(max)
    .transform((s) => (s.trim() === "" ? null : s))
    .nullable()
    .optional();

export const SUBJECT_COLORS = [
  "#4f46e5", // indigo
  "#0ea5e9", // sky
  "#10b981", // emerald
  "#84cc16", // lime
  "#f59e0b", // amber
  "#f97316", // orange
  "#ef4444", // red
  "#ec4899", // pink
  "#a855f7", // purple
  "#64748b", // slate
] as const;

export const subjectCreate = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  description: optionalText(2000),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  target_date: isoDate.nullable().optional(),
});

export const subjectUpdate = subjectCreate.partial().extend({
  archived: z.boolean().optional(),
  sort_order: z.number().int().min(0).max(1_000_000).optional(),
});

export const TASK_STATUSES = ["todo", "in_progress", "done", "skipped"] as const;
export const taskStatus = z.enum(TASK_STATUSES);

const taskFields = z.object({
  subject_id: z.string().min(1).max(64),
  title: z.string().trim().min(1, "Title is required").max(200),
  notes: optionalText(20_000),
  start_date: isoDate.nullable().optional(),
  due_date: isoDate.nullable().optional(),
  estimate_minutes: z.number().int().min(0).max(100_000).nullable().optional(),
  priority: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  status: taskStatus.optional(),
});

const startBeforeDue = (t: { start_date?: string | null; due_date?: string | null }) =>
  !t.start_date || !t.due_date || t.start_date <= t.due_date;
const startBeforeDueMsg = { message: "Start date must be on or before the due date", path: ["start_date"] };

export const taskCreate = taskFields.refine(startBeforeDue, startBeforeDueMsg);
export const taskUpdate = taskFields.partial().refine(startBeforeDue, startBeforeDueMsg);

export const taskListQuery = z.object({
  subject: z.string().max(64).optional(),
  status: taskStatus.optional(),
  /** "1" = only tasks still to do (todo or in_progress). */
  open: z.literal("1").optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
});

/** Apply one action to many tasks: set a due date, shift due dates by N days, or set a status. */
export const taskBulk = z
  .object({
    ids: z.array(z.string().min(1).max(64)).min(1).max(500),
    due_date: isoDate.nullable().optional(),
    shift_days: z.number().int().min(-365).max(365).optional(),
    status: taskStatus.optional(),
  })
  .refine((b) => [b.due_date !== undefined, b.shift_days !== undefined, b.status !== undefined].filter(Boolean).length === 1, {
    message: "Give exactly one of due_date, shift_days or status",
  });

export type TaskBulk = z.input<typeof taskBulk>;

export type SubjectCreate = z.input<typeof subjectCreate>;
export type SubjectUpdate = z.input<typeof subjectUpdate>;
export type TaskCreate = z.input<typeof taskCreate>;
export type TaskUpdate = z.input<typeof taskUpdate>;
export type TaskStatus = z.infer<typeof taskStatus>;

const httpUrl = z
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
  }, "Enter a full web address starting with https://");

const materialCommon = {
  subject_id: z.string().min(1).max(64),
  /** Also link the new material to this task. */
  task_id: z.string().min(1).max(64).optional(),
  description: optionalText(2000),
};

export const materialCreate = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("link"), url: httpUrl, title: z.string().trim().max(200).optional(), ...materialCommon }),
  z.object({ kind: z.literal("drive_file"), drive_file_id: z.string().min(1).max(200), ...materialCommon }),
]);

/** Drive images that every browser can show, so they can be used in notes. SVG is left out: it can contain scripts. */
export const INLINE_IMAGE_TYPES: readonly string[] = ["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif", "image/bmp"];

export const materialUpdate = z.object({
  title: z.string().trim().min(1, "Title is required").max(200).optional(),
  description: optionalText(2000),
});

export const materialListQuery = z.object({
  subject: z.string().max(64).optional(),
  task: z.string().max(64).optional(),
});

export type MaterialCreate = z.input<typeof materialCreate>;
export type MaterialUpdate = z.input<typeof materialUpdate>;

export const searchQuery = z.object({
  q: z.string().trim().min(1, "Type something to search").max(200),
  type: z.enum(["subject", "task", "material"]).optional(),
  subject: z.string().max(64).optional(),
  archived: z.enum(["0", "1"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});
