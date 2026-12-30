// Copies history, training samples and AI signs from the local SQLite
// database to Supabase. The local data is only read, never changed.
// Run once: node --env-file=.env.local scripts/copy-to-supabase.mjs
import { DatabaseSync } from "node:sqlite";

const { SUPABASE_URL: url, SUPABASE_SECRET_KEY: key } = process.env;
if (!url || !key) throw new Error("SUPABASE_URL and SUPABASE_SECRET_KEY are required (.env.local).");

async function call(path, init = {}) {
  const res = await fetch(`${url.replace(/\/+$/, "")}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: key, "Content-Type": "application/json", ...init.headers },
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${path.split("?")[0]}: HTTP ${res.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : [];
}

const db = new DatabaseSync("data/signbridge.db", { readOnly: true });
const utc = (s) => `${s.replace(" ", "T")}Z`;
const tables = {
  recognition_history: ({ id: _id, ...r }) => ({ ...r, created_at: utc(r.created_at) }),
  gesture_samples: ({ id: _id, feature_json, ...r }) => ({ ...r, features: JSON.parse(feature_json), created_at: utc(r.created_at) }),
  ai_signs: (r) => ({ ...r, created_at: utc(r.created_at) }),
};

for (const [table, convert] of Object.entries(tables)) {
  const rows = db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all().map((r) => convert({ ...r }));
  // a table that already has rows is left alone, so a second run cannot duplicate anything
  if ((await call(`${table}?select=created_at&limit=1`)).length) {
    console.log(`${table}: already has data in Supabase, skipped`);
    continue;
  }
  // one request per table: it is stored completely or not at all
  if (rows.length) await call(table, { method: "POST", body: JSON.stringify(rows), headers: { Prefer: "return=minimal" } });
  console.log(`${table}: copied ${rows.length}`);
}
