// Who may use the app: any Google account, up to a maximum number of accounts, except blocked ones.

/** Accounts the app accepts in total. Override with MAX_USERS. */
const DEFAULT_MAX_USERS = 50;

export function maxUsers(env: Env): number {
  const n = env.MAX_USERS?.trim() ? Number(env.MAX_USERS) : NaN;
  return Number.isInteger(n) && n >= 0 ? n : DEFAULT_MAX_USERS;
}

/** Whether there is room for a new account. People who already have one can always sign in. */
export async function signupOpen(env: Env): Promise<boolean> {
  const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first<{ n: number }>();
  return (row?.n ?? 0) < maxUsers(env);
}

/** Whether the operator has shut this account out with BLOCKED_EMAILS. */
export function isBlockedEmail(env: Env, email: string): boolean {
  const wanted = email.trim().toLowerCase();
  return (env.BLOCKED_EMAILS ?? "").split(",").some((e) => e.trim().toLowerCase() === wanted);
}
