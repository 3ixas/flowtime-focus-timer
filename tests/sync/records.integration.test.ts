// History sync against the local Supabase (#44): row-level security on the
// synced records, the checks push_records makes, its merge matching the
// device's rules (merge.ts), and three simulated devices converging through
// the real server.
import "fake-indexeddb/auto";
import { randomUUID } from "node:crypto";
import fc from "fast-check";
import { beforeAll, describe, expect, it } from "vitest";
import { type Fields, type RemoteRecord, serverMerge, type SyncRecord } from "@/lib/sync/merge";
import { restTransport } from "@/lib/sync/client";
import { setOwner, signIn } from "../account/local-auth";
import { anonymousPerson, asAdmin, asPersonClient, localSupabase } from "../alerts/local-supabase";
import { opArbitrary, type Server, simulate } from "./simulation";

type Person = { token: string; id: string };

const T = (minute: number) => new Date(Date.UTC(2026, 11, 10, 9, minute)).toISOString();

const session = (overrides: Record<string, unknown> = {}, stamps: Record<string, string> = {}): Fields => ({
  fields: {
    focusStart: T(0),
    focusEnd: T(30),
    breakRatio: 5,
    breakStart: null,
    breakPlannedEnd: null,
    breakEnd: null,
    endedAt: T(30),
    checkInAnsweredAt: null,
    intention: null,
    note: null,
    tagIds: [],
    origin: "timer",
    deletedAt: null,
    ...overrides,
  },
  stamps: { focusStart: T(0), focusEnd: T(30), endedAt: T(30), deletedAt: T(0), note: T(0), ...stamps },
});

const record = (fields: Fields, id = randomUUID(), kind: SyncRecord["kind"] = "session"): SyncRecord => ({ kind, id, ...fields });

let owner: Person;
let other: Person;
let visitor: Person;

async function held(person: Person): Promise<RemoteRecord[]> {
  const { data, error } = await asAdmin().from("records").select("kind,id,fields,stamps,seq").eq("user_id", person.id).order("seq");
  expect(error).toBeNull();
  return data as RemoteRecord[];
}

const push = (person: Person, changes: unknown) => asPersonClient(person.token).rpc("push_records", { changes });

beforeAll(async () => {
  localSupabase();
  const first = `sync-${randomUUID().slice(0, 8)}@example.test`;
  const second = `sync-${randomUUID().slice(0, 8)}@example.test`;
  await setOwner(first);
  owner = await signIn(first);
  await setOwner(second);
  other = await signIn(second);
  await setOwner(first);
  visitor = await anonymousPerson();
});

describe("row-level security on the records", () => {
  it("lets an account read only its own", async () => {
    const mine = record(session());
    expect((await push(owner, [mine])).error).toBeNull();
    const { data, error } = await asPersonClient(other.token).from("records").select("id");
    expect(error).toBeNull();
    expect(data).toEqual([]);
    const own = await asPersonClient(owner.token).from("records").select("id").eq("id", mine.id);
    expect(own.data).toEqual([{ id: mine.id }]);
  });

  it("keeps another account's push of the same id to that account", async () => {
    const mine = record(session({ note: "Mine" }, { note: T(1) }));
    expect((await push(owner, [mine])).error).toBeNull();
    const theirs = { ...mine, fields: { ...mine.fields, note: "Theirs" }, stamps: { ...mine.stamps, note: T(9) } };
    expect((await push(other, [theirs])).error).toBeNull();
    const [kept] = (await held(owner)).filter((row) => row.id === mine.id);
    expect(kept.fields.note).toBe("Mine");
    expect((await held(other)).find((row) => row.id === mine.id)?.fields.note).toBe("Theirs");
  });

  it("gives an anonymous identity nothing to read and no way to push", async () => {
    const { data } = await asPersonClient(visitor.token).from("records").select("id");
    expect(data).toEqual([]);
    const pushed = await push(visitor, [record(session())]);
    expect(pushed.error?.code).toBe("42501");
    expect(await held(visitor)).toEqual([]);
  });

  it("lets no one write the table except through push_records", async () => {
    const db = asPersonClient(owner.token);
    const direct = { user_id: owner.id, kind: "session", id: randomUUID(), fields: {}, stamps: {}, seq: 1 };
    expect((await db.from("records").insert(direct)).error?.code).toBe("42501");
    const [first] = await held(owner);
    const changed = await db.from("records").update({ seq: 0 }).eq("id", first.id).select();
    expect(changed.error?.code).toBe("42501");
    const removed = await db.from("records").delete().eq("id", first.id).select();
    expect(removed.error?.code).toBe("42501");
    expect((await held(owner)).find((row) => row.id === first.id)).toEqual(first);
  });

  it("refuses a push without signing in", async () => {
    const { url, publishableKey } = localSupabase();
    const response = await fetch(`${url}/rest/v1/rpc/push_records`, {
      method: "POST",
      headers: { apikey: publishableKey, "Content-Type": "application/json" },
      body: JSON.stringify({ changes: [record(session())] }),
    });
    expect(response.ok).toBe(false);
  });
});

