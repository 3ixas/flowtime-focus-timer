// The Break-end Alert pipeline end to end, as the route handlers drive it:
// schedule, sleep until the Break end, check it is still current, send to
// every subscription, record. The workflow runs in-process; Supabase is the
// local one; the push service is fake.
import { randomUUID } from "node:crypto";
import { waitForSleep } from "@workflow/vitest";
import { getRun } from "workflow/api";
import { getWorld } from "workflow/runtime";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { alertChange, wantedAlert } from "@/lib/alerts/plan";
import type { Session } from "@/lib/session/engine";
import { breakEndPush, checkInPush } from "@/lib/alerts/push";
import {
  cancelAlert,
  type CancelRequest,
  parseSubscription,
  registerSubscription,
  scheduleBreakEnd,
  scheduleCheckIn,
  SCHEDULES_PER_HOUR,
} from "@/server/alerts/schedule";
import { currentRecipients, deliver } from "@/server/alerts/deliver";
import { startFakePush, type PushKind } from "./fake-push";
import { MOST_SUBSCRIPTIONS } from "@/server/alerts/push-endpoint";
import { anonymousPerson, asAdmin, localSupabase } from "./local-supabase";

const APP = "https://flowtime.test/";

/** The Break-end Alert's cancel, as the device asks for it. */
const cancelBreakEnd = (token: string, request: Omit<CancelRequest, "kind">) =>
  cancelAlert(token, { kind: "breakEnd", ...request });
const MIN = 60_000;

let push: Awaited<ReturnType<typeof startFakePush>>;

beforeAll(async () => {
  localSupabase();
  push = await startFakePush();
});

afterAll(async () => {
  await push?.close();
});

/** A person with Alerts on: an anonymous identity holding these subscriptions. */
async function personWith(...kinds: PushKind[]) {
  const person = await anonymousPerson();
  const subscriptions = kinds.map((kind) => push.subscription(kind));
  for (const subscription of subscriptions) {
    expect(await registerSubscription(person.token, subscription)).toEqual({ ok: true });
  }
  return { ...person, subscriptions };
}

async function schedule(token: string, sessionId: string = randomUUID(), at = new Date(Date.now() + 10 * MIN).toISOString()) {
  const result = await scheduleBreakEnd(token, { sessionId, at, endsAt: "14:32" }, APP);
  if (!("alertId" in result)) throw new Error(`Not scheduled: ${result.failure}`);
  return { sessionId, at, alertId: result.alertId };
}

async function alertRow(alertId: string) {
  const { data, error } = await asAdmin().from("alerts").select("*").eq("id", alertId).single();
  if (error) throw error;
  return data;
}

/** The scheduled run, once it is asleep until the Break end. */
async function sleepingRun(alertId: string) {
  const { run_id } = await alertRow(alertId);
  expect(run_id).toMatch(/^wrun_/);
  const run = getRun(run_id);
  const sleepId = await waitForSleep(run);
  return { run, sleepId };
}

/** The Break end arrives: the run wakes and finishes. */
async function breakEnds(alertId: string) {
  const { run, sleepId } = await sleepingRun(alertId);
  await run.wakeUp({ correlationIds: [sleepId] });
  return { run, outcome: await run.returnValue };
}

const sentTo = (endpoint: string) => push.requests.filter((request) => endpoint.endsWith(request.path));

/** The account's synced record of a Session, as another device left it (#45). */
async function synced(personId: string, sessionId: string, fields: Record<string, unknown>, at = new Date().toISOString()) {
  const stamps = Object.fromEntries(Object.keys(fields).map((field) => [field, at]));
  const { error } = await asAdmin()
    .from("records")
    .upsert({ user_id: personId, kind: "session", id: sessionId, fields, stamps, seq: Date.now() });
  expect(error).toBeNull();
}

