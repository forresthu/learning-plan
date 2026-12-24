import { decrypt } from "./crypto";
import { forgetAccessToken } from "./drive";

const REVOKE_URL = "https://oauth2.googleapis.com/revoke";

/** Deletes a user and everything the app stores about them. Files in their Google Drive are left alone. */
export async function deleteAccount(env: Env, userId: string): Promise<void> {
  const db = env.DB;
  const row = await db.prepare("SELECT refresh_token_enc FROM users WHERE id = ?").bind(userId).first<{ refresh_token_enc: string | null }>();

  // One transaction, children first. Triggers remove the matching search entries.
  await db.batch([
    db.prepare("DELETE FROM task_materials WHERE task_id IN (SELECT id FROM tasks WHERE user_id = ?)").bind(userId),
    db.prepare("DELETE FROM materials WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM tasks WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM subjects WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM ai_usage WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM users WHERE id = ?").bind(userId),
  ]);
  forgetAccessToken(userId);

  // Best effort: also give up the app's access to their Google account.
  const refreshToken = row?.refresh_token_enc ? await decrypt(env.APP_SECRET, row.refresh_token_enc) : null;
  if (refreshToken) await revokeGoogleAccess(refreshToken);
}

/** Best effort: gives up the app's access to someone's Google account. */
export async function revokeGoogleAccess(token: string): Promise<void> {
  try {
    const res = await fetch(REVOKE_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.warn("account: Google access not revoked", res.status);
  } catch (e) {
    console.warn("account: Google access not revoked", e instanceof Error ? e.message : e);
  }
}
