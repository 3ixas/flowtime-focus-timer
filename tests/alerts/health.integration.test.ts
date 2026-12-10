// Alert health (#40) against a local Supabase and the fake push service: the
// test Alert and its limits, held on the server, and the launch check that
// finds a broken subscription and an Alert that didn't arrive.
import { randomUUID } from "node:crypto";
import { waitForSleep } from "@workflow/vitest";
import { getRun } from "workflow/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as health } from "@/app/api/alerts/health/route";
import { POST as subscription } from "@/app/api/alerts/subscription/route";
import { POST as test } from "@/app/api/alerts/test/route";
import { testPush } from "@/lib/alerts/push";
import { scheduleBreakEnd } from "@/server/alerts/schedule";
import { TEST_DELAY_MS, TESTS_PER_DAY } from "@/server/alerts/test-alert";
import { startFakePush, type PushKind } from "./fake-push";
import { anonymousPerson, asAdmin, localSupabase } from "./local-supabase";

const APP = "https://flowtime.test/";
const MIN = 60_000;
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
      body: JSON.stringify(body),
    }),
  );

/** A person with Alerts on: an anonymous identity holding these subscriptions, registered through the route. */
async function personWith(...kinds: PushKind[]) {
  const person = await anonymousPerson();
  const subscriptions = kinds.map((kind) => push.subscription(kind));
  for (const added of subscriptions) {
    expect((await call(subscription, "/api/alerts/subscription", added, person.token)).status).toBe(200);
  }
  return { ...person, subscriptions };
}

const testRows = async (personId: string) => {
  const { data, error } = await asAdmin()
    .from("alerts")
    .select("id, status, target_at, created_at, run_id")
    .eq("user_id", personId)
    .eq("kind", "test")
    .order("created_at");
  if (error) throw error;
  return data;
};

/** Test rows made earlier, straight in the table: `ago` ms before now each. */
async function earlierTests(personId: string, ...ago: number[]) {
  const { error } = await asAdmin()
    .from("alerts")
    .insert(
      ago.map((ms) => ({
        user_id: personId,
        kind: "test",
        session_id: randomUUID(),
        target_at: new Date(Date.now() - ms + TEST_DELAY_MS).toISOString(),
        created_at: new Date(Date.now() - ms).toISOString(),
        status: "sent",
      })),
    );
  if (error) throw error;
}

