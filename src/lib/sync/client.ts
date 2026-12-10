// History sync in the browser (#44): the signed-in account's records over
// Supabase's REST API, run when the app opens or comes back, when it goes
// online, a moment after each change, and every few minutes while open.
// Loaded with the timer's sheets, not on the timer route's first load.
import { exclusive, usableIdentity } from "@/lib/alerts/client";
import { type DeviceStore, readDevice, updateDevice } from "@/lib/alerts/device";
import { fromBase64Url } from "@/lib/base64url";
import { OUTBOX_CHANGED } from "@/lib/store/outbox";
import type { RemoteRecord, SyncRecord } from "./merge";
import { clearHistory, markAll, push, syncOnce, type Transport, unsent } from "./sync";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

/** Announced in this window when sync changed what the device holds: read it again. */
export const HISTORY_CHANGED = "flowtime-history";
const historyChanged = () => {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(HISTORY_CHANGED));
};

/** How long after a change it is sent: changes made together go together. */
const SEND_AFTER_MS = 1000;
/** How soon a failed sync is tried again. */
const RETRY_MS = 30_000;
/** How often an open app looks for other devices' changes. */
const PULL_EVERY_MS = 5 * 60_000;

/** The server over Supabase's REST API, as the account. */
export function restTransport(token: string, url = SUPABASE_URL!, key = SUPABASE_KEY!): Transport {
  const headers = { apikey: key, Authorization: `Bearer ${token}` };
  return {
    async push(records: readonly SyncRecord[]) {
      const response = await fetch(`${url}/rest/v1/rpc/push_records`, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ changes: records }),
      });
      if (!response.ok) throw new Error(`Couldn't send changes: ${response.status}`);
    },
    async pull(after: number, limit: number) {
      const query = `select=kind,id,fields,stamps,seq&seq=gt.${after}&order=seq.asc&limit=${limit}`;
      const response = await fetch(`${url}/rest/v1/records?${query}`, { headers });
      if (!response.ok) throw new Error(`Couldn't fetch changes: ${response.status}`);
      return (await response.json()) as RemoteRecord[];
    },
  };
}

/** The account's id, from its access token. */
export function accountId(token: string): string {
  const { sub } = JSON.parse(new TextDecoder().decode(fromBase64Url(token.split(".")[1] ?? ""))) as { sub?: unknown };
  if (typeof sub !== "string") throw new Error("The access token names no account");
  return sub;
}

/** The signed-in account's token (refreshed, and kept, near expiry) and id; null when signed out. */
async function signedIn(open: DeviceStore): Promise<{ token: string; account: string } | null> {
  return exclusive(async () => {
    const { identity } = await readDevice(open);
    if (!identity?.email) return null;
    const usable = await usableIdentity(identity);
    if (!usable) return null;
    if (usable !== identity) await updateDevice(open, () => ({ identity: usable }));
    return { token: usable.accessToken, account: accountId(usable.accessToken) };
  });
}

/**
 * A sign-out the page didn't live to finish (closed, or suspended, between
 * dropping the identity and clearing History) is finished on the next sync:
 * no account, yet the device still holds the account's History. So is an
 * account session the server ended, once the device is anonymous again.
 */
async function finishSigningOut(open: DeviceStore) {
  if ((await readDevice(open)).identity?.email) return;
  if ((await (await open()).get("sync", "state")) === undefined) return;
  await clearHistory(open);
  historyChanged();
}

/** Runs sync work in one window at a time: two would send the same changes twice and race on the cursor. */
async function alone<T>(work: () => Promise<T>): Promise<T> {
  if (typeof navigator === "undefined" || !navigator.locks) return work();
  let result: T;
  await navigator.locks.request("flowtime-sync", async () => {
    result = await work();
  });
  return result!;
}

export type SyncResult = "synced" | "signedOut" | "failed";

/** Sends this device's changes and takes the account's. */
export async function syncNow(open: DeviceStore): Promise<SyncResult> {
  try {
    return await alone(async () => {
      const account = await signedIn(open);
      if (!account) {
        await finishSigningOut(open);
        return "signedOut";
      }
      if (await syncOnce(open, restTransport(account.token), account.account, Date.now())) historyChanged();
      return "synced";
    });
  } catch (error) {
    console.error("Couldn't sync History", error);
    return "failed";
  }
}

/**
 * On signing in: this device's History joins the account, then syncs.
 * Returns how many Sessions it added once they are on the server, or 0.
 */
export async function joinHistory(open: DeviceStore): Promise<number> {
  const added = await markAll(open);
  const result = await syncNow(open);
  return result === "synced" && (await unsent(open)) === 0 ? added : 0;
}

/** Sends the outbox, as far as the server takes it; nothing when signed out. */
export async function flushOutbox(open: DeviceStore): Promise<void> {
  await alone(async () => {
    const account = await signedIn(open);
    if (account) await push(open, restTransport(account.token));
  });
}

/** How many changes the server hasn't taken yet. */
export const unsentChanges = (open: DeviceStore) => unsent(open);

/** On signing out: the device's History goes (the account holds it), apart from what the account doesn't hold yet. */
export async function signedOut(open: DeviceStore): Promise<void> {
  await alone(() => clearHistory(open));
  historyChanged();
}

/**
 * Keeps the device in sync while the app is open. Returns a stop function.
 * Nothing is sent or fetched while signed out.
 */
export function startSync(open: DeviceStore): () => void {
  let running: Promise<void> | null = null;
  let again = false;
  let stopped = false;
  let soon: ReturnType<typeof setTimeout> | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const run = () => {
    clearTimeout(soon);
    if (stopped) return;
    if (running) {
      again = true;
      return;
    }
    running = (async () => {
      do {
        again = false;
        clearTimeout(retry);
        const result = await syncNow(open);
        if (result === "failed" && !stopped) retry = setTimeout(run, RETRY_MS);
      } while (again && !stopped);
    })().finally(() => (running = null));
  };
  const later = () => {
    clearTimeout(soon);
    soon = setTimeout(run, SEND_AFTER_MS);
  };
  const shown = () => {
    if (document.visibilityState === "visible") run();
  };
  const every = setInterval(shown, PULL_EVERY_MS);
  run();
  window.addEventListener(OUTBOX_CHANGED, later);
  window.addEventListener("online", run);
  window.addEventListener("focus", shown);
  document.addEventListener("visibilitychange", shown);
  return () => {
    stopped = true;
    clearTimeout(soon);
    clearTimeout(retry);
    clearInterval(every);
    window.removeEventListener(OUTBOX_CHANGED, later);
    window.removeEventListener("online", run);
    window.removeEventListener("focus", shown);
    document.removeEventListener("visibilitychange", shown);
  };
}
