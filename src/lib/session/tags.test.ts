import { describe, expect, it } from "vitest";
import type { Session } from "./engine";
import { cleanTagName, createTag, deleteTag, liveTags, renameTag, setTags, storedTagIds, tagNamer, tagsOf, withoutTag, type Tag } from "./tags";

const T0 = Date.parse("2026-12-06T10:00:00Z");
const iso = (time: number) => new Date(time).toISOString();

function tag(id: string, name: string, extra: Partial<Tag> = {}): Tag {
  return { id, name, updatedAt: { name: iso(T0), deletedAt: iso(T0) }, deletedAt: null, ...extra };
}

function session(id: string, extra: Partial<Session> = {}): Session {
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
    tagIds: [],
    origin: "timer",
    updatedAt: { tagIds: iso(T0 - 3_600_000) },
    deletedAt: null,
    lastSeenAt: iso(T0 - 1_800_000),
    ...extra,
  };
}

describe("cleanTagName", () => {
  it("keeps one trimmed line, capped at 40 characters", () => {
    expect(cleanTagName("  Deep   work \n")).toBe("Deep work");
    expect(cleanTagName("x".repeat(50))).toBe("x".repeat(40));
    expect(cleanTagName("   ")).toBeNull();
  });
});

describe("createTag", () => {
  it("makes a live tag with every field stamped, so sync can order it", () => {
    const made = createTag([], "t1", " Writing ", T0);
    expect(made).toEqual({
      tag: { id: "t1", name: "Writing", updatedAt: { name: iso(T0), deletedAt: iso(T0) }, deletedAt: null },
    });
  });

  it("refuses an empty name and one already used, ignoring case", () => {
    expect(createTag([], "t1", "  ", T0)).toEqual({ problem: "empty" });
    expect(createTag([tag("a", "Writing")], "t1", "writing", T0)).toEqual({ problem: "taken" });
  });

  it("allows the name of a deleted tag", () => {
    const gone = tag("a", "Writing", { deletedAt: iso(T0) });
    expect(createTag([gone], "t1", "Writing", T0)).toHaveProperty("tag.name", "Writing");
  });
});

describe("renameTag", () => {
  const tags = [tag("a", "Writing"), tag("b", "Admin")];

  it("renames, stamping only the name", () => {
    const result = renameTag(tags, "a", "Drafting", T0 + 1000);
    expect(result).toEqual({ tag: { ...tags[0], name: "Drafting", updatedAt: { name: iso(T0 + 1000), deletedAt: iso(T0) } } });
  });

  it("stamps a rename after the last one even when the clock was set back", () => {
    const result = renameTag(tags, "a", "Drafting", T0 - 60_000);
    expect(result).toHaveProperty("tag.updatedAt.name", iso(T0 + 1));
  });

  it("changes nothing for the same name or a deleted tag; refuses empty and taken names", () => {
    expect(renameTag(tags, "a", " Writing ", T0)).toEqual({ tag: null });
    expect(renameTag([tag("a", "Writing", { deletedAt: iso(T0) })], "a", "New", T0)).toEqual({ tag: null });
    expect(renameTag(tags, "a", "", T0)).toEqual({ problem: "empty" });
    expect(renameTag(tags, "a", "ADMIN", T0)).toEqual({ problem: "taken" });
  });

  it("lets a tag change only the case of its own name", () => {
    expect(renameTag(tags, "a", "writing", T0)).toHaveProperty("tag.name", "writing");
  });
});

