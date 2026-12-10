import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Request } from "@playwright/test";

// The account (#42): Settings → Account signs in with a 6-digit email code
// behind invisible Turnstile, converts the device's anonymous identity, and
// signs out to device-only mode, warning first about changes not yet sent;
// the privacy note opens from sign-in and from Settings. Supabase and the app's
// routes are answered here: the server side (the sign-up limit, the join,
// row-level security) has its own tests against a local Supabase.
//
// Needs a build made with the stand-in configuration in e2e/alerts.env (CI
// builds with it): without it the build can't sign in.

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
// 13:00 in London.
const T0 = new Date("2026-12-05T13:00:00.000Z");
/** Longer than the 450 ms tap guard. */
const GUARD = 500;
const SUPABASE = "https://supabase.test";
const EMAIL = "owner@example.com";
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

test.use({ timezoneId: "Europe/London", serviceWorkers: "block" });
test.skip(!process.env.E2E_ALERTS, "Build with e2e/alerts.env and set E2E_ALERTS=1");

const primary = (page: Page) => page.locator(".timer-primary");
const view = (page: Page, name: string) => page.getByRole("dialog", { name });
const accountRow = (page: Page) => view(page, "Settings").getByRole("button", { name: /^Account/ });

/**
 * The installed app with permission granted, a push subscription and
 * Turnstile passing; the first-run offers already answered. Turnstile's calls
 * are recorded on `window.turnstileCalls`.
 */
async function installedApp(page: Page) {
  await page.addInitScript(() => {
    const calls: string[] = [];
    Object.assign(window, { turnstileCalls: calls });
    localStorage.setItem("flowtime.loginItemOffered", "1");
    Object.defineProperty(Navigator.prototype, "standalone", { get: () => true });
    const matchMedia = window.matchMedia.bind(window);
    window.matchMedia = (query: string) =>
      query === "(display-mode: standalone)" ? ({ ...matchMedia(query), matches: true, media: query } as MediaQueryList) : matchMedia(query);
    Object.assign(window, { PushManager: class {} });
    if (!("Notification" in window)) Object.assign(window, { Notification: class {} });
    Object.defineProperty(Notification, "permission", { get: () => "granted" });
    Object.defineProperty(Notification, "requestPermission", { value: async () => "granted" });
    const json = { endpoint: "https://web.push.apple.com/device", keys: { p256dh: "p".repeat(87), auth: "a".repeat(22) } };
    const subscription = { ...json, toJSON: () => json, unsubscribe: async () => true };
    const pushManager = { getSubscription: async () => subscription, subscribe: async () => subscription };
    Object.defineProperty(ServiceWorkerContainer.prototype, "ready", { get: () => Promise.resolve({ pushManager }) });
    Object.assign(window, {
      turnstile: {
        render(container: HTMLElement, options: { callback: (token: string) => void }) {
          calls.push(container.closest("dialog[open]") ? "turnstile" : "turnstile outside the dialog");
          void Promise.resolve().then(() => options.callback("turnstile-token"));
          return "widget";
        },
        remove() {
          calls.push("turnstile removed");
        },
      },
    });
  });
}

interface Server {
  requests: Request[];
}

const ANONYMOUS = { access_token: "anonymous-1", refresh_token: "anonymous-refresh", expires_in: 3600, user: { id: "visitor", is_anonymous: true } };
const ACCOUNT = { access_token: "account-1", refresh_token: "account-refresh", expires_in: 3600, user: { id: "owner", email: EMAIL, is_anonymous: false } };

