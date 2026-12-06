import { handle } from "@/server/alerts/http";
import { parseBreakEnd, scheduleBreakEnd } from "@/server/alerts/schedule";

/** Schedules the Break-end Alert for the running Break. */
export async function POST(request: Request) {
  const appUrl = new URL("/", request.url).href;
  return handle(
    request,
    (body) => parseBreakEnd(body, Date.now()),
    (token, body) => scheduleBreakEnd(token, body, appUrl),
  );
}
