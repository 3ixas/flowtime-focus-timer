// The local store: IndexedDB through `idb`, this device's source of truth.
// Sessions and tags are kept by id; settings are one record; `device` holds
// what stays with this device (Alerts, the identity); `outbox` holds changes
// the server hasn't taken yet (outbox.ts). The sync slice adds the cursor.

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
import type { OutboxEntry } from "./outbox";

const DB_NAME = "flowtime";
const DB_VERSION = 4;
export const SETTINGS_KEY = "settings";

export interface FlowtimeDB extends DBSchema {
  sessions: { key: string; value: Session };
  settings: { key: string; value: Settings };
  tags: { key: string; value: Tag };
  device: { key: "alerts"; value: AlertsDevice };
  outbox: { key: string; value: OutboxEntry };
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
  saveSettings(settings: Settings): Promise<void>;
  /** The database, for what loads later: the tags (`tag-store.ts`) and Alerts. */
  database?(): Promise<IDBPDatabase<FlowtimeDB>>;
}

export function openLocalStore(): LocalStore {
  let db: Promise<IDBPDatabase<FlowtimeDB>> | null = null;
  const connect = () => {
    if (db) return db;
    const opening = openDB<FlowtimeDB>(DB_NAME, DB_VERSION, {
      upgrade(database, from) {
        if (from < 1) {
          database.createObjectStore("sessions", { keyPath: "id" });
          database.createObjectStore("settings");
        }
        if (from < 2) database.createObjectStore("tags", { keyPath: "id" });
        if (from < 3) database.createObjectStore("device");
        if (from < 4) database.createObjectStore("outbox", { keyPath: "id" });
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
      const tx = (await connect()).transaction("sessions", "readwrite");
      // The writes are queued straight from the read's result, while the
      // transaction is still active. `tx.done` is awaited alongside, so an
      // abort is reported once rather than also as an unhandled rejection.
      const writing = (async () => {
        const stored = await tx.store.getAll();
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
            await Promise.all(rebased.map((session) => tx.store.put(session)));
          }
          return false;
        }
        let asWritten = true;
        await Promise.all(
          sessions.map((session) => {
            const previous = byId.get(session.id);
            if (!previous) return tx.store.put(session);
            const merged = mergeSession(previous, session, basis);
            if (keptStored(merged, session)) asWritten = false;
            return tx.store.put(merged);
          }),
        );
        return asWritten;
      })();
      const [wrote] = await Promise.all([writing, tx.done]);
      return wrote;
    },
    async edit(basis, write) {
      const tx = (await connect()).transaction("sessions", "readwrite");
      const writing = (async () => {
        const { record, landed } = landEdit(await tx.store.getAll(), basis, write);
        if (record) await tx.store.put(record);
        return landed;
      })();
      const [wrote] = await Promise.all([writing, tx.done]);
      return wrote;
    },
    async loadSettings() {
      const stored = await (await connect()).get("settings", SETTINGS_KEY);
      return { ...DEFAULT_SETTINGS, ...stored };
    },
    async saveSettings(settings) {
      await (await connect()).put("settings", settings, SETTINGS_KEY);
    },
  };
}
