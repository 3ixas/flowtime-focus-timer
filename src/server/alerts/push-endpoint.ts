// Push endpoints the server will send to: the browsers' push services only.
// A subscription is data a person sends us (or writes to their own row), so an
// endpoint anywhere else would turn the send into a request to a host of their
// choosing.
import { ECDH } from "node:crypto";

/** Live subscriptions a person keeps, and the most one Alert is sent to: one per device, with room for a few. */
export const MOST_SUBSCRIPTIONS = 10;

/** Exact hosts, or a suffix starting with a dot for a service's subdomains. */
const PUSH_HOSTS = [
  ".push.apple.com", // Safari and the Home Screen app: web.push.apple.com
  "fcm.googleapis.com", // Chrome, Edge on Android, Opera
  "updates.push.services.mozilla.com", // Firefox
  ".notify.windows.com", // Edge on Windows
];

/**
 * The integration tests' fake push service, as an origin. Only the test config
 * sets it; it is never set on Vercel.
 */
const testOrigin = () => process.env.ALERT_TEST_PUSH_ORIGIN || undefined;

export function allowedPushEndpoint(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== "string" || endpoint.length > 1024) return false;
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password) return false;
  const test = testOrigin();
  if (test && url.origin === test) return true;
  if (url.port) return false;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  return PUSH_HOSTS.some((allowed) => (allowed.startsWith(".") ? host.endsWith(allowed) : host === allowed));
}

const BASE64URL = /^[A-Za-z0-9_-]+={0,2}$/;

/**
 * Keys the send can encrypt with for a browser to decrypt: a P-256 public key
 * (65 bytes, uncompressed, a point on the curve) and a 16-byte auth secret,
 * base64url. Anything else fails every time, before or after any push service
 * is asked, so it is refused rather than retried or silently lost.
 */
export function validPushKeys(keys: unknown): keys is { p256dh: string; auth: string } {
  if (typeof keys !== "object" || keys === null) return false;
  const { p256dh, auth } = keys as { p256dh?: unknown; auth?: unknown };
  if (typeof p256dh !== "string" || typeof auth !== "string") return false;
  if (p256dh.length > 256 || auth.length > 64 || !BASE64URL.test(p256dh) || !BASE64URL.test(auth)) return false;
  const key = Buffer.from(p256dh, "base64url");
  // Uncompressed (0x04): the only form the browser decrypts with (RFC 8291).
  if (key.length !== 65 || key[0] !== 0x04 || Buffer.from(auth, "base64url").length !== 16) return false;
  try {
    ECDH.convertKey(key, "prime256v1");
    return true;
  } catch {
    return false;
  }
}
