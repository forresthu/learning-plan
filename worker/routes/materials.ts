import { Hono } from "hono";
import type { ApiError, Material } from "../../shared/types";
import { INLINE_IMAGE_TYPES, materialCreate, materialListQuery, materialUpdate } from "../../shared/schemas";
import type { AppEnv } from "../types";
import { downloadFile, DriveError, getFile, trashFile } from "../lib/drive";
import { nowIso, parseJson, parseValue, updateClause } from "../lib/validate";
import { driveErrorResponse } from "./drive";

const MATERIAL_SELECT = `m.id, m.subject_id, m.kind, m.title, m.url, m.drive_file_id, m.mime_type, m.size_bytes,
  m.description, m.created_at, m.updated_at,
  (SELECT COUNT(*) FROM task_materials tm WHERE tm.material_id = m.id) AS task_count`;

async function owns(db: D1Database, table: "subjects" | "tasks" | "materials", id: string, userId: string) {
  return !!(await db.prepare(`SELECT 1 FROM ${table} WHERE id = ? AND user_id = ?`).bind(id, userId).first());
}

async function getMaterial(db: D1Database, id: string, userId: string) {
  return db.prepare(`SELECT ${MATERIAL_SELECT} FROM materials m WHERE m.id = ? AND m.user_id = ?`).bind(id, userId).first<Material>();
}

/** "https://www.example.com/docs/intro" -> "example.com/docs/intro" as a fallback title. */
function titleFromUrl(url: string): string {
  const u = new URL(url);
  const path = u.pathname.replace(/\/$/, "");
  return `${u.hostname.replace(/^www\./, "")}${path}`.slice(0, 200);
}

export const materials = new Hono<AppEnv>();

/** GET /api/materials?subject=…  (a subject's library) or ?task=…  (materials linked to a task). */
materials.get("/", async (c) => {
  const q = parseValue(c, materialListQuery, c.req.query());
  if (!q.ok) return q.response;
  const user = c.get("user");
  const where = ["m.user_id = ?"];
  const binds: unknown[] = [user.id];
  let join = "";
  if (q.data.task) {
    join = "JOIN task_materials l ON l.material_id = m.id AND l.task_id = ?";
    binds.unshift(q.data.task);
  }
  if (q.data.subject) {
    where.push("m.subject_id = ?");
    binds.push(q.data.subject);
  }
  const { results } = await c.env.DB.prepare(
    `SELECT ${MATERIAL_SELECT} FROM materials m ${join} WHERE ${where.join(" AND ")} ORDER BY m.created_at DESC LIMIT 1000`,
  )
    .bind(...binds)
    .all<Material>();
  return c.json<Material[]>(results);
});

