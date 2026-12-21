// Server-side Gemini client (REST, no SDK). Imported only by Route Handlers:
// the API key never reaches the browser.

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";
const TIMEOUT_MS = 45_000;

export type GeminiPart = { text: string } | { inlineData: { mimeType: string; data: string } };

export function geminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY);
}

export function geminiModel(): string {
  return process.env.GEMINI_MODEL || "gemini-2.5-flash";
}

export class GeminiError extends Error {
  constructor(
    message: string,
    public status = 502,
  ) {
    super(message);
  }
}

/**
 * Sends one request and parses the JSON reply. `schema` is an OpenAPI-style
 * response schema, so the model must answer in that shape.
 */
export async function generateJson<T>(opts: { system: string; parts: GeminiPart[]; schema: object; temperature?: number; thinkingBudget?: number }): Promise<T> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new GeminiError("Gemini is not configured on the server (GEMINI_API_KEY is missing).", 503);

  const body = {
    systemInstruction: { parts: [{ text: opts.system }] },
    contents: [{ role: "user", parts: opts.parts }],
    generationConfig: {
      temperature: opts.temperature ?? 0.3,
      responseMimeType: "application/json",
      responseSchema: opts.schema,
      // lower budgets answer faster; only set where speed matters more than depth
      ...(opts.thinkingBudget !== undefined && /2\.5/.test(geminiModel()) ? { thinkingConfig: { thinkingBudget: opts.thinkingBudget } } : {}),
    },
  };

  let res: Response;
  try {
    res = await fetch(`${ENDPOINT}/${encodeURIComponent(geminiModel())}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (e) {
    const timeout = e instanceof DOMException && e.name === "TimeoutError";
    throw new GeminiError(timeout ? "Gemini took too long to answer. Try again." : "Could not reach Gemini. Check the server's internet connection.", 504);
  }

  const data = (await res.json().catch(() => ({}))) as {
    error?: { message?: string; status?: string };
    candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
    promptFeedback?: { blockReason?: string };
  };
  if (!res.ok) {
    // Never echo the raw upstream message to clients: it can include project ids.
    console.error(`[gemini] HTTP ${res.status}: ${data.error?.message ?? "unknown error"}`);
    const status = res.status === 429 ? 429 : 502;
    throw new GeminiError(res.status === 429 ? "Gemini rate limit reached. Wait a minute and try again." : `Gemini request failed (${res.status}).`, status);
  }
  if (data.promptFeedback?.blockReason) throw new GeminiError("Gemini declined this request.", 422);

  const text = (data.candidates?.[0]?.content?.parts ?? [])
    .filter((p) => !p.thought && typeof p.text === "string")
    .map((p) => p.text)
    .join("");
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new GeminiError("Gemini returned an unreadable answer. Try again.");
  }
}

// ---- Request guards ----------------------------------------------------------

const hits = new Map<string, number[]>();

/** Small in-memory limiter so a device on the network cannot burn the API quota. */
export function rateLimited(req: Request, perMinute = 20): boolean {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > perMinute;
}

const B64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** Validates a list of base64 JPEG frames sent by the client. */
export function readFrames(input: unknown, max = 8, maxBytes = 400_000): string[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > max) return null;
  for (const f of input) {
    if (typeof f !== "string" || f.length > maxBytes * 1.37 || !B64.test(f)) return null;
  }
  return input as string[];
}

export const SIGN_LANGUAGES: Record<string, string> = {
  ISL: "Indian Sign Language (ISL)",
  ASL: "American Sign Language (ASL)",
  BSL: "British Sign Language (BSL)",
  Auslan: "Australian Sign Language (Auslan)",
  LSF: "French Sign Language (LSF)",
  DGS: "German Sign Language (DGS)",
  JSL: "Japanese Sign Language (JSL)",
  CSL: "Chinese Sign Language (CSL)",
  Libras: "Brazilian Sign Language (Libras)",
  ArSL: "Arabic Sign Language (ArSL)",
};

export function readLanguage(input: unknown): string {
  return typeof input === "string" && input in SIGN_LANGUAGES ? input : "ISL";
}

export function errorResponse(e: unknown) {
  if (e instanceof GeminiError) return Response.json({ error: e.message }, { status: e.status });
  console.error("[ai]", e);
  return Response.json({ error: "Something went wrong on the server." }, { status: 500 });
}
