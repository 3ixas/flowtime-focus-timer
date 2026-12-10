// The live Session against the local Supabase (#45): push_records refuses a
// second running Session and says which, the table holds one running
// Session per account whatever writes it, a Session may name the device it
// started on, and Realtime tells an account (and only that account) when
// its records change.
import { randomUUID } from "node:crypto";
import { RealtimeClient } from "@supabase/realtime-js";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { Fields, RemoteRecord, SyncRecord } from "@/lib/sync/merge";
import { restTransport } from "@/lib/sync/client";
import { setOwner, signIn } from "../account/local-auth";
import { anonymousPerson, asAdmin, asPersonClient, localSupabase } from "../alerts/local-supabase";

type Person = { token: string; id: string };

const T = (minute: number) => new Date(Date.UTC(2026, 11, 11, 9, minute)).toISOString();

/** A Session's record: running unless `endedAt` is given. */
const session = (overrides: Record<string, unknown> = {}, stamps: Record<string, string> = {}): Fields => ({
  fields: {
    focusStart: T(0),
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
    ...overrides,
  },
  stamps: { focusStart: T(0), endedAt: T(0), deletedAt: T(0), ...stamps },
});

const record = (fields: Fields, id: string = randomUUID()): SyncRecord => ({ kind: "session", id, ...fields });

let owner: Person;
let other: Person;
let visitor: Person;

async function held(person: Person): Promise<RemoteRecord[]> {
  const { data, error } = await asAdmin().from("records").select("kind,id,fields,stamps,seq").eq("user_id", person.id).order("seq");
  expect(error).toBeNull();
  return data as RemoteRecord[];
}

const runningOf = async (person: Person) =>
  (await held(person)).filter((row) => row.fields.endedAt === null && row.fields.deletedAt === null).map((row) => row.id);

const push = (person: Person, changes: unknown) => asPersonClient(person.token).rpc("push_records", { changes });

beforeAll(async () => {
  localSupabase();
  const first = `live-${randomUUID().slice(0, 8)}@example.test`;
  const second = `live-${randomUUID().slice(0, 8)}@example.test`;
  await setOwner(first);
  owner = await signIn(first);
  await setOwner(second);
  other = await signIn(second);
  await setOwner(first);
  visitor = await anonymousPerson();
});

afterEach(async () => {
  for (const person of [owner, other]) {
    const { error } = await asAdmin().from("records").delete().eq("user_id", person.id);
    expect(error).toBeNull();
  }
});

describe("one running Session per account", () => {
  it("refuses a second running Session and names it; the first stays", async () => {
    const first = record(session());
    const second = record(session({ focusStart: T(5) }, { focusStart: T(5) }));
    const { data, error } = await push(owner, [first]);
    expect(error).toBeNull();
    expect(data).toEqual([]);
    const refused = await push(owner, [second, record(session({ endedAt: T(1) }, { endedAt: T(1) }))]);
    expect(refused.error).toBeNull();
    expect(refused.data).toEqual([second.id]);
    expect(await runningOf(owner)).toEqual([first.id]);
    // The rest of that push went in.
    expect((await held(owner)).length).toBe(2);
    // Through the app's transport too.
    const { url, publishableKey } = localSupabase();
    expect(await restTransport(owner.token, url, publishableKey).push([second])).toEqual([second.id]);
  });

  it("takes the second once the first is discarded in the same push, in either order", async () => {
    for (const order of ["discard first", "discard last"] as const) {
      const first = record(session());
      expect((await push(owner, [first])).error).toBeNull();
      const second = record(session({ focusStart: T(5) }, { focusStart: T(5) }));
      const discarded = record(session({ deletedAt: T(6), endedAt: T(6) }, { deletedAt: T(6), endedAt: T(6) }), first.id);
      const changes = order === "discard first" ? [discarded, second] : [second, discarded];
      const { data, error } = await push(owner, changes);
      expect(error).toBeNull();
      expect(data, order).toEqual([]);
      expect(await runningOf(owner), order).toEqual([second.id]);
      await asAdmin().from("records").delete().eq("user_id", owner.id);
    }
  });

  it("keeps each account's running Session to itself", async () => {
    expect((await push(owner, [record(session())])).data).toEqual([]);
    expect((await push(other, [record(session())])).data).toEqual([]);
  });

  it("holds the rule in the table, whatever writes it", async () => {
    const first = record(session());
    expect((await push(owner, [first])).error).toBeNull();
    const { error } = await asAdmin()
      .from("records")
      .insert({ user_id: owner.id, kind: "session", id: randomUUID(), fields: session().fields, stamps: {}, seq: 1 });
    expect(error?.code).toBe("23505");
  });
});

