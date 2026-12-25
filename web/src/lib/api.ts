import type { ApiError, ValidationError } from "../../../shared/types";

export class ApiRequestError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

/** fetch wrapper: JSON in/out, cookies included, throws ApiRequestError on non-2xx. */
export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  let res: Response;
  try {
    res = await fetch(path, {
      credentials: "same-origin",
      ...rest,
      headers: { ...(json !== undefined ? { "content-type": "application/json" } : {}), ...headers },
      body: json !== undefined ? JSON.stringify(json) : rest.body,
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ApiRequestError(
      0,
      navigator.onLine ? "Couldn't reach the server. Check your connection and try again." : "You're offline. Changes need a connection.",
    );
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as (ApiError & Partial<ValidationError>) | null;
    // Validation errors say what is wrong in `issues`; "Invalid request" alone doesn't help anyone.
    const issues = [...new Set(body?.issues?.map((i) => i.message))].join(" ");
    throw new ApiRequestError(res.status, issues || (body?.error ?? res.statusText), body?.code);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

/** True when Google Drive access must be granted again (sign in with consent). */
export function isDriveReauth(e: unknown): boolean {
  return e instanceof ApiRequestError && e.code === "drive_reauth";
}
