// Delete account (#46) against the local Supabase: DELETE /api/account
// removes the identity and every row the server holds for it, ends every
// session, cancels its Alerts and tells its signed-in devices; an anonymous
// identity (Alerts turned off without an account) goes the same way.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { RealtimeClient } from "@supabase/realtime-js";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { DELETE as remove } from "@/app/api/account/route";
import { POST as breakEnd } from "@/app/api/alerts/break-end/route";
import { POST as subscription } from "@/app/api/alerts/subscription/route";
import { creationOptions, credentialJSON, type CreationOptionsJSON } from "@/lib/account/webauthn";
import { startFakePush } from "../alerts/fake-push";
import { anonymousPerson, asAdmin, asPersonClient, localSupabase } from "../alerts/local-supabase";
import { softwareAuthenticator } from "./authenticator";
import { auth, codeFor, sendCode, setOwner, signIn } from "./local-auth";

type Person = { token: string; id: string };

let push: Awaited<ReturnType<typeof startFakePush>>;

beforeAll(async () => {
  localSupabase();
  push = await startFakePush();
});

afterAll(async () => {
  await push?.close();
});

const call = (route: (request: Request) => Promise<Response>, path: string, body: unknown, token?: string, method = "POST") =>
  route(
    new Request(`https://flowtime.test${path}`, {
      method,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    }),
  );

const deleteAs = (token?: string) => call(remove, "/api/account", undefined, token, "DELETE");

/** A new owner's account, signed in on a device: each test deletes its own. */
async function newAccount() {
  const email = `delete-${randomUUID().slice(0, 8)}@example.test`;
  await setOwner(email);
  return { email, ...(await signIn(email)) };
}

/** Signs in with an email code, as another device does: its access and refresh tokens. */
async function signInDevice(email: string) {
  const since = Date.now();
  expect((await sendCode(email)).status).toBe(200);
  const code = await codeFor(email, since);
  const verified = await auth("verify", { type: "email", email, token: code });
  expect(verified.status).toBe(200);
  const { access_token, refresh_token } = (await verified.json()) as { access_token: string; refresh_token: string };
  return { token: access_token, refresh: refresh_token };
}

/** Rows naming this identity in every table of Flowtime's and Supabase Auth's that has a `user_id`, plus its user. */
function rowsFor(id: string): Record<string, number> {
  const sql = `
    select table_schema || '.' || table_name, (xpath('/row/n/text()',
      query_to_xml(format('select count(*) as n from %I.%I where user_id::text = %L', table_schema, table_name, '${id}'), false, true, '')))[1]::text::int
    from information_schema.columns
    where column_name = 'user_id' and table_schema in ('public', 'auth')
    union all
    select 'auth.users', count(*)::int from auth.users where id = '${id}'`;
  const container = process.env.SUPABASE_DB_CONTAINER ?? "supabase_db_flowtime";
  const out = execFileSync("docker", ["exec", "-i", container, "psql", "-U", "postgres", "-At", "-F", "\t", "-c", sql], { encoding: "utf8" });
  return Object.fromEntries(
    out
      .trim()
      .split("\n")
      .map((line) => line.split("\t"))
      .map(([table, count]) => [table, Number(count)]),
  );
}

const nonZero = (rows: Record<string, number>) => Object.fromEntries(Object.entries(rows).filter(([, count]) => count > 0));

/** A Session record as push_records takes it: running. */
const runningSession = () => {
  const at = new Date().toISOString();
  return {
    kind: "session",
    id: randomUUID(),
    fields: {
      focusStart: at,
      focusEnd: null,
      breakRatio: 5,
      breakStart: null,
      breakPlannedEnd: null,
      breakEnd: null,
      endedAt: null,
      checkInAnsweredAt: null,
      intention: null,
      note: null,
      tagIds: [],
      origin: "timer",
      deletedAt: null,
    },
    stamps: { focusStart: at, endedAt: at, deletedAt: at },
  };
};

