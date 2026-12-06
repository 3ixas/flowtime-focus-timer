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
}

export const NO_ALERTS: AlertsDevice = { offered: false, on: false, identity: null, pending: null };

export type Database = IDBPDatabase<FlowtimeDB>;

export async function readDevice(db: Database): Promise<AlertsDevice> {
  return { ...NO_ALERTS, ...(await db.get("device", "alerts")) };
}

/** Changes the stored record in one transaction, so two windows can't undo each other's change. */
export async function updateDevice(
  db: Database,
  change: (device: AlertsDevice) => Partial<AlertsDevice>,
): Promise<AlertsDevice> {
  const tx = db.transaction("device", "readwrite");
  const writing = (async () => {
    const device = { ...NO_ALERTS, ...(await tx.store.get("alerts")) };
    const next = { ...device, ...change(device) };
    await tx.store.put(next, "alerts");
    return next;
  })();
  const [next] = await Promise.all([writing, tx.done]);
  return next;
}
