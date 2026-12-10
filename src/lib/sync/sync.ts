// History sync (#44): the device's side, over the local store and a
// transport to the server. Signed in, every record the outbox marks is sent
// whole as an idempotent upsert keyed by its client-generated id; the server
// merges it field by field (`merge.ts`). The device then pulls the records
// changed since its cursor and merges each onto its own copy. Sessions,
// tags and the account's settings sync; Alerts stay with the device.
//
// A running Session syncs like any other, so it shows on every open device
// (#45). One Session runs per person: the server refuses a Session that
// would run while another of the account's runs. The device it refused
// holds its own, and sets the other aside, unseen, until the person chooses
// which to keep; every other device sees only the one the server holds.
import type { IDBPDatabase, IDBPTransaction } from "idb";
import { DEFAULT_SETTINGS, edit, type Session } from "@/lib/session/engine";
import { deleteTag, type Tag } from "@/lib/session/tags";
import { type FlowtimeDB, SETTINGS_KEY, type SyncState } from "@/lib/store/local-store";
import { mark, type OutboxEntry, outboxKey } from "@/lib/store/outbox";
import {
  adoptRemote,
  type Fields,
  type RemoteRecord,
  sameFields,
  sessionFrom,
  sessionRecord,
  settingsFrom,
  settingsRecord,
  type SyncRecord,
  tagFrom,
  tagRecord,
} from "./merge";

export type Database = IDBPDatabase<FlowtimeDB>;
export type Open = () => Promise<Database>;

/** The server, as sync sees it. */
export interface Transport {
  /**
   * Upserts records, each merged onto the server's copy. Returns the ids of
   * the Sessions it refused: each would run while another of the account's
   * runs. Throws when the server didn't take them.
   */
  push(records: readonly SyncRecord[]): Promise<string[]>;
  /** The account's records changed after `after`, in order, at most `limit`. */
  pull(after: number, limit: number): Promise<RemoteRecord[]>;
}

export const PUSH_BATCH = 200;
export const PULL_PAGE = 500;

/** A Session still running: neither ended nor deleted. One per person. */
export const running = (session: Pick<Session, "endedAt" | "deletedAt">) => session.endedAt === null && session.deletedAt === null;

/** A record of a running Session. */
const runningRecord = (record: Fields & { kind: string }) =>
  record.kind === "session" && record.fields.endedAt == null && record.fields.deletedAt == null;

type Waiting = { entry: OutboxEntry; record: SyncRecord };

/** The outbox's records ready to send, and the entries whose record is gone. */
async function waiting(db: Database): Promise<{ ready: Waiting[]; gone: OutboxEntry[] }> {
  const tx = db.transaction(["outbox", "sessions", "tags", "settings"], "readonly");
  const entries = await tx.objectStore("outbox").getAll();
  const ready: Waiting[] = [];
  const gone: OutboxEntry[] = [];
  await Promise.all(
    entries.map(async (entry) => {
      if (entry.id === outboxKey.settings) {
        const settings = await tx.objectStore("settings").get(SETTINGS_KEY);
        if (settings) ready.push({ entry, record: settingsRecord(settings) });
        else gone.push(entry);
        return;
      }
      const [kind, id] = [entry.id.slice(0, entry.id.indexOf(":")), entry.id.slice(entry.id.indexOf(":") + 1)];
      if (kind === "session") {
        const session = await tx.objectStore("sessions").get(id);
        if (!session) gone.push(entry);
        else ready.push({ entry, record: sessionRecord(session) });
      } else if (kind === "tag") {
        const tag = await tx.objectStore("tags").get(id);
        if (tag) ready.push({ entry, record: tagRecord(tag) });
        else gone.push(entry);
      } else {
        gone.push(entry);
      }
    }),
  );
  await tx.done;
  // In the order they were made: an interrupted send has sent the oldest.
  ready.sort((a, b) => a.entry.madeAt.localeCompare(b.entry.madeAt));
  return { ready, gone };
}

