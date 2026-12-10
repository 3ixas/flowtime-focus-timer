import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, test, type Page, type Request } from "@playwright/test";

// The account (#42, #43): Settings → Account signs in with a passkey or a
// 6-digit email code behind invisible Turnstile, offers a passkey after a code
// sign-in, converts the device's anonymous identity, adds the device's
// History to the account (#44), and signs out to device-only mode, clearing
// the History the account holds and warning first about changes not yet
// sent; the privacy
// note opens from sign-in and from Settings. Every test runs as the installed
// Home Screen app, where the passkey prompt comes from the system. The passkey
// itself is stood in for here (WebKit under Playwright has no authenticator);
// Supabase's side of it is tested against a local Supabase. Supabase and the app's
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
/** The message shown, whichever place it shows in (the passkey's, or the email step's). */
const problem = (scope: Locator) => scope.getByRole("alert").filter({ hasText: /\S/ });
const accountRow = (page: Page) => view(page, "Settings").getByRole("button", { name: /^Account/ });

/**
 * The installed app with permission granted, a push subscription and
 * Turnstile passing; the first-run offers already answered. Turnstile's calls
 * are recorded on `window.turnstileCalls`. A passkey stands in for iCloud
 * Keychain's: `window.passkeyAnswer` set to "cancel" makes the person cancel
 * the prompt, and "exists" finds the passkey already on the device; each ceremony is recorded on `window.passkeyCalls`, with
 * whether the tap's activation was still live when it started.
 */
