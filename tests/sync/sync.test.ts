// History sync on one device against the server's rules in memory (#44):
// what is sent and when, the cursor, sign-in and sign-out, and the tidying
// that keeps deletes winning in storage.
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import { applyAction, DEFAULT_SETTINGS, deriveState, edit, type Session, setNote } from "@/lib/session/engine";
import { createTag, type Tag } from "@/lib/session/tags";
import { openLocalStore, type LocalStore } from "@/lib/store/local-store";
import { loadTags, saveTag } from "@/lib/store/tag-store";
import { type RemoteRecord, sessionRecord, SETTINGS_ID, tagRecord } from "@/lib/sync/merge";
import {
  clearHistory,
  markAll,
  PULL_PAGE,
  pull,
  push,
  readConflict,
  resolveConflict,
  running,
  syncOnce,
  type Transport,
  unsent,
} from "@/lib/sync/sync";
import { updateDevice } from "@/lib/alerts/device";
import { syncNow } from "@/lib/sync/client";
import { ACCOUNT, fakeServer } from "./simulation";

const T0 = Date.parse("2026-12-10T09:00:00Z");
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const iso = (time: number) => new Date(time).toISOString();

let n = 0;
function device(): { store: LocalStore; open: () => ReturnType<NonNullable<LocalStore["database"]>> } {
  const store = openLocalStore(`device-${n++}`);
  return { store, open: () => store.database!() };
}

/** A closed Session from `start` for 30 minutes, every field stamped at `at`. */
function closed(id: string, start: number, at = start + 30 * MINUTE): Session {
  const fields = {
    focusStart: iso(start),
    focusEnd: iso(start + 30 * MINUTE),
    breakRatio: 5 as const,
    breakStart: null,
    breakPlannedEnd: null,
    breakEnd: null,
    endedAt: iso(start + 30 * MINUTE),
    checkInAnsweredAt: null,
    intention: null,
    note: null,
    tagIds: [] as string[],
    origin: "timer" as const,
    deletedAt: null,
    lastSeenAt: iso(at),
  };
  const updatedAt = Object.fromEntries(Object.keys(fields).map((field) => [field, iso(at)]));
  return { id, ...fields, updatedAt };
}

const tag = (id: string, name: string, at = T0): Tag => {
  const made = createTag([], id, name, at);
  if (!("tag" in made)) throw new Error("not made");
  return made.tag;
};

const ID = (k: number) => `00000000-0000-4000-8000-${String(k).padStart(12, "0")}`;

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

describe("sending", () => {
  it("sends a running Session at once, and each change to it (#45)", async () => {
    const server = fakeServer();
    const transport = server.transport(() => true);
    const { store, open } = device();
    const settings = await store.loadSettings();
    const [running] = applyAction("startFocus", [], settings, T0, () => ID(1), { startedOn: "Mac" })!;
    await store.commit(null, [running]);
    // Running, it stays with the device on signing out: not a change to warn about.
    expect(await unsent(open)).toBe(0);
    await push(open, transport);
    expect(await server.records()).toEqual([
      expect.objectContaining({ kind: "session", id: ID(1), fields: expect.objectContaining({ endedAt: null, startedOn: "Mac" }) }),
    ]);
    expect(await (await open()).count("outbox")).toBe(0);

    const [ended] = applyAction("takeBreak", [running], settings, T0 + 30 * MINUTE, () => ID(2))!;
    await store.commit(running, [ended]);
    await push(open, transport);
    expect((await server.records())[0].fields.focusEnd).toBe(iso(T0 + 30 * MINUTE));
    const [closedNow] = applyAction("endSession", [ended], settings, T0 + 31 * MINUTE, () => ID(2))!;
    await store.commit(ended, [closedNow]);
    expect(await unsent(open)).toBe(1);
    await push(open, transport);
    expect(await unsent(open)).toBe(0);
    const [held] = await server.records();
    expect(held).toMatchObject({ kind: "session", id: ID(1), fields: { endedAt: iso(T0 + 31 * MINUTE) } });
  });

  it("keeps a change made while its record was being sent", async () => {
    const { store, open } = device();
    await store.edit(null, closed(ID(1), T0));
    const sent: RemoteRecord[][] = [];
    const transport: Transport = {
      async push(records) {
        sent.push(records as RemoteRecord[]);
        // Meanwhile, in this window, the Note changes.
        if (sent.length === 1) {
          const [session] = await store.loadSessions();
          await store.edit(session, setNote([session], ID(1), "Drafted", T0 + 40 * MINUTE)!);
        }
        return [];
      },
      pull: async () => [],
    };
    await push(open, transport);
    expect(await unsent(open)).toBe(1);
    await push(open, transport);
    expect(sent[1][0].fields.note).toBe("Drafted");
    expect(await unsent(open)).toBe(0);
  });

  it("leaves the outbox as it was when the server doesn't take the changes", async () => {
    const { store, open } = device();
    await store.edit(null, closed(ID(1), T0));
    const failing: Transport = {
      push: async () => {
        throw new Error("500");
      },
      pull: async () => [],
    };
    await expect(push(open, failing)).rejects.toThrow("500");
    expect(await unsent(open)).toBe(1);
  });

  it("sends tags and changed settings", async () => {
    const server = fakeServer();
    const { store, open } = device();
    await saveTag(store, tag(ID(7), "Writing"));
    await store.saveSettings({ breakRatio: 3 }, T0);
    await push(open, server.transport(() => true));
    const records = await server.records();
    expect(records.find((record) => record.kind === "tag")).toMatchObject({ id: ID(7), fields: { name: "Writing", deletedAt: null } });
    expect(records.find((record) => record.kind === "settings")).toMatchObject({
      id: SETTINGS_ID,
      fields: { breakRatio: 3, checkInMinutes: 120, chime: true },
      stamps: { breakRatio: iso(T0) },
    });
  });
});

