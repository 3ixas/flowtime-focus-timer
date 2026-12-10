// Settings → Send test alert: a real Alert about 10 seconds after the tap, so
// delivery can be checked on a locked phone, in a Focus mode or on the Mac.
// At most one a minute and ten a day per person, held here on the server.
import { randomUUID } from "node:crypto";
import { start } from "workflow/api";
import { testPush } from "@/lib/alerts/push";
import { testAlert } from "@/workflows/test-alert";
import { MOST_SUBSCRIPTIONS } from "./push-endpoint";
import { cancelAlerts, claimAlert, failed, HOUR_MS, personOf, type Result } from "./schedule";
import { asService } from "./supabase";

/** How long after the tap the test Alert is sent. */
export const TEST_DELAY_MS = 10_000;
/** At most one test a minute... */
export const TEST_GAP_MS = 60_000;
/** ...and this many a day. */
export const TESTS_PER_DAY = 10;
const DAY_MS = 24 * HOUR_MS;
/**
 * Longer than a test Alert's run lives: its 10 s wait, then the send and its
 * retries (`RETRY_STEP_MS` apart, growing, each up to a 10 s push timeout:
 * about 3 minutes in all).
 */
const TEST_STALE_MS = 5 * 60_000;

/**
 * Schedules a test Alert to every live subscription of the person. Refused
 * as `limited` within a minute of the last one (or while another is being
 * scheduled), and `limitedToday` after ten in 24 hours: each counts from its
 * row, whatever became of it. It counts against the hourly limit and the
 * month's ceiling too: past it, `paused` but for the owner.
 */
export async function scheduleTestAlert(token: string, appUrl: string, now = Date.now()): Promise<Result<{ at: string }>> {
  const person = await personOf(token);
  if ("failure" in person) return person;
  const db = asService();

  const { data: tests, error: unread } = await db
    .from("alerts")
    .select("created_at")
    .eq("user_id", person.id)
    .eq("kind", "test")
    .gte("created_at", new Date(now - DAY_MS).toISOString())
    .order("created_at", { ascending: false })
    .limit(TESTS_PER_DAY);
  if (unread) return failed(unread, "Couldn't read the test Alerts");
  if (tests[0] && Date.parse(tests[0].created_at) > now - TEST_GAP_MS) return { failure: "limited" };
  if (tests.length >= TESTS_PER_DAY) return { failure: "limitedToday" };

  const { data: subscriptions, error: noSubscriptions } = await db
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .eq("user_id", person.id)
    .is("dead_at", null)
    .order("created_at", { ascending: false })
    .limit(MOST_SUBSCRIPTIONS);
  if (noSubscriptions) return failed(noSubscriptions, "Couldn't read the subscriptions");
  if (!subscriptions.length) return { failure: "noSubscription" };

  // A test still 'scheduled' this long after the tap never got sent (its run
  // stopped): it would hold the one scheduled test a person can have, so it
  // goes. Only those that old: a newer one may still be retrying its send,
  // and this request yields to it.
  const { data: stale, error: unchecked } = await db
    .from("alerts")
    .select("id")
    .eq("user_id", person.id)
    .eq("kind", "test")
    .eq("status", "scheduled")
    .lt("created_at", new Date(now - TEST_STALE_MS).toISOString());
  if (unchecked) return failed(unchecked, "Couldn't read the scheduled test Alerts");
  const unstuck = await cancelAlerts(db, person.id, "test", stale.map(({ id }) => id));
  if (unstuck) return failed(unstuck, "Couldn't cancel a stale test Alert");

  const at = new Date(now + TEST_DELAY_MS).toISOString();
  // A test belongs to no Session: its own id stands in.
  const alert = await claimAlert(db, person.id, "test", randomUUID(), at);
  // Another test is being scheduled for the person right now (one scheduled of a kind each).
  if (alert === "taken") return { failure: "limited" };
  if ("failure" in alert) return alert;

  try {
    const run = await start(testAlert, [{ alertId: alert.id, personId: person.id, at, push: testPush(appUrl), subscriptions }]);
    const { error: unrecorded } = await db
      .from("alerts")
      .update({ run_id: run.runId })
      .eq("id", alert.id)
      .eq("user_id", person.id);
    if (unrecorded) console.error("Couldn't record the test Alert run", alert.id, unrecorded);
  } catch (reason) {
    console.error("Couldn't start the test Alert run", reason);
    // Never sent, so it counts against no hourly limit: the tap can be tried
    // again. The month keeps counting it, erring on the safe side.
    const { error: undeleted } = await db.from("alerts").delete().eq("id", alert.id).eq("user_id", person.id);
    if (undeleted) console.error("Couldn't remove the test Alert whose run didn't start", alert.id, undeleted);
    return { failure: "unavailable" };
  }
  return { at };
}
