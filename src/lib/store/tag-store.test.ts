import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { openDB } from "idb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@/lib/session/engine";
import { createTag, renameTag, type Tag } from "@/lib/session/tags";
import { openLocalStore } from "./local-store";
import { loadTags, removeTag, saveTag, untilWritten } from "./tag-store";

const T0 = Date.parse("2026-12-06T10:00:00Z");
const iso = (time: number) => new Date(time).toISOString();

function session(id: string, tagIds: string[], extra: Partial<Session> = {}): Session {
  return {
    id,
    focusStart: iso(T0 - 3_600_000),
    focusEnd: iso(T0 - 1_800_000),
    breakRatio: 5,
    breakStart: null,
    breakPlannedEnd: null,
    breakEnd: null,
    endedAt: iso(T0 - 1_800_000),
    checkInAnsweredAt: null,
    intention: null,
    note: null,
    tagIds,
    origin: "timer",
    updatedAt: { tagIds: iso(T0 - 3_600_000) },
    deletedAt: null,
    lastSeenAt: iso(T0 - 1_800_000),
    ...extra,
  };
}

const made = (name: string, id: string, at = T0): Tag => {
  const result = createTag([], id, name, at);
  if (!("tag" in result)) throw new Error("not made");
  return result.tag;
};

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

describe("the tags object store", () => {
  it("is added to a version 1 database without losing its Sessions or settings", async () => {
    const v1 = await openDB("flowtime", 1, {
      upgrade(database) {
        database.createObjectStore("sessions", { keyPath: "id" });
        database.createObjectStore("settings");
      },
    });
    await v1.put("sessions", session("s1", []));
    await v1.put("settings", { breakRatio: 3, checkInMinutes: 60, chime: false }, "settings");
    v1.close();

    const store = openLocalStore();
    expect((await store.loadSessions()).map((s) => s.id)).toEqual(["s1"]);
    expect((await store.loadSettings()).breakRatio).toBe(3);
    expect(await loadTags(store)).toEqual([]);
  });

  it("keeps tags by id, and a later rename wins over an older write of the same tag", async () => {
    const store = openLocalStore();
    const writing = made("Writing", "a");
    await saveTag(store, writing);
    const renamed = renameTag([writing], "a", "Drafting", T0 + 1000);
    if (!("tag" in renamed) || !renamed.tag) throw new Error("not renamed");
    await saveTag(store, renamed.tag);
    // A window that never saw the rename writes the tag as it knew it.
    await saveTag(store, writing);
    expect((await loadTags(store)).map((t) => t.name)).toEqual(["Drafting"]);
  });

  it("refuses a name another window took meanwhile, ignoring case, for a new tag or a rename", async () => {
    const store = openLocalStore();
    expect(await saveTag(store, made("Writing", "a"))).toBe(true);
    // Another window, which hadn't seen "Writing", makes or renames to it.
    expect(await saveTag(store, made("writing", "b"))).toBe(false);
    expect(await saveTag(store, made("Admin", "c"))).toBe(true);
    const renamed = renameTag([made("Admin", "c")], "c", "WRITING", T0 + 1000);
    if (!("tag" in renamed) || !renamed.tag) throw new Error("not renamed");
    expect(await saveTag(store, renamed.tag)).toBe(false);
    expect((await loadTags(store)).map((t) => t.name).sort()).toEqual(["Admin", "Writing"]);
  });

  it("deletes a tag as a tombstone and takes it off every Session in one go", async () => {
    const store = openLocalStore();
    await saveTag(store, made("Writing", "a"));
    await saveTag(store, made("Admin", "b"));
    await store.commit(null, [session("s1", ["a", "b"])]);
    await store.edit(null, session("s2", ["a"], { focusStart: iso(T0 - 7_200_000), focusEnd: iso(T0 - 5_400_000), endedAt: iso(T0 - 5_400_000) }));

    await removeTag(store, "a", T0 + 1000);

    const tags = await loadTags(store);
    expect(tags.find((t) => t.id === "a")).toMatchObject({ deletedAt: iso(T0 + 1000) });
    const sessions = await store.loadSessions();
    expect(Object.fromEntries(sessions.map((s) => [s.id, s.tagIds]))).toEqual({ s1: ["b"], s2: [] });
    // A delete still wins over a window writing the tag as it knew it.
    await saveTag(store, made("Writing", "a"));
    expect((await loadTags(store)).find((t) => t.id === "a")?.deletedAt).toBe(iso(T0 + 1000));
  });

  it("lets a delete win over a later rename, whichever is written first", async () => {
    const store = openLocalStore();
    const writing = made("Writing", "a");
    await saveTag(store, writing);
    const renamed = renameTag([writing], "a", "Drafting", T0 + 5000);
    if (!("tag" in renamed) || !renamed.tag) throw new Error("not renamed");
    await saveTag(store, renamed.tag);
    // A delete made earlier elsewhere, arriving after the rename.
    await saveTag(store, { ...writing, deletedAt: iso(T0 + 1000), updatedAt: { ...writing.updatedAt, deletedAt: iso(T0 + 1000) } });
    const [stored] = await loadTags(store);
    expect([stored.name, stored.deletedAt]).toEqual(["Drafting", iso(T0 + 1000)]);
  });

  it("lets a delete win even when its stamp is older than the stored tag's (a clock set back)", async () => {
    const store = openLocalStore();
    const writing = made("Writing", "a");
    await saveTag(store, writing);
    const skewed = iso(T0 - 60_000);
    await saveTag(store, { ...writing, deletedAt: skewed, updatedAt: { ...writing.updatedAt, deletedAt: skewed } });
    expect((await loadTags(store))[0].deletedAt).toBe(skewed);
  });

  it("keeps the tag off when a window that hadn't seen the delete edits that Session's Note", async () => {
    const store = openLocalStore();
    await saveTag(store, made("Writing", "a"));
    const basis = session("s1", ["a"]);
    await store.commit(null, [basis]);
    await removeTag(store, "a", T0 + 1000);
    const noted: Session = { ...basis, note: "Done", updatedAt: { ...basis.updatedAt, note: iso(T0 + 2000) } };
    expect(await store.edit(basis, noted)).toBe("merged");
    const [stored] = await store.loadSessions();
    expect([stored.note, stored.tagIds]).toEqual(["Done", []]);
  });
});

describe("untilWritten", () => {
  it("tries a failed write again until it lands, never dropping it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let calls = 0;
    await untilWritten(async () => {
      calls += 1;
      if (calls < 3) throw new Error("database closed");
    }, 1);
    expect(calls).toBe(3);
  });
});
