import { handle } from "@/server/alerts/http";
import { cancelBreakEnd, parseCancel } from "@/server/alerts/schedule";

/** Cancels the Session's pending Break-end Alert. */
export async function POST(request: Request) {
  return handle(request, parseCancel, (token, body) => cancelBreakEnd(token, body));
}
