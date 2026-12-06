// What this device keeps about Alerts, in the local store's `device` store.
// Alerts are per device: none of this syncs.
import type { IDBPDatabase } from "idb";
import type { FlowtimeDB } from "@/lib/store/local-store";
import type { PendingAlert } from "./plan";

export interface Identity {
  accessToken: string;
  refreshToken: string;
  /** When the access token expires, ms. */
  expiresAt: number;
}

export interface AlertsDevice {
  /** The first-run offer was answered here: turned on, skipped or denied. */
  offered: boolean;
  /** Alerts are on for this device. */
  on: boolean;
  /** The anonymous identity holding this device's push subscription. */
  identity: Identity | null;
  /** The Break-end Alert this device last asked the server for. */
  pending: PendingAlert | null;
  /**
   * The last Break-end Alert this device cancelled. Its Break ended, so it is
   * never asked for again, however stale a window's view of the Sessions.
   */
  cancelled: PendingAlert | null;
}

export const NO_ALERTS: AlertsDevice = { offered: false, on: false, identity: null, pending: null, cancelled: null };

export type Database = IDBPDatabase<FlowtimeDB>;
/**
 * Opens the local store for each read or write, never a held connection: iOS
 * closes a suspended app's database, and the store reopens it on the next call.
 */
export type DeviceStore = () => Promise<Database>;

export async function readDevice(open: DeviceStore): Promise<AlertsDevice> {
  return { ...NO_ALERTS, ...(await (await open()).get("device", "alerts")) };
}

/** Changes the stored record in one transaction, so two windows can't undo each other's change. */
export async function updateDevice(
  open: DeviceStore,
  change: (device: AlertsDevice) => Partial<AlertsDevice>,
): Promise<AlertsDevice> {
  const tx = (await open()).transaction("device", "readwrite");
  const writing = (async () => {
    const device = { ...NO_ALERTS, ...(await tx.store.get("alerts")) };
    const next = { ...device, ...change(device) };
    await tx.store.put(next, "alerts");
    return next;
  })();
  const [next] = await Promise.all([writing, tx.done]);
  return next;
}
