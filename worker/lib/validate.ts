import type { Context } from "hono";
import type { z } from "zod";
import type { ValidationError } from "../../shared/types";
import type { AppEnv } from "../types";

type Result<T> = { ok: true; data: T } | { ok: false; response: Response };

/** Parses the JSON body with a zod schema; on failure returns a 400 response listing the issues. */
export async function parseJson<S extends z.ZodType>(c: Context<AppEnv>, schema: S): Promise<Result<z.output<S>>> {
  const body = await c.req.json().catch(() => undefined);
  return parseValue(c, schema, body);
}

export function parseValue<S extends z.ZodType>(c: Context<AppEnv>, schema: S, value: unknown): Result<z.output<S>> {
  const parsed = schema.safeParse(value);
  if (parsed.success) return { ok: true, data: parsed.data };
  const body: ValidationError = {
    error: "Invalid request",
    issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
  };
  return { ok: false, response: c.json(body, 400) };
}

/** Builds "col = ?" pairs for an UPDATE from the keys present in `data`. */
export function updateClause(data: Record<string, unknown>, allowed: readonly string[]) {
  const cols: string[] = [];
  const values: unknown[] = [];
  for (const key of allowed) {
    if (key in data && data[key] !== undefined) {
      cols.push(`${key} = ?`);
      const v = data[key];
      values.push(typeof v === "boolean" ? (v ? 1 : 0) : v);
    }
  }
  return { cols, values };
}

export const nowIso = () => new Date().toISOString();
