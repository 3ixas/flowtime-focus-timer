// Push endpoints the server will send to: the browsers' push services only.
// A subscription is data a person sends us (or writes to their own row), so an
// endpoint anywhere else would turn the send into a request to a host of their
// choosing.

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
