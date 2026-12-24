// AI plan builder: turns "what I want to learn" into a draft subject and tasks (not saved),
// then saves the plan the user reviewed.
import { Hono } from "hono";
import { z } from "zod";
import type { ApiError } from "../../shared/types";
import { SUBJECT_COLORS } from "../../shared/schemas";
import {
  MAX_PLAN_TASKS,
  minutesPerStudyDay,
  planRequest,
  planSave,
  scheduleTasks,
  studyDaysBetween,
  type DraftTask,
  type PlanDraft,
  type PlanLink,
  type PlanRequestParsed,
  type PlanSaveResult,
  type AiStatus,
} from "../../shared/planner";
import { daysBetween } from "../../shared/schedule";
import type { AppEnv } from "../types";
import { GeminiError, generateJson, geminiModel } from "../lib/gemini";
import { fetchPlaylist, playlistIdFrom, videoUrl, type Playlist } from "../lib/youtube";
import { parseJson } from "../lib/validate";

/** Daily limits (UTC days). Override with AI_DAILY_LIMIT and AI_DAILY_LIMIT_TOTAL. */
const DEFAULT_USER_LIMIT = 5;
const DEFAULT_TOTAL_LIMIT = 60;

function limitFrom(value: string | undefined, fallback: number): number {
  const n = value?.trim() ? Number(value) : NaN;
  return Number.isInteger(n) && n >= 0 ? n : fallback;
}

function aiLimits(env: Env) {
  return { user: limitFrom(env.AI_DAILY_LIMIT, DEFAULT_USER_LIMIT), total: limitFrom(env.AI_DAILY_LIMIT_TOTAL, DEFAULT_TOTAL_LIMIT) };
}

export const ai = new Hono<AppEnv>();

const utcDay = () => new Date().toISOString().slice(0, 10);

ai.get("/status", async (c) => {
  const day = utcDay();
  const limits = aiLimits(c.env);
  const row = await c.env.DB.prepare(
    `SELECT (SELECT count FROM ai_usage WHERE user_id = ?1 AND day = ?2) AS mine,
            (SELECT count FROM ai_usage_total WHERE day = ?2) AS everyone`,
  )
    .bind(c.get("user").id, day)
    .first<{ mine: number | null; everyone: number | null }>();
  return c.json<AiStatus>({
    enabled: !!c.env.GEMINI_API_KEY,
    model: geminiModel(c.env),
    limit: limits.user,
    used_today: Math.min(limits.user, row?.mine ?? 0),
    app_limit_reached: (row?.everyone ?? 0) >= limits.total,
  });
});

// --- Draft ------------------------------------------------------------------

/** What Gemini must return. Dates are left to the scheduler, which is better at arithmetic. */
const AI_SCHEMA = {
  type: "object",
  properties: {
    subject_name: { type: "string", description: "Short subject name, at most 60 characters" },
    subject_description: { type: "string", description: "1-3 sentences: the goal, level and main resources" },
    tasks: {
      type: "array",
      description: "Study tasks in the order they should be done",
      items: {
        type: "object",
        properties: {
          title: { type: "string", description: "Short, specific action, at most 90 characters" },
          notes: { type: "string", description: "What to do and the key ideas to cover; plain text, at most 400 characters" },
          estimate_minutes: { type: "integer", description: "Realistic minutes of focused study" },
          video_indexes: { type: "array", items: { type: "integer" }, description: "Numbers of the playlist videos this task covers; empty if none" },
        },
        required: ["title", "notes", "estimate_minutes", "video_indexes"],
      },
    },
    warnings: { type: "array", items: { type: "string" }, description: "Short notes for the learner, e.g. if the time looks too short; may be empty" },
  },
  required: ["subject_name", "subject_description", "tasks", "warnings"],
} as const;

const aiResult = z.object({
  subject_name: z.string().default(""),
  subject_description: z.string().default(""),
  tasks: z
    .array(
      z.object({
        title: z.string(),
        notes: z.string().default(""),
        estimate_minutes: z.coerce.number().default(60),
        video_indexes: z.array(z.coerce.number().int()).default([]),
      }),
    )
    .default([]),
  warnings: z.array(z.string()).default([]),
});