/** Supabase and the app's routes, answering as they would. */
async function server(page: Page, { otp = 200, verify = 200, join = 200 } = {}): Promise<Server> {
  const seen: Server = { requests: [] };
  await page.route(`${SUPABASE}/**`, async (route) => {
    seen.requests.push(route.request());
    const path = new URL(route.request().url()).pathname;
    if (path === "/auth/v1/signup") return route.fulfill({ json: ANONYMOUS });
    if (path === "/auth/v1/otp") {
      if (otp === 403) return route.fulfill({ status: 403, json: { code: 403, msg: "Flowtime isn’t open for new accounts yet." } });
      return route.fulfill({ status: otp, json: {} });
    }
    if (path === "/auth/v1/verify") {
      if (verify !== 200) return route.fulfill({ status: verify, json: { error_code: "otp_expired" } });
      return route.fulfill({ json: ACCOUNT });
    }
    if (path === "/auth/v1/logout") return route.fulfill({ status: 204 });
    return route.fulfill({ status: 404, json: {} });
  });
  await page.route("**/api/**", async (route) => {
    seen.requests.push(route.request());
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/health")) return route.fulfill({ json: { subscription: "live", failed: null } });
    if (path.endsWith("/join")) return route.fulfill({ status: join, json: join === 200 ? { joined: true } : { error: "unavailable" } });
    const schedule = path.endsWith("break-end") || path.endsWith("check-in");
    await route.fulfill({ json: schedule ? { alertId: route.request().postDataJSON().alertId } : { ok: true } });
  });
  return seen;
}

const requested = (seen: Server, path: string) => seen.requests.filter((request) => new URL(request.url()).pathname.endsWith(path));
const bearer = (request: Request) => request.headerValue("authorization");

async function openAt(page: Page) {
  await page.clock.install({ time: T0.getTime() - HOUR });
  await page.clock.pauseAt(T0);
  await page.goto("/");
  await expect(primary(page)).toBeVisible();
}

async function tap(page: Page, label: string) {
  await expect(primary(page)).toHaveText(label);
  await primary(page).click();
  await page.clock.runFor(GUARD);
}

async function openSettings(page: Page) {
  await page.getByRole("button", { name: "History", exact: true }).click();
  await expect
    .poll(async () => {
      await page.clock.runFor(100);
      return view(page, "History").isVisible();
    })
    .toBe(true);
  await page.clock.runFor(GUARD);
  await page.waitForFunction(() => document.getAnimations().length === 0);
  await view(page, "History").getByRole("button", { name: "Settings" }).click();
  await expect(view(page, "Settings")).toBeVisible();
}

async function expectNoAxeViolations(page: Page, state: string) {
  await page.clock.resume();
  const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  expect(results.violations, `axe violations: ${state}`).toEqual([]);
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + SECOND);
}

interface StoreOp {
  store: "device" | "outbox";
  op: "get" | "put" | "count";
  key?: string;
  value?: unknown;
}

/** Reads or writes the local store, as the app keeps it. */
function local<T>(page: Page, { store, op, key, value }: StoreOp): Promise<T> {
  return page.evaluate(
    ({ store, op, key, value }) =>
      new Promise<T>((resolve, reject) => {
        const opening = indexedDB.open("flowtime");
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const db = opening.result;
          const objects = db.transaction(store, op === "put" ? "readwrite" : "readonly").objectStore(store);
          const request = (op === "get" ? objects.get(key!) : op === "count" ? objects.count() : objects.put(value, key)) as IDBRequest<T>;
          request.onsuccess = () => {
            db.close();
            resolve(request.result);
          };
          request.onerror = () => reject(request.error);
        };
      }),
    { store, op, key, value },
  );
}

const storedDevice = (page: Page) =>
  local<{ identity: { email?: string; accessToken: string } | null; on: boolean; pending: unknown } | undefined>(page, {
    store: "device",
    op: "get",
    key: "alerts",
  });

/** Signs in from Settings → Account with the email code. */
async function signIn(page: Page) {
  await accountRow(page).click();
  const account = view(page, "Account");
  await account.getByRole("textbox", { name: "Email" }).fill(` ${EMAIL.toUpperCase()} `);
  await account.getByRole("button", { name: "Send code" }).click();
  await expect(account.getByText(`Enter the code sent to ${EMAIL}.`)).toBeVisible();
  await account.getByRole("textbox", { name: "Code" }).fill("123456");
  await account.getByRole("button", { name: "Sign in" }).click();
  await expect(view(page, "Settings")).toBeVisible();
  await expect(accountRow(page)).toHaveAccessibleName(new RegExp(EMAIL));
}

