// The Alert service's requests: register this device's push subscription,
// schedule the Break-end Alert when a Break starts and the Check-in when a
// Focus starts, cancel either when it is no longer due then. Only the server writes subscriptions and Alerts, after
// it has checked the person's access token: every write is scoped to them.
import { getRun, start } from "workflow/api";
import { breakEndPush, CHECK_IN_MARKS, checkInPush, type DeclarativePush } from "@/lib/alerts/push";
import { breakEndAlert } from "@/workflows/break-end-alert";
import { checkInAlert } from "@/workflows/check-in-alert";
import { asService, type Db } from "./supabase";
import { allowedPushEndpoint, MOST_SUBSCRIPTIONS, validPushKeys } from "./push-endpoint";

export type Failure =
  | "unauthorized"
  | "invalid"
  | "noSubscription"
  | "limited"
  /** A test Alert past the day's allowance. */
  | "limitedToday"
  | "unavailable"
  | "spent"
  /** Past the month's ceiling: other people's Alerts wait for `until`. */
  | "paused";
/** Refused; `until`, a date ("2027-01-01"), with `paused`. */
export type Refusal = { failure: Failure; until?: string };
export type Result<T> = T | Refusal;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A clock time as the app shows it: "14:32", or "2:32 PM" in a 12-hour locale. */
const CLOCK = /^\d{1,2}[:.]\d{2}(\s?[AaPp]\.?[Mm]\.?)?$/;
/** A Break is at most a third of a Focus; anything planned further ahead isn't one. */
const LONGEST_BREAK_MS = 24 * 60 * 60 * 1000;
export const HOUR_MS = 60 * 60 * 1000;
/** A Check-in is at most the longest mark after its Focus starts, with room for a device clock a little ahead. */
const LONGEST_CHECK_IN_MS = 3 * HOUR_MS + 10 * 60 * 1000;

/** The two Alerts: one of each kind pending per person. */
export type AlertKind = "breakEnd" | "checkIn";
const KINDS: readonly AlertKind[] = ["breakEnd", "checkIn"];
/** Starting a run takes a moment; an Alert still without one after this didn't start. */
const STARTING_MS = 10_000;
const STARTING_POLL_MS = 250;
/**
 * Alerts a person can schedule in an hour, of every kind (they share the
 * month's Workflow events): far more than anyone takes, the alert bar's 20
 * trials included, while a script can't spend the month in minutes. Cancel
 * records have an hourly limit of their own, the same. Held by
 * `claim_alert` in the database (#48), which this mirrors.
 */
export const SCHEDULES_PER_HOUR = 40;
/**
 * The month's Alerts, everyone's, past which other people's Alerts pause
 * until the next month (UTC) and the owner's go on: 5,000 Alerts of 7
 * Workflow events each (measured in #38) is 70% of the Hobby allowance of
 * 50,000. Held by `claim_alert`, which this mirrors.
 */
export const MONTHLY_CEILING = 5000;

/** The token was checked already: anything Supabase refuses after that is ours to fix. */
export function failed(error: { code?: string; message?: string }, what: string): { failure: Failure } {
  console.error(what, error);
  return { failure: "unavailable" };
}

/**
 * Saves the person's Alert row, counted against their hourly limit and, for
 * an Alert (not a cancel record), the month's ceiling, in one step: requests
 * at once can't each pass the count. `taken` when the id is, or the person
 * has one of the kind scheduled already.
 */
