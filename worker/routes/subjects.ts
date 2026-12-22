import { Hono } from "hono";
import type { ApiError, Subject, SubjectWithStats } from "../../shared/types";
import { subjectCreate, subjectUpdate, SUBJECT_COLORS } from "../../shared/schemas";
import { addDays, todayIn } from "../../shared/schedule";
import type { AppEnv } from "../types";
import { renameFolder } from "../lib/drive";
import { nowIso, parseJson, updateClause } from "../lib/validate";

type SubjectRow = Omit<Subject, "archived"> & { archived: number; drive_folder_id?: string | null };
type StatsRow = SubjectRow & {
  total: number;
  done: number | null;
  skipped: number | null;
  overdue: number | null;
  due_soon: number | null;
  planned_to_date: number | null;
  next_due_date: string | null;
};

const SUBJECT_COLS = "s.id, s.name, s.description, s.color, s.icon, s.target_date, s.archived, s.sort_order, s.created_at, s.updated_at";

export function toSubject(r: SubjectRow): Subject {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    color: r.color,
    icon: r.icon,
    target_date: r.target_date,
    archived: r.archived === 1,
    sort_order: r.sort_order,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

function toSubjectWithStats(r: StatsRow): SubjectWithStats {
  return {
    ...toSubject(r),
    stats: {
      total: r.total,
      done: r.done ?? 0,
      skipped: r.skipped ?? 0,
      overdue: r.overdue ?? 0,
      due_soon: r.due_soon ?? 0,
      planned_to_date: r.planned_to_date ?? 0,
      next_due_date: r.next_due_date,
    },
  };
}

const STATS_SQL = `
  SELECT ${SUBJECT_COLS},
         COUNT(t.id) AS total,
         SUM(t.status = 'done') AS done,
         SUM(t.status = 'skipped') AS skipped,
         SUM(t.status IN ('todo','in_progress') AND t.due_date < ?1) AS overdue,
         SUM(t.status IN ('todo','in_progress') AND t.due_date BETWEEN ?1 AND ?2) AS due_soon,
         SUM(t.status != 'skipped' AND t.due_date < ?1) AS planned_to_date,
         MIN(CASE WHEN t.status IN ('todo','in_progress') AND t.due_date >= ?1 THEN t.due_date END) AS next_due_date
    FROM subjects s
    LEFT JOIN tasks t ON t.subject_id = s.id
   WHERE s.user_id = ?3`;

export const subjects = new Hono<AppEnv>();

subjects.get("/", async (c) => {
  const user = c.get("user");
  const today = todayIn(user.timezone);
  const archived = c.req.query("archived") === "1" ? 1 : 0;
  const { results } = await c.env.DB.prepare(
    `${STATS_SQL} AND s.archived = ?4 GROUP BY s.id ORDER BY s.sort_order, s.created_at`,
  )
    .bind(today, addDays(today, 6), user.id, archived)
    .all<StatsRow>();
  return c.json<SubjectWithStats[]>(results.map(toSubjectWithStats));
});

subjects.get("/:id", async (c) => {
  const user = c.get("user");
  const today = todayIn(user.timezone);
  const row = await c.env.DB.prepare(`${STATS_SQL} AND s.id = ?4 GROUP BY s.id`)
    .bind(today, addDays(today, 6), user.id, c.req.param("id"))
    .first<StatsRow>();
  if (!row) return c.json<ApiError>({ error: "Subject not found" }, 404);
  return c.json<SubjectWithStats>(toSubjectWithStats(row));
});

subjects.post("/", async (c) => {
  const parsed = await parseJson(c, subjectCreate);
  if (!parsed.ok) return parsed.response;
  const user = c.get("user");
  const d = parsed.data;
  const db = c.env.DB;

  // New subjects go to the end of the list, with the next colour in the palette.
  const agg = await db
    .prepare("SELECT COALESCE(MAX(sort_order), -1) + 1 AS next, COUNT(*) AS n FROM subjects WHERE user_id = ?")
    .bind(user.id)
    .first<{ next: number; n: number }>();
  const id = crypto.randomUUID();
  const color = d.color ?? SUBJECT_COLORS[(agg?.n ?? 0) % SUBJECT_COLORS.length];

  const row = await db
    .prepare(
      `INSERT INTO subjects (id, user_id, name, description, color, target_date, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *`,
    )
    .bind(id, user.id, d.name, d.description ?? null, color, d.target_date ?? null, agg?.next ?? 0)
    .first<SubjectRow>();
  return c.json<Subject>(toSubject(row!), 201);
});

subjects.patch("/:id", async (c) => {
  const parsed = await parseJson(c, subjectUpdate);
  if (!parsed.ok) return parsed.response;
  const user = c.get("user");
  const { cols, values } = updateClause(parsed.data, [
    "name",
    "description",
    "color",
    "target_date",
    "archived",
    "sort_order",
  ]);
  if (cols.length === 0) return c.json<ApiError>({ error: "Nothing to update" }, 400);

  const row = await c.env.DB.prepare(
    `UPDATE subjects SET ${cols.join(", ")}, updated_at = ? WHERE id = ? AND user_id = ? RETURNING *`,
  )
    .bind(...values, nowIso(), c.req.param("id"), user.id)
    .first<SubjectRow>();
  if (!row) return c.json<ApiError>({ error: "Subject not found" }, 404);
  // Keep the Drive folder name in step, without making the user wait for Drive.
  if (parsed.data.name !== undefined && row.drive_folder_id) {
    c.executionCtx.waitUntil(renameFolder(c.env, user.id, row.drive_folder_id, row.name));
  }
  return c.json<Subject>(toSubject(row));
});

/** Permanently deletes a subject and all its tasks. (Archive with PATCH {archived:true} to keep them.) */
subjects.delete("/:id", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const db = c.env.DB;
  const owned = await db.prepare("SELECT 1 FROM subjects WHERE id = ? AND user_id = ?").bind(id, user.id).first();
  if (!owned) return c.json<ApiError>({ error: "Subject not found" }, 404);
  // Delete tasks explicitly too, so we don't depend on foreign-key cascades being enabled.
  await db.batch([
    db.prepare("DELETE FROM task_materials WHERE task_id IN (SELECT id FROM tasks WHERE subject_id = ? AND user_id = ?)").bind(id, user.id),
    // Materials leave the app with their subject; their Drive files stay in the user's Drive.
    db.prepare("DELETE FROM task_materials WHERE material_id IN (SELECT id FROM materials WHERE subject_id = ? AND user_id = ?)").bind(id, user.id),
    db.prepare("DELETE FROM materials WHERE subject_id = ? AND user_id = ?").bind(id, user.id),
    db.prepare("DELETE FROM tasks WHERE subject_id = ? AND user_id = ?").bind(id, user.id),
    db.prepare("DELETE FROM subjects WHERE id = ? AND user_id = ?").bind(id, user.id),
  ]);
  return c.body(null, 204);
});
