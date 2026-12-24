// Google sign-in (OAuth 2.0 authorization code flow with PKCE), handled entirely in the Worker.
import { Hono } from "hono";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { AppEnv } from "./types";
import { revokeGoogleAccess } from "./lib/account";
import { base64UrlDecode, decrypt, encrypt, randomToken, sha256Base64Url } from "./lib/crypto";
import { appOrigin, createSession, destroySession, isSecure } from "./lib/session";
import { isBlockedEmail, maxUsers, signupOpen } from "./lib/signup";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const DRIVE_FILE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const SCOPES = ["openid", "email", "profile", DRIVE_FILE_SCOPE].join(" ");
const STATE_COOKIE = "lp_oauth";
const STATE_MAX_AGE_S = 600;

interface OAuthState {
  state: string;
  verifier: string;
  returnTo: string;
  consent: boolean;
  createdAt: number;
}

interface GoogleTokenResponse {
  access_token: string;
  expires_in: number;
  id_token: string;
  scope: string;
  token_type: string;
  refresh_token?: string;
}

interface GoogleIdClaims {
  iss: string;
  aud: string;
  sub: string;
  exp: number;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
}

export type AuthErrorCode = "blocked" | "full" | "cancelled" | "expired" | "failed" | "not_configured";

/** Only allow same-site relative paths, to avoid open redirects. */
function safeReturnTo(value: string | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return "/";
  if (value.startsWith("/auth/")) return "/";
  return value;
}

function isConfigured(env: Env): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.APP_SECRET);
}

function fail(c: Context<AppEnv>, code: AuthErrorCode) {
  return c.redirect(`/login?error=${code}`, 302);
}

/** Decodes the ID token payload. It came straight from Google's token endpoint over TLS,
 *  so per Google's guidance the signature check is not required; claims are still validated. */
function readIdToken(idToken: string): GoogleIdClaims | null {
  try {
    const payload = idToken.split(".")[1];
    if (!payload) return null;
    return JSON.parse(new TextDecoder().decode(base64UrlDecode(payload))) as GoogleIdClaims;
  } catch {
    return null;
  }
}

export const auth = new Hono<AppEnv>();

auth.get("/login", async (c) => {
  if (!isConfigured(c.env)) return fail(c, "not_configured");

  const state: OAuthState = {
    state: randomToken(16),
    verifier: randomToken(48),
    returnTo: safeReturnTo(c.req.query("returnTo")),
    consent: c.req.query("consent") === "1",
    createdAt: Date.now(),
  };
  setCookie(c, STATE_COOKIE, await encrypt(c.env.APP_SECRET, JSON.stringify(state)), {
    path: "/auth",
    httpOnly: true,
    secure: isSecure(c),
    sameSite: "Lax",
    maxAge: STATE_MAX_AGE_S,
  });

  const params = new URLSearchParams({
    client_id: c.env.GOOGLE_CLIENT_ID,
    redirect_uri: `${appOrigin(c)}/auth/callback`,
    response_type: "code",
    scope: SCOPES,
    access_type: "offline",
    include_granted_scopes: "true",
    state: state.state,
    code_challenge: await sha256Base64Url(state.verifier),
    code_challenge_method: "S256",
    // Ask for consent again only when we still need a refresh token for Drive.
    prompt: state.consent ? "consent select_account" : "select_account",
  });
  return c.redirect(`${GOOGLE_AUTH_URL}?${params}`, 302);
});

auth.get("/callback", async (c) => {
  if (!isConfigured(c.env)) return fail(c, "not_configured");

  const raw = getCookie(c, STATE_COOKIE);
  deleteCookie(c, STATE_COOKIE, { path: "/auth", secure: isSecure(c) });

  if (c.req.query("error")) return fail(c, "cancelled");

  const saved = raw ? await decrypt(c.env.APP_SECRET, raw) : null;
  const state = saved ? (JSON.parse(saved) as OAuthState) : null;
  if (!state || Date.now() - state.createdAt > STATE_MAX_AGE_S * 1000) return fail(c, "expired");
  if (c.req.query("state") !== state.state) return fail(c, "failed");

  const code = c.req.query("code");
  if (!code) return fail(c, "failed");

  // Exchange the authorization code for tokens.
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: c.env.GOOGLE_CLIENT_ID,
      client_secret: c.env.GOOGLE_CLIENT_SECRET,
      redirect_uri: `${appOrigin(c)}/auth/callback`,
      grant_type: "authorization_code",
      code_verifier: state.verifier,
    }),
  });
  if (!res.ok) {
    console.error("auth: token exchange failed", res.status, await res.text());
    return fail(c, "failed");
  }
  const tokens = (await res.json()) as GoogleTokenResponse;
  const claims = readIdToken(tokens.id_token);

  if (
    !claims ||
    !["accounts.google.com", "https://accounts.google.com"].includes(claims.iss) ||
    claims.aud !== c.env.GOOGLE_CLIENT_ID ||
    claims.exp * 1000 < Date.now() ||
    !claims.email ||
    claims.email_verified !== true
  ) {
    console.error("auth: invalid id token claims");
    return fail(c, "failed");
  }

  const email = claims.email.toLowerCase();
  if (isBlockedEmail(c.env, email)) {
    console.warn("auth: sign-in refused for a blocked email");
    return fail(c, "blocked");
  }

  // Find or create the user.
  const db = c.env.DB;
  const existing = await db
    .prepare("SELECT id, refresh_token_enc FROM users WHERE google_sub = ? OR email = ? LIMIT 1")
    .bind(claims.sub, email)
    .first<{ id: string; refresh_token_enc: string | null }>();

  // No room for a new account: don't keep the Google access they just granted.
  const refuseFull = () => {
    c.executionCtx.waitUntil(revokeGoogleAccess(tokens.refresh_token ?? tokens.access_token));
    return fail(c, "full");
  };
  if (!existing && !(await signupOpen(c.env))) return refuseFull();

  // Google returns a refresh token only on first consent. Without one we can't reach Drive later,
  // so go round once more with prompt=consent.
  if (!tokens.refresh_token && !existing?.refresh_token_enc && !state.consent) {
    const retry = new URLSearchParams({ returnTo: state.returnTo, consent: "1" });
    return c.redirect(`/auth/login?${retry}`, 302);
  }

  const refreshEnc = tokens.refresh_token ? await encrypt(c.env.APP_SECRET, tokens.refresh_token) : null;
  const now = new Date().toISOString();
  let userId: string;
  if (existing) {
    userId = existing.id;
    await db
      .prepare(
        `UPDATE users SET google_sub = ?, email = ?, name = ?, picture_url = ?,
                refresh_token_enc = COALESCE(?, refresh_token_enc), updated_at = ?
          WHERE id = ?`,
      )
      .bind(claims.sub, email, claims.name ?? null, claims.picture ?? null, refreshEnc, now, userId)
      .run();
  } else {
    userId = crypto.randomUUID();
    // Counts and inserts in one statement, so people signing up at the same moment can't exceed the maximum.
    const created = await db
      .prepare(
        `INSERT INTO users (id, google_sub, email, name, picture_url, refresh_token_enc)
         SELECT ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM users) < ? RETURNING id`,
      )
      .bind(userId, claims.sub, email, claims.name ?? null, claims.picture ?? null, refreshEnc, maxUsers(c.env))
      .first();
    if (!created) return refuseFull();
  }

  await createSession(c, userId);
  return c.redirect(state.returnTo, 302);
});

auth.post("/logout", async (c) => {
  await destroySession(c);
  return c.body(null, 204);
});
