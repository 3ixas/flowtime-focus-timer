// The Alert service's requests: register this device's push subscription,
// schedule the Break-end Alert when a Break starts, cancel it when the Break
// no longer ends then. Alerts are read and written as the person (row-level
// security applies); subscriptions and each Alert's run are written by the
// server, after it has checked the person.
import { getRun, start } from "workflow/api";
import { breakEndPush } from "@/lib/alerts/push";
import { breakEndAlert } from "@/workflows/break-end-alert";
import { asPerson, asService, type Db } from "./supabase";
import { allowedPushEndpoint, MOST_SUBSCRIPTIONS } from "./push-endpoint";

export type Failure = "unauthorized" | "invalid" | "noSubscription" | "limited" | "unavailable";
type Result<T> = T | { failure: Failure };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A clock time as the app shows it: "14:32", or "2:32 PM" in a 12-hour locale. */
const CLOCK = /^\d{1,2}[:.]\d{2}(\s?[AaPp]\.?[Mm]\.?)?$/;
/** A Break is at most a third of a Focus; anything planned further ahead isn't one. */
const LONGEST_BREAK_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
/**
 * Alerts a person can schedule in an hour, of every kind (they share the
 * month's Workflow events): far more than anyone takes, the alert bar's 20
 * trials included, while a script can't spend the month in minutes.
 */
export const SCHEDULES_PER_HOUR = 40;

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

/** The person the access token belongs to, as Supabase Auth checks it. */
async function personOf(token: string): Promise<Result<{ id: string }>> {
  const { data, error } = await asService().auth.getUser(token);
  if (data.user) return { id: data.user.id };
  if (error?.status === 401 || error?.status === 403) return { failure: "unauthorized" };
  console.error("Couldn't check the access token", error);
  return { failure: "unavailable" };
}

/**
 * Keeps this device's push subscription for the person. Only this route
 * writes subscriptions, so every stored endpoint has passed the push-service
 * check, and a person keeps at most MOST_SUBSCRIPTIONS live ones: the oldest
 * past that are retired.
 *
 * An endpoint belongs to the identity that registered it last: a device that
 * had to start a new identity takes its subscription along, so it isn't
 * alerted twice. Only the same subscription (endpoint and keys) moves, so
 * knowing another person's endpoint isn't enough to take it.
 */
export async function registerSubscription(token: string, request: SubscriptionRequest): Promise<Result<{ ok: true }>> {
  const person = await personOf(token);
  if ("failure" in person) return person;
  const db = asService();
  const { error } = await db.from("push_subscriptions").upsert(
    {
      user_id: person.id,
      endpoint: request.endpoint,
      p256dh: request.keys.p256dh,
      auth: request.keys.auth,
      created_at: new Date().toISOString(),
      dead_at: null,
    },
    { onConflict: "user_id,endpoint" },
  );
  if (error) return failed(error, "Couldn't register the subscription");

  const [moved, live] = await Promise.all([
    db
      .from("push_subscriptions")
      .delete()
      .eq("endpoint", request.endpoint)
      .eq("p256dh", request.keys.p256dh)
      .eq("auth", request.keys.auth)
      .neq("user_id", person.id),
    db
      .from("push_subscriptions")
      .select("id, created_at")
      .eq("user_id", person.id)
      .is("dead_at", null)
      .order("created_at", { ascending: false }),
  ]);
  if (moved.error) console.error("Couldn't clear the subscription's older identities", moved.error);
  if (live.error) console.error("Couldn't count the live subscriptions", live.error);
  const kept = live.data ?? [];
  if (kept.length > MOST_SUBSCRIPTIONS) {
    // Only rows no newer than when they were read: one registered again
    // meanwhile has a fresh time and stays.
    const excess = kept.slice(MOST_SUBSCRIPTIONS);
    const { error: unretired } = await db
      .from("push_subscriptions")
      .update({ dead_at: new Date().toISOString() })
      .in("id", excess.map(({ id }) => id))
      .lte("created_at", excess[0].created_at);
    if (unretired) console.error("Couldn't retire the oldest subscriptions", unretired);
  }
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
  await Promise.all((cancelled ?? []).map(({ run_id }) => (run_id ? cancelRun(run_id) : null)));
  return null;
}

