import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { addEvent, clearHistory, correctEvent, deleteEvent, deleteSamples, listHistory, saveAiSign, withStore } from "@/lib/store";

// Supabase requests are checked against a stand-in fetch: no network.
type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };
const realFetch = globalThis.fetch;
const env = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SECRET_KEY };
let calls: Call[] = [];
let reply: (c: Call) => { status?: number; body?: unknown };

beforeEach(() => {
  process.env.SUPABASE_URL = "https://example.supabase.co/";
  process.env.SUPABASE_SECRET_KEY = "test-key";
  calls = [];
  reply = () => ({ body: [] });
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    const c = { url: String(url), method: init.method!, headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(c);
    const r = reply(c);
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), { status: r.status ?? 200 });
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const [k, v] of [["SUPABASE_URL", env.url], ["SUPABASE_SECRET_KEY", env.key]] as const) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe("supabase store", () => {
  it("adds an event and returns its id", async () => {
    reply = () => ({ status: 201, body: [{ id: 7 }] });
    const id = await addEvent({ event_type: "recognition", predicted_label: "A", confidence: 0.9, corrected_label: null, input_text: null, classifier: "isl" });
    assert.equal(id, 7);
    assert.equal(calls[0].url, "https://example.supabase.co/rest/v1/recognition_history?select=id");
    assert.equal(calls[0].headers.apikey, "test-key");
  });

  it("reads past the 1000-row page limit and keeps the SQLite time format", async () => {
    const row = { id: 1, created_at: "2026-12-30T10:20:30.123+05:30" };
    reply = (c) => ({ body: Array(Number(new URL(c.url).searchParams.get("limit"))).fill(row) });
    const rows = await listHistory(1500);
    assert.equal(rows.length, 1500);
    assert.deepEqual(calls.map((c) => new URL(c.url).searchParams.get("offset")), ["0", "1000"]);
    assert.equal(rows[0].created_at, "2026-12-30 04:50:30");
  });

  it("reports a missing event, and never sends a malformed id", async () => {
    assert.equal(await correctEvent(5, "B"), false);
    assert.equal(await correctEvent(NaN, "B"), false);
    assert.equal(calls.length, 1);
  });

  it("deletes one event by id, and nothing for a malformed id", async () => {
    reply = () => ({ body: [{ id: 5 }] });
    assert.equal(await deleteEvent(5), true);
    assert.equal(calls[0].method, "DELETE");
    assert.match(calls[0].url, /recognition_history\?id=eq\.5&/);
    reply = () => ({ body: [] });
    assert.equal(await deleteEvent(6), false);
    assert.equal(await deleteEvent(NaN), false);
    assert.equal(calls.length, 2);
  });

  it("deletes always carry a filter, with the session escaped", async () => {
    reply = () => ({ status: 204 });
    await clearHistory();
    await deleteSamples("a&id=gt.0");
    assert.match(calls[0].url, /\?id=not\.is\.null$/);
    assert.match(calls[1].url, /\?session_id=eq\.a%26id%3Dgt\.0$/);
  });

  it("replaces an AI sign that already exists", async () => {
    reply = () => ({ status: 201 });
    await saveAiSign("ISL", "WATER", "water", "{}");
    assert.match(calls[0].url, /on_conflict=language,gloss/);
    assert.match(calls[0].headers.Prefer, /merge-duplicates/);
  });

  it("explains missing tables without leaking details", async () => {
    reply = () => ({ status: 404, body: { code: "PGRST205", message: "secret detail" } });
    const res = await withStore(async () => Response.json(await listHistory(10)));
    assert.equal(res.status, 503);
    assert.match(((await res.json()) as { error: string }).error, /schema\.sql/);
  });
});
