import { handle } from "@/server/alerts/http";
import { parseCheckIn, scheduleCheckIn } from "@/server/alerts/schedule";

/** Schedules the running Focus's Check-in. */
export async function POST(request: Request) {
  const appUrl = new URL("/", request.url).href;
  return handle(
    request,
    (body) => parseCheckIn(body, Date.now()),
    (token, body) => scheduleCheckIn(token, body, appUrl),
  );
}
