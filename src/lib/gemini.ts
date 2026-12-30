// Server-side Gemini client (REST, no SDK). Imported only by Route Handlers:
// the API key never reaches the browser.

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";
const TIMEOUT_MS = 50_000;

export type GeminiPart = { text: string } | { inlineData: { mimeType: string; data: string } };

export function geminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY);
}

export function geminiModel(): string {
  return process.env.GEMINI_MODEL || "gemini-3-flash-preview";
}

/** Primary model, then fallbacks used when a model is overloaded or over quota. */
function modelChain(): string[] {
  const fallbacks = (process.env.GEMINI_FALLBACK_MODELS ?? "gemini-3.5-flash,gemini-3.5-flash-lite")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);
  return [...new Set([geminiModel(), ...fallbacks])];
}

// Models that just answered "over quota" (429) or "overloaded" (503) are
// skipped for a while, so each request does not wait for the same refusals again.
const cooldown = new Map<string, number>();
const COOLDOWN_MS = { 429: 60_000, 503: 15_000, 500: 10_000, 404: 600_000 } as Record<number, number>;
const SLOW_COOLDOWN_MS = 30_000;

export class GeminiError extends Error {
  constructor(
    message: string,
    public status = 502,
  ) {
    super(message);
  }
}

/** "fast" keeps answers quick (camera, speech); "deep" lets the model reason (sign authoring). */
type Effort = "fast" | "balanced" | "deep";

function thinkingFor(model: string, effort: Effort) {
  if (/2\.5/.test(model)) return effort === "deep" ? {} : { thinkingConfig: { thinkingBudget: effort === "fast" ? 0 : 1024 } };
  if (/^gemini-[3-9]/.test(model)) return { thinkingConfig: { thinkingLevel: effort === "fast" ? "minimal" : effort === "balanced" ? "low" : "high" } };
  return {};
}

type Reply = {
  error?: { message?: string };
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[];
  promptFeedback?: { blockReason?: string };
};

/**
 * Sends one request and parses the JSON reply. `schema` is an OpenAPI-style
 * response schema, so the model must answer in that shape. Busy or
 * over-quota models are skipped in favour of the next one in the chain.
 * `attemptMs`: give up on a slow model after this long and try the next one.
 */
export async function generateJson<T>(opts: { system: string; parts: GeminiPart[]; schema: object; temperature?: number; effort?: Effort; attemptMs?: number }): Promise<T> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new GeminiError("Gemini is not configured on the server (GEMINI_API_KEY is missing).", 503);

  const started = Date.now();
  let lastStatus = 0;
  const chain = modelChain();
  const ready = chain.filter((m) => (cooldown.get(m) ?? 0) <= Date.now());
  // all cooling down: try the one that recovers first rather than failing outright
  const order = ready.length ? ready : [...chain].sort((a, b) => (cooldown.get(a) ?? 0) - (cooldown.get(b) ?? 0)).slice(0, 1);
  for (const [i, model] of order.entries()) {
    const last = i === order.length - 1;
    const left = Math.max(5_000, TIMEOUT_MS - (Date.now() - started));
    if (Date.now() - started > TIMEOUT_MS) break;
    const body = {
      systemInstruction: { parts: [{ text: opts.system }] },
      contents: [{ role: "user", parts: opts.parts }],
      generationConfig: {
        temperature: opts.temperature ?? 0.3,
        responseMimeType: "application/json",
        responseSchema: opts.schema,
        ...thinkingFor(model, opts.effort ?? "balanced"),
      },
    };
    let res: Response;
    try {
      res = await fetch(`${ENDPOINT}/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(opts.attemptMs && !last ? Math.min(opts.attemptMs, left) : left),
        cache: "no-store",
      });
    } catch (e) {
      const timeout = e instanceof DOMException && e.name === "TimeoutError";
      if (timeout && !last) {
        console.error(`[gemini] ${model} was too slow, trying the next model`);
        cooldown.set(model, Date.now() + SLOW_COOLDOWN_MS);
        continue;
      }
      throw new GeminiError(timeout ? "Gemini took too long to answer. Try again." : "Could not reach Gemini. Check the server's internet connection.", 504);
    }
    const data = (await res.json().catch(() => ({}))) as Reply;
    if (!res.ok) {
      // Never echo the raw upstream message to clients: it can include project ids.
      console.error(`[gemini] ${model} HTTP ${res.status}: ${data.error?.message?.slice(0, 160) ?? "unknown error"}`);
      lastStatus = res.status;
      if (COOLDOWN_MS[res.status]) cooldown.set(model, Date.now() + COOLDOWN_MS[res.status]);
      if (res.status === 429 || res.status === 500 || res.status === 503 || res.status === 404) continue; // try the next model
      throw new GeminiError(`Gemini request failed (${res.status}).`, 502);
    }
    cooldown.delete(model);
    if (data.promptFeedback?.blockReason) throw new GeminiError("Gemini declined this request.", 422);
    const text = (data.candidates?.[0]?.content?.parts ?? [])
      .filter((p) => !p.thought && typeof p.text === "string")
      .map((p) => p.text)
      .join("");
    try {
      return JSON.parse(text) as T;
    } catch {
      console.error(`[gemini] ${model} returned unparseable JSON`);
      continue;
    }
  }
  throw new GeminiError(lastStatus === 429 ? "The Gemini free quota is used up for now. Wait a minute and try again." : "Gemini is busy right now. Try again in a moment.", lastStatus === 429 ? 429 : 503);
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