describe("Break-end Alert pipeline", () => {
  it("sleeps until the planned Break end, then sends to every subscription and records it", async () => {
    const person = await personWith("ok", "ok");
    const { alertId, at } = await schedule(person.token);

    const { run, sleepId } = await sleepingRun(alertId);
    const world = await getWorld();
    const { data: waits } = await world.events.listByCorrelationId({ runId: run.runId, correlationId: sleepId });
    const created = waits.find((event) => event.eventType === "wait_created") as { eventData?: { resumeAt?: unknown } };
    expect(new Date(created.eventData!.resumeAt as string).toISOString()).toBe(at);

    await run.wakeUp({ correlationIds: [sleepId] });
    expect(await run.returnValue).toBe("sent");

    for (const subscription of person.subscriptions) {
      const [request] = sentTo(subscription.endpoint);
      expect(request.headers.ttl).toBe("1800");
      expect(request.headers.urgency).toBe("high");
      expect(request.headers.authorization).toMatch(/^vapid t=/);
      expect(request.message).toEqual(breakEndPush("14:32", APP));
    }

    const row = await alertRow(alertId);
    expect(row.status).toBe("sent");
    expect(Date.parse(row.target_at)).toBe(Date.parse(at));
    expect(Date.parse(row.sent_at)).toBeGreaterThan(Date.parse(row.created_at));
    expect(row.results.map((result: { status: number }) => result.status)).toEqual([201, 201]);
  });

  it("asking again for the same Break keeps the one Alert", async () => {
    const person = await personWith("ok");
    const first = await schedule(person.token);
    const again = await scheduleBreakEnd(person.token, { ...first, endsAt: "14:32" }, APP);
    expect(again).toEqual({ alertId: first.alertId });
    const { data } = await asAdmin().from("alerts").select("id").eq("user_id", person.id);
    expect(data).toHaveLength(1);
  });

  it("ending the Break early cancels the run and sends nothing", async () => {
    const person = await personWith("ok");
    const { alertId, sessionId } = await schedule(person.token);
    const { run } = await sleepingRun(alertId);

    expect(await cancelBreakEnd(person.token, { sessionId })).toEqual({ ok: true });

    expect(await run.status).toBe("cancelled");
    expect((await alertRow(alertId)).status).toBe("cancelled");
    expect(sentTo(person.subscriptions[0].endpoint)).toHaveLength(0);
  });

  it("checks the Alert is still current: a cancelled row sends nothing even if its run wakes", async () => {
    const person = await personWith("ok");
    const { alertId } = await schedule(person.token);
    await sleepingRun(alertId);
    // Another device ended the Break; its run cancel didn't get through.
    const { error } = await asAdmin().from("alerts").update({ status: "cancelled" }).eq("id", alertId);
    expect(error).toBeNull();

    const { outcome } = await breakEnds(alertId);

    expect(outcome).toBe("cancelled");
    expect(sentTo(person.subscriptions[0].endpoint)).toHaveLength(0);
    expect((await alertRow(alertId)).status).toBe("cancelled");
  });

  it("a new Break replaces the pending Alert: one per person", async () => {
    const person = await personWith("ok");
    const first = await schedule(person.token);
    const { run: firstRun } = await sleepingRun(first.alertId);
    const second = await schedule(person.token);

    expect(await firstRun.status).toBe("cancelled");
    expect((await alertRow(first.alertId)).status).toBe("cancelled");
    const { data } = await asAdmin().from("alerts").select("id").eq("user_id", person.id).eq("status", "scheduled");
    expect(data).toEqual([{ id: second.alertId }]);
  });

  it("a 410 marks the subscription dead and records a failed send", async () => {
    const person = await personWith("gone");
    const { alertId } = await schedule(person.token);

    const { outcome } = await breakEnds(alertId);

    expect(outcome).toBe("failed");
    const row = await alertRow(alertId);
    expect(row.status).toBe("failed");
    expect(row.results).toEqual([{ subscription: expect.any(String), status: 410 }]);
    const { data: subscriptions } = await asAdmin().from("push_subscriptions").select("dead_at").eq("user_id", person.id);
    expect(subscriptions?.[0].dead_at).not.toBeNull();
    // With no live subscription left, the next Break can't be scheduled.
    const next = await scheduleBreakEnd(
      person.token,
      { sessionId: randomUUID(), at: new Date(Date.now() + 5 * MIN).toISOString(), endsAt: "14:37" },
      APP,
    );
    expect(next).toEqual({ failure: "noSubscription" });
  });

  it("tries again when no push service took the Alert and one may yet", { timeout: 60_000 }, async () => {
    const person = await personWith("busy");
    const { alertId } = await schedule(person.token);

    // The first send gets 503: the step waits 20 s and checks and sends again.
    const { outcome } = await breakEnds(alertId);

    expect(outcome).toBe("sent");
    expect(sentTo(person.subscriptions[0].endpoint)).toHaveLength(2);
    const row = await alertRow(alertId);
    expect(row.status).toBe("sent");
    expect(row.results).toEqual([{ subscription: expect.any(String), status: 201 }]);
  });

  it("leaves the Alert scheduled for another attempt, and records the failure on the last", async () => {
    const person = await personWith("down", "gone");
    const { alertId } = await schedule(person.token);
    const { data: recipients } = await asAdmin()
      .from("push_subscriptions")
      .select("id, endpoint, p256dh, auth")
      .eq("user_id", person.id);
    const message = breakEndPush("14:32", APP);

    const early = await deliver(alertId, message, recipients!, { lastAttempt: false });
    expect(early).toMatchObject({ outcome: "failed", retry: true });
    expect((await alertRow(alertId)).status).toBe("scheduled");
    // A push service that dropped its subscription is marked at once all the same.
    const { data: dead } = await asAdmin().from("push_subscriptions").select("endpoint").eq("user_id", person.id).not("dead_at", "is", null);
    expect(dead!.map(({ endpoint }) => endpoint)).toEqual([person.subscriptions[1].endpoint]);

    const last = await deliver(alertId, message, recipients!, { lastAttempt: true });
    expect(last).toMatchObject({ outcome: "failed", retry: false });
    const row = await alertRow(alertId);
    expect(row.status).toBe("failed");
    expect(row.results.map(({ status }: { status: number }) => status).sort()).toEqual([410, 503]);
  });

  it("a cancel that gets there before its schedule stops it, and a later Alert for the Break still schedules", async () => {
    const person = await personWith("ok");
    const sessionId = randomUUID();
    const alertId = randomUUID();
    const at = new Date(Date.now() + 10 * MIN).toISOString();
    const earlier = await schedule(person.token);

    // The schedule's answer was lost and the Break ended: the cancel names its Alert.
    expect(await cancelBreakEnd(person.token, { sessionId, alertId })).toEqual({ ok: true });
    // The schedule request, still on its way, arrives after.
    expect(await scheduleBreakEnd(person.token, { alertId, sessionId, at, endsAt: "14:32" }, APP)).toEqual({
      failure: "spent",
    });

    const { data: rows } = await asAdmin().from("alerts").select("id, status, run_id").eq("user_id", person.id);
    expect(rows!.find(({ id }) => id === alertId)).toMatchObject({ status: "cancelled", run_id: null });
    // Nothing else was replaced by the refused schedule.
    expect((await alertRow(earlier.alertId)).status).toBe("scheduled");
    // Undone, the Break runs again and its new Alert schedules.
    const again = await scheduleBreakEnd(person.token, { alertId: randomUUID(), sessionId, at, endsAt: "14:32" }, APP);
    expect(again).toEqual({ alertId: expect.any(String) });
  });

  it("an Alert the server cancelled is asked for again under a new id, not refused for good", async () => {
    const person = await personWith("ok");
    const sessionId = randomUUID();
    const at = new Date(Date.now() + 10 * MIN).toISOString();
    // A request that died between its insert and its run's start left this row.
    const alertId = randomUUID();
    const { error } = await asAdmin()
      .from("alerts")
      .insert({
        id: alertId,
        user_id: person.id,
        kind: "breakEnd",
        session_id: sessionId,
        target_at: at,
        created_at: new Date(Date.now() - MIN).toISOString(),
      });
    if (error) throw error;

    // Asked again under that id, it is replaced, and the id is spent.
    expect(await scheduleBreakEnd(person.token, { alertId, sessionId, at, endsAt: "14:32" }, APP)).toEqual({
      failure: "spent",
    });
    expect((await alertRow(alertId)).status).toBe("cancelled");
    // Spent stays spent: a row cancelled because its run didn't start answers the same.
    expect(await scheduleBreakEnd(person.token, { alertId, sessionId, at, endsAt: "14:32" }, APP)).toEqual({
      failure: "spent",
    });

    const fresh = randomUUID();
    expect(await scheduleBreakEnd(person.token, { alertId: fresh, sessionId, at, endsAt: "14:32" }, APP)).toEqual({
      alertId: fresh,
    });
    expect((await alertRow(fresh)).run_id).toMatch(/^wrun_/);
  });

  it("a cancel naming an Alert whose schedule got there first cancels it", async () => {
    const person = await personWith("ok");
    const sessionId = randomUUID();
    const alertId = randomUUID();
    const at = new Date(Date.now() + 10 * MIN).toISOString();
    expect(await scheduleBreakEnd(person.token, { alertId, sessionId, at, endsAt: "14:32" }, APP)).toEqual({ alertId });

    expect(await cancelBreakEnd(person.token, { sessionId, alertId })).toEqual({ ok: true });

    expect((await alertRow(alertId)).status).toBe("cancelled");
    const { data: rows } = await asAdmin().from("alerts").select("id").eq("user_id", person.id);
    expect(rows).toHaveLength(1);
  });

  it("doesn't try again once any push service took it", async () => {
    const person = await personWith("ok", "down");
    const { alertId } = await schedule(person.token);
    const { data: recipients } = await asAdmin()
      .from("push_subscriptions")
      .select("id, endpoint, p256dh, auth")
      .eq("user_id", person.id);

    const result = await deliver(alertId, breakEndPush("14:32", APP), recipients!, { lastAttempt: false });

    expect(result).toMatchObject({ outcome: "sent", retry: false });
    expect(sentTo(person.subscriptions[0].endpoint)).toHaveLength(1);
    expect((await alertRow(alertId)).status).toBe("sent");
  });

  it("doesn't try again when the only endpoint was refused", async () => {
    const person = await personWith("ok");
    const { alertId } = await schedule(person.token);
    const refused = { id: randomUUID(), endpoint: "https://169.254.169.254/x", p256dh: "p", auth: "a" };

    const result = await deliver(alertId, breakEndPush("14:32", APP), [refused], { lastAttempt: false });

    expect(result).toMatchObject({ outcome: "failed", retry: false });
    expect((await alertRow(alertId)).results).toEqual([{ subscription: refused.id, status: -1 }]);
  });

  it("doesn't try again, or ask the push service, when a subscription's keys can't be used", async () => {
    const person = await personWith("ok");
    const { alertId } = await schedule(person.token);
    const [good] = person.subscriptions;
    // 65 bytes, but not a point on the curve: the send could never encrypt for it.
    const unusable = { id: randomUUID(), endpoint: good.endpoint, p256dh: "B".repeat(87), auth: good.keys.auth };

    const result = await deliver(alertId, breakEndPush("14:32", APP), [unusable], { lastAttempt: false });

    expect(result).toMatchObject({ outcome: "failed", retry: false });
    expect(sentTo(good.endpoint)).toHaveLength(0);
    expect((await alertRow(alertId)).results).toEqual([{ subscription: unusable.id, status: -1 }]);
  });

  it("a run reads its Alert only as the person's who scheduled it", async () => {
    const person = await personWith("ok");
    const other = await personWith("ok");
    const { alertId, sessionId, at } = await schedule(person.token);
    const { run, sleepId } = await sleepingRun(alertId);

    // The identity is deleted (its Alert goes with it) and a row for someone
    // else turns up under the same id: the sleeping run sends nothing.
    expect((await asAdmin().auth.admin.deleteUser(person.id)).error).toBeNull();
    const { error } = await asAdmin()
      .from("alerts")
      .insert({ id: alertId, user_id: other.id, kind: "breakEnd", session_id: sessionId, target_at: at });
    expect(error).toBeNull();
    await run.wakeUp({ correlationIds: [sleepId] });

    expect(await run.returnValue).toBe("cancelled");
    expect(sentTo(other.subscriptions[0].endpoint)).toHaveLength(0);
    // Nor is its result written over the other person's row.
    await deliver(alertId, breakEndPush("14:32", APP), [], { personId: person.id });
    expect(await alertRow(alertId)).toMatchObject({ status: "scheduled", results: null });
    // A run started before it carried the person reads the row by id, as before.
    const recipients = await currentRecipients(alertId, undefined, []);
    expect(recipients?.map(({ endpoint }) => endpoint)).toEqual([other.subscriptions[0].endpoint]);
  });

  it("the account's current state wins: a Break another device ended early stops the Alert on every device", async () => {
    const person = await personWith("ok", "ok");
    const { alertId, sessionId, at } = await schedule(person.token);
    const { run, sleepId } = await sleepingRun(alertId);
    // The other device (Alerts off, so it cancels nothing) ended the Break early; sync carried it.
    await synced(person.id, sessionId, { breakPlannedEnd: at, breakEnd: new Date(Date.parse(at) - 2 * MIN).toISOString(), deletedAt: null });

    await run.wakeUp({ correlationIds: [sleepId] });

    expect(await run.returnValue).toBe("cancelled");
    expect((await alertRow(alertId)).status).toBe("cancelled");
    for (const subscription of person.subscriptions) expect(sentTo(subscription.endpoint)).toHaveLength(0);
  });

  it("a record that hasn't caught up with the Break (its push failed) doesn't stop the Alert", async () => {
    const person = await personWith("ok");
    const { alertId, sessionId } = await schedule(person.token);
    // Still the Focus, edited before the Break began.
    await synced(person.id, sessionId, { focusEnd: null, breakPlannedEnd: null, breakEnd: null, deletedAt: null }, new Date(Date.now() - 20 * MIN).toISOString());

    const { outcome } = await breakEnds(alertId);

    expect(outcome).toBe("sent");
    expect(sentTo(person.subscriptions[0].endpoint)).toHaveLength(1);
  });

  it("a Break still running to its planned end, as synced, gets its Alert on every subscription", async () => {
    const person = await personWith("ok", "ok");
    const { alertId, sessionId, at } = await schedule(person.token);
    await synced(person.id, sessionId, { breakPlannedEnd: at, breakEnd: null, deletedAt: null });

    const { outcome } = await breakEnds(alertId);

    expect(outcome).toBe("sent");
    for (const subscription of person.subscriptions) expect(sentTo(subscription.endpoint)).toHaveLength(1);
  });

  it("a Break ended after a failed send gets no Alert from the next attempt", async () => {
    const person = await personWith("busy");
    const { alertId, sessionId } = await schedule(person.token);
    const { run, sleepId } = await sleepingRun(alertId);
    await run.wakeUp({ correlationIds: [sleepId] });

    // The first send gets 503; Back to Focus lands before the next attempt.
    await expect.poll(() => sentTo(person.subscriptions[0].endpoint).length, { timeout: 10_000 }).toBe(1);
    expect(await cancelBreakEnd(person.token, { sessionId })).toEqual({ ok: true });

    // The row stops any attempt that still runs (checked each time); the run is cancelled too.
    expect((await alertRow(alertId)).status).toBe("cancelled");
    await expect.poll(() => run.status).toBe("cancelled");
    expect(sentTo(person.subscriptions[0].endpoint)).toHaveLength(1);
  });

  it("refuses a cancel it can't record past the records' hourly limit, so the device asks again", async () => {
    const person = await personWith("ok");
    const sessionId = randomUUID();
    const { error } = await asAdmin()
      .from("alerts")
      .insert(
        Array.from({ length: SCHEDULES_PER_HOUR }, () => ({
          user_id: person.id,
          kind: "breakEnd",
          session_id: randomUUID(),
          target_at: new Date().toISOString(),
          status: "cancelled",
          record: true,
        })),
      );
    if (error) throw error;

    expect(await cancelBreakEnd(person.token, { sessionId, alertId: randomUUID() })).toEqual({ failure: "limited" });
    // Without an id, there is nothing to record: the cancel is done.
    expect(await cancelBreakEnd(person.token, { sessionId })).toEqual({ ok: true });
    // A row already under the id spends it: that one is cancelled, and the cancel is done.
    const saved = randomUUID();
    const { error: unsaved } = await asAdmin()
      .from("alerts")
      .insert({ id: saved, user_id: person.id, kind: "breakEnd", session_id: sessionId, target_at: new Date(Date.now() + 10 * MIN).toISOString() });
    if (unsaved) throw unsaved;
    expect(await cancelBreakEnd(person.token, { sessionId: randomUUID(), alertId: saved })).toEqual({ ok: true });
    expect((await alertRow(saved)).status).toBe("cancelled");
  });

  it("sends anyway when Supabase can't be reached at the check", async () => {
    const person = await personWith("ok");
    const { alertId } = await schedule(person.token);
    const { run, sleepId } = await sleepingRun(alertId);

    const url = process.env.SUPABASE_URL;
    process.env.SUPABASE_URL = "http://127.0.0.1:9";
    try {
      await run.wakeUp({ correlationIds: [sleepId] });
      expect(await run.returnValue).toBe("sent");
    } finally {
      process.env.SUPABASE_URL = url;
    }
    const [request] = sentTo(person.subscriptions[0].endpoint);
    expect(request.message).toEqual(breakEndPush("14:32", APP));
  });

  it("sends only to push services: other hosts are refused, and skipped if one is stored anyway", async () => {
    const person = await personWith("ok");
    const elsewhere = { endpoint: "https://169.254.169.254/latest/meta-data", keys: person.subscriptions[0].keys };
    // The subscription route parses with this, and answers 400.
    expect(parseSubscription(elsewhere)).toBeNull();
    // A row that got in some other way: the send checks again.
    const { error } = await asAdmin()
      .from("push_subscriptions")
      .insert({ user_id: person.id, endpoint: elsewhere.endpoint, p256dh: elsewhere.keys.p256dh, auth: elsewhere.keys.auth });
    expect(error).toBeNull();
    const { alertId } = await schedule(person.token);

    const { outcome } = await breakEnds(alertId);

    expect(outcome).toBe("sent");
    const results = (await alertRow(alertId)).results as { status: number }[];
    expect(results.map(({ status }) => status).sort()).toEqual([-1, 201]);
  });

  it("keeps at most 10 live subscriptions a person, retiring the oldest", async () => {
    const person = await personWith(...Array<"ok">(MOST_SUBSCRIPTIONS + 2).fill("ok"));
    const { data } = await asAdmin()
      .from("push_subscriptions")
      .select("endpoint, dead_at")
      .eq("user_id", person.id)
      .order("created_at");
    expect(data!.filter(({ dead_at }) => dead_at === null)).toHaveLength(MOST_SUBSCRIPTIONS);
    expect(data!.slice(0, 2).every(({ dead_at }) => dead_at !== null)).toBe(true);
  });

  it("a subscription moves to a new identity only with its keys, not its endpoint alone", async () => {
    const owner = await personWith("ok");
    const [held] = owner.subscriptions;
    const other = await anonymousPerson();
    const guessed = { endpoint: held.endpoint, keys: push.subscription("ok").keys };
    expect(await registerSubscription(other.token, guessed)).toEqual({ ok: true });
    const kept = await asAdmin().from("push_subscriptions").select("id").eq("user_id", owner.id).eq("endpoint", held.endpoint);
    expect(kept.data).toHaveLength(1);

    const device = await anonymousPerson();
    expect(await registerSubscription(device.token, held)).toEqual({ ok: true });
    const moved = await asAdmin().from("push_subscriptions").select("id").eq("user_id", owner.id).eq("endpoint", held.endpoint);
    expect(moved.data).toEqual([]);
  });

  it("refuses a subscription without a valid access token", async () => {
    expect(await registerSubscription("not-a-token", push.subscription("ok"))).toEqual({ failure: "unauthorized" });
  });

  it("replaces a scheduled Alert left without a run, rather than trusting it", async () => {
    const person = await personWith("ok");
    const sessionId = randomUUID();
    const at = new Date(Date.now() + 10 * MIN).toISOString();
    // A request that died between saving its Alert and starting the run.
    const { data: orphan } = await asAdmin()
      .from("alerts")
      .insert({ user_id: person.id, kind: "breakEnd", session_id: sessionId, target_at: at, created_at: new Date(Date.now() - MIN).toISOString() })
      .select("id")
      .single();

    const { alertId } = await schedule(person.token, sessionId, at);

    expect(alertId).not.toBe(orphan!.id);
    expect((await alertRow(orphan!.id)).status).toBe("cancelled");
    expect((await alertRow(alertId)).run_id).toMatch(/^wrun_/);
  });

  it("waits for the run another request is starting for the same Break: one Break, one run", async () => {
    const person = await personWith("ok");
    const sessionId = randomUUID();
    const at = new Date(Date.now() + 10 * MIN).toISOString();
    const { data: starting } = await asAdmin()
      .from("alerts")
      .insert({ user_id: person.id, kind: "breakEnd", session_id: sessionId, target_at: at })
      .select("id")
      .single();
    // The other request records its run a moment later.
    setTimeout(() => void asAdmin().from("alerts").update({ run_id: "wrun_other" }).eq("id", starting!.id).then(), 500);

    const { alertId } = await schedule(person.token, sessionId, at);

    expect(alertId).toBe(starting!.id);
    const { data } = await asAdmin().from("alerts").select("id").eq("user_id", person.id);
    expect(data).toHaveLength(1);
  });

  it("schedules its own when the other request's start fails", async () => {
    const person = await personWith("ok");
    const sessionId = randomUUID();
    const at = new Date(Date.now() + 10 * MIN).toISOString();
    const { data: starting } = await asAdmin()
      .from("alerts")
      .insert({ user_id: person.id, kind: "breakEnd", session_id: sessionId, target_at: at })
      .select("id")
      .single();
    setTimeout(() => void asAdmin().from("alerts").update({ status: "cancelled" }).eq("id", starting!.id).then(), 500);

    const { alertId } = await schedule(person.token, sessionId, at);

    expect(alertId).not.toBe(starting!.id);
    expect((await alertRow(alertId)).run_id).toMatch(/^wrun_/);
  });

  it("two requests for the same Break at once start one run", async () => {
    const person = await personWith("ok");
    const sessionId = randomUUID();
    const at = new Date(Date.now() + 10 * MIN).toISOString();
    const [first, second] = await Promise.all([schedule(person.token, sessionId, at), schedule(person.token, sessionId, at)]);
    expect(second.alertId).toBe(first.alertId);
    const { data } = await asAdmin().from("alerts").select("id, run_id").eq("user_id", person.id);
    expect(data).toEqual([{ id: first.alertId, run_id: expect.stringMatching(/^wrun_/) }]);
  });

  it("the same Alert asked for twice at once, under one id, starts one run", async () => {
    const person = await personWith("ok");
    const request = {
      alertId: randomUUID(),
      sessionId: randomUUID(),
      at: new Date(Date.now() + 10 * MIN).toISOString(),
      endsAt: "14:32",
    };
    const answers = await Promise.all([
      scheduleBreakEnd(person.token, request, APP),
      scheduleBreakEnd(person.token, request, APP),
    ]);
    expect(answers).toEqual([{ alertId: request.alertId }, { alertId: request.alertId }]);
    const { data } = await asAdmin().from("alerts").select("id, status, run_id").eq("user_id", person.id);
    expect(data).toEqual([{ id: request.alertId, status: "scheduled", run_id: expect.stringMatching(/^wrun_/) }]);
  });

  it("a cancel that lands while the run is starting leaves no Alert and no run, whatever the order", async () => {
    const person = await personWith("ok");
    const sessionId = randomUUID();
    const scheduling = scheduleBreakEnd(
      person.token,
      { sessionId, at: new Date(Date.now() + 10 * MIN).toISOString(), endsAt: "14:32" },
      APP,
    );
    // The cancel goes in as soon as the row exists, usually before its run is recorded.
    for (let tries = 0; ; tries++) {
      const { data } = await asAdmin().from("alerts").select("id").eq("user_id", person.id);
      if (data?.length) break;
      if (tries > 2000) throw new Error(`No Alert was saved: ${JSON.stringify(await scheduling)}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(await cancelBreakEnd(person.token, { sessionId })).toEqual({ ok: true });
    const result = await scheduling;

    const { data: rows } = await asAdmin().from("alerts").select("status, run_id").eq("user_id", person.id);
    expect(rows!.map(({ status }) => status)).toEqual(["cancelled"]);
    // Told it failed, the device asks again against its Sessions; told it
    // worked, it cancels like any Break that ended.
    // Cancelled before its run was recorded, the request says so.
    if (!rows![0].run_id || "failure" in result) expect(result).toEqual({ failure: "unavailable" });
    if (rows![0].run_id) expect(await getRun(rows![0].run_id).status).toBe("cancelled");
  });

  it("two identities registering one subscription at once leave it with one of them", async () => {
    for (let round = 0; round < 5; round++) {
      const subscription = push.subscription("ok");
      const [one, two] = await Promise.all([anonymousPerson(), anonymousPerson()]);
      const results = await Promise.all([one, two].map((person) => registerSubscription(person.token, subscription)));
      expect(results).toEqual([{ ok: true }, { ok: true }]);
      const { data } = await asAdmin().from("push_subscriptions").select("user_id").eq("endpoint", subscription.endpoint);
      expect(data).toHaveLength(1);
    }
  });

  for (const [why, ended] of [
    ["Back to Focus", { breakEnd: 3 * MIN, endedAt: 3 * MIN }],
    ["a delete", { deletedAt: 1 * MIN, endedAt: 1 * MIN }],
    ["an edit to an earlier end", { breakEnd: 4 * MIN, endedAt: 4 * MIN }],
  ] as const) {
    it(`cancels through to no push after ${why}`, async () => {
      const person = await personWith("ok");
      const start = Date.now();
      const iso = (offset: number) => new Date(start + offset).toISOString();
      const running: Session = {
        id: randomUUID(),
        focusStart: iso(-50 * MIN),
        focusEnd: iso(0),
        breakRatio: 5,
        breakStart: iso(0),
        breakPlannedEnd: iso(10 * MIN),
        breakEnd: null,
        endedAt: null,
        checkInAnsweredAt: null,
        intention: null,
        note: null,
        tagIds: [],
        origin: "timer",
        updatedAt: {},
        deletedAt: null,
        lastSeenAt: iso(0),
      };
      const asked = wantedAlert([running], start)!;
      const { alertId } = await schedule(person.token, asked.sessionId, asked.at);
      const { run, sleepId } = await sleepingRun(alertId);

      const changed: Session = { ...running, ...Object.fromEntries(Object.entries(ended).map(([key, offset]) => [key, iso(offset)])) };
      const change = alertChange([changed], asked, start + 5 * MIN);
      expect(change).toEqual({ cancel: asked });
      expect(await cancelBreakEnd(person.token, { sessionId: asked.sessionId })).toEqual({ ok: true });

      expect(await run.status).toBe("cancelled");
      await run.wakeUp({ correlationIds: [sleepId] }).catch(() => undefined);
      expect((await alertRow(alertId)).status).toBe("cancelled");
      expect(sentTo(person.subscriptions[0].endpoint)).toHaveLength(0);
    });
  }

  it("refuses a request without a valid access token", async () => {
    const result = await scheduleBreakEnd(
      "not-a-token",
      { sessionId: randomUUID(), at: new Date(Date.now() + MIN).toISOString(), endsAt: "14:01" },
      APP,
    );
    expect(result).toEqual({ failure: "unauthorized" });
  });

  it("counts the Workflow events one sent Alert uses", async () => {
    const person = await personWith("ok");
    const { alertId } = await schedule(person.token);
    const { run } = await breakEnds(alertId);
    const world = await getWorld();
    const { data: events } = await world.events.list({ runId: run.runId, resolveData: "none" });
    const types = events.map((event) => event.eventType);
    console.info(`Workflow events for one sent Break-end Alert: ${events.length}`, types.join(", "));
    // The spec's monthly ceiling rests on this number (#38, #48): a change
    // here changes it.
    expect(types).toEqual([
      "run_created",
      "run_started",
      "wait_created",
      "wait_completed",
      "step_started",
      "step_completed",
      "run_completed",
    ]);
  });
});

describe("Check-in Alert pipeline", () => {
  /** A Focus started now, with its Check-in at the mark (2 h unless given). */
  async function scheduleCheckInFor(token: string, sessionId: string = randomUUID(), mark = 120) {
    const at = new Date(Date.now() + mark * MIN).toISOString();
    const result = await scheduleCheckIn(token, { sessionId, at, mark, since: "09:14" }, APP);
    if (!("alertId" in result)) throw new Error(`Not scheduled: ${result.failure}`);
    return { sessionId, at, alertId: result.alertId };
  }
  const cancelCheckIn = (token: string, request: Omit<CancelRequest, "kind">) =>
    cancelAlert(token, { kind: "checkIn", ...request });

  it("starting a Focus schedules its Check-in: it sleeps until the mark, then sends \"Still focusing?\" to every subscription", async () => {
    const person = await personWith("ok", "ok");
    const { alertId, at } = await scheduleCheckInFor(person.token);
    expect((await alertRow(alertId)).kind).toBe("checkIn");

    const { run, sleepId } = await sleepingRun(alertId);
    const world = await getWorld();
    const { data: waits } = await world.events.listByCorrelationId({ runId: run.runId, correlationId: sleepId });
    const created = waits.find((event) => event.eventType === "wait_created") as { eventData?: { resumeAt?: unknown } };
    expect(new Date(created.eventData!.resumeAt as string).toISOString()).toBe(at);

    await run.wakeUp({ correlationIds: [sleepId] });
    expect(await run.returnValue).toBe("sent");
    for (const subscription of person.subscriptions) {
      const [request] = sentTo(subscription.endpoint);
      expect(request.headers.ttl).toBe("1800");
      expect(request.headers.urgency).toBe("high");
      expect(request.message).toEqual(checkInPush(120, "09:14", APP));
      expect(request.message).toMatchObject({ notification: { title: "Still focusing?", body: "2 h since 09:14", navigate: APP } });
    }
    expect((await alertRow(alertId)).status).toBe("sent");
  });

  it("ending the Focus cancels the Check-in: its run stops and nothing is sent", async () => {
    const person = await personWith("ok");
    const { alertId, sessionId } = await scheduleCheckInFor(person.token);
    const { run } = await sleepingRun(alertId);

    expect(await cancelCheckIn(person.token, { sessionId, alertId })).toEqual({ ok: true });

    expect(await run.status).toBe("cancelled");
    expect((await alertRow(alertId)).status).toBe("cancelled");
    expect(sentTo(person.subscriptions[0].endpoint)).toHaveLength(0);
  });

  it("a cancelled Check-in sends nothing even if its run wakes", async () => {
    const person = await personWith("ok");
    const { alertId } = await scheduleCheckInFor(person.token);
    await sleepingRun(alertId);
    const { error } = await asAdmin().from("alerts").update({ status: "cancelled" }).eq("id", alertId);
    expect(error).toBeNull();

    const { outcome } = await breakEnds(alertId);

    expect(outcome).toBe("cancelled");
    expect(sentTo(person.subscriptions[0].endpoint)).toHaveLength(0);
  });

  it("a Check-in answered on another device, as synced, sends nothing", async () => {
    const person = await personWith("ok");
    const { alertId, sessionId } = await scheduleCheckInFor(person.token);
    await sleepingRun(alertId);
    await synced(person.id, sessionId, { focusEnd: null, endedAt: null, checkInAnsweredAt: new Date().toISOString(), deletedAt: null });

    const { outcome } = await breakEnds(alertId);

    expect(outcome).toBe("cancelled");
    expect((await alertRow(alertId)).status).toBe("cancelled");
    expect(sentTo(person.subscriptions[0].endpoint)).toHaveLength(0);
  });

  it("a new mark replaces the pending Check-in: one per person", async () => {
    const person = await personWith("ok");
    const first = await scheduleCheckInFor(person.token);
    const { run: firstRun } = await sleepingRun(first.alertId);
    const moved = await scheduleCheckInFor(person.token, first.sessionId, 180);

    expect(await firstRun.status).toBe("cancelled");
    const { data } = await asAdmin().from("alerts").select("id").eq("user_id", person.id).eq("status", "scheduled");
    expect(data).toEqual([{ id: moved.alertId }]);
    // It names the new mark.
    expect((await breakEnds(moved.alertId)).outcome).toBe("sent");
    expect(sentTo(person.subscriptions[0].endpoint).map(({ message }) => message)).toEqual([checkInPush(180, "09:14", APP)]);
  });

  it("a Check-in and a Break-end Alert are kept apart: scheduling or cancelling one leaves the other", async () => {
    const person = await personWith("ok");
    const sessionId = randomUUID();
    const checkIn = await scheduleCheckInFor(person.token, sessionId);
    const breakEnd = await schedule(person.token, sessionId);
    const { run: checkInRun } = await sleepingRun(checkIn.alertId);

    expect((await alertRow(checkIn.alertId)).status).toBe("scheduled");
    expect(await cancelBreakEnd(person.token, { sessionId, alertId: breakEnd.alertId })).toEqual({ ok: true });
    expect((await alertRow(checkIn.alertId)).status).toBe("scheduled");
    expect((await alertRow(breakEnd.alertId)).status).toBe("cancelled");

    expect(await cancelCheckIn(person.token, { sessionId })).toEqual({ ok: true });
    expect(await checkInRun.status).toBe("cancelled");
    expect((await alertRow(checkIn.alertId)).status).toBe("cancelled");
  });

  it("a cancel of one kind leaves the other, even when it names that one's id", async () => {
    const person = await personWith("ok");
    const sessionId = randomUUID();
    const checkIn = await scheduleCheckInFor(person.token, sessionId);
    const breakEnd = await schedule(person.token, sessionId);

    // Each names the other kind's Alert, under another Session: only its own kind's rows can go.
    expect(await cancelCheckIn(person.token, { sessionId: randomUUID(), alertId: breakEnd.alertId })).toEqual({ ok: true });
    expect(await cancelBreakEnd(person.token, { sessionId: randomUUID(), alertId: checkIn.alertId })).toEqual({ ok: true });

    expect((await alertRow(breakEnd.alertId)).status).toBe("scheduled");
    expect((await alertRow(checkIn.alertId)).status).toBe("scheduled");
  });

  it("a late cancel naming the earlier Check-in leaves the one that replaced it; one without an id stops the Session's", async () => {
    const person = await personWith("ok");
    const sessionId = randomUUID();
    const earlier = randomUUID();
    const asked = (alertId: string, mark: number) =>
      scheduleCheckIn(person.token, { alertId, sessionId, at: new Date(Date.now() + mark * MIN).toISOString(), mark, since: "09:14" }, APP);
    expect(await asked(earlier, 120)).toEqual({ alertId: earlier });
    const later = randomUUID();
    expect(await asked(later, 180)).toEqual({ alertId: later });

    expect(await cancelCheckIn(person.token, { sessionId, alertId: earlier })).toEqual({ ok: true });
    expect((await alertRow(later)).status).toBe("scheduled");

    expect(await cancelCheckIn(person.token, { sessionId })).toEqual({ ok: true });
    expect((await alertRow(later)).status).toBe("cancelled");
  });

  it("a cancel naming a Check-in whose schedule never got here stops the one it was to replace", async () => {
    // The mark changed, and the request for the new time was lost on the way; then the Focus ended.
    const person = await personWith("ok");
    const sessionId = randomUUID();
    const earlier = await scheduleCheckInFor(person.token, sessionId);
    const lost = randomUUID();

    expect(await cancelCheckIn(person.token, { sessionId, alertId: lost })).toEqual({ ok: true });
    expect((await alertRow(earlier.alertId)).status).toBe("cancelled");
    expect((await alertRow(lost)).status).toBe("cancelled");

    // Asked again (its answer was lost), the cancel can't stop the Check-in asked for since.
    const since = await scheduleCheckInFor(person.token, sessionId, 180);
    expect(await cancelCheckIn(person.token, { sessionId, alertId: lost })).toEqual({ ok: true });
    expect((await alertRow(since.alertId)).status).toBe("scheduled");
  });

  it("a cancel asked again after one that failed partway stops the Check-in it was to replace", async () => {
    // The first recorded the lost Check-in's id as cancelled, then failed before stopping the earlier one.
    const person = await personWith("ok");
    const sessionId = randomUUID();
    const earlier = await scheduleCheckInFor(person.token, sessionId);
    const lost = randomUUID();
    const { error } = await asAdmin()
      .from("alerts")
      .insert({ id: lost, user_id: person.id, kind: "checkIn", session_id: sessionId, target_at: new Date().toISOString(), status: "cancelled" });
    if (error) throw error;

    expect(await cancelCheckIn(person.token, { sessionId, alertId: lost })).toEqual({ ok: true });
    expect((await alertRow(earlier.alertId)).status).toBe("cancelled");
  });

  it("a cancel naming one Session's Check-in under another Session stops only the one it names", async () => {
    const person = await personWith("ok");
    const other = await scheduleCheckInFor(person.token, randomUUID());
    const named = randomUUID();
    const sessionId = randomUUID();
    expect(await cancelCheckIn(person.token, { sessionId, alertId: named })).toEqual({ ok: true });

    expect(await cancelCheckIn(person.token, { sessionId: other.sessionId, alertId: named })).toEqual({ ok: true });
    expect((await alertRow(other.alertId)).status).toBe("scheduled");
  });

  it("a cancel naming the device's id stops the same Check-in the server holds under another", async () => {
    // Asked for twice under two ids, the server keeps the first; the answer naming it was lost.
    const person = await personWith("ok");
    const held = await scheduleCheckInFor(person.token, randomUUID());
    const { sessionId, at } = held;
    const asked = randomUUID();
    expect(await scheduleCheckIn(person.token, { alertId: asked, sessionId, at, mark: 120, since: "09:14" }, APP)).toEqual({
      alertId: held.alertId,
    });

    expect(await cancelCheckIn(person.token, { sessionId, alertId: asked })).toEqual({ ok: true });
    expect((await alertRow(held.alertId)).status).toBe("cancelled");
  });

  it("a cancel that gets there before its schedule stops it", async () => {
    const person = await personWith("ok");
    const sessionId = randomUUID();
    const alertId = randomUUID();
    expect(await cancelCheckIn(person.token, { sessionId, alertId })).toEqual({ ok: true });
    expect((await alertRow(alertId)).kind).toBe("checkIn");

    const late = await scheduleCheckIn(
      person.token,
      { alertId, sessionId, at: new Date(Date.now() + 120 * MIN).toISOString(), mark: 120, since: "09:14" },
      APP,
    );
    expect(late).toEqual({ failure: "spent" });
    const { data } = await asAdmin().from("alerts").select("id").eq("user_id", person.id).eq("status", "scheduled");
    expect(data).toEqual([]);
  });
});
