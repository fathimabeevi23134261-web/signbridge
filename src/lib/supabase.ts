// Server-side Supabase client (REST, no SDK). Imported only by server code:
// the secret key bypasses row level security and must never reach the browser.

const TIMEOUT_MS = 10_000;
/** Supabase returns at most this many rows per request by default. */
const PAGE = 1000;

export class StoreError extends Error {
  /** HTTP status of the refused request, when there was one. */
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.status = status;
  }
}

export function supabaseConfigured(): boolean {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SECRET_KEY);
}

/** One PostgREST call. `path` is "table?filters". Returns the rows when the call asks for them. */
export async function supabase<T = unknown>(path: string, init: { method?: string; body?: unknown; prefer?: string } = {}): Promise<T[]> {
  const base = process.env.SUPABASE_URL!.replace(/\/+$/, "");
  let res: Response;
  try {
    res = await fetch(`${base}/rest/v1/${path}`, {
      method: init.method ?? "GET",
      headers: {
        apikey: process.env.SUPABASE_SECRET_KEY!,
        "Content-Type": "application/json",
        ...(init.prefer ? { Prefer: init.prefer } : {}),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    throw new StoreError("Could not reach Supabase. Check the server's internet connection.");
  }
  const text = await res.text();
  if (!res.ok) {
    let code = "";
    try {
      code = (JSON.parse(text) as { code?: string }).code ?? "";
    } catch {}
    // Details go to the server log only, never to clients.
    console.error(`[supabase] ${init.method ?? "GET"} ${path.split("?")[0]} HTTP ${res.status} ${code}`);
    if (code === "PGRST205" || code === "42P01") throw new StoreError("The Supabase tables are missing. Run supabase/schema.sql in the Supabase SQL Editor.");
    if (res.status === 401 || res.status === 403) throw new StoreError("Supabase refused the server key. Check SUPABASE_SECRET_KEY and the grants in supabase/schema.sql.");
    throw new StoreError(`Supabase request failed (${res.status}).`, res.status);
  }
  return text ? (JSON.parse(text) as T[]) : [];
}

/** Reads up to `max` rows, page by page. `path` must include an order. */
export async function supabaseAll<T>(path: string, max = Infinity): Promise<T[]> {
  const out: T[] = [];
  while (out.length < max) {
    const limit = Math.min(PAGE, max - out.length);
    const rows = await supabase<T>(`${path}&limit=${limit}&offset=${out.length}`);
    out.push(...rows);
    if (rows.length < limit) break;
  }
  return out;
}

/** Postgres timestamp to the "YYYY-MM-DD HH:MM:SS" UTC text the app already uses. */
export function toSqlUtc(ts: string): string {
  return new Date(ts).toISOString().slice(0, 19).replace("T", " ");
}
