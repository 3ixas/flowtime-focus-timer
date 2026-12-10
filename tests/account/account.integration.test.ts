// Accounts (#42) against the local Supabase: the email code, the sign-up
// limit held by the server, the owner setting, converting a device's
// anonymous identity to the account, and row-level security on the account
// tables.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as join } from "@/app/api/account/join/route";
import { POST as breakEnd } from "@/app/api/alerts/break-end/route";
import { DELETE as unsubscribe, POST as subscription } from "@/app/api/alerts/subscription/route";
import { startFakePush } from "../alerts/fake-push";
import { anonymousPerson, asAdmin, asPersonClient, localSupabase } from "../alerts/local-supabase";
import { auth, codeFor, mailTo, sendCode, setOwner, signIn } from "./local-auth";

const OWNER = `owner-${randomUUID().slice(0, 8)}@example.test`;

let push: Awaited<ReturnType<typeof startFakePush>>;
/** The owner's account, signed in once: Supabase Auth limits codes per address and per minute. */
let account: Awaited<ReturnType<typeof signIn>>;

beforeAll(async () => {
  localSupabase();
  push = await startFakePush();
  await setOwner(OWNER);
  account = await signIn(OWNER);
});

afterAll(async () => {
  await push?.close();
});

const call = (route: (request: Request) => Promise<Response>, path: string, body: unknown, token?: string, method = "POST") =>
  route(
    new Request(`https://flowtime.test${path}`, {
      method,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    }),
  );

async function userByEmail(email: string) {
  const { data, error } = await asAdmin().auth.admin.listUsers({ perPage: 1000 });
  expect(error).toBeNull();
  return data.users.find((user) => user.email === email) ?? null;
}

/** The address an identity has asked to change its email to, if any. */
async function pendingEmailChange(id: string) {
  const { data } = await asAdmin().auth.admin.getUserById(id);
  return data.user?.new_email ?? "";
}

describe("the email code", () => {
  it("creates the owner's account: a 6-digit code by email, then a permanent identity", () => {
    expect(account.user.email).toBe(OWNER);
    expect(account.user.is_anonymous).toBe(false);
  });

  it("signs the owner in again on another device: the same account", async () => {
    const again = await signIn(OWNER);
    expect(again.id).toBe(account.id);
  });

  it("refuses a wrong code", async () => {
    const since = Date.now();
    expect((await sendCode(OWNER)).status).toBe(200);
    const code = await codeFor(OWNER, since);
    const wrong = code === "000000" ? "111111" : "000000";
    const response = await auth("verify", { type: "email", email: OWNER, token: wrong });
    expect(response.status).toBe(403);
  });
});

