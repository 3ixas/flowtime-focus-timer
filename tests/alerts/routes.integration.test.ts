// The Alert routes as the app calls them: the bearer token, the body's
// checks, and each failure's status code. The Alert itself runs in-process;
// Supabase is the local one; the push service is fake.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as breakEnd } from "@/app/api/alerts/break-end/route";
import { POST as cancel } from "@/app/api/alerts/cancel/route";
import { POST as checkIn } from "@/app/api/alerts/check-in/route";
import { POST as subscription } from "@/app/api/alerts/subscription/route";
import { SCHEDULES_PER_HOUR } from "@/server/alerts/schedule";
import { startFakePush } from "./fake-push";
import { anonymousPerson, asAdmin, localSupabase } from "./local-supabase";

let push: Awaited<ReturnType<typeof startFakePush>>;

beforeAll(async () => {
  localSupabase();
  push = await startFakePush();
});

afterAll(async () => {
  await push?.close();
});

const call = (route: (request: Request) => Promise<Response>, path: string, body: unknown, token?: string) =>
  route(
    new Request(`https://flowtime.test${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

const breakEndBody = (sessionId = randomUUID()) => ({
  sessionId,
  at: new Date(Date.now() + 10 * 60_000).toISOString(),
  endsAt: "14:32",
});

describe("POST /api/alerts/subscription", () => {
  it("keeps the subscription for the person: 200", async () => {
    const person = await anonymousPerson();
    const response = await call(subscription, "/api/alerts/subscription", push.subscription("ok"), person.token);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    const { data } = await asAdmin().from("push_subscriptions").select("id").eq("user_id", person.id);
    expect(data).toHaveLength(1);
  });

  it("401 without a token or with a bad one", async () => {
    expect((await call(subscription, "/api/alerts/subscription", push.subscription("ok"))).status).toBe(401);
    expect((await call(subscription, "/api/alerts/subscription", push.subscription("ok"), "nope")).status).toBe(401);
  });

  it("400 for a body that isn't a push subscription, or one elsewhere than a push service", async () => {
    const person = await anonymousPerson();
    const elsewhere = { ...push.subscription("ok"), endpoint: "https://example.com/x" };
    expect((await call(subscription, "/api/alerts/subscription", elsewhere, person.token)).status).toBe(400);
    expect((await call(subscription, "/api/alerts/subscription", "{not json", person.token)).status).toBe(400);
  });
});

describe("POST /api/alerts/break-end and /api/alerts/cancel", () => {
  it("schedules the Alert, then cancels it: 200s", async () => {
    const person = await anonymousPerson();
    await call(subscription, "/api/alerts/subscription", push.subscription("ok"), person.token);
    const body = breakEndBody();

    const scheduled = await call(breakEnd, "/api/alerts/break-end", body, person.token);
    expect(scheduled.status).toBe(200);
    const { alertId } = (await scheduled.json()) as { alertId: string };
    const cancelled = await call(cancel, "/api/alerts/cancel", { sessionId: body.sessionId }, person.token);
    expect(cancelled.status).toBe(200);

    const { data } = await asAdmin().from("alerts").select("status").eq("id", alertId).single();
    expect(data!.status).toBe("cancelled");
  });

  it("429 once a person has scheduled SCHEDULES_PER_HOUR in the last hour", async () => {
    const person = await anonymousPerson();
    await call(subscription, "/api/alerts/subscription", push.subscription("ok"), person.token);
    const earlier = Array.from({ length: SCHEDULES_PER_HOUR }, () => ({
      user_id: person.id,
      kind: "breakEnd",
      session_id: randomUUID(),
      target_at: new Date(Date.now() + 60_000).toISOString(),
      status: "cancelled",
    }));
    expect((await asAdmin().from("alerts").insert(earlier)).error).toBeNull();
    expect((await call(breakEnd, "/api/alerts/break-end", breakEndBody(), person.token)).status).toBe(429);
  });

  it("409 when the person has no live subscription", async () => {
    const person = await anonymousPerson();
    expect((await call(breakEnd, "/api/alerts/break-end", breakEndBody(), person.token)).status).toBe(409);
  });

  it("400 for a Break end in the past, a bad Session id or a bad clock time; 401 without a token", async () => {
    const person = await anonymousPerson();
    const past = { ...breakEndBody(), at: new Date(Date.now() - 1000).toISOString() };
    for (const body of [past, { ...breakEndBody(), sessionId: "x" }, { ...breakEndBody(), endsAt: "<b>" }]) {
      expect((await call(breakEnd, "/api/alerts/break-end", body, person.token)).status).toBe(400);
    }
    expect((await call(cancel, "/api/alerts/cancel", { sessionId: "x" }, person.token)).status).toBe(400);
    expect((await call(breakEnd, "/api/alerts/break-end", breakEndBody())).status).toBe(401);
    expect((await call(cancel, "/api/alerts/cancel", { sessionId: randomUUID() })).status).toBe(401);
  });

  it("two requests for different Breaks at once leave one scheduled Alert", async () => {
    const person = await anonymousPerson();
    await call(subscription, "/api/alerts/subscription", push.subscription("ok"), person.token);
    const responses = await Promise.all(
      [breakEndBody(), breakEndBody()].map((body) => call(breakEnd, "/api/alerts/break-end", body, person.token)),
    );
    // One replaces the other; one replaced while its run started answers 503,
    // and its device asks again.
    const statuses = responses.map(({ status }) => status);
    expect(statuses).toContain(200);
    for (const status of statuses) expect([200, 503]).toContain(status);
    const { data } = await asAdmin().from("alerts").select("id").eq("user_id", person.id).eq("status", "scheduled");
    expect(data).toHaveLength(1);
  });
});

describe("POST /api/alerts/check-in and /api/alerts/cancel", () => {
  const checkInBody = (sessionId = randomUUID()) => ({
    sessionId,
    at: new Date(Date.now() + 120 * 60_000).toISOString(),
    mark: 120,
    since: "09:14",
  });

  it("schedules the Check-in, then cancels it by kind: 200s", async () => {
    const person = await anonymousPerson();
    await call(subscription, "/api/alerts/subscription", push.subscription("ok"), person.token);
    const body = checkInBody();

    const scheduled = await call(checkIn, "/api/alerts/check-in", body, person.token);
    expect(scheduled.status).toBe(200);
    const { alertId } = (await scheduled.json()) as { alertId: string };
    // A cancel without a kind is the Break end's: the Check-in stays.
    expect((await call(cancel, "/api/alerts/cancel", { sessionId: body.sessionId }, person.token)).status).toBe(200);
    const kept = await asAdmin().from("alerts").select("kind, status").eq("id", alertId).single();
    expect(kept.data).toEqual({ kind: "checkIn", status: "scheduled" });

    const cancelled = await call(cancel, "/api/alerts/cancel", { kind: "checkIn", sessionId: body.sessionId, alertId }, person.token);
    expect(cancelled.status).toBe(200);
    const { data } = await asAdmin().from("alerts").select("status").eq("id", alertId).single();
    expect(data!.status).toBe("cancelled");
  });

  it("400 for a Check-in past or too far off, a mark not offered or a bad clock time; 401 without a token", async () => {
    const person = await anonymousPerson();
    await call(subscription, "/api/alerts/subscription", push.subscription("ok"), person.token);
    const past = { ...checkInBody(), at: new Date(Date.now() - 60_000).toISOString() };
    const far = { ...checkInBody(), at: new Date(Date.now() + 4 * 3_600_000).toISOString() };
    for (const body of [past, far, { ...checkInBody(), mark: 45 }, { ...checkInBody(), since: "soon" }]) {
      expect((await call(checkIn, "/api/alerts/check-in", body, person.token)).status).toBe(400);
    }
    expect((await call(cancel, "/api/alerts/cancel", { kind: "test", sessionId: randomUUID() }, person.token)).status).toBe(400);
    expect((await call(checkIn, "/api/alerts/check-in", checkInBody())).status).toBe(401);
  });

  it("409 when the person has no live subscription", async () => {
    const person = await anonymousPerson();
    expect((await call(checkIn, "/api/alerts/check-in", checkInBody(), person.token)).status).toBe(409);
  });
});
