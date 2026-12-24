// Secrets and optional vars that are not declared in wrangler.jsonc.
// Set them with `wrangler secret put <NAME>` (production) or in .dev.vars (local).
interface Env {
  /** OAuth 2.0 Web client id from Google Cloud Console. */
  GOOGLE_CLIENT_ID: string;
  /** OAuth 2.0 Web client secret. */
  GOOGLE_CLIENT_SECRET: string;
  /** 32 random bytes, base64. Encrypts the Google refresh token and the OAuth state cookie. */
  APP_SECRET: string;
  /** Optional browser API key for the Google Picker ("attach from Drive"). The picker is hidden without it. */
  GOOGLE_API_KEY?: string;
  /** Optional Cloudflare Access: team domain (e.g. myteam.cloudflareaccess.com). With ACCESS_AUD, the Worker checks Access tokens. */
  ACCESS_TEAM_DOMAIN?: string;
  /** Optional Cloudflare Access: the application's Audience (AUD) tag. */
  ACCESS_AUD?: string;
  /** Gemini API key for the AI plan builder (aistudio.google.com/apikey). The feature is off without it. */
  GEMINI_API_KEY?: string;
  /** Optional Gemini model id. Defaults to gemini-flash-latest. */
  GEMINI_MODEL?: string;
  /** Optional: how many accounts the app accepts. Default 50. */
  MAX_USERS?: string;
  /** Optional: comma-separated Google account emails that may not use the app. */
  BLOCKED_EMAILS?: string;
  /** Optional: AI plans per person per day. Default 5. */
  AI_DAILY_LIMIT?: string;
  /** Optional: AI plans per day for everyone together, which caps the Gemini bill. Default 60. */
  AI_DAILY_LIMIT_TOTAL?: string;
  /** Optional, for tests only: a different Gemini API base URL. */
  GEMINI_BASE_URL?: string;
  /** Optional YouTube Data API key for reading playlists reliably. Without it the public playlist page is read (first 100 videos). */
  YOUTUBE_API_KEY?: string;
  /** Public origin of the app, e.g. http://localhost:5173 in dev. Defaults to the request origin. */
  APP_ORIGIN?: string;
}
