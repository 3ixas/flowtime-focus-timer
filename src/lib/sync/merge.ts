// History sync's merge rules (#44), shared by the device and, in SQL, the
// server (`push_records` in the records migration). Pure.
//
// What syncs is a record: a Session, a tag or the account's settings, as its
// field values and the edit time of each field. Per field, the later edit
// wins; a delete always wins over no delete; adding is always safe. Two
// edits with the same edit time are settled by the server: it keeps the one
// it took first, and a device takes the server's. So every device ends with
// the value of the latest edit, the same everywhere.
import type { Session, SessionField, Settings } from "@/lib/session/engine";
import type { Tag } from "@/lib/session/tags";

export type RecordKind = "session" | "tag" | "settings";

/** A record's field values and each field's edit time (ISO). A field without one was never edited: it loses to any edit. */
export interface Fields {
  fields: Record<string, unknown>;
  stamps: Record<string, string>;
}

export interface SyncRecord extends Fields {
  kind: RecordKind;
  id: string;
}

/** A record as the server holds it, with its place in the order of changes. */
export interface RemoteRecord extends SyncRecord {
  seq: number;
}

/**
 * The fields that sync. `lastSeenAt` stays with the device: when it last saw
 * the Session running. `startedOn` is absent from Sessions made before it.
 */
export const SESSION_FIELDS = [
  "focusStart",
  "focusEnd",
  "breakRatio",
  "breakStart",
  "breakPlannedEnd",
  "breakEnd",
  "endedAt",
  "checkInAnsweredAt",
  "intention",
  "note",
  "tagIds",
  "origin",
  "deletedAt",
  "startedOn",
] as const satisfies readonly SessionField[];

export const TAG_FIELDS = ["name", "deletedAt"] as const satisfies readonly (keyof Tag)[];

export const SETTINGS_FIELDS = ["breakRatio", "checkInMinutes", "chime"] as const satisfies readonly (keyof Settings)[];

/** The one settings record of an account. */
export const SETTINGS_ID = "00000000-0000-0000-0000-000000000000";

/** Settings as stored on the device: with each field's edit time once it has been changed. */
export type StoredSettings = Settings & { updatedAt?: Partial<Record<keyof Settings, string>> };

function pick(source: object, names: readonly string[], stamps: Partial<Record<string, string>>): Fields {
  const fields: Record<string, unknown> = {};
  const picked: Record<string, string> = {};
  for (const name of names) {
    fields[name] = (source as Record<string, unknown>)[name];
    const stamp = stamps[name];
    if (stamp !== undefined) picked[name] = stamp;
  }
  return { fields, stamps: picked };
}

export const sessionRecord = (session: Session): SyncRecord => ({
  kind: "session",
  id: session.id,
  ...pick(session, SESSION_FIELDS, session.updatedAt),
});

export const tagRecord = (tag: Tag): SyncRecord => ({ kind: "tag", id: tag.id, ...pick(tag, TAG_FIELDS, tag.updatedAt) });

export const settingsRecord = (settings: StoredSettings): SyncRecord => ({
  kind: "settings",
  id: SETTINGS_ID,
  ...pick(settings, SETTINGS_FIELDS, settings.updatedAt ?? {}),
});

/** A Session from its record: `lastSeenAt` kept from the device's copy, or the latest time the record holds. */
export function sessionFrom(id: string, { fields, stamps }: Fields, local?: Session): Session {
  const synced = fields as unknown as Pick<Session, (typeof SESSION_FIELDS)[number]>;
  const lastSeenAt = local?.lastSeenAt ?? synced.endedAt ?? synced.focusEnd ?? synced.focusStart;
  const updatedAt: Session["updatedAt"] = { ...stamps };
  if (local?.updatedAt.lastSeenAt !== undefined) updatedAt.lastSeenAt = local.updatedAt.lastSeenAt;
  return { id, ...synced, tagIds: [...synced.tagIds], updatedAt, lastSeenAt };
}

export const tagFrom = (id: string, { fields, stamps }: Fields): Tag => ({
  id,
  ...(fields as unknown as Pick<Tag, (typeof TAG_FIELDS)[number]>),
  updatedAt: { ...stamps },
});

export const settingsFrom = ({ fields, stamps }: Fields): StoredSettings => ({
  ...(fields as unknown as Settings),
  updatedAt: { ...stamps },
});

const stampOf = (side: Fields, name: string) => side.stamps[name] ?? "";

function take(into: Fields, from: Fields, name: string) {
  into.fields[name] = from.fields[name];
  if (from.stamps[name] === undefined) delete into.stamps[name];
  else into.stamps[name] = from.stamps[name];
}

/**
 * Whether `incoming`'s value for a field replaces `held`'s. A delete beats
 * no delete whatever their times; between two deletes the one held stays.
 * Otherwise the later edit wins, and `ties` says who wins at the same time.
 */
function replaces(held: Fields, incoming: Fields, name: string, ties: boolean): boolean {
  if (!(name in held.fields)) return true;
  if (name === "deletedAt") {
    const heldDeleted = held.fields.deletedAt != null;
    const incomingDeleted = incoming.fields.deletedAt != null;
    if (heldDeleted || incomingDeleted) return !heldDeleted;
  }
  const heldAt = stampOf(held, name);
  const incomingAt = stampOf(incoming, name);
  return ties ? incomingAt >= heldAt : incomingAt > heldAt;
}

/**
 * The server's merge of a pushed record onto the one it holds (`held`, null
 * for a new record): a field is replaced only by a later edit, and a delete
 * it holds stays. The SQL in `push_records` does the same.
 */
export function serverMerge(held: Fields | null, incoming: Fields): Fields {
  if (!held) return { fields: { ...incoming.fields }, stamps: { ...incoming.stamps } };
  const merged: Fields = { fields: { ...held.fields }, stamps: { ...held.stamps } };
  for (const name of Object.keys(incoming.fields)) {
    if (replaces(held, incoming, name, false)) take(merged, incoming, name);
  }
  return merged;
}

/**
 * A device's merge of the server's record onto its own copy: the server's
 * value wins unless the device holds a later edit (which it then sends), and
 * the server's delete always wins, so every device ends with the server's.
 */
export function adoptRemote(local: Fields, remote: Fields): Fields {
  const merged: Fields = { fields: { ...local.fields }, stamps: { ...local.stamps } };
  for (const name of Object.keys(remote.fields)) {
    if (name === "deletedAt" && remote.fields.deletedAt != null) {
      // Between two deletes the server's stands: it holds the first it took.
      take(merged, remote, name);
    } else if (replaces(local, remote, name, true)) {
      take(merged, remote, name);
    }
  }
  return merged;
}

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Whether two records hold the same values and edit times. */
export function sameFields(a: Fields, b: Fields): boolean {
  const names = new Set([...Object.keys(a.fields), ...Object.keys(b.fields)]);
  for (const name of names) {
    if (!same(a.fields[name], b.fields[name]) || a.stamps[name] !== b.stamps[name]) return false;
  }
  return true;
}
