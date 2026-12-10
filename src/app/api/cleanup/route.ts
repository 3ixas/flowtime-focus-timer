import { asService } from "@/server/alerts/supabase";
import { cleanUp, fromCron } from "@/server/cleanup";

/** The daily clean-up, for Vercel Cron only: anyone else is told it isn't there. */
export async function GET(request: Request) {
  if (!fromCron(request)) return Response.json({ error: "notFound" }, { status: 404 });
  try {
    return Response.json(await cleanUp(asService()));
  } catch (error) {
    console.error("The clean-up failed", error);
    return Response.json({ error: "unavailable" }, { status: 503 });
  }
}