/** Adds a link, or registers a Drive file (uploaded by the browser or picked) after checking it in Drive. */
materials.post("/", async (c) => {
  const parsed = await parseJson(c, materialCreate);
  if (!parsed.ok) return parsed.response;
  const user = c.get("user");
  const d = parsed.data;
  const db = c.env.DB;

  if (!(await owns(db, "subjects", d.subject_id, user.id))) return c.json<ApiError>({ error: "Subject not found" }, 404);
  if (d.task_id && !(await owns(db, "tasks", d.task_id, user.id))) return c.json<ApiError>({ error: "Task not found" }, 404);

  let row: { title: string; url: string | null; drive_file_id: string | null; mime_type: string | null; size_bytes: number | null };
  if (d.kind === "link") {
    row = { title: d.title || titleFromUrl(d.url), url: d.url, drive_file_id: null, mime_type: null, size_bytes: null };
  } else {
    // Trust Drive, not the client, for the file's name, type, size and link. This also proves the app can access it.
    try {
      const f = await getFile(c.env, user.id, d.drive_file_id);
      if (f.trashed) return c.json<ApiError>({ error: "That file is in the Drive trash" }, 400);
      row = {
        title: f.name.slice(0, 200),
        url: f.webViewLink ?? `https://drive.google.com/file/d/${f.id}/view`,
        drive_file_id: f.id,
        mime_type: f.mimeType,
        size_bytes: f.size ? Number(f.size) : null,
      };
    } catch (e) {
      return driveErrorResponse(c, e);
    }
    // Picking the same Drive file twice reuses the existing material.
    const existing = await db
      .prepare("SELECT id FROM materials WHERE user_id = ? AND subject_id = ? AND drive_file_id = ?")
      .bind(user.id, d.subject_id, row.drive_file_id)
      .first<{ id: string }>();
    if (existing) {
      if (d.task_id) {
        await db.prepare("INSERT OR IGNORE INTO task_materials (task_id, material_id) VALUES (?, ?)").bind(d.task_id, existing.id).run();
      }
      return c.json<Material>((await getMaterial(db, existing.id, user.id))!, 200);
    }
  }

  const id = crypto.randomUUID();
  const statements = [
    db
      .prepare(
        `INSERT INTO materials (id, user_id, subject_id, kind, title, url, drive_file_id, mime_type, size_bytes, description)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(id, user.id, d.subject_id, d.kind, row.title, row.url, row.drive_file_id, row.mime_type, row.size_bytes, d.description ?? null),
  ];
  if (d.task_id) {
    statements.push(db.prepare("INSERT INTO task_materials (task_id, material_id) VALUES (?, ?)").bind(d.task_id, id));
  }
  await db.batch(statements);
  return c.json<Material>((await getMaterial(db, id, user.id))!, 201);
});

/** The picture itself, for images used in notes: ![title](/api/materials/<id>/image). Only its owner can load it. */
materials.get("/:id/image", async (c) => {
  const user = c.get("user");
  const m = await getMaterial(c.env.DB, c.req.param("id"), user.id);
  if (!m?.drive_file_id || !INLINE_IMAGE_TYPES.includes(m.mime_type ?? "")) return c.json<ApiError>({ error: "Image not found" }, 404);
  try {
    const res = await downloadFile(c.env, user.id, m.drive_file_id);
    return new Response(res.body, {
      headers: {
        "content-type": m.mime_type!,
        "cache-control": "private, max-age=3600",
        // It is the user's file on our origin: never let it run as a page.
        "content-security-policy": "default-src 'none'; sandbox",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (e) {
    return driveErrorResponse(c, e);
  }
});

materials.patch("/:id", async (c) => {
  const parsed = await parseJson(c, materialUpdate);
  if (!parsed.ok) return parsed.response;
  const user = c.get("user");
  const { cols, values } = updateClause(parsed.data, ["title", "description"]);
  if (cols.length === 0) return c.json<ApiError>({ error: "Nothing to update" }, 400);
  const res = await c.env.DB.prepare(`UPDATE materials SET ${cols.join(", ")}, updated_at = ? WHERE id = ? AND user_id = ?`)
    .bind(...values, nowIso(), c.req.param("id"), user.id)
    .run();
  if (!res.meta.changes) return c.json<ApiError>({ error: "Material not found" }, 404);
  return c.json<Material>((await getMaterial(c.env.DB, c.req.param("id"), user.id))!);
});

/** Removes a material from the app. With ?trash=1 its Drive file is also moved to the Drive trash (recoverable for 30 days). */
materials.delete("/:id", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const db = c.env.DB;
  const m = await getMaterial(db, id, user.id);
  if (!m) return c.json<ApiError>({ error: "Material not found" }, 404);
  if (c.req.query("trash") === "1" && m.drive_file_id) {
    try {
      await trashFile(c.env, user.id, m.drive_file_id);
    } catch (e) {
      // Already gone from Drive is fine; other errors stop the delete so nothing is half-done.
      if (!(e instanceof DriveError && e.status === 404)) return driveErrorResponse(c, e);
    }
  }
  await db.batch([
    db.prepare("DELETE FROM task_materials WHERE material_id = ?").bind(id),
    db.prepare("DELETE FROM materials WHERE id = ? AND user_id = ?").bind(id, user.id),
  ]);
  return c.body(null, 204);
});

/** Link / unlink an existing material and a task. Both must belong to the user; they may be in different subjects (shared resources). */
export const taskMaterials = new Hono<AppEnv>();

taskMaterials.post("/:taskId/materials/:materialId", async (c) => {
  const user = c.get("user");
  const { taskId, materialId } = c.req.param();
  const db = c.env.DB;
  const ok = await db
    .prepare(
      `SELECT 1 FROM tasks t JOIN materials m ON m.id = ? AND m.user_id = t.user_id
        WHERE t.id = ? AND t.user_id = ?`,
    )
    .bind(materialId, taskId, user.id)
    .first();
  if (!ok) return c.json<ApiError>({ error: "Task or material not found" }, 404);
  await db.prepare("INSERT OR IGNORE INTO task_materials (task_id, material_id) VALUES (?, ?)").bind(taskId, materialId).run();
  return c.body(null, 204);
});

taskMaterials.delete("/:taskId/materials/:materialId", async (c) => {
  const user = c.get("user");
  const { taskId, materialId } = c.req.param();
  if (!(await owns(c.env.DB, "tasks", taskId, user.id))) return c.json<ApiError>({ error: "Task not found" }, 404);
  await c.env.DB.prepare("DELETE FROM task_materials WHERE task_id = ? AND material_id = ?").bind(taskId, materialId).run();
  return c.body(null, 204);
});
