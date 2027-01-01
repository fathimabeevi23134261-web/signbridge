// Scheduled tasks. A schedule is a series of time slots, and each task runs at
// most once per slot: the slot is reserved in the job_runs table first. So a
// repeated trigger, a restart or a second server cannot run it twice, and a
// slot missed while the app was closed is caught up once.
//
// Triggers: a timer in the running server (src/instrumentation.ts), or Vercel
// Cron calling /api/cron on the hosted site.
import type { JobRun } from "@/lib/api-types";
import { BACKUP_DIR, backupDatabase, dbIsTemporary, getDb } from "@/lib/db";
import { checkStore, claimRun, deleteRunsBefore, failStaleRuns, finishRun, listRuns } from "@/lib/store";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const TICK_MS = MINUTE;
/** A run that is still open after this long was cut off by a server stop. */
const STALE_MS = 15 * MINUTE;
const RETRY_DELAYS_MS = [2_000, 10_000];
const KEEP_BACKUPS = 4;
const KEEP_RUNS_DAYS = 180;

export interface Job {
  id: string;
  /** Environment variable that overrides the schedule. */
  env: string;
  schedule: string;
  /** The task needs the computer's own disk, so the hosted site skips it. */
  localOnly?: boolean;
  /** Returns a short note for the run history. Must be safe to repeat. */
  run: () => Promise<string>;
}

export const JOBS: Job[] = [
  {
    id: "storage-check",
    env: "CRON_STORAGE_CHECK",
    schedule: "daily 02:00",
    run: async () => `${await checkStore()} is reachable`,
  },
  {
    id: "database-backup",
    env: "CRON_DATABASE_BACKUP",
    schedule: "weekly sun 02:30",
    localOnly: true,
    run: async () => `saved ${backupDatabase(getDb(), BACKUP_DIR, KEEP_BACKUPS)}`,
  },
  {
    id: "run-cleanup",
    env: "CRON_RUN_CLEANUP",
    schedule: "monthly 1 03:00",
    run: async () => {
      await deleteRunsBefore(new Date(Date.now() - KEEP_RUNS_DAYS * DAY).toISOString());
      return `removed run records older than ${KEEP_RUNS_DAYS} days`;
    },
  },
];

// ---- Schedules -----------------------------------------------------------------

const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const UNITS: Record<string, number> = { m: MINUTE, h: 60 * MINUTE, d: DAY };

/** Latest time slot at or before `now`, in the server's time zone; null when the schedule is "off". */
export function latestSlot(schedule: string, now: Date): Date | null {
  const text = schedule.trim().toLowerCase().replace(/\s+/g, " ");
  if (text === "off") return null;

  const every = /^every ([1-9]\d{0,3})([mhd])$/.exec(text);
  if (every) {
    const step = Number(every[1]) * UNITS[every[2]];
    return new Date(Math.floor(now.getTime() / step) * step);
  }

  const timed = /^(daily|weekly (sun|mon|tue|wed|thu|fri|sat)|monthly ([1-9]|[12]\d|3[01])) ([01]?\d|2[0-3]):([0-5]\d)$/.exec(text);
  if (!timed) throw new Error(`Unknown schedule "${schedule}". Use for example "every 6h", "daily 02:00", "weekly sun 02:30", "monthly 1 03:00" or "off".`);
  const [, , weekday, monthDay] = timed;
  const [year, month, today] = [now.getFullYear(), now.getMonth(), now.getDate()];
  const at = (y: number, m: number, d: number) => new Date(y, m, d, Number(timed[4]), Number(timed[5]));

  if (monthDay) {
    // a day the month does not have means its last day
    const inMonth = (m: number) => at(year, m, Math.min(Number(monthDay), new Date(year, m + 1, 0).getDate()));
    return inMonth(month) <= now ? inMonth(month) : inMonth(month - 1);
  }
  const back = weekday ? (now.getDay() - WEEKDAYS.indexOf(weekday) + 7) % 7 : 0;
  const slot = at(year, month, today - back);
  return slot <= now ? slot : at(year, month, today - back - (weekday ? 7 : 1));
}

// ---- Running -------------------------------------------------------------------

const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 1000);

async function execute(job: Job, slot: string, startedAt: Date, retryDelays: number[]): Promise<JobRun> {
  const run: JobRun = { job_id: job.id, scheduled_for: slot, status: "failed", started_at: startedAt.toISOString(), finished_at: null, duration_ms: null, attempts: 0, detail: null, error: null };
  const t0 = performance.now();
  while (run.status !== "success" && run.attempts <= retryDelays.length) {
    if (run.attempts > 0) await new Promise((done) => setTimeout(done, retryDelays[run.attempts - 1]));
    run.attempts++;
    try {
      run.detail = await job.run();
      run.status = "success";
      run.error = null;
    } catch (e) {
      run.error = message(e);
      console.error(`[cron] ${job.id}: attempt ${run.attempts} failed: ${run.error}`);
    }
  }
  run.duration_ms = Math.round(performance.now() - t0);
  run.finished_at = new Date(startedAt.getTime() + run.duration_ms).toISOString();
  return run;
}

// A broken schedule or an unreachable store is found again every minute: log it once until it changes.
const lastProblem = new Map<string, string>();

/** Runs every task whose current slot has not run yet. Never throws; returns the finished runs and any problems. */
export async function runDueJobs({ jobs = JOBS, now = () => new Date(), retryDelays = RETRY_DELAYS_MS }: { jobs?: Job[]; now?: () => Date; retryDelays?: number[] } = {}) {
  const runs: JobRun[] = [];
  const problems: string[] = [];
  for (const job of jobs) {
    if (job.localOnly && dbIsTemporary()) continue;
    try {
      const startedAt = now();
      const slot = latestSlot(process.env[job.env] || job.schedule, startedAt)?.toISOString();
      const [last] = slot ? await listRuns(1, job.id) : [];
      if (slot && !(last && last.scheduled_for >= slot)) {
        await failStaleRuns(job.id, new Date(startedAt.getTime() - STALE_MS).toISOString());
        if (await claimRun(job.id, slot, startedAt.toISOString())) {
          console.log(`[cron] ${job.id}: started`);
          const run = await execute(job, slot, startedAt, retryDelays);
          runs.push(run);
          console.log(`[cron] ${job.id}: ${run.status} in ${run.duration_ms} ms${run.detail ? ` (${run.detail})` : ""}`);
          await finishRun(run);
        }
      }
      lastProblem.delete(job.id);
    } catch (e) {
      const problem = `${job.id}: ${message(e)}`;
      problems.push(problem);
      if (lastProblem.get(job.id) !== problem) console.error(`[cron] ${problem}`);
      lastProblem.set(job.id, problem);
    }
  }
  return { runs, problems };
}

const globalForCron = globalThis as unknown as { __signbridgeCron?: NodeJS.Timeout };

/** Starts the timer of a server that stays on. Calling it again changes nothing. */
export function startScheduler() {
  if (globalForCron.__signbridgeCron) return;
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    await runDueJobs();
    busy = false;
  };
  globalForCron.__signbridgeCron = setInterval(tick, TICK_MS);
  globalForCron.__signbridgeCron.unref();
  console.log(`[cron] scheduler started: ${JOBS.map((j) => `${j.id} (${process.env[j.env] || j.schedule})`).join(", ")}`);
  void tick();
}