/** What an identity holds with Alerts on: a subscription and a scheduled Break-end Alert. */
async function withAlerts(person: Person) {
  const device = push.subscription("ok");
  expect((await call(subscription, "/api/alerts/subscription", device, person.token)).status).toBe(200);
  const scheduled = await call(
    breakEnd,
    "/api/alerts/break-end",
    { alertId: randomUUID(), sessionId: randomUUID(), at: new Date(Date.now() + 10 * 60_000).toISOString(), endsAt: "14:32" },
    person.token,
  );
  expect(scheduled.status).toBe(200);
  return device;
}

/** Adds a passkey, as Account → Add passkey does. */
async function addPasskey(token: string) {
  const options = await auth("passkeys/registration/options", {}, token);
  expect(options.status).toBe(200);
  const { challenge_id, options: json } = (await options.json()) as { challenge_id: string; options: CreationOptionsJSON };
  const credential = softwareAuthenticator("http://localhost:3000").create(creationOptions(json));
  const verified = await auth("passkeys/registration/verify", { challenge_id, credential: credentialJSON(credential) }, token);
  expect(verified.status, await verified.clone().text()).toBe(200);
}

describe("DELETE /api/account", () => {
  it("deletes the account and everything the server holds for it: no row names it anywhere", async () => {
    const account = await newAccount();
    // A second device signed in to it.
    const other = await signIn(account.email);
    expect((await asPersonClient(account.token).rpc("push_records", { changes: [runningSession()] })).error).toBeNull();
    await withAlerts(account);
    await addPasskey(account.token);
    const before = nonZero(rowsFor(account.id));
    for (const table of ["auth.users", "auth.identities", "auth.sessions", "auth.refresh_tokens", "auth.webauthn_credentials", "public.records", "public.push_subscriptions", "public.alerts"]) {
      expect(before[table], table).toBeGreaterThan(0);
    }

    const response = await deleteAs(account.token);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ deleted: true });

    expect(nonZero(rowsFor(account.id))).toEqual({});
    // No device keeps a session: the second device can't send.
    const { data } = await asAdmin().auth.admin.getUserById(account.id);
    expect(data.user).toBeNull();
    expect((await asPersonClient(other.token).rpc("push_records", { changes: [runningSession()] })).error).not.toBeNull();
  });

  it("signs out every device: none can refresh its session", async () => {
    const email = `delete-${randomUUID().slice(0, 8)}@example.test`;
    await setOwner(email);
    const devices = [await signInDevice(email), await signInDevice(email)];
    // Refreshing works until the account goes.
    const refreshed = await auth("token?grant_type=refresh_token", { refresh_token: devices[1].refresh });
    expect(refreshed.status).toBe(200);
    devices[1].refresh = ((await refreshed.json()) as { refresh_token: string }).refresh_token;

    expect((await deleteAs(devices[0].token)).status).toBe(200);
    for (const { refresh } of devices) {
      const response = await auth("token?grant_type=refresh_token", { refresh_token: refresh });
      expect([400, 401, 403]).toContain(response.status);
    }
  });

  it("leaves everyone else's rows alone", async () => {
    const account = await newAccount();
    const bystander = await anonymousPerson();
    await withAlerts(bystander);
    const theirs = nonZero(rowsFor(bystander.id));
    expect((await deleteAs(account.token)).status).toBe(200);
    expect(nonZero(rowsFor(bystander.id))).toEqual(theirs);
  });

  it("deletes an anonymous identity, as turning Alerts off without an account does: its subscription and Alerts go", async () => {
    const visitor = await anonymousPerson();
    await withAlerts(visitor);
    expect(nonZero(rowsFor(visitor.id))).toMatchObject({ "public.push_subscriptions": 1, "public.alerts": 1, "auth.users": 1 });
    const response = await deleteAs(visitor.token);
    expect(response.status).toBe(200);
    expect(nonZero(rowsFor(visitor.id))).toEqual({});
  });

  it("hands back the scheduled Alerts' runs, for the server to cancel", async () => {
    const visitor = await anonymousPerson();
    await withAlerts(visitor);
    const { data: alert } = await asAdmin().from("alerts").select("run_id").eq("user_id", visitor.id).single();
    expect(alert?.run_id).toEqual(expect.any(String));
    const { data: runs, error } = await asAdmin().rpc("delete_identity", { person: visitor.id });
    expect(error).toBeNull();
    expect(runs).toEqual([alert!.run_id]);
    // Gone already: nothing to hand back.
    expect((await asAdmin().rpc("delete_identity", { person: visitor.id })).data).toEqual([]);
  });

  it("401 without a token or with a bad one", async () => {
    expect((await deleteAs()).status).toBe(401);
    expect((await deleteAs("nope")).status).toBe(401);
  });

  it("answers a retry for an identity already deleted as deleted: its first answer may have been lost", async () => {
    const visitor = await anonymousPerson();
    expect((await deleteAs(visitor.token)).status).toBe(200);
    const again = await deleteAs(visitor.token);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ deleted: true });
  });

  it("401 for a session that ended while its user remains: nothing is deleted", async () => {
    const visitor = await anonymousPerson();
    expect((await auth("logout?scope=local", {}, visitor.token)).status).toBe(204);
    expect((await deleteAs(visitor.token)).status).toBe(401);
    expect(nonZero(rowsFor(visitor.id))["auth.users"]).toBe(1);
  });

  it("can't be called past the route: no one signed in or anonymous can run delete_identity", async () => {
    const visitor = await anonymousPerson();
    const { error } = await asPersonClient(visitor.token).rpc("delete_identity", { person: visitor.id });
    expect(error).not.toBeNull();
    expect(nonZero(rowsFor(visitor.id))["auth.users"]).toBe(1);
  });
});

