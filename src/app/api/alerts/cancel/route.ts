import { handle } from "@/server/alerts/http";
import { cancelAlert, parseCancel } from "@/server/alerts/schedule";

/** Cancels the Session's pending Break-end Alert or Check-in. */
export async function POST(request: Request) {
  return handle(request, parseCancel, (token, body) => cancelAlert(token, body));
}
