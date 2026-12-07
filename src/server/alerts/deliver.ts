// The two halves of an Alert at its time, run as workflow steps: check that it
// is still current, then send it to every subscription of the person and
// record the result.
import { sendNotification, WebPushError } from "web-push";
import { ALERT_TTL_SECONDS, type DeclarativePush } from "@/lib/alerts/push";
import { vapid } from "./config";
import { asService } from "./supabase";
import { allowedPushEndpoint, MOST_SUBSCRIPTIONS, validPushKeys } from "./push-endpoint";

export interface Subscription {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface SendResult {
  subscription: string;
  /** The push service's HTTP status; 0 when it couldn't be reached, -1 when the subscription was refused (its endpoint or keys). */
  status: number;
}

export type Outcome = "sent" | "failed" | "cancelled";

const SUBSCRIPTION_COLUMNS = "id, endpoint, p256dh, auth";

/**
 * Where the Alert goes now, or null when it no longer applies: its row is no
 * longer 'scheduled' (the Break ended early, the Session was deleted or
 * edited, a newer Break replaced it) or is gone (the identity was deleted).
 * The row is read as the person's who scheduled it, so a later row under the
 * same id (after that identity was deleted) is never taken for it.
 * If Supabase can't be read, the Alert is sent anyway to the subscriptions it
 * was scheduled with: a missed Alert is the failure that ended the first
 * version; an extra one is rare and harmless.
 */
export async function currentRecipients(
  alertId: string,
  personId: string | undefined,
  scheduledWith: Subscription[],
): Promise<Subscription[] | null> {
  try {
    const db = asService();
    let query = db.from("alerts").select("status, user_id").eq("id", alertId);
    if (personId) query = query.eq("user_id", personId);
    const { data: alert, error } = await query.maybeSingle();
    if (error) throw error;
    if (alert?.status !== "scheduled") return null;
    const { data: subscriptions, error: failed } = await db
      .from("push_subscriptions")
      .select(SUBSCRIPTION_COLUMNS)
      .eq("user_id", alert.user_id)
      .is("dead_at", null)
      .order("created_at", { ascending: false })
      .limit(MOST_SUBSCRIPTIONS);
    if (failed) throw failed;
    return subscriptions;
  } catch (error) {
    console.error("Alert check failed; sending anyway", alertId, error);
    return scheduledWith;
  }
}

/** A push service that couldn't be reached, or answered busy or failing, may take it later. */
function transient(status: number) {
  return status === 0 || status === 429 || status >= 500;
}

/**
 * Sends the Alert to each subscription, marks those the push service has
 * dropped (404, 410) as dead, and records the send. When no push service took
 * it and one may later (unreachable, 429, 5xx), and this isn't the last
 * attempt, the send isn't recorded and `retry` is set: the row stays
 * 'scheduled', so the step's next attempt checks it again and sends. Never
 * retries once anything was sent, so a retried step can't send twice.
 */
export async function deliver(
  alertId: string,
  push: DeclarativePush,
  recipients: Subscription[],
  { lastAttempt = true, personId }: { lastAttempt?: boolean; personId?: string } = {},
): Promise<{ outcome: Outcome; results: SendResult[]; retry: boolean }> {
  const vapidDetails = vapid();
  const payload = JSON.stringify(push);
  const results = await Promise.all(
    recipients.map(async (subscription): Promise<SendResult> => {
      // A row written straight to the table skips the route's checks: check
      // again here. Refused for good: not a status any push service sends.
      if (!allowedPushEndpoint(subscription.endpoint) || !validPushKeys(subscription)) {
        return { subscription: subscription.id, status: -1 };
      }
      try {
        const response = await sendNotification(
          { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
          payload,
          { TTL: ALERT_TTL_SECONDS, urgency: "high", vapidDetails, timeout: 10_000 },
        );
        return { subscription: subscription.id, status: response.statusCode };
      } catch (error) {
        if (!(error instanceof WebPushError)) console.error("Push failed", alertId, error);
        return { subscription: subscription.id, status: error instanceof WebPushError ? error.statusCode : 0 };
      }
    }),
  );
  const outcome: Outcome = results.some(({ status }) => status >= 200 && status < 300) ? "sent" : "failed";
  const retry = outcome === "failed" && !lastAttempt && results.some(({ status }) => transient(status));
  try {
    const db = asService();
    const dead = results.filter(({ status }) => status === 404 || status === 410).map((r) => r.subscription);
    const now = new Date().toISOString();
    const [recorded, marked] = await Promise.all([
      retry ? null : recordSend(db, alertId, personId, { status: outcome, sent_at: now, results }),
      dead.length ? db.from("push_subscriptions").update({ dead_at: now }).in("id", dead) : null,
    ]);
    if (recorded?.error) throw recorded.error;
    if (marked?.error) throw marked.error;
  } catch (error) {
    console.error("Couldn't record the Alert", alertId, error);
  }
  return { outcome, results, retry };
}

/** The send's result, on the Alert's row as the person's who scheduled it (any, for runs started without one). */
function recordSend(
  db: ReturnType<typeof asService>,
  alertId: string,
  personId: string | undefined,
  sent: { status: Outcome; sent_at: string; results: SendResult[] },
) {
  const query = db.from("alerts").update(sent).eq("id", alertId);
  return personId ? query.eq("user_id", personId) : query;
}