describe("deleteTag and withoutTag", () => {
  it("leaves a tombstone", () => {
    const gone = deleteTag([tag("a", "Writing")], "a", T0 + 1000);
    expect(gone).toMatchObject({ deletedAt: iso(T0 + 1000), updatedAt: { deletedAt: iso(T0 + 1000) } });
    expect(deleteTag([gone!], "a", T0 + 2000)).toBeNull();
  });

  it("stamps a delete after the tag's last stamp even when the clock was set back", () => {
    expect(deleteTag([tag("a", "Writing")], "a", T0 - 60_000)?.deletedAt).toBe(iso(T0 + 1));
  });

  it("takes the tag off every Session that has it, stamping their tags, and leaves the rest", () => {
    const sessions = [
      session("s1", { tagIds: ["a", "b"] }),
      session("s2", { tagIds: ["b"] }),
      session("s3", { tagIds: ["a"], deletedAt: iso(T0) }),
      session("s4", { tagIds: ["a"] }),
    ];
    const changed = withoutTag(sessions, "a", T0 + 1000);
    expect(changed.map((s) => [s.id, s.tagIds, s.updatedAt.tagIds])).toEqual([
      ["s1", ["b"], iso(T0 + 1000)],
      ["s4", [], iso(T0 + 1000)],
    ]);
  });
});

describe("setTags", () => {
  const tags = [tag("a", "Writing"), tag("b", "Admin"), tag("c", "Old", { deletedAt: iso(T0) })];

  it("attaches and removes tags, in name order, stamping the field", () => {
    const sessions = [session("s1", { tagIds: ["a"] })];
    const written = setTags(sessions, tags, "s1", ["a", "b"], T0 + 1000);
    expect(written?.tagIds).toEqual(["b", "a"]);
    expect(written?.updatedAt.tagIds).toBe(iso(T0 + 1000));
    expect(setTags([written!], tags, "s1", [], T0 + 2000)?.tagIds).toEqual([]);
  });

  it("drops a deleted tag, keeps one this device doesn't know, and returns null when nothing changes", () => {
    const sessions = [session("s1", { tagIds: ["b", "elsewhere"] })];
    expect(setTags(sessions, tags, "s1", ["b", "c"], T0)).toBeNull();
    expect(setTags(sessions, tags, "s1", ["c"], T0)?.tagIds).toEqual(["elsewhere"]);
  });

  it("does nothing to a running Focus, a deleted Session or one that isn't there", () => {
    expect(setTags([session("s1", { focusEnd: null, endedAt: null })], tags, "s1", ["a"], T0)).toBeNull();
    expect(setTags([session("s1", { deletedAt: iso(T0) })], tags, "s1", ["a"], T0)).toBeNull();
    expect(setTags([], tags, "s1", ["a"], T0)).toBeNull();
  });

  it("leaves Sessions without tags working: an empty choice on an untagged Session changes nothing", () => {
    expect(setTags([session("s1")], tags, "s1", [], T0)).toBeNull();
  });
});

describe("storedTagIds", () => {
  it("turns a new tag refused for its name into the tag stored under it, dropping repeats", () => {
    const tags = [tag("a", "Writing"), tag("b", "Admin")];
    const refused = new Map([["mine", "writing"]]);
    expect(storedTagIds(["mine", "b"], tags, refused)).toEqual(["a", "b"]);
    expect(storedTagIds(["a", "mine"], tags, refused)).toEqual(["a"]);
    // Not yet read back, or the name is gone too: the id stays for setTags to judge.
    expect(storedTagIds(["mine"], [], refused)).toEqual(["mine"]);
    expect(storedTagIds(["x"], tags, new Map())).toEqual(["x"]);
  });
});

describe("reading tags", () => {
  const tags = [tag("b", "writing"), tag("a", "Admin"), tag("c", "Old", { deletedAt: iso(T0) })];

  it("lists live tags by name, ignoring case", () => {
    expect(liveTags(tags).map((t) => t.name)).toEqual(["Admin", "writing"]);
  });

  it("gives a Session its live tags", () => {
    expect(tagsOf(session("s1", { tagIds: ["c", "b", "x"] }), tags).map((t) => t.name)).toEqual(["writing"]);
  });

  it("names tags for the CSV: null when deleted, undefined when unknown", () => {
    const name = tagNamer(tags);
    expect([name("a"), name("c"), name("x")]).toEqual(["Admin", null, undefined]);
  });
});
