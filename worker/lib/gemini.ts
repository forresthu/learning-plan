// Minimal Gemini API client: one generateContent call that must return JSON matching a schema.

export const DEFAULT_GEMINI_MODEL = "gemini-flash-latest";

export class GeminiError extends Error {
  constructor(
    message: string,
    readonly status = 502,
  ) {
    super(message);
  }
}

export function geminiModel(env: Env) {
  return env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
}

export async function generateJson<T>(
  env: Env,
  opts: { system: string; prompt: string; schema: Record<string, unknown>; temperature?: number },
): Promise<T> {
  if (!env.GEMINI_API_KEY) throw new GeminiError("The AI assistant isn't set up yet (GEMINI_API_KEY is missing).", 503);
  const base = env.GEMINI_BASE_URL?.replace(/\/$/, "") || "https://generativelanguage.googleapis.com";
  const model = geminiModel(env);

  let res: Response;
  try {
    res = await fetch(`${base}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: opts.system }] },
        contents: [{ role: "user", parts: [{ text: opts.prompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          responseJsonSchema: opts.schema,
          temperature: opts.temperature ?? 0.4,
          maxOutputTokens: 32_768,
        },
      }),
      signal: AbortSignal.timeout(120_000),
    });
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    throw new GeminiError(timedOut ? "The AI took too long to answer. Try again, or ask for a shorter plan." : "Couldn't reach the AI service.", 504);
  }

  if (!res.ok) {
    const body = await res.json<any>().catch(() => null);
    const msg: string = body?.error?.message ?? "";
    console.error("gemini error", res.status, msg);
    if (res.status === 402) {
      throw new GeminiError("The Gemini account has no credit left. Add funds in Google AI Studio (Billing), or use a key from a free-tier project.", 503);
    }
    if (res.status === 429) throw new GeminiError("The AI service is busy or its free quota is used up. Try again in a minute.", 429);
    if (res.status === 400 && /api key/i.test(msg)) throw new GeminiError("The Gemini API key was rejected. Check GEMINI_API_KEY.", 503);
    if (res.status === 403) throw new GeminiError("The Gemini API key isn't allowed to use this model. Check GEMINI_API_KEY.", 503);
    if (res.status === 404) throw new GeminiError(`Gemini model "${model}" wasn't found. Check GEMINI_MODEL.`, 503);
    throw new GeminiError("The AI service returned an error. Try again.");
  }

  const data = await res.json<any>();
  const cand = data?.candidates?.[0];
  const text: string = (cand?.content?.parts ?? [])
    .filter((p: any) => typeof p.text === "string" && !p.thought)
    .map((p: any) => p.text)
    .join("");
  if (!text) {
    const reason = cand?.finishReason ?? data?.promptFeedback?.blockReason;
    throw new GeminiError(reason === "SAFETY" || reason === "PROHIBITED_CONTENT" ? "The AI declined this request." : "The AI returned an empty answer. Try again.");
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new GeminiError(
      cand?.finishReason === "MAX_TOKENS" ? "The plan was too long for one answer. Ask for fewer tasks or a shorter time span." : "The AI's answer wasn't valid. Try again.",
    );
  }
}
