// The account in the browser (#42): a 6-digit email code creates it and signs
// in to it, converting the device's anonymous identity (Alerts without an
// account) to the account; signing out returns the device to device-only
// mode. Loaded with History, never on the timer route's first load. Supabase
// is reached with plain requests, as for Alerts.
import {
  alertsChanged,
  type AlertsDevice,
  type DeviceStore,
  type Identity,
  readDevice,
  updateDevice,
} from "@/lib/alerts/device";
import {
  auth,
  type AuthResponse,
  currentSubscription,
  exclusive,
  identityFrom,
  post,
  register,
  turnstileToken,
  usableIdentity,
} from "@/lib/alerts/client";
import { clearOutbox, flushOutbox, unsentChanges } from "@/lib/store/outbox";

/** This build can sign in: Turnstile's key included, since no code is sent without the bot check. */
export const accountsConfigured = () =>
  !!(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY &&
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY
  );

/** The account this device is signed in to, by its email, or null. */
export const accountOf = (device: AlertsDevice | null): string | null => device?.identity?.email ?? null;

/** An address as Supabase keeps it. */
export const normalEmail = (text: string) => text.trim().toLowerCase();

/** A plausible address: Supabase checks it properly. */
export const looksLikeEmail = (text: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalEmail(text));

export type SendResult = "sent" | "notOpen" | "tooMany" | "invalid" | "failed";

/**
 * Sends a 6-digit code to the address, after an invisible Turnstile check.
 * Until Open to others, the server refuses any address but the owner's:
 * no account is made and no email sent.
 */
export async function sendCode(email: string, challengeHost?: HTMLElement): Promise<SendResult> {
  try {
    const captcha = await turnstileToken(challengeHost);
    const response = await auth("otp", {
      email: normalEmail(email),
      create_user: true,
      data: {},
      gotrue_meta_security: { captcha_token: captcha },
    });
    if (response.ok) return "sent";
    if (response.status === 403) return "notOpen";
    if (response.status === 429) return "tooMany";
    const { error_code } = (await response.json().catch(() => ({}))) as { error_code?: unknown };
    if (error_code === "email_address_invalid" || error_code === "validation_failed") return "invalid";
    console.error("Couldn't send an email code", response.status, error_code);
    return "failed";
  } catch (error) {
    console.error("Couldn't send an email code", error);
    return "failed";
  }
}

export type VerifyResult = "signedIn" | "wrong" | "tooMany" | "failed";

/**
 * Signs in with the emailed code. A device holding an anonymous identity
 * converts it: its push subscription moves to the account and its pending
 * Alerts are cancelled, for this device to ask for again as the account.
 */
export async function verifyCode(open: DeviceStore, email: string, code: string): Promise<VerifyResult> {
  let account: Identity;
  try {
    const response = await auth("verify", { type: "email", email: normalEmail(email), token: code });
    if (response.status === 400 || response.status === 403) return "wrong";
    if (response.status === 429) return "tooMany";
    if (!response.ok) throw new Error(`Verifying the code failed: ${response.status}`);
    account = identityFrom((await response.json()) as AuthResponse);
    if (!account.email) throw new Error("The code didn't sign in to an account");
  } catch (error) {
    console.error("Couldn't sign in", error);
    return "failed";
  }
  // Set once the join is asked for: from then the anonymous identity's
  // Alerts may be cancelled on the server, whatever the answer.
  let joining = false;
  try {
    // Under the Alert lock: no window schedules as the anonymous identity
    // while it is being joined.
    await exclusive(async () => {
      const device = await readDevice(open);
      const visitor = device.identity && !device.identity.email ? await usableIdentity(device.identity) : null;
      if (visitor) {
        joining = true;
        const joined = await post("/api/account/join", account.accessToken, { anonymous: visitor.accessToken });
        if (!joined.ok) throw new Error(`Couldn't join the anonymous identity: ${joined.status}`);
      }
      // This device's subscription, held by the account from now on (when
      // the anonymous identity was already gone, this is what moves it).
      const subscription = device.on ? await currentSubscription() : null;
      if (subscription) await register(account, subscription);
      // The anonymous identity's Alerts were cancelled: the next look asks again.
      await updateDevice(open, () => ({ identity: account, pending: null, checkIn: null }));
    });
  } catch (error) {
    console.error("Couldn't sign in", error);
    // The session isn't kept: end it, so it doesn't linger on the server.
    await auth("logout?scope=local", {}, account.accessToken).catch(() => undefined);
    if (joining) {
      // Its Alerts may be gone: forgotten here, under the lock as the Alerts
      // record them, the next look asks again, replacing any the server holds.
      await exclusive(() => updateDevice(open, () => ({ pending: null, checkIn: null }))).catch(() => undefined);
      alertsChanged({ resync: true });
    }
    return "failed";
  }
  alertsChanged();
  return "signedIn";
}

export type SignOutResult = "signedOut" | { unsent: number };

/**
 * Signs out: sends the outbox, and if changes are still waiting, says how
 * many unless `anyway`. Then, as far as the server can be reached, cancels
 * this device's pending Alerts, removes its push subscription from the
 * account and ends the session; offline, the device signs out all the same.
 * The device returns to device-only mode: no identity, Alerts off. History
 * stays on the device until History sync (#44) holds it on the account.
 */
export async function signOut(open: DeviceStore, { anyway = false } = {}): Promise<SignOutResult> {
  await flushOutbox().catch((error: unknown) => console.error("Couldn't send the outbox", error));
  const unsent = await unsentChanges(open);
  if (unsent > 0 && !anyway) return { unsent };
  await exclusive(async () => {
    const device = await readDevice(open);
    const account = device.identity?.email
      ? await usableIdentity(device.identity).catch((error: unknown) => {
          console.error("Couldn't reach the account; signing out on this device", error);
          return null;
        })
      : null;
    if (account) await signOutOnServer(account.accessToken, device);
    await updateDevice(open, () => ({
      identity: null,
      on: false,
      broken: false,
      turnedOff: false,
      endpoint: null,
      pending: null,
      checkIn: null,
      sendsSeen: null,
      missed: null,
    }));
    await clearOutbox(open);
  });
  alertsChanged();
  return "signedOut";
}

/** Each step on its own, so one that fails doesn't keep the others from going. The session ends last. */
async function signOutOnServer(token: string, device: AlertsDevice) {
  const attempt = async (what: string, step: () => Promise<Response>) => {
    try {
      const response = await step();
      if (!response.ok) throw new Error(`${response.status}`);
    } catch (error) {
      console.error(`Couldn't ${what} on signing out`, error);
    }
  };
  for (const [kind, alert] of [["breakEnd", device.pending], ["checkIn", device.checkIn]] as const) {
    if (!alert) continue;
    const body = { kind, sessionId: alert.sessionId, ...(alert.id && { alertId: alert.id }) };
    await attempt(`cancel the ${kind} Alert`, () => post("/api/alerts/cancel", token, body));
  }
  const endpoint = device.endpoint;
  if (endpoint) {
    await attempt("remove the subscription", () =>
      fetch("/api/alerts/subscription", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint }),
      }),
    );
  }
  await attempt("end the session", () => auth("logout?scope=local", {}, token));
}
