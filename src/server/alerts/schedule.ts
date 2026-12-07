// The Alert service's requests: register this device's push subscription,
// schedule the Break-end Alert when a Break starts, cancel it when the Break
// no longer ends then. Only the server writes subscriptions and Alerts, after
// it has checked the person's access token: every write is scoped to them.
import { getRun, start } from "workflow/api";
import { breakEndPush } from "@/lib/alerts/push";
import { breakEndAlert } from "@/workflows/break-end-alert";
import { asService, type Db } from "./supabase";
import { allowedPushEndpoint, MOST_SUBSCRIPTIONS, validPushKeys } from "./push-endpoint";

export type Failure = "unauthorized" | "invalid" | "noSubscription" | "limited" | "unavailable" | "spent";
type Result<T> = T | { failure: Failure };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A clock time as the app shows it: "14:32", or "2:32 PM" in a 12-hour locale. */
const CLOCK = /^\d{1,2}[:.]\d{2}(\s?[AaPp]\.?[Mm]\.?)?$/;
/** A Break is at most a third of a Focus; anything planned further ahead isn't one. */
const LONGEST_BREAK_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
/** Starting a run takes a moment; an Alert still without one after this didn't start. */
const STARTING_MS = 10_000;
const STARTING_POLL_MS = 250;
/**
 * Alerts a person can schedule in an hour, of every kind (they share the
 * month's Workflow events): far more than anyone takes, the alert bar's 20
 * trials included, while a script can't spend the month in minutes.
 */
export const SCHEDULES_PER_HOUR = 40;

/** The token was checked already: anything Supabase refuses after that is ours to fix. */
function failed(error: { code?: string; message?: string }, what: string): { failure: Failure } {
  console.error(what, error);
  return { failure: "unavailable" };
}

