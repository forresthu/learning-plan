import { Hono } from "hono";
import { z } from "zod";
import type { ApiError, BackupStatus } from "../../shared/types";
import type { AppEnv } from "../types";
import { KEEP_BACKUPS, runBackup } from "../lib/backup";
import { buildExport, tasksCsv } from "../lib/export";
import { parseJson } from "../lib/validate";
import { DRIVE_REAUTH } from "./drive";

export const data = new Hono<AppEnv>();

/** GET /api/export?format=json|csv  Downloads all of the user's data. */
data.get("/export", async (c) => {
  const format = c.req.query("format") === "csv" ? "csv" : "json";
  const exp = await buildExport(c.env.DB, c.get("user").id);
  const day = exp.exported_at.slice(0, 10);
  c.header("cache-control", "no-store");
  if (format === "csv") {
    c.header("content-type", "text/csv; charset=utf-8");
    c.header("content-disposition", `attachment; filename="learning-plan-tasks-${day}.csv"`);
    return c.body(tasksCsv(exp));
  }
  c.header("content-type", "application/json; charset=utf-8");
  c.header("content-disposition", `attachment; filename="learning-plan-${day}.json"`);
  return c.body(JSON.stringify(exp, null, 2));
});

async function status(env: Env, userId: string): Promise<BackupStatus> {
  const r = await env.DB.prepare(
    `SELECT backup_enabled, backup_folder_id, last_backup_at, last_backup_error, refresh_token_enc IS NOT NULL AS drive_connected
       FROM users WHERE id = ?`,
  )
    .bind(userId)
    .first<{ backup_enabled: number; backup_folder_id: string | null; last_backup_at: string | null; last_backup_error: string | null; drive_connected: number }>();
  return {
    enabled: !!r?.backup_enabled,
    drive_connected: !!r?.drive_connected,
    last_backup_at: r?.last_backup_at ?? null,
    last_error: r?.last_backup_error ?? null,
    // The Drive permission is gone, or the last backup failed because it needs granting again.
    needs_reconnect: !r?.drive_connected || /reconnect|sign in again/i.test(r?.last_backup_error ?? ""),
    folder_url: r?.backup_folder_id ? `https://drive.google.com/drive/folders/${r.backup_folder_id}` : null,
    keep: KEEP_BACKUPS,
  };
}

data.get("/backup", async (c) => c.json(await status(c.env, c.get("user").id)));

data.patch("/backup", async (c) => {
  const parsed = await parseJson(c, z.object({ enabled: z.boolean() }));
  if (!parsed.ok) return parsed.response;
  const user = c.get("user");
  await c.env.DB.prepare("UPDATE users SET backup_enabled = ? WHERE id = ?").bind(parsed.data.enabled ? 1 : 0, user.id).run();
  return c.json(await status(c.env, user.id));
});

/** POST /api/backup  Backs up now (always writes a file). */
data.post("/backup", async (c) => {
  const user = c.get("user");
  const r = await runBackup(c.env, user.id, true);
  if (r.status === "failed") {
    return c.json<ApiError>(r.reauth ? { error: r.error, code: DRIVE_REAUTH } : { error: `Backup failed: ${r.error}` }, r.reauth ? 409 : 502);
  }
  return c.json(await status(c.env, user.id));
});