/** Clears outbox entries, each only if nothing marked its record again since it was read. */
async function clear(db: Database, entries: readonly OutboxEntry[]) {
  if (entries.length === 0) return;
  const tx = db.transaction("outbox", "readwrite");
  await Promise.all([
    ...entries.map(async (entry) => {
      if ((await tx.store.get(entry.id))?.version === entry.version) await tx.store.delete(entry.id);
    }),
    tx.done,
  ]);
}

/**
 * How many changes the server hasn't taken yet. A running Session isn't one:
 * it stays on the device when signing out.
 */
export async function unsent(open: Open): Promise<number> {
  return (await waiting(await open())).ready.filter(({ record }) => !runningRecord(record)).length;
}

/**
 * Sends the outbox, oldest first. Throws when a send fails: what is unsent
 * stays marked. A Session the server refused stays marked too, and is held:
 * another of the account's Sessions is running.
 */
export async function push(open: Open, transport: Transport): Promise<number> {
  const db = await open();
  const { ready, gone } = await waiting(db);
  await clear(db, gone);
  const refused = new Set<string>();
  for (let start = 0; start < ready.length; start += PUSH_BATCH) {
    const batch = ready.slice(start, start + PUSH_BATCH);
    const held = new Set((await transport.push(batch.map(({ record }) => record))).map((id) => id.toLowerCase()));
    for (const id of held) refused.add(id);
    await clear(
      db,
      batch.filter(({ record }) => !(record.kind === "session" && held.has(record.id.toLowerCase()))).map(({ entry }) => entry),
    );
  }
  await hold(db, ready, refused);
  return ready.length - refused.size;
}

/**
 * Records which of this device's Sessions the server refused, if one: it is
 * held, so the next pull that brings the account's running Session sets that
 * one aside and the person is asked. A push that sent the held Session and
 * had it taken ends the hold.
 */
async function hold(db: Database, sent: readonly Waiting[], refused: ReadonlySet<string>) {
  const tx = db.transaction(["sessions", "sync"], "readwrite");
  const syncState = tx.objectStore("sync");
  const work = (async () => {
    const state = await syncState.get("state");
    if (!state) return;
    const [refusedId] = refused;
    const wasSent = sent.some(({ record }) => record.kind === "session" && record.id === state.held);
    const held = refusedId ?? (wasSent ? undefined : state.held);
    if (held === state.held) return;
    const next: SyncState = { ...state, held };
    if (held === undefined) delete next.held;
    else if (!next.conflict) {
      // The account's running Session may be here already: pulled before
      // this device's own was refused (a Focus started while a sync ran).
      // It waits aside for the person's choice, as `apply` sets it aside.
      const sessions = tx.objectStore("sessions");
      const other = (await sessions.getAll()).find((session) => session.id !== held && running(session));
      if (other) {
        next.conflict = { ...sessionRecord(other), seq: state.cursor };
        await sessions.delete(other.id);
      }
    }
    await syncState.put(next, "state");
  })();
  await Promise.all([work, tx.done]);
}

const KINDS = new Set(["session", "tag", "settings"]);
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A pulled record in the shape sync expects. The server checks every record it takes; this guards the device. */
function wellFormed(row: RemoteRecord): boolean {
  if (!KINDS.has(row.kind) || typeof row.id !== "string" || !isObject(row.fields) || !isObject(row.stamps)) return false;
  if (row.kind === "session") return typeof row.fields.focusStart === "string" && Array.isArray(row.fields.tagIds);
  if (row.kind === "tag") return typeof row.fields.name === "string";
  return true;
}

type Outbox = { get(key: string): Promise<unknown>; put(entry: OutboxEntry): Promise<unknown> };

/** Marks a record the device holds a later edit of, so it is sent. */
async function keep(outbox: Outbox, key: string) {
  if (!(await outbox.get(key))) await mark(outbox, [key]);
}

/**
 * Merges pulled records onto the device's copies and moves the cursor past
 * them, in one transaction. Returns whether anything on the device changed.
 */