describe("the account's devices", () => {
  const clients: RealtimeClient[] = [];

  afterEach(async () => {
    await Promise.all(clients.splice(0).map((client) => client.removeAllChannels().then(() => client.disconnect())));
  });

  /** Joins the account's topic, as the live view does, and records what it hears. */
  async function listen(person: Person) {
    const { url, publishableKey } = localSupabase();
    const client = new RealtimeClient(`${url.replace(/^http/, "ws")}/realtime/v1`, {
      params: { apikey: publishableKey },
      accessToken: async () => person.token,
    });
    clients.push(client);
    await client.setAuth();
    const heard: string[] = [];
    await new Promise<void>((resolve, reject) => {
      client
        .channel(`records:${person.id}`, { config: { private: true } })
        .on("broadcast", { event: "changed" }, () => heard.push("changed"))
        .on("broadcast", { event: "deleted" }, () => heard.push("deleted"))
        .subscribe((status) => {
          if (status === "SUBSCRIBED") resolve();
          else if (status !== "CLOSED") reject(new Error(status));
        });
    });
    return heard;
  }

  const within = async (check: () => boolean, ms = 2000) => {
    const until = Date.now() + ms;
    while (!check() && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 50));
    return check();
  };

  it("hear that it was deleted, within 2 seconds", async () => {
    const account = await newAccount();
    const heard = await listen(account);
    // A freshly started Realtime drops the first database broadcasts: warm it up.
    for (let attempt = 0; attempt < 15 && !heard.includes("changed"); attempt++) {
      const session = { ...runningSession(), fields: { ...runningSession().fields, endedAt: new Date().toISOString() } };
      expect((await asPersonClient(account.token).rpc("push_records", { changes: [session] })).error).toBeNull();
      await within(() => heard.includes("changed"));
    }
    expect(heard).toContain("changed");

    const started = Date.now();
    expect((await deleteAs(account.token)).status).toBe(200);
    expect(await within(() => heard.includes("deleted"))).toBe(true);
    expect(Date.now() - started).toBeLessThan(2000);
  }, 60_000);
});
