import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { AppEnv } from "../types";
import { randomToken, sha256Base64Url } from "./crypto";
import { isBlockedEmail } from "./signup";

export const SESSION_COOKIE = "lp_session";
const SESSION_DAYS = 30;
const RENEW_WHEN_DAYS_LEFT = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface SessionUser {
  id: string;
  email: string;
  name: string | null;
  picture_url: string | null;
  timezone: string;
}

export function isSecure(c: Context<AppEnv>): boolean {
  return new URL(appOrigin(c)).protocol === "https:";
}

export function appOrigin(c: Context<AppEnv>): string {
  return (c.env.APP_ORIGIN || new URL(c.req.url).origin).replace(/\/$/, "");
}

function setSessionCookie(c: Context<AppEnv>, token: string, expires: Date) {
  setCookie(c, SESSION_COOKIE, token, {
    path: "/",
    httpOnly: true,
    secure: isSecure(c),
    sameSite: "Lax",
    expires,
  });
}

/** Creates a session row and sets the cookie. Only a hash of the token is stored. */
export async function createSession(c: Context<AppEnv>, userId: string): Promise<void> {
  const token = randomToken(32);
  const expires = new Date(Date.now() + SESSION_DAYS * DAY_MS);
  const db = c.env.DB;
  await db.batch([
    db.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(new Date().toISOString()),
    db
      .prepare("INSERT INTO sessions (id, user_id, expires_at, user_agent) VALUES (?, ?, ?, ?)")
      .bind(await sha256Base64Url(token), userId, expires.toISOString(), c.req.header("user-agent")?.slice(0, 200) ?? null),
  ]);
  setSessionCookie(c, token, expires);
}

/** Looks up the session from the cookie. Extends it when it is close to expiring. */
export async function getSessionUser(c: Context<AppEnv>): Promise<SessionUser | null> {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token) return null;
  const id = await sha256Base64Url(token);
  const row = await c.env.DB.prepare(
    `SELECT s.expires_at, u.id, u.email, u.name, u.picture_url, u.timezone
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = ?`,
  )
    .bind(id)
    .first<SessionUser & { expires_at: string }>();
  if (!row) return null;
  // Checked on every request, so adding someone to BLOCKED_EMAILS locks them out right away.
  if (isBlockedEmail(c.env, row.email)) return null;

  const expiresAt = Date.parse(row.expires_at);
  if (expiresAt < Date.now()) {
    await c.env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(id).run();
    return null;
  }
  if (expiresAt - Date.now() < RENEW_WHEN_DAYS_LEFT * DAY_MS) {
    const expires = new Date(Date.now() + SESSION_DAYS * DAY_MS);
    await c.env.DB.prepare("UPDATE sessions SET expires_at = ? WHERE id = ?").bind(expires.toISOString(), id).run();
    setSessionCookie(c, token, expires);
  }
  const { expires_at: _ignored, ...user } = row;
  return user;
}

export async function destroySession(c: Context<AppEnv>): Promise<void> {
  const token = getCookie(c, SESSION_COOKIE);
  if (token) {
    await c.env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(await sha256Base64Url(token)).run();
  }
  deleteCookie(c, SESSION_COOKIE, { path: "/", secure: isSecure(c) });
}
