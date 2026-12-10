// Alert limits and the monthly ceiling (#48) against the local Supabase and
// the fake push endpoint: one pending Alert of each kind per person, the
// hourly limits held atomically, the month's ceiling pausing everyone's
// Alerts but the owner's, and the daily clean-up of unused anonymous identities.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as breakEnd } from "@/app/api/alerts/break-end/route";
import { POST as cancel } from "@/app/api/alerts/cancel/route";
import { POST as checkIn } from "@/app/api/alerts/check-in/route";
import { POST as subscription } from "@/app/api/alerts/subscription/route";
import { POST as test } from "@/app/api/alerts/test/route";
import { GET as cleanup } from "@/app/api/cleanup/route";
import { MONTHLY_CEILING, SCHEDULES_PER_HOUR } from "@/server/alerts/schedule";
import { UNUSED_DAYS } from "@/server/cleanup";
import { setOwner, signIn } from "../account/local-auth";
import { startFakePush } from "./fake-push";
import { anonymousPerson, asAdmin, localSupabase } from "./local-supabase";

let push: Awaited<ReturnType<typeof startFakePush>>;
/** This month's key, as the database counts it: the month's first day, UTC. */
const month = `${new Date().toISOString().slice(0, 7)}-01`;
/** The month the next one starts: the date a paused Alert waits for. */
const nextMonth = (() => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
})();
let monthWas: number | null = null;
/** Everyone this file made: their rows go afterwards, so later files' Alert lists aren't crowded out. */
const people: string[] = [];

beforeAll(async () => {
  localSupabase();
  push = await startFakePush();
  const { data } = await asAdmin().from("alert_months").select("alerts").eq("month", month).maybeSingle();
  monthWas = data?.alerts ?? null;
});

afterAll(async () => {
  await push?.close();
  // The month's count goes back to what the other files left.
  const db = asAdmin();
  if (monthWas === null) await db.from("alert_months").delete().eq("month", month);
  else await db.from("alert_months").update({ alerts: monthWas }).eq("month", month);
  await setOwner(null);
  if (people.length) await db.from("alerts").delete().in("user_id", people);
});