describe("pulling", () => {
  it("takes every page of changes and remembers how far it got, per account", async () => {
    const server = fakeServer();
    const transport = server.transport(() => true);
    const other = device();
    for (let k = 0; k < PULL_PAGE + 3; k++) await other.store.edit(null, closed(ID(k + 1), T0 - (k + 1) * 60 * MINUTE));
    await push(other.open, transport);

    const { store, open } = device();
    const asked: number[] = [];
    const counting: Transport = { ...transport, pull: (after, limit) => (asked.push(after), transport.pull(after, limit)) };
    expect(await pull(open, counting, ACCOUNT, T0)).toBe(true);
    expect(await store.loadSessions()).toHaveLength(PULL_PAGE + 3);
    expect(asked).toEqual([0, PULL_PAGE]);
    asked.length = 0;
    expect(await pull(open, counting, ACCOUNT, T0)).toBe(false);
    expect(asked).toEqual([PULL_PAGE + 3]);
    // Another account starts from the beginning.
    asked.length = 0;
    await pull(open, counting, "22222222-2222-4222-8222-222222222222", T0);
    expect(asked[0]).toBe(0);
  });

  it("keeps the device's later edit and sends it back", async () => {
    const server = fakeServer();
    const transport = server.transport(() => true);
    const a = device();
    const b = device();
    await a.store.edit(null, closed(ID(1), T0));
    await syncOnce(a.open, transport, ACCOUNT, T0);
    await syncOnce(b.open, transport, ACCOUNT, T0);
    const [onA] = await a.store.loadSessions();
    const [onB] = await b.store.loadSessions();
    // A's Note is older than B's, but reaches the server later.
    await a.store.edit(onA, setNote([onA], ID(1), "From A", T0 + 60 * MINUTE)!);
    await b.store.edit(onB, setNote([onB], ID(1), "From B", T0 + 61 * MINUTE)!);
    await syncOnce(b.open, transport, ACCOUNT, T0);
    await syncOnce(a.open, transport, ACCOUNT, T0);
    expect((await a.store.loadSessions())[0].note).toBe("From B");
    expect((await server.records())[0].fields.note).toBe("From B");
  });

  it("settles two edits made at the same instant the way the server did", async () => {
    const server = fakeServer();
    const transport = server.transport(() => true);
    const a = device();
    const b = device();
    await a.store.edit(null, closed(ID(1), T0));
    await syncOnce(a.open, transport, ACCOUNT, T0);
    await syncOnce(b.open, transport, ACCOUNT, T0);
    const same = T0 + 60 * MINUTE;
    const [onA] = await a.store.loadSessions();
    const [onB] = await b.store.loadSessions();
    await a.store.edit(onA, setNote([onA], ID(1), "From A", same)!);
    await b.store.edit(onB, setNote([onB], ID(1), "From B", same)!);
    await syncOnce(b.open, transport, ACCOUNT, T0);
    await syncOnce(a.open, transport, ACCOUNT, T0);
    await syncOnce(b.open, transport, ACCOUNT, T0);
    expect((await a.store.loadSessions())[0].note).toBe("From B");
    expect((await b.store.loadSessions())[0].note).toBe("From B");
    expect(await unsent(a.open)).toBe(0);
  });

  it("keeps the device's own time it last saw a Session running", async () => {
    const server = fakeServer();
    const transport = server.transport(() => true);
    const { store, open } = device();
    const session = closed(ID(1), T0);
    await store.edit(null, session);
    await syncOnce(open, transport, ACCOUNT, T0);
    const other = device();
    await syncOnce(other.open, transport, ACCOUNT, T0);
    const [pulled] = await other.store.loadSessions();
    expect(pulled.lastSeenAt).toBe(session.endedAt);
    expect(sessionRecord(pulled)).toEqual(sessionRecord(session));
  });

  it("skips a record in a shape it doesn't know", async () => {
    const { store, open } = device();
    const rows: RemoteRecord[] = [
      { kind: "session", id: ID(1), fields: { note: "no start" }, stamps: {}, seq: 1 },
      { kind: "tag", id: ID(2), fields: { name: "Fine", deletedAt: null }, stamps: {}, seq: 2 },
    ];
    await pull(open, { push: async () => [], pull: async (after) => rows.filter((row) => row.seq > after) }, ACCOUNT, T0);
    expect(await store.loadSessions()).toEqual([]);
    expect((await loadTags(store)).map((t) => t.name)).toEqual(["Fine"]);
  });

  it("takes the account's settings over ones never changed here", async () => {
    const server = fakeServer();
    const transport = server.transport(() => true);
    const a = device();
    await a.store.saveSettings({ checkInMinutes: 60, chime: false }, T0);
    await syncOnce(a.open, transport, ACCOUNT, T0);
    const b = device();
    expect(await syncOnce(b.open, transport, ACCOUNT, T0)).toBe(true);
    expect(await b.store.loadSettings()).toEqual({ ...DEFAULT_SETTINGS, checkInMinutes: 60, chime: false });
  });
});

