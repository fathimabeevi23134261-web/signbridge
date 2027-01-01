// Runs once when the server starts. Vercel has no server that stays on: there
// Vercel Cron calls /api/cron instead (vercel.json).
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && !process.env.VERCEL) {
    const { startScheduler } = await import("@/lib/scheduler");
    startScheduler();
  }
}
