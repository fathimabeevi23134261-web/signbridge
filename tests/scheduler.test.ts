import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { backupDatabase, initDatabase } from "@/lib/db";
import { JOBS, latestSlot, runDueJobs, type Job } from "@/lib/scheduler";
import { claimRun, deleteRunsBefore, listRuns } from "@/lib/store";

const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min);

describe("schedules", () => {
  const cases: [string, Date, Date][] = [
    ["daily 02:00", at(2027, 1, 5, 2, 0), at(2027, 1, 5, 2)],
    ["daily 02:00", at(2027, 1, 1, 1, 59), at(2026, 12, 31, 2)],
    ["weekly sun 02:30", at(2027, 1, 6, 12), at(2027, 1, 3, 2, 30)],
    ["weekly sun 02:30", at(2027, 1, 3, 2, 29), at(2026, 12, 27, 2, 30)],
    ["monthly 1 03:00", at(2027, 1, 1, 2), at(2026, 12, 1, 3)],
    ["monthly 31 03:00", at(2027, 3, 1), at(2027, 2, 28, 3)],
    [" Every  2h ", new Date("2027-01-01T05:10:00Z"), new Date("2027-01-01T04:00:00Z")],
    ["every 15m", new Date("2027-01-01T05:16:00Z"), new Date("2027-01-01T05:15:00Z")],
  ];
  for (const [schedule, now, expected] of cases) {
    it(`${schedule.trim()} at ${now.toISOString()}`, () => assert.equal(latestSlot(schedule, now)?.toISOString(), expected.toISOString()));
  }
  it("accepts off and rejects anything unreadable", () => {
    assert.equal(latestSlot("off", new Date()), null);
    for (const bad of ["", "daily", "daily 24:00", "weekly 02:00", "monthly 32 02:00", "every 0m", "* * * * *"]) assert.throws(() => latestSlot(bad, new Date()), /Unknown schedule/);
  });
  it("every built-in schedule is valid", () => {
    for (const j of JOBS) assert.ok(latestSlot(j.schedule, new Date()), j.id);
  });
});

// The app's database is replaced by one in memory: the real file is never opened.
const shared = globalThis as unknown as { __signbridgeDb?: DatabaseSync };
const realFetch = globalThis.fetch;
const ENV = ["VERCEL", "SUPABASE_URL", "SUPABASE_SECRET_KEY", "CRON_TEST"];
let saved: (string | undefined)[];
let count: number;
let time: Date;
const job = (over: Partial<Job> = {}): Job => ({ id: "test", env: "CRON_TEST", schedule: "every 1h", run: async () => `run ${++count}`, ...over });
const run = (...jobs: Job[]) => runDueJobs({ jobs, now: () => time, retryDelays: [0, 0] });

beforeEach(() => {
  saved = ENV.map((k) => process.env[k]);
  for (const k of ENV) delete process.env[k];
  shared.__signbridgeDb = new DatabaseSync(":memory:");
  initDatabase(shared.__signbridgeDb);
  count = 0;
  time = new Date("2027-01-01T05:10:00Z");
});
afterEach(() => {
  ENV.forEach((k, i) => (saved[i] === undefined ? delete process.env[k] : (process.env[k] = saved[i])));
  shared.__signbridgeDb!.close();
  delete shared.__signbridgeDb;
  globalThis.fetch = realFetch;
});

