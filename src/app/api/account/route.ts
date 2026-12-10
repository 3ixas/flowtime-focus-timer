import { deleteIdentity, parseDeletion } from "@/server/account/delete";
import { handle } from "@/server/alerts/http";

/** Deletes the identity signing the request, and everything the server holds for it. */
export async function DELETE(request: Request) {
  return handle(request, parseDeletion, deleteIdentity);
}
