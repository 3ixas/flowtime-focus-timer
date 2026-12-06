// Row-level security on the Alert tables, against the local Supabase: no one
// reads or writes another identity's rows; a person can only schedule or
// cancel their own Alerts, never record a send or a run; and subscriptions are
// written only by the server's route.
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { anonymousPerson, asAdmin, asPersonClient, localSupabase } from "./local-supabase";

type Person = Awaited<ReturnType<typeof anonymousPerson>>;

const subscription = () => ({
  endpoint: `https://web.push.apple.com/${randomUUID()}`,
  p256dh: "B".repeat(87),
  auth: "a".repeat(22),
});

const alert = () => ({
  kind: "breakEnd",
  session_id: randomUUID(),
  target_at: new Date(Date.now() + 600_000).toISOString(),
});

let a: Person;
let b: Person;
let aSubscription: string;
let aAlert: string;

beforeAll(async () => {
  localSupabase();
  [a, b] = await Promise.all([anonymousPerson(), anonymousPerson()]);
  // As the subscription route writes it.
  const added = await asAdmin().from("push_subscriptions").insert({ ...subscription(), user_id: a.id }).select("id").single();
  expect(added.error).toBeNull();
  aSubscription = added.data!.id;
  const scheduled = await asPersonClient(a.token).from("alerts").insert(alert()).select("id").single();
  expect(scheduled.error).toBeNull();
  aAlert = scheduled.data!.id;
});

describe("push_subscriptions", () => {
  it("another identity can't read them", async () => {
    const { data, error } = await asPersonClient(b.token).from("push_subscriptions").select("id");
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  it("another identity can't change or remove them", async () => {
    const db = asPersonClient(b.token);
    const changed = await db.from("push_subscriptions").update({ endpoint: "https://evil.test/x" }).eq("id", aSubscription).select();
    expect(changed.data ?? []).toEqual([]);
    const removed = await db.from("push_subscriptions").delete().eq("id", aSubscription).select();
    expect(removed.data).toEqual([]);
    const { data } = await asAdmin().from("push_subscriptions").select("endpoint").eq("id", aSubscription).single();
    expect(data!.endpoint).not.toBe("https://evil.test/x");
  });

  it("a person can't write one directly, not even their own: only the route does", async () => {
    const db = asPersonClient(a.token);
    const own = await db.from("push_subscriptions").insert(subscription());
    expect(own.error?.code).toBe("42501");
    const forOther = await asPersonClient(b.token).from("push_subscriptions").insert({ ...subscription(), user_id: a.id });
    expect(forOther.error?.code).toBe("42501");
    const changed = await db.from("push_subscriptions").update({ endpoint: "https://evil.test/x" }).eq("id", aSubscription);
    expect(changed.error?.code).toBe("42501");
  });

  it("a person can remove their own", async () => {
    const extra = await asAdmin().from("push_subscriptions").insert({ ...subscription(), user_id: b.id }).select("id").single();
    const removed = await asPersonClient(b.token).from("push_subscriptions").delete().eq("id", extra.data!.id).select("id");
    expect(removed.data).toEqual([{ id: extra.data!.id }]);
  });

  it("without an identity, nothing is readable or writable", async () => {
    const { url, publishableKey } = localSupabase();
    const headers = { apikey: publishableKey, "Content-Type": "application/json" };
    const read = await fetch(`${url}/rest/v1/push_subscriptions?select=id`, { headers });
    expect(read.status).toBe(401);
    const write = await fetch(`${url}/rest/v1/alerts`, { method: "POST", headers, body: JSON.stringify(alert()) });
    expect(write.status).toBe(401);
  });
});

describe("alerts", () => {
  it("another identity can't read, cancel or remove them", async () => {
    const db = asPersonClient(b.token);
    expect((await db.from("alerts").select("id")).data).toEqual([]);
    const cancelled = await db.from("alerts").update({ status: "cancelled" }).eq("id", aAlert).select();
    expect(cancelled.data).toEqual([]);
    const removed = await db.from("alerts").delete().eq("id", aAlert).select();
    expect(removed.data ?? []).toEqual([]);
    const { data } = await asAdmin().from("alerts").select("status").eq("id", aAlert).single();
    expect(data!.status).toBe("scheduled");
  });

  it("no one can schedule one for another identity", async () => {
    const { error } = await asPersonClient(b.token).from("alerts").insert({ ...alert(), user_id: a.id });
    expect(error?.code).toBe("42501");
  });

  it("a person can't record a send, or schedule one already sent", async () => {
    const db = asPersonClient(a.token);
    const sent = await db.from("alerts").update({ status: "sent" }).eq("id", aAlert);
    expect(sent.error?.code).toBe("42501");
    const results = await db.from("alerts").update({ results: [] }).eq("id", aAlert);
    expect(results.error?.code).toBe("42501");
    const sentAt = await db.from("alerts").update({ sent_at: new Date().toISOString() }).eq("id", aAlert);
    expect(sentAt.error?.code).toBe("42501");
    const inserted = await db.from("alerts").insert({ ...alert(), status: "sent" });
    expect(inserted.error?.code).toBe("42501");
  });

  it("a person can't schedule a second Alert of a kind while one is scheduled", async () => {
    const { error } = await asPersonClient(a.token).from("alerts").insert(alert());
    expect(error?.code).toBe("23505");
  });

  it("a person can't set an Alert's run: the server cancels by it", async () => {
    const db = asPersonClient(a.token);
    const recorded = await db.from("alerts").update({ run_id: "wrun_someone_else" }).eq("id", aAlert);
    expect(recorded.error?.code).toBe("42501");
    const inserted = await db.from("alerts").insert({ ...alert(), run_id: "wrun_someone_else" });
    expect(inserted.error?.code).toBe("42501");
  });

  it("a person can cancel their own, and then not reopen it", async () => {
    const db = asPersonClient(a.token);
    // Its own kind: the database holds one scheduled Alert of each kind per person.
    const own = await db.from("alerts").insert({ ...alert(), kind: "test" }).select("id").single();
    const cancelled = await db.from("alerts").update({ status: "cancelled" }).eq("id", own.data!.id).select("status");
    expect(cancelled.data).toEqual([{ status: "cancelled" }]);
    const reopened = await db.from("alerts").update({ status: "scheduled" }).eq("id", own.data!.id).select();
    expect(reopened.data).toEqual([]);
  });
});