async function installedApp(page: Page) {
  await page.addInitScript(() => {
    const calls: string[] = [];
    Object.assign(window, { turnstileCalls: calls });
    const passkeyCalls: { kind: string; challenge: string; activated: boolean | null }[] = [];
    Object.assign(window, { passkeyCalls });
    if (typeof window.PublicKeyCredential !== "function") Object.assign(window, { PublicKeyCredential: class PublicKeyCredential {} });
    const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const passkey = (response: object) => {
      const credential = Object.create(window.PublicKeyCredential.prototype);
      const rawId = Uint8Array.of(1, 2, 3, 4).buffer;
      for (const [name, value] of Object.entries({
        id: "AQIDBA",
        rawId,
        type: "public-key",
        authenticatorAttachment: "platform",
        response,
        getClientExtensionResults: () => ({}),
      })) {
        Object.defineProperty(credential, name, { value });
      }
      return credential as PublicKeyCredential;
    };
    const ceremony = async (kind: string, options: CredentialCreationOptions | CredentialRequestOptions) => {
      const challenge = encode(new Uint8Array(options.publicKey!.challenge as ArrayBuffer));
      passkeyCalls.push({ kind, challenge, activated: navigator.userActivation?.isActive ?? null });
      const answer = (window as unknown as { passkeyAnswer?: string }).passkeyAnswer;
      if (answer === "cancel") throw new DOMException("The operation either timed out or was not allowed.", "NotAllowedError");
      // This device already holds the account's passkey, which the server listed to leave out.
      if (answer === "exists" && kind === "create") throw new DOMException("The credential is already registered.", "InvalidStateError");
      const bytes = (text: string) => new TextEncoder().encode(text).buffer;
      const clientDataJSON = bytes(JSON.stringify({ type: `webauthn.${kind}`, challenge, origin: location.origin }));
      return kind === "create"
        ? passkey({ clientDataJSON, attestationObject: bytes("attestation"), getTransports: () => ["internal", "hybrid"] })
        : passkey({ clientDataJSON, authenticatorData: bytes("data"), signature: bytes("signature"), userHandle: bytes("owner") });
    };
    Object.defineProperty(navigator, "credentials", {
      value: {
        get: (options: CredentialRequestOptions) => ceremony("get", options),
        create: (options: CredentialCreationOptions) => ceremony("create", options),
      },
    });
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

/** A synced record, as the server holds it. */
interface Held {
  kind: string;
  id: string;
  fields: Record<string, unknown>;
  stamps: Record<string, string>;
  seq: number;
}

interface Server {
  requests: Request[];
  /** The account's synced records: what History sync pushed, and any the test put there. */
  records: Held[];
  /** The account was deleted (#46): Supabase Auth no longer knows it. */
  deleted: boolean;
}

const ANONYMOUS = { access_token: "anonymous-1", refresh_token: "anonymous-refresh", expires_in: 3600, user: { id: "visitor", is_anonymous: true } };
/** An access token as Supabase Auth issues them: a JWT naming the account. */
const jwt = (claims: object) =>
  ["{\"alg\":\"HS256\"}", JSON.stringify(claims), "signature"].map((part) => Buffer.from(part).toString("base64url")).join(".");
const ACCOUNT_TOKEN = jwt({ sub: "6f0c3d2e-0000-4000-8000-000000000001", is_anonymous: false });
const ACCOUNT = { access_token: ACCOUNT_TOKEN, refresh_token: "account-refresh", expires_in: 3600, user: { id: "owner", email: EMAIL, is_anonymous: false } };
/** A passkey challenge, each one new: valid for 5 minutes of the page's clock. */
const challenges = { count: 0 };
const challenge = () => {
  challenges.count += 1;
  return { challenge_id: `challenge-${challenges.count}`, expires_at: T0.getTime() / 1000 + 300 };
};
const challengeBytes = (count: number) => Buffer.from([count]).toString("base64url");

/**
 * Supabase and the app's routes, answering as they would. `passkeys` is the
 * account's list of passkeys (null: the list can't be read), and grows when
 * one is added; `passkeyVerify` answers a passkey sign-in.
 */
async function server(
  page: Page,
  {
    otp = 200,
    verify = 200,
    join = 200,
    passkeys = null as { id: string; friendly_name: string }[] | null,
    passkeyVerify = 200,
    failedChallenges = 0,
    challengeRefusal = 500,
    push = 200,
    records = [] as Held[],
    /** What `DELETE /api/account` answers, in turn; the last answer repeats. */
    deletion = [200] as number[],
    refresh = 200,
  } = {},
): Promise<Server> {
  const seen: Server = { requests: [], records, deleted: false };
  await page.route(`${SUPABASE}/**`, async (route) => {
    seen.requests.push(route.request());
    const path = new URL(route.request().url()).pathname;
    if (path === "/auth/v1/signup") return route.fulfill({ json: ANONYMOUS });
    if (path === "/auth/v1/passkeys/authentication/options") {
      if (failedChallenges-- > 0) return route.fulfill({ status: challengeRefusal, json: {} });
      const issued = challenge();
      return route.fulfill({
        json: { ...issued, options: { challenge: challengeBytes(challenges.count), rpId: "flowtime.eliasb.dev", timeout: 300000, userVerification: "preferred" } },
      });
    }
    if (path === "/auth/v1/passkeys/authentication/verify") {
      if (passkeyVerify !== 200) return route.fulfill({ status: passkeyVerify, json: { error_code: "webauthn_verification_failed" } });
      return route.fulfill({ json: ACCOUNT });
    }
    if (path === "/auth/v1/passkeys/registration/options") {
      const issued = challenge();
      return route.fulfill({
        json: {
          ...issued,
          options: {
            challenge: challengeBytes(challenges.count),
            rp: { id: "flowtime.eliasb.dev", name: "Flowtime" },
            user: { id: "b3duZXI", name: EMAIL, displayName: EMAIL },
            pubKeyCredParams: [{ type: "public-key", alg: -7 }],
            excludeCredentials: (passkeys ?? []).map(() => ({ id: "AQIDBA", type: "public-key" })),
            authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
          },
        },
      });
    }
    if (path === "/auth/v1/passkeys/registration/verify") {
      passkeys?.push({ id: "passkey-1", friendly_name: "iCloud Keychain" });
      return route.fulfill({ json: { id: "passkey-1", friendly_name: "iCloud Keychain", created_at: T0.toISOString() } });
    }
    if (path === "/auth/v1/passkeys") {
      if (!passkeys) return route.fulfill({ status: 404, json: {} });
      return route.fulfill({ json: passkeys });
    }
    if (path === "/auth/v1/otp") {
      if (otp === 403) return route.fulfill({ status: 403, json: { code: 403, msg: "Flowtime isn’t open for new accounts yet." } });
      return route.fulfill({ status: otp, json: {} });
    }
    if (path === "/auth/v1/verify") {
      if (verify !== 200) return route.fulfill({ status: verify, json: { error_code: "otp_expired" } });
      return route.fulfill({ json: ACCOUNT });
    }
    if (path === "/auth/v1/logout") return route.fulfill({ status: 204 });
    if (path === "/auth/v1/token") {
      if (refresh !== 200) return route.fulfill({ status: refresh, json: { error_code: "refresh_token_not_found" } });
      return route.fulfill({ json: ACCOUNT });
    }
    // Whether the account is still there (#46): deleted, it's gone.
    if (path === "/auth/v1/user") {
      if (seen.deleted) return route.fulfill({ status: 403, json: { code: 403, error_code: "user_not_found" } });
      return route.fulfill({ json: ACCOUNT.user });
    }
    // History sync: the records, merged by the server (here, the later push replaces).
    if (path === "/rest/v1/rpc/push_records") {
      if (push !== 200) return route.fulfill({ status: push, json: {} });
      for (const change of route.request().postDataJSON().changes as Held[]) {
        const index = records.findIndex((held) => held.kind === change.kind && held.id === change.id);
        const next = { ...change, seq: Math.max(0, ...records.map((held) => held.seq)) + 1 };
        if (index === -1) records.push(next);
        else records[index] = next;
      }
      return route.fulfill({ status: 204 });
    }
    if (path === "/rest/v1/records") {
      const after = Number(/^gt\.(\d+)$/.exec(new URL(route.request().url()).searchParams.get("seq") ?? "")?.[1] ?? 0);
      return route.fulfill({ json: records.filter((held) => held.seq > after).sort((a, b) => a.seq - b.seq) });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  await page.route("**/api/**", async (route) => {
    seen.requests.push(route.request());
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/health")) return route.fulfill({ json: { subscription: "live", failed: null } });
    if (path.endsWith("/join")) return route.fulfill({ status: join, json: join === 200 ? { joined: true } : { error: "unavailable" } });
    if (path === "/api/account") {
      const status = deletion.length > 1 ? deletion.shift()! : deletion[0];
      if (status !== 200) return route.fulfill({ status, json: { error: "unavailable" } });
      seen.deleted = true;
      records.splice(0);
      return route.fulfill({ json: { deleted: true } });
    }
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
  store: "device" | "outbox" | "sessions";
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

/** A closed Session from `start`, 25 minutes of Focus, every field edited at its end. */
function closedSession(id: string, start: number) {
  const iso = (time: number) => new Date(time).toISOString();
  const end = start + 25 * MINUTE;
  const fields = {
    focusStart: iso(start),
    focusEnd: iso(end),
    breakRatio: 5,
    breakStart: null,
    breakPlannedEnd: null,
    breakEnd: null,
    endedAt: iso(end),
    checkInAnsweredAt: null,
    intention: null,
    note: null,
    tagIds: [],
    origin: "timer",
    deletedAt: null,
  };
  const stamps = Object.fromEntries(Object.keys(fields).map((field) => [field, iso(end)]));
  return { fields, stamps, session: { id, ...fields, updatedAt: stamps, lastSeenAt: iso(end) } };
}

const CLOSED = ["5b1f0000-0000-4000-8000-00000000000a", "5b1f0000-0000-4000-8000-00000000000b", "5b1f0000-0000-4000-8000-00000000000c"];

/** Sessions on this device made before sync (or while signed out): each marked to send. */
async function sessionsOnDevice(page: Page, ids: string[]) {
  for (const [index, id] of ids.entries()) {
    await local(page, { store: "sessions", op: "put", value: closedSession(id, T0.getTime() - (index + 2) * HOUR).session });
    await local(page, { store: "outbox", op: "put", value: { id: `session:${id}`, madeAt: T0.toISOString(), version: id } });
  }
}

const storedDevice = (page: Page) =>
  local<{ identity: { email?: string; accessToken: string } | null; on: boolean; pending: unknown } | undefined>(page, {
    store: "device",
    op: "get",
    key: "alerts",
  });

/** Signs in from Settings → Account with the email code; `stays: false` when the device may be signed out again at once. */
async function signIn(page: Page, { stays = true } = {}) {
  await accountRow(page).click();
  const account = view(page, "Account");
  await account.getByRole("textbox", { name: "Email" }).fill(` ${EMAIL.toUpperCase()} `);
  await account.getByRole("button", { name: "Send code" }).click();
  await expect(account.getByText(`Enter the code sent to ${EMAIL}.`)).toBeVisible();
  await account.getByRole("textbox", { name: "Code" }).fill("123456");
  await account.getByRole("button", { name: "Sign in" }).click();
  await expect(view(page, "Settings")).toBeVisible();
  if (stays) await expect(accountRow(page)).toHaveAccessibleName(new RegExp(EMAIL));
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
    // Once for the passkey's challenge, fetched on opening, and once for the code; each inside the dialog.
    expect(await page.evaluate(() => (window as unknown as { turnstileCalls: string[] }).turnstileCalls)).toEqual([
      "turnstile",
      "turnstile removed",
      "turnstile",
      "turnstile removed",
    ]);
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
    expect((await storedDevice(page))?.identity).toMatchObject({ email: EMAIL, accessToken: ACCOUNT_TOKEN });
    await expectNoAxeViolations(page, "Settings, signed in");

    await accountRow(page).click();
    await expect(view(page, "Account").getByText(EMAIL)).toBeVisible();
    await expect(view(page, "Account").getByRole("button", { name: "Delete account" })).toBeEnabled();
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
  expect(await bearer(join)).toBe(`Bearer ${ACCOUNT_TOKEN}`);
  expect(join.postDataJSON()).toEqual({ anonymous: "anonymous-1" });
  const subscriptions = requested(seen, "/api/alerts/subscription");
  expect(await bearer(subscriptions.at(-1)!)).toBe(`Bearer ${ACCOUNT_TOKEN}`);
  // The anonymous identity's Alert was cancelled by the join: the Break's is scheduled again, as the account.
  await expect.poll(() => requested(seen, "/api/alerts/break-end").length).toBe(2);
  expect(await bearer(requested(seen, "/api/alerts/break-end")[1])).toBe(`Bearer ${ACCOUNT_TOKEN}`);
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
  await expect(problem(account)).toHaveText("Couldn’t sign in. Try again.");
  // The session the code started is ended; the device keeps its anonymous identity.
  expect(await bearer(requested(seen, "/auth/v1/logout")[0])).toBe(`Bearer ${ACCOUNT_TOKEN}`);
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
    await expect(problem(account)).toHaveText("Flowtime isn’t open for new accounts yet.");
    // Under the field, not under the passkey's button.
    expect((await problem(account).boundingBox())!.y).toBeGreaterThan((await account.getByRole("textbox", { name: "Email" }).boundingBox())!.y);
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
    await expect(problem(account)).toHaveText("That code didn’t work. Check it, or send a new one.");
    await expectNoAxeViolations(page, "code step, wrong code");
    await account.getByRole("button", { name: "Send a new code" }).click();
    await expect(account.getByRole("status")).toHaveText("New code sent.");
    expect(requested(seen, "/auth/v1/otp")).toHaveLength(2);
    await expectNoAxeViolations(page, "code step, new code sent");
    await account.getByRole("button", { name: "Change email" }).click();
    await expect(account.getByRole("textbox", { name: "Email" })).toHaveValue(EMAIL);
  });
}

test("signing out returns the device to device-only mode; the account keeps its History, the device keeps the open Session", async ({ page }) => {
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
  await sessionsOnDevice(page, [CLOSED[0], CLOSED[1]]);
  await openSettings(page);
  await signIn(page);
  await expect.poll(() => requested(seen, "/api/alerts/break-end").length).toBe(2);
  // The closed Sessions went to the account, and the open one (the running Break) at once, for the account's other devices (#45).
  expect(seen.records.filter((held) => CLOSED.includes(held.id)).map((held) => held.id).sort()).toEqual([CLOSED[0], CLOSED[1]]);
  const [open] = seen.records.filter((held) => !CLOSED.includes(held.id));
  expect(open.fields).toMatchObject({ endedAt: null, deletedAt: null, breakEnd: null });
  const { sessionId, alertId } = requested(seen, "/api/alerts/break-end")[1].postDataJSON();

  await accountRow(page).click();
  await view(page, "Account").getByRole("button", { name: "Sign out" }).click();
  await expect(view(page, "Settings")).toBeVisible();
  await expect(accountRow(page)).toHaveAccessibleName(/Account\s*Sign in/);

  // On the server, as the account: the Break's Alert cancelled, this device's subscription removed, the session ended.
  const cancel = requested(seen, "/api/alerts/cancel").at(-1)!;
  expect(await bearer(cancel)).toBe(`Bearer ${ACCOUNT_TOKEN}`);
  expect(cancel.postDataJSON()).toEqual({ kind: "breakEnd", sessionId, alertId });
  const [removed] = requested(seen, "/api/alerts/subscription").filter((request) => request.method() === "DELETE");
  expect(removed.postDataJSON()).toEqual({ endpoint: "https://web.push.apple.com/device" });
  expect(await bearer(removed)).toBe(`Bearer ${ACCOUNT_TOKEN}`);
  expect(await bearer(requested(seen, "/auth/v1/logout")[0])).toBe(`Bearer ${ACCOUNT_TOKEN}`);

  // Device-only: no identity, Alerts off; the account's History gone from the device, the open Session kept.
  expect(await storedDevice(page)).toMatchObject({ identity: null, on: false, pending: null });
  expect(await local<number>(page, { store: "sessions", op: "count" })).toBe(1);
  // Nothing is left to send: the account has the open Session too, and the next sign-in marks everything.
  expect(await local<number>(page, { store: "outbox", op: "count" })).toBe(0);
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
    const seen = await server(page, { push: 503 });
    await openAt(page);
    await page.getByRole("dialog", { name: "Know when time is up" }).getByRole("button", { name: "Not now" }).click();
    // Three Sessions the server can't take yet.
    await sessionsOnDevice(page, CLOSED);
    await openSettings(page);
    await signIn(page);
    expect(requested(seen, "/rest/v1/rpc/push_records").length).toBeGreaterThan(0);
    // Not added: nothing says so.
    await expect(view(page, "Settings").getByText(/^Added /)).toHaveCount(0);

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
    // What the account doesn't hold stays on the device, marked, to join it at the next sign-in.
    expect(await local<number>(page, { store: "sessions", op: "count" })).toBe(3);
    expect(await local<number>(page, { store: "outbox", op: "count" })).toBe(3);
  });
}

for (const scheme of ["light", "dark"] as const) {
  test(`signing in adds the device's History to the account, and says so, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await installedApp(page);
    // One Session the account already holds, from another device.
    const other = closedSession(CLOSED[2], T0.getTime() - 30 * HOUR);
    const seen = await server(page, { records: [{ kind: "session", id: CLOSED[2], fields: other.fields, stamps: other.stamps, seq: 1 }] });
    await openAt(page);
    await page.getByRole("dialog", { name: "Know when time is up" }).getByRole("button", { name: "Not now" }).click();
    await sessionsOnDevice(page, [CLOSED[0], CLOSED[1]]);
    await openSettings(page);
    await signIn(page);

    await expect(view(page, "Settings").getByRole("status")).toHaveText("Added 2 Sessions from this device.");
    const [pushed] = requested(seen, "/rest/v1/rpc/push_records");
    expect(await bearer(pushed)).toBe(`Bearer ${ACCOUNT_TOKEN}`);
    expect(seen.records.map((held) => held.id).sort()).toEqual([...CLOSED].sort());
    // The account's Session came to this device too.
    expect(await local<number>(page, { store: "sessions", op: "count" })).toBe(3);
    expect(await local<number>(page, { store: "outbox", op: "count" })).toBe(0);
    await expectNoAxeViolations(page, "Settings, History added");

    // Opening Account clears the notice.
    await accountRow(page).click();
    await view(page, "Account").getByRole("button", { name: "Back" }).click();
    await expect(view(page, "Settings").getByText(/^Added /)).toHaveCount(0);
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
    await expect(problem(account)).toHaveText("Couldn’t sign out. Try again.");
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
    // Synced History is on the server, and signing out takes this device's copy.
    await expect(privacy).toContainText("your Sessions, Notes, tags and settings, so your devices share them");
    await expect(privacy).toContainText("Signing out removes this device’s subscription and the History it has synced; the account keeps it.");
    await expect(privacy).toContainText("Delete account removes everything the server holds about you at once, and signs out every device.");
    await expect(privacy).toContainText("Without an account, turning Alerts off removes this device’s subscription and Alerts from the server.");
    await expect(privacy).not.toContainText("coming soon");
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

// --- Delete account (#46) -------------------------------------------------------------

/**
 * The share sheet, the iPhone's way to save a file: what it was given is
 * recorded on `window.shared`; `window.shareAnswer` set to "cancel" closes it
 * unsaved. A Mac downloads instead.
 */
async function shareSheet(page: Page) {
  await page.addInitScript(() => {
    const shared: string[] = [];
    Object.assign(window, { shared });
    Object.assign(navigator, {
      canShare: (data: ShareData) => Boolean(data.files?.length),
      share: async (data: ShareData) => {
        if ((window as unknown as { shareAnswer?: string }).shareAnswer === "cancel") throw new DOMException("Share canceled", "AbortError");
        for (const file of data.files ?? []) shared.push(file.name);
      },
    });
  });
}

/** Exports from the offer before deleting: shared on an iPhone, downloaded on a Mac. The file's name. */
async function exportFromOffer(page: Page, offer: Locator): Promise<string> {
  const button = offer.getByRole("button", { name: "Export CSV" });
  if (!test.info().project.use.isMobile) {
    const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
    return download.suggestedFilename();
  }
  await button.click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { shared: string[] }).shared.length)).toBe(1);
  return page.evaluate(() => (window as unknown as { shared: string[] }).shared[0]);
}

const deletions = (seen: Server) => requested(seen, "/api/account").filter((request) => request.method() === "DELETE");

for (const scheme of ["light", "dark"] as const) {
  test(`Delete account offers the export first, then asks; deleting signs this device out and says so, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await installedApp(page);
    await shareSheet(page);
    const seen = await server(page);
    await openAt(page);
    await page.getByRole("dialog", { name: "Know when time is up" }).getByRole("button", { name: "Not now" }).click();
    await sessionsOnDevice(page, [CLOSED[0], CLOSED[1]]);
    await openSettings(page);
    await signIn(page);
    expect(seen.records).toHaveLength(2);

    await accountRow(page).click();
    const account = view(page, "Account");
    await account.getByRole("button", { name: "Delete account" }).click();
    const offer = account.getByRole("alertdialog", { name: /^Deleting the account removes your History from the server and signs out every device\. Export it first\?$/ });
    await expect(offer).toBeVisible();
    await expect(offer.getByRole("button", { name: "Export CSV" })).toBeFocused();
    await expect(account.getByRole("button", { name: "Sign out" })).toHaveCount(0);
    await expectNoAxeViolations(page, "Delete account: export offered");

    expect(await exportFromOffer(page, offer)).toBe("flowtime-2026-12-05.csv");
    const confirm = account.getByRole("alertdialog", { name: "Delete the account? This can’t be undone." });
    await expect(confirm).toBeVisible();
    await expect(confirm.getByRole("button", { name: "Cancel" })).toBeFocused();
    expect(deletions(seen)).toEqual([]);
    await expectNoAxeViolations(page, "Delete account: confirm");

    await confirm.getByRole("button", { name: "Delete account" }).click();
    await expect(view(page, "Settings")).toBeVisible();
    await expect(accountRow(page)).toHaveAccessibleName(/Account\s*Sign in/);
    await expect(view(page, "Settings").getByRole("status").first()).toHaveText("Account deleted.");
    // One request, as the account: the server deletes everything it holds and signs out every device.
    expect(deletions(seen)).toHaveLength(1);
    expect(await bearer(deletions(seen)[0])).toBe(`Bearer ${ACCOUNT_TOKEN}`);
    expect(seen.records).toEqual([]);
    // This device is signed out, as a sign-out leaves it: the account's History gone from it.
    expect(await storedDevice(page)).toMatchObject({ identity: null, on: false, pending: null });
    expect(await local<number>(page, { store: "sessions", op: "count" })).toBe(0);
    expect(await local<number>(page, { store: "outbox", op: "count" })).toBe(0);
    await expectNoAxeViolations(page, "Settings, account deleted");

    // Nothing more is sent as the account.
    const after = seen.requests.length;
    await page.clock.runFor(10 * MINUTE);
    expect(seen.requests.slice(after).filter((request) => request.headers().authorization === `Bearer ${ACCOUNT_TOKEN}`)).toEqual([]);
  });
}

test("Continue skips the export; Cancel keeps the account", async ({ page }) => {
  await installedApp(page);
  await shareSheet(page);
  const seen = await server(page);
  await openAt(page);
  await page.getByRole("dialog", { name: "Know when time is up" }).getByRole("button", { name: "Not now" }).click();
  await openSettings(page);
  await signIn(page);
  await accountRow(page).click();
  const account = view(page, "Account");
  await account.getByRole("button", { name: "Delete account" }).click();
  await account.getByRole("alertdialog").getByRole("button", { name: "Continue" }).click();
  const confirm = account.getByRole("alertdialog", { name: "Delete the account? This can’t be undone." });
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(account.getByRole("button", { name: "Sign out" })).toBeVisible();
  // Focus returns to the row that asked.
  await expect(account.getByRole("button", { name: "Delete account" })).toBeFocused();
  expect(deletions(seen)).toEqual([]);
  expect((await storedDevice(page))?.identity).toMatchObject({ email: EMAIL });
});

test("a share sheet closed without saving keeps the export offered", async ({ page }) => {
  test.skip(!test.info().project.use.isMobile, "The iPhone shares the file; a Mac downloads it");
  await installedApp(page);
  await shareSheet(page);
  await server(page);
  await openAt(page);
  await page.getByRole("dialog", { name: "Know when time is up" }).getByRole("button", { name: "Not now" }).click();
  await openSettings(page);
  await signIn(page);
  await accountRow(page).click();
  const account = view(page, "Account");
  await account.getByRole("button", { name: "Delete account" }).click();
  await page.evaluate(() => Object.assign(window, { shareAnswer: "cancel" }));
  await account.getByRole("alertdialog").getByRole("button", { name: "Export CSV" }).click();
  await expect(account.getByRole("alertdialog", { name: /Export it first\?$/ })).toBeVisible();
  await expect(account.getByRole("alertdialog", { name: /can’t be undone/ })).toHaveCount(0);
});

for (const scheme of ["light", "dark"] as const) {
  test(`a deletion the server can't take says so, and keeps the account, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await installedApp(page);
    await shareSheet(page);
    const seen = await server(page, { deletion: [503] });
    await openAt(page);
    await page.getByRole("dialog", { name: "Know when time is up" }).getByRole("button", { name: "Not now" }).click();
    await openSettings(page);
    await signIn(page);
    await accountRow(page).click();
    const account = view(page, "Account");
    await account.getByRole("button", { name: "Delete account" }).click();
    await account.getByRole("alertdialog").getByRole("button", { name: "Continue" }).click();
    await account.getByRole("alertdialog").getByRole("button", { name: "Delete account" }).click();
    await expect(problem(account)).toHaveText("Couldn’t delete the account. Try again.");
    expect(deletions(seen)).toHaveLength(1);
    expect((await storedDevice(page))?.identity).toMatchObject({ email: EMAIL });
    await expect(account.getByRole("alertdialog", { name: /can’t be undone/ })).toBeVisible();
    await expectNoAxeViolations(page, "Delete account failed");
  });
}

test("a session already ended can't ask for the deletion: the device signs out instead", async ({ page }) => {
  await installedApp(page);
  const seen = await server(page, { refresh: 400 });
  await openAt(page);
  await page.getByRole("dialog", { name: "Know when time is up" }).getByRole("button", { name: "Not now" }).click();
  await openSettings(page);
  await signIn(page);
  // The access token needs refreshing, and the server refuses the refresh.
  const device = await storedDevice(page);
  await local(page, { store: "device", op: "put", key: "alerts", value: { ...device, identity: { ...device!.identity, expiresAt: 0 } } });
  await accountRow(page).click();
  const account = view(page, "Account");
  await account.getByRole("button", { name: "Delete account" }).click();
  await account.getByRole("alertdialog").getByRole("button", { name: "Continue" }).click();
  await account.getByRole("alertdialog").getByRole("button", { name: "Delete account" }).click();
  await expect(accountRow(page)).toHaveAccessibleName(/Account\s*Sign in/);
  await expect(view(page, "Settings").getByRole("status").first()).toHaveText("Signed out. Sign in again to delete the account.");
  expect(deletions(seen)).toEqual([]);
  expect((await storedDevice(page))?.identity).toBeNull();
});

test("a token the server refuses is refreshed once: the deletion goes through on the retry", async ({ page }) => {
  await installedApp(page);
  const seen = await server(page, { deletion: [401, 200] });
  // The refresh hands out a new access token: the retry carries it.
  let refreshes = 0;
  await page.route(`${SUPABASE}/auth/v1/token*`, (route) => {
    refreshes++;
    return route.fulfill({ json: { ...ACCOUNT, access_token: "account-2", refresh_token: "account-refresh-2" } });
  });
  await openAt(page);
  await page.getByRole("dialog", { name: "Know when time is up" }).getByRole("button", { name: "Not now" }).click();
  await openSettings(page);
  await signIn(page);
  await accountRow(page).click();
  const account = view(page, "Account");
  await account.getByRole("button", { name: "Delete account" }).click();
  await account.getByRole("alertdialog").getByRole("button", { name: "Continue" }).click();
  await account.getByRole("alertdialog").getByRole("button", { name: "Delete account" }).click();
  await expect(view(page, "Settings").getByRole("status").first()).toHaveText("Account deleted.");
  expect(deletions(seen)).toHaveLength(2);
  expect(await bearer(deletions(seen)[0])).toBe(`Bearer ${ACCOUNT_TOKEN}`);
  expect(await bearer(deletions(seen)[1])).toBe("Bearer account-2");
  expect(refreshes).toBe(1);
});

test("an Alert asked for by an account whose session has ended signs the device out, never swapping in an anonymous identity", async ({ page }) => {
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
  await expect.poll(() => requested(seen, "/api/alerts/break-end").length).toBe(1);
  // From here the account's session has ended elsewhere: its token in date is refused, and so is the refresh.
  let refused = 0;
  await page.route("**/api/alerts/break-end", (route) => {
    refused++;
    return route.fulfill({ status: 401, json: { error: "unauthorized" } });
  });
  await page.route(`${SUPABASE}/auth/v1/token*`, (route) => route.fulfill({ status: 400, json: { error_code: "refresh_token_not_found" } }));
  await openSettings(page);
  const signups = requested(seen, "/auth/v1/signup").length;
  await signIn(page, { stays: false });
  expect(requested(seen, "/api/account/join")).toHaveLength(1);
  // The join asks for the running Break's Alert again, as the account: refused, the device signs out.
  await expect.poll(() => refused).toBe(1);
  await expect.poll(async () => (await storedDevice(page))?.identity).toBeNull();
  await expect(accountRow(page)).toHaveAccessibleName(/Account\s*Sign in/);
  expect((await storedDevice(page))?.on).toBe(false);
  expect(requested(seen, "/auth/v1/signup")).toHaveLength(signups);
  // Asked once: signed out, nothing more is asked.
  expect(refused).toBe(1);
});

test("a token refused whose refresh is refused too: the session had ended, so the device signs out", async ({ page }) => {
  await installedApp(page);
  const seen = await server(page, { deletion: [401], refresh: 400 });
  await openAt(page);
  await page.getByRole("dialog", { name: "Know when time is up" }).getByRole("button", { name: "Not now" }).click();
  await openSettings(page);
  await signIn(page);
  await accountRow(page).click();
  const account = view(page, "Account");
  await account.getByRole("button", { name: "Delete account" }).click();
  await account.getByRole("alertdialog").getByRole("button", { name: "Continue" }).click();
  await account.getByRole("alertdialog").getByRole("button", { name: "Delete account" }).click();
  await expect(view(page, "Settings").getByRole("status").first()).toHaveText("Signed out. Sign in again to delete the account.");
  expect(deletions(seen)).toHaveLength(1);
  expect((await storedDevice(page))?.identity).toBeNull();
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await expectNoAxeViolations(page, `signed out instead of deleting, ${scheme}`);
  }
});

test("an account deleted on another device signs this one out when it comes back on screen", async ({ page }) => {
  await installedApp(page);
  const seen = await server(page);
  await openAt(page);
  await page.getByRole("dialog", { name: "Know when time is up" }).getByRole("button", { name: "Not now" }).click();
  await sessionsOnDevice(page, [CLOSED[0]]);
  await openSettings(page);
  await signIn(page);
  expect(seen.records).toHaveLength(1);

  // Deleted elsewhere; this device's access token hasn't expired.
  seen.deleted = true;
  seen.records.splice(0);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(accountRow(page)).toHaveAccessibleName(/Account\s*Sign in/);
  expect(await storedDevice(page)).toMatchObject({ identity: null, on: false });
  await expect.poll(() => local<number>(page, { store: "sessions", op: "count" })).toBe(0);
});

// --- Passkeys (#43) ------------------------------------------------------------------

interface PasskeyCall {
  kind: "get" | "create";
  challenge: string;
  activated: boolean | null;
}

const passkeyCalls = (page: Page) => page.evaluate(() => (window as unknown as { passkeyCalls: PasskeyCall[] }).passkeyCalls);

/** Opens Settings → Account, signed out, with no first-run offer in the way. */
async function openAccount(page: Page) {
  await openAt(page);
  await page.getByRole("dialog", { name: "Know when time is up" }).getByRole("button", { name: "Not now" }).click();
  await openSettings(page);
  await accountRow(page).click();
  return view(page, "Account");
}

for (const scheme of ["light", "dark"] as const) {
  test(`signs in with a passkey: no email, and the device joins the account, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await installedApp(page);
    const seen = await server(page);
    const account = await openAccount(page);
    const passkeyButton = account.getByRole("button", { name: "Sign in with passkey" });
    await expect(passkeyButton).toBeVisible();
    // The challenge is fetched on opening, behind Turnstile, ready for the tap.
    await expect.poll(() => requested(seen, "/auth/v1/passkeys/authentication/options").length).toBe(1);
    const [options] = requested(seen, "/auth/v1/passkeys/authentication/options");
    expect(options.postDataJSON()).toEqual({ gotrue_meta_security: { captcha_token: "turnstile-token" } });
    await expectNoAxeViolations(page, "sign in, passkey and email");

    await passkeyButton.click();
    await expect(view(page, "Settings")).toBeVisible();
    await expect(accountRow(page)).toHaveAccessibleName(new RegExp(`Account\\s*${EMAIL}`));
    const [call] = await passkeyCalls(page);
    // Started in the tap's own turn (the activation still live), with the challenge fetched on opening.
    expect(call.kind).toBe("get");
    expect(call.activated).toBe(true);
    expect(requested(seen, "/auth/v1/passkeys/authentication/options")).toHaveLength(1);
    const [verify] = requested(seen, "/auth/v1/passkeys/authentication/verify");
    const body = verify.postDataJSON();
    expect(body.challenge_id).toBe(`challenge-${Buffer.from(call.challenge, "base64url")[0]}`);
    expect(body.credential).toMatchObject({
      id: "AQIDBA",
      rawId: "AQIDBA",
      type: "public-key",
      authenticatorAttachment: "platform",
      response: { authenticatorData: "ZGF0YQ", signature: "c2lnbmF0dXJl", userHandle: "b3duZXI" },
    });
    expect(requested(seen, "/auth/v1/otp")).toEqual([]);
    expect((await storedDevice(page))?.identity).toMatchObject({ email: EMAIL, accessToken: ACCOUNT_TOKEN });
  });
}

test("a passkey sign-in converts the device's anonymous identity, as the email code does", async ({ page }) => {
  await installedApp(page);
  const seen = await server(page);
  await openAt(page);
  await page.getByRole("dialog", { name: "Know when time is up" }).getByRole("button", { name: "Turn on alerts" }).click();
  await page.getByRole("dialog", { name: "Allow Flowtime in your Focus modes" }).getByRole("button", { name: "Done" }).click();
  await page.clock.runFor(GUARD);
  await openSettings(page);
  await accountRow(page).click();
  await expect.poll(() => requested(seen, "/auth/v1/passkeys/authentication/options").length).toBe(1);
  await view(page, "Account").getByRole("button", { name: "Sign in with passkey" }).click();
  await expect(accountRow(page)).toHaveAccessibleName(new RegExp(EMAIL));
  const [join] = requested(seen, "/api/account/join");
  expect(await bearer(join)).toBe(`Bearer ${ACCOUNT_TOKEN}`);
  expect(join.postDataJSON()).toEqual({ anonymous: "anonymous-1" });
  expect(await bearer(requested(seen, "/api/alerts/subscription").at(-1)!)).toBe(`Bearer ${ACCOUNT_TOKEN}`);
});

for (const scheme of ["light", "dark"] as const) {
  test(`a cancelled passkey falls back to the email code with a plain message, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await installedApp(page);
    const seen = await server(page);
    const account = await openAccount(page);
    await expect.poll(() => requested(seen, "/auth/v1/passkeys/authentication/options").length).toBe(1);
    await page.evaluate(() => Object.assign(window, { passkeyAnswer: "cancel" }));
    await account.getByRole("button", { name: "Sign in with passkey" }).click();
    await expect(problem(account)).toHaveText("No passkey used. Sign in with an email code instead.");
    // Under the passkey's button, above the email step.
    const message = (await problem(account).boundingBox())!;
    expect(message.y).toBeGreaterThan((await account.getByRole("button", { name: "Sign in with passkey" }).boundingBox())!.y);
    expect(message.y).toBeLessThan((await account.getByRole("textbox", { name: "Email" }).boundingBox())!.y);
    expect(requested(seen, "/auth/v1/passkeys/authentication/verify")).toEqual([]);
    expect((await storedDevice(page))?.identity ?? null).toBeNull();
    // A new challenge for trying again: the last one is spent.
    await expect.poll(() => requested(seen, "/auth/v1/passkeys/authentication/options").length).toBe(2);
    await expectNoAxeViolations(page, "passkey cancelled");

    // The email code still works from here.
    await account.getByRole("textbox", { name: "Email" }).fill(EMAIL);
    await account.getByRole("button", { name: "Send code" }).click();
    await account.getByRole("textbox", { name: "Code" }).fill("123456");
    await account.getByRole("button", { name: "Sign in" }).click();
    await expect(accountRow(page)).toHaveAccessibleName(new RegExp(EMAIL));
  });

  test(`a passkey the server refuses says so, and the email code is offered, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await installedApp(page);
    const seen = await server(page, { passkeyVerify: 400 });
    const account = await openAccount(page);
    await expect.poll(() => requested(seen, "/auth/v1/passkeys/authentication/options").length).toBe(1);
    await account.getByRole("button", { name: "Sign in with passkey" }).click();
    await expect(problem(account)).toHaveText("Couldn’t sign in with a passkey. Try again, or use an email code.");
    await expect(account.getByRole("textbox", { name: "Email" })).toBeVisible();
    expect((await storedDevice(page))?.identity ?? null).toBeNull();
    await expectNoAxeViolations(page, "passkey refused");
  });
}

for (const scheme of ["light", "dark"] as const) {
  test(`after creating the account with a code, offers a passkey; adding it returns to Settings, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await installedApp(page);
    const seen = await server(page, { passkeys: [] });
    const account = await openAccount(page);
    await account.getByRole("textbox", { name: "Email" }).fill(EMAIL);
    await account.getByRole("button", { name: "Send code" }).click();
    await account.getByRole("textbox", { name: "Code" }).fill("123456");
    await account.getByRole("button", { name: "Sign in" }).click();

    await expect(account.getByText("Sign in with a passkey next time, instead of a code.")).toBeVisible();
    expect(await bearer(requested(seen, "/auth/v1/passkeys").at(-1)!)).toBe(`Bearer ${ACCOUNT_TOKEN}`);
    await expect.poll(() => requested(seen, "/auth/v1/passkeys/registration/options").length).toBe(1);
    expect(await bearer(requested(seen, "/auth/v1/passkeys/registration/options")[0])).toBe(`Bearer ${ACCOUNT_TOKEN}`);
    await expectNoAxeViolations(page, "passkey offer");

    await account.getByRole("button", { name: "Add passkey" }).click();
    await expect(view(page, "Settings")).toBeVisible();
    const [call] = await passkeyCalls(page);
    expect(call.kind).toBe("create");
    expect(call.activated).toBe(true);
    const [verify] = requested(seen, "/auth/v1/passkeys/registration/verify");
    expect(await bearer(verify)).toBe(`Bearer ${ACCOUNT_TOKEN}`);
    expect(verify.postDataJSON()).toMatchObject({
      challenge_id: expect.stringMatching(/^challenge-/),
      credential: { id: "AQIDBA", type: "public-key", response: { attestationObject: "YXR0ZXN0YXRpb24", transports: ["internal", "hybrid"] } },
    });

    await accountRow(page).click();
    await expect(view(page, "Account").getByText("iCloud Keychain")).toBeVisible();
    await expectNoAxeViolations(page, "account, with a passkey");
  });
}

test("Not now returns to Settings; Account offers the passkey again, and a cancelled one says so", async ({ page }) => {
  await installedApp(page);
  const seen = await server(page, { passkeys: [] });
  const account = await openAccount(page);
  await account.getByRole("textbox", { name: "Email" }).fill(EMAIL);
  await account.getByRole("button", { name: "Send code" }).click();
  await account.getByRole("textbox", { name: "Code" }).fill("123456");
  await account.getByRole("button", { name: "Sign in" }).click();
  await account.getByRole("button", { name: "Not now" }).click();
  await expect(view(page, "Settings")).toBeVisible();
  expect(requested(seen, "/auth/v1/passkeys/registration/verify")).toEqual([]);

  await accountRow(page).click();
  await view(page, "Account").getByRole("button", { name: "Add a passkey" }).click();
  await expect.poll(() => requested(seen, "/auth/v1/passkeys/registration/options").length).toBe(2);
  await page.evaluate(() => Object.assign(window, { passkeyAnswer: "cancel" }));
  await view(page, "Account").getByRole("button", { name: "Add passkey" }).click();
  await expect(problem(view(page, "Account"))).toHaveText("No passkey added.");
  await view(page, "Account").getByRole("button", { name: "Cancel" }).click();
  await expect(view(page, "Account").getByRole("button", { name: "Add a passkey" })).toBeVisible();
});

test("a challenge that couldn't be fetched on opening is fetched on the tap", async ({ page }) => {
  await installedApp(page);
  const seen = await server(page, { failedChallenges: 1 });
  const account = await openAccount(page);
  await expect.poll(() => requested(seen, "/auth/v1/passkeys/authentication/options").length).toBe(1);
  await account.getByRole("button", { name: "Sign in with passkey" }).click();
  await expect(view(page, "Settings")).toBeVisible();
  expect(requested(seen, "/auth/v1/passkeys/authentication/options")).toHaveLength(2);
  expect(requested(seen, "/auth/v1/passkeys/authentication/verify")).toHaveLength(1);
});

test("a challenge refused for too many tries says so", async ({ page }) => {
  await installedApp(page);
  const seen = await server(page, { failedChallenges: 2, challengeRefusal: 429 });
  const account = await openAccount(page);
  await expect.poll(() => requested(seen, "/auth/v1/passkeys/authentication/options").length).toBe(1);
  await account.getByRole("button", { name: "Sign in with passkey" }).click();
  await expect(problem(account)).toHaveText("Too many tries. Try again in a few minutes, or use an email code.");
  expect(await passkeyCalls(page)).toEqual([]);
  // The email code is still the way in.
  await expect(account.getByRole("textbox", { name: "Email" })).toBeVisible();
  await expect(account.getByRole("button", { name: "Send code" })).toBeEnabled();
  // Not asked again at once: the limit holds for a while.
  await page.clock.runFor(5 * SECOND);
  expect(requested(seen, "/auth/v1/passkeys/authentication/options")).toHaveLength(2);
  // A minute on, the next challenge is ready, so the next tap starts in its own turn.
  await page.clock.runFor(60 * SECOND);
  await expect.poll(() => requested(seen, "/auth/v1/passkeys/authentication/options").length).toBe(3);
  await account.getByRole("button", { name: "Sign in with passkey" }).click();
  await expect(view(page, "Settings")).toBeVisible();
  expect(await passkeyCalls(page)).toEqual([expect.objectContaining({ activated: true })]);
});

test("a challenge refused on opening is asked for again a minute on", async ({ page }) => {
  await installedApp(page);
  const seen = await server(page, { failedChallenges: 1, challengeRefusal: 429 });
  const account = await openAccount(page);
  await expect.poll(() => requested(seen, "/auth/v1/passkeys/authentication/options").length).toBe(1);
  await page.clock.runFor(60 * SECOND);
  await expect.poll(() => requested(seen, "/auth/v1/passkeys/authentication/options").length).toBe(2);
  await account.getByRole("button", { name: "Sign in with passkey" }).click();
  await expect(view(page, "Settings")).toBeVisible();
  expect(await passkeyCalls(page)).toEqual([expect.objectContaining({ activated: true })]);
});

test("a sign-in refused for too many tries has the next challenge ready", async ({ page }) => {
  await installedApp(page);
  const seen = await server(page, { passkeyVerify: 429 });
  const account = await openAccount(page);
  await expect.poll(() => requested(seen, "/auth/v1/passkeys/authentication/options").length).toBe(1);
  await account.getByRole("button", { name: "Sign in with passkey" }).click();
  await expect(problem(account)).toHaveText("Too many tries. Try again in a few minutes, or use an email code.");
  // The challenge itself wasn't refused: the next one is fetched at once, so the next tap starts in its own turn.
  await expect.poll(() => requested(seen, "/auth/v1/passkeys/authentication/options").length).toBe(2);
  await expect(account.getByRole("button", { name: "Send code" })).toBeEnabled();
  await account.getByRole("button", { name: "Sign in with passkey" }).click();
  await expect.poll(async () => (await passkeyCalls(page)).length).toBe(2);
  expect((await passkeyCalls(page))[1]).toEqual(expect.objectContaining({ activated: true }));
});

test("signed in, Account offers a passkey when the list can't be read, and one already on the device counts", async ({ page }) => {
  await installedApp(page);
  // The list of passkeys can't be read (404).
  const seen = await server(page);
  const account = await openAccount(page);
  await account.getByRole("textbox", { name: "Email" }).fill(EMAIL);
  await account.getByRole("button", { name: "Send code" }).click();
  await account.getByRole("textbox", { name: "Code" }).fill("123456");
  await account.getByRole("button", { name: "Sign in" }).click();
  // No offer when the list can't be read: straight to Settings.
  await expect(view(page, "Settings")).toBeVisible();
  await accountRow(page).click();
  await view(page, "Account").getByRole("button", { name: "Add a passkey" }).click();
  await expect.poll(() => requested(seen, "/auth/v1/passkeys/registration/options").length).toBe(1);
  await page.evaluate(() => Object.assign(window, { passkeyAnswer: "exists" }));
  await view(page, "Account").getByRole("button", { name: "Add passkey" }).click();
  // Back to the signed-in view: there is a passkey, as asked; nothing new was sent.
  await expect(view(page, "Account").getByRole("button", { name: "Sign out" })).toBeVisible();
  expect(requested(seen, "/auth/v1/passkeys/registration/verify")).toEqual([]);
});

test("an account with two passkeys says so", async ({ page }) => {
  await installedApp(page);
  await server(page, {
    passkeys: [
      { id: "passkey-1", friendly_name: "iCloud Keychain" },
      { id: "passkey-2", friendly_name: "1Password" },
    ],
  });
  const account = await openAccount(page);
  await account.getByRole("button", { name: "Sign in with passkey" }).click();
  await accountRow(page).click();
  await expect(view(page, "Account").getByText("2 passkeys")).toBeVisible();
});

test("a passkey with no name shows as On", async ({ page }) => {
  await installedApp(page);
  await server(page, { passkeys: [{ id: "passkey-1", friendly_name: "" }] });
  const account = await openAccount(page);
  await account.getByRole("button", { name: "Sign in with passkey" }).click();
  await accountRow(page).click();
  await expect(view(page, "Account").getByText("On", { exact: true })).toBeVisible();
});

test("a sign-in with a passkey doesn't offer one", async ({ page }) => {
  await installedApp(page);
  const seen = await server(page, { passkeys: [{ id: "passkey-1", friendly_name: "iCloud Keychain" }] });
  const account = await openAccount(page);
  await expect.poll(() => requested(seen, "/auth/v1/passkeys/authentication/options").length).toBe(1);
  await account.getByRole("button", { name: "Sign in with passkey" }).click();
  await expect(view(page, "Settings")).toBeVisible();
  expect(requested(seen, "/auth/v1/passkeys/registration/options")).toEqual([]);
});
