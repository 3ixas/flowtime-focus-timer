// Alerts in the browser: turning them on (permission, push subscription, an
// anonymous identity behind invisible Turnstile) and keeping the server's
// pending Break-end Alert and Check-in in step with the running Session. Loaded with the
// timer's sheets, never on the timer route's first load. Supabase is reached
// with plain requests: its client library stays on the server.
import { fromBase64Url } from "@/lib/base64url";
import { DEFAULT_SETTINGS, type Session, type Settings } from "@/lib/session/engine";
import { clockTime } from "@/lib/session/format";
import { SETTINGS_KEY } from "@/lib/store/local-store";
import {
  alertsChanged,
  type AlertsDevice,
  type DeviceStore,
  type Identity,
  type MissedAlert,
  readDevice,
  SIGNED_OUT,
  updateDevice,
} from "./device";

export type { MissedAlert } from "./device";
import { type AlertChange, alertChange, checkInChange, type PendingAlert } from "./plan";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A change that couldn't reach the server is tried again after this long. */
export const ALERT_RETRY_MS = 15_000;
/** A Turnstile check that hasn't answered by then (a challenge left untapped) fails. */
const TURNSTILE_TIMEOUT_MS = 60_000;
/** An access token this close to expiry is refreshed first. */
const REFRESH_EARLY_MS = 60_000;

/** This build can send Alerts: every key, Turnstile's included, since no identity is made without the bot check. */
export const alertsConfigured = () => !!(SUPABASE_URL && SUPABASE_KEY && VAPID_PUBLIC_KEY && TURNSTILE_SITE_KEY);

