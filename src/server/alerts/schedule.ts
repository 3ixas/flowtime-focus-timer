// The Alert service's requests, made as the person (row-level security
// applies): register this device's push subscription, schedule the
// Break-end Alert when a Break starts, cancel it when the Break no longer
// ends then.
import { getRun, start } from "workflow/api";
import { breakEndPush } from "@/lib/alerts/push";
import { breakEndAlert } from "@/workflows/break-end-alert";
import { asPerson, asService, type Db } from "./supabase";
import { allowedPushEndpoint } from "./push-endpoint";

export type Failure = "unauthorized" | "invalid" | "noSubscription" | "unavailable";
type Result<T> = T | { failure: Failure };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A clock time as the app shows it: "14:32", or "2:32 PM" in a 12-hour locale. */
const CLOCK = /^\d{1,2}[:.]\d{2}(\s?[AaPp]\.?[Mm]\.?)?$/;
/** A Break is at most a third of a Focus; anything planned further ahead isn't one. */
const LONGEST_BREAK_MS = 24 * 60 * 60 * 1000;

/** A Supabase error that means the access token is missing, expired or not ours. */
function isAuthError(error: { code?: string; message?: string } | null): boolean {
  return !!error && (error.code === "PGRST301" || error.code === "PGRST302" || /JWT/i.test(error.message ?? ""));
}

function failed(error: { code?: string; message?: string }, what: string): { failure: Failure } {
  if (isAuthError(error)) return { failure: "unauthorized" };
  console.error(what, error);
  return { failure: "unavailable" };
}

export interface SubscriptionRequest {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export function parseSubscription(body: unknown): SubscriptionRequest | null {
  const { endpoint, keys } = (body ?? {}) as Partial<SubscriptionRequest>;
  if (!allowedPushEndpoint(endpoint)) return null;
  if (typeof keys?.p256dh !== "string" || typeof keys.auth !== "string") return null;
  if (keys.p256dh.length > 256 || keys.auth.length > 64) return null;
  return { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}

/**
 * Keeps this device's push subscription for the person. An endpoint belongs to
 * the identity that registered it last: a device that had to start a new
 * identity takes its subscription along, so it isn't alerted twice.
 */
export async function registerSubscription(token: string, request: SubscriptionRequest): Promise<Result<{ ok: true }>> {
  const { data, error } = await asPerson(token)
    .from("push_subscriptions")
    .upsert(
      { endpoint: request.endpoint, p256dh: request.keys.p256dh, auth: request.keys.auth, dead_at: null },
      { onConflict: "user_id,endpoint" },
    )
    .select("user_id")
    .single();
  if (error) return failed(error, "Couldn't register the subscription");
  const { error: cleared } = await asService()
    .from("push_subscriptions")
    .delete()
    .eq("endpoint", request.endpoint)
    .neq("user_id", data.user_id);
  if (cleared) console.error("Couldn't clear the endpoint's older identities", cleared);
  return { ok: true };
}

export interface BreakEndRequest {
  /** The running Session's id. */
  sessionId: string;
  /** The planned Break end, ISO. */
  at: string;
  /** The Break end as the app shows it, for the Alert's text: "14:32". */
  endsAt: string;
}

export function parseBreakEnd(body: unknown, now: number): BreakEndRequest | null {
  const { sessionId, at, endsAt } = (body ?? {}) as Partial<BreakEndRequest>;
  if (typeof sessionId !== "string" || !UUID.test(sessionId)) return null;
  if (typeof endsAt !== "string" || !CLOCK.test(endsAt)) return null;
  const time = typeof at === "string" ? Date.parse(at) : NaN;
  // A Break that has already ended needs no Alert; one too far off isn't a Break.
  if (!(time > now && time <= now + LONGEST_BREAK_MS)) return null;
  return { sessionId, at: new Date(time).toISOString(), endsAt };
}

/** Cancels the person's scheduled Break-end Alerts that `only` picks: the row first, then its run. */
async function cancelWhere(db: Db, only: (alert: { id: string; session_id: string }) => boolean) {
  const { data: scheduled, error } = await db
    .from("alerts")
    .select("id, session_id")
    .eq("kind", "breakEnd")
    .eq("status", "scheduled");
  if (error) return error;
  const ids = (scheduled ?? []).filter(only).map(({ id }) => id);
  if (!ids.length) return null;
  const { data: cancelled, error: failed } = await db
    .from("alerts")
    .update({ status: "cancelled" })
    .in("id", ids)
    .eq("status", "scheduled")
    .select("run_id");
  if (failed) return failed;
  // The row already stops the send; cancelling the run saves its events.
  await Promise.all(
    (cancelled ?? []).map(({ run_id }) =>
      run_id
        ? getRun(run_id)
            .cancel({ cancelReason: "Break ended early, changed or replaced" })
            .catch((reason: unknown) => console.error("Couldn't cancel the Alert run", run_id, reason))
        : null,
    ),
  );
  return null;
}

/**
 * Schedules the Break-end Alert for the running Break, replacing any other
 * pending one (one per person). Asking again for the same Break returns the
 * Alert already scheduled.
 */
export async function scheduleBreakEnd(
  token: string,
  request: BreakEndRequest,
  appUrl: string,
): Promise<Result<{ alertId: string }>> {
  const db = asPerson(token);
  const { data: pending, error } = await db
    .from("alerts")
    .select("id, session_id, target_at, run_id")
    .eq("kind", "breakEnd")
    .eq("status", "scheduled");
  if (error) return failed(error, "Couldn't read the scheduled Alerts");
  const same = pending.find(
    (alert) =>
      alert.session_id === request.sessionId && Date.parse(alert.target_at) === Date.parse(request.at) && alert.run_id,
  );
  if (same) return { alertId: same.id };

  const replaced = await cancelWhere(db, () => true);
  if (replaced) return failed(replaced, "Couldn't cancel the earlier Alert");

  const { data: subscriptions, error: unread } = await db
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .is("dead_at", null);
  if (unread) return failed(unread, "Couldn't read the subscriptions");
  if (!subscriptions.length) return { failure: "noSubscription" };

  const { data: alert, error: unsaved } = await db
    .from("alerts")
    .insert({ kind: "breakEnd", session_id: request.sessionId, target_at: request.at })
    .select("id")
    .single();
  if (unsaved) return failed(unsaved, "Couldn't schedule the Alert");

  try {
    const run = await start(breakEndAlert, [
      { alertId: alert.id, at: request.at, push: breakEndPush(request.endsAt, appUrl), subscriptions },
    ]);
    const { error: unrecorded } = await db.from("alerts").update({ run_id: run.runId }).eq("id", alert.id);
    // The run still sends; only an early cancel can't stop it, and the row check does.
    if (unrecorded) console.error("Couldn't record the Alert run", alert.id, unrecorded);
  } catch (reason) {
    console.error("Couldn't start the Alert run", reason);
    await db.from("alerts").update({ status: "cancelled" }).eq("id", alert.id);
    return { failure: "unavailable" };
  }
  return { alertId: alert.id };
}

export function parseCancel(body: unknown): { sessionId: string } | null {
  const { sessionId } = (body ?? {}) as { sessionId?: unknown };
  return typeof sessionId === "string" && UUID.test(sessionId) ? { sessionId } : null;
}

/** Cancels the Session's pending Break-end Alert: its Break ended early, or it was deleted or corrected. */
export async function cancelBreakEnd(token: string, sessionId: string): Promise<Result<{ ok: true }>> {
  const error = await cancelWhere(asPerson(token), (alert) => alert.session_id === sessionId);
  return error ? failed(error, "Couldn't cancel the Alert") : { ok: true };
}
