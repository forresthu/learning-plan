import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";
import type { ApiError, DriveConfig, DriveToken } from "../../shared/types";
import type { AppEnv } from "../types";
import { DriveAuthError, DriveError, ensureSubjectFolder, getAccessToken } from "../lib/drive";
import { parseJson } from "../lib/validate";

export const DRIVE_REAUTH = "drive_reauth";

/** Maps Drive failures to API responses; rethrows anything else. */
export function driveErrorResponse(c: Context<AppEnv>, e: unknown) {
  if (e instanceof DriveAuthError) return c.json<ApiError>({ error: e.message, code: DRIVE_REAUTH }, 409);
  if (e instanceof DriveError) return c.json<ApiError>({ error: e.message }, e.status === 404 ? 404 : 502);
  throw e;
}

export const drive = new Hono<AppEnv>();

/** What the browser needs for the Google Picker. The OAuth client id starts with the Cloud project number (the Picker app id). */
drive.get("/config", (c) => {
  const apiKey = c.env.GOOGLE_API_KEY?.trim();
  const appId = c.env.GOOGLE_CLIENT_ID.split("-")[0];
  return c.json<DriveConfig>({ picker: Boolean(apiKey && /^\d+$/.test(appId)), api_key: apiKey ?? null, app_id: appId });
});

/** Short-lived access token so the browser can upload straight to Drive (file bytes never pass through the Worker). */
drive.get("/token", async (c) => {
  try {
    const { token, expiresAt } = await getAccessToken(c.env, c.get("user").id);
    c.header("cache-control", "no-store");
    return c.json<DriveToken>({ access_token: token, expires_at: new Date(expiresAt).toISOString() });
  } catch (e) {
    return driveErrorResponse(c, e);
  }
});

/** Ensures "Learning Plan/<Subject>" exists in the user's Drive and returns its id. */
drive.post("/folder", async (c) => {
  const parsed = await parseJson(c, z.object({ subject_id: z.string().min(1).max(64) }));
  if (!parsed.ok) return parsed.response;
  try {
    const folderId = await ensureSubjectFolder(c.env, c.get("user").id, parsed.data.subject_id);
    return c.json({ folder_id: folderId });
  } catch (e) {
    return driveErrorResponse(c, e);
  }
});
