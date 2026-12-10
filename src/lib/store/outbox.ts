// The outbox: changes made on this device that the server hasn't taken yet,
// sent in order when online. History sync (#44) puts every change here and
// sends it; until then nothing does, so it stays empty. Signing out reads it
// first: whatever it still holds would be lost.
import type { DeviceStore } from "@/lib/alerts/device";

/** One change waiting to be sent. The sync slice adds what it changes. */
export interface OutboxEntry {
  /** Client-generated: sending it twice is harmless. */
  id: string;
  /** When the change was made, ISO. */
  madeAt: string;
}

/** Sends what the outbox holds, as far as the server takes it. Nothing sends until History sync (#44). */
export async function flushOutbox(): Promise<void> {}

/** How many changes the server hasn't taken yet. */
export async function unsentChanges(open: DeviceStore): Promise<number> {
  return (await open()).count("outbox");
}

/** Drops every change still waiting: signing out anyway. */
export async function clearOutbox(open: DeviceStore): Promise<void> {
  await (await open()).clear("outbox");
}
