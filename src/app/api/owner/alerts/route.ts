import { parsePeriod } from "@/lib/alert-log";
import { alertLog } from "@/server/alert-log";
import { accessToken } from "@/server/alerts/http";
import { asService, type Db } from "@/server/alerts/supabase";
import { ownerCheck } from "@/server/owner";

const PRIVATE = { "Cache-Control": "private, no-store" };

/** The owner Alert page's data. Anyone but the owner is told it isn't there. */
export async function GET(request: Request) {
  const token = accessToken(request);
  let db: Db;
  try {
    db = asService();
  } catch {
    // A build without the server's Supabase keys (a preview) has no owner.
    return Response.json({ error: "notFound" }, { status: 404, headers: PRIVATE });
  }
  const check = await ownerCheck(db, token);
  if (check === "notOwner") return Response.json({ error: "notFound" }, { status: 404, headers: PRIVATE });
  if (check === "unavailable") return Response.json({ error: "unavailable" }, { status: 503, headers: PRIVATE });
  const days = parsePeriod(new URL(request.url).searchParams.get("days"));
  if (days === null) return Response.json({ error: "invalid" }, { status: 400, headers: PRIVATE });
  try {
    return Response.json(await alertLog(db, days), { headers: PRIVATE });
  } catch (error) {
    console.error("Couldn't read the Alert log", error);
    return Response.json({ error: "unavailable" }, { status: 503, headers: PRIVATE });
  }
}
