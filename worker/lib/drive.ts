// Google Drive access on behalf of the signed-in user (drive.file scope: only files this app created or the user picked).
import { decrypt } from "./crypto";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
export const DRIVE_API = "https://www.googleapis.com/drive/v3";
const FOLDER_MIME = "application/vnd.google-apps.folder";
const ROOT_FOLDER_NAME = "Learning Plan";

/** The stored refresh token is missing, revoked or expired: the user must sign in again with consent. */
export class DriveAuthError extends Error {
  constructor(message = "Google Drive access needs to be reconnected") {
    super(message);
  }
}

export class DriveError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

// Access tokens last about an hour; keep them per isolate to avoid a refresh on every request.
const tokenCache = new Map<string, { token: string; expiresAt: number }>();

/** Drops the cached token, e.g. when the account is deleted. */
export function forgetAccessToken(userId: string) {
  tokenCache.delete(userId);
}

export async function getAccessToken(env: Env, userId: string): Promise<{ token: string; expiresAt: number }> {
  const cached = tokenCache.get(userId);
  if (cached && cached.expiresAt - Date.now() > 60_000) return cached;

  const row = await env.DB.prepare("SELECT refresh_token_enc FROM users WHERE id = ?")
    .bind(userId)
    .first<{ refresh_token_enc: string | null }>();
  const refreshToken = row?.refresh_token_enc ? await decrypt(env.APP_SECRET, row.refresh_token_enc) : null;
  if (!refreshToken) throw new DriveAuthError();

  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (body.error === "invalid_grant") {
      // Revoked or expired: forget it so the app asks for consent on the next sign-in.
      await env.DB.prepare("UPDATE users SET refresh_token_enc = NULL WHERE id = ?").bind(userId).run();
      tokenCache.delete(userId);
      throw new DriveAuthError();
    }
    console.error("drive: token refresh failed", res.status, body.error);
    throw new DriveError(502, "Couldn't get Google Drive access");
  }
  const data = (await res.json()) as { access_token: string; expires_in: number; scope?: string };
  if (data.scope && !data.scope.includes("drive.file")) {
    // The user unticked Drive access on the consent screen.
    throw new DriveAuthError("Google Drive permission wasn't granted. Sign in again and allow Drive access.");
  }
  const entry = { token: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 };
  tokenCache.set(userId, entry);
  return entry;
}

/** Calls the Drive API as the user (or `url`, e.g. the upload endpoint); retries once with a fresh token on 401. */
export async function driveFetch(
  env: Env,
  userId: string,
  path: string,
  { url, ...init }: RequestInit & { url?: string } = {},
): Promise<Response> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const { token } = await getAccessToken(env, userId);
    const res = await fetch(url ?? `${DRIVE_API}${path}`, {
      ...init,
      headers: { ...init.headers, authorization: `Bearer ${token}` },
    });
    if (res.status === 401 && attempt === 0) {
      tokenCache.delete(userId);
      continue;
    }
    return res;
  }
  throw new DriveAuthError();
}

async function driveJson<T>(env: Env, userId: string, path: string, init?: RequestInit): Promise<T> {
  const res = await driveFetch(env, userId, path, init);
  if (!res.ok) {
    const text = await res.text();
    console.error("drive: request failed", path.split("?")[0], res.status, text.slice(0, 300));
    throw new DriveError(res.status === 404 ? 404 : 502, res.status === 404 ? "File not found in Google Drive" : "Google Drive request failed");
  }
  return (await res.json()) as T;
}

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  webViewLink?: string;
  iconLink?: string;
  thumbnailLink?: string;
  trashed?: boolean;
}

const FILE_FIELDS = "id,name,mimeType,size,webViewLink,iconLink,thumbnailLink,trashed";

export function getFile(env: Env, userId: string, fileId: string): Promise<DriveFile> {
  return driveJson<DriveFile>(env, userId, `/files/${encodeURIComponent(fileId)}?fields=${FILE_FIELDS}&supportsAllDrives=true`);
}

/** The file's contents, as a response to stream onwards. */
export async function downloadFile(env: Env, userId: string, fileId: string): Promise<Response> {
  const res = await driveFetch(env, userId, `/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`);
  if (!res.ok) {
    console.error("drive: download failed", res.status, (await res.text()).slice(0, 300));
    throw new DriveError(res.status === 404 ? 404 : 502, res.status === 404 ? "File not found in Google Drive" : "Google Drive request failed");
  }
  return res;
}

export async function trashFile(env: Env, userId: string, fileId: string): Promise<void> {
  await driveJson(env, userId, `/files/${encodeURIComponent(fileId)}?fields=id&supportsAllDrives=true`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ trashed: true }),
  });
}

async function folderUsable(env: Env, userId: string, id: string | null): Promise<boolean> {
  if (!id) return false;
  try {
    const f = await getFile(env, userId, id);
    return !f.trashed && f.mimeType === FOLDER_MIME;
  } catch (e) {
    if (e instanceof DriveError && e.status === 404) return false;
    throw e;
  }
}

async function createFolder(env: Env, userId: string, name: string, parent?: string): Promise<string> {
  const f = await driveJson<{ id: string }>(env, userId, "/files?fields=id", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name, mimeType: FOLDER_MIME, ...(parent ? { parents: [parent] } : {}) }),
  });
  return f.id;
}

/** Returns the top "Learning Plan" folder id, creating it (again) if missing or trashed. */
export async function ensureRootFolder(env: Env, userId: string, known?: string | null): Promise<string> {
  let root = known;
  if (root === undefined) {
    const row = await env.DB.prepare("SELECT drive_root_folder_id FROM users WHERE id = ?").bind(userId).first<{ drive_root_folder_id: string | null }>();
    root = row?.drive_root_folder_id ?? null;
  }
  if (await folderUsable(env, userId, root)) return root!;
  const created = await createFolder(env, userId, ROOT_FOLDER_NAME);
  await env.DB.prepare("UPDATE users SET drive_root_folder_id = ? WHERE id = ?").bind(created, userId).run();
  return created;
}

/** Returns the "Learning Plan/<Subject>" folder id, creating folders (again) if missing or trashed. */
export async function ensureSubjectFolder(env: Env, userId: string, subjectId: string): Promise<string> {
  const db = env.DB;
  const row = await db
    .prepare(
      `SELECT s.name, s.drive_folder_id, u.drive_root_folder_id
         FROM subjects s JOIN users u ON u.id = s.user_id
        WHERE s.id = ? AND s.user_id = ?`,
    )
    .bind(subjectId, userId)
    .first<{ name: string; drive_folder_id: string | null; drive_root_folder_id: string | null }>();
  if (!row) throw new DriveError(404, "Subject not found");

  if (await folderUsable(env, userId, row.drive_folder_id)) return row.drive_folder_id!;

  const root = await ensureRootFolder(env, userId, row.drive_root_folder_id);
  const folder = await createFolder(env, userId, row.name, root);
  await db.prepare("UPDATE subjects SET drive_folder_id = ? WHERE id = ?").bind(folder, subjectId).run();
  return folder;
}

/** Best effort: keep the Drive folder name in step when a subject is renamed. */
export async function renameFolder(env: Env, userId: string, folderId: string, name: string): Promise<void> {
  try {
    await driveJson(env, userId, `/files/${encodeURIComponent(folderId)}?fields=id`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name }),
    });
  } catch (e) {
    console.warn("drive: folder rename skipped", e instanceof Error ? e.message : e);
  }
}
