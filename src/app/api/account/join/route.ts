import { joinAccount, parseJoin } from "@/server/account/join";
import { handle } from "@/server/alerts/http";

/** Converts this device's anonymous identity to the account it just signed in to. */
export async function POST(request: Request) {
  return handle(request, parseJoin, joinAccount);
}
