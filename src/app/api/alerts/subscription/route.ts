import { handle } from "@/server/alerts/http";
import { parseRemoval, parseSubscription, registerSubscription, removeSubscription } from "@/server/alerts/schedule";

/** Keeps this device's push subscription for the person. */
export async function POST(request: Request) {
  return handle(request, parseSubscription, registerSubscription);
}

/** Removes this device's push subscription from the person, on signing out. */
export async function DELETE(request: Request) {
  return handle(request, parseRemoval, removeSubscription);
}