const SYSTEM = `You are an expert tutor who designs realistic, well-ordered self-study plans.
Rules:
- Break the material into concrete tasks a learner can finish in one sitting, in the order they should be done.
- Each title starts with a verb and names the exact content (chapter, section, video or topic). Notes say what to do and which key ideas to master.
- Mix in practice (problems, flashcards, summaries) and regular short reviews. If there is an exam, finish with timed practice exams and a final review.
- Fit the level: beginners need foundations and more practice; advanced learners move faster and go deeper.
- For a textbook, follow its real chapter order. If you are not sure of its contents or edition, plan by topic and say so in warnings.
- For a playlist, cover every video in order using its number in video_indexes. Budget about 1.5 times a video's length for watching plus notes.
- Never invent URLs or resources that were not given.
- Keep the total time within the learner's available time when it is given. If that is not enough for the goal, still fit the time, prioritise the most important topics, and explain the trade-off in warnings.`;

function fmtMinutes(m: number) {
  const h = Math.floor(m / 60);
  const r = Math.round(m % 60);
  return h ? (r ? `${h} h ${r} min` : `${h} h`) : `${r} min`;
}

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function buildPrompt(r: PlanRequestParsed, playlist: Playlist | null) {
  const perDay = minutesPerStudyDay(r);
  const window = r.due_date ? studyDaysBetween(r.start_date, r.due_date, r.study_days) : null;
  const available = perDay && window ? perDay * window.length : null;

  // Aim for tasks about one study session long, but no more than MAX_PLAN_TASKS of them.
  const session = Math.min(180, Math.max(30, perDay ?? 60));
  let target: string;
  if (available) {
    const count = Math.max(3, Math.min(MAX_PLAN_TASKS - 10, Math.round(available / session)));
    target = `about ${count} tasks totalling about ${fmtMinutes(Math.min(available, count * Math.max(session, available / count)))}`;
  } else if (window) {
    target = `about ${Math.max(3, Math.min(MAX_PLAN_TASKS - 10, window.length))} tasks (one per study day at most)`;
  } else {
    target = `as many tasks as the goal really needs (at most ${MAX_PLAN_TASKS - 10}), each about ${fmtMinutes(session)}`;
  }

  const lines = [
    `Create a study plan.`,
    `Subject: ${r.subject}`,
    r.level && `Current level: ${r.level}`,
    r.goal && `Goal or exam: ${r.goal}`,
    r.textbook && `Textbook to follow: ${r.textbook}`,
    r.notes && `Learner's notes: ${r.notes}`,
    `Start date: ${r.start_date}`,
    r.due_date && `Must finish by: ${r.due_date} (${daysBetween(r.start_date, r.due_date) + 1} calendar days)`,
    `Study days: ${r.study_days.length === 7 ? "every day" : r.study_days.map((d) => DAY_NAMES[d]).join(", ")}`,
    perDay && `Study time: ${fmtMinutes(perDay)} per study day`,
    available && `Total time available: ${fmtMinutes(available)} over ${window!.length} study days`,
    `Size: ${target}.`,
  ].filter(Boolean) as string[];

  if (playlist) {
    const total = playlist.videos.reduce((s, v) => s + (v.seconds ?? 0), 0);
    lines.push(
      "",
      `YouTube playlist${playlist.title ? ` "${playlist.title}"` : ""}: ${playlist.videos.length} videos${total ? `, ${fmtMinutes(total / 60)} in all` : ""}${playlist.truncated ? " (only the first part of a longer playlist is listed)" : ""}.`,
      "Videos (number. title [length]):",
      ...playlist.videos.map((v, i) => `${i + 1}. ${v.title.slice(0, 150)}${v.seconds ? ` [${fmtMinutes(v.seconds / 60)}]` : ""}`),
    );
  } else if (r.playlist_url) {
    lines.push("", `The learner also gave a YouTube playlist (${r.playlist_url}) but its videos couldn't be read. Plan by topic.`);
  }
  return lines.join("\n");
}

