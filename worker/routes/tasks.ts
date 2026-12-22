import { Hono } from "hono";
import type { ApiError, Task } from "../../shared/types";
import { taskBulk, taskCreate, taskListQuery, taskUpdate } from "../../shared/schemas";
import { addDays } from "../../shared/schedule";
import type { AppEnv } from "../types";
import { nowIso, parseJson, parseValue, updateClause } from "../lib/validate";

const TASK_COLS = `id, subject_id, title, notes, start_date, due_date, estimate_minutes, priority, status,
  completed_at, sort_order, original_due_date, reschedule_count, created_at, updated_at`;
// For SELECTs only (RETURNING can only read the modified table).
const TASK_LIST_COLS = `${TASK_COLS}, (SELECT COUNT(*) FROM task_materials tm WHERE tm.task_id = tasks.id) AS material_count`;

const UPDATABLE = [
  "subject_id",
  "title",
  "notes",
  "start_date",
  "due_date",
  "estimate_minutes",
  "priority",
  "status",
  "completed_at",
  "original_due_date",
  "reschedule_count",
] as const;

/** Adds the derived fields to a patch: slip tracking for due-date moves and completed_at for status changes. */
function withTracking(current: Task, d: Record<string, unknown>) {
  // Remember the first due date and count every move of an existing due date.
  // Giving an undated task its first date isn't a slip.
  if ("due_date" in d && current.due_date && d.due_date !== current.due_date) {
    d.original_due_date = current.original_due_date ?? current.due_date;
    d.reschedule_count = current.reschedule_count + 1;
  }
  if (d.status && d.status !== current.status) {
    d.completed_at = d.status === "done" ? nowIso() : null;
  }
  return d;
}

export const tasks = new Hono<AppEnv>();

async function subjectOwned(db: D1Database, subjectId: string, userId: string) {
  return !!(await db.prepare("SELECT 1 FROM subjects WHERE id = ? AND user_id = ?").bind(subjectId, userId).first());
}

/**
 * GET /api/tasks?subject=&status=&from=&to=
 * from/to filter on due_date (inclusive). Ordered by due date (undated last), then priority.
 */
tasks.get("/", async (c) => {
  const q = parseValue(c, taskListQuery, c.req.query());
  if (!q.ok) return q.response;
  const user = c.get("user");
  const where = ["user_id = ?"];
  const binds: unknown[] = [user.id];
  if (q.data.subject) {
    where.push("subject_id = ?");
    binds.push(q.data.subject);
  }
  if (q.data.open) {
    where.push("status IN ('todo', 'in_progress')");
  }
  if (q.data.status) {
    where.push("status = ?");
    binds.push(q.data.status);
  }
  if (q.data.from) {
    where.push("due_date >= ?");
    binds.push(q.data.from);
  }
  if (q.data.to) {
    where.push("due_date <= ?");
    binds.push(q.data.to);
  }
  const { results } = await c.env.DB.prepare(
    `SELECT ${TASK_LIST_COLS} FROM tasks WHERE ${where.join(" AND ")}
      ORDER BY due_date IS NULL, due_date, priority, sort_order, created_at LIMIT 2000`,
  )
    .bind(...binds)
    .all<Task>();
  return c.json<Task[]>(results);
});

tasks.get("/:id", async (c) => {
  const row = await c.env.DB.prepare(`SELECT ${TASK_LIST_COLS} FROM tasks WHERE id = ? AND user_id = ?`)
    .bind(c.req.param("id"), c.get("user").id)
    .first<Task>();
  if (!row) return c.json<ApiError>({ error: "Task not found" }, 404);
  return c.json<Task>(row);
});

tasks.post("/", async (c) => {
  const parsed = await parseJson(c, taskCreate);
  if (!parsed.ok) return parsed.response;
  const user = c.get("user");
  const d = parsed.data;
  const db = c.env.DB;
  if (!(await subjectOwned(db, d.subject_id, user.id))) {
    return c.json<ApiError>({ error: "Subject not found" }, 404);
  }
  const status = d.status ?? "todo";
  const row = await db
    .prepare(
      `INSERT INTO tasks (id, user_id, subject_id, title, notes, start_date, due_date, estimate_minutes,
                          priority, status, completed_at, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
               (SELECT COALESCE(MAX(sort_order), -1) + 1 FROM tasks WHERE subject_id = ?))
       RETURNING ${TASK_COLS}`,
    )
    .bind(
      crypto.randomUUID(),
      user.id,
      d.subject_id,
      d.title,
      d.notes ?? null,
      d.start_date ?? null,
      d.due_date ?? null,
      d.estimate_minutes ?? null,
      d.priority ?? 2,
      status,
      status === "done" ? nowIso() : null,
      d.subject_id,
    )
    .first<Task>();
  return c.json<Task>(row!, 201);
});

