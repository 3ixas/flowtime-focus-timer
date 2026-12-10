// History sync in the browser (#44): the signed-in account's records over
// Supabase's REST API, run when the app opens or comes back, when it goes
// online, a moment after each change, the moment Realtime says another
// device changed something (#45, `live.ts`), before a Focus starts, and
// every few minutes while open. Loaded with the timer's sheets, not on the
// timer route's first load.
import { exclusive, usableIdentity } from "@/lib/alerts/client";
import { alertsChanged, type DeviceStore, readDevice, SIGNED_OUT, updateDevice } from "@/lib/alerts/device";
import { fromBase64Url } from "@/lib/base64url";
import { OUTBOX_CHANGED, type OutboxChange, outboxChanged } from "@/lib/store/outbox";
import { type Live, watchAccount } from "./live";
import type { RemoteRecord, SyncRecord } from "./merge";
import {
  clearHistory,
  markAll,
  push,
  resolveConflict,
  syncOnce,
  type Transport,
  unsent,
} from "./sync";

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
/** How often an open app looks for other devices' changes, besides the live view. */
const PULL_EVERY_MS = 5 * 60_000;
/** How long a Focus waits to start while the server is asked whether one is running already. */
export const BEFORE_FOCUS_MS = 1500;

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
      // The Sessions it refused: each would run while another of the account's runs.
      const refused: unknown = response.status === 204 ? [] : await response.json().catch(() => []);
      return Array.isArray(refused) ? refused.filter((id): id is string => typeof id === "string") : [];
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

/**
 * The signed-in account's token (refreshed, and kept, near expiry) and id;
 * null when signed out. `check` asks the server whether the account is still
 * there, whatever the token's expiry. An account the server no longer has
 * (deleted on another device, or its session ended) signs this device out.
 */
async function signedIn(open: DeviceStore, { check = false } = {}): Promise<{ token: string; account: string } | null> {
  return exclusive(async () => {
    const { identity } = await readDevice(open);
    if (!identity?.email) return null;
    const usable = await usableIdentity(identity, { check });
    if (!usable) {
      await updateDevice(open, () => SIGNED_OUT);
      alertsChanged();
      return null;
    }
    if (usable !== identity) await updateDevice(open, () => ({ identity: usable }));
    return { token: usable.accessToken, account: accountId(usable.accessToken) };
  });
}

/**
 * A sign-out the page didn't live to finish (closed, or suspended, between
 * dropping the identity and clearing History) is finished on the next sync:
 * no account, yet the device still holds the account's History. So is one
 * the server made, by deleting the account or ending its session.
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

/** The last sync's outcome in this window, and the account it synced. */
let last: { result: SyncResult; account?: string } | null = null;

async function syncAccount(open: DeviceStore, check: boolean): Promise<{ result: SyncResult; account?: string }> {
  try {
    return await alone(async () => {
      const account = await signedIn(open, { check });
      if (!account) {
        await finishSigningOut(open);
        return { result: "signedOut" as const };
      }
      if (await syncOnce(open, restTransport(account.token), account.account, Date.now())) historyChanged();
      return { result: "synced" as const, account: account.account };
    });
  } catch (error) {
    console.error("Couldn't sync History", error);
    return { result: "failed" };
  }
}

/** Sends this device's changes and takes the account's; `check` first asks whether the account is still there. */
export async function syncNow(open: DeviceStore, { check = false } = {}): Promise<SyncResult> {
  last = await syncAccount(open, check);
  return last.result;
}

/**
 * Before a Focus starts, signed in and online: a sync, so a Session already
 * running on another device shows instead of a second one starting. Waits
 * at most BEFORE_FOCUS_MS; a server that can't answer by then doesn't hold
 * up the Focus, which starts as it would offline (and is asked about if
 * another turns out to be running).
 */
export async function checkBeforeFocus(open: DeviceStore): Promise<void> {
  if (last?.result === "signedOut" || (typeof navigator !== "undefined" && navigator.onLine === false)) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([syncNow(open), new Promise((resolve) => (timer = setTimeout(resolve, BEFORE_FOCUS_MS)))]);
  clearTimeout(timer);
}


/** Keeps one of two running Focuses ("that": the account's; "this": this device's) and discards the other. */
export async function settleConflict(open: DeviceStore, keep: "that" | "this"): Promise<void> {
  if (await alone(() => resolveConflict(open, keep, Date.now()))) outboxChanged({ now: true });
  historyChanged();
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
  let live: Live | null = null;
  // The next sync asks the server whether the account is still there: on
  // opening, on coming back on screen, after a failed sync, and when another
  // device deleted it.
  let check = true;
  /** Watches the account signed in now (none: stops watching). */
  const follow = (account: string | null) => {
    if (stopped || live?.account === account) return;
    live?.stop();
    live = null;
    if (account && SUPABASE_URL && SUPABASE_KEY) {
      live = watchAccount({
        url: SUPABASE_URL,
        key: SUPABASE_KEY,
        account,
        token: async () => (await signedIn(open))?.token ?? null,
        onChange: () => run(),
        onDeleted: () => {
          check = true;
          run();
        },
      });
    }
  };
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
        const checking = check;
        check = false;
        const result = await syncNow(open, { check: checking });
        if (result === "failed" && !stopped) {
          check = true;
          retry = setTimeout(run, RETRY_MS);
        }
        if (result !== "failed") follow(last?.account ?? null);
      } while (again && !stopped);
    })().finally(() => (running = null));
  };
  /** Sends a tap on the timer at once; edits, which come in runs (a Note typed), a moment later. */
  const later = (event: Event) => {
    clearTimeout(soon);
    if ((event as CustomEvent<OutboxChange>).detail?.now) run();
    else soon = setTimeout(run, SEND_AFTER_MS);
  };
  const shown = () => {
    if (document.visibilityState !== "visible") return;
    live?.wake();
    check = true;
    run();
  };
  const every = setInterval(shown, PULL_EVERY_MS);
  run();
  window.addEventListener(OUTBOX_CHANGED, later);
  window.addEventListener("online", run);
  window.addEventListener("focus", shown);
  document.addEventListener("visibilitychange", shown);
  return () => {
    stopped = true;
    live?.stop();
    live = null;
    clearTimeout(soon);
    clearTimeout(retry);
    clearInterval(every);
    window.removeEventListener(OUTBOX_CHANGED, later);
    window.removeEventListener("online", run);
    window.removeEventListener("focus", shown);
    document.removeEventListener("visibilitychange", shown);
  };
}