describe("the sign-up limit", () => {
  it("accepts the owner's address in any case", async () => {
    const response = await sendCode(OWNER.toUpperCase());
    expect(response.status).toBe(200);
  });

  it("refuses any other address with a plain message: no account is made and no email is sent", async () => {
    const stranger = `someone-${randomUUID().slice(0, 8)}@example.test`;
    const since = Date.now();
    const response = await sendCode(stranger);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ msg: "Flowtime isn’t open for new accounts yet." });
    expect(await userByEmail(stranger)).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(await mailTo(stranger, since)).toEqual([]);
  });

  it("refuses a sign-up with a password too", async () => {
    const stranger = `someone-${randomUUID().slice(0, 8)}@example.test`;
    const response = await auth("signup", { email: stranger, password: "a long enough password" });
    expect(response.status).toBe(403);
    expect(await userByEmail(stranger)).toBeNull();
  });

  it("refuses an anonymous identity taking another address as its email: it can't become an account that way", async () => {
    const visitor = await anonymousPerson();
    const stranger = `someone-${randomUUID().slice(0, 8)}@example.test`;
    const since = Date.now();
    const response = await auth("user", { email: stranger }, visitor.token, "PUT");
    expect(response.ok).toBe(false);
    const { data } = await asAdmin().auth.admin.getUserById(visitor.id);
    expect(data.user?.email ?? "").toBe("");
    expect(data.user?.is_anonymous).toBe(true);
    expect(await pendingEmailChange(visitor.id)).toBe("");
    // Refused before Supabase Auth emails the address, however often it's asked.
    expect(response.status).toBe(429);
    for (let i = 0; i < 3; i++) expect((await auth("user", { email: stranger }, visitor.token, "PUT")).status).toBe(429);
    // Nor with a password alongside, which would clear the hold first.
    const withPassword = await auth("user", { email: stranger, password: "a long enough password" }, visitor.token, "PUT");
    expect(await withPassword.text()).toContain("Flowtime signs in with email codes.");
    // Nor after a phone, which would make it no longer anonymous: refused too.
    const phone = await auth("user", { phone: "+447700900123" }, visitor.token, "PUT");
    expect(phone.ok).toBe(false);
    expect((await auth("user", { email: stranger }, visitor.token, "PUT")).status).toBe(429);
    expect(await mailTo(stranger, since)).toEqual([]);
    const { data: after } = await asAdmin().auth.admin.getUserById(visitor.id);
    expect(after.user?.phone ?? "").toBe("");
    expect(after.user?.is_anonymous).toBe(true);
  });

  it("drops a password set ahead of the owner's first code: it never signs in", async () => {
    const owner = `owner-${randomUUID().slice(0, 8)}@example.test`;
    const password = "someone else's password";
    await setOwner(owner);
    try {
      // Someone signs up with the owner's address before the owner does: no session.
      const early = await auth("signup", { email: owner, password });
      expect(early.ok).toBe(true);
      expect(((await early.json()) as { access_token?: string }).access_token).toBeUndefined();
      const made = await userByEmail(owner);
      expect(made?.email_confirmed_at ?? null).toBeNull();
      expect((await auth("token?grant_type=password", { email: owner, password })).ok).toBe(false);
      // The owner's code confirms the address; the password is gone. (The
      // second email to the address waits out Supabase Auth's spacing.)
      await new Promise((resolve) => setTimeout(resolve, 2100));
      const signedIn = await signIn(owner);
      expect(signedIn.id).toBe(made!.id);
      expect((await auth("token?grant_type=password", { email: owner, password })).ok).toBe(false);
    } finally {
      await setOwner(OWNER);
    }
  });

  it("refuses a password set on the account later", async () => {
    const response = await auth("user", { password: "a long enough password" }, account.token, "PUT");
    expect(response.ok).toBe(false);
    expect(await response.text()).toContain("Flowtime signs in with email codes.");
    const login = await auth("token?grant_type=password", { email: OWNER, password: "a long enough password" });
    expect(login.ok).toBe(false);
  });

  it("refuses an anonymous identity taking even the owner's address: only an email code makes the account", async () => {
    const owner = `owner-${randomUUID().slice(0, 8)}@example.test`;
    await setOwner(owner);
    try {
      const visitor = await anonymousPerson();
      const since = Date.now();
      const response = await auth("user", { email: owner }, visitor.token, "PUT");
      expect(response.status).toBe(429);
      const { data } = await asAdmin().auth.admin.getUserById(visitor.id);
      expect(data.user?.email ?? "").toBe("");
      expect(data.user?.is_anonymous).toBe(true);
      expect(await pendingEmailChange(visitor.id)).toBe("");
      expect(await mailTo(owner, since)).toEqual([]);
    } finally {
      await setOwner(OWNER);
    }
  });

  it("refuses the account changing to an address that may not hold one", async () => {
    const stranger = `someone-${randomUUID().slice(0, 8)}@example.test`;
    const response = await auth("user", { email: stranger }, account.token, "PUT");
    expect(response.ok).toBe(false);
    expect(await response.text()).toContain("Flowtime isn’t open for new accounts yet.");
    const { data } = await asAdmin().auth.admin.getUserById(account.id);
    expect(data.user?.email).toBe(OWNER);
    expect(data.user?.new_email ?? "").toBe("");
  });

  it("still lets anyone have an anonymous identity, for Alerts", async () => {
    const visitor = await anonymousPerson();
    expect(visitor.id).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe("the owner setting", () => {
  it("with no owner named, no one can create an account", async () => {
    await setOwner(null);
    try {
      const nobody = `owner-${randomUUID().slice(0, 8)}@example.test`;
      expect((await sendCode(nobody)).status).toBe(403);
    } finally {
      await setOwner(OWNER);
    }
  });
});

describe("POST /api/account/join", () => {
  /** A device with Alerts on: an anonymous identity, its subscription and a scheduled Break-end Alert. */
  async function deviceWithAlerts() {
    const visitor = await anonymousPerson();
    const device = push.subscription("ok");
    expect((await call(subscription, "/api/alerts/subscription", device, visitor.token)).status).toBe(200);
    const scheduled = await call(
      breakEnd,
      "/api/alerts/break-end",
      { alertId: randomUUID(), sessionId: randomUUID(), at: new Date(Date.now() + 10 * 60_000).toISOString(), endsAt: "14:32" },
      visitor.token,
    );
    expect(scheduled.status).toBe(200);
    const { alertId } = (await scheduled.json()) as { alertId: string };
    return { visitor, device, alertId };
  }

  it("converts the anonymous identity to the account: its subscription moves, its Alerts stop, it is deleted", async () => {
    const { visitor, device, alertId } = await deviceWithAlerts();

    const response = await call(join, "/api/account/join", { anonymous: visitor.token }, account.token);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ joined: true });

    const db = asAdmin();
    const moved = await db.from("push_subscriptions").select("user_id").eq("endpoint", device.endpoint);
    expect(moved.data).toEqual([{ user_id: account.id }]);
    const alert = await db.from("alerts").select("status").eq("id", alertId).maybeSingle();
    expect(alert.data).toBeNull();
    const { data } = await db.auth.admin.getUserById(visitor.id);
    expect(data.user).toBeNull();
  });

  it("replaces the account's own copy of the same subscription: one row per endpoint", async () => {
    const { visitor, device } = await deviceWithAlerts();
    // The same subscription registered for the account by another path first.
    await asAdmin().from("push_subscriptions").insert({ user_id: account.id, endpoint: device.endpoint, p256dh: device.keys.p256dh, auth: device.keys.auth });
    expect((await call(join, "/api/account/join", { anonymous: visitor.token }, account.token)).status).toBe(200);
    const rows = await asAdmin().from("push_subscriptions").select("user_id").eq("endpoint", device.endpoint);
    expect(rows.data).toEqual([{ user_id: account.id }]);
  });

  it("joins nothing when the anonymous identity is already gone", async () => {
    const visitor = await anonymousPerson();
    await asAdmin().auth.admin.deleteUser(visitor.id);
    const response = await call(join, "/api/account/join", { anonymous: visitor.token }, account.token);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ joined: false });
  });

  it("401 without an account: no token, a bad one, or an anonymous identity's", async () => {
    const { visitor, device } = await deviceWithAlerts();
    const other = await anonymousPerson();
    expect((await call(join, "/api/account/join", { anonymous: visitor.token })).status).toBe(401);
    expect((await call(join, "/api/account/join", { anonymous: visitor.token }, "nope")).status).toBe(401);
    expect((await call(join, "/api/account/join", { anonymous: visitor.token }, other.token)).status).toBe(401);
    const kept = await asAdmin().from("push_subscriptions").select("user_id").eq("endpoint", device.endpoint);
    expect(kept.data).toEqual([{ user_id: visitor.id }]);
  });

  it("400 when what it joins isn't an anonymous identity, or the body doesn't parse", async () => {
    expect((await call(join, "/api/account/join", { anonymous: account.token }, account.token)).status).toBe(400);
    expect((await call(join, "/api/account/join", {}, account.token)).status).toBe(400);
    const { data } = await asAdmin().auth.admin.getUserById(account.id);
    expect(data.user?.id).toBe(account.id);
  });
});

