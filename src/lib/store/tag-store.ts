// The tags in the local store. Loaded with the History sheet, not with the
// timer: the timer's store only creates their object store.

import type { LocalStore } from "./local-store";
import { mark, outboxChanged, outboxKey } from "./outbox";
import { deleteTag, type Tag, type TagField, withoutTag } from "@/lib/session/tags";

const database = (store: LocalStore) => {
  if (!store.database) throw new Error("This store holds no tags");
  return store.database();
};

/** Per field, the later edit wins: a tag renamed in another window meanwhile keeps the later name. */
function mergeTag(stored: Tag | undefined, write: Tag): Tag {
  if (!stored) return write;
  const merged: Tag = { ...write, updatedAt: { ...write.updatedAt } };
  for (const field of Object.keys(stored.updatedAt) as TagField[]) {
    const storedAt = stored.updatedAt[field]!;
    const writeAt = write.updatedAt[field];
    if (writeAt !== undefined && writeAt >= storedAt) continue;
    (merged as unknown as Record<TagField, unknown>)[field] = stored[field];
    merged.updatedAt[field] = storedAt;
  }
  // Deletes win, whichever side made them and whenever.
  const deleted = [write, stored].find((tag) => tag.deletedAt !== null);
  if (deleted && merged.deletedAt === null) {
    merged.deletedAt = deleted.deletedAt;
    merged.updatedAt.deletedAt = deleted.updatedAt.deletedAt;
  }
  return merged;
}

export async function loadTags(store: LocalStore): Promise<Tag[]> {
  return (await database(store)).getAll("tags");
}

/**
 * Writes a new or renamed tag, merged field by field with what is stored.
 * Names are checked again against every stored tag in the same transaction:
 * another window may have taken the name since this one checked. Returns
 * false, writing nothing, when a live tag already has the name (ignoring case).
 */
export async function saveTag(store: LocalStore, write: Tag): Promise<boolean> {
  const tx = (await database(store)).transaction(["tags", "outbox"], "readwrite");
  const tags = tx.objectStore("tags");
  const writing = (async () => {
    const stored = await tags.getAll();
    const merged = mergeTag(
      stored.find((tag) => tag.id === write.id),
      write,
    );
    const name = merged.name.toLocaleLowerCase();
    const taken =
      merged.deletedAt === null &&
      stored.some((tag) => tag.id !== merged.id && tag.deletedAt === null && tag.name.toLocaleLowerCase() === name);
    if (taken) return false;
    await Promise.all([tags.put(merged), mark(tx.objectStore("outbox"), [outboxKey.tag(merged.id)])]);
    return true;
  })();
  const [written] = await Promise.all([writing, tx.done]);
  if (written) outboxChanged();
  return written;
}

/**
 * Deletes a tag and takes it off every Session, in one transaction, so no
 * Session keeps a tag that is gone. The Sessions are read in the same
 * transaction: another window's edit to their tags can't be overwritten.
 */
export async function removeTag(store: LocalStore, id: string, now: number): Promise<void> {
  const tx = (await database(store)).transaction(["tags", "sessions", "outbox"], "readwrite");
  const writing = (async () => {
    const tags = tx.objectStore("tags");
    const sessions = tx.objectStore("sessions");
    const [stored, all] = await Promise.all([tags.get(id), sessions.getAll()]);
    const tombstone = stored && deleteTag([stored], id, now);
    if (tombstone) await tags.put(tombstone);
    const untagged = withoutTag(all, id, now);
    await Promise.all([
      ...untagged.map((session) => sessions.put(session)),
      mark(tx.objectStore("outbox"), [
        ...(tombstone ? [outboxKey.tag(id)] : []),
        ...untagged.map((session) => outboxKey.session(session.id)),
      ]),
    ]);
  })();
  await Promise.all([writing, tx.done]);
  outboxChanged();
}

/** How long a failed tag write waits before it is tried again. */
export const RETRY_MS = 1000;

/**
 * Runs a write until it lands, as the timer does with Session writes: a
 * storage failure (iOS can close the database under a suspended app) only
 * delays the change, it never drops it.
 */
export async function untilWritten(run: () => Promise<unknown>, wait = RETRY_MS): Promise<void> {
  for (;;) {
    try {
      await run();
      return;
    } catch (error) {
      console.error("Couldn't save the tag; trying again", error);
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}
