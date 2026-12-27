// Serves the app's videos with support for Range requests. Static assets ignore the Range header, but Safari
// won't play a video without it, and other browsers can't skip ahead.
import type { Context } from "hono";
import type { AppEnv } from "../types";

export async function video(c: Context<AppEnv>): Promise<Response> {
  const res = await c.env.ASSETS.fetch(new Request(c.req.url));
  // An unknown path gets the app's page instead of a file.
  if (!res.ok || !res.headers.get("content-type")?.startsWith("video/")) return c.notFound();

  const headers = {
    "content-type": "video/mp4",
    "accept-ranges": "bytes",
    "cache-control": "public, max-age=31536000, immutable", // the file name has a content hash
  };
  const file = await res.arrayBuffer();
  const size = file.byteLength;
  const m = c.req.header("range")?.match(/^bytes=(\d*)-(\d*)$/);
  // No range, or one we don't handle (several ranges at once): the whole file is a valid answer.
  if (!m || (!m[1] && !m[2])) return new Response(file, { headers });

  // "bytes=5-9", "bytes=5-" (to the end) or "bytes=-5" (the last 5).
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (start > end) return new Response(null, { status: 416, headers: { ...headers, "content-range": `bytes */${size}` } });
  return new Response(file.slice(start, end + 1), { status: 206, headers: { ...headers, "content-range": `bytes ${start}-${end}/${size}` } });
}
