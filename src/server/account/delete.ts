// Delete account (#46): the identity a token signs in as, and everything the
// server holds for it, go in one step (`delete_identity`). An account's
// devices hear of it and sign out; a device's anonymous identity goes when
// its Alerts are turned off.
import { asService } from "@/server/alerts/supabase";
import { cancelRun, failed, personOf, type Result } from "@/server/alerts/schedule";

/** The request has no body: the token names who goes. */
export const parseDeletion = (): Record<string, never> => ({});

/**
 * Deletes the identity the token signs in as. One Supabase Auth no longer
 * has (a token it signed, for a user since deleted) is deleted already: a
 * retry whose first answer was lost succeeds.
 */
export async function deleteIdentity(token: string): Promise<Result<{ deleted: true }>> {
  const person = await personOf(token);
  if ("gone" in person) return { deleted: true };
  if ("failure" in person) return person;
  const { data: runs, error } = await asService().rpc("delete_identity", { person: person.id });
  if (error) return failed(error, "Couldn't delete the identity");
  // The rows are gone, so the runs send nothing; cancelling them saves their events.
  await Promise.all(((runs ?? []) as (string | null)[]).map((run) => (run ? cancelRun(run, "Identity deleted") : null)));
  return { deleted: true };
}