/**
 * Counts one AI request, unless the person's or the whole app's daily limit is reached.
 * Each check and its increment are a single statement, so parallel requests can't slip past a limit.
 */
async function takeAiRequest(env: Env, userId: string): Promise<"ok" | "user_limit" | "app_limit"> {
  const db = env.DB;
  const day = utcDay();
  const limits = aiLimits(env);
  if (limits.user < 1) return "user_limit";
  if (limits.total < 1) return "app_limit";
  const mine = await db
    .prepare(
      `INSERT INTO ai_usage (user_id, day, count) VALUES (?1, ?2, 1)
       ON CONFLICT (user_id, day) DO UPDATE SET count = count + 1 WHERE count < ?3 RETURNING count`,
    )
    .bind(userId, day, limits.user)
    .first();
  if (!mine) return "user_limit";
  const all = await db
    .prepare(
      `INSERT INTO ai_usage_total (day, count) VALUES (?1, 1)
       ON CONFLICT (day) DO UPDATE SET count = count + 1 WHERE count < ?2 RETURNING count`,
    )
    .bind(day, limits.total)
    .first();
  if (all) return "ok";
  // The request won't be made, so give it back to the person.
  await db.prepare("UPDATE ai_usage SET count = count - 1 WHERE user_id = ? AND day = ? AND count > 0").bind(userId, day).run();
  return "app_limit";
}

