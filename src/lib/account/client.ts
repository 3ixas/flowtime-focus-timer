// The account in the browser (#42, #43): a 6-digit email code creates it and
// recovers it, a passkey signs in to it every day; either converts the
// device's anonymous identity (Alerts without an account) to the account.
// Signing in adds the device's History to the account, which syncs it
// (#44); signing out sends what is unsent, then returns the device to
// device-only mode, clearing the History the account holds. Loaded with History,
// never on the timer route's first load. Supabase is reached with plain
// requests, as for Alerts.
import {
  alertsChanged,
  type AlertsDevice,
  type DeviceStore,
  type Identity,
  readDevice,
  SIGNED_OUT,
  updateDevice,
} from "@/lib/alerts/device";
import {
  auth,
  type AuthResponse,
  currentSubscription,
  deleteIdentity,
  exclusive,
  identityFrom,
  post,
  register,
  turnstileToken,
  usableIdentity,
} from "@/lib/alerts/client";
import { flushOutbox, signedOut, unsentChanges } from "@/lib/sync/client";
import {
  cancelled,
  type CreationOptionsJSON,
  creationOptions,
  credentialJSON,
  passkeysSupported,
  requestOptions,
  type RequestOptionsJSON,
} from "./webauthn";

export { passkeysSupported } from "./webauthn";
export { joinHistory } from "@/lib/sync/client";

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

/** Signed in; `addPasskey` when the account has no passkey yet, so the app offers to add one. */
export type VerifyResult = "signedIn" | "addPasskey" | "wrong" | "tooMany" | "failed";

/**
 * Signs in with the emailed code, joining the device to the account. An
 * account with no passkey, on a browser that can make one, answers
 * `addPasskey`.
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
  // Asked before joining, so the answer is ready when the device changes;
  // not waited on for long, since the sign-in itself is done.
  let gaveUp: ReturnType<typeof setTimeout> | undefined;
  const offer = passkeysSupported()
    ? Promise.race([
        listPasskeys(account.accessToken).then((passkeys) => passkeys?.length === 0),
        new Promise<false>((resolve) => (gaveUp = setTimeout(() => resolve(false), OFFER_WAIT_MS))),
      ])
    : false;
  try {
    if (!(await join(open, account))) return "failed";
    return (await offer) ? "addPasskey" : "signedIn";
  } finally {
    clearTimeout(gaveUp);
  }
}

/**
 * Joins this device to the account it just signed in to. A device holding an
 * anonymous identity converts it: its push subscription moves to the account
 * and its pending Alerts are cancelled, for this device to ask for again as
 * the account. False, with the session ended, when it couldn't.
 */
async function join(open: DeviceStore, account: Identity): Promise<boolean> {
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
    return false;
  }
  alertsChanged();
  return true;
}

// --- Passkeys (#43) -------------------------------------------------------------

/**
 * A passkey ceremony the server has issued a challenge for. Fetched before
 * the tap: Safari runs a ceremony only in the turn of the tap that asks for
 * it, with no time for a bot check or a request in between.
 */
export interface Ceremony<Options> {
  challengeId: string;
  options: Options;
  /** When the challenge expires, ms. */
  expiresAt: number;
}

/** A challenge this close to expiry is fetched again rather than used. */
export const CEREMONY_EARLY_MS = 30_000;

/** How long Supabase Auth keeps a challenge (`GOTRUE_WEBAUTHN_CHALLENGE_EXPIRY_DURATION`, 5 minutes). */
const CEREMONY_TTL_MS = 5 * 60_000;

/** How long a code sign-in waits to learn whether to offer a passkey. */
const OFFER_WAIT_MS = 5_000;

/** Supabase Auth refused a challenge: too many asked for lately. */
export class TooManyTries extends Error {}

/**
 * Timed by this device's clock from when the challenge arrived, never by the
 * server's `expires_at`: a device clock running ahead would find every
 * challenge already stale.
 */