describe("tidying after a pull", () => {
  it("makes two live tags of the same name one, and moves Sessions to it", async () => {
    const server = fakeServer();
    const transport = server.transport(() => true);
    const a = device();
    const b = device();
    await saveTag(a.store, tag(ID(9), "Writing"));
    const session = { ...closed(ID(1), T0), tagIds: [ID(9)] };
    await a.store.edit(null, session);
    await saveTag(b.store, tag(ID(3), "writing"));
    await syncOnce(a.open, transport, ACCOUNT, T0 + MINUTE);
    await syncOnce(b.open, transport, ACCOUNT, T0 + MINUTE);
    await syncOnce(a.open, transport, ACCOUNT, T0 + MINUTE);
    for (const { store } of [a, b]) {
      const tags = await loadTags(store);
      expect(tags.filter((t) => t.deletedAt === null).map((t) => t.id)).toEqual([ID(3)]);
      expect((await store.loadSessions())[0].tagIds).toEqual([ID(3)]);
    }
  });

  it("takes a deleted tag off a Session whose tags were edited later elsewhere", async () => {
    const server = fakeServer();
    const transport = server.transport(() => true);
    const a = device();
    const b = device();
    await saveTag(a.store, tag(ID(9), "Email"));
    await a.store.edit(null, closed(ID(1), T0));
    await syncOnce(a.open, transport, ACCOUNT, T0);
    await syncOnce(b.open, transport, ACCOUNT, T0);
    // B tags the Session offline, after A deleted the tag.
    const { removeTag } = await import("@/lib/store/tag-store");
    await removeTag(a.store, ID(9), T0 + 10 * MINUTE);
    const [onB] = await b.store.loadSessions();
    await b.store.edit(onB, edit(onB, { tagIds: [ID(9)] }, T0 + 20 * MINUTE));
    await syncOnce(a.open, transport, ACCOUNT, T0 + 21 * MINUTE);
    await syncOnce(b.open, transport, ACCOUNT, T0 + 21 * MINUTE);
    await syncOnce(a.open, transport, ACCOUNT, T0 + 22 * MINUTE);
    for (const { store } of [a, b]) expect((await store.loadSessions())[0].tagIds).toEqual([]);
  });
});

