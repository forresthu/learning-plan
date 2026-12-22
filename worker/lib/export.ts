// Builds a complete, portable copy of one user's data (used by Export and by Drive backups).

export const EXPORT_FORMAT = "learning-plan-export";
export const EXPORT_VERSION = 1;

export interface ExportData {
  format: typeof EXPORT_FORMAT;
  version: number;
  exported_at: string;
  user: { email: string; name: string | null; timezone: string };
  subjects: Record<string, unknown>[];
  tasks: Record<string, unknown>[];
  materials: Record<string, unknown>[];
  task_materials: { task_id: string; material_id: string }[];
}

export async function buildExport(db: D1Database, userId: string): Promise<ExportData> {
  const [user, subjects, tasks, materials, links] = await db.batch([
    db.prepare("SELECT email, name, timezone FROM users WHERE id = ?").bind(userId),
    db
      .prepare(
        `SELECT id, name, description, color, icon, target_date, archived, sort_order, drive_folder_id, created_at, updated_at
           FROM subjects WHERE user_id = ? ORDER BY sort_order, created_at`,
      )
      .bind(userId),
    db
      .prepare(
        `SELECT id, subject_id, title, notes, start_date, due_date, estimate_minutes, priority, status, completed_at,
                sort_order, original_due_date, reschedule_count, created_at, updated_at
           FROM tasks WHERE user_id = ? ORDER BY subject_id, due_date IS NULL, due_date, created_at`,
      )
      .bind(userId),
    db
      .prepare(
        `SELECT id, subject_id, kind, title, url, drive_file_id, mime_type, size_bytes, description, created_at, updated_at
           FROM materials WHERE user_id = ? ORDER BY created_at`,
      )
      .bind(userId),
    db
      .prepare(
        `SELECT tm.task_id, tm.material_id FROM task_materials tm JOIN tasks t ON t.id = tm.task_id
          WHERE t.user_id = ? ORDER BY tm.task_id, tm.material_id`,
      )
      .bind(userId),
  ]);
  const u = user.results[0] as ExportData["user"];
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exported_at: new Date().toISOString(),
    user: { email: u.email, name: u.name, timezone: u.timezone },
    subjects: (subjects.results as Record<string, unknown>[]).map((s) => ({ ...s, archived: !!s.archived })),
    tasks: tasks.results as Record<string, unknown>[],
    materials: materials.results as Record<string, unknown>[],
    task_materials: links.results as ExportData["task_materials"],
  };
}

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = String(v);
  // Stop spreadsheet apps from running cell contents as formulas.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** One row per task, with the subject name and linked material titles; opens in Excel, Numbers and Sheets. */
export function tasksCsv(data: ExportData): string {
  const subjects = new Map(data.subjects.map((s) => [s.id as string, s.name as string]));
  const materials = new Map(data.materials.map((m) => [m.id as string, m]));
  const linksByTask = new Map<string, string[]>();
  for (const l of data.task_materials) {
    const m = materials.get(l.material_id);
    if (!m) continue;
    const list = linksByTask.get(l.task_id) ?? [];
    list.push(m.url ? `${m.title} (${m.url})` : String(m.title));
    linksByTask.set(l.task_id, list);
  }
  const header = ["Subject", "Task", "Status", "Priority", "Start date", "Due date", "Original due date", "Times rescheduled",
    "Estimate (min)", "Completed at", "Notes", "Materials"];
  const priority = { 1: "High", 2: "Normal", 3: "Low" } as Record<number, string>;
  const rows = data.tasks.map((t) => [
    subjects.get(t.subject_id as string) ?? "",
    t.title,
    t.status,
    priority[t.priority as number] ?? t.priority,
    t.start_date,
    t.due_date,
    t.original_due_date,
    t.reschedule_count,
    t.estimate_minutes,
    t.completed_at,
    t.notes,
    (linksByTask.get(t.id as string) ?? []).join("; "),
  ]);
  // BOM so Excel reads UTF-8 correctly.
  return "\uFEFF" + [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** Stable fingerprint of the data (ignores the export time) to tell whether anything changed. */
export async function exportHash(data: ExportData): Promise<string> {
  const { exported_at: _ignored, ...rest } = data;
  const bytes = new TextEncoder().encode(JSON.stringify(rest));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