export async function claimAlert(
  db: Db,
  personId: string,
  kind: AlertKind | "test",
  sessionId: string,
  at: string,
  { alertId, record = false }: { alertId?: string; record?: boolean } = {},
): Promise<Result<{ id: string; created_at: string }> | "taken"> {
  const { data, error } = await db.rpc("claim_alert", {
    person: personId,
    alert_kind: kind,
    session: sessionId,
    target: at,
    ...(alertId && { alert_id: alertId }),
    is_record: record,
  });
  if (error?.code === "23505") return "taken";
  if (error) return failed(error, `Couldn't save the ${record ? "cancel record" : "Alert"} (${kind})`);
  const claim = data as { id: string; created_at: string } | { refused: "limited" } | { refused: "paused"; until: string };
  if (!("refused" in claim)) return claim;
  return claim.refused === "paused" ? { failure: "paused", until: claim.until } : { failure: "limited" };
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

/**
 * The person the access token belongs to, as Supabase Auth checks it, and
 * whether it is an anonymous identity. Refused, `gone` when Supabase Auth
 * signed the token for a user it no longer has (deleted, #46).
 */
export async function personOf(
  token: string,
): Promise<Result<{ id: string; anonymous: boolean }> | { failure: "unauthorized"; gone: true }> {
  const { data, error } = await asService().auth.getUser(token);
  if (data.user) return { id: data.user.id, anonymous: data.user.is_anonymous === true };
  if (error?.code === "user_not_found") return { failure: "unauthorized", gone: true };
  // An ended session: auth-js reports Supabase Auth's 403 session_not_found this way.
  if (error?.status === 401 || error?.status === 403 || error?.name === "AuthSessionMissingError") return { failure: "unauthorized" };
  console.error("Couldn't check the access token", error);
  return { failure: "unavailable" };
}

/**
 * Keeps this device's push subscription for the person. Only this route
 * adds subscriptions, so every stored endpoint has passed the push-service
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

export interface SubscriptionRemoval {
  endpoint: string;
}

export function parseRemoval(body: unknown): SubscriptionRemoval | null {
  const { endpoint } = (body ?? {}) as { endpoint?: unknown };
  return allowedPushEndpoint(endpoint) ? { endpoint } : null;
}

/** Removes this device's push subscription from the person, on signing out: nothing is sent to it for them. */
export async function removeSubscription(token: string, { endpoint }: SubscriptionRemoval): Promise<Result<{ ok: true }>> {
  const person = await personOf(token);
  if ("failure" in person) return person;
  const { error } = await asService().from("push_subscriptions").delete().eq("user_id", person.id).eq("endpoint", endpoint);
  if (error) return failed(error, "Couldn't remove the subscription");
  return { ok: true };
}

/** What scheduling any Alert takes: the device's id for it, its Session and its time. */
export interface AlertRequest {
  /**
   * The device's id for this Alert: the row's id. A cancel names it too, so a
   * cancel that arrives before its schedule's insert still stops it.
   */
  alertId?: string;
  /** The running Session's id. */
  sessionId: string;
  /** The Alert's time, ISO. */
  at: string;
}

export interface BreakEndRequest extends AlertRequest {
  /** The Break end as the app shows it, for the Alert's text: "14:32". */
  endsAt: string;
}

export interface CheckInRequest extends AlertRequest {
  /** The Check-in mark, minutes: one of CHECK_IN_MARKS. */
  mark: number;
  /** The Focus start as the app shows it, for the Alert's text: "09:14". */
  since: string;
}

/** The id, Session and time every schedule carries, or null; `at` must lie ahead, within `longest`. */
function parseAlert(body: unknown, now: number, longest: number): AlertRequest | null {
  const { alertId, sessionId, at } = (body ?? {}) as Partial<AlertRequest>;
  if (alertId !== undefined && (typeof alertId !== "string" || !UUID.test(alertId))) return null;
  if (typeof sessionId !== "string" || !UUID.test(sessionId)) return null;
  const time = typeof at === "string" ? Date.parse(at) : NaN;
  // An Alert whose time has passed is no use; one too far off isn't one.
  if (!(time > now && time <= now + longest)) return null;
  // The database spells uuids in lower case: the ids are compared with what it returns.
  return {
    ...(alertId && { alertId: alertId.toLowerCase() }),
    sessionId: sessionId.toLowerCase(),
    at: new Date(time).toISOString(),
  };
}

export function parseBreakEnd(body: unknown, now: number): BreakEndRequest | null {
  const { endsAt } = (body ?? {}) as Partial<BreakEndRequest>;
  if (typeof endsAt !== "string" || !CLOCK.test(endsAt)) return null;
  const alert = parseAlert(body, now, LONGEST_BREAK_MS);
  return alert && { ...alert, endsAt };
}

export function parseCheckIn(body: unknown, now: number): CheckInRequest | null {
  const { mark, since } = (body ?? {}) as Partial<CheckInRequest>;
  if (typeof mark !== "number" || !Object.hasOwn(CHECK_IN_MARKS, mark)) return null;
  if (typeof since !== "string" || !CLOCK.test(since)) return null;
  const alert = parseAlert(body, now, LONGEST_CHECK_IN_MS);
  return alert && { ...alert, mark, since };
}

/**
 * Cancels these of the person's Alerts of this kind that are still scheduled:
 * the rows first, then their runs. Only rows the caller read: one another
 * request inserted meanwhile is that request's, and stays. A cancel of one
 * kind never touches the other, whatever ids it names.
 */
export async function cancelAlerts(db: Db, personId: string, kind: AlertKind | "test", ids: string[]) {
  if (!ids.length) return null;
  const { data: cancelled, error } = await db
    .from("alerts")
    .update({ status: "cancelled" })
    .in("id", ids)
    .eq("user_id", personId)
    .eq("kind", kind)
    .eq("status", "scheduled")
    .select("run_id");
  if (error) return error;
  // The row already stops the send; cancelling the run saves its events.
  await Promise.all((cancelled ?? []).map(({ run_id }) => (run_id ? cancelRun(run_id) : null)));
  return null;
}

export function cancelRun(runId: string, cancelReason = "No longer due: ended early, answered, changed or replaced") {
  return getRun(runId)
    .cancel({ cancelReason })
    .catch((reason: unknown) => console.error("Couldn't cancel the Alert run", runId, reason));
}

/** Schedules the Break-end Alert for the running Break. */
export function scheduleBreakEnd(token: string, request: BreakEndRequest, appUrl: string) {
  return scheduleAlert(token, "breakEnd", request, breakEndPush(request.endsAt, appUrl));
}

/** Schedules the running Focus's Check-in. */
export function scheduleCheckIn(token: string, request: CheckInRequest, appUrl: string) {
  return scheduleAlert(token, "checkIn", request, checkInPush(request.mark, request.since, appUrl));
}

/**
 * Schedules an Alert, replacing any other pending one of its kind (one of
 * each per person). Asking again for the same Session and time returns the
 * Alert already scheduled. The database holds one scheduled Alert of a kind
 * per person: when another request scheduled one first, this one looks again.
 */
async function scheduleAlert(
  token: string,
  kind: AlertKind,
  request: AlertRequest,
  push: DeclarativePush,
): Promise<Result<{ alertId: string }>> {
  const person = await personOf(token);
  if ("failure" in person) return person;
  const first = await scheduleOnce(person.id, kind, request, push);
  return first === "raced" ? fromRace(await scheduleOnce(person.id, kind, request, push)) : first;
}

function fromRace(result: Result<{ alertId: string }> | "raced"): Result<{ alertId: string }> {
  if (result !== "raced") return result;
  console.error("Scheduling kept racing another request");
  return { failure: "unavailable" };
}

async function scheduleOnce(
  personId: string,
  kind: AlertKind,
  request: AlertRequest,
  push: DeclarativePush,
): Promise<Result<{ alertId: string }> | "raced"> {
  const db = asService();
  const { data: read, error } = await db
    .from("alerts")
    .select("id, session_id, target_at, run_id, created_at, status")
    .eq("user_id", personId)
    .eq("kind", kind)
    .or(request.alertId ? `status.eq.scheduled,id.eq.${request.alertId}` : "status.eq.scheduled");
  if (error) return failed(error, "Couldn't read the scheduled Alerts");
  // This Alert's row is no longer scheduled: cancelled by the device before
  // this request got here, or by the server (its run didn't start, it was left
  // without one, or it was replaced). Its id is spent: nothing is scheduled or
  // replaced under it, and a device that still wants the Alert asks again
  // under a new one. So a late request can't bring back a cancelled Alert.
  if (read.some(({ id, status }) => id === request.alertId && status !== "scheduled")) return { failure: "spent" };
  const pending = read.filter(({ status }) => status === "scheduled");
  // The same Alert (its Session and time): already scheduled once its run is recorded. One still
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
  const replaced = await cancelAlerts(db, personId, kind, pending.map(({ id }) => id));
  if (replaced) return failed(replaced, "Couldn't cancel the earlier Alert");

  const { data: subscriptions, error: unread } = await db
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .eq("user_id", personId)
    .is("dead_at", null)
    .order("created_at", { ascending: false })
    .limit(MOST_SUBSCRIPTIONS);
  if (unread) return failed(unread, "Couldn't read the subscriptions");
  if (!subscriptions.length) return { failure: "noSubscription" };

  // Each request can start a run, and runs count against the month's
  // Workflow events: a person schedules at most SCHEDULES_PER_HOUR, and
  // past the month's ceiling only the owner's Alerts are scheduled.
  const alert = await claimAlert(db, personId, kind, request.sessionId, request.at, { alertId: request.alertId });
  // Another request scheduled one between the cancel and this insert, or
  // its id was taken meanwhile (spent by a cancel, or the same Alert asked
  // for twice at once): looking again tells which.
  if (alert === "taken") return "raced";
  if ("failure" in alert) return alert;

  let runId: string;
  try {
    const run = await start(kind === "checkIn" ? checkInAlert : breakEndAlert, [
      { alertId: alert.id, personId, at: request.at, push, subscriptions },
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
  /** Which of the Session's Alerts: the Break-end Alert unless named. */
  kind: AlertKind;
  sessionId: string;
  /** The device's id for the Alert it asked for, when it has one. */
  alertId?: string;
}

export function parseCancel(body: unknown): CancelRequest | null {
  const { kind = "breakEnd", sessionId, alertId } = (body ?? {}) as { kind?: unknown; sessionId?: unknown; alertId?: unknown };
  if (!KINDS.includes(kind as AlertKind)) return null;
  if (typeof sessionId !== "string" || !UUID.test(sessionId)) return null;
  const request = { kind: kind as AlertKind, sessionId: sessionId.toLowerCase() };
  if (alertId === undefined) return request;
  if (typeof alertId !== "string" || !UUID.test(alertId)) return null;
  return { ...request, alertId: alertId.toLowerCase() };
}

/**
 * Cancels the Session's pending Alert of this kind: its Break ended early, its
 * Focus ended or was answered, or the Session was deleted or edited. One
 * without an id (a device that never had one) stops the Session's.
 *
 * A cancel naming an Alert stops it and whatever of the Session's it was to
 * replace: the Session's Alerts saved no later than it. So a cancel that
 * arrives late can't stop the Alert that replaced the one it names, and one
 * asked again after a cancel that failed partway finishes it.
 *
 * An Alert the server never had first gets its id recorded as cancelled, so
 * its schedule, if still on the way, can't schedule it after this answers.
 * The Alert it was to replace is then still pending (its schedule never got
 * here), or the server holds it under another id (the same Alert, asked for
 * twice): both were saved before the record, so both go. An Alert saved
 * after the record is one the device asked for once this id was spent, so
 * even a cancel that stalls here can't stop it.
 */
export async function cancelAlert(
  token: string,
  { kind, sessionId, alertId }: CancelRequest,
): Promise<Result<{ ok: true }>> {
  const person = await personOf(token);
  if ("failure" in person) return person;
  const db = asService();
  if (!alertId) {
    const error = await cancelThrough(db, person.id, kind, sessionId);
    return error ? failed(error, "Couldn't cancel the Alert") : { ok: true };
  }

  const found = await savedAs(db, person.id, kind, alertId);
  if ("error" in found) return failed(found.error, "Couldn't read the Alert");
  const saved = found.saved ?? (await recordCancel(db, person.id, kind, sessionId, alertId));
  if ("failure" in saved || "ok" in saved) return saved;
  const error = await cancelThrough(db, person.id, kind, sessionId, { alertId, ...saved });
  return error ? failed(error, "Couldn't cancel the Alert") : { ok: true };
}

/** How the server saved an Alert's id: when, and for which Session. */
interface Saved {
  at: string;
  sessionId: string;
}

/**
 * Records the id of an Alert the server never had as cancelled: how the
 * record was saved, or, when the id was saved meanwhile, how that was; or
 * the answer to give now.
 */
async function recordCancel(
  db: Db,
  personId: string,
  kind: AlertKind,
  sessionId: string,
  alertId: string,
): Promise<Saved | Result<{ ok: true }>> {
  // Records have an hourly limit of their own, so a script can't fill the
  // table with them, and they never take a schedule's place (#48). A record
  // starts no run, so it doesn't count toward the month's ceiling.
  // A record, not an Alert: it is never sent.
  const claim = await claimAlert(db, personId, kind, sessionId, new Date().toISOString(), { alertId, record: true });
  if (claim !== "taken") {
    if ("id" in claim) return { at: claim.created_at, sessionId };
    // A record starts no run, so it is never paused: only `unavailable` is left.
    if (claim.failure !== "limited") return claim;
  }
  // Taken (saved meanwhile) or limited (past the records' hour): look again.
  const limited = claim !== "taken";
  // Saved meanwhile (its schedule got here, or another cancel recorded it),
  // or past the limit, where no record can be saved.
  const meanwhile = await savedAs(db, personId, kind, alertId);
  if ("error" in meanwhile) return failed(meanwhile.error, "Couldn't read the Alert");
  if (meanwhile.saved) return meanwhile.saved;
  // Past the limit, the cancel isn't done: it is refused, and the device keeps
  // asking until it can be. Otherwise the id is another person's or kind's:
  // nothing of this person's is under it.
  return limited ? { failure: "limited" } : { ok: true };
}

/** How the person's Alert of this kind under this id was saved, if it was. */
async function savedAs(
  db: Db,
  personId: string,
  kind: AlertKind,
  alertId: string,
): Promise<{ saved: Saved | null } | { error: { code?: string; message?: string } }> {
  const { data, error } = await db
    .from("alerts")
    .select("created_at, session_id")
    .eq("id", alertId)
    .eq("user_id", personId)
    .eq("kind", kind)
    .maybeSingle();
  if (error) return { error };
  return { saved: data && { at: data.created_at, sessionId: data.session_id } };
}

/**
 * Cancels the Session's scheduled Alerts of this kind: all of them, or, given
 * the named Alert, it and those saved no later than it. Named under another
 * Session, only it goes.
 */
async function cancelThrough(
  db: Db,
  personId: string,
  kind: AlertKind,
  sessionId: string,
  named?: { alertId: string } & Saved,
) {
  if (named && named.sessionId !== sessionId) return cancelAlerts(db, personId, kind, [named.alertId]);
  let pending = db
    .from("alerts")
    .select("id")
    .eq("user_id", personId)
    .eq("kind", kind)
    .eq("status", "scheduled")
    .eq("session_id", sessionId);
  if (named) pending = pending.lte("created_at", named.at);
  const { data: scheduled, error } = await pending;
  if (error) return error;
  const ids = scheduled.map(({ id }) => id);
  return cancelAlerts(db, personId, kind, named ? [...new Set([...ids, named.alertId])] : ids);
}