async function apply(db: Database, rows: readonly RemoteRecord[], account: string): Promise<boolean> {
  const tx = db.transaction(["sessions", "tags", "settings", "outbox", "sync"], "readwrite");
  const outbox = tx.objectStore("outbox");
  const syncState = tx.objectStore("sync");
  let changed = false;
  /** The merge of `row` onto `local`: written when it differs, sent back when the device's is later. */
  const merge = async (local: Fields, row: RemoteRecord, key: string, write: (merged: Fields) => Promise<unknown>) => {
    const merged = adoptRemote(local, row);
    if (!sameFields(merged, local)) {
      await write(merged);
      changed = true;
    }
    if (!sameFields(merged, row)) await keep(outbox, key);
  };
  const work = (async () => {
    const held = await syncState.get("state");
    const same = held?.account === account;
    /** The other device's running Session, set aside while this device's own is held. */
    let conflict = same ? held.conflict : undefined;
    const ownHeld = same && held.held ? await tx.objectStore("sessions").get(held.held) : undefined;
    const holding = ownHeld !== undefined && running(ownHeld);
    // This device's own Session ended or went (in another window): the one
    // set aside takes its place in History like any other pulled record.
    const queue = conflict && !holding ? [conflict, ...rows] : rows;
    if (conflict && !holding) {
      conflict = undefined;
      changed = true;
    }
    for (const row of queue) {
      if (!wellFormed(row)) {
        console.error("Skipped a record the server sent in an unknown shape", row.kind, row.id);
        continue;
      }
      if (row.kind === "session") {
        // While this device's running Session is held, the account's running
        // one waits aside for the person's choice: shown, it would make two.
        if (holding && row.id !== ownHeld.id && runningRecord(row)) {
          if (!conflict || conflict.id !== row.id || !sameFields(conflict, row)) changed = true;
          conflict = row;
          continue;
        }
        if (conflict?.id === row.id) {
          // It ended or was deleted: nothing to choose between any more.
          conflict = undefined;
          changed = true;
        }
        const sessions = tx.objectStore("sessions");
        const local = await sessions.get(row.id);
        if (!local) {
          await sessions.put(sessionFrom(row.id, row));
          changed = true;
        } else {
          await merge(sessionRecord(local), row, outboxKey.session(row.id), (merged) =>
            sessions.put(sessionFrom(row.id, merged, local)),
          );
        }
      } else if (row.kind === "tag") {
        const tags = tx.objectStore("tags");
        const local = await tags.get(row.id);
        if (!local) {
          await tags.put(tagFrom(row.id, row));
          changed = true;
        } else {
          await merge(tagRecord(local), row, outboxKey.tag(row.id), (merged) => tags.put(tagFrom(row.id, merged)));
        }
      } else {
        const settings = tx.objectStore("settings");
        const local = (await settings.get(SETTINGS_KEY)) ?? DEFAULT_SETTINGS;
        await merge(settingsRecord(local), row, outboxKey.settings, (merged) =>
          settings.put(settingsFrom(merged), SETTINGS_KEY),
        );
      }
    }
    const last = rows[rows.length - 1].seq;
    const next: SyncState = { account, cursor: same ? Math.max(held.cursor, last) : last };
    if (same && held.held) next.held = held.held;
    if (conflict) next.conflict = conflict;
    await syncState.put(next, "state");
  })();
  await Promise.all([work, tx.done]);
  return changed;
}

/**
 * Keeps deletes winning in storage after a pull. Two live tags with the same
 * name (made on two devices) become one: the one with the lower id stays.
 * A Session still holding a deleted tag (an edit to its tags that won over
 * the delete) holds instead the live tag of the same name, if there is one,
 * or loses it. Deleted Sessions are left alone. Returns whether anything
 * changed; each change is marked to send.
 */