ai.post("/plan", async (c) => {
  const parsed = await parseJson(c, planRequest);
  if (!parsed.ok) return parsed.response;
  const r = parsed.data;
  const user = c.get("user");
  if (!c.env.GEMINI_API_KEY) return c.json<ApiError>({ error: "The AI assistant isn't set up yet (GEMINI_API_KEY is missing).", code: "ai_disabled" }, 503);

  let playlistId: string | null = null;
  if (r.playlist_url) {
    playlistId = playlistIdFrom(r.playlist_url);
    if (!playlistId) {
      return c.json({ error: "Invalid request", issues: [{ path: "playlist_url", message: "Paste a YouTube playlist link (it contains list=…)" }] }, 400);
    }
  }

  const usage = await takeAiRequest(c.env, user.id);
  if (usage !== "ok") {
    const error =
      usage === "user_limit"
        ? `You've used today's ${aiLimits(c.env).user} AI plans. Try again tomorrow.`
        : "The app has reached its limit of AI plans for today. Try again tomorrow.";
    return c.json<ApiError>({ error, code: "ai_limit" }, 429);
  }

  const warnings: string[] = [];
  let playlist: Playlist | null = null;
  if (playlistId) {
    try {
      playlist = await fetchPlaylist(c.env, playlistId);
      if (playlist.truncated) warnings.push(`Only the first ${playlist.videos.length} videos of the playlist were used.`);
    } catch (err) {
      console.error("playlist fetch failed", err);
      warnings.push(`Couldn't read the playlist's videos (${err instanceof Error ? err.message : "unknown error"}), so the plan is by topic. The playlist is still linked to the subject.`);
    }
  }

  let raw: unknown;
  try {
    raw = await generateJson(c.env, { system: SYSTEM, prompt: buildPrompt(r, playlist), schema: AI_SCHEMA });
  } catch (err) {
    if (err instanceof GeminiError) return c.json<ApiError>({ error: err.message, code: "ai_error" }, err.status as 429 | 502 | 503 | 504);
    throw err;
  }
  const out = aiResult.safeParse(raw);
  if (!out.success || out.data.tasks.length === 0) {
    console.error("gemini: unexpected shape", out.success ? "no tasks" : out.error.issues.slice(0, 3));
    return c.json<ApiError>({ error: "The AI's answer didn't contain a plan. Try again or add more detail.", code: "ai_error" }, 502);
  }
  const result = out.data;

  // Clean up the AI's tasks.
  const videos = playlist?.videos ?? [];
  const used = new Set<number>();
  const tasks = result.tasks.slice(0, MAX_PLAN_TASKS).map((t, i) => {
    const idx = [...new Set(t.video_indexes.filter((n) => n >= 1 && n <= videos.length))].sort((a, b) => a - b);
    idx.forEach((n) => used.add(n));
    return {
      key: `t${i}`,
      title: t.title.trim().slice(0, 200) || `Task ${i + 1}`,
      notes: t.notes.trim().slice(0, 4000),
      estimate_minutes: Math.round(Math.min(600, Math.max(5, Number.isFinite(t.estimate_minutes) ? t.estimate_minutes : 60))),
      idx,
    };
  });
  if (result.tasks.length > MAX_PLAN_TASKS) warnings.push(`The AI suggested ${result.tasks.length} tasks; only the first ${MAX_PLAN_TASKS} are kept.`);

  // Videos the AI skipped go with the task that has the nearest earlier video (or the first video task).
  const missed = videos.map((_, i) => i + 1).filter((n) => !used.has(n));
  if (missed.length && tasks.some((t) => t.idx.length)) {
    for (const n of missed) {
      let best = tasks.find((t) => t.idx.length)!;
      for (const t of tasks) if (t.idx.length && t.idx[0] <= n) best = t;
      best.idx = [...best.idx, n].sort((a, b) => a - b);
    }
  } else if (missed.length && videos.length) {
    warnings.push("The AI didn't match tasks to playlist videos; open the playlist from the subject's materials.");
  }

  const withLinks = tasks.map(({ idx, ...t }) => ({
    ...t,
    links: idx.slice(0, 20).map<PlanLink>((n) => ({ url: videoUrl(videos[n - 1].id, playlist!.id), title: videos[n - 1].title.slice(0, 200) })),
  }));

  const { tasks: scheduled, summary } = scheduleTasks(withLinks, r);
  if (!summary.fits && summary.available_minutes != null) {
    warnings.push(
      `This plan needs about ${fmtMinutes(summary.total_minutes)} but you have about ${fmtMinutes(summary.available_minutes)} before ${r.due_date}. Dates are spread to finish on time; consider more study time, a later date or fewer tasks.`,
    );
  }

  const subjectLinks: PlanLink[] = [];
  if (r.playlist_url) {
    subjectLinks.push({
      url: playlist?.url ?? (playlistId ? `https://www.youtube.com/playlist?list=${playlistId}` : r.playlist_url),
      title: (playlist?.title ? `Playlist: ${playlist.title}` : "YouTube playlist").slice(0, 200),
    });
  }

  const draft: PlanDraft = {
    subject: { name: (result.subject_name.trim() || r.subject).slice(0, 100), description: result.subject_description.trim().slice(0, 2000) },
    tasks: scheduled satisfies DraftTask[],
    subject_links: subjectLinks,
    schedule: summary,
    warnings: [...warnings, ...result.warnings.map((w) => w.trim()).filter(Boolean).slice(0, 5)],
    model: geminiModel(c.env),
  };
  return c.json(draft);
});

// --- Save --------------------------------------------------------------------

