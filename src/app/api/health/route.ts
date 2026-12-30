import { connection } from "next/server";
import { checkStore } from "@/lib/store";

export async function GET() {
  await connection();
  try {
    return Response.json({ db: "ok", store: await checkStore() });
  } catch (e) {
    return Response.json({ db: "error", message: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