export async function tidy(db: Database, now: number): Promise<boolean> {
  const tx = db.transaction(["tags", "sessions", "outbox"], "readwrite");
  const tagStore = tx.objectStore("tags");
  const sessionStore = tx.objectStore("sessions");
  const outbox = tx.objectStore("outbox");
  const work = (async () => {
    const [tags, sessions] = await Promise.all([tagStore.getAll(), sessionStore.getAll()]);
    const keys: string[] = [];
    const byName = new Map<string, Tag[]>();
    for (const tag of tags) {
      if (tag.deletedAt !== null) continue;
      const name = tag.name.toLocaleLowerCase();
      byName.set(name, [...(byName.get(name) ?? []), tag]);
    }
    const live = new Map<string, Tag>();
    const all = new Map(tags.map((tag) => [tag.id, tag]));
    for (const [name, named] of byName) {
      const [kept, ...others] = named.sort((a, b) => (a.id < b.id ? -1 : 1));
      live.set(name, kept);
      for (const other of others) {
        const tombstone = deleteTag([other], other.id, now)!;
        all.set(other.id, tombstone);
        await tagStore.put(tombstone);
        keys.push(outboxKey.tag(other.id));
      }
    }
    for (const session of sessions) {
      if (session.deletedAt !== null) continue;
      if (!session.tagIds.some((id) => all.get(id)?.deletedAt != null)) continue;
      const next: string[] = [];
      for (const id of session.tagIds) {
        const tag = all.get(id);
        const kept = tag?.deletedAt != null ? live.get(tag.name.toLocaleLowerCase())?.id : id;
        if (kept !== undefined && !next.includes(kept)) next.push(kept);
      }
      await sessionStore.put(edit(session, { tagIds: next }, now));
      keys.push(outboxKey.session(session.id));
    }
    await mark(outbox, keys);
    return keys.length > 0;
  })();
  const [changed] = await Promise.all([work, tx.done]);
  return changed;
}

/** Pulls every record changed since the cursor. Returns whether anything on the device changed. */
export async function pull(open: Open, transport: Transport, account: string, now: number): Promise<boolean> {
  const db = await open();
  let changed = false;
  let pulled = false;
  for (;;) {
    const state = await db.get("sync", "state");
    const rows = await transport.pull(state?.account === account ? state.cursor : 0, PULL_PAGE);
    if (rows.length === 0) break;
    pulled = true;
    if (await apply(db, rows, account)) changed = true;
    if (rows.length < PULL_PAGE) break;
  }
  if (pulled && (await tidy(db, now))) changed = true;
  return changed;
}

/**
 * Sends what this device changed, then takes what the others did, then sends
 * what the pull showed this device holds later edits of. Returns whether
 * anything on the device changed.
 */
export async function syncOnce(open: Open, transport: Transport, account: string, now: number): Promise<boolean> {
  await join(open, account);
  await push(open, transport);
  const changed = await pull(open, transport, account, now);
  await push(open, transport);
  return changed;
}

type MarkingTransaction = IDBPTransaction<FlowtimeDB, ("sessions" | "tags" | "settings" | "outbox" | "sync")[], "readwrite">;

/** Marks everything the device holds to send. Returns how many Sessions that adds to History (not deleted ones, nor one still running). */
async function markEverything(tx: MarkingTransaction): Promise<number> {
  const [sessions, tags, settings] = await Promise.all([
    tx.objectStore("sessions").getAll(),
    tx.objectStore("tags").getAll(),
    tx.objectStore("settings").get(SETTINGS_KEY),
  ]);
  await mark(tx.objectStore("outbox"), [
    ...sessions.map((session) => outboxKey.session(session.id)),
    ...tags.map((tag) => outboxKey.tag(tag.id)),
    ...(settings ? [outboxKey.settings] : []),
  ]);
  return sessions.filter((session) => session.deletedAt === null && session.endedAt !== null).length;
}

/**
 * Marks everything this device holds to send, on signing in: its History
 * joins the account. Returns how many Sessions that adds.
 */
export async function markAll(open: Open): Promise<number> {
  const tx = (await open()).transaction(["sessions", "tags", "settings", "outbox", "sync"], "readwrite");
  const [count] = await Promise.all([markEverything(tx), tx.done]);
  return count;
}

/**
 * The first sync for an account: whatever the device held before (made
 * before sync existed, or before this account signed in) joins it, and the
 * cursor starts, together. Later syncs leave it be.
 */
async function join(open: Open, account: string): Promise<void> {
  const db = await open();
  if ((await db.get("sync", "state"))?.account === account) return;
  const tx = db.transaction(["sessions", "tags", "settings", "outbox", "sync"], "readwrite");
  const work = (async () => {
    const state = tx.objectStore("sync");
    if ((await state.get("state"))?.account === account) return;
    await markEverything(tx);
    await state.put({ account, cursor: 0 }, "state");
  })();
  await Promise.all([work, tx.done]);
}