describe("POST /api/alerts/test", () => {
  it("sends a real Alert about 10 seconds later, to every live subscription", async () => {
    const person = await personWith("ok", "ok");
    const before = Date.now();
    const response = await call(test, "/api/alerts/test", {}, person.token);
    expect(response.status).toBe(200);
    const { at } = (await response.json()) as { at: string };
    expect(Date.parse(at) - before).toBeGreaterThanOrEqual(TEST_DELAY_MS - 1000);
    expect(Date.parse(at) - before).toBeLessThanOrEqual(TEST_DELAY_MS + 5000);

    const [row] = await testRows(person.id);
    expect(row).toMatchObject({ status: "scheduled", target_at: expect.any(String) });
    const run = getRun(row.run_id!);
    const sleepId = await waitForSleep(run);
    await run.wakeUp({ correlationIds: [sleepId] });
    expect(await run.returnValue).toBe("sent");
    for (const { endpoint } of person.subscriptions) {
      const sent = push.requests.filter((request) => endpoint.endsWith(request.path));
      expect(sent.map(({ message }) => message)).toEqual([testPush(APP)]);
    }
    expect((await testRows(person.id))[0].status).toBe("sent");
  });

  it("429 within a minute of the last test", async () => {
    const person = await personWith("ok");
    expect((await call(test, "/api/alerts/test", {}, person.token)).status).toBe(200);
    const again = await call(test, "/api/alerts/test", {}, person.token);
    expect(again.status).toBe(429);
    expect(await again.json()).toEqual({ error: "limited" });
    expect(await testRows(person.id)).toHaveLength(1);
  });

  it("two at once: one is scheduled, the other refused", async () => {
    const person = await personWith("ok");
    const answers = await Promise.all([1, 2].map(() => call(test, "/api/alerts/test", {}, person.token)));
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 429]);
    expect(await testRows(person.id)).toHaveLength(1);
  });

  it("a minute on, another is allowed", async () => {
    const person = await personWith("ok");
    await earlierTests(person.id, MIN + 1000);
    expect((await call(test, "/api/alerts/test", {}, person.token)).status).toBe(200);
  });

  it(`429 limitedToday after ${TESTS_PER_DAY} in a day; tests older than a day don't count`, async () => {
    const person = await personWith("ok");
    await earlierTests(person.id, ...Array.from({ length: TESTS_PER_DAY }, (_, i) => (i + 2) * MIN));
    const refused = await call(test, "/api/alerts/test", {}, person.token);
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ error: "limitedToday" });

    const other = await personWith("ok");
    await earlierTests(other.id, 25 * 60 * MIN, ...Array.from({ length: TESTS_PER_DAY - 1 }, (_, i) => (i + 2) * MIN));
    expect((await call(test, "/api/alerts/test", {}, other.token)).status).toBe(200);
  });

  /** A test row still 'scheduled', made `ago` ms before now. */
  async function scheduledTest(personId: string, ago: number) {
    const { data, error } = await asAdmin()
      .from("alerts")
      .insert({
        user_id: personId,
        kind: "test",
        session_id: randomUUID(),
        target_at: new Date(Date.now() - ago + TEST_DELAY_MS).toISOString(),
        created_at: new Date(Date.now() - ago).toISOString(),
      })
      .select("id")
      .single();
    if (error) throw error;
    return data;
  }

  it("a test stuck 'scheduled' past its run's life is cancelled, and doesn't hold the next", async () => {
    const person = await personWith("ok");
    const stuck = await scheduledTest(person.id, 6 * MIN);
    expect((await call(test, "/api/alerts/test", {}, person.token)).status).toBe(200);
    const rows = await testRows(person.id);
    expect(rows.find(({ id }) => id === stuck.id)!.status).toBe("cancelled");
    expect(rows.filter(({ status }) => status === "scheduled")).toHaveLength(1);
  });

  it("a test still retrying its send two minutes on is left alone, and the next waits", async () => {
    const person = await personWith("ok");
    const retrying = await scheduledTest(person.id, 2 * MIN);
    const refused = await call(test, "/api/alerts/test", {}, person.token);
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ error: "limited" });
    const rows = await testRows(person.id);
    expect(rows.find(({ id }) => id === retrying.id)!.status).toBe("scheduled");
  });

  it("leaves the person's Break-end Alert alone", async () => {
    const person = await personWith("ok");
    const scheduled = await scheduleBreakEnd(
      person.token,
      { sessionId: randomUUID(), at: new Date(Date.now() + 10 * MIN).toISOString(), endsAt: "14:32" },
      APP,
    );
    expect((await call(test, "/api/alerts/test", {}, person.token)).status).toBe(200);
    const { data } = await asAdmin().from("alerts").select("status").eq("id", (scheduled as { alertId: string }).alertId).single();
    expect(data!.status).toBe("scheduled");
  });

  it("409 without a live subscription; 401 without a token", async () => {
    const person = await anonymousPerson();
    expect((await call(test, "/api/alerts/test", {}, person.token)).status).toBe(409);
    expect((await call(test, "/api/alerts/test", {})).status).toBe(401);
    expect((await call(test, "/api/alerts/test", {}, "nope")).status).toBe(401);
  });
});

/** An Alert the person was sent, recorded as the workflow would record it. */
async function sent(personId: string, row: { kind?: string; status: string; results: { subscription: string; status: number }[]; sentAgo?: number }) {
  const { error } = await asAdmin()
    .from("alerts")
    .insert({
      user_id: personId,
      kind: row.kind ?? "breakEnd",
      session_id: randomUUID(),
      target_at: new Date(Date.now() - (row.sentAgo ?? 0) - 1000).toISOString(),
      sent_at: new Date(Date.now() - (row.sentAgo ?? 0)).toISOString(),
      status: row.status,
      results: row.results,
    });
  if (error) throw error;
}