/** This browser can receive Alerts, and this build can send them. */
export function alertsSupported(): boolean {
  return (
    alertsConfigured() &&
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

/**
 * Safari on an iPhone or iPad, in a tab: Alerts reach only the Home Screen
 * app. A Mac's Safari has `standalone` too, but no touch.
 */
export const safariTab = () =>
  (navigator as Navigator & { standalone?: boolean }).standalone === false &&
  navigator.maxTouchPoints > 0 &&
  !installedApp();

/** This device's notification permission, where there is one. */
export const alertsPermission = (): NotificationPermission | null =>
  "Notification" in window ? Notification.permission : null;

/** The installed app's first open offers Alerts, once, where they can work. */
export function offerAlerts(device: AlertsDevice): boolean {
  return !device.offered && !device.on && installedApp() && alertsSupported();
}

// --- Identity -------------------------------------------------------------

export interface AuthResponse {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  user?: { email?: string; is_anonymous?: boolean };
}

/** The identity a sign-in or refresh answered with: an account's carries its email. */
export function identityFrom(response: AuthResponse, now = Date.now()): Identity {
  const email = response.user && !response.user.is_anonymous ? response.user.email : undefined;
  return {
    accessToken: response.access_token,
    refreshToken: response.refresh_token,
    expiresAt: now + response.expires_in * 1000,
    ...(email && { email }),
  };
}

/** A request to Supabase Auth, with the publishable key and, signed in, the access token. A null body is a GET. */
export async function auth(path: string, body: object | null, token?: string): Promise<Response> {
  return fetch(`${SUPABASE_URL}/auth/v1/${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      apikey: SUPABASE_KEY!,
      ...(body && { "Content-Type": "application/json" }),
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    ...(body && { body: JSON.stringify(body) }),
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
 * sign-in or sending an email code. If Cloudflare needs a tap, its challenge
 * shows in `host`: inside the first-run dialog or History, since a modal
 * dialog leaves the rest of the page inert.
 */
export async function turnstileToken(host: HTMLElement = document.body): Promise<string | undefined> {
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
 * A fresh identity for this device, or null when the stored one is gone
 * (deleted, its session ended by signing out, or its refresh token spent by a
 * refresh whose answer was lost): the caller starts a new one. Nothing
 * deletes an identity no device can reach any more.
 */
async function refreshed(identity: Identity): Promise<Identity | null> {
  const response = await auth("token?grant_type=refresh_token", { refresh_token: identity.refreshToken });
  if (response.status === 400 || response.status === 401 || response.status === 403) return null;
  if (!response.ok) throw new Error(`Refresh failed: ${response.status}`);
  return identityFrom(await response.json());
}

/**
 * The identity with an access token good for a while yet, or null when it is
 * gone. An access token outlives the identity it names: `check` asks Supabase
 * Auth whether the identity (and its session) are still there, as a refresh
 * does, without spending the refresh token.
 */
export async function usableIdentity(identity: Identity, { check = false } = {}): Promise<Identity | null> {
  if (identity.expiresAt - REFRESH_EARLY_MS <= Date.now()) return refreshed(identity);
  if (!check) return identity;
  const response = await auth("user", null, identity.accessToken);
  if (response.ok) return identity;
  const { error_code } = (await response.json().catch(() => ({}))) as { error_code?: unknown };
  // Deleted (on another device), or its session ended.
  if (response.status === 403 && (error_code === "user_not_found" || error_code === "session_not_found")) return null;
  // Any other refusal (a token Supabase no longer takes): a refresh decides.
  if (response.status === 401 || response.status === 403) return refreshed(identity);
  throw new Error(`Couldn't check the identity: ${response.status}`);
}

/**
 * Deletes the device's identity and everything the server holds for it
 * (#46), including when it was already deleted. Call under `exclusive`. A
 * refreshed token is kept first: a refresh spends the old one. `lost` when
 * the identity's session is gone, so nothing can ask for the deletion.
 */
export async function deleteIdentity(open: DeviceStore, identity: Identity): Promise<"deleted" | "lost"> {
  let usable = await usableIdentity(identity);
  for (let tries = 0; usable; tries++) {
    if (usable !== identity) await updateDevice(open, () => ({ identity: usable }));
    const response = await fetch("/api/account", { method: "DELETE", headers: { Authorization: `Bearer ${usable.accessToken}` } });
    if (response.ok) return "deleted";
    // Refused: a token still in date whose session has ended. A refresh decides, once.
    if (response.status !== 401 || tries > 0) throw new Error(`Couldn't delete the identity: ${response.status}`);
    identity = usable;
    usable = await refreshed(usable);
  }
  return "lost";
}

// --- Requests ---------------------------------------------------------------

export async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.ready;
  return registration.pushManager.getSubscription();
}

export function post(path: string, token: string, body: object) {
  return fetch(path, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/** Registers the subscription for an identity. */
export async function register(identity: Identity, subscription: PushSubscription) {
  const response = await post("/api/alerts/subscription", identity.accessToken, subscription.toJSON());
  if (!response.ok) throw new Error(`Couldn't register the subscription: ${response.status}`);
}

/**
 * A usable access token: the stored one, refreshed near expiry, or a new
 * anonymous identity (with this device's subscription registered again) when
 * the old one is gone. A gone account (deleted, or its session ended) signs
 * the device out instead, as a sign-out leaves it: Alerts off.
 */
async function accessToken(open: DeviceStore, force = false): Promise<string> {
  const { identity } = await readDevice(open);
  let next: Identity | null = identity;
  if (identity && (force || identity.expiresAt - REFRESH_EARLY_MS <= Date.now())) next = await refreshed(identity);
  if (!next && identity?.email) {
    await updateDevice(open, () => SIGNED_OUT);
    alertsChanged();
    throw new Error("The account is gone: signed out");
  }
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
export async function exclusive<T>(work: () => Promise<T>): Promise<T> {
  if (!navigator.locks) return work();
  let result: T;
  await navigator.locks.request("flowtime-alerts", async () => {
    result = await work();
  });
  return result!;
}

// --- Turning on ---------------------------------------------------------------

export type TurnOn = "on" | "denied" | "failed";

/** What every Turn on says when turning on failed. */
export const TURN_ON_FAILED = "Couldn’t turn on alerts. Try again.";

/**
 * Turns Alerts on for this device. Call from the tap: Safari asks for
 * permission only during a gesture, so that comes first.
 */
export async function turnOnAlerts(open: DeviceStore, challengeHost?: HTMLElement): Promise<TurnOn> {
  try {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      await updateDevice(open, () => ({ offered: true, on: false, broken: false, turnedOff: false }));
      alertsChanged();
      return "denied";
    }
    return await exclusive(async () => {
      const registration = await navigator.serviceWorker.ready;
      const { identity, broken } = await readDevice(open);
      let subscription = await registration.pushManager.getSubscription();
      // Alerts stopped working: the push service may have dropped this
      // subscription, so a new one replaces it.
      if (subscription && broken) {
        await subscription.unsubscribe().catch((error: unknown) => console.error("Couldn't drop the old subscription", error));
        subscription = null;
      }
      subscription ??= await registration.pushManager.subscribe({
        userVisibleOnly: true,
        // As bytes: not every Safari takes the key as a string.
        applicationServerKey: fromBase64Url(VAPID_PUBLIC_KEY!),
      });
      const usable = identity ? await refreshed(identity) : null;
      const next = usable ?? (await createIdentity(challengeHost));
      await register(next, subscription);
      await updateDevice(open, (device) => ({
        offered: true,
        on: true,
        broken: false,
        turnedOff: false,
        identity: next,
        endpoint: subscription.endpoint,
        // Sends from now on are looked at for one that didn't arrive.
        sendsSeen: device.sendsSeen ?? new Date().toISOString(),
      }));
      alertsChanged();
      return "on" as const;
    });
  } catch (error) {
    console.error("Couldn't turn on Alerts", error);
    return "failed";
  }
}

/** Settings → Alerts off, on this device: its pending Alerts are cancelled by the next look. */
export async function turnOffAlerts(open: DeviceStore) {
  await updateDevice(open, () => ({ on: false, broken: false, turnedOff: true }));
  alertsChanged();
}

/**
 * The launch check: whether Alerts that are on can still reach this device
 * (permission, the browser's subscription, the server's copy of it), and the
 * newest Alert since the last check that didn't, kept on the device until it
 * has been said. All in the lock, so a subscription Turn back on is replacing
 * isn't checked (and found dead) after it has gone, nor marked so after the
 * repair. A check that can't reach the server changes nothing.
 */
export async function checkAlerts(open: DeviceStore): Promise<void> {
  const changed = await exclusive(async () => {
    const device = await readDevice(open);
    if (!device.on) return false;
    const subscription = alertsPermission() === "granted" ? await currentSubscription() : null;
    let broken = !subscription;
    let failed: (MissedAlert & { sentAt: string }) | null = null;
    // Asked even when this device can't take Alerts any more (permission
    // withdrawn, the browser's subscription gone): a send that failed before
    // is still said, from the endpoint it registered.
    const endpoint = subscription?.endpoint ?? device.endpoint;
    if (endpoint) {
      try {
        const response = await request(open, "/api/alerts/health", {
          endpoint,
          ...(device.sendsSeen && { since: device.sendsSeen }),
        });
        if (!response.ok) throw new Error(`Couldn't check Alerts: ${response.status}`);
        const health = (await response.json()) as { subscription: string; failed: (MissedAlert & { sentAt: string }) | null };
        broken ||= health.subscription !== "live";
        failed = health.failed;
      } catch (error) {
        // Broken here whatever the server says: said so, offline too.
        if (!broken) throw error;
        console.error("Couldn't look for failed sends", error);
      }
    }
    const checkedAt = new Date().toISOString();
    await updateDevice(open, (stored) => ({
      broken: stored.on && broken,
      // Alerts turned on before this check existed start counting from now.
      ...(failed
        ? { sendsSeen: failed.sentAt, missed: { kind: failed.kind, at: failed.at } }
        : !stored.sendsSeen && { sendsSeen: checkedAt }),
    }));
    return true;
  });
  if (changed) alertsChanged();
}

export type TestResult = "sent" | "minute" | "day" | "broken" | "failed" | { paused: string };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** When a date the server names ("2027-01-01", UTC) begins, ms. */
const dayStart = (day: string) => Date.parse(`${day}T00:00:00Z`);

/** Whether this device was told Alerts are paused, and that date hasn't come yet. */
export const alertsPaused = (device: AlertsDevice, now = Date.now()) => !!device.paused && now < dayStart(device.paused);

/** "Alerts are paused until 1 January" (the day as the server names it, not shifted to this time zone). */
export const pausedLine = (until: string) =>
  `Alerts are paused until ${new Date(dayStart(until)).toLocaleDateString(undefined, { day: "numeric", month: "long", timeZone: "UTC" })}`;

/** A schedule landed: Alerts aren't paused (any more). */
async function unpause(open: DeviceStore) {
  let was = false;
  await updateDevice(open, ({ paused }) => {
    was = !!paused;
    return was ? { paused: null } : {};
  });
  if (was) alertsChanged();
}

/**
 * A 429's reason. Refused past the month's ceiling, the date Alerts come
 * back (`paused`) is stored on the device so the start screen says it.
 */
async function refusal(open: DeviceStore, response: Response): Promise<{ error?: unknown; paused?: string }> {
  const { error, until } = (await response.json().catch(() => ({}))) as { error?: unknown; until?: unknown };
  if (error !== "paused" || typeof until !== "string" || !DAY.test(until)) return { error };
  await updateDevice(open, () => ({ paused: until }));
  alertsChanged();
  return { error, paused: until };
}

/** Settings → Send test alert: a real Alert about 10 seconds later. */
export async function sendTestAlert(open: DeviceStore): Promise<TestResult> {
  try {
    const response = await exclusive(() => request(open, "/api/alerts/test", {}));
    if (response.ok) {
      await unpause(open);
      return "sent";
    }
    if (response.status === 429) {
      const { error, paused } = await refusal(open, response);
      if (paused) return { paused };
      return error === "limitedToday" ? "day" : "minute";
    }
    if (response.status === 409) {
      await markBroken(open);
      return "broken";
    }
    return "failed";
  } catch (error) {
    console.error("Couldn't send a test alert", error);
    return "failed";
  }
}

/** The server holds no live subscription for this device: Alerts stopped working. */
async function markBroken(open: DeviceStore) {
  await updateDevice(open, (device) => ({ broken: device.on }));
  alertsChanged();
}

/** "Not now" on the first-run offer: not offered again. */
export async function skipAlerts(open: DeviceStore) {
  await updateDevice(open, () => ({ offered: true }));
  alertsChanged();
}

// --- The pending Alerts ------------------------------------------------------

/** One kind of Alert: where the device keeps it, how it follows the Sessions, how it is asked for. */
interface AlertKind {
  kind: "breakEnd" | "checkIn";
  field: "pending" | "checkIn";
  path: string;
  change(sessions: readonly Session[], settings: Settings, pending: PendingAlert | null, now: number): AlertChange;
  /** The text the Alert carries, as the app shows it. */
  text(sessions: readonly Session[], settings: Settings, alert: PendingAlert): object;
}

const KINDS: readonly AlertKind[] = [
  {
    kind: "breakEnd",
    field: "pending",
    path: "/api/alerts/break-end",
    change: (sessions, _settings, pending, now) => alertChange(sessions, pending, now),
    text: (_sessions, _settings, { at }) => ({ endsAt: clockTime(Date.parse(at)) }),
  },
  {
    kind: "checkIn",
    field: "checkIn",
    path: "/api/alerts/check-in",
    change: (sessions, { checkInMinutes }, pending, now) => checkInChange(sessions, checkInMinutes, pending, now),
    text: (sessions, { checkInMinutes }, { sessionId }) => {
      const session = sessions.find(({ id }) => id === sessionId)!;
      return { mark: checkInMinutes, since: clockTime(Date.parse(session.focusStart)) };
    },
  },
];

/**
 * Keeps the server's pending Alerts in step with the Sessions: starting a
 * Break schedules its Break-end Alert, and starting a Focus its Check-in;
 * ending either early, answering the Check-in, deleting or changing the
 * Session, or a new Check-in mark cancels it. Every window goes by the stored
 * Sessions and settings, read under a lock once its own changes have reached
 * the store, so no window acts on a stale copy. One change at a time; one that
 * can't reach the server is tried again later.
 */
export function createAlerts(open: DeviceStore, flushed: () => Promise<void>, now: () => number = Date.now) {
  let running: Promise<void> | null = null;
  let again = false;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  /**
   * Kinds whose schedule the server refused for now (no subscription, or the
   * hourly limit): not asked again until the Sessions or settings change,
   * even when a retry for the other kind comes round first.
   */
  const refused = new Set<AlertKind["kind"]>();

  /**
   * One change, of the first kind that needs one and isn't `settled` in this
   * look. False from `apply`: the server refused the schedule for now. A kind whose request failed, or that the server can't take now, is
   * settled for the rest of the look, so it can't hold up the other kind: a
   * failing Break-end schedule doesn't keep a Check-in's cancel from going out.
   */
  async function step(settled: Set<AlertKind["kind"]>, failed: (error: unknown) => void): Promise<boolean> {
    const database = await open();
    const [device, sessions, stored, sync] = await Promise.all([
      readDevice(open),
      database.getAll("sessions"),
      database.get("settings", SETTINGS_KEY),
      database.get("sync", "state"),
    ]);
    // Off without an account: the anonymous identity is deleted, and its
    // subscription and pending Alerts with it (#46).
    if (!device.on && device.identity && !device.identity.email) {
      await forgetVisitor(device.identity);
      return true;
    }
    // Off, nothing is wanted: what is still pending is cancelled.
    if (!device.on && !device.pending && !device.checkIn) return false;
    // A Session the server refused (another of the account's runs) wants no
    // Alert: it would replace the running one's (#45). Until the person
    // chooses which to keep, the other device's Alerts stand.
    const wanted = device.on ? sessions.filter(({ id }) => id !== sync?.held) : [];
    const settings = { ...DEFAULT_SETTINGS, ...stored };
    for (const kind of KINDS) {
      if (settled.has(kind.kind)) continue;
      const change = kind.change(wanted, settings, device[kind.field], now());
      if (!change) continue;
      try {
        if (!(await apply(kind, change, device, sessions, settings))) {
          settled.add(kind.kind);
          // Unless the Sessions or settings changed while it was asked: the
          // refusal was for what they wanted then, and the next look asks again.
          if (!again) refused.add(kind.kind);
        }
      } catch (error) {
        settled.add(kind.kind);
        failed(error);
      }
      return true;
    }
    return false;
  }

  async function apply(
    { kind, field, path, text }: AlertKind,
    change: NonNullable<AlertChange>,
    device: AlertsDevice,
    sessions: readonly Session[],
    settings: Settings,
  ): Promise<boolean> {
    if ("forget" in change) {
      await setPending(field, change.forget, null);
      return true;
    }
    if ("cancel" in change) {
      const { sessionId, id: alertId } = change.cancel;
      const response = await request(open, "/api/alerts/cancel", { kind, sessionId, alertId });
      if (!response.ok) throw new Error(`Couldn't cancel the Alert: ${response.status}`);
      await setPending(field, change.cancel, null);
      return true;
    }
    // Recorded before it is sent: if the answer is lost, the Alert may be on
    // the server, and ending the Break or Focus early must still cancel it.
    // Asked again, it keeps its id: a cancel names that one Alert, whichever
    // request reached the server.
    const { sessionId, at } = change.schedule;
    const earlier = device[field];
    const same = earlier?.unconfirmed && earlier.sessionId === sessionId && earlier.at === at;
    const id = (same && earlier.id) || crypto.randomUUID();
    const asked = { id, sessionId, at, unconfirmed: true };
    if (!(await setPending(field, earlier, asked))) return true;
    const response = await request(open, path, { alertId: id, sessionId, at, ...text(sessions, settings, asked) });
    // Refused, the server has none of this kind pending: it drops the earlier one first.
    // 409: no subscription left on the server. Alerts stopped working: the
    // start screen says so, and one tap turns them back on.
    // 429: this person scheduled too many Alerts this hour, or the month's
    // Alerts reached the ceiling (paused: the start screen says until when).
    // Trying again every few seconds won't change that; the next Session
    // change will.
    if (response.status === 409 || response.status === 429) {
      await setPending(field, asked, null);
      if (response.status === 409) await markBroken(open);
      else await refusal(open, response);
      return false;
    }
    // 410: the server has this id as cancelled (by the device, or because its
    // run didn't start). If the Alert is still wanted, the next step asks
    // again under a new id; a request still on its way under this one can't
    // schedule anything.
    if (response.status === 410) {
      await setPending(field, asked, { sessionId, at, unconfirmed: true });
      return true;
    }
    if (!response.ok) throw new Error(`Couldn't schedule the Alert: ${response.status}`);
    // The Alert the server holds: this one, or the same Alert another request
    // scheduled first. A cancel names it, and stops only it.
    const { alertId } = (await response.json().catch(() => ({}))) as { alertId?: unknown };
    const held = typeof alertId === "string" && UUID.test(alertId) ? alertId.toLowerCase() : id;
    await setPending(field, asked, { id: held, sessionId, at });
    await unpause(open);
    return true;
  }

  /**
   * Deletes the anonymous identity and forgets it here (under the lock, so it
   * hasn't changed meanwhile). One whose session is already gone can't be
   * asked about: it is forgotten all the same.
   */
  async function forgetVisitor(visitor: Identity) {
    await deleteIdentity(open, visitor);
    await updateDevice(open, () => ({ identity: null, endpoint: null, pending: null, checkIn: null }));
  }

  /** Records what was asked for, unless another window recorded something else meanwhile. */
  async function setPending(
    field: AlertKind["field"],
    was: PendingAlert | null,
    next: PendingAlert | null,
  ): Promise<boolean> {
    let set = false;
    await updateDevice(open, (device) => {
      const stored = device[field];
      set = stored?.id === was?.id && stored?.sessionId === was?.sessionId && stored?.at === was?.at;
      return set ? { [field]: next } : {};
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
            const failures: unknown[] = [];
            await exclusive(async () => {
              const settled = new Set(refused);
              const failed = (error: unknown) => failures.push(error);
              // Two kinds: each may need a cancel and a schedule.
              for (let steps = 0; steps < 6 && !stopped && !again && (await step(settled, failed)); steps++);
            });
            // The timer's line goes by what the device holds, which this look
            // (or another window's, found to need nothing) may have changed:
            // a retry that lands, back online, brings the line back.
            alertsChanged();
            // The other kind's changes went ahead; the failed one is tried again.
            if (failures.length) throw failures[0];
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
    /** The Sessions or settings changed, here or in another window: bring the pending Alerts in step. */
    sync() {
      refused.clear();
      return run();
    },
    stop() {
      stopped = true;
      if (retry) clearTimeout(retry);
      retry = null;
    },
  };
}