for (const scheme of ["light", "dark"] as const) {
  test(`signs in with a 6-digit email code behind invisible Turnstile, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await installedApp(page);
    const seen = await server(page);
    await openAt(page);
    // Alerts not offered on this run: answered before.
    await local(page, { store: "device", op: "put", key: "alerts", value: { offered: true, focusStep: true } });
    await page.reload();
    await expect(primary(page)).toBeVisible();
    await openSettings(page);
    await expect(accountRow(page)).toHaveAccessibleName(/Account\s*Sign in/);

    await accountRow(page).click();
    const account = view(page, "Account");
    await expect(account.getByRole("textbox", { name: "Email" })).toBeVisible();
    await expectNoAxeViolations(page, "sign in, email");
    await account.getByRole("textbox", { name: "Email" }).fill(` ${EMAIL.toUpperCase()} `);
    // Return sends, as the button does.
    await account.getByRole("textbox", { name: "Email" }).press("Enter");
    await expect(account.getByText(`Enter the code sent to ${EMAIL}.`)).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { turnstileCalls: string[] }).turnstileCalls)).toEqual(["turnstile", "turnstile removed"]);
    const [otp] = requested(seen, "/auth/v1/otp");
    expect(otp.postDataJSON()).toEqual({ email: EMAIL, create_user: true, data: {}, gotrue_meta_security: { captcha_token: "turnstile-token" } });
    const code = account.getByRole("textbox", { name: "Code" });
    await expect(code).toBeFocused();
    await expect(code).toHaveAttribute("autocomplete", "one-time-code");
    await expectNoAxeViolations(page, "sign in, code");

    await code.fill("12 34 56");
    await expect(code).toHaveValue("123456");
    await account.getByRole("button", { name: "Sign in" }).click();
    await expect(view(page, "Settings")).toBeVisible();
    await expect(accountRow(page)).toHaveAccessibleName(new RegExp(`Account\\s*${EMAIL}`));
    const [verify] = requested(seen, "/auth/v1/verify");
    expect(verify.postDataJSON()).toEqual({ type: "email", email: EMAIL, token: "123456" });
    // No anonymous identity on this device: nothing to join.
    expect(requested(seen, "/api/account/join")).toEqual([]);
    expect((await storedDevice(page))?.identity).toMatchObject({ email: EMAIL, accessToken: "account-1" });
    await expectNoAxeViolations(page, "Settings, signed in");

    await accountRow(page).click();
    await expect(view(page, "Account").getByText(EMAIL)).toBeVisible();
    await expect(view(page, "Account").getByRole("button", { name: "Delete account" })).toBeDisabled();
    await expectNoAxeViolations(page, "account, signed in");
  });
}

test("converts the device's anonymous identity: the subscription moves and the running Break's Alert is asked for again as the account", async ({ page }) => {
  await installedApp(page);
  const seen = await server(page);
  await openAt(page);
  // Alerts on from the first-run offer: an anonymous identity.
  await page.getByRole("dialog", { name: "Know when time is up" }).getByRole("button", { name: "Turn on alerts" }).click();
  await page.getByRole("dialog", { name: "Allow Flowtime in your Focus modes" }).getByRole("button", { name: "Done" }).click();
  await page.clock.runFor(GUARD);
  await tap(page, "Start Focus");
  await page.clock.runFor(50 * MINUTE);
  await tap(page, "Take a break");
  await tap(page, "Start break");
  await expect.poll(() => requested(seen, "/api/alerts/break-end").length).toBe(1);
  expect(await bearer(requested(seen, "/api/alerts/break-end")[0])).toBe("Bearer anonymous-1");

  await openSettings(page);
  await signIn(page);
  const [join] = requested(seen, "/api/account/join");
  expect(await bearer(join)).toBe("Bearer account-1");
  expect(join.postDataJSON()).toEqual({ anonymous: "anonymous-1" });
  const subscriptions = requested(seen, "/api/alerts/subscription");
  expect(await bearer(subscriptions.at(-1)!)).toBe("Bearer account-1");
  // The anonymous identity's Alert was cancelled by the join: the Break's is scheduled again, as the account.
  await expect.poll(() => requested(seen, "/api/alerts/break-end").length).toBe(2);
  expect(await bearer(requested(seen, "/api/alerts/break-end")[1])).toBe("Bearer account-1");
  // Later requests go as the account.
  expect((await storedDevice(page))?.identity).toMatchObject({ email: EMAIL });
});

test("a join that fails leaves the device as it was, and the running Break's Alert is asked for again", async ({ page }) => {
  await installedApp(page);
  const seen = await server(page, { join: 503 });
  await openAt(page);
  await page.getByRole("dialog", { name: "Know when time is up" }).getByRole("button", { name: "Turn on alerts" }).click();
  await page.getByRole("dialog", { name: "Allow Flowtime in your Focus modes" }).getByRole("button", { name: "Done" }).click();
  await page.clock.runFor(GUARD);
  await tap(page, "Start Focus");
  await page.clock.runFor(50 * MINUTE);
  await tap(page, "Take a break");
  await tap(page, "Start break");
  await expect.poll(() => requested(seen, "/api/alerts/break-end").length).toBe(1);

  await openSettings(page);
  await accountRow(page).click();
  const account = view(page, "Account");
  await account.getByRole("textbox", { name: "Email" }).fill(EMAIL);
  await account.getByRole("button", { name: "Send code" }).click();
  await account.getByRole("textbox", { name: "Code" }).fill("123456");
  await account.getByRole("button", { name: "Sign in" }).click();
  await expect(account.getByRole("alert")).toHaveText("Couldn’t sign in. Try again.");
  // The session the code started is ended; the device keeps its anonymous identity.
  expect(await bearer(requested(seen, "/auth/v1/logout")[0])).toBe("Bearer account-1");
  expect((await storedDevice(page))?.identity).toMatchObject({ accessToken: "anonymous-1" });
  // The join may have cancelled its Alert on the server: it is asked for again.
  await expect.poll(() => requested(seen, "/api/alerts/break-end").length).toBe(2);
  expect(await bearer(requested(seen, "/api/alerts/break-end")[1])).toBe("Bearer anonymous-1");
});

for (const scheme of ["light", "dark"] as const) {
  test(`any other address gets a plain message, and no code step, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await installedApp(page);
    await server(page, { otp: 403 });
    await openAt(page);
    await page.getByRole("dialog", { name: "Know when time is up" }).getByRole("button", { name: "Not now" }).click();
    await openSettings(page);
    await accountRow(page).click();
    const account = view(page, "Account");
    await account.getByRole("textbox", { name: "Email" }).fill("someone@example.com");
    await account.getByRole("button", { name: "Send code" }).click();
    await expect(account.getByRole("alert")).toHaveText("Flowtime isn’t open for new accounts yet.");
    await expect(account.getByRole("textbox", { name: "Code" })).toHaveCount(0);
    await expectNoAxeViolations(page, "sign in, refused");
  });

  test(`a wrong code says so; a new code can be sent, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await installedApp(page);
    const seen = await server(page, { verify: 403 });
    await openAt(page);
    await page.getByRole("dialog", { name: "Know when time is up" }).getByRole("button", { name: "Not now" }).click();
    await openSettings(page);
    await accountRow(page).click();
    const account = view(page, "Account");
    await account.getByRole("textbox", { name: "Email" }).fill(EMAIL);
    await account.getByRole("button", { name: "Send code" }).click();
    await account.getByRole("textbox", { name: "Code" }).fill("654321");
    await account.getByRole("button", { name: "Sign in" }).click();
    await expect(account.getByRole("alert")).toHaveText("That code didn’t work. Check it, or send a new one.");
    await expectNoAxeViolations(page, "code step, wrong code");
    await account.getByRole("button", { name: "Send a new code" }).click();
    await expect(account.getByRole("status")).toHaveText("New code sent.");
    expect(requested(seen, "/auth/v1/otp")).toHaveLength(2);
    await expectNoAxeViolations(page, "code step, new code sent");
    await account.getByRole("button", { name: "Change email" }).click();
    await expect(account.getByRole("textbox", { name: "Email" })).toHaveValue(EMAIL);
  });
}

test("signing out returns the device to device-only mode and keeps its History", async ({ page }) => {
  await installedApp(page);
  const seen = await server(page);
  await openAt(page);
  await page.getByRole("dialog", { name: "Know when time is up" }).getByRole("button", { name: "Turn on alerts" }).click();
  await page.getByRole("dialog", { name: "Allow Flowtime in your Focus modes" }).getByRole("button", { name: "Done" }).click();
  await page.clock.runFor(GUARD);
  await tap(page, "Start Focus");
  await page.clock.runFor(50 * MINUTE);
  await tap(page, "Take a break");
  await tap(page, "Start break");
  await openSettings(page);
  await signIn(page);
  await expect.poll(() => requested(seen, "/api/alerts/break-end").length).toBe(2);
  const { sessionId, alertId } = requested(seen, "/api/alerts/break-end")[1].postDataJSON();

  await accountRow(page).click();
  await view(page, "Account").getByRole("button", { name: "Sign out" }).click();
  await expect(view(page, "Settings")).toBeVisible();
  await expect(accountRow(page)).toHaveAccessibleName(/Account\s*Sign in/);

  // On the server, as the account: the Break's Alert cancelled, this device's subscription removed, the session ended.
  const cancel = requested(seen, "/api/alerts/cancel").at(-1)!;
  expect(await bearer(cancel)).toBe("Bearer account-1");
  expect(cancel.postDataJSON()).toEqual({ kind: "breakEnd", sessionId, alertId });
  const [removed] = requested(seen, "/api/alerts/subscription").filter((request) => request.method() === "DELETE");
  expect(removed.postDataJSON()).toEqual({ endpoint: "https://web.push.apple.com/device" });
  expect(await bearer(removed)).toBe("Bearer account-1");
  expect(await bearer(requested(seen, "/auth/v1/logout")[0])).toBe("Bearer account-1");

  // Device-only: no identity, Alerts off; History stays until it syncs to the account (#44).
  expect(await storedDevice(page)).toMatchObject({ identity: null, on: false, pending: null });
  await view(page, "Settings").getByRole("button", { name: "Back" }).click();
  await expect(view(page, "History").getByText("Focus", { exact: true }).first()).toBeVisible();
  const signedOutRequests = seen.requests.length;
  await page.clock.runFor(20 * MINUTE);
  expect(requested(seen, "/api/alerts/break-end")).toHaveLength(2);
  expect(seen.requests.length).toBe(signedOutRequests);
  // The Break has ended: the start screen offers Alerts again.
  // On the Mac, History is a column beside the timer; on iPhone, a sheet over it.
  const close = page.getByRole("button", { name: "Close History", exact: true });
  if (await close.isVisible()) await close.click();
  await expect(page.locator(".alert-notice").filter({ hasText: "Alerts off · Turn on" })).toBeVisible();
});

for (const scheme of ["light", "dark"] as const) {
  test(`signing out warns first about changes not yet sent, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await installedApp(page);
    const seen = await server(page);
    await openAt(page);
    await page.getByRole("dialog", { name: "Know when time is up" }).getByRole("button", { name: "Not now" }).click();
    await openSettings(page);
    await signIn(page);
    // Three changes the server hasn't taken (History sync fills the outbox).
    for (const id of ["a", "b", "c"]) {
      await local(page, { store: "outbox", op: "put", value: { id, madeAt: T0.toISOString() } });
    }

    await accountRow(page).click();
    const account = view(page, "Account");
    await account.getByRole("button", { name: "Sign out" }).click();
    const warning = account.getByRole("alertdialog", { name: "3 changes haven’t synced. Sign out anyway?" });
    await expect(warning).toBeVisible();
    expect(requested(seen, "/auth/v1/logout")).toEqual([]);
    await expectNoAxeViolations(page, "sign-out warning");

    await warning.getByRole("button", { name: "Cancel" }).click();
    await expect(account.getByRole("button", { name: "Sign out" })).toBeVisible();
    expect((await storedDevice(page))?.identity).toMatchObject({ email: EMAIL });

    await account.getByRole("button", { name: "Sign out" }).click();
    await account.getByRole("alertdialog").getByRole("button", { name: "Sign out" }).click();
    await expect(accountRow(page)).toHaveAccessibleName(/Account\s*Sign in/);
    expect(await local<number>(page, { store: "outbox", op: "count" })).toBe(0);
  });
}

