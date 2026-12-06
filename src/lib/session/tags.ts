// Tags: light labels on Sessions, so insights can be split by kind of work.
// Pure and clock-injected, like the engine. A tag is stored like a Session:
// a client-generated id, per-field edit times for last-write-wins sync and a
// tombstone, so the sync slice can sync tags by the same rule. A Session
// holds the ids of its tags in `tagIds`, one field with one edit time.
// Loaded with the History sheet, not with the timer.

import { edit, type Session } from "./engine";

export interface Tag {
  /** Client-generated UUID. */
  id: string;
  name: string;
  /** Per-field edit time, for last-write-wins sync. */
  updatedAt: Partial<Record<TagField, string>>;
  /** Tombstone: a deleted tag is kept so the delete wins when synced. */
  deletedAt: string | null;
}

export type TagField = "name" | "deletedAt";

/** The longest tag name kept. */
export const TAG_MAX = 40;

export type TagProblem = "empty" | "taken";

const iso = (time: number) => new Date(time).toISOString();

/** A tag name as stored: one line, trimmed and capped, or null when empty. */
export function cleanTagName(text: string): string | null {
  const name = text.replace(/\s+/g, " ").trim().slice(0, TAG_MAX).trim();
  return name === "" ? null : name;
}

/** The tags not deleted, in name order. */
export function liveTags(tags: readonly Tag[]): Tag[] {
  return tags
    .filter((tag) => tag.deletedAt === null)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}

/** A live tag other than `except` already called `name`, ignoring case. */
function taken(tags: readonly Tag[], name: string, except?: string): boolean {
  const wanted = name.toLocaleLowerCase();
  return tags.some((tag) => tag.deletedAt === null && tag.id !== except && tag.name.toLocaleLowerCase() === wanted);
}

/** A new tag, or why it can't be made: no name, or a name already used. */
export function createTag(
  tags: readonly Tag[],
  id: string,
  text: string,
  now: number,
): { tag: Tag } | { problem: TagProblem } {
  const name = cleanTagName(text);
  if (name === null) return { problem: "empty" };
  if (taken(tags, name)) return { problem: "taken" };
  const at = iso(now);
  return { tag: { id, name, updatedAt: { name: at, deletedAt: at }, deletedAt: null } };
}

/**
 * A tag renamed at `now`; null when nothing changes or the tag is gone, or
 * why the name can't be used.
 */
export function renameTag(
  tags: readonly Tag[],
  id: string,
  text: string,
  now: number,
): { tag: Tag | null } | { problem: TagProblem } {
  const tag = tags.find((candidate) => candidate.id === id);
  if (!tag || tag.deletedAt !== null) return { tag: null };
  const name = cleanTagName(text);
  if (name === null) return { problem: "empty" };
  if (name === tag.name) return { tag: null };
  if (taken(tags, name, id)) return { problem: "taken" };
  return { tag: { ...tag, name, updatedAt: { ...tag.updatedAt, name: stamp(tag.updatedAt.name, now) } } };
}

/** The tag deleted at `now`: a tombstone. Null when it is gone already. */
export function deleteTag(tags: readonly Tag[], id: string, now: number): Tag | null {
  const tag = tags.find((candidate) => candidate.id === id);
  if (!tag || tag.deletedAt !== null) return null;
  const at = stamp(tag.updatedAt.deletedAt, now);
  return { ...tag, deletedAt: at, updatedAt: { ...tag.updatedAt, deletedAt: at } };
}

/**
 * The Sessions that held a deleted tag, with it taken off, stamped at `now`.
 * A deleted Session is left alone: nothing lands on it.
 */
export function withoutTag(sessions: readonly Session[], id: string, now: number): Session[] {
  return sessions
    .filter((session) => session.deletedAt === null && session.tagIds.includes(id))
    .map((session) => edit(session, { tagIds: session.tagIds.filter((tagId) => tagId !== id) }, now));
}

/**
 * Sets the tags of a Session whose Focus has ended. Only live tags are kept,
 * in name order. Returns the Session to write, or null when there is no such
 * Session or nothing changes.
 */
export function setTags(
  sessions: readonly Session[],
  tags: readonly Tag[],
  id: string,
  tagIds: readonly string[],
  now: number,
): Session | null {
  const session = sessions.find((candidate) => candidate.id === id);
  if (!session || session.deletedAt !== null || session.focusEnd === null) return null;
  const chosen = liveTags(tags)
    .filter((tag) => tagIds.includes(tag.id))
    .map((tag) => tag.id);
  // A tag deleted meanwhile stays off; one this device can't name yet is kept.
  const known = new Set(tags.map((tag) => tag.id));
  const kept = session.tagIds.filter((tagId) => !known.has(tagId));
  const next = [...chosen, ...kept];
  if (next.length === session.tagIds.length && next.every((tagId, i) => tagId === session.tagIds[i])) return null;
  return edit(session, { tagIds: next }, now);
}

/**
 * Chosen tag ids as stored: a new tag that wasn't stored because another
 * window had already stored its name (`refused`: its id → its name) becomes
 * the tag stored under that name, so the choice holds. Duplicates are dropped.
 */
export function storedTagIds(
  ids: readonly string[],
  tags: readonly Tag[],
  refused: ReadonlyMap<string, string>,
): string[] {
  const live = liveTags(tags);
  const stored: string[] = [];
  for (const id of ids) {
    const name = refused.get(id)?.toLocaleLowerCase();
    const found = name === undefined ? id : (live.find((tag) => tag.name.toLocaleLowerCase() === name)?.id ?? id);
    if (!stored.includes(found)) stored.push(found);
  }
  return stored;
}

/** The live tags of a Session, in name order. */
export function tagsOf(session: Session, tags: readonly Tag[]): Tag[] {
  return liveTags(tags).filter((tag) => session.tagIds.includes(tag.id));
}

/**
 * Names a tag id for the CSV: null for a deleted tag, undefined for one this
 * device doesn't hold.
 */
export function tagNamer(tags: readonly Tag[]): (id: string) => string | null | undefined {
  const names = new Map(tags.map((tag) => [tag.id, tag.deletedAt === null ? tag.name : null]));
  return (id) => names.get(id);
}

/** An edit time later than `previous`, even when a clock set back says otherwise. */
function stamp(previous: string | undefined, now: number): string {
  return previous === undefined || now > Date.parse(previous) ? iso(now) : iso(Date.parse(previous) + 1);
}
