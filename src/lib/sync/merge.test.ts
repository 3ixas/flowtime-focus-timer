import { describe, expect, it } from "vitest";
import { adoptRemote, type Fields, sameFields, serverMerge } from "./merge";

const at = (minute: number) => new Date(Date.UTC(2026, 11, 10, 9, minute)).toISOString();
const record = (fields: Record<string, unknown>, stamps: Record<string, string>): Fields => ({ fields, stamps });

describe("the server's merge", () => {
  it("takes a field only from a later edit", () => {
    const held = record({ note: "held", intention: "kept" }, { note: at(5), intention: at(5) });
    const merged = serverMerge(held, record({ note: "later", intention: "earlier" }, { note: at(6), intention: at(4) }));
    expect(merged).toEqual(record({ note: "later", intention: "kept" }, { note: at(6), intention: at(5) }));
  });

  it("keeps what it holds when two edits have the same time", () => {
    const held = record({ note: "first" }, { note: at(5) });
    expect(serverMerge(held, record({ note: "second" }, { note: at(5) }))).toEqual(held);
  });

  it("lets a delete win over no delete, whatever the times", () => {
    const held = record({ deletedAt: null }, { deletedAt: at(9) });
    const merged = serverMerge(held, record({ deletedAt: at(1) }, { deletedAt: at(1) }));
    expect(merged.fields.deletedAt).toBe(at(1));
    const deleted = record({ deletedAt: at(1) }, { deletedAt: at(1) });
    expect(serverMerge(deleted, record({ deletedAt: null }, { deletedAt: at(9) }))).toEqual(deleted);
  });

  it("keeps the first delete it took", () => {
    const deleted = record({ deletedAt: at(3) }, { deletedAt: at(3) });
    expect(serverMerge(deleted, record({ deletedAt: at(7) }, { deletedAt: at(7) }))).toEqual(deleted);
  });

  it("takes a new record whole, and a field it lacks", () => {
    const incoming = record({ note: "x" }, { note: at(1) });
    expect(serverMerge(null, incoming)).toEqual(incoming);
    expect(serverMerge(record({}, {}), record({ chime: false }, {}))).toEqual(record({ chime: false }, {}));
  });

  it("lets any edit beat a field never edited", () => {
    const held = record({ breakRatio: 4 }, {});
    expect(serverMerge(held, record({ breakRatio: 6 }, { breakRatio: at(0) })).fields.breakRatio).toBe(6);
    expect(serverMerge(held, record({ breakRatio: 6 }, {})).fields.breakRatio).toBe(4);
  });
});

describe("a device's merge of the server's record", () => {
  it("takes the server's value unless the device's edit is later", () => {
    const local = record({ note: "mine", intention: "old" }, { note: at(8), intention: at(2) });
    const merged = adoptRemote(local, record({ note: "theirs", intention: "new" }, { note: at(4), intention: at(3) }));
    expect(merged).toEqual(record({ note: "mine", intention: "new" }, { note: at(8), intention: at(3) }));
  });

  it("takes the server's value when the times are the same, as the server kept it", () => {
    const merged = adoptRemote(record({ note: "mine" }, { note: at(5) }), record({ note: "kept" }, { note: at(5) }));
    expect(merged.fields.note).toBe("kept");
  });

  it("takes the server's delete, and keeps its own delete over none", () => {
    expect(adoptRemote(record({ deletedAt: at(4) }, { deletedAt: at(4) }), record({ deletedAt: at(2) }, { deletedAt: at(2) })).fields.deletedAt).toBe(at(2));
    expect(adoptRemote(record({ deletedAt: null }, { deletedAt: at(9) }), record({ deletedAt: at(2) }, { deletedAt: at(2) })).fields.deletedAt).toBe(at(2));
    const mine = record({ deletedAt: at(2) }, { deletedAt: at(2) });
    expect(adoptRemote(mine, record({ deletedAt: null }, { deletedAt: at(9) }))).toEqual(mine);
  });

  it("ends where the server ends, after the device sends what it kept", () => {
    const local = record({ note: "mine", tagIds: ["a"] }, { note: at(8), tagIds: at(1) });
    const remote = record({ note: "theirs", tagIds: ["b"] }, { note: at(4), tagIds: at(3) });
    const device = adoptRemote(local, remote);
    const server = serverMerge(remote, device);
    expect(sameFields(adoptRemote(device, server), server)).toBe(true);
    expect(server).toEqual(record({ note: "mine", tagIds: ["b"] }, { note: at(8), tagIds: at(3) }));
  });
});

describe("sameFields", () => {
  it("compares values (arrays by content) and times", () => {
    expect(sameFields(record({ tagIds: ["a"] }, { tagIds: at(1) }), record({ tagIds: ["a"] }, { tagIds: at(1) }))).toBe(true);
    expect(sameFields(record({ tagIds: ["a"] }, { tagIds: at(1) }), record({ tagIds: ["a"] }, { tagIds: at(2) }))).toBe(false);
    expect(sameFields(record({ note: null }, {}), record({ note: "x" }, {}))).toBe(false);
  });
});
