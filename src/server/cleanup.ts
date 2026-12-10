// The daily clean-up (#48), run by Vercel Cron: anonymous identities unused
// for 30 days go, with their subscriptions and Alerts (a device with Alerts
// still on makes a new one when it next opens). Its daily request also keeps
// the free Supabase project from pausing.
import { createHash, timingSafeEqual } from "node:crypto";
import { cancelRun } from "@/server/alerts/schedule";
import type { Db } from "@/server/alerts/supabase";

/** Unused this long, an anonymous identity goes. */
export const UNUSED_DAYS = 30;
/** At most this many a day: a backlog clears over the following days. */
export const MOST_A_DAY = 500;

/**
 * Whether the request carries the cron secret Vercel sends
 * (`Authorization: Bearer $CRON_SECRET`). Without a secret set, none does.
 */
export function fromCron(request: Request, secret = process.env.CRON_SECRET): boolean {
  if (!secret) return false;
  const given = request.headers.get("authorization") ?? "";
  // Hashed first, so the comparison takes the same time whatever was sent.
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(given), digest(`Bearer ${secret}`));
}

/** Deletes the unused anonymous identities: how many went, and how many couldn't. */
export async function cleanUp(db: Db): Promise<{ deleted: number; failed: number }> {
  const { data: unused, error } = await db.rpc("unused_identities", { days: UNUSED_DAYS, most: MOST_A_DAY });
  if (error) throw new Error(`Couldn't find unused identities: ${error.message}`);
  let deleted = 0;
  let failed = 0;
  for (const person of (unused ?? []) as string[]) {
    // Checked again under the Alert lock: one that came back since it was listed stays.
    const { data, error: undeleted } = await db.rpc("delete_unused_identity", { person, days: UNUSED_DAYS });
    if (undeleted) {
      console.error("Couldn't delete an unused identity", person, undeleted);
      failed++;
      continue;
    }
    const { deleted: went, runs = [] } = data as { deleted: boolean; runs?: (string | null)[] };
    if (!went) continue;
    deleted++;
    // Its rows are gone, so its runs send nothing; cancelling them saves their events.
    await Promise.all(runs.map((run) => (run ? cancelRun(run, "Identity unused") : null)));
  }
  return { deleted, failed };
}