describe("push_records", () => {
  const refused = async (changes: unknown) => {
    const before = (await held(owner)).length;
    const { error } = await push(owner, changes);
    expect(error?.code, JSON.stringify(changes).slice(0, 200)).toBe("22023");
    expect((await held(owner)).length).toBe(before);
  };

  it("refuses records the app couldn't have written, and the whole push with them", async () => {
    const good = record(session());
    const { fields, stamps } = session();
    const missing = Object.fromEntries(Object.entries(fields).filter(([name]) => name !== "note"));
    await refused([good, { kind: "alert", id: randomUUID(), fields, stamps }]);
    await refused([{ kind: "session", id: "not-a-uuid", fields, stamps }]);
    await refused([record({ fields: missing, stamps })]);
    await refused([record({ fields: { ...fields, extra: 1 }, stamps })]);
    await refused([record({ fields, stamps: { ...stamps, note: "yesterday" } })]);
    await refused([record({ fields, stamps: { ...stamps, extra: T(1) } })]);
    await refused([record(session({ note: "x".repeat(201) }))]);
    await refused([record(session({ note: "   " }))]);
    await refused([record(session({ breakRatio: 7 }))]);
    await refused([record(session({ focusStart: null }))]);
    await refused([record(session({ origin: "imported" }))]);
    await refused([record(session({ tagIds: ["Email"] }))]);
    await refused([record(session({ tagIds: Array.from({ length: 101 }, () => randomUUID()) }))]);
    await refused([record({ fields: { name: "x".repeat(41), deletedAt: null }, stamps: {} }, randomUUID(), "tag")]);
    await refused([record({ fields: { name: "", deletedAt: null }, stamps: {} }, randomUUID(), "tag")]);
    await refused([record({ fields: { breakRatio: 5, checkInMinutes: 45, chime: true }, stamps: {} }, randomUUID(), "settings")]);
    await refused([record({ fields: { breakRatio: 5, checkInMinutes: 60, chime: "yes" }, stamps: {} }, randomUUID(), "settings")]);
    await refused(Array.from({ length: 201 }, () => record(session())));
    await refused({ not: "a list" });
  });

  it("takes every record the app writes", async () => {
    const tagId = randomUUID();
    const changes = [
      record(session({ intention: "Write", note: "Done", tagIds: [tagId], breakStart: T(30), breakPlannedEnd: T(36), breakEnd: T(36) })),
      record(session({ origin: "added", deletedAt: T(40) }, { deletedAt: T(40) })),
      record({ fields: { name: "Deep work", deletedAt: null }, stamps: { name: T(1), deletedAt: T(1) } }, tagId, "tag"),
      record({ fields: { breakRatio: 6, checkInMinutes: 180, chime: false }, stamps: { chime: T(2) } }, "00000000-0000-0000-0000-000000000000", "settings"),
    ];
    expect((await push(owner, changes)).error).toBeNull();
    const ids = new Set((await held(owner)).map((row) => row.id));
    for (const change of changes) expect(ids.has(change.id)).toBe(true);
  });

  it("moves a record in the order only when the merge changes it", async () => {
    const mine = record(session({ note: "One" }, { note: T(1) }));
    expect((await push(owner, [mine])).error).toBeNull();
    const first = (await held(owner)).find((row) => row.id === mine.id)!;
    expect((await push(owner, [mine])).error).toBeNull();
    const older = { ...mine, fields: { ...mine.fields, note: "Older" }, stamps: { ...mine.stamps, note: T(0) } };
    expect((await push(owner, [older])).error).toBeNull();
    expect((await held(owner)).find((row) => row.id === mine.id)).toEqual(first);
    const later = { ...mine, fields: { ...mine.fields, note: "Later" }, stamps: { ...mine.stamps, note: T(5) } };
    expect((await push(owner, [later])).error).toBeNull();
    const now = (await held(owner)).find((row) => row.id === mine.id)!;
    expect(now.fields.note).toBe("Later");
    expect(now.seq).toBeGreaterThan(first.seq);
  });

  it("merges as the device's rules say, field by field", async () => {
    const time = fc.option(fc.constantFrom(T(1), T(2), T(3)), { nil: undefined });
    const side = fc.record({
      note: fc.constantFrom(null, "a", "b"),
      noteAt: time,
      tagIds: fc.constantFrom([], ["00000000-0000-4000-8000-000000000001"]),
      tagIdsAt: time,
      deletedAt: fc.constantFrom(null, T(4), T(5)),
      deletedAtAt: time,
    });
    type Side = {
      note: string | null;
      noteAt: string | undefined;
      tagIds: readonly string[];
      tagIdsAt: string | undefined;
      deletedAt: string | null;
      deletedAtAt: string | undefined;
    };
    const fieldsOf = (s: Side): Fields => {
      const stamps: Record<string, string> = { focusStart: T(0) };
      if (s.noteAt) stamps.note = s.noteAt;
      if (s.tagIdsAt) stamps.tagIds = s.tagIdsAt;
      if (s.deletedAtAt) stamps.deletedAt = s.deletedAtAt;
      const { fields } = session({ note: s.note, tagIds: s.tagIds, deletedAt: s.deletedAt });
      return { fields, stamps };
    };
    await fc.assert(
      fc.asyncProperty(side, side, async (first, second) => {
        const id = randomUUID();
        const a = fieldsOf(first);
        const b = fieldsOf(second);
        expect((await push(owner, [record(a, id)])).error).toBeNull();
        expect((await push(owner, [record(b, id)])).error).toBeNull();
        const stored = (await held(owner)).find((row) => row.id === id)!;
        expect({ fields: stored.fields, stamps: stored.stamps }).toEqual(serverMerge(a, b));
      }),
      { numRuns: 40 },
    );
  });
});