export interface SubscriptionRequest {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export function parseSubscription(body: unknown): SubscriptionRequest | null {
  const { endpoint, keys } = (body ?? {}) as { endpoint?: unknown; keys?: unknown };
  if (!allowedPushEndpoint(endpoint) || !validPushKeys(keys)) return null;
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
 * knowing another person's endpoint isn't enough to take it. The database
 * moves it in one step, so two identities registering it at once leave it
 * with exactly one.
 */
export async function registerSubscription(token: string, request: SubscriptionRequest): Promise<Result<{ ok: true }>> {
  const person = await personOf(token);
  if ("failure" in person) return person;
  const db = asService();
  const { error } = await db.rpc("register_subscription", {
    person: person.id,
    push_endpoint: request.endpoint,
    push_p256dh: request.keys.p256dh,
    push_auth: request.keys.auth,
  });
  if (error) return failed(error, "Couldn't register the subscription");

  const live = await db
    .from("push_subscriptions")
    .select("id, created_at")
    .eq("user_id", person.id)
    .is("dead_at", null)
    .order("created_at", { ascending: false });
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
  /**
   * The device's id for this Alert: the row's id. A cancel names it too, so a
   * cancel that arrives before its schedule's insert still stops it.
   */
  alertId?: string;
  /** The running Session's id. */
  sessionId: string;
  /** The planned Break end, ISO. */
  at: string;
  /** The Break end as the app shows it, for the Alert's text: "14:32". */
  endsAt: string;
}

export function parseBreakEnd(body: unknown, now: number): BreakEndRequest | null {
  const { alertId, sessionId, at, endsAt } = (body ?? {}) as Partial<BreakEndRequest>;
  if (alertId !== undefined && (typeof alertId !== "string" || !UUID.test(alertId))) return null;
  if (typeof sessionId !== "string" || !UUID.test(sessionId)) return null;
  if (typeof endsAt !== "string" || !CLOCK.test(endsAt)) return null;
  const time = typeof at === "string" ? Date.parse(at) : NaN;
  // A Break that has already ended needs no Alert; one too far off isn't a Break.
  if (!(time > now && time <= now + LONGEST_BREAK_MS)) return null;
  // The database spells uuids in lower case: the ids are compared with what it returns.
  return {
    ...(alertId && { alertId: alertId.toLowerCase() }),
    sessionId: sessionId.toLowerCase(),
    at: new Date(time).toISOString(),
    endsAt,
  };
}

/**
 * Cancels these of the person's Alerts that are still scheduled: the rows
 * first, then their runs. Only rows the caller read: one another request
 * inserted meanwhile is that request's, and stays.
 */
async function cancelAlerts(db: Db, personId: string, ids: string[]) {
  if (!ids.length) return null;
  const { data: cancelled, error } = await db
    .from("alerts")
    .update({ status: "cancelled" })
    .in("id", ids)
    .eq("user_id", personId)
    .eq("status", "scheduled")
    .select("run_id");
  if (error) return error;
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
  const person = await personOf(token);
  if ("failure" in person) return person;
  const first = await scheduleOnce(person.id, request, appUrl);
  return first === "raced" ? fromRace(await scheduleOnce(person.id, request, appUrl)) : first;
}

function fromRace(result: Result<{ alertId: string }> | "raced"): Result<{ alertId: string }> {
  if (result !== "raced") return result;
  console.error("Scheduling kept racing another request");
  return { failure: "unavailable" };
}

async function scheduleOnce(
  personId: string,
  request: BreakEndRequest,
  appUrl: string,
): Promise<Result<{ alertId: string }> | "raced"> {
  const db = asService();
  const { data: read, error } = await db
    .from("alerts")
    .select("id, session_id, target_at, run_id, created_at, status")
    .eq("user_id", personId)
    .eq("kind", "breakEnd")
    .or(request.alertId ? `status.eq.scheduled,id.eq.${request.alertId}` : "status.eq.scheduled");
  if (error) return failed(error, "Couldn't read the scheduled Alerts");
  // This Alert's row is no longer scheduled: cancelled by the device before
  // this request got here, or by the server (its run didn't start, it was left
  // without one, or it was replaced). Its id is spent: nothing is scheduled or
  // replaced under it, and a device that still wants the Alert asks again
  // under a new one. So a late request can't bring back a cancelled Alert.
  if (read.some(({ id, status }) => id === request.alertId && status !== "scheduled")) return { failure: "spent" };
  const pending = read.filter(({ status }) => status === "scheduled");
  // The same Break: already scheduled once its run is recorded. One still
  // starting is waited for rather than replaced, so one Break starts one run.
  const same = pending.find(
    (alert) => alert.session_id === request.sessionId && Date.parse(alert.target_at) === Date.parse(request.at),
  );
  if (same?.run_id) return { alertId: same.id };
  if (same && (await started(db, personId, same.id, Date.parse(same.created_at) + STARTING_MS))) return { alertId: same.id };

  // Whatever happens next, the earlier Alert goes: a refused schedule leaves
  // nothing pending, so the device has nothing left to cancel.
  // Only those read above: an Alert inserted since by another request makes
  // this one's insert fail, and it looks again.
  const replaced = await cancelAlerts(db, personId, pending.map(({ id }) => id));
  if (replaced) return failed(replaced, "Couldn't cancel the earlier Alert");

  // Each request can start a run, and runs count against the month's
  // Workflow events: a person schedules at most SCHEDULES_PER_HOUR.
  const { count, error: uncounted } = await recentAlerts(db, personId);
  if (uncounted) return failed(uncounted, "Couldn't count the recent Alerts");
  if ((count ?? 0) >= SCHEDULES_PER_HOUR) return { failure: "limited" };

  const { data: subscriptions, error: unread } = await db
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .eq("user_id", personId)
    .is("dead_at", null)
    .order("created_at", { ascending: false })
    .limit(MOST_SUBSCRIPTIONS);
  if (unread) return failed(unread, "Couldn't read the subscriptions");
  if (!subscriptions.length) return { failure: "noSubscription" };

  const { data: alert, error: unsaved } = await db
    .from("alerts")
    .insert({
      ...(request.alertId && { id: request.alertId }),
      user_id: personId,
      kind: "breakEnd",
      session_id: request.sessionId,
      target_at: request.at,
    })
    .select("id")
    .single();
  // Another request scheduled one between the cancel and this insert, or
  // its id was taken meanwhile (spent by a cancel, or the same Alert asked
  // for twice at once): looking again tells which.
  if (unsaved?.code === "23505") return "raced";
  if (unsaved) return failed(unsaved, "Couldn't schedule the Alert");

  let runId: string;
  try {
    const run = await start(breakEndAlert, [
      { alertId: alert.id, personId, at: request.at, push: breakEndPush(request.endsAt, appUrl), subscriptions },
    ]);
    runId = run.runId;
  } catch (reason) {
    console.error("Couldn't start the Alert run", reason);
    const { error: uncancelled } = await db
      .from("alerts")
      .update({ status: "cancelled" })
      .eq("id", alert.id)
      .eq("user_id", personId);
    if (uncancelled) console.error("Couldn't cancel the Alert whose run didn't start", alert.id, uncancelled);
    return { failure: "unavailable" };
  }
    const { data: recorded, error: unrecorded } = await db
    .from("alerts")
    .update({ run_id: runId })
    .eq("id", alert.id)
    .eq("user_id", personId)
    .select("status")
    .maybeSingle();
  // Unrecorded, the run still sends only while its row is scheduled: the check stops it.
  if (unrecorded) console.error("Couldn't record the Alert run", alert.id, unrecorded);
  // Cancelled or replaced while the run was starting (or gone with its
  // identity): that cancel couldn't see the run, so stop it here. This request
  // scheduled nothing, so it fails: the device asks again against its current Sessions.
  else if (recorded?.status !== "scheduled") {
    await cancelRun(runId);
    return { failure: "unavailable" };
  }
  return { alertId: alert.id };
}

/**
 * Whether the Alert another request is starting gets its run by `until`. No:
 * its start failed (the row is cancelled), or it never finished (the row is
 * replaced, and a run that does start for it is cancelled once recorded).
 */
async function started(db: Db, personId: string, alertId: string, until: number): Promise<boolean> {
  for (;;) {
    const { data, error } = await db
      .from("alerts")
      .select("status, run_id")
      .eq("id", alertId)
      .eq("user_id", personId)
      .maybeSingle();
    if (error || data?.status !== "scheduled") return false;
    if (data.run_id) return true;
    if (Date.now() >= until) return false;
    await new Promise((resolve) => setTimeout(resolve, STARTING_POLL_MS));
  }
}

export interface CancelRequest {
  sessionId: string;
  /** The device's id for the Alert it asked for, when it has one. */
  alertId?: string;
}

export function parseCancel(body: unknown): CancelRequest | null {
  const { sessionId, alertId } = (body ?? {}) as { sessionId?: unknown; alertId?: unknown };
  if (typeof sessionId !== "string" || !UUID.test(sessionId)) return null;
  if (alertId === undefined) return { sessionId: sessionId.toLowerCase() };
  if (typeof alertId !== "string" || !UUID.test(alertId)) return null;
  return { sessionId: sessionId.toLowerCase(), alertId: alertId.toLowerCase() };
}

/**
 * Cancels the Session's pending Break-end Alert: its Break ended early, or it
 * was deleted or edited. When the device's Alert isn't on the server yet
 * (its schedule request may still be on the way), its id is recorded as
 * cancelled, so that request can't schedule it after this answers.
 */
export async function cancelBreakEnd(
  token: string,
  { sessionId, alertId }: CancelRequest,
): Promise<Result<{ ok: true }>> {
  const person = await personOf(token);
  if ("failure" in person) return person;
  const db = asService();
  const { data: scheduled, error: unread } = await db
    .from("alerts")
    .select("id")
    .eq("user_id", person.id)
    .eq("kind", "breakEnd")
    .eq("status", "scheduled")
    .eq("session_id", sessionId);
  if (unread) return failed(unread, "Couldn't read the scheduled Alerts");
  const error = await cancelAlerts(db, person.id, scheduled.map(({ id }) => id));
  if (error) return failed(error, "Couldn't cancel the Alert");
  if (!alertId || scheduled.some(({ id }) => id === alertId)) return { ok: true };

  // The marker counts against the hourly limit like any Alert row, so a script
  // can't fill the table with them.
  const { count, error: uncounted } = await recentAlerts(db, person.id);
  if (uncounted) return failed(uncounted, "Couldn't count the recent Alerts");
  if ((count ?? 0) >= SCHEDULES_PER_HOUR) {
    // No marker past the limit. A row under this id already spends it (one
    // saved since the read is cancelled here); without one, the cancel isn't
    // done, so it is refused and the device keeps asking until it can be.
    const { data: saved, error: unread } = await db
      .from("alerts")
      .select("id")
      .eq("id", alertId)
      .eq("user_id", person.id)
      .maybeSingle();
    if (unread) return failed(unread, "Couldn't read the Alert");
    if (!saved) return { failure: "limited" };
    const late = await cancelAlerts(db, person.id, [alertId]);
    return late ? failed(late, "Couldn't cancel the Alert") : { ok: true };
  }
  const { error: unmarked } = await db.from("alerts").insert({
    id: alertId,
    user_id: person.id,
    kind: "breakEnd",
    session_id: sessionId,
    // A marker, not an Alert: it is never sent.
    target_at: new Date().toISOString(),
    status: "cancelled",
  });
  // Its schedule got here first after all (or the id is taken): cancel it, if it is this person's.
  if (unmarked?.code === "23505") {
    const late = await cancelAlerts(db, person.id, [alertId]);
    return late ? failed(late, "Couldn't cancel the Alert") : { ok: true };
  }
  return unmarked ? failed(unmarked, "Couldn't record the cancel") : { ok: true };
}

/** The person's Alert rows created in the last hour. */
function recentAlerts(db: Db, personId: string) {
  return db
    .from("alerts")
    .select("id", { count: "exact", head: true })
    .eq("user_id", personId)
    .gte("created_at", new Date(Date.now() - HOUR_MS).toISOString());
}
