import { getDb, jsonError, recordReview } from "@/lib/db";
import { parseReview } from "@/lib/review";

// Record the outcome of an ISL review for one sign animation. Only the
// review fields change here; the animation and its capabilities do not.
// Entries without an animation cannot be reviewed.
export async function PATCH(request: Request, ctx: RouteContext<"/api/vocabulary/signs/[id]">) {
  const { id } = await ctx.params;
  const parsed = parseReview(await request.json().catch(() => null));
  if (!parsed.ok) return jsonError(parsed.error);
  const res = recordReview(getDb(), id, parsed.value);
  if (!res.ok) return jsonError(res.error, res.status);
  return Response.json({ ok: true });
}