describe("the device a Session started on", () => {
  it("takes iPhone, iPad, Mac, null or nothing, and nothing else", async () => {
    for (const startedOn of ["iPhone", "iPad", "Mac", null]) {
      const { error } = await push(owner, [record(session({ startedOn, endedAt: T(1) }, { startedOn: T(0) }))]);
      expect(error, String(startedOn)).toBeNull();
    }
    // A record from the app before it, without the field.
    expect((await push(owner, [record(session({ endedAt: T(1) }))])).error).toBeNull();
    for (const startedOn of ["Android", "", 1, { kind: "Mac" }]) {
      const { error } = await push(owner, [record(session({ startedOn, endedAt: T(1) }))]);
      expect(error?.code, JSON.stringify(startedOn)).toBe("22023");
    }
    // Stamped only as its own field.
    const { error } = await push(owner, [record(session({ endedAt: T(1) }, { startedOn: T(0) }))]);
    expect(error).toBeNull();
  });

  it("keeps it when a device that doesn't know it pushes the Session", async () => {
    const mine = record(session({ startedOn: "Mac", endedAt: T(1) }, { startedOn: T(0), endedAt: T(1) }));
    expect((await push(owner, [mine])).error).toBeNull();
    const older = { ...mine.fields };
    delete older.startedOn;
    const edited = { ...mine, fields: { ...older, note: "From the old app" }, stamps: { ...mine.stamps, note: T(2) } };
    expect((await push(owner, [edited])).error).toBeNull();
    const [kept] = await held(owner);
    expect(kept.fields).toMatchObject({ startedOn: "Mac", note: "From the old app" });
  });
});

describe("Realtime", () => {
  type Ear = { joined: boolean; heard: unknown[] };
  const clients: RealtimeClient[] = [];

  afterEach(async () => {
    await Promise.all(clients.splice(0).map((client) => client.removeAllChannels().then(() => client.disconnect())));
  });

  async function connect(person: Person) {
    const { url, publishableKey } = localSupabase();
    const client = new RealtimeClient(`${url.replace(/^http/, "ws")}/realtime/v1`, {
      params: { apikey: publishableKey },
      accessToken: async () => person.token,
    });
    clients.push(client);
    await client.setAuth();
    return client;
  }

  /** Joins `account`'s private topic as `person`, as the live view does. */
  async function listen(person: Person, account: Person): Promise<Ear> {
    const ear: Ear = { joined: false, heard: [] };
    const client = await connect(person);
    await new Promise<void>((resolve) => {
      client
        .channel(`records:${account.id}`, { config: { private: true } })
        .on("broadcast", { event: "changed" }, (message) => ear.heard.push(message))
        .subscribe((status) => {
          if (status === "SUBSCRIBED") ear.joined = true;
          if (status !== "CLOSED") resolve();
        });
    });
    return ear;
  }

  /** Subscribes as `person` to Postgres Changes on the whole table. */
  async function pry(person: Person): Promise<Ear> {
    const ear: Ear = { joined: false, heard: [] };
    const client = await connect(person);
    await new Promise<void>((resolve) => {
      client
        .channel(`prying:${person.id}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "records" }, (change) => ear.heard.push(change))
        .subscribe((status) => {
          if (status === "SUBSCRIBED") ear.joined = true;
          if (status !== "CLOSED") resolve();
        });
    });
    return ear;
  }

  const within = async (check: () => boolean, ms = 2000) => {
    const until = Date.now() + ms;
    while (!check() && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 50));
    return check();
  };
  const quiet = () => new Promise((resolve) => setTimeout(resolve, 1000));

  // A freshly started Realtime starts streaming database broadcasts on the
  // first private join and drops what's sent meanwhile; time the warm path.
  beforeAll(async () => {
    const ear = await listen(owner, owner);
    for (let attempt = 0; attempt < 15 && ear.heard.length === 0; attempt++) {
      expect((await push(owner, [record(session({ endedAt: T(1) }, { endedAt: T(1) }))])).error).toBeNull();
      await within(() => ear.heard.length > 0);
    }
    expect(ear.heard.length).toBeGreaterThan(0);
    await Promise.all(clients.splice(0).map((client) => client.removeAllChannels().then(() => client.disconnect())));
    expect((await asAdmin().from("records").delete().eq("user_id", owner.id)).error).toBeNull();
  }, 60_000);

  it("tells the account within 2 seconds of a change, once per push", async () => {
    const mine = await listen(owner, owner);
    expect(mine.joined).toBe(true);
    const started = Date.now();
    expect((await push(owner, [record(session()), record(session({ endedAt: T(1) }, { endedAt: T(1) }))])).error).toBeNull();
    expect(await within(() => mine.heard.length > 0)).toBe(true);
    expect(Date.now() - started).toBeLessThan(2000);
    await quiet();
    expect(mine.heard).toHaveLength(1);
  });

  it("tells no one else: not another account, not an anonymous visitor, not a whole-table subscriber", async () => {
    const theirs = await listen(other, other);
    expect(theirs.joined).toBe(true);
    const intruder = await listen(other, owner);
    const stranger = await listen(visitor, owner);
    expect(intruder.joined).toBe(false);
    expect(stranger.joined).toBe(false);
    const pryers = [await pry(other), await pry(visitor)];
    const first = record(session());
    expect((await push(owner, [first])).error).toBeNull();
    // A deleted row too: Postgres Changes would send its key to every subscriber.
    expect((await asAdmin().from("records").delete().eq("user_id", owner.id)).error).toBeNull();
    await quiet();
    for (const ear of [theirs, intruder, stranger, ...pryers]) expect(ear.heard).toEqual([]);
  });
});
