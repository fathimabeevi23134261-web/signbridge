import { jsonError } from "@/lib/db";
import { correctEvent, deleteEvent, withStore } from "@/lib/store";

// Store a manual confirmation/correction for a recognition event.
export async function PATCH(request: Request, ctx: RouteContext<"/api/history/[id]">) {
  const { id } = await ctx.params;
  const b = (await request.json().catch(() => null)) as { corrected_label?: string } | null;
  if (!b || typeof b.corrected_label !== "string" || !b.corrected_label) return jsonError("corrected_label is required");
  const label = b.corrected_label.slice(0, 60);
  return withStore(async () => ((await correctEvent(Number(id), label)) ? Response.json({ ok: true }) : jsonError("History entry not found", 404)));
}

/** Remove one entry from the history. */
export async function DELETE(_request: Request, ctx: RouteContext<"/api/history/[id]">) {
  const { id } = await ctx.params;
  return withStore(async () => ((await deleteEvent(Number(id))) ? Response.json({ ok: true }) : jsonError("History entry not found", 404)));
}