function cancelRun(runId: string) {
  return getRun(runId)
    .cancel({ cancelReason: "Break ended early, changed or replaced" })
    .catch((reason: unknown) => console.error("Couldn't cancel the Alert run", runId, reason));
}

/**
 * Schedules the Break-end Alert for the running Break, replacing any other
 * pending one (one per person). Asking again for the same Break returns the
 * Alert already scheduled. The database holds one scheduled Alert per person:
 * when another request scheduled one first, this one looks again.
 */
export async function scheduleBreakEnd(
  token: string,
  request: BreakEndRequest,
  appUrl: string,
): Promise<Result<{ alertId: string }>> {
  const first = await scheduleOnce(token, request, appUrl);
  return first === "raced" ? fromRace(await scheduleOnce(token, request, appUrl)) : first;
}

function fromRace(result: Result<{ alertId: string }> | "raced"): Result<{ alertId: string }> {
  if (result !== "raced") return result;
  console.error("Scheduling kept racing another request");
  return { failure: "unavailable" };
}

async function scheduleOnce(
  token: string,
  request: BreakEndRequest,
  appUrl: string,
): Promise<Result<{ alertId: string }> | "raced"> {
  const db = asPerson(token);
  const { data: pending, error } = await db
    .from("alerts")
    .select("id, session_id, target_at, run_id")
    .eq("kind", "breakEnd")
    .eq("status", "scheduled");
  if (error) return failed(error, "Couldn't read the scheduled Alerts");
  // The same Break, with a run: already scheduled. One without a run is
  // starting elsewhere, or its start failed: replace it, and a run that does
  // start for it is cancelled once it is recorded.
  const same = pending.find(
    (alert) =>
      alert.session_id === request.sessionId && Date.parse(alert.target_at) === Date.parse(request.at) && alert.run_id,
  );
  if (same) return { alertId: same.id };

  // Each request can start a run, and runs count against the month's
  // Workflow events: a person schedules at most SCHEDULES_PER_HOUR.
  const { count, error: uncounted } = await db
    .from("alerts")
    .select("id", { count: "exact", head: true })
    .gte("created_at", new Date(Date.now() - HOUR_MS).toISOString());
  if (uncounted) return failed(uncounted, "Couldn't count the recent Alerts");
  if ((count ?? 0) >= SCHEDULES_PER_HOUR) return { failure: "limited" };

  const replaced = await cancelWhere(db, () => true);
  if (replaced) return failed(replaced, "Couldn't cancel the earlier Alert");

  const { data: subscriptions, error: unread } = await db
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .is("dead_at", null)
    .order("created_at", { ascending: false })
    .limit(MOST_SUBSCRIPTIONS);
  if (unread) return failed(unread, "Couldn't read the subscriptions");
  if (!subscriptions.length) return { failure: "noSubscription" };

  const { data: alert, error: unsaved } = await db
    .from("alerts")
    .insert({ kind: "breakEnd", session_id: request.sessionId, target_at: request.at })
    .select("id")
    .single();
  // Another request scheduled one between the cancel and this insert.
  if (unsaved?.code === "23505") return "raced";
  if (unsaved) return failed(unsaved, "Couldn't schedule the Alert");

  let runId: string;
  try {
    const run = await start(breakEndAlert, [
      { alertId: alert.id, at: request.at, push: breakEndPush(request.endsAt, appUrl), subscriptions },
    ]);
    runId = run.runId;
  } catch (reason) {
    console.error("Couldn't start the Alert run", reason);
    const { error: uncancelled } = await asService().from("alerts").update({ status: "cancelled" }).eq("id", alert.id);
    if (uncancelled) console.error("Couldn't cancel the Alert whose run didn't start", alert.id, uncancelled);
    return { failure: "unavailable" };
  }
  // The server records the run, as only it may: the run is what a cancel stops.
  const { data: recorded, error: unrecorded } = await asService()
    .from("alerts")
    .update({ run_id: runId })
    .eq("id", alert.id)
    .select("status")
    .single();
  // Unrecorded, the run still sends only while its row is scheduled: the check stops it.
  if (unrecorded) console.error("Couldn't record the Alert run", alert.id, unrecorded);
  // Cancelled while the run was starting: that cancel couldn't see the run, so stop it here.
  else if (recorded.status !== "scheduled") await cancelRun(runId);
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
