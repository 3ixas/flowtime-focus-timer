// Row-level security on the Alert tables, against the local Supabase: no one
// reads another identity's rows, and a person can't write Alerts or
// subscriptions at all: only the server's routes do, after their checks.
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
  const scheduled = await asAdmin().from("alerts").insert({ ...alert(), user_id: a.id }).select("id").single();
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
    const { endpoint, p256dh, auth } = subscription();
    const claimed = await db.rpc("register_subscription", { person: a.id, push_endpoint: endpoint, push_p256dh: p256dh, push_auth: auth });
    expect(claimed.error?.code).toBe("42501");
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
  it("another identity can't read them", async () => {
    const { data, error } = await asPersonClient(b.token).from("alerts").select("id");
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  it("a person can read their own", async () => {
    const { data } = await asPersonClient(a.token).from("alerts").select("id");
    expect(data).toEqual([{ id: aAlert }]);
  });

  it("a person can't write one directly, not even their own: only the routes do, within the limit", async () => {
    const db = asPersonClient(a.token);
    for (const write of [
      db.from("alerts").insert(alert()),
      asPersonClient(b.token).from("alerts").insert({ ...alert(), user_id: a.id }),
      db.from("alerts").update({ status: "cancelled" }).eq("id", aAlert),
      db.from("alerts").update({ status: "sent", sent_at: new Date().toISOString() }).eq("id", aAlert),
      db.from("alerts").update({ run_id: "wrun_someone_else" }).eq("id", aAlert),
      db.from("alerts").delete().eq("id", aAlert),
    ]) {
      expect((await write).error?.code).toBe("42501");
    }
    const { data } = await asAdmin().from("alerts").select("status, run_id").eq("id", aAlert).single();
    expect(data).toEqual({ status: "scheduled", run_id: null });
  });

  it("the database holds one scheduled Alert of a kind per person", async () => {
    const { error } = await asAdmin().from("alerts").insert({ ...alert(), user_id: a.id });
    expect(error?.code).toBe("23505");
  });
});