for (const scheme of ["light", "dark"] as const) {
  test(`a sign-out the device can't finish says so, and keeps the account, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await installedApp(page);
    const seen = await server(page);
    await openAt(page);
    await page.getByRole("dialog", { name: "Know when time is up" }).getByRole("button", { name: "Not now" }).click();
    await openSettings(page);
    await signIn(page);
    await accountRow(page).click();
    // The device's Alert lock fails: signing out can't change the device.
    await page.evaluate(() => {
      Object.defineProperty(LockManager.prototype, "request", { value: () => Promise.reject(new Error("The lock failed")) });
    });
    expect(await page.evaluate(() => navigator.locks.request("x", async () => {}).then(() => "held", () => "failed"))).toBe("failed");
    const account = view(page, "Account");
    await account.getByRole("button", { name: "Sign out" }).click();
    await expect(account.getByRole("alert")).toHaveText("Couldn’t sign out. Try again.");
    expect(requested(seen, "/auth/v1/logout")).toEqual([]);
    expect((await storedDevice(page))?.identity).toMatchObject({ email: EMAIL });
    await expectNoAxeViolations(page, "sign out failed");
  });
}

for (const scheme of ["light", "dark"] as const) {
  test(`the privacy note opens from Settings and from sign-in, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await installedApp(page);
    await server(page);
    await openAt(page);
    await page.getByRole("dialog", { name: "Know when time is up" }).getByRole("button", { name: "Not now" }).click();
    await openSettings(page);

    await view(page, "Settings").getByRole("button", { name: "Privacy" }).click();
    const privacy = view(page, "Privacy");
    for (const heading of ["On this device", "On the server", "Services", "Where, and who can see it", "Deleting it"]) {
      await expect(privacy.getByRole("heading", { name: heading })).toBeVisible();
    }
    await expect(privacy).toContainText("held in the UK");
    await expect(privacy).toContainText("Flowtime’s owner can technically see what is stored there.");
    for (const service of ["Supabase", "Vercel", "Apple Push", "Resend", "Cloudflare"]) await expect(privacy).toContainText(service);
    await expectNoAxeViolations(page, "privacy note");
    await privacy.getByRole("button", { name: "Back" }).click();
    await expect(view(page, "Settings")).toBeVisible();

    await accountRow(page).click();
    await view(page, "Account").getByRole("button", { name: "Privacy" }).click();
    await expect(view(page, "Privacy")).toBeVisible();
    await view(page, "Privacy").getByRole("button", { name: "Back" }).click();
    await expect(view(page, "Account").getByRole("textbox", { name: "Email" })).toBeVisible();
  });
}
