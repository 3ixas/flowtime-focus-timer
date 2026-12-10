// The local store: IndexedDB through `idb`, this device's source of truth.
// Sessions and tags are kept by id; settings are one record; `device` holds
// what stays with this device (Alerts, the identity); `outbox` holds the
// records changed since the server last took them (outbox.ts), marked in the
// same transaction as each write; `sync` holds how far this device has
// pulled the account's changes (`src/lib/sync`).

import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import {
  currentSession,
  DEFAULT_SETTINGS,
  keptStored,
  landEdit,
  type Landed,
  mergeSession,
  overlapping,
  rebaseEdit,
  samePhase,
  type Session,
  type Settings,
} from "@/lib/session/engine";
import type { Tag } from "@/lib/session/tags";
import type { AlertsDevice } from "@/lib/alerts/device";
import type { RemoteRecord, StoredSettings } from "@/lib/sync/merge";
import { mark, outboxChanged, type OutboxEntry, outboxKey } from "./outbox";

export const DB_NAME = "flowtime";
const DB_VERSION = 5;
export const SETTINGS_KEY = "settings";

/** How far this device has pulled the account's changes. */
export interface SyncState {
  /** The account's user id: another account starts from the beginning. */
  account: string;
  /** The last change pulled, in the server's order. */
  cursor: number;
  /** This device's running Session, refused by the server: another of the account's runs (#45). */
  held?: string;
  /** That other Session, as the server holds it, set aside until the person chooses which to keep. */
  conflict?: RemoteRecord;
}

export interface FlowtimeDB extends DBSchema {
  sessions: { key: string; value: Session };
  settings: { key: string; value: StoredSettings };
  tags: { key: string; value: Tag };
  device: { key: "alerts"; value: AlertsDevice };
  outbox: { key: string; value: OutboxEntry };
  sync: { key: "state"; value: SyncState };
}

export interface LocalStore {
  loadSessions(): Promise<Session[]>;
  /**
   * Writes `sessions` only if the stored open Session still matches `basis`,
   * the open Session the change was made from (null: none was open). Checked
   * and written in one transaction, so a window acting on a stale screen can't
   * open a second Session over another window's. Each write is merged field
   * by field with the stored record, so it can't revert a field another
   * window changed later. Returns false when what is stored now differs from
   * what the caller wrote, so it re-reads: another window changed the phase
   * first (the write is refused, except an edit to the Intention or the Note,
   * which lands on that Session with its phase kept), or the merge kept
   * another window's newer edit.
   */
  commit(basis: Session | null, sessions: readonly Session[]): Promise<boolean>;
  /**
   * Writes an edit to one Session (from the Break offer or History), made
   * from `basis`, the copy it was made from (null: an added Session). Read
   * and written in one transaction, landed by `landEdit`. Anything but
   * "written" means what is stored differs from what was written, so the
   * caller re-reads.
   */
  edit(basis: Session | null, write: Session): Promise<Landed>;
  loadSettings(): Promise<Settings>;
  /** Writes a change to the settings, each changed field stamped at `now` for sync. */
  saveSettings(change: Partial<Settings>, now: number): Promise<void>;
  /** The database, for what loads later: the tags (`tag-store.ts`) and Alerts. */
  database?(): Promise<IDBPDatabase<FlowtimeDB>>;
}