describe("DELETE /api/alerts/subscription, on signing out", () => {
  it("removes this device's subscription from the person, and only theirs", async () => {
    const owner = await anonymousPerson();
    const other = await anonymousPerson();
    const device = push.subscription("ok");
    expect((await call(subscription, "/api/alerts/subscription", device, owner.token)).status).toBe(200);
    const rows = () => asAdmin().from("push_subscriptions").select("user_id").eq("endpoint", device.endpoint);

    // Another person naming the endpoint removes nothing.
    expect((await call(unsubscribe, "/api/alerts/subscription", { endpoint: device.endpoint }, other.token, "DELETE")).status).toBe(200);
    expect((await rows()).data).toEqual([{ user_id: owner.id }]);
    expect((await call(unsubscribe, "/api/alerts/subscription", { endpoint: device.endpoint }, undefined, "DELETE")).status).toBe(401);
    expect((await call(unsubscribe, "/api/alerts/subscription", { endpoint: "https://example.com/x" }, owner.token, "DELETE")).status).toBe(400);

    expect((await call(unsubscribe, "/api/alerts/subscription", { endpoint: device.endpoint }, owner.token, "DELETE")).status).toBe(200);
    expect((await rows()).data).toEqual([]);
  });
});

describe("row-level security on the account tables", () => {
  it("no one signed in or anonymous can read the owner setting", async () => {
    const visitor = await anonymousPerson();
    for (const token of [visitor.token, account.token]) {
      const { data, error } = await asPersonClient(token).from("owner").select("email");
      expect(data ?? []).toEqual([]);
      expect(error?.code).toBe("42501");
    }
  });

  it("no one signed in or anonymous can name themselves the owner", async () => {
    const visitor = await anonymousPerson();
    for (const token of [visitor.token, account.token]) {
      const db = asPersonClient(token);
      expect((await db.from("owner").upsert({ only_row: true, email: "me@example.test" })).error?.code).toBe("42501");
      expect((await db.from("owner").delete().eq("only_row", true)).error?.code).toBe("42501");
    }
    const { data } = await asAdmin().from("owner").select("email").single();
    expect(data!.email).toBe(OWNER);
  });

  it("no one signed in or anonymous can call the account functions", async () => {
    const visitor = await anonymousPerson();
    const db = asPersonClient(account.token);
    const calls = [
      db.rpc("account_allowed", { address: OWNER }),
      db.rpc("join_account", { anonymous: visitor.id, account: account.id }),
      db.rpc("hook_before_user_created", { event: {} }),
      asPersonClient(visitor.token).rpc("join_account", { anonymous: visitor.id, account: account.id }),
    ];
    for (const { error } of await Promise.all(calls)) expect(error?.code).toBe("42501");
  });

  it("the anonymous role can't read the owner setting either", async () => {
    const { url, publishableKey } = localSupabase();
    const response = await fetch(`${url}/rest/v1/owner?select=email`, { headers: { apikey: publishableKey } });
    expect(response.ok).toBe(false);
  });
});