describe("running tasks", () => {
  it("runs once per slot, then again in the next slot, and keeps the history", async () => {
    await run(job());
    await run(job());
    assert.equal(count, 1);
    time = new Date("2027-01-01T06:00:00Z");
    await run(job());
    assert.equal(count, 2);
    const [latest, first] = await listRuns(10, "test");
    assert.equal(latest.scheduled_for, "2027-01-01T06:00:00.000Z");
    assert.deepEqual([first.status, first.detail, first.attempts, first.error], ["success", "run 1", 1, null]);
    assert.ok(first.finished_at && first.duration_ms !== null);
  });

  it("does not run twice when two triggers arrive together", async () => {
    await Promise.all([run(job()), run(job()), run(job())]);
    assert.equal(count, 1);
  });

  it("catches up one missed slot, not all of them", async () => {
    await run(job());
    time = new Date("2027-01-03T12:30:00Z");
    await run(job());
    await run(job());
    assert.equal(count, 2);
  });

  it("does not overlap a run that is still going, and recovers one that was cut off", async () => {
    await claimRun("test", "2027-01-01T04:00:00.000Z", "2027-01-01T05:00:00.000Z");
    await run(job());
    assert.equal(count, 0);
    time = new Date("2027-01-01T05:16:00Z");
    await run(job());
    assert.equal(count, 1);
    const cut = (await listRuns(10, "test"))[1];
    assert.equal(cut.status, "failed");
    assert.match(cut.error!, /Interrupted/);
  });

  it("retries, then stores the error, and other tasks still run", async () => {
    let tries = 0;
    const failing = job({ id: "failing", run: async () => { tries++; throw new Error("disk full"); } });
    const flaky = job({ id: "flaky", run: async () => { if (++count < 2) throw new Error("busy"); return "ok"; } });
    const { runs } = await run(failing, flaky);
    await run(failing);
    assert.equal(tries, 3);
    assert.deepEqual(runs.map((r) => [r.job_id, r.status, r.attempts, r.error]), [["failing", "failed", 3, "disk full"], ["flaky", "success", 2, null]]);
    assert.equal((await listRuns(1, "failing"))[0].error, "disk full");
  });

  it("takes the schedule from the environment; off and unreadable values do not run", async () => {
    process.env.CRON_TEST = "off";
    assert.deepEqual(await run(job()), { runs: [], problems: [] });
    process.env.CRON_TEST = "sometimes";
    assert.match((await run(job())).problems[0], /Unknown schedule "sometimes"/);
    assert.equal(count, 0);
    process.env.CRON_TEST = "every 5m";
    assert.equal((await run(job())).runs[0].scheduled_for, "2027-01-01T05:10:00.000Z");
  });

  it("deletes only old run records", async () => {
    await run(job());
    time = new Date("2027-01-02T05:10:00Z");
    await run(job());
    await deleteRunsBefore("2027-01-02T00:00:00.000Z");
    assert.deepEqual((await listRuns(10)).map((r) => r.scheduled_for), ["2027-01-02T05:00:00.000Z"]);
  });
});

describe("database backup", () => {
  it("makes a readable copy and removes only its own oldest copies", () => {
    const dir = mkdtempSync(join(tmpdir(), "signbridge-backup-"));
    try {
      for (const f of ["signbridge-before-001.db", "signbridge-scheduled-2001.db", "signbridge-scheduled-2002.db"]) writeFileSync(join(dir, f), "");
      const name = backupDatabase(shared.__signbridgeDb!, dir, 2);
      assert.deepEqual(readdirSync(dir).sort(), ["signbridge-before-001.db", "signbridge-scheduled-2002.db", name].sort());
      const copy = new DatabaseSync(join(dir, name), { readOnly: true });
      assert.ok((copy.prepare("SELECT COUNT(*) AS n FROM sign_animations").get() as { n: number }).n > 0);
      copy.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("hosted site", () => {
  it("keeps runs in Supabase, and skips a slot another call has taken", async () => {
    Object.assign(process.env, { VERCEL: "1", SUPABASE_URL: "https://example.supabase.co", SUPABASE_SECRET_KEY: "test-key" });
    const calls: { method: string; url: string; body: Record<string, unknown> }[] = [];
    let taken = false;
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      calls.push({ method: init.method!, url, body: init.body ? JSON.parse(String(init.body)) : {} });
      if (init.method === "GET") return Response.json([]);
      return init.method === "POST" && taken ? Response.json({ code: "23505" }, { status: 409 }) : new Response(null, { status: 204 });
    }) as typeof fetch;

    await run(job(), job({ id: "disk", localOnly: true }));
    assert.equal(count, 1);
    assert.deepEqual(calls.map((c) => c.method), ["GET", "PATCH", "POST", "PATCH"]);
    assert.match(calls[3].url, /job_runs\?job_id=eq\.test&scheduled_for=eq\.2027-01-01T05%3A00%3A00\.000Z$/);
    assert.equal(calls[3].body.status, "success");

    taken = true;
    assert.deepEqual(await run(job()), { runs: [], problems: [] });
    assert.equal(count, 1);
  });

  it("reports a missing Supabase setup instead of running without a lock", async () => {
    process.env.VERCEL = "1";
    assert.match((await run(job())).problems[0], /need Supabase/);
    assert.equal(count, 0);
  });
});