tasks.patch("/:id", async (c) => {
  const parsed = await parseJson(c, taskUpdate);
  if (!parsed.ok) return parsed.response;
  const user = c.get("user");
  const id = c.req.param("id");
  const db = c.env.DB;

  const current = await db
    .prepare(`SELECT ${TASK_COLS} FROM tasks WHERE id = ? AND user_id = ?`)
    .bind(id, user.id)
    .first<Task>();
  if (!current) return c.json<ApiError>({ error: "Task not found" }, 404);

  const d: Record<string, unknown> = { ...parsed.data };
  if (d.subject_id && d.subject_id !== current.subject_id && !(await subjectOwned(db, String(d.subject_id), user.id))) {
    return c.json<ApiError>({ error: "Subject not found" }, 404);
  }

  // The merged result must still have start <= due. Moving only the due date (e.g. dragging on the calendar)
  // before the start pulls the start back with it; an explicit conflicting start date is an error.
  const due = "due_date" in d ? (d.due_date as string | null) : current.due_date;
  if (!("start_date" in d) && current.start_date && due && current.start_date > due) d.start_date = due;
  const start = "start_date" in d ? (d.start_date as string | null) : current.start_date;
  if (start && due && start > due) {
    return c.json<ApiError>({ error: "Start date must be on or before the due date" }, 400);
  }

  withTracking(current, d);
  const { cols, values } = updateClause(d, UPDATABLE);
  // updateClause skips undefined but keeps null, so explicit clears (e.g. due_date: null) still apply.
  if (cols.length === 0) return c.json<Task>(current);

  const row = await db
    .prepare(`UPDATE tasks SET ${cols.join(", ")}, updated_at = ? WHERE id = ? AND user_id = ? RETURNING ${TASK_COLS}`)
    .bind(...values, nowIso(), id, user.id)
    .first<Task>();
  return c.json<Task>(row!);
});

/**
 * POST /api/tasks/bulk — one action on many tasks, e.g. "move all overdue to today".
 * shift_days moves each dated task by N days (undated tasks are left alone).
 * Returns the updated tasks.
 */
tasks.post("/bulk", async (c) => {
  const parsed = await parseJson(c, taskBulk);
  if (!parsed.ok) return parsed.response;
  const user = c.get("user");
  const { ids, due_date, shift_days, status } = parsed.data;
  const db = c.env.DB;

  const unique = [...new Set(ids)];
  const placeholders = unique.map(() => "?").join(",");
  const { results: current } = await db
    .prepare(`SELECT ${TASK_COLS} FROM tasks WHERE user_id = ? AND id IN (${placeholders})`)
    .bind(user.id, ...unique)
    .all<Task>();

  const now = nowIso();
  const statements: D1PreparedStatement[] = [];
  for (const t of current) {
    const d: Record<string, unknown> = {};
    if (due_date !== undefined) d.due_date = due_date;
    if (shift_days !== undefined) {
      if (!t.due_date) continue;
      d.due_date = addDays(t.due_date, shift_days);
    }
    if (status !== undefined) d.status = status;

    // Keep start <= due: pull the start date back if the new due date is earlier.
    const newDue = d.due_date as string | null | undefined;
    if (newDue && t.start_date && t.start_date > newDue) d.start_date = newDue;

    withTracking(t, d);
    const { cols, values } = updateClause(d, UPDATABLE);
    if (cols.length === 0) continue;
    statements.push(
      db
        .prepare(`UPDATE tasks SET ${cols.join(", ")}, updated_at = ? WHERE id = ? AND user_id = ?`)
        .bind(...values, now, t.id, user.id),
    );
  }
  if (statements.length > 0) await db.batch(statements);

  const { results } = await db
    .prepare(`SELECT ${TASK_LIST_COLS} FROM tasks WHERE user_id = ? AND id IN (${placeholders})`)
    .bind(user.id, ...unique)
    .all<Task>();
  return c.json<Task[]>(results);
});

tasks.delete("/:id", async (c) => {
  const res = await c.env.DB.prepare("DELETE FROM tasks WHERE id = ? AND user_id = ?")
    .bind(c.req.param("id"), c.get("user").id)
    .run();
  if (!res.meta.changes) return c.json<ApiError>({ error: "Task not found" }, 404);
  return c.body(null, 204);
});
