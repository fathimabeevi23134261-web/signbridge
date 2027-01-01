import { createHash, timingSafeEqual } from "node:crypto";
import { connection } from "next/server";
import { jsonError } from "@/lib/db";
import { runDueJobs } from "@/lib/scheduler";
import { listRuns, withStore } from "@/lib/store";

const sha256 = (s: string) => createHash("sha256").update(s).digest();

// Called by Vercel Cron, which sends CRON_SECRET. Runs the tasks that are due
// and returns them with the latest runs. Closed when no secret is set.
export async function GET(request: Request) {
  await connection();
  const secret = process.env.CRON_SECRET;
  if (!secret || !timingSafeEqual(sha256(request.headers.get("authorization") ?? ""), sha256(`Bearer ${secret}`))) return jsonError("Unauthorized", 401);
  return withStore(async () => {
    const { runs, problems } = await runDueJobs();
    const failed = problems.length > 0 || runs.some((r) => r.status === "failed");
    return Response.json({ ok: !failed, ran: runs, problems, history: await listRuns(20) }, { status: failed ? 500 : 200 });
  });
}
