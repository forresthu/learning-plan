// Weekly (and on-demand) JSON backups to "Learning Plan/Backups" in the user's Google Drive.
import { DriveAuthError, DriveError, driveFetch, ensureRootFolder } from "./drive";
import { buildExport, exportHash } from "./export";
import { isBlockedEmail } from "./signup";

const UPLOAD_URL = "https://www.googleapis.com/upload/drive/v3/files";
const FOLDER_MIME = "application/vnd.google-apps.folder";
/** Older backups beyond this many are moved to the Drive trash. */
export const KEEP_BACKUPS = 12;
/** Users handled per scheduled run. With a run every 20 minutes, one day covers about 200 users. */
const BACKUPS_PER_RUN = 3;
/** Old files trashed per backup, to limit requests; any others go next time. */
const PRUNE_PER_RUN = 3;

export type BackupResult =
  | { status: "created"; file_id: string; name: string; at: string }
  | { status: "unchanged"; at: string }
  | { status: "failed"; error: string; reauth?: boolean };

async function backupFolder(env: Env, userId: string): Promise<string> {
  const row = await env.DB.prepare("SELECT backup_folder_id FROM users WHERE id = ?").bind(userId).first<{ backup_folder_id: string | null }>();
  if (row?.backup_folder_id) {
    const res = await driveFetch(env, userId, `/files/${encodeURIComponent(row.backup_folder_id)}?fields=trashed,mimeType`);
    if (res.ok) {
      const f = (await res.json()) as { trashed: boolean; mimeType: string };
      if (!f.trashed && f.mimeType === FOLDER_MIME) return row.backup_folder_id;
    } else if (res.status !== 404) {
      throw new DriveError(502, `Drive folder check failed (${res.status})`);
    }
  }
  const root = await ensureRootFolder(env, userId);
  const res = await driveFetch(env, userId, "/files?fields=id", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Backups", mimeType: FOLDER_MIME, parents: [root] }),
  });
  if (!res.ok) throw new DriveError(502, `Couldn't create the Backups folder (${res.status})`);
  const { id } = (await res.json()) as { id: string };
  await env.DB.prepare("UPDATE users SET backup_folder_id = ? WHERE id = ?").bind(id, userId).run();
  return id;
}

async function uploadJson(env: Env, userId: string, folderId: string, name: string, json: string): Promise<string> {
  const boundary = `lp${crypto.randomUUID().replace(/-/g, "")}`;
  const body =
    `--${boundary}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n` +
    JSON.stringify({ name, parents: [folderId], mimeType: "application/json", description: "Learning Plan backup" }) +
    `\r\n--${boundary}\r\ncontent-type: application/json\r\n\r\n${json}\r\n--${boundary}--`;
  // driveFetch prefixes the v3 API; uploads live under /upload, so call it with an absolute override.
  const res = await driveFetch(env, userId, "", {
    method: "POST",
    headers: { "content-type": `multipart/related; boundary=${boundary}` },
    body,
    url: `${UPLOAD_URL}?uploadType=multipart&fields=id`,
  });
  if (!res.ok) throw new DriveError(502, `Backup upload failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
  return ((await res.json()) as { id: string }).id;
}

async function pruneOld(env: Env, userId: string, folderId: string) {
  const q = new URLSearchParams({
    q: `'${folderId}' in parents and trashed = false and name contains 'learning-plan-backup-'`,
    orderBy: "createdTime desc",
    fields: "files(id)",
    pageSize: "100",
  });
  const res = await driveFetch(env, userId, `/files?${q}`);
  if (!res.ok) return;
  const files = ((await res.json()) as { files: { id: string }[] }).files ?? [];
  for (const f of files.slice(KEEP_BACKUPS, KEEP_BACKUPS + PRUNE_PER_RUN)) {
    await driveFetch(env, userId, `/files/${f.id}?fields=id`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ trashed: true }),
    });
  }
}

/** Backs up one user's data. `force` writes a file even if nothing changed since the last backup. */
export async function runBackup(env: Env, userId: string, force = false): Promise<BackupResult> {
  const db = env.DB;
  try {
    const data = await buildExport(db, userId);
    const hash = await exportHash(data);
    const prev = await db.prepare("SELECT last_backup_hash, last_backup_at FROM users WHERE id = ?").bind(userId)
      .first<{ last_backup_hash: string | null; last_backup_at: string | null }>();
    if (!force && prev?.last_backup_hash === hash && prev.last_backup_at) {
      return { status: "unchanged", at: prev.last_backup_at };
    }
    const folder = await backupFolder(env, userId);
    const stamp = data.exported_at.slice(0, 16).replace("T", "_").replace(":", "-");
    const name = `learning-plan-backup-${stamp}.json`;
    const fileId = await uploadJson(env, userId, folder, name, JSON.stringify(data, null, 1));
    await db.prepare("UPDATE users SET last_backup_at = ?, last_backup_hash = ?, last_backup_error = NULL WHERE id = ?")
      .bind(data.exported_at, hash, userId).run();
    await pruneOld(env, userId, folder).catch((e) => console.warn("backup: prune failed", e));
    return { status: "created", file_id: fileId, name, at: data.exported_at };
  } catch (e) {
    const reauth = e instanceof DriveAuthError;
    const error = e instanceof Error ? e.message : String(e);
    console.error("backup failed", userId, error);
    await db.prepare("UPDATE users SET last_backup_error = ? WHERE id = ?").bind(error.slice(0, 500), userId).run();
    return { status: "failed", error, reauth };
  }
}

/**
 * Cron entry point. The trigger fires many times on backup day, and each run handles a few users: one run may
 * only make a limited number of requests (50 on the Workers free plan; a backup needs up to about 10).
 */
export async function runScheduledBackups(env: Env): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  const { results } = await env.DB.prepare(
    `SELECT id, email FROM users
      WHERE backup_enabled = 1 AND refresh_token_enc IS NOT NULL
        AND (last_backup_check_at IS NULL OR last_backup_check_at < ?)
      ORDER BY last_backup_check_at`,
  )
    .bind(today)
    .all<{ id: string; email: string }>();
  for (const u of results.filter((u) => !isBlockedEmail(env, u.email)).slice(0, BACKUPS_PER_RUN)) {
    try {
      // Taken before the backup starts, so one failing user can't hold up everyone else.
      await env.DB.prepare("UPDATE users SET last_backup_check_at = ? WHERE id = ?").bind(new Date().toISOString(), u.id).run();
      const r = await runBackup(env, u.id);
      console.log("scheduled backup", u.id, r.status);
    } catch (e) {
      console.error("scheduled backup crashed", u.id, e);
    }
  }
}
