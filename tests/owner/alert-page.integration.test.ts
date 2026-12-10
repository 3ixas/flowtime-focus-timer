// The owner Alert page's route (#47) against the local Supabase: only the
// owner's signed-in account reads it; every other caller gets not found. It
// lists every person's Alerts, delivery fields only.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET } from "@/app/api/owner/alerts/route";
import { alertLog } from "@/server/alert-log";
import type { AlertLog } from "@/lib/alert-log";
import { anonymousPerson, asAdmin, localSupabase } from "../alerts/local-supabase";
import { setOwner, signIn } from "../account/local-auth";

const DAY_MS = 24 * 60 * 60 * 1000;

const ask = (token?: string, days?: string) =>
  GET(
    new Request(`https://flowtime.test/api/owner/alerts${days === undefined ? "" : `?days=${days}`}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    }),
  );

let owner: { email: string; token: string; id: string };
let visitor: { token: string; id: string };
const inserted: string[] = [];
const now = Date.now();
/** Distinct times, so this file's rows are found among any others the database holds. */
const times = {
  sent: new Date(now - 2 * 60 * 60 * 1000 + 17).toISOString(),
  failed: new Date(now - 3 * 60 * 60 * 1000 + 23).toISOString(),
  older: new Date(now - 3 * DAY_MS + 31).toISOString(),
};

beforeAll(async () => {
  localSupabase();
  const email = `owner-${randomUUID().slice(0, 8)}@example.test`;
  await setOwner(email);
  owner = { email, ...(await signIn(email)) };
  visitor = await anonymousPerson();
  const rows = [
    {
      user_id: owner.id,
      kind: "breakEnd",
      target_at: times.sent,
      status: "sent",
      sent_at: new Date(Date.parse(times.sent) + 1500).toISOString(),
      results: [{ subscription: randomUUID(), status: 201 }],
    },
    {
      user_id: visitor.id,
      kind: "checkIn",
      target_at: times.failed,
      status: "failed",
      sent_at: new Date(Date.parse(times.failed) + 900).toISOString(),
      results: [{ subscription: randomUUID(), status: 410 }],
    },
    { user_id: visitor.id, kind: "breakEnd", target_at: times.older, status: "cancelled" },
  ].map((fields) => ({ id: randomUUID(), session_id: randomUUID(), ...fields }));
  const { error } = await asAdmin().from("alerts").insert(rows);
  expect(error).toBeNull();
  inserted.push(...rows.map((row) => row.id));
});

afterAll(async () => {
  if (inserted.length) await asAdmin().from("alerts").delete().in("id", inserted);
});

describe("the owner Alert route", () => {
  it("answers the owner with every person's Alerts in the period, newest first", async () => {
    const response = await ask(owner.token);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const log = (await response.json()) as AlertLog;
    expect(log.days).toBe(7);
    const mine = log.alerts.filter((alert) => Object.values(times).includes(alert.scheduledAt));
    expect(mine).toEqual([
      { kind: "breakEnd", scheduledAt: times.sent, sentAt: expect.any(String), latenessMs: 1500, result: "sent", statuses: [] },
      { kind: "checkIn", scheduledAt: times.failed, sentAt: expect.any(String), latenessMs: 900, result: "failed", statuses: [410] },
      { kind: "breakEnd", scheduledAt: times.older, sentAt: null, latenessMs: null, result: "cancelled", statuses: [] },
    ]);
    const order = log.alerts.map((alert) => Date.parse(alert.scheduledAt));
    expect(order).toEqual([...order].sort((a, b) => b - a));
    expect(log.count).toBeGreaterThanOrEqual(3);
    expect(log.counts.sent).toBeGreaterThanOrEqual(1);
    expect(log.p95Ms).not.toBeNull();
  });

  it("holds no person, Session, subscription or Alert id", async () => {
    const text = await (await ask(owner.token)).text();
    for (const id of [owner.id, visitor.id, ...inserted]) expect(text).not.toContain(id);
    expect(text).not.toMatch(/user_id|session_id|subscription|"id"/);
  });

  it("keeps to the chosen period", async () => {
    const log = (await (await ask(owner.token, "1")).json()) as AlertLog;
    expect(log.days).toBe(1);
    const scheduled = log.alerts.map((alert) => alert.scheduledAt);
    expect(scheduled).toContain(times.sent);
    expect(scheduled).not.toContain(times.older);
    expect(log.alerts.every((alert) => Date.parse(alert.scheduledAt) >= Date.now() - DAY_MS - 60_000)).toBe(true);
  });

  it("refuses a period it doesn't offer", async () => {
    expect((await ask(owner.token, "365")).status).toBe(400);
  });

  it("is not found for anyone else", async () => {
    for (const token of [undefined, "not-a-token", visitor.token]) {
      const response = await ask(token);
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: "notFound" });
    }
  });

  it("is not found for an account that is no longer the owner's, and for no owner at all", async () => {
    try {
      await setOwner(`someone-${randomUUID().slice(0, 8)}@example.test`);
      expect((await ask(owner.token)).status).toBe(404);
      await setOwner(null);
      expect((await ask(owner.token)).status).toBe(404);
    } finally {
      await setOwner(owner.email);
    }
    expect((await ask(owner.token)).status).toBe(200);
  });

  it("reads page by page without counting a row twice, ties at one time included, and says when it stopped short", async () => {
    // Four more Alerts due at one time, so pages of 2 split a tie on the time.
    const tied = new Date(Date.now() - 60 * 60 * 1000 + 41).toISOString();
    const rows = Array.from({ length: 4 }, () => ({
      id: randomUUID(),
      user_id: visitor.id,
      session_id: randomUUID(),
      kind: "breakEnd",
      target_at: tied,
      status: "cancelled",
    }));
    const { error } = await asAdmin().from("alerts").insert(rows);
    expect(error).toBeNull();
    inserted.push(...rows.map((row) => row.id));

    const whole = await alertLog(asAdmin(), 7);
    const paged = await alertLog(asAdmin(), 7, { page: 2 });
    expect(whole.complete).toBe(true);
    expect(paged).toEqual(whole);
    expect(paged.alerts.filter((alert) => alert.scheduledAt === tied)).toHaveLength(4);

    const short = await alertLog(asAdmin(), 7, { page: 2, most: 4 });
    expect(short.complete).toBe(false);
    expect(short.count).toBe(4);
    expect(short.alerts).toEqual(whole.alerts.slice(0, 4));
    // A cap that isn't a multiple of the page, and a period holding exactly the cap.
    // (A short last page past the cap, and a cap met by full pages, each once read wrong.)
    const uneven = await alertLog(asAdmin(), 7, { page: 4, most: 5 });
    expect(uneven).toMatchObject({ complete: false, count: 5 });
    expect(await alertLog(asAdmin(), 7, { page: 1, most: whole.count })).toEqual(whole);
  });
});
