import { handle } from "@/server/alerts/http";
import { scheduleTestAlert } from "@/server/alerts/test-alert";

/** Sends a test Alert about 10 seconds from now: at most one a minute and ten a day. */
export async function POST(request: Request) {
  const appUrl = new URL("/", request.url).href;
  return handle(request, () => ({}), (token) => scheduleTestAlert(token, appUrl));
}
