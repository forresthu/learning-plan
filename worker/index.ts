import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import type { ApiError, HealthResponse, Me } from "../shared/types";
import type { AppEnv } from "./types";
import { auth } from "./auth";
import { appOrigin, getSessionUser } from "./lib/session";
import { subjects } from "./routes/subjects";
import { tasks } from "./routes/tasks";
import { materials, taskMaterials } from "./routes/materials";
import { drive } from "./routes/drive";
import { search } from "./routes/search";
import { data } from "./routes/data";
import { ai } from "./routes/ai";
import { runScheduledBackups } from "./lib/backup";
import { accessEnabled, verifyAccess } from "./lib/access";

const app = new Hono<AppEnv>();

app.use("*", secureHeaders());

// Optional Cloudflare Access check (off unless ACCESS_TEAM_DOMAIN and ACCESS_AUD are set).
app.use("*", async (c, next) => {
  if (!accessEnabled(c.env)) return next();
  if (!(await verifyAccess(c.env, c.req.raw))) return c.json<ApiError>({ error: "Cloudflare Access check failed" }, 403);
  return next();
});

// --- Public ----------------------------------------------------------------
app.get("/api/health", async (c) => {
  let db: HealthResponse["db"] = "ok";
  let schemaVersion: string | null = null;
  try {
    const row = await c.env.DB.prepare(
      "SELECT name FROM d1_migrations ORDER BY id DESC LIMIT 1",
    ).first<{ name: string }>();
    schemaVersion = row?.name ?? null;
  } catch (err) {
    console.error("health: db check failed", err);
    db = "error";
  }
  const body: HealthResponse = {
    ok: db === "ok",
    app: c.env.APP_NAME,
    db,
    schemaVersion,
    time: new Date().toISOString(),
  };
  return c.json(body, db === "ok" ? 200 : 503);
});

// Logout is a state change, so it gets the same Origin check as the API.
app.use("/auth/logout", async (c, next) => {
  const origin = c.req.header("origin");
  if (origin !== appOrigin(c)) return c.json<ApiError>({ error: "Bad origin" }, 403);
  await next();
});
app.route("/auth", auth);

// --- Signed-in API ---------------------------------------------------------
const api = new Hono<AppEnv>();

api.use("*", async (c, next) => {
  // CSRF protection: state-changing requests must come from our own pages.
  if (!["GET", "HEAD", "OPTIONS"].includes(c.req.method)) {
    const origin = c.req.header("origin");
    if (origin !== appOrigin(c)) return c.json<ApiError>({ error: "Bad origin" }, 403);
  }
  const user = await getSessionUser(c);
  if (!user) return c.json<ApiError>({ error: "Not signed in" }, 401);
  c.set("user", user);
  await next();
});

api.get("/me", (c) => c.json<Me>(c.get("user")));

api.patch("/me", async (c) => {
  const body = await c.req.json<{ timezone?: unknown }>().catch(() => null);
  const tz = body?.timezone;
  if (typeof tz !== "string" || tz.length > 64) return c.json<ApiError>({ error: "Invalid timezone" }, 400);
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
  } catch {
    return c.json<ApiError>({ error: "Invalid timezone" }, 400);
  }
  const user = c.get("user");
  await c.env.DB.prepare("UPDATE users SET timezone = ?, updated_at = ? WHERE id = ?")
    .bind(tz, new Date().toISOString(), user.id)
    .run();
  return c.json<Me>({ ...user, timezone: tz });
});

api.route("/subjects", subjects);
api.route("/tasks", tasks);
api.route("/tasks", taskMaterials);
api.route("/materials", materials);
api.route("/drive", drive);
api.route("/search", search);
api.route("/ai", ai);
api.route("/", data);

app.route("/api", api);

// Only /api/* and /auth/* reach the Worker (see run_worker_first); everything else is the SPA.
app.notFound((c) => c.json<ApiError>({ error: "Not found" }, 404));

app.onError((err, c) => {
  console.error(err);
  return c.json<ApiError>({ error: "Internal error" }, 500);
});

export default {
  fetch: app.fetch,
  /** Cron trigger (see wrangler.jsonc): weekly Drive backups. */
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(runScheduledBackups(env));
  },
} satisfies ExportedHandler<Env>;
