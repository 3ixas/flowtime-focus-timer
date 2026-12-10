import { alertHealth, parseHealth } from "@/server/alerts/health";
import { handle } from "@/server/alerts/http";

/** The launch check: is this device's subscription live, and did an Alert fail to reach it. */
export async function POST(request: Request) {
  return handle(request, parseHealth, alertHealth);
}