const subscriptionId = async (personId: string, endpoint: string) => {
  const { data, error } = await asAdmin()
    .from("push_subscriptions")
    .select("id")
    .eq("user_id", personId)
    .eq("endpoint", endpoint)
    .single();
  if (error) throw error;
  return data.id as string;
};

describe("POST /api/alerts/health", () => {
  it("live, dead or missing: the device's subscription as the server holds it", async () => {
    const person = await personWith("ok");
    const [mine] = person.subscriptions;
    const check = async (endpoint: string) =>
      (await (await call(health, "/api/alerts/health", { endpoint }, person.token)).json()) as { subscription: string };

    expect(await check(mine.endpoint)).toEqual({ subscription: "live", failed: null });
    expect((await check(push.subscription("ok").endpoint)).subscription).toBe("missing");
    await asAdmin().from("push_subscriptions").update({ dead_at: new Date().toISOString() }).eq("user_id", person.id);
    expect((await check(mine.endpoint)).subscription).toBe("dead");
  });

  it("another person's endpoint is missing for this one", async () => {
    const owner = await personWith("ok");
    const other = await anonymousPerson();
    const response = await call(health, "/api/alerts/health", { endpoint: owner.subscriptions[0].endpoint }, other.token);
    expect(((await response.json()) as { subscription: string }).subscription).toBe("missing");
  });

  it("the newest Alert since `since` that didn't reach this device", async () => {
    const person = await personWith("ok", "ok");
    const [mine, other] = await Promise.all(person.subscriptions.map(({ endpoint }) => subscriptionId(person.id, endpoint)));
    const since = new Date(Date.now() - 10 * MIN).toISOString();
    // Before `since`: already looked at.
    await sent(person.id, { status: "failed", results: [], sentAgo: 20 * MIN });
    // Reached both.
    await sent(person.id, { status: "sent", results: [{ subscription: mine, status: 201 }, { subscription: other, status: 201 }], sentAgo: 5 * MIN });
    const check = async () =>
      (await (await call(health, "/api/alerts/health", { endpoint: person.subscriptions[0].endpoint, since }, person.token)).json()) as {
        failed: { kind: string; at: string; sentAt: string } | null;
      };
    expect((await check()).failed).toBeNull();

    // Reached the other device, but this one's push service refused it (410).
    await sent(person.id, { kind: "checkIn", status: "sent", results: [{ subscription: mine, status: 410 }, { subscription: other, status: 201 }], sentAgo: 3 * MIN });
    expect((await check()).failed).toMatchObject({ kind: "checkIn" });

    // No push service took the newest.
    await sent(person.id, { status: "failed", results: [{ subscription: mine, status: 503 }], sentAgo: MIN });
    const { failed } = await check();
    expect(failed).toMatchObject({ kind: "breakEnd" });
    expect(Date.now() - Date.parse(failed!.sentAt)).toBeLessThan(2 * MIN);
  });

  it("without `since`, sends aren't looked at; 400 for an endpoint elsewhere or a bad time; 401 without a token", async () => {
    const person = await personWith("ok");
    await sent(person.id, { status: "failed", results: [] });
    const endpoint = person.subscriptions[0].endpoint;
    const quiet = await call(health, "/api/alerts/health", { endpoint }, person.token);
    expect(await quiet.json()).toEqual({ subscription: "live", failed: null });
    expect((await call(health, "/api/alerts/health", { endpoint: "https://example.com/x" }, person.token)).status).toBe(400);
    expect((await call(health, "/api/alerts/health", { endpoint, since: "yesterday" }, person.token)).status).toBe(400);
    expect((await call(health, "/api/alerts/health", { endpoint })).status).toBe(401);
  });
});
