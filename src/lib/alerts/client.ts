// Alerts in the browser: turning them on (permission, push subscription, an
// anonymous identity behind invisible Turnstile) and keeping the server's
// pending Break-end Alert in step with the running Break. Loaded with the
// timer's sheets, never on the timer route's first load. Supabase is reached
// with plain requests: its client library stays on the server.
import { clockTime } from "@/lib/session/format";
import { type AlertsDevice, type DeviceStore, type Identity, readDevice, updateDevice } from "./device";
import { alertChange, type PendingAlert } from "./plan";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

/** A change that couldn't reach the server is tried again after this long. */
export const ALERT_RETRY_MS = 15_000;
/** A Turnstile check that hasn't answered by then (a challenge left untapped) fails. */
const TURNSTILE_TIMEOUT_MS = 60_000;
/** An access token this close to expiry is refreshed first. */
const REFRESH_EARLY_MS = 60_000;

/** This browser can receive Alerts, and this build can send them. */
export function alertsSupported(): boolean {
  return (
    // Every key, Turnstile's included: no identity is made without the bot check.
    !!(SUPABASE_URL && SUPABASE_KEY && VAPID_PUBLIC_KEY && TURNSTILE_SITE_KEY) &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

/** Opened from the Home Screen or the Dock, where push reaches a closed app. */
export function installedApp(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** The installed app's first open offers Alerts, once, where they can work. */
export function offerAlerts(device: AlertsDevice): boolean {
  return !device.offered && !device.on && installedApp() && alertsSupported();
}

// --- Identity -------------------------------------------------------------

interface AuthResponse {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

function identityFrom(response: AuthResponse, now = Date.now()): Identity {
  return {
    accessToken: response.access_token,
    refreshToken: response.refresh_token,
    expiresAt: now + response.expires_in * 1000,
  };
}

async function auth(path: string, body: object): Promise<Response> {
  return fetch(`${SUPABASE_URL}/auth/v1/${path}`, {
    method: "POST",
    headers: { apikey: SUPABASE_KEY!, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

declare global {
  interface Window {
    turnstile?: {
      render(container: HTMLElement, options: Record<string, unknown>): string;
      remove(widget: string): void;
    };
  }
}

let turnstileScript: Promise<void> | null = null;

/**
 * An invisible Turnstile token, which Supabase checks before an anonymous
 * sign-in. If Cloudflare needs a tap, its challenge shows in `host`: inside
 * the first-run dialog, since a modal dialog leaves the rest of the page inert.
 */
async function turnstileToken(host: HTMLElement = document.body): Promise<string | undefined> {
  if (!TURNSTILE_SITE_KEY) return undefined;
  turnstileScript ??= window.turnstile ? Promise.resolve() : new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      turnstileScript = null;
      reject(new Error("Turnstile didn't load"));
    };
    document.head.append(script);
  });
  await turnstileScript;
  const container = document.createElement("div");
  container.className = "turnstile";
  host.append(container);
  let widget: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<string>((resolve, reject) => {
      const fail = (why: string) => () => reject(new Error(`Turnstile ${why}`));
      timer = setTimeout(fail("timed out"), TURNSTILE_TIMEOUT_MS);
      widget = window.turnstile!.render(container, {
        sitekey: TURNSTILE_SITE_KEY,
        // Shown only if Cloudflare needs a tap to tell a person from a script.
        appearance: "interaction-only",
        callback: resolve,
        "error-callback": fail("failed"),
        "expired-callback": fail("expired"),
        "timeout-callback": fail("timed out"),
      });
    });
  } finally {
    clearTimeout(timer);
    if (widget !== undefined) window.turnstile?.remove(widget);
    container.remove();
  }
}

/** A new anonymous identity: it holds only this device's subscription and its pending Alert. */
async function createIdentity(host?: HTMLElement): Promise<Identity> {
  const captcha = await turnstileToken(host);
  const response = await auth("signup", { data: {}, gotrue_meta_security: { captcha_token: captcha } });
  if (!response.ok) throw new Error(`Anonymous sign-in failed: ${response.status}`);
  return identityFrom(await response.json());
}

/**
 * A fresh identity for this device, or null when the stored one is gone (the
 * server deletes identities unused for 30 days): the caller starts a new one.
 */
async function refreshed(identity: Identity): Promise<Identity | null> {
  const response = await auth("token?grant_type=refresh_token", { refresh_token: identity.refreshToken });
  if (response.status === 400 || response.status === 401 || response.status === 403) return null;
  if (!response.ok) throw new Error(`Refresh failed: ${response.status}`);
  return identityFrom(await response.json());
}

// --- Requests ---------------------------------------------------------------

async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.ready;
  return registration.pushManager.getSubscription();
}

function post(path: string, token: string, body: object) {
  return fetch(path, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/** Registers the subscription for an identity. */
async function register(identity: Identity, subscription: PushSubscription) {
  const response = await post("/api/alerts/subscription", identity.accessToken, subscription.toJSON());
  if (!response.ok) throw new Error(`Couldn't register the subscription: ${response.status}`);
}

/**
 * A usable access token: the stored one, refreshed near expiry, or a new
 * identity (with this device's subscription registered again) when the old
 * one is gone.
 */
async function accessToken(open: DeviceStore, force = false): Promise<string> {
  const { identity } = await readDevice(open);
  let next: Identity | null = identity;
  if (identity && (force || identity.expiresAt - REFRESH_EARLY_MS <= Date.now())) next = await refreshed(identity);
  if (!next) {
    const subscription = await currentSubscription();
    if (!subscription) throw new Error("No push subscription");
    next = await createIdentity();
    await register(next, subscription);
  }
  if (next !== identity) await updateDevice(open, () => ({ identity: next }));
  return next.accessToken;
}

/** A request as this device's identity, retried once with a fresh token if it was refused. */
async function request(open: DeviceStore, path: string, body: object): Promise<Response> {
  const response = await post(path, await accessToken(open), body);
  if (response.status !== 401) return response;
  return post(path, await accessToken(open, true), body);
}

/**
 * Runs `work` while no other window of the app does Alert work: two windows
 * on one device would otherwise each start an identity, or each schedule the
 * same Break. Browsers without Web Locks run it at once.
 */
async function exclusive<T>(work: () => Promise<T>): Promise<T> {
  if (!navigator.locks) return work();
  let result: T;
  await navigator.locks.request("flowtime-alerts", async () => {
    result = await work();
  });
  return result!;
}

// --- Turning on ---------------------------------------------------------------

/** The VAPID public key as bytes: not every Safari takes it as a string. */
function base64Url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export type TurnOn = "on" | "denied" | "failed";

/**
 * Turns Alerts on for this device. Call from the tap: Safari asks for
 * permission only during a gesture, so that comes first.
 */
export async function turnOnAlerts(open: DeviceStore, challengeHost?: HTMLElement): Promise<TurnOn> {
  try {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      await updateDevice(open, () => ({ offered: true, on: false }));
      return "denied";
    }
    return await exclusive(async () => {
      const registration = await navigator.serviceWorker.ready;
      const subscription =
        (await registration.pushManager.getSubscription()) ??
        (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64Url(VAPID_PUBLIC_KEY!) }));
      const { identity } = await readDevice(open);
      const usable = identity ? await refreshed(identity) : null;
      const next = usable ?? (await createIdentity(challengeHost));
      await register(next, subscription);
      await updateDevice(open, () => ({ offered: true, on: true, identity: next }));
      return "on" as const;
    });
  } catch (error) {
    console.error("Couldn't turn on Alerts", error);
    return "failed";
  }
}

/** "Not now" on the first-run offer: not offered again. */
export async function skipAlerts(open: DeviceStore) {
  await updateDevice(open, () => ({ offered: true }));
}

// --- The pending Break-end Alert ------------------------------------------------

/**
 * Keeps the server's pending Break-end Alert in step with the running Break:
 * starting a Break schedules it; ending it early, deleting or changing the
 * Session cancels it. Every window goes by the stored Sessions, read under a
 * lock once its own changes have reached the store, so no window acts on a
 * stale copy. One change at a time; one that can't reach the server is tried
 * again later.
 */
export function createBreakAlerts(open: DeviceStore, flushed: () => Promise<void>, now: () => number = Date.now) {
  let running: Promise<void> | null = null;
  let again = false;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  async function step(): Promise<boolean> {
    const database = await open();
    const [device, sessions] = await Promise.all([readDevice(open), database.getAll("sessions")]);
    if (!device.on) return false;
    const change = alertChange(sessions, device.pending, now());
    if (!change) return false;
    if ("forget" in change) {
      await setPending(change.forget, null);
      return true;
    }
    if ("cancel" in change) {
      const { sessionId, id: alertId } = change.cancel;
      const response = await request(open, "/api/alerts/cancel", { sessionId, alertId });
      if (!response.ok) throw new Error(`Couldn't cancel the Alert: ${response.status}`);
      await setPending(change.cancel, null);
      return true;
    }
    // Recorded before it is sent: if the answer is lost, the Alert may be on
    // the server, and ending the Break early must still cancel it.
    // Asked again, it keeps its id: a cancel names that one Alert, whichever
    // request reached the server.
    const { sessionId, at } = change.schedule;
    const earlier = device.pending;
    const same = earlier?.unconfirmed && earlier.sessionId === sessionId && earlier.at === at;
    const id = (same && earlier.id) || crypto.randomUUID();
    const asked = { id, sessionId, at, unconfirmed: true };
    if (!(await setPending(earlier, asked))) return true;
    const response = await request(open, "/api/alerts/break-end", {
      alertId: id,
      sessionId,
      at,
      endsAt: clockTime(Date.parse(at)),
    });
    // Refused, the server has none pending: it drops the earlier one first.
    // 409: no subscription left on the server. Alerts stopped working: that
    // line and its repair come with Alert health.
    // 429: this person scheduled too many Alerts this hour. Trying again
    // every few seconds won't change that; the next Session change will.
    if (response.status === 409 || response.status === 429) {
      await setPending(asked, null);
      return false;
    }
    // 410: the server has this id as cancelled (by the device, or because its
    // run didn't start). If this Break still wants an Alert, the next step asks
    // again under a new id; a request still on its way under this one can't
    // schedule anything.
    if (response.status === 410) return setPending(asked, { sessionId, at, unconfirmed: true });
    if (!response.ok) throw new Error(`Couldn't schedule the Alert: ${response.status}`);
    await setPending(asked, { id, sessionId, at });
    return true;
  }

  /** Records what was asked for, unless another window recorded something else meanwhile. */
  async function setPending(was: PendingAlert | null, next: PendingAlert | null): Promise<boolean> {
    let set = false;
    await updateDevice(open, (device) => {
      set =
        device.pending?.id === was?.id &&
        device.pending?.sessionId === was?.sessionId &&
        device.pending?.at === was?.at;
      return set ? { pending: next } : {};
    });
    return set;
  }

  function run(): Promise<void> {
    if (stopped) return Promise.resolve();
    // This run covers whatever the retry would have.
    if (retry) clearTimeout(retry);
    retry = null;
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      try {
        do {
          again = false;
          try {
            // This window's changes reach the store first: the store is what
            // every window goes by. While a write is still being tried, this waits.
            await flushed();
            if (stopped) break;
            if (again) continue;
            // Each change is followed by a fresh look, since the next may depend
            // on it; a few at most, so two windows can't keep each other going.
            // A change made meanwhile goes back to wait for it to land.
            await exclusive(async () => {
              for (let steps = 0; steps < 4 && !stopped && !again && (await step()); steps++);
            });
          } catch (error) {
            if (stopped) break;
            console.error("Alert change failed; trying again", error);
            // A change made meanwhile (Back to Focus while the schedule was in
            // flight) is tried at once by this loop; otherwise after a pause.
            if (!again) {
              retry = setTimeout(() => {
                retry = null;
                void run();
              }, ALERT_RETRY_MS);
            }
          }
        } while (again && !stopped);
      } finally {
        running = null;
      }
    })();
    return running;
  }

  return {
    /** The Sessions changed, here or in another window: bring the pending Alert in step. */
    sync: run,
    stop() {
      stopped = true;
      if (retry) clearTimeout(retry);
      retry = null;
    },
  };
}