export const ceremonyFrom = <Json, Options>(
  body: { challenge_id: string; options: Json },
  parse: (json: Json) => Options,
  receivedAt = Date.now(),
): Ceremony<Options> => {
  const { timeout } = body.options as { timeout?: unknown };
  const ttl = typeof timeout === "number" && timeout > 0 ? Math.min(timeout, CEREMONY_TTL_MS) : CEREMONY_TTL_MS;
  return { challengeId: body.challenge_id, options: parse(body.options), expiresAt: receivedAt + ttl };
};

export const fresh = <Options,>(ceremony: Ceremony<Options> | null, now = Date.now()): ceremony is Ceremony<Options> =>
  !!ceremony && ceremony.expiresAt - CEREMONY_EARLY_MS > now;

/** A challenge to sign in with a passkey, after an invisible Turnstile check. */
export async function preparePasskeySignIn(challengeHost?: HTMLElement): Promise<Ceremony<PublicKeyCredentialRequestOptions>> {
  const captcha = await turnstileToken(challengeHost);
  const response = await auth("passkeys/authentication/options", { gotrue_meta_security: { captcha_token: captcha } });
  if (response.status === 429) throw new TooManyTries();
  if (!response.ok) throw new Error(`Couldn't start a passkey sign-in: ${response.status}`);
  return ceremonyFrom(await response.json(), (json: RequestOptionsJSON) => requestOptions(json));
}

export type PasskeyResult = "signedIn" | "cancelled" | "tooMany" | "failed";

/**
 * Signs in with a passkey the person picks, and joins the device to its
 * account. Call it straight from the tap: the ceremony starts before
 * anything is awaited. `late` when the ceremony was fetched after the tap,
 * so a refusal is Safari's (no gesture left), not the person cancelling.
 */
export async function signInWithPasskey(
  open: DeviceStore,
  ceremony: Ceremony<PublicKeyCredentialRequestOptions>,
  { late = false } = {},
): Promise<PasskeyResult> {
  let account: Identity;
  try {
    let credential: Credential | null;
    try {
      credential = await navigator.credentials.get({ publicKey: ceremony.options });
    } catch (error) {
      if (cancelled(error) && !late) return "cancelled";
      throw error;
    }
    if (!(credential instanceof PublicKeyCredential)) throw new Error("No passkey came back");
    const response = await auth("passkeys/authentication/verify", {
      challenge_id: ceremony.challengeId,
      credential: credentialJSON(credential),
    });
    if (response.status === 429) return "tooMany";
    if (!response.ok) {
      const { error_code } = (await response.json().catch(() => ({}))) as { error_code?: unknown };
      throw new Error(`Passkey sign-in failed: ${response.status} ${String(error_code)}`);
    }
    account = identityFrom((await response.json()) as AuthResponse);
    if (!account.email) throw new Error("The passkey didn't sign in to an account");
  } catch (error) {
    console.error("Couldn't sign in with a passkey", error);
    return "failed";
  }
  return (await join(open, account)) ? "signedIn" : "failed";
}

export interface Passkey {
  id: string;
  /** From the authenticator, such as "iCloud Keychain". */
  friendly_name?: string;
  created_at: string;
}

/** The account's passkeys, or null when the server can't say. */
async function listPasskeys(token: string): Promise<Passkey[] | null> {
  try {
    const response = await auth("passkeys", null, token);
    if (!response.ok) throw new Error(`${response.status}`);
    const passkeys: unknown = await response.json();
    if (!Array.isArray(passkeys)) throw new Error("Not a list");
    return passkeys as Passkey[];
  } catch (error) {
    console.error("Couldn't list the passkeys", error);
    return null;
  }
}

/**
 * The signed-in account's access token, refreshed (and kept) near expiry;
 * null when the device isn't signed in or its session is gone.
 */
export async function accountToken(open: DeviceStore): Promise<string | null> {
  return exclusive(async () => {
    const { identity } = await readDevice(open);
    if (!identity?.email) return null;
    const usable = await usableIdentity(identity);
    if (usable && usable !== identity) await updateDevice(open, () => ({ identity: usable }));
    return usable?.accessToken ?? null;
  });
}

/** The signed-in account's passkeys, or null when they can't be known. */
export async function accountPasskeys(open: DeviceStore): Promise<Passkey[] | null> {
  const token = await accountToken(open).catch(() => null);
  return token ? listPasskeys(token) : null;
}