/**
 * Clears this device's History on signing out: the account holds it. What
 * the account doesn't hold yet stays, still marked, so nothing is lost, with
 * the tags it uses: the next sign-in marks everything, so it joins then. A Session
 * still open stays too, so signing out doesn't take away the timer; the
 * settings stay. The cursor goes. A device that never joined (signed in
 * before sync, and never synced since) keeps everything, marked. One
 * transaction, so a change saved in another window lands wholly before (and
 * stays, marked) or after.
 */
export async function clearHistory(open: Open): Promise<void> {
  const tx = (await open()).transaction(["sessions", "tags", "settings", "outbox", "sync"], "readwrite");
  const work = (async () => {
    const state = tx.objectStore("sync");
    if ((await state.get("state")) === undefined) {
      await markEverything(tx);
      return;
    }
    const sessions = tx.objectStore("sessions");
    const tags = tx.objectStore("tags");
    const [pending, held, labels] = await Promise.all([tx.objectStore("outbox").getAllKeys(), sessions.getAll(), tags.getAll()]);
    const unsentKeys = new Set<string>(pending);
    const kept = (session: Session) => running(session) || unsentKeys.has(outboxKey.session(session.id));
    const used = new Set(held.filter(kept).flatMap((session) => session.tagIds));
    await Promise.all([
      ...held.filter((session) => !kept(session)).map((session) => sessions.delete(session.id)),
      ...labels.filter((tag) => !unsentKeys.has(outboxKey.tag(tag.id)) && !used.has(tag.id)).map((tag) => tags.delete(tag.id)),
      state.clear(),
    ]);
  })();
  await Promise.all([work, tx.done]);
}

/** Two Focuses started offline: this device's own, and the one already running on the account. */
export interface Conflict {
  /** The account's running Session, started on another device. */
  that: Session;
  /** This device's, held back by the server. */
  mine: Session;
}

/** The choice to make, if this device's running Session is held while the account's runs. */
export async function readConflict(open: Open): Promise<Conflict | null> {
  const tx = (await open()).transaction(["sessions", "sync"], "readonly");
  const state = await tx.objectStore("sync").get("state");
  if (!state?.conflict || !state.held) return null;
  const mine = await tx.objectStore("sessions").get(state.held);
  const local = await tx.objectStore("sessions").get(state.conflict.id);
  await tx.done;
  if (!mine || !running(mine)) return null;
  return { mine, that: sessionFrom(state.conflict.id, local ? adoptRemote(sessionRecord(local), state.conflict) : state.conflict, local) };
}

/**
 * Settles a conflict: keeps the account's running Session ("that") or this
 * device's own ("this"); the other is discarded (deleted, as a discarded
 * Focus is). Both changes are marked to send: the server takes this
 * device's Session once the other is gone. Returns false when there was
 * nothing to settle any more (another window settled it, or it resolved).
 */
export async function resolveConflict(open: Open, keep: "that" | "this", now: number): Promise<boolean> {
  const tx = (await open()).transaction(["sessions", "outbox", "sync"], "readwrite");
  const sessions = tx.objectStore("sessions");
  const syncState = tx.objectStore("sync");
  const work = (async () => {
    const state = await syncState.get("state");
    const mine = state?.held ? await sessions.get(state.held) : undefined;
    if (!state?.conflict || !mine || !running(mine)) return false;
    const row = state.conflict;
    const local = await sessions.get(row.id);
    const that = sessionFrom(row.id, local ? adoptRemote(sessionRecord(local), row) : row, local);
    const at = new Date(now).toISOString();
    const discard = (session: Session) => edit(session, { deletedAt: at, endedAt: at }, now);
    const writes = keep === "that" ? [discard(mine), that] : [discard(that)];
    await Promise.all(writes.map((session) => sessions.put(session)));
    await mark(
      tx.objectStore("outbox"),
      writes.filter((session) => session !== that).map((session) => outboxKey.session(session.id)),
    );
    const next: SyncState = { ...state };
    delete next.conflict;
    await syncState.put(next, "state");
    return true;
  })();
  const [settled] = await Promise.all([work, tx.done]);
  return settled;
}