/** `name`: another database, for a simulated device in tests. */
export function openLocalStore(name = DB_NAME): LocalStore {
  let db: Promise<IDBPDatabase<FlowtimeDB>> | null = null;
  const connect = () => {
    if (db) return db;
    const opening = openDB<FlowtimeDB>(name, DB_VERSION, {
      upgrade(database, from) {
        if (from < 1) {
          database.createObjectStore("sessions", { keyPath: "id" });
          database.createObjectStore("settings");
        }
        if (from < 2) database.createObjectStore("tags", { keyPath: "id" });
        if (from < 3) database.createObjectStore("device");
        if (from < 4) database.createObjectStore("outbox", { keyPath: "id" });
        if (from < 5) database.createObjectStore("sync");
      },
      // Another window needs a newer version: step aside so its upgrade can run.
      blocking() {
        void opening.then((database) => database.close());
        db = null;
      },
      // The browser closed the connection (iOS can, for a suspended app): reopen next time.
      terminated() {
        db = null;
      },
    });
    opening.catch(() => {
      if (db === opening) db = null;
    });
    db = opening;
    return opening;
  };

  return {
    database: connect,
    async loadSessions() {
      return (await connect()).getAll("sessions");
    },
    async commit(basis, sessions) {
      const tx = (await connect()).transaction(["sessions", "outbox"], "readwrite");
      const store = tx.objectStore("sessions");
      const outbox = tx.objectStore("outbox");
      const changed = mark(outbox, sessions.map((session) => outboxKey.session(session.id)));
      // The writes are queued straight from the read's result, while the
      // transaction is still active. `tx.done` is awaited alongside, so an
      // abort is reported once rather than also as an unhandled rejection.
      const writing = (async () => {
        const stored = await store.getAll();
        const byId = new Map(stored.map((session) => [session.id, session]));
        // Undo reopening a Focus across a Session another window added since
        // is refused like a phase change: its end is a phase field.
        const reopensOver = sessions.some(
          (session) => session.focusEnd === null && byId.get(session.id)?.focusEnd && overlapping(session, stored),
        );
        if (reopensOver || !samePhase(currentSession(stored), basis)) {
          // Another window changed the phase first. An edit to the Intention
          // or the Note still lands on that Session; anything else is refused.
          // Either way the caller re-reads to show what is stored.
          const rebased = sessions.map((session) => {
            const previous = byId.get(session.id);
            return previous ? rebaseEdit(previous, session, basis) : null;
          });
          if (rebased.every((session) => session !== null)) {
            await Promise.all(rebased.map((session) => store.put(session)));
          }
          return false;
        }
        let asWritten = true;
        await Promise.all(
          sessions.map((session) => {
            const previous = byId.get(session.id);
            if (!previous) return store.put(session);
            const merged = mergeSession(previous, session, basis);
            if (keptStored(merged, session)) asWritten = false;
            return store.put(merged);
          }),
        );
        return asWritten;
      })();
      // Marked even when nothing is written: sending a record unchanged is harmless.
      const [wrote] = await Promise.all([writing, changed, tx.done]);
      // A tap on the timer: every open device shows it within 2 seconds (#45).
      outboxChanged({ now: true });
      return wrote;
    },
    async edit(basis, write) {
      const tx = (await connect()).transaction(["sessions", "outbox"], "readwrite");
      const store = tx.objectStore("sessions");
      const writing = (async () => {
        const { record, landed } = landEdit(await store.getAll(), basis, write);
        if (record) await Promise.all([store.put(record), mark(tx.objectStore("outbox"), [outboxKey.session(record.id)])]);
        return landed;
      })();
      const [wrote] = await Promise.all([writing, tx.done]);
      outboxChanged();
      return wrote;
    },
    async loadSettings() {
      const stored = await (await connect()).get("settings", SETTINGS_KEY);
      // The edit times are sync's.
      return {
        breakRatio: stored?.breakRatio ?? DEFAULT_SETTINGS.breakRatio,
        checkInMinutes: stored?.checkInMinutes ?? DEFAULT_SETTINGS.checkInMinutes,
        chime: stored?.chime ?? DEFAULT_SETTINGS.chime,
      };
    },
    async saveSettings(change, now) {
      const tx = (await connect()).transaction(["settings", "outbox"], "readwrite");
      const store = tx.objectStore("settings");
      const writing = (async () => {
        const stored = await store.get(SETTINGS_KEY);
        const updatedAt = { ...stored?.updatedAt };
        for (const field of Object.keys(change) as (keyof Settings)[]) {
          // Later than the edit it replaces, even when a clock set back says otherwise.
          const previous = updatedAt[field];
          updatedAt[field] = new Date(previous === undefined ? now : Math.max(now, Date.parse(previous) + 1)).toISOString();
        }
        await Promise.all([
          store.put({ ...DEFAULT_SETTINGS, ...stored, ...change, updatedAt }, SETTINGS_KEY),
          mark(tx.objectStore("outbox"), [outboxKey.settings]),
        ]);
      })();
      await Promise.all([writing, tx.done]);
      outboxChanged();
    },
  };
}