/** A challenge to add a passkey to the signed-in account. */
export async function preparePasskey(open: DeviceStore): Promise<Ceremony<PublicKeyCredentialCreationOptions>> {
  const token = await accountToken(open);
  if (!token) throw new Error("Not signed in");
  const response = await auth("passkeys/registration/options", {}, token);
  if (response.status === 429) throw new TooManyTries();
  if (!response.ok) throw new Error(`Couldn't start adding a passkey: ${response.status}`);
  return ceremonyFrom(await response.json(), (json: CreationOptionsJSON) => creationOptions(json));
}

export type AddResult = "added" | "cancelled" | "tooMany" | "failed";

/** Adds a passkey to the account. Call it straight from the tap, as `signInWithPasskey`. */
export async function addPasskey(
  open: DeviceStore,
  ceremony: Ceremony<PublicKeyCredentialCreationOptions>,
  { late = false } = {},
): Promise<AddResult> {
  try {
    let credential: Credential | null;
    try {
      credential = await navigator.credentials.create({ publicKey: ceremony.options });
    } catch (error) {
      if (cancelled(error) && !late) return "cancelled";
      // This authenticator already holds the account's passkey: the server
      // listed it to be left out. There is a passkey, as asked.
      if (error instanceof DOMException && error.name === "InvalidStateError") return "added";
      throw error;
    }
    if (!(credential instanceof PublicKeyCredential)) throw new Error("No passkey came back");
    const token = await accountToken(open);
    if (!token) throw new Error("Not signed in");
    const response = await auth(
      "passkeys/registration/verify",
      { challenge_id: ceremony.challengeId, credential: credentialJSON(credential) },
      token,
    );
    if (response.status === 429) return "tooMany";
    if (!response.ok) {
      const { error_code } = (await response.json().catch(() => ({}))) as { error_code?: unknown };
      throw new Error(`Adding the passkey failed: ${response.status} ${String(error_code)}`);
    }
    return "added";
  } catch (error) {
    console.error("Couldn't add a passkey", error);
    return "failed";
  }
}

export type SignOutResult = "signedOut" | { unsent: number };

/**
 * Signs out: sends the outbox, and if changes are still waiting, says how
 * many unless `anyway`. Then, as far as the server can be reached, cancels
 * this device's pending Alerts, removes its push subscription from the
 * account and ends the session; offline, the device signs out all the same.
 * The device returns to device-only mode: no identity, Alerts off, and none
 * of the History the account holds (a Session still open, and anything not
 * yet sent, stay).
 */
export async function signOut(open: DeviceStore, { anyway = false } = {}): Promise<SignOutResult> {
  await flushOutbox(open).catch((error: unknown) => console.error("Couldn't send the outbox", error));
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
    await updateDevice(open, () => SIGNED_OUT);
  });
  // After the identity: a sync starting now finds the device signed out.
  await signedOut(open);
  alertsChanged();
  return "signedOut";
}

export type DeleteResult = "deleted" | "signedOut" | "failed";

/**
 * Deletes the account and everything the server holds for it (#46): its
 * History, settings, passkeys, push subscriptions and pending Alerts. Every
 * device signs out, this one at once, as a sign-out leaves it: a Session
 * still open, and changes the account never took, stay. Nothing is sent
 * first. `failed`, with nothing changed, when the server can't be reached;
 * `signedOut` when the device's session had already ended, so nothing could
 * ask for the deletion: the device signs out, as sync would.
 */
export async function deleteAccount(open: DeviceStore): Promise<DeleteResult> {
  let result: DeleteResult;
  try {
    result = await exclusive(async () => {
      const { identity } = await readDevice(open);
      if (!identity?.email) throw new Error("Not signed in");
      const outcome = await deleteIdentity(open, identity);
      await updateDevice(open, () => SIGNED_OUT);
      return outcome === "deleted" ? "deleted" : "signedOut";
    });
  } catch (error) {
    console.error("Couldn't delete the account", error);
    return "failed";
  }
  await signedOut(open);
  alertsChanged();
  return result;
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
