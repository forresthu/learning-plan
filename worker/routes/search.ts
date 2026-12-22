import { Hono } from "hono";
import { searchQuery } from "../../shared/schemas";
import type { ApiError, DriveContentHit, SearchEntity, SearchHit, SearchResponse } from "../../shared/types";
import { HL_END, HL_START } from "../../shared/types";
import type { AppEnv } from "../types";
import { driveFetch } from "../lib/drive";
import { buildFtsQuery, driveQueryLiteral } from "../lib/search";
import { parseValue } from "../lib/validate";
import { driveErrorResponse } from "./drive";

interface HitRow {
  entity_type: SearchEntity;
  entity_id: string;
  title_hl: string;
  snippet: string;
  subject_id: string | null;
  subject_name: string | null;
  subject_color: string | null;
  subject_archived: number | null;
  status: string | null;
  due_date: string | null;
  kind: string | null;
  url: string | null;
  mime_type: string | null;
}

export const search = new Hono<AppEnv>();

/** GET /api/search?q=…&type=task&subject=…&archived=1 */
search.get("/", async (c) => {
  const parsed = parseValue(c, searchQuery, c.req.query());
  if (!parsed.ok) return parsed.response;
  const { q, type, subject, archived, limit = 50 } = parsed.data;
  const user = c.get("user");
  const fts = buildFtsQuery(q);
  if (!fts) return c.json<SearchResponse>({ query: q, hits: [], counts: { subject: 0, task: 0, material: 0 } });

  // Filters shared by the results and the per-type counts.
  const where = ["search_index MATCH ?", "si.user_id = ?"];
  const binds: unknown[] = [fts, user.id];
  if (subject) {
    where.push("si.subject_id = ?");
    binds.push(subject);
  }
  if (archived !== "1") where.push("(s.archived IS NULL OR s.archived = 0)");
  const from = `FROM search_index si LEFT JOIN subjects s ON s.id = si.subject_id AND s.user_id = si.user_id`;

  const hitWhere = type ? [...where, "si.entity_type = ?"] : where;
  const hitBinds = type ? [...binds, type] : binds;

  const db = c.env.DB;
  try {
    const [hits, counts] = await db.batch([
      db
        .prepare(
          `SELECT si.entity_type, si.entity_id,
                  highlight(search_index, 4, ?, ?) AS title_hl,
                  snippet(search_index, 5, ?, ?, '…', 14) AS snippet,
                  s.id AS subject_id, s.name AS subject_name, s.color AS subject_color, s.archived AS subject_archived,
                  t.status, t.due_date, m.kind, m.url, m.mime_type
             ${from}
             LEFT JOIN tasks t ON si.entity_type = 'task' AND t.id = si.entity_id
             LEFT JOIN materials m ON si.entity_type = 'material' AND m.id = si.entity_id
            WHERE ${hitWhere.join(" AND ")}
            -- Title matches count 5x; open tasks before finished ones on ties.
            ORDER BY bm25(search_index, 0, 0, 0, 0, 5.0, 1.0)
                     + CASE WHEN t.status IN ('done', 'skipped') THEN 0.5 ELSE 0 END
            LIMIT ?`,
        )
        .bind(HL_START, HL_END, HL_START, HL_END, ...hitBinds, limit),
      db.prepare(`SELECT si.entity_type AS type, COUNT(*) AS n ${from} WHERE ${where.join(" AND ")} GROUP BY si.entity_type`).bind(...binds),
    ]);

    const rows = hits.results as unknown as HitRow[];
    const res: SearchResponse = {
      query: q,
      counts: { subject: 0, task: 0, material: 0 },
      hits: rows.map((r): SearchHit => ({
        type: r.entity_type,
        id: r.entity_id,
        title: r.title_hl,
        // snippet() returns the start of the body even if only the title matched; keep it only if it has a match.
        snippet: r.snippet.includes(HL_START) ? r.snippet : "",
        subject: r.subject_id
          ? { id: r.subject_id, name: r.subject_name!, color: r.subject_color!, archived: !!r.subject_archived }
          : null,
        ...(r.entity_type === "task" ? { status: r.status!, due_date: r.due_date } : {}),
        ...(r.entity_type === "material" ? { kind: r.kind!, url: r.url, mime_type: r.mime_type } : {}),
      })),
    };
    for (const row of counts.results as { type: SearchEntity; n: number }[]) res.counts[row.type] = row.n;
    return c.json(res);
  } catch (e) {
    // Should not happen thanks to buildFtsQuery, but never 500 on odd input.
    if (e instanceof Error && /fts5|syntax/i.test(e.message)) {
      console.warn("search: rejected query", e.message);
      return c.json<ApiError>({ error: "Couldn't understand that search" }, 400);
    }
    throw e;
  }
});

/**
 * GET /api/search/drive?q=…  Searches inside Drive files the app can access (drive.file), using Drive's full-text index,
 * and returns the ones that are materials here. Separate from /search because it's slower and needs Drive access.
 */
search.get("/drive", async (c) => {
  const parsed = parseValue(c, searchQuery.pick({ q: true }), c.req.query());
  if (!parsed.ok) return parsed.response;
  const user = c.get("user");
  const db = c.env.DB;

  // Skip the Drive call entirely if there are no Drive materials.
  const any = await db.prepare("SELECT 1 FROM materials WHERE user_id = ? AND drive_file_id IS NOT NULL LIMIT 1").bind(user.id).first();
  if (!any) return c.json<DriveContentHit[]>([]);

  const words = parsed.data.q.replace(/"/g, " ").trim();
  const params = new URLSearchParams({
    q: `fullText contains ${driveQueryLiteral(words)} and trashed = false`,
    fields: "files(id)",
    pageSize: "50",
    spaces: "drive",
  });
  try {
    const res = await driveFetch(c.env, user.id, `/files?${params}`);
    if (!res.ok) {
      console.error("search: drive files.list failed", res.status, (await res.text()).slice(0, 300));
      return c.json<ApiError>({ error: "Couldn't search Google Drive" }, 502);
    }
    const ids = ((await res.json()) as { files?: { id: string }[] }).files?.map((f) => f.id) ?? [];
    if (ids.length === 0) return c.json<DriveContentHit[]>([]);
    const { results } = await db
      .prepare(
        `SELECT m.id AS material_id, m.title, m.url, m.mime_type, s.id AS sid, s.name AS sname, s.color AS scolor
           FROM materials m LEFT JOIN subjects s ON s.id = m.subject_id
          WHERE m.user_id = ? AND m.drive_file_id IN (${ids.map(() => "?").join(",")})
          ORDER BY m.title`,
      )
      .bind(user.id, ...ids)
      .all<{ material_id: string; title: string; url: string | null; mime_type: string | null; sid: string | null; sname: string; scolor: string }>();
    return c.json<DriveContentHit[]>(
      results.map((r) => ({
        material_id: r.material_id,
        title: r.title,
        url: r.url,
        mime_type: r.mime_type,
        subject: r.sid ? { id: r.sid, name: r.sname, color: r.scolor } : null,
      })),
    );
  } catch (e) {
    return driveErrorResponse(c, e);
  }
});