describe("three devices through the real server", () => {
  /** The owner's records on the local Supabase, cleared for each run. */
  const realServer = (): Server => ({
    transport: (online) => {
      const rest = restTransport(owner.token, localSupabase().url, localSupabase().publishableKey);
      return {
        push: async (records) => {
          if (!online()) throw new Error("offline");
          return rest.push(records);
        },
        pull: async (after, limit) => {
          if (!online()) throw new Error("offline");
          return rest.pull(after, limit);
        },
      };
    },
    records: () => held(owner),
  });

  it("converge, lose no Session and let deletes win", async () => {
    const skew = fc.integer({ min: -3 * 3_600_000, max: 3 * 3_600_000 });
    const details = await fc.check(
      fc.asyncProperty(fc.array(opArbitrary(3), { minLength: 10, maxLength: 50, size: "max" }), fc.tuple(skew, skew, skew), async (ops, skews) => {
        const { error } = await asAdmin().from("records").delete().eq("user_id", owner.id);
        expect(error).toBeNull();
        await simulate(ops, realServer(), skews);
      }),
      { numRuns: Number(process.env.SYNC_RUNS ?? 12), seed: process.env.SYNC_SEED === undefined ? undefined : Number(process.env.SYNC_SEED) },
    );
    if (details.failed) {
      console.error(`History sync property failed against Supabase: SYNC_SEED=${details.seed} SYNC_PATH=${details.counterexamplePath}`);
      throw new Error(`${fc.defaultReportMessage(details)}\n${String(details.errorInstance)}`);
    }
  }, 300_000);
});
