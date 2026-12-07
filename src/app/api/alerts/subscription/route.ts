import { handle } from "@/server/alerts/http";
import { parseSubscription, registerSubscription } from "@/server/alerts/schedule";

/** Keeps this device's push subscription for the person. */
export async function POST(request: Request) {
  return handle(request, parseSubscription, registerSubscription);
}
