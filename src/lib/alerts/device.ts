// What this device keeps about Alerts, in the local store's `device` store.
// Alerts are per device: none of this syncs.
import type { IDBPDatabase } from "idb";
import type { FlowtimeDB } from "@/lib/store/local-store";
import type { PendingAlert } from "./plan";

/** This device's identity with Supabase: anonymous (for Alerts), or the account signed in. */
export interface Identity {
  accessToken: string;
  refreshToken: string;
  /** When the access token expires, ms. */
  expiresAt: number;
  /** The account's email: present only when signed in, absent for an anonymous identity. */
  email?: string;
}

/** An Alert that didn't reach this device: its kind and its time. */
export interface MissedAlert {
  kind: "breakEnd" | "checkIn" | "test";
  at: string;
}

export interface AlertsDevice {
  /** The first-run offer was answered here: turned on, skipped or denied. */
  offered: boolean;
  /** Alerts are on for this device. */
  on: boolean;
  /** Turned off in Settings: a choice, so the start screen doesn't offer them back. */
  turnedOff: boolean;
  /**
   * The identity holding this device's push subscription: anonymous, or the
   * account once signed in (it has an email then).
   */
  identity: Identity | null;
  /** That subscription's endpoint: its sends can be looked up after the browser has lost it. */
  endpoint: string | null;
  /** The Break-end Alert this device last asked the server for. */
  pending: PendingAlert | null;
  /** The Check-in this device last asked the server for. */
  checkIn: PendingAlert | null;
  /**
   * Alerts are on but can't reach this device: permission withdrawn, or the
   * subscription gone or dead. Found by the launch check or a refused
   * schedule; cleared by turning Alerts back on.
   */
  broken: boolean;
  /** Sends up to this time, ISO, were looked at for one that didn't arrive. */
  sendsSeen: string | null;
  /** The newest of those that didn't, until the next Focus starts from where it is said. */
  missed: MissedAlert | null;
  /** The "Allow Flowtime in your Focus modes" step was shown. */
  focusStep: boolean;
  /**
   * The month's Alerts reached the ceiling (#48): other people's Alerts are
   * paused until this date, "2027-01-01" (the month's start, UTC). Set by a
   * refused schedule; cleared by one that lands.
   */
  paused: string | null;
}

export const NO_ALERTS: AlertsDevice = {
  offered: false,
  on: false,
  turnedOff: false,
  identity: null,
  endpoint: null,
  pending: null,
  checkIn: null,
  broken: false,
  sendsSeen: null,
  missed: null,
  focusStep: false,
  paused: null,
};

/** What signing out leaves of this device's Alerts, and an account deleted or ended elsewhere: device-only mode. */
export const SIGNED_OUT: Partial<AlertsDevice> = {
  identity: null,
  on: false,
  broken: false,
  turnedOff: false,
  endpoint: null,
  pending: null,
  checkIn: null,
  sendsSeen: null,
  missed: null,
  paused: null,
};

/** Alerts changed for this device in this window (Settings, the launch check): read them again. */
export const ALERTS_CHANGED = "flowtime-alerts";
/** Announces a change to this device's Alerts; `resync` when the pending Alerts were forgotten and should be asked for again. */
export const alertsChanged = ({ resync = false } = {}) =>
  window.dispatchEvent(new CustomEvent<AlertsChange>(ALERTS_CHANGED, { detail: { resync } }));
export interface AlertsChange {
  resync: boolean;
}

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
