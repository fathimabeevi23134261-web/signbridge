import { getDb, jsonError } from "@/lib/db";

// Store a manual confirmation/correction for a recognition event.
export async function PATCH(request: Request, ctx: RouteContext<"/api/history/[id]">) {
  const { id } = await ctx.params;
  const b = (await request.json().catch(() => null)) as { corrected_label?: string } | null;
  if (!b || typeof b.corrected_label !== "string" || !b.corrected_label) return jsonError("corrected_label is required");
  const res = getDb().prepare("UPDATE recognition_history SET corrected_label = ? WHERE id = ?").run(b.corrected_label.slice(0, 60), Number(id));
  if (res.changes === 0) return jsonError("History entry not found", 404);
  return Response.json({ ok: true });
}