describe("one running Session (#45)", () => {
  /** Two devices, each with a Focus started offline: the Mac's at 09:00 synced first, the iPhone's at 09:05. */
  async function twoFocuses() {
    const server = fakeServer();
    const transport = server.transport(() => true);
    const mac = device();
    const phone = device();
    const settings = DEFAULT_SETTINGS;
    const [macFocus] = applyAction("startFocus", [], settings, T0, () => ID(1), { startedOn: "Mac" })!;
    await mac.store.commit(null, [macFocus]);
    const [phoneFocus] = applyAction("startFocus", [], settings, T0 + 5 * MINUTE, () => ID(2), { startedOn: "iPhone" })!;
    await phone.store.commit(null, [phoneFocus]);
    await syncOnce(mac.open, transport, ACCOUNT, T0 + 10 * MINUTE);
    await syncOnce(phone.open, transport, ACCOUNT, T0 + 11 * MINUTE);
    return { server, transport, mac, phone };
  }

  it("refuses the second device's, which holds it and asks; the first device doesn't", async () => {
    const { server, mac, phone } = await twoFocuses();
    expect((await server.records()).map((held) => held.id)).toEqual([ID(1)]);
    const conflict = await readConflict(phone.open);
    expect(conflict?.that).toMatchObject({ id: ID(1), startedOn: "Mac", focusStart: iso(T0) });
    expect(conflict?.mine).toMatchObject({ id: ID(2), startedOn: "iPhone" });
    // Set aside, the Mac's isn't shown here: one Session runs on each device.
    expect((await phone.store.loadSessions()).map((session) => session.id)).toEqual([ID(2)]);
    expect(await readConflict(mac.open)).toBeNull();
    // Still held: a sync before the answer changes nothing.
    await syncOnce(phone.open, server.transport(() => true), ACCOUNT, T0 + 12 * MINUTE);
    expect((await server.records()).map((held) => held.id)).toEqual([ID(1)]);
    expect(await readConflict(phone.open)).not.toBeNull();
  });

  it("keeps that one: this device's is discarded and the other shows", async () => {
    const { server, transport, mac, phone } = await twoFocuses();
    expect(await resolveConflict(phone.open, "that", T0 + 12 * MINUTE)).toBe(true);
    expect(await readConflict(phone.open)).toBeNull();
    const sessions = await phone.store.loadSessions();
    expect(sessions.filter(running).map((session) => session.id)).toEqual([ID(1)]);
    expect(sessions.find((session) => session.id === ID(2))?.deletedAt).toBe(iso(T0 + 12 * MINUTE));
    await syncOnce(phone.open, transport, ACCOUNT, T0 + 13 * MINUTE);
    await syncOnce(mac.open, transport, ACCOUNT, T0 + 14 * MINUTE);
    expect((await server.records()).filter((held) => held.fields.endedAt === null).map((held) => held.id)).toEqual([ID(1)]);
    expect((await mac.store.loadSessions()).filter(running).map((session) => session.id)).toEqual([ID(1)]);
    // Answered once: settled, it isn't asked again.
    expect(await resolveConflict(phone.open, "this", T0 + 15 * MINUTE)).toBe(false);
  });

  it("keeps this one: the other device's is discarded, and every device shows this one", async () => {
    const { server, transport, mac, phone } = await twoFocuses();
    await resolveConflict(phone.open, "this", T0 + 12 * MINUTE);
    await syncOnce(phone.open, transport, ACCOUNT, T0 + 13 * MINUTE);
    const records = await server.records();
    expect(records.find((held) => held.id === ID(1))?.fields.deletedAt).toBe(iso(T0 + 12 * MINUTE));
    expect(records.find((held) => held.id === ID(2))?.fields.endedAt).toBeNull();
    await syncOnce(mac.open, transport, ACCOUNT, T0 + 14 * MINUTE);
    const onMac = await mac.store.loadSessions();
    expect(onMac.filter(running).map((session) => session.id)).toEqual([ID(2)]);
    expect(onMac.find((session) => session.id === ID(1))?.deletedAt).not.toBeNull();
  });

  it("asks too when the other Focus was pulled before this one was refused (a Focus started while a sync ran)", async () => {
    const server = fakeServer();
    const transport = server.transport(() => true);
    const mac = device();
    const phone = device();
    const [macFocus] = applyAction("startFocus", [], DEFAULT_SETTINGS, T0, () => ID(1), { startedOn: "Mac" })!;
    await mac.store.commit(null, [macFocus]);
    await syncOnce(mac.open, transport, ACCOUNT, T0 + MINUTE);
    // The check before starting timed out: the phone's Focus starts after
    // that sync sent its changes and before its pull lands with the Mac's.
    const [phoneFocus] = applyAction("startFocus", [], DEFAULT_SETTINGS, T0 + 2 * MINUTE, () => ID(2), { startedOn: "iPhone" })!;
    let started = false;
    const racing: typeof transport = {
      push: (records) => transport.push(records),
      async pull(after, limit) {
        if (!started) {
          started = true;
          expect(await phone.store.commit(null, [phoneFocus])).toBe(true);
        }
        return transport.pull(after, limit);
      },
    };
    await syncOnce(phone.open, racing, ACCOUNT, T0 + 2 * MINUTE);

    expect((await server.records()).filter((held) => held.fields.endedAt === null).map((held) => held.id)).toEqual([ID(1)]);
    const conflict = await readConflict(phone.open);
    expect(conflict?.that).toMatchObject({ id: ID(1), startedOn: "Mac" });
    expect(conflict?.mine).toMatchObject({ id: ID(2) });
    expect((await phone.store.loadSessions()).filter(running).map((session) => session.id)).toEqual([ID(2)]);
    // Answered, it settles as any other.
    expect(await resolveConflict(phone.open, "that", T0 + 4 * MINUTE)).toBe(true);
    await syncOnce(phone.open, transport, ACCOUNT, T0 + 5 * MINUTE);
    expect((await phone.store.loadSessions()).filter(running).map((session) => session.id)).toEqual([ID(1)]);
    expect((await server.records()).filter((held) => held.fields.endedAt === null).map((held) => held.id)).toEqual([ID(1)]);
  });

  it("offers Undo only on the device that tapped", async () => {
    const server = fakeServer();
    const transport = server.transport(() => true);
    const mac = device();
    const phone = device();
    const [macFocus] = applyAction("startFocus", [], DEFAULT_SETTINGS, T0, () => ID(1))!;
    await mac.store.commit(null, [macFocus]);
    await syncOnce(mac.open, transport, ACCOUNT, T0 + MINUTE);
    await syncOnce(phone.open, transport, ACCOUNT, T0 + MINUTE);
    const tap = T0 + 20 * MINUTE;
    const [ended] = applyAction("takeBreak", [macFocus], DEFAULT_SETTINGS, tap, () => ID(2))!;
    await mac.store.commit(macFocus, [ended]);
    await syncOnce(mac.open, transport, ACCOUNT, tap + SECOND);
    await syncOnce(phone.open, transport, ACCOUNT, tap + SECOND);

    expect(deriveState(await mac.store.loadSessions(), DEFAULT_SETTINGS, tap + 2 * SECOND)).toMatchObject({ kind: "breakOffer", undoable: true });
    expect(deriveState(await phone.store.loadSessions(), DEFAULT_SETTINGS, tap + 2 * SECOND)).toMatchObject({ kind: "breakOffer", undoable: false });
  });

  it("asks nothing more once the other Focus ends before the answer", async () => {
    const { server, transport, mac, phone } = await twoFocuses();
    const [macFocus] = await mac.store.loadSessions();
    const [ended] = applyAction("takeBreak", [macFocus], DEFAULT_SETTINGS, T0 + 20 * MINUTE, () => ID(3))!;
    await mac.store.commit(macFocus, [ended]);
    const [closedNow] = applyAction("endSession", [ended], DEFAULT_SETTINGS, T0 + 21 * MINUTE, () => ID(3))!;
    await mac.store.commit(ended, [closedNow]);
    await syncOnce(mac.open, transport, ACCOUNT, T0 + 22 * MINUTE);
    await syncOnce(phone.open, transport, ACCOUNT, T0 + 23 * MINUTE);
    expect(await readConflict(phone.open)).toBeNull();
    // Both kept: the Mac's in History, the iPhone's running everywhere.
    await syncOnce(phone.open, transport, ACCOUNT, T0 + 24 * MINUTE);
    const records = await server.records();
    expect(records.map((held) => held.id).sort()).toEqual([ID(1), ID(2)]);
    expect(records.filter((held) => held.fields.endedAt === null).map((held) => held.id)).toEqual([ID(2)]);
    expect((await phone.store.loadSessions()).map((session) => session.id).sort()).toEqual([ID(1), ID(2)]);
  });

  it("lets the set-aside Focus into History when this device's ends in another window", async () => {
    const { transport, phone } = await twoFocuses();
    const [mine] = await phone.store.loadSessions();
    const [ended] = applyAction("takeBreak", [mine], DEFAULT_SETTINGS, T0 + 20 * MINUTE, () => ID(3))!;
    await phone.store.commit(mine, [ended]);
    const [closedNow] = applyAction("endSession", [ended], DEFAULT_SETTINGS, T0 + 21 * MINUTE, () => ID(3))!;
    await phone.store.commit(ended, [closedNow]);
    await syncOnce(phone.open, transport, ACCOUNT, T0 + 22 * MINUTE);
    expect(await readConflict(phone.open)).toBeNull();
    const sessions = await phone.store.loadSessions();
    expect(sessions.filter(running).map((session) => session.id)).toEqual([ID(1)]);
  });

  it("keeps a held Focus on signing out, and forgets the question", async () => {
    const { phone } = await twoFocuses();
    await clearHistory(phone.open);
    expect((await phone.store.loadSessions()).map((session) => session.id)).toEqual([ID(2)]);
    expect(await readConflict(phone.open)).toBeNull();
  });

  it("never shows a third device the held Focus", async () => {
    const { transport, phone } = await twoFocuses();
    const third = device();
    await syncOnce(third.open, transport, ACCOUNT, T0 + 12 * MINUTE);
    expect((await third.store.loadSessions()).map((session) => session.id)).toEqual([ID(1)]);
    expect(await readConflict(phone.open)).not.toBeNull();
  });
});