const call = (route: (request: Request) => Promise<Response>, path: string, body: unknown, token?: string) =>
  route(
    new Request(`https://flowtime.test${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    }),
  );

const breakEndBody = (sessionId = randomUUID()) => ({
  alertId: randomUUID(),
  sessionId,
  at: new Date(Date.now() + 10 * 60_000).toISOString(),
  endsAt: "14:32",
});

const checkInBody = (sessionId = randomUUID()) => ({
  alertId: randomUUID(),
  sessionId,
  at: new Date(Date.now() + 60 * 60_000).toISOString(),
  mark: 60,
  since: "09:14",
});

/** The person with a live subscription of their own: `path` is where their pushes arrive. */
async function subscribed<P extends { token: string; id: string }>(person: P): Promise<P & { path: string }> {
  people.push(person.id);
  const device = push.subscription("ok");
  expect((await call(subscription, "/api/alerts/subscription", device, person.token)).status).toBe(200);
  return { ...person, path: new URL(device.endpoint).pathname };
}

async function scheduled(personId: string) {
  const { data } = await asAdmin().from("alerts").select("kind").eq("user_id", personId).eq("status", "scheduled");
  return (data ?? []).map(({ kind }) => kind).sort();
}

async function setMonth(alerts: number) {
  const { error } = await asAdmin().from("alert_months").upsert({ month, alerts });
  expect(error).toBeNull();
}

async function monthCount() {
  const { data } = await asAdmin().from("alert_months").select("alerts").eq("month", month).single();
  return data!.alerts;
}

/** Rows made `ago` ms before now: Alerts that started runs, or cancel records. */
async function earlierRows(personId: string, count: number, { record = false, ago = 60_000 } = {}) {
  const { error } = await asAdmin()
    .from("alerts")
    .insert(
      Array.from({ length: count }, () => ({
        user_id: personId,
        kind: "breakEnd",
        session_id: randomUUID(),
        target_at: new Date().toISOString(),
        created_at: new Date(Date.now() - ago).toISOString(),
        status: "cancelled",
        record,
      })),
    );
  expect(error).toBeNull();
}

describe("one pending Alert of each kind per person", () => {
  it("a Break-end Alert and a Check-in stand together; a second of a kind replaces the first", async () => {
    const person = await subscribed(await anonymousPerson());
    expect((await call(breakEnd, "/api/alerts/break-end", breakEndBody(), person.token)).status).toBe(200);
    expect((await call(checkIn, "/api/alerts/check-in", checkInBody(), person.token)).status).toBe(200);
    expect(await scheduled(person.id)).toEqual(["breakEnd", "checkIn"]);

    expect((await call(breakEnd, "/api/alerts/break-end", breakEndBody(), person.token)).status).toBe(200);
    expect((await call(checkIn, "/api/alerts/check-in", checkInBody(), person.token)).status).toBe(200);
    expect(await scheduled(person.id)).toEqual(["breakEnd", "checkIn"]);
  });

  it("the database refuses a second scheduled Alert of a kind, however it is written", async () => {
    const person = await subscribed(await anonymousPerson());
    const db = asAdmin();
    const claim = () =>
      db.rpc("claim_alert", {
        person: person.id,
        alert_kind: "breakEnd",
        session: randomUUID(),
        target: new Date(Date.now() + 60_000).toISOString(),
      });
    expect((await claim()).error).toBeNull();
    expect((await claim()).error?.code).toBe("23505");
    expect(await scheduled(person.id)).toEqual(["breakEnd"]);
  });
});

describe("the hourly limits", () => {
  it("schedules at once at the last slot: exactly one is saved", async () => {
    const person = await subscribed(await anonymousPerson());
    await earlierRows(person.id, SCHEDULES_PER_HOUR - 1);
    const db = asAdmin();
    // One of each kind, so the one-pending rule can't be what refuses them.
    const answers = await Promise.all(
      (["breakEnd", "checkIn", "test"] as const).map((kind) =>
        db.rpc("claim_alert", {
          person: person.id,
          alert_kind: kind,
          session: randomUUID(),
          target: new Date(Date.now() + 60_000).toISOString(),
        }),
      ),
    );
    for (const { error } of answers) expect(error).toBeNull();
    expect(answers.filter(({ data }) => data?.id)).toHaveLength(1);
    expect(answers.filter(({ data }) => data?.refused === "limited")).toHaveLength(2);
    expect(await scheduled(person.id)).toHaveLength(1);
  });

  it("concurrent cancel records at the last slot: exactly one is saved", async () => {
    const person = await subscribed(await anonymousPerson());
    await earlierRows(person.id, SCHEDULES_PER_HOUR - 1, { record: true });
    const answers = await Promise.all(
      Array.from({ length: 8 }, () =>
        call(cancel, "/api/alerts/cancel", { sessionId: randomUUID(), alertId: randomUUID() }, person.token),
      ),
    );
    const statuses = answers.map(({ status }) => status).sort();
    expect(statuses.filter((status) => status === 200)).toHaveLength(1);
    expect(statuses.filter((status) => status === 429)).toHaveLength(7);
  });

  it("cancel records and schedules each have their own hour: neither takes the other's place", async () => {
    const full = await subscribed(await anonymousPerson());
    await earlierRows(full.id, SCHEDULES_PER_HOUR);
    // Schedules spent: a cancel still records its id...
    expect((await call(cancel, "/api/alerts/cancel", { sessionId: randomUUID(), alertId: randomUUID() }, full.token)).status).toBe(200);
    // ...and the schedule is refused.
    const refused = await call(breakEnd, "/api/alerts/break-end", breakEndBody(), full.token);
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ error: "limited" });

    const recorded = await subscribed(await anonymousPerson());
    await earlierRows(recorded.id, SCHEDULES_PER_HOUR, { record: true });
    // Records spent: a schedule still goes...
    expect((await call(breakEnd, "/api/alerts/break-end", breakEndBody(), recorded.token)).status).toBe(200);
    // ...and a cancel that must record is refused.
    expect((await call(cancel, "/api/alerts/cancel", { sessionId: randomUUID(), alertId: randomUUID() }, recorded.token)).status).toBe(429);
  });

  it("rows older than an hour don't count", async () => {
    const person = await subscribed(await anonymousPerson());
    await earlierRows(person.id, SCHEDULES_PER_HOUR, { ago: 61 * 60_000 });
    expect((await call(breakEnd, "/api/alerts/break-end", breakEndBody(), person.token)).status).toBe(200);
  });
});

describe("the monthly ceiling", () => {
  let owner: { token: string; id: string; path: string };

  beforeAll(async () => {
    const email = `owner-${randomUUID().slice(0, 8)}@example.test`;
    await setOwner(email);
    owner = await subscribed(await signIn(email));
  });

  it("counts each scheduled Alert once, the owner's too; cancel records don't count", async () => {
    await setMonth(100);
    const person = await subscribed(await anonymousPerson());
    expect((await call(breakEnd, "/api/alerts/break-end", breakEndBody(), person.token)).status).toBe(200);
    expect(await monthCount()).toBe(101);
    expect((await call(checkIn, "/api/alerts/check-in", checkInBody(), owner.token)).status).toBe(200);
    expect(await monthCount()).toBe(102);
    expect((await call(cancel, "/api/alerts/cancel", { sessionId: randomUUID(), alertId: randomUUID() }, person.token)).status).toBe(200);
    expect(await monthCount()).toBe(102);
  });

  it("past it, other people's Alerts pause until the next month: 429 paused with the date", async () => {
    await setMonth(MONTHLY_CEILING);
    const person = await subscribed(await anonymousPerson());
    for (const [route, path, body] of [
      [breakEnd, "/api/alerts/break-end", breakEndBody()],
      [checkIn, "/api/alerts/check-in", checkInBody()],
      [test, "/api/alerts/test", {}],
    ] as const) {
      const refused = await call(route, path, body, person.token);
      expect(refused.status).toBe(429);
      expect(await refused.json()).toEqual({ error: "paused", until: nextMonth });
    }
    expect(await scheduled(person.id)).toEqual([]);
    expect(await monthCount()).toBe(MONTHLY_CEILING);
    // A cancel still goes through: it starts no run.
    expect((await call(cancel, "/api/alerts/cancel", { sessionId: randomUUID(), alertId: randomUUID() }, person.token)).status).toBe(200);
  });

  it("the owner is exempt: their Alerts are scheduled and sent past it", async () => {
    await setMonth(MONTHLY_CEILING + 3);
    const sessionId = randomUUID();
    const scheduledAlert = await call(breakEnd, "/api/alerts/break-end", breakEndBody(sessionId), owner.token);
    expect(scheduledAlert.status).toBe(200);
    expect((await call(test, "/api/alerts/test", {}, owner.token)).status).toBe(200);
    expect(await monthCount()).toBe(MONTHLY_CEILING + 5);
    // The test Alert reaches the owner's own device through the fake push service.
    await expect.poll(() => push.requests.filter(({ path }) => path === owner.path).length, { timeout: 30_000 }).toBe(1);
    const { data } = await asAdmin().from("alerts").select("status").eq("user_id", owner.id).eq("session_id", sessionId).single();
    expect(data!.status).toBe("scheduled");
    expect((await call(cancel, "/api/alerts/cancel", { sessionId }, owner.token)).status).toBe(200);
  });

  it("an owner no longer named, or not yet confirmed, isn't exempt", async () => {
    await setMonth(MONTHLY_CEILING);
    await setOwner(`someone-${randomUUID().slice(0, 8)}@example.test`);
    const refused = await call(breakEnd, "/api/alerts/break-end", breakEndBody(), owner.token);
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ error: "paused", until: nextMonth });
  });
});

describe("the daily clean-up", () => {
  const secret = "test-cron-secret";
  const ask = (authorization?: string) =>
    cleanup(new Request("https://flowtime.test/api/cleanup", { headers: authorization ? { authorization } : {} }));

  /**
   * An anonymous identity last used `days` ago, with an Alert of then; but
   * for one sign of use kept recent: a token refresh, or an Alert.
   */
  async function usedDaysAgo(days: number, { recent }: { recent?: "refresh" | "alert" } = {}) {
    const person = await subscribed(await anonymousPerson());
    const then = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
    const db = asAdmin();
    expect((await db.from("alerts").insert({ user_id: person.id, kind: "breakEnd", session_id: randomUUID(), target_at: then, created_at: then, status: "sent" })).error).toBeNull();
    // As Supabase Auth would have it had the identity been made then and not
    // used since: its own tables, written past the API.
    psql(`
      update auth.users set created_at = '${then}', updated_at = '${then}', last_sign_in_at = '${then}' where id = '${person.id}';
      update auth.sessions set created_at = '${then}', updated_at = '${then}', refreshed_at = '${then}'::timestamptz at time zone 'utc' where user_id = '${person.id}';
      update public.push_subscriptions set created_at = '${then}' where user_id = '${person.id}';`);
    if (recent === "refresh") psql(`update auth.sessions set refreshed_at = now() at time zone 'utc' where user_id = '${person.id}';`);
    if (recent === "alert") {
      const now = new Date().toISOString();
      expect((await db.from("alerts").insert({ user_id: person.id, kind: "test", session_id: randomUUID(), target_at: now, status: "sent" })).error).toBeNull();
    }
    return person;
  }

  it("the delete checks again itself: an identity used within the 30 days stays", async () => {
    const back = await subscribed(await anonymousPerson());
    const db = asAdmin();
    const { data, error } = await db.rpc("delete_unused_identity", { person: back.id, days: UNUSED_DAYS });
    expect(error).toBeNull();
    expect(data).toEqual({ deleted: false });
    expect((await db.auth.admin.getUserById(back.id)).data.user?.id).toBe(back.id);
  });

  it("is not found without Vercel Cron's secret", async () => {
    process.env.CRON_SECRET = secret;
    expect((await ask()).status).toBe(404);
    expect((await ask("Bearer nope")).status).toBe(404);
    delete process.env.CRON_SECRET;
    // No secret set: nobody gets in, not even with an empty one.
    expect((await ask("Bearer ")).status).toBe(404);
    expect((await ask(`Bearer ${secret}`)).status).toBe(404);
  });

  it(`deletes anonymous identities unused for ${UNUSED_DAYS} days, with their rows; keeps the rest`, async () => {
    const stale = await usedDaysAgo(UNUSED_DAYS + 1);
    const recent = await usedDaysAgo(UNUSED_DAYS - 1);
    // Old in every other way, each kept by one recent use.
    const refreshed = await usedDaysAgo(UNUSED_DAYS + 1, { recent: "refresh" });
    const alerted = await usedDaysAgo(UNUSED_DAYS + 1, { recent: "alert" });
    const fresh = await subscribed(await anonymousPerson());
    process.env.CRON_SECRET = secret;
    try {
      const response = await ask(`Bearer ${secret}`);
      expect(response.status).toBe(200);
      expect(((await response.json()) as { deleted: number }).deleted).toBeGreaterThanOrEqual(1);
    } finally {
      delete process.env.CRON_SECRET;
    }
    const db = asAdmin();
    expect((await db.auth.admin.getUserById(stale.id)).data.user).toBeNull();
    expect((await db.from("push_subscriptions").select("id").eq("user_id", stale.id)).data).toEqual([]);
    expect((await db.from("alerts").select("id").eq("user_id", stale.id)).data).toEqual([]);
    for (const kept of [recent, refreshed, alerted, fresh]) expect((await db.auth.admin.getUserById(kept.id)).data.user?.id).toBe(kept.id);
  });
});

/** SQL as the database's owner, in the local Supabase's container. */
function psql(sql: string) {
  const container = process.env.SUPABASE_DB_CONTAINER ?? "supabase_db_flowtime";
  execFileSync("docker", ["exec", "-i", container, "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-q", "-c", sql]);
}
