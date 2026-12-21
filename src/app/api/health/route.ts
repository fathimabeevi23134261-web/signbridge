import { connection } from "next/server";
import { getDb } from "@/lib/db";

export async function GET() {
  await connection();
  try {
    getDb().prepare("SELECT 1").get();
    return Response.json({ db: "ok" });
  } catch (e) {
    return Response.json({ db: "error", message: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
