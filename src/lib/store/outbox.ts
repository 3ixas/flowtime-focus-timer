// The outbox: the records changed on this device that the server hasn't
// taken yet. Every write to a Session, a tag or the settings marks its record
// here, in the same transaction, so no change can be missed; History sync
// (`src/lib/sync`) sends each marked record whole, and the server merges it
// field by field, so sending one twice is harmless. Kept small: it loads with
// the timer.

/** One record waiting to be sent, keyed by `outboxKey`. */
export interface OutboxEntry {
  /** `session:<id>`, `tag:<id>` or `settings`. */
  id: string;
  /** When it was last changed, ISO. */
  madeAt: string;
  /** Changes with each mark: a send clears the entry only if nothing changed the record since it was read. */
  version: string;
}

export const outboxKey = {
  session: (id: string) => `session:${id}`,
  tag: (id: string) => `tag:${id}`,
  settings: "settings",
} as const;

/** Announced in this window after a write marked the outbox, so sync can send it. */
export const OUTBOX_CHANGED = "flowtime-outbox";

/** Marks records as changed, in the caller's transaction. */
export function mark(outbox: { put(entry: OutboxEntry): Promise<unknown> }, keys: readonly string[]) {
  const madeAt = new Date().toISOString();
  return Promise.all(keys.map((id) => outbox.put({ id, madeAt, version: crypto.randomUUID() })));
}

/** What the hint says: `now` for a tap on the timer, which other devices should show at once. */
export interface OutboxChange {
  now: boolean;
}

export function outboxChanged({ now = false } = {}) {
  // Only a hint to send soon (sync also runs on its own): it must never fail
  // the write that made it, wherever the store runs.
  try {
    window.dispatchEvent(new CustomEvent<OutboxChange>(OUTBOX_CHANGED, { detail: { now } }));
  } catch {}
}
