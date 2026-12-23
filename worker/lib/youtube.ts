// Reads a YouTube playlist's videos (titles and lengths) so the AI can plan around them.
// Uses the YouTube Data API when YOUTUBE_API_KEY is set; otherwise reads the public playlist page.

export interface PlaylistVideo {
  id: string;
  title: string;
  seconds: number | null;
}

export interface Playlist {
  id: string;
  title: string | null;
  url: string;
  videos: PlaylistVideo[];
  /** True if the playlist has more videos than were read. */
  truncated: boolean;
}

export const MAX_VIDEOS = 200;

/** The playlist id from a YouTube URL (or a bare id), or null. */
export function playlistIdFrom(input: string): string | null {
  const s = input.trim();
  if (/^[A-Za-z0-9_-]{10,64}$/.test(s)) return s;
  try {
    const u = new URL(s);
    if (!/(^|\.)youtube\.com$|(^|\.)youtu\.be$/.test(u.hostname)) return null;
    const id = u.searchParams.get("list");
    return id && /^[A-Za-z0-9_-]{10,64}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

export function videoUrl(videoId: string, playlistId?: string) {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}${playlistId ? `&list=${encodeURIComponent(playlistId)}` : ""}`;
}

export async function fetchPlaylist(env: Env, playlistId: string): Promise<Playlist> {
  const url = `https://www.youtube.com/playlist?list=${playlistId}`;
  if (env.YOUTUBE_API_KEY) return { url, ...(await viaApi(env.YOUTUBE_API_KEY, playlistId)) };
  return { url, ...(await viaPage(playlistId)) };
}

/** ISO 8601 duration (PT1H2M3S) to seconds. */
export function isoDurationSeconds(d: string | undefined): number | null {
  const m = d?.match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!m) return null;
  const [, days, h, min, s] = m.map((x) => Number(x ?? 0));
  return days * 86400 + h * 3600 + min * 60 + s;
}

async function viaApi(key: string, playlistId: string) {
  const api = "https://www.googleapis.com/youtube/v3";
  const get = async (path: string, params: Record<string, string>) => {
    const qs = new URLSearchParams({ ...params, key });
    const res = await fetch(`${api}/${path}?${qs}`, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(res.status === 404 ? "Playlist not found or private" : `YouTube API error ${res.status}`);
    return res.json<any>();
  };

  const meta = await get("playlists", { part: "snippet", id: playlistId });
  if (!meta.items?.length) throw new Error("Playlist not found or private");

  const ids: { id: string; title: string }[] = [];
  let pageToken = "";
  let total = 0;
  do {
    const page = await get("playlistItems", {
      part: "snippet",
      playlistId,
      maxResults: "50",
      ...(pageToken ? { pageToken } : {}),
    });
    total = page.pageInfo?.totalResults ?? 0;
    for (const it of page.items ?? []) {
      const vid = it.snippet?.resourceId?.videoId;
      const title = it.snippet?.title;
      if (vid && title && title !== "Private video" && title !== "Deleted video") ids.push({ id: vid, title });
    }
    pageToken = page.nextPageToken ?? "";
  } while (pageToken && ids.length < MAX_VIDEOS);

  const videos = ids.slice(0, MAX_VIDEOS);
  const seconds = new Map<string, number | null>();
  for (let i = 0; i < videos.length; i += 50) {
    const batch = videos.slice(i, i + 50).map((v) => v.id);
    const data = await get("videos", { part: "contentDetails", id: batch.join(","), maxResults: "50" });
    for (const v of data.items ?? []) seconds.set(v.id, isoDurationSeconds(v.contentDetails?.duration));
  }
  return {
    id: playlistId,
    title: (meta.items[0].snippet?.title as string) ?? null,
    videos: videos.map((v) => ({ ...v, seconds: seconds.get(v.id) ?? null })),
    truncated: total > videos.length,
  };
}

async function viaPage(playlistId: string) {
  const res = await fetch(`https://www.youtube.com/playlist?list=${playlistId}&hl=en`, {
    headers: {
      "accept-language": "en-US,en;q=0.9",
      // Skips the EU cookie-consent interstitial.
      cookie: "CONSENT=YES+1; SOCS=CAI",
      "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
    },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`YouTube returned ${res.status}`);
  const html = await res.text();
  const data = extractInitialData(html);
  if (!data) throw new Error("Couldn't read the playlist page");
  const parsed = parseInitialData(data);
  if (parsed.videos.length === 0) throw new Error("Playlist not found, private or empty");
  return { id: playlistId, ...parsed, truncated: parsed.truncated || parsed.videos.length >= 100 };
}

export function extractInitialData(html: string): unknown {
  const marker = html.match(/(?:var ytInitialData|window\["ytInitialData"\])\s*=\s*/);
  if (!marker || marker.index === undefined) return null;
  const start = marker.index + marker[0].length;
  // Find the end of the JSON object by matching braces (strings may contain braces).
  let depth = 0;
  let inStr = false;
  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (inStr) {
      if (ch === "\\") i++;
      else if (ch === '"') inStr = false;
    } else if (ch === '"') inStr = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) {
      try {
        return JSON.parse(html.slice(start, i + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** The "12:34" / "1:02:03" length badge on a lockup thumbnail, in seconds. */
function badgeSeconds(image: any): number | null {
  for (const o of image?.thumbnailViewModel?.overlays ?? []) {
    for (const b of o?.thumbnailBottomOverlayViewModel?.badges ?? []) {
      const text: string | undefined = b?.thumbnailBadgeViewModel?.text;
      if (text && /^\d+(:\d{2}){1,2}$/.test(text)) return text.split(":").reduce((s, p) => s * 60 + Number(p), 0);
    }
  }
  return null;
}

/** Exported for tests. */
export function parseInitialData(data: unknown): { title: string | null; videos: PlaylistVideo[]; truncated: boolean } {
  const videos: PlaylistVideo[] = [];
  const seen = new Set<string>();
  let title: string | null = null;
  const textOf = (t: any): string | null => t?.simpleText ?? t?.runs?.map((r: any) => r.text).join("") ?? null;

  const walk = (node: any, depth: number) => {
    if (!node || typeof node !== "object" || depth > 40 || videos.length >= MAX_VIDEOS) return;
    if (Array.isArray(node)) {
      for (const n of node) walk(n, depth + 1);
      return;
    }
    if (node.playlistMetadataRenderer?.title && !title) title = node.playlistMetadataRenderer.title;
    const r = node.playlistVideoRenderer;
    if (r?.videoId && !seen.has(r.videoId)) {
      const t = textOf(r.title);
      if (t && r.isPlayable !== false) {
        seen.add(r.videoId);
        const secs = Number(r.lengthSeconds);
        videos.push({ id: r.videoId, title: t, seconds: Number.isFinite(secs) && secs > 0 ? secs : null });
      }
    }
    // Newer page format (2025+).
    const l = node.lockupViewModel;
    if (l?.contentId && l.contentType === "LOCKUP_CONTENT_TYPE_VIDEO" && !seen.has(l.contentId)) {
      const t: string | undefined = l.metadata?.lockupMetadataViewModel?.title?.content;
      if (t) {
        seen.add(l.contentId);
        videos.push({ id: l.contentId, title: t, seconds: badgeSeconds(l.contentImage) });
      }
    }
    for (const k in node) if (k !== "playlistVideoRenderer" && k !== "lockupViewModel") walk(node[k], depth + 1);
  };
  walk(data, 0);
  return { title, videos, truncated: videos.length >= MAX_VIDEOS };
}
