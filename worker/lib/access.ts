// Optional Cloudflare Access check (defence in depth). When ACCESS_TEAM_DOMAIN and ACCESS_AUD are set,
// every request that reaches the Worker must carry a valid Access token (RS256 JWT) for an allowed email.
import { base64UrlDecode } from "./crypto";

interface Jwk extends JsonWebKey {
  kid: string;
}

let jwksCache: { domain: string; keys: Map<string, CryptoKey>; fetchedAt: number } | null = null;

async function keysFor(domain: string, force = false): Promise<Map<string, CryptoKey>> {
  if (!force && jwksCache?.domain === domain && Date.now() - jwksCache.fetchedAt < 3600_000) return jwksCache.keys;
  const res = await fetch(`https://${domain}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error(`Access certs fetch failed (${res.status})`);
  const { keys } = (await res.json()) as { keys: Jwk[] };
  const map = new Map<string, CryptoKey>();
  for (const k of keys) {
    map.set(k.kid, await crypto.subtle.importKey("jwk", k, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]));
  }
  jwksCache = { domain, keys: map, fetchedAt: Date.now() };
  return map;
}

export function accessEnabled(env: Env): boolean {
  return Boolean(env.ACCESS_TEAM_DOMAIN?.trim() && env.ACCESS_AUD?.trim());
}

/** Returns the verified email, or null if the token is missing or invalid. */
export async function verifyAccess(env: Env, req: Request): Promise<string | null> {
  const token =
    req.headers.get("cf-access-jwt-assertion") ??
    /(?:^|;\s*)CF_Authorization=([^;]+)/.exec(req.headers.get("cookie") ?? "")?.[1] ??
    null;
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const dec = new TextDecoder();
    const header = JSON.parse(dec.decode(base64UrlDecode(parts[0]))) as { alg: string; kid: string };
    const claims = JSON.parse(dec.decode(base64UrlDecode(parts[1]))) as { aud: string | string[]; exp: number; nbf?: number; iss: string; email?: string };
    if (header.alg !== "RS256") return null;
    const domain = env.ACCESS_TEAM_DOMAIN!.trim().replace(/^https?:\/\//, "").replace(/\/$/, "");
    let key = (await keysFor(domain)).get(header.kid);
    if (!key) key = (await keysFor(domain, true)).get(header.kid); // keys rotated
    if (!key) return null;
    const ok = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      key,
      base64UrlDecode(parts[2]),
      new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
    );
    if (!ok) return null;
    const now = Math.floor(Date.now() / 1000);
    const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!aud.includes(env.ACCESS_AUD!.trim())) return null;
    if (claims.exp < now - 60 || (claims.nbf && claims.nbf > now + 60)) return null;
    if (claims.iss !== `https://${domain}`) return null;
    const email = claims.email?.toLowerCase();
    const allowed = env.ALLOWED_EMAILS.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
    return email && allowed.includes(email) ? email : null;
  } catch (e) {
    console.warn("access: token check failed", e instanceof Error ? e.message : e);
    return null;
  }
}