ai.post("/plan/save", async (c) => {
  const parsed = await parseJson(c, planSave);
  if (!parsed.ok) return parsed.response;
  const d = parsed.data;
  const user = c.get("user");
  const db = c.env.DB;
  const statements: D1PreparedStatement[] = [];

  let subjectId: string;
  let baseOrder = 0;
  if (d.subject.mode === "existing") {
    const s = await db
      .prepare(
        `SELECT s.id, (SELECT COALESCE(MAX(sort_order), -1) + 1 FROM tasks WHERE subject_id = s.id) AS next
           FROM subjects s WHERE s.id = ? AND s.user_id = ?`,
      )
      .bind(d.subject.id, user.id)
      .first<{ id: string; next: number }>();
    if (!s) return c.json<ApiError>({ error: "Subject not found" }, 404);
    subjectId = s.id;
    baseOrder = s.next;
  } else {
    const agg = await db
      .prepare("SELECT COALESCE(MAX(sort_order), -1) + 1 AS next, COUNT(*) AS n FROM subjects WHERE user_id = ?")
      .bind(user.id)
      .first<{ next: number; n: number }>();
    subjectId = crypto.randomUUID();
    statements.push(
      db
        .prepare(`INSERT INTO subjects (id, user_id, name, description, color, target_date, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .bind(
          subjectId,
          user.id,
          d.subject.name,
          d.subject.description || null,
          SUBJECT_COLORS[(agg?.n ?? 0) % SUBJECT_COLORS.length],
          d.subject.target_date ?? null,
          agg?.next ?? 0,
        ),
    );
  }

  // Materials: one per distinct URL; reuse ones the subject already has.
  const byUrl = new Map<string, { id: string; title: string; isNew: boolean }>();
  const allLinks = [...d.subject_links, ...d.tasks.flatMap((t) => t.links)];
  if (d.subject.mode === "existing" && allLinks.length) {
    const { results } = await db
      .prepare("SELECT id, url FROM materials WHERE user_id = ? AND subject_id = ? AND url IN (SELECT value FROM json_each(?))")
      .bind(user.id, subjectId, JSON.stringify([...new Set(allLinks.map((l) => l.url))]))
      .all<{ id: string; url: string }>();
    for (const m of results) byUrl.set(m.url, { id: m.id, title: "", isNew: false });
  }
  for (const l of allLinks) if (!byUrl.has(l.url)) byUrl.set(l.url, { id: crypto.randomUUID(), title: l.title, isNew: true });

  const taskRows = d.tasks.map((t, i) => ({
    id: crypto.randomUUID(),
    title: t.title,
    notes: t.notes?.trim() || null,
    start: t.start_date ?? null,
    due: t.due_date ?? null,
    est: t.estimate_minutes ?? null,
    ord: baseOrder + i,
  }));
  const newMaterials = [...byUrl.entries()].filter(([, m]) => m.isNew).map(([url, m]) => ({ id: m.id, url, title: m.title }));
  const links = d.tasks.flatMap((t, i) => [...new Set(t.links.map((l) => byUrl.get(l.url)!.id))].map((m) => ({ t: taskRows[i].id, m })));

  // One statement per table (rows passed as JSON), so a big plan stays within D1's per-request query limits.
  // db.batch runs them in a single transaction: all or nothing.
  statements.push(
    db
      .prepare(
        `INSERT INTO tasks (id, user_id, subject_id, title, notes, start_date, due_date, estimate_minutes, priority, status, sort_order)
         SELECT json_extract(value, '$.id'), ?1, ?2, json_extract(value, '$.title'), json_extract(value, '$.notes'),
                json_extract(value, '$.start'), json_extract(value, '$.due'), json_extract(value, '$.est'), 2, 'todo',
                json_extract(value, '$.ord')
           FROM json_each(?3)`,
      )
      .bind(user.id, subjectId, JSON.stringify(taskRows)),
  );
  if (newMaterials.length) {
    statements.push(
      db
        .prepare(
          `INSERT INTO materials (id, user_id, subject_id, kind, title, url)
           SELECT json_extract(value, '$.id'), ?1, ?2, 'link', json_extract(value, '$.title'), json_extract(value, '$.url')
             FROM json_each(?3)`,
        )
        .bind(user.id, subjectId, JSON.stringify(newMaterials)),
    );
  }
  if (links.length) {
    statements.push(
      db
        .prepare(`INSERT OR IGNORE INTO task_materials (task_id, material_id) SELECT json_extract(value, '$.t'), json_extract(value, '$.m') FROM json_each(?1)`)
        .bind(JSON.stringify(links)),
    );
  }
  await db.batch(statements);

  return c.json<PlanSaveResult>({ subject_id: subjectId, tasks_created: taskRows.length, materials_created: newMaterials.length }, 201);
});