describe("signing in and out", () => {
  it("marks everything on the device to send, counting the Sessions it adds", async () => {
    const { store, open } = device();
    await store.edit(null, closed(ID(1), T0 - 120 * MINUTE));
    await store.edit(null, closed(ID(2), T0 - 60 * MINUTE));
    const gone = closed(ID(3), T0 - 300 * MINUTE);
    await store.edit(null, { ...gone, deletedAt: iso(T0), updatedAt: { ...gone.updatedAt, deletedAt: iso(T0) } });
    const settings = await store.loadSettings();
    const [running] = applyAction("startFocus", await store.loadSessions(), settings, T0, () => ID(4))!;
    await store.commit(null, [running]);
    await saveTag(store, tag(ID(9), "Email"));
    // An outbox cleared (an earlier sign-out): everything is marked again.
    const db = await open();
    await db.clear("outbox");
    expect(await markAll(open)).toBe(2);
    // The two closed Sessions, the deleted one and the tag; the open one waits.
    expect(await unsent(open)).toBe(4);
  });

  it("sends History made before sync on the account's first sync, once", async () => {
    const server = fakeServer();
    const transport = server.transport(() => true);
    const { store, open } = device();
    // Signed in before this version: Sessions and a tag stored, nothing in the outbox.
    await store.edit(null, closed(ID(1), T0 - 120 * MINUTE));
    await saveTag(store, tag(ID(9), "Email"));
    const db = await open();
    await db.clear("outbox");
    expect(await unsent(open)).toBe(0);

    await syncOnce(open, transport, ACCOUNT, T0);
    expect((await server.records()).map((held) => held.id).sort()).toEqual([ID(1), ID(9)]);
    expect(await unsent(open)).toBe(0);
    // Joined: the next sync sends nothing.
    const sent: number[] = [];
    await syncOnce(open, { ...transport, push: (records) => (sent.push(records.length), transport.push(records)) }, ACCOUNT, T0);
    expect(sent).toEqual([]);
    expect(await db.get("sync", "state")).toMatchObject({ account: ACCOUNT });
  });

  it("clears the History on signing out, keeping an open Session and the settings", async () => {
    const server = fakeServer();
    const { store, open } = device();
    await store.edit(null, closed(ID(1), T0 - 120 * MINUTE));
    await saveTag(store, tag(ID(9), "Email"));
    await store.saveSettings({ breakRatio: 4 }, T0);
    await syncOnce(open, server.transport(() => true), ACCOUNT, T0);
    const settings = await store.loadSettings();
    const [running] = applyAction("startFocus", await store.loadSessions(), settings, T0, () => ID(4))!;
    await store.commit(null, [running]);
    await clearHistory(open);
    expect((await store.loadSessions()).map((s) => s.id)).toEqual([ID(4)]);
    expect(await loadTags(store)).toEqual([]);
    expect((await store.loadSettings()).breakRatio).toBe(4);
    expect(await (await open()).get("sync", "state")).toBeUndefined();
    expect(await unsent(open)).toBe(0);
    // Signing in again takes the History back from the account.
    await syncOnce(open, server.transport(() => true), ACCOUNT, T0);
    expect((await store.loadSessions()).map((s) => s.id).sort()).toEqual([ID(1), ID(4)]);
    expect((await loadTags(store)).map(tagRecord)).toHaveLength(1);
  });

  it("keeps on signing out what the account doesn't hold yet, marked to join it next time", async () => {
    const server = fakeServer();
    const { store, open } = device();
    await store.edit(null, closed(ID(1), T0 - 120 * MINUTE));
    await syncOnce(open, server.transport(() => true), ACCOUNT, T0);
    // Made, or changed in another window, after the last send.
    await store.edit(null, closed(ID(2), T0 - 60 * MINUTE));
    await saveTag(store, tag(ID(9), "Email"));
    await clearHistory(open);
    expect((await store.loadSessions()).map((s) => s.id)).toEqual([ID(2)]);
    expect((await loadTags(store)).map((t) => t.id)).toEqual([ID(9)]);
    expect(await unsent(open)).toBe(2);
    await syncOnce(open, server.transport(() => true), ACCOUNT, T0);
    expect((await server.records()).map((held) => held.id).sort()).toEqual([ID(1), ID(2), ID(9)]);
  });

  it("keeps on signing out the tags a kept Session uses, marked with it", async () => {
    const server = fakeServer();
    const { store, open } = device();
    await saveTag(store, tag(ID(9), "Email"));
    await saveTag(store, tag(ID(8), "Calls"));
    const settings = await store.loadSettings();
    const [running] = applyAction("startFocus", await store.loadSessions(), settings, T0, () => ID(4))!;
    await store.commit(null, [{ ...running, tagIds: [ID(8)] }]);
    await syncOnce(open, server.transport(() => true), ACCOUNT, T0);
    // Made after the last send.
    await store.edit(null, { ...closed(ID(2), T0 - 60 * MINUTE), tagIds: [ID(9)] });
    await clearHistory(open);
    // The unsent Session's tag, and the running Session's, both synced before.
    expect((await loadTags(store)).map((t) => t.id).sort()).toEqual([ID(8), ID(9)]);
    expect(await unsent(open)).toBe(1);
    await syncOnce(open, server.transport(() => true), ACCOUNT, T0);
    // The running Session went with the first sync (#45).
    expect((await server.records()).map((held) => held.id).sort()).toEqual([ID(8), ID(2), ID(4), ID(9)].sort());
  });

  it("finishes on the next sync a sign-out the page didn't live to finish", async () => {
    const server = fakeServer();
    const { store, open } = device();
    await store.edit(null, closed(ID(1), T0 - 120 * MINUTE));
    await syncOnce(open, server.transport(() => true), ACCOUNT, T0);
    // Signed out (no identity), but History wasn't cleared.
    const db = await open();
    await updateDevice(open, () => ({ identity: null }));
    expect(await syncNow(open)).toBe("signedOut");
    expect(await store.loadSessions()).toEqual([]);
    expect(await db.get("sync", "state")).toBeUndefined();
  });

  it("keeps everything on signing out when the device never joined the account", async () => {
    const { store, open } = device();
    // Signed in before sync, and no sync since (offline, or the session couldn't be refreshed).
    await store.edit(null, closed(ID(1), T0 - 120 * MINUTE));
    await saveTag(store, tag(ID(9), "Email"));
    const db = await open();
    await db.clear("outbox");
    await clearHistory(open);
    expect((await store.loadSessions()).map((s) => s.id)).toEqual([ID(1)]);
    expect((await loadTags(store)).map((t) => t.id)).toEqual([ID(9)]);
    expect(await unsent(open)).toBe(2);
  });
});
