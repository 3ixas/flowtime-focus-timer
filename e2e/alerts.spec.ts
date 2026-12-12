import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Request } from "@playwright/test";
import { expectUnclipped } from "./layout-checks";

// Alerts on the timer (#38, #39, #40): the installed app's first open offers
// them before the first Focus, then the Focus-mode step; a running Break's
// Alert is scheduled and cancelled with it, and so is a running Focus's
// Check-in; each launch checks they still work, and Settings turns them on and
// off and sends a test. The browser's push, permission and Turnstile are stand-ins, and the
// Supabase and Alert requests are answered here: the pipeline behind them has
// its own tests against a local Supabase and a fake push service.
//
// Needs a build made with the stand-in configuration in e2e/alerts.env (CI
// builds with it): without it the build has no Alerts to offer.

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
// 13:00 in London.
const T0 = new Date("2026-12-05T13:00:00.000Z");
/** Longer than the 450 ms tap guard. */
const GUARD = 500;
const SUPABASE = "https://supabase.test";

const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

// The service worker would forward the page's requests itself, out of reach
// of page.route: it is blocked here, and stood in for below.
test.use({ timezoneId: "Europe/London", serviceWorkers: "block" });
test.skip(!process.env.E2E_ALERTS, "Build with e2e/alerts.env and set E2E_ALERTS=1");

const primary = (page: Page) => page.locator(".timer-primary");
const firstRun = (page: Page) => page.getByRole("dialog", { name: "Know when time is up" });
const loginItem = (page: Page) => page.getByRole("dialog", { name: "Open Flowtime at login" });

interface Browser {
  permission: NotificationPermission;
  installed: boolean;
  /** An iPhone's Safari, in a tab (`navigator.standalone` false). */
  safariTab?: boolean;
}

/**
 * The browser's side: the installed app (or a Safari tab), notification
 * permission answered with `permission`, a push manager that subscribes, and
 * Turnstile passing. Calls are recorded on `window.alertCalls`. The
 * permission and the subscription last across reloads, as a browser keeps
 * them: tests change them in `localStorage` ("e2e.permission", "e2e.subscription").
 */
async function browser(page: Page, { permission, installed, safariTab = false }: Browser) {
  await page.addInitScript(
    ({ permission, installed, safariTab }) => {
      const calls: string[] = [];
      Object.assign(window, { alertCalls: calls });
      // The Add to Home Screen steps, not yet shown on this first visit (the
      // config counts them shown); a reload is a later visit.
      if (safariTab && !sessionStorage.getItem("e2e.visited")) localStorage.removeItem("flowtime.homeScreenOffered");
      // An iPhone's touch screen, which WebKit's emulation doesn't report.
      if (safariTab) Object.defineProperty(Navigator.prototype, "maxTouchPoints", { get: () => 5 });
      // Only Apple's WebKit has `standalone` (CI's Linux WebKit doesn't): false in a tab, true installed.
      if (safariTab || installed) Object.defineProperty(Navigator.prototype, "standalone", { get: () => installed });
      sessionStorage.setItem("e2e.visited", "1");
      if (installed) {
        const matchMedia = window.matchMedia.bind(window);
        window.matchMedia = (query: string) =>
          query === "(display-mode: standalone)"
            ? ({ ...matchMedia(query), matches: true, media: query } as MediaQueryList)
            : matchMedia(query);
      }
      // Not every emulated WebKit exposes these; the installed app on iPhone does.
      Object.assign(window, { PushManager: class {} });
      if (!("Notification" in window)) Object.assign(window, { Notification: class {} });
      // Asked once, a browser keeps the answer.
      const answered = () => (localStorage.getItem("e2e.permission") ?? "default") as NotificationPermission;
      Object.defineProperty(Notification, "permission", { get: answered });
      Object.defineProperty(Notification, "requestPermission", {
        value: async () => {
          calls.push("permission");
          if (answered() === "default") localStorage.setItem("e2e.permission", permission);
          return answered();
        },
      });
      const subscribed = (endpoint: string) => {
        const json = { endpoint, keys: { p256dh: "p".repeat(87), auth: "a".repeat(22) } };
        return {
          ...json,
          toJSON: () => json,
          unsubscribe: async () => {
            calls.push("unsubscribe");
            localStorage.removeItem("e2e.subscription");
            return true;
          },
        };
      };
      const pushManager = {
        getSubscription: async () => {
          const endpoint = localStorage.getItem("e2e.subscription");
          return endpoint ? subscribed(endpoint) : null;
        },
        subscribe: async ({ applicationServerKey }: { applicationServerKey: Uint8Array }) => {
          calls.push(`subscribe ${applicationServerKey.byteLength}`);
          // A new subscription each time: a new endpoint.
          const count = Number(localStorage.getItem("e2e.subscriptions") ?? 0) + 1;
          localStorage.setItem("e2e.subscriptions", String(count));
          const endpoint = `https://web.push.apple.com/device${count > 1 ? count : ""}`;
          localStorage.setItem("e2e.subscription", endpoint);
          return subscribed(endpoint);
        },
      };
      Object.defineProperty(ServiceWorkerContainer.prototype, "ready", {
        get: () => Promise.resolve({ pushManager }),
      });
      // Turnstile, already loaded: it passes, invisibly. Its widget must sit in
      // the open dialog, where a challenge could be tapped, and be removed after.
      Object.assign(window, {
        turnstile: {
          render(container: HTMLElement, options: { callback: (token: string) => void }) {
            calls.push(container.closest("dialog[open]") ? "turnstile" : "turnstile outside the dialog");
            void Promise.resolve().then(() => options.callback("turnstile-token"));
            return "widget";
          },
          remove(widget: string) {
            calls.push(`turnstile removed ${widget}`);
          },
        },
      });
    },
    { permission, installed, safariTab },
  );
}

interface Server {
  requests: Request[];
  signups: number;
}

/** The launch check's answer: the subscription as the server holds it, and an Alert that didn't arrive. */
interface HealthAnswer {
  subscription: "live" | "dead" | "missing";
  failed: { kind: string; at: string; sentAt: string } | null;
}

/** Supabase Auth and the Alert routes, answering as they would. */
async function server(
  page: Page,
  {
    signup = 200,
    scheduleAnswer = true,
    scheduleStatus = 200,
    /** The body a refused Break-end schedule answers with. */
    scheduleJson = {} as object,
    failedSchedules = Infinity,
    failedCancels = 0,
    heldId = undefined as string | undefined,
    firstCheckIn = undefined as Promise<number> | undefined,
    health = (): HealthAnswer => ({ subscription: "live", failed: null }),
    testAnswer = (): { status: number; json: object } => ({ status: 200, json: { at: "" } }),
    /** How many deletions of the anonymous identity fail before one goes through. */
    failedDeletions = 0,
  } = {},
): Promise<Server> {
  let schedules = 0;
  let cancelled = 0;
  let checkIns = 0;
  const seen: Server = { requests: [], signups: 0 };
  await page.route(`${SUPABASE}/auth/v1/**`, async (route) => {
    seen.requests.push(route.request());
    seen.signups += 1;
    if (signup !== 200) return route.fulfill({ status: signup, json: { msg: "down" } });
    await route.fulfill({
      json: { access_token: "access-1", refresh_token: "refresh-1", expires_in: 3600, user: { id: "person" } },
    });
  });
  // Turning Alerts off without an account deletes the anonymous identity (#46).
  let deletions = 0;
  await page.route("**/api/account", async (route) => {
    seen.requests.push(route.request());
    if (deletions++ < failedDeletions) return route.fulfill({ status: 503, json: { error: "unavailable" } });
    await route.fulfill({ json: { deleted: true } });
  });
  await page.route("**/api/alerts/**", async (route) => {
    seen.requests.push(route.request());
    const path = new URL(route.request().url()).pathname;
    // The request reached the server, but its answer was lost on the way back.
    if (path.endsWith("break-end") && !scheduleAnswer) return route.abort("failed");
    // The first `failedSchedules` answer `scheduleStatus`; the rest work.
    if (path.endsWith("break-end") && scheduleStatus !== 200 && schedules++ < failedSchedules) {
      return route.fulfill({ status: scheduleStatus, json: scheduleJson });
    }
    // The first Check-in schedule is answered, with this status, only once `firstCheckIn` settles.
    if (path.endsWith("check-in") && firstCheckIn && checkIns++ === 0) {
      const status = await firstCheckIn;
      if (status !== 200) return route.fulfill({ status, json: {} });
    }
    if (path.endsWith("/health")) return route.fulfill({ json: health() });
    if (path.endsWith("/test")) return route.fulfill(testAnswer());
    // The first `failedCancels` cancels fail.
    if (path.endsWith("cancel") && cancelled++ < failedCancels) return route.fulfill({ status: 503, json: {} });
    // The server holds the Alert under the device's id, or under `heldId`: the
    // same Alert another request scheduled first.
    const schedule = path.endsWith("break-end") || path.endsWith("check-in");
    const alertId = heldId ?? route.request().postDataJSON().alertId;
    await route.fulfill({ json: schedule ? { alertId } : { ok: true } });
  });
  return seen;
}

const posted = (seen: Server, path: string) => seen.requests.filter((request) => request.url().endsWith(path));
/** The cancels of one kind of Alert. */
const cancels = (seen: Server, kind: "breakEnd" | "checkIn") =>
  posted(seen, "/api/alerts/cancel").filter((request) => request.postDataJSON().kind === kind);
const alertCalls = (page: Page) => page.evaluate(() => (window as unknown as { alertCalls: string[] }).alertCalls);

async function openAt(page: Page, time: Date | number = T0) {
  if (process.env.E2E_DEBUG) page.on("console", (message) => console.log("console:", message.text()));
  await page.clock.install({ time: new Date(time).getTime() - HOUR });
  await page.clock.pauseAt(time);
  await page.goto("/");
  await expect(primary(page)).toBeVisible();
}

async function tap(page: Page, label: string) {
  await expect(primary(page)).toHaveText(label);
  await primary(page).click();
  await page.clock.runFor(GUARD);
}

async function expectNoAxeViolations(page: Page, state: string) {
  // axe schedules its own work on timers, so let the clock run.
  await page.clock.resume();
  const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  expect(results.violations, `axe violations: ${state}`).toEqual([]);
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + SECOND);
}

/** Waits for the Alert work under way in any window: it holds this lock. */
async function alertWorkDone(page: Page) {
  await page.evaluate(() => navigator.locks.request("flowtime-alerts", () => undefined));
}

/** This device's Alerts record, as stored. */
async function storedDevice(page: Page): Promise<{ missed?: unknown; identity?: unknown; pending?: unknown; endpoint?: unknown } | undefined> {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const opening = indexedDB.open("flowtime");
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const db = opening.result;
          const read = db.transaction("device").objectStore("device").get("alerts");
          read.onsuccess = () => {
            db.close();
            resolve(read.result);
          };
          read.onerror = () => reject(read.error);
        };
      }),
  );
}

/** The Mac's login-item step, already offered: it follows the first-run offer otherwise. */
async function loginItemOffered(page: Page) {
  await page.addInitScript(() => localStorage.setItem("flowtime.loginItemOffered", "1"));
}

const focusStep = (page: Page) => page.getByRole("dialog", { name: "Allow Flowtime in your Focus modes" });

/** Turns Alerts on from the first-run offer, then passes the Focus-mode step. */
async function turnOn(page: Page) {
  await expect(firstRun(page)).toBeVisible();
  await firstRun(page).getByRole("button", { name: "Turn on alerts" }).click();
  await expect(firstRun(page)).toBeHidden();
  await focusStepDone(page);
}

async function focusStepDone(page: Page) {
  await expect(focusStep(page)).toBeVisible();
  await focusStep(page).getByRole("button", { name: "Done" }).click();
  await expect(focusStep(page)).toBeHidden();
  // Start Focus sits where Done was: it waits out the tap guard.
  await page.clock.runFor(GUARD);
}

for (const scheme of ["light", "dark"] as const) {
  test(`the installed app's first open offers alerts before the first Focus, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await browser(page, { permission: "granted", installed: true });
    const seen = await server(page);
    await openAt(page);

    await expect(firstRun(page)).toBeVisible();
    await expect(firstRun(page)).toContainText(
      "Flowtime sends two alerts: when a Break ends, and a Check-in if Focus runs past 2 hours. Nothing else.",
    );
    await expect(firstRun(page).getByRole("button", { name: "Not now" })).toBeVisible();
    await expect(firstRun(page).getByRole("heading", { name: "Know when time is up" })).toBeFocused();
    await expectNoAxeViolations(page, "first-run alerts");

    await turnOn(page);
    // Permission first, inside the tap; then the subscription with the VAPID key's 65 bytes.
    expect(await alertCalls(page)).toEqual(["permission", "subscribe 65", "turnstile", "turnstile removed widget"]);
    const [signup] = posted(seen, "/auth/v1/signup");
    expect(signup.postDataJSON()).toEqual({ data: {}, gotrue_meta_security: { captcha_token: "turnstile-token" } });
    const [subscription] = posted(seen, "/api/alerts/subscription");
    expect(await subscription.headerValue("authorization")).toBe("Bearer access-1");
    expect(subscription.postDataJSON()).toMatchObject({ endpoint: "https://web.push.apple.com/device" });
    await expect(primary(page)).toHaveText("Start Focus");

    // Answered once: not offered again.
    await page.reload();
    await expect(primary(page)).toBeVisible();
    await page.clock.runFor(GUARD);
    await expect(firstRun(page)).toBeHidden();
  });
}

test("Not now skips the offer, and it isn't offered again", async ({ page }) => {
  await browser(page, { permission: "granted", installed: true });
  await loginItemOffered(page);
  const seen = await server(page);
  await openAt(page);
  await firstRun(page).getByRole("button", { name: "Not now" }).click();
  await expect(firstRun(page)).toBeHidden();
  // A second tap landing on Start Focus, under where the offer was, is ignored.
  await primary(page).click();
  await expect(primary(page)).toHaveText("Start Focus");
  expect(await alertCalls(page)).toEqual([]);
  expect(seen.requests).toEqual([]);

  await page.reload();
  await expect(primary(page)).toBeVisible();
  await page.clock.runFor(GUARD);
  await expect(firstRun(page)).toBeHidden();
});

test("a denied permission ends the offer without a subscription", async ({ page }) => {
  await browser(page, { permission: "denied", installed: true });
  await loginItemOffered(page);
  const seen = await server(page);
  await openAt(page);
  await firstRun(page).getByRole("button", { name: "Turn on alerts" }).click();
  await expect(firstRun(page)).toBeHidden();
  await expect(focusStep(page)).toBeHidden();
  expect(await alertCalls(page)).toEqual(["permission"]);
  expect(seen.requests).toEqual([]);
});

test("says so when alerts couldn't be turned on, and can try again", async ({ page }) => {
  await browser(page, { permission: "granted", installed: true });
  await server(page, { signup: 500 });
  await openAt(page);
  await firstRun(page).getByRole("button", { name: "Turn on alerts" }).click();
  await expect(firstRun(page).getByRole("status")).toHaveText("Couldn’t turn on alerts. Try again.");
  await expect(firstRun(page)).toBeVisible();
  await expectNoAxeViolations(page, "first-run alerts, failed");
});

test("a Safari tab isn't offered alerts", async ({ page }) => {
  await browser(page, { permission: "granted", installed: false });
  await server(page);
  await openAt(page);
  await page.clock.runFor(GUARD);
  await expect(firstRun(page)).toBeHidden();
});

test("starting a Break schedules its Alert, and Back to Focus cancels it", async ({ page }) => {
  await browser(page, { permission: "granted", installed: true });
  await loginItemOffered(page);
  const seen = await server(page);
  await openAt(page);
  await turnOn(page);

  await tap(page, "Start Focus");
  const started = await page.evaluate(() => Date.now());
  await page.clock.runFor(50 * MINUTE);
  await tap(page, "Take a break");
  await tap(page, "Start break");
  await expect.poll(() => posted(seen, "/api/alerts/break-end").length).toBe(1);
  const [scheduled] = posted(seen, "/api/alerts/break-end");
  const { alertId, sessionId, at, endsAt } = scheduled.postDataJSON();
  expect(alertId).toMatch(/^[0-9a-f-]{36}$/);
  // Just over 50 min of Focus at 1/5: a Break of 10 min rounded up to the
  // minute, planned to end about an hour after the start.
  expect(Date.parse(at) - started).toBeGreaterThanOrEqual(HOUR);
  expect(Date.parse(at) - started).toBeLessThan(HOUR + 2 * MINUTE);
  // The Alert's text carries the end time the screen shows.
  await expect(page.locator(".timer-main").getByText(`Until ${endsAt}`, { exact: true })).toBeVisible();
  expect(endsAt).toMatch(/^14:0\d$/);
  expect(await scheduled.headerValue("authorization")).toBe("Bearer access-1");

  await page.clock.runFor(3 * MINUTE);
  await tap(page, "Back to Focus");
  await expect.poll(() => cancels(seen, "breakEnd").length).toBe(1);
  // It names the Alert, so it stops one whose schedule reaches the server after it.
  expect(cancels(seen, "breakEnd")[0].postDataJSON()).toEqual({ kind: "breakEnd", sessionId, alertId });
});

test("Back to Focus cancels the Alert even when the answer to scheduling it was lost", async ({ page }) => {
  await browser(page, { permission: "granted", installed: true });
  await loginItemOffered(page);
  const seen = await server(page, { scheduleAnswer: false });
  await openAt(page);
  await turnOn(page);

  await tap(page, "Start Focus");
  await page.clock.runFor(50 * MINUTE);
  await tap(page, "Take a break");
  await tap(page, "Start break");
  await expect.poll(() => posted(seen, "/api/alerts/break-end").length).toBe(1);
  const { alertId, sessionId } = posted(seen, "/api/alerts/break-end")[0].postDataJSON();

  await tap(page, "Back to Focus");
  await expect.poll(() => cancels(seen, "breakEnd").length).toBe(1);
  // It names the Alert, so it stops one whose schedule reaches the server after it.
  expect(cancels(seen, "breakEnd")[0].postDataJSON()).toEqual({ kind: "breakEnd", sessionId, alertId });
});

test("a schedule that fails is tried again while the Break runs", async ({ page }) => {
  await browser(page, { permission: "granted", installed: true });
  await loginItemOffered(page);
  const seen = await server(page, { scheduleStatus: 503, failedSchedules: 1 });
  await openAt(page);
  await turnOn(page);
  await tap(page, "Start Focus");
  await page.clock.runFor(50 * MINUTE);
  await tap(page, "Take a break");
  await tap(page, "Start break");
  await expect.poll(() => posted(seen, "/api/alerts/break-end").length).toBe(1);

  await alertWorkDone(page);
  await page.clock.runFor(16 * SECOND);
  await expect.poll(() => posted(seen, "/api/alerts/break-end").length).toBe(2);
  const [first, second] = posted(seen, "/api/alerts/break-end").map((request) => request.postDataJSON());
  // The same Alert, id included.
  expect(second).toEqual(first);
});

test("an Alert whose id the server spent is asked for again at once under a new one", async ({ page }) => {
  await browser(page, { permission: "granted", installed: true });
  await loginItemOffered(page);
  const seen = await server(page, { scheduleStatus: 410, failedSchedules: 1 });
  await openAt(page);
  await turnOn(page);
  await tap(page, "Start Focus");
  await page.clock.runFor(50 * MINUTE);
  await tap(page, "Take a break");
  await tap(page, "Start break");

  // No wait for a retry: the next request goes straight out.
  await expect.poll(() => posted(seen, "/api/alerts/break-end").length).toBe(2);
  const [first, second] = posted(seen, "/api/alerts/break-end").map((request) => request.postDataJSON());
  expect(second).toEqual({ ...first, alertId: expect.any(String) });
  expect(second.alertId).not.toBe(first.alertId);
});

test("a retry goes by the stored Sessions: a Break another window ended isn't scheduled again", async ({ page }) => {
  await browser(page, { permission: "granted", installed: true });
  await loginItemOffered(page);
  const seen = await server(page, { scheduleStatus: 503 });
  await openAt(page);
  await turnOn(page);
  await tap(page, "Start Focus");
  await page.clock.runFor(50 * MINUTE);
  await tap(page, "Take a break");
  await tap(page, "Start break");
  await expect.poll(() => posted(seen, "/api/alerts/break-end").length).toBe(1);

  // A second window ends the Break while the first waits to try again.
  const other = await page.context().newPage();
  await browser(other, { permission: "granted", installed: true });
  await loginItemOffered(other);
  const otherSeen = await server(other);
  // The clock is the context's, already paused: the first window's retry is still ahead.
  await other.goto("/");
  await tap(other, "Back to Focus");
  await expect.poll(() => cancels(otherSeen, "breakEnd").length).toBe(1);
  await alertWorkDone(other);
  expect(posted(seen, "/api/alerts/break-end")).toHaveLength(1);

  await page.clock.runFor(20 * SECOND);
  await alertWorkDone(page);
  expect(posted(seen, "/api/alerts/break-end")).toHaveLength(1);
  await other.close();
});

test("a Break that runs out keeps its Alert", async ({ page }) => {
  await browser(page, { permission: "granted", installed: true });
  await loginItemOffered(page);
  const seen = await server(page);
  await openAt(page);
  await turnOn(page);

  await tap(page, "Start Focus");
  await page.clock.runFor(10 * MINUTE);
  await tap(page, "Take a break");
  await tap(page, "Start break");
  await expect.poll(() => posted(seen, "/api/alerts/break-end").length).toBe(1);
  // Just over 10 min of Focus: a 3-minute Break once rounded up.
  await page.clock.runFor(3 * MINUTE + SECOND);
  await expect(page.locator(".timer-main").getByText(/^Break ended at /)).toBeVisible();
  await page.clock.runFor(GUARD);
  expect(cancels(seen, "breakEnd")).toEqual([]);
});

test("the Dock app offers alerts first, then the login item", async ({ page, isMobile }) => {
  test.skip(isMobile, "The login item is the Mac's");
  await browser(page, { permission: "granted", installed: true });
  await server(page);
  await page.setViewportSize({ width: 1060, height: 640 });
  await openAt(page);
  await expect(firstRun(page)).toBeVisible();
  await expect(loginItem(page)).toBeHidden();
  await firstRun(page).getByRole("button", { name: "Not now" }).click();
  await expect(loginItem(page)).toBeVisible();
});

for (const size of [{ width: 336, height: 186 }, { width: 1060, height: 640 }]) {
  test(`the first-run offer fits the Dock app at ${size.width} × ${size.height}`, async ({ page, isMobile }) => {
    test.skip(isMobile, "Mac window sizes");
    await browser(page, { permission: "granted", installed: true });
    await server(page);
    await page.setViewportSize(size);
    await openAt(page);
    await expect(firstRun(page)).toBeVisible();
    await expectUnclipped(page, "first-run alerts");
    await expectNoAxeViolations(page, `first-run alerts at ${size.width} × ${size.height}`);
  });
}

const checkInSheet = (page: Page) => page.getByRole("dialog", { name: "Still focusing?" });
const focusLine = (page: Page, text: string) => page.locator(".timer-main").getByText(text, { exact: true });

for (const scheme of ["light", "dark"] as const) {
  test(`starting a Focus schedules its Check-in at the mark, and ending the Focus cancels it, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await browser(page, { permission: "granted", installed: true });
    await loginItemOffered(page);
    const seen = await server(page);
    await openAt(page);
    await turnOn(page);

    await tap(page, "Start Focus");
    // The tap, before the guard ran out.
    const started = (await page.evaluate(() => Date.now())) - GUARD;
    await expect.poll(() => posted(seen, "/api/alerts/check-in").length).toBe(1);
    const [scheduled] = posted(seen, "/api/alerts/check-in");
    const { alertId, sessionId, at, mark, since } = scheduled.postDataJSON();
    expect(alertId).toMatch(/^[0-9a-f-]{36}$/);
    // The 2 h mark from the Focus start, and the start as the screen shows it.
    expect(Date.parse(at)).toBe(started + 2 * HOUR);
    expect(mark).toBe(120);
    expect(since).toBe("13:00");
    expect(await scheduled.headerValue("authorization")).toBe("Bearer access-1");
    // With Alerts on, the line under the timer no longer warns.
    await expect(focusLine(page, "Since 13:00")).toBeVisible();
    await expect(page.getByText(/No alert on this device/)).toBeHidden();
    await expectNoAxeViolations(page, `running Focus with Alerts on, ${scheme}`);

    await page.clock.runFor(40 * MINUTE);
    await tap(page, "Take a break");
    await expect.poll(() => cancels(seen, "checkIn").length).toBe(1);
    expect(cancels(seen, "checkIn")[0].postDataJSON()).toEqual({ kind: "checkIn", sessionId, alertId });
    expect(posted(seen, "/api/alerts/check-in")).toHaveLength(1);
  });
}

test("ending the Focus cancels the Check-in under the id the server holds it by", async ({ page }) => {
  await browser(page, { permission: "granted", installed: true });
  await loginItemOffered(page);
  const heldId = "0b6f3c1e-7a52-4d8e-9c31-5e2a4f8d7b60";
  const seen = await server(page, { heldId });
  await openAt(page);
  await turnOn(page);

  await tap(page, "Start Focus");
  await expect.poll(() => posted(seen, "/api/alerts/check-in").length).toBe(1);
  const { alertId, sessionId } = posted(seen, "/api/alerts/check-in")[0].postDataJSON();
  expect(alertId).not.toBe(heldId);
  await alertWorkDone(page);

  await page.clock.runFor(40 * MINUTE);
  await tap(page, "Take a break");
  await expect.poll(() => cancels(seen, "checkIn").length).toBe(1);
  expect(cancels(seen, "checkIn")[0].postDataJSON()).toEqual({ kind: "checkIn", sessionId, alertId: heldId });
});

test("a Break-end schedule that keeps failing doesn't hold up the Check-in's cancel", async ({ page }) => {
  await browser(page, { permission: "granted", installed: true });
  await loginItemOffered(page);
  const seen = await server(page, { scheduleStatus: 503, failedCancels: 1 });
  await openAt(page);
  await turnOn(page);
  await tap(page, "Start Focus");
  await expect.poll(() => posted(seen, "/api/alerts/check-in").length).toBe(1);
  const { alertId, sessionId } = posted(seen, "/api/alerts/check-in")[0].postDataJSON();
  await page.clock.runFor(50 * MINUTE);
  // The Check-in's cancel fails once, and then the Break's schedule fails every time.
  await tap(page, "Take a break");
  await expect.poll(() => cancels(seen, "checkIn").length).toBe(1);
  await alertWorkDone(page);
  await tap(page, "Start break");
  await expect.poll(() => posted(seen, "/api/alerts/break-end").length).toBe(1);

  await expect.poll(() => cancels(seen, "checkIn").length).toBe(2);
  expect(cancels(seen, "checkIn")[1].postDataJSON()).toEqual({ kind: "checkIn", sessionId, alertId });
});

/** History's gear, then a Check-in mark. */
async function chooseMark(page: Page, mark: string) {
  await page.getByRole("button", { name: "History", exact: true }).click();
  const history = page.getByRole("dialog", { name: "History" });
  await expect
    .poll(async () => {
      await page.clock.runFor(100);
      return history.isVisible();
    })
    .toBe(true);
  await page.clock.runFor(GUARD);
  await page.waitForFunction(() => document.getAnimations().length === 0);
  await history.getByRole("button", { name: "Settings" }).click();
  await page.clock.runFor(GUARD);
  const marks = page.getByRole("dialog", { name: "Settings" }).getByRole("group", { name: "Check-in" });
  await marks.getByText(mark, { exact: true }).click();
  await expect(marks.getByRole("radio", { name: mark })).toBeChecked();
}

test("the Check-in follows a mark changed during the Focus", async ({ page }) => {
  await browser(page, { permission: "granted", installed: true });
  await loginItemOffered(page);
  const seen = await server(page);
  await openAt(page);
  await turnOn(page);

  await tap(page, "Start Focus");
  await expect.poll(() => posted(seen, "/api/alerts/check-in").length).toBe(1);
  const first = posted(seen, "/api/alerts/check-in")[0].postDataJSON();
  await page.clock.runFor(10 * MINUTE);

  await chooseMark(page, "3 h");

  await expect.poll(() => posted(seen, "/api/alerts/check-in").length).toBe(2);
  const moved = posted(seen, "/api/alerts/check-in")[1].postDataJSON();
  // Asked for again under a new id: the server replaces the earlier one.
  expect(moved).toEqual({ ...first, alertId: expect.any(String), at: new Date(Date.parse(first.at) + HOUR).toISOString(), mark: 180 });
  expect(moved.alertId).not.toBe(first.alertId);
  expect(cancels(seen, "checkIn")).toEqual([]);
});

test("a refusal that answers after the mark changed doesn't hold up the new mark's Check-in", async ({ page }) => {
  await browser(page, { permission: "granted", installed: true });
  await loginItemOffered(page);
  let answer!: (status: number) => void;
  const seen = await server(page, { firstCheckIn: new Promise((resolve) => (answer = resolve)) });
  await openAt(page);
  await turnOn(page);

  await tap(page, "Start Focus");
  await expect.poll(() => posted(seen, "/api/alerts/check-in").length).toBe(1);
  // The 2 h request is still waiting for its answer when the mark changes.
  await chooseMark(page, "3 h");
  answer(429);

  await expect.poll(() => posted(seen, "/api/alerts/check-in").length).toBe(2);
  expect(posted(seen, "/api/alerts/check-in")[1].postDataJSON().mark).toBe(180);
});

test("answering the Check-in cancels its Alert, so a send still being tried stops", async ({ page }) => {
  await browser(page, { permission: "granted", installed: true });
  await loginItemOffered(page);
  const seen = await server(page);
  await openAt(page);
  await turnOn(page);
  await tap(page, "Start Focus");
  await expect.poll(() => posted(seen, "/api/alerts/check-in").length).toBe(1);
  const { alertId, sessionId } = posted(seen, "/api/alerts/check-in")[0].postDataJSON();

  await page.clock.runFor(2 * HOUR);
  await expect(checkInSheet(page)).toBeVisible();
  await page.clock.runFor(GUARD);
  await alertWorkDone(page);
  // Its time has come, Focus still running: nothing to cancel yet.
  expect(cancels(seen, "checkIn")).toEqual([]);
  await checkInSheet(page).getByRole("button", { name: "Yes, keep going" }).click();
  await expect(checkInSheet(page)).toBeHidden();
  await expect.poll(() => cancels(seen, "checkIn").length).toBe(1);
  expect(cancels(seen, "checkIn")[0].postDataJSON()).toEqual({ kind: "checkIn", sessionId, alertId });
  await expect(focusLine(page, "Since 13:00")).toBeVisible();
});

test("without Alerts the running Focus's line names the Check-in, and none is scheduled", async ({ page }) => {
  await browser(page, { permission: "granted", installed: true });
  await loginItemOffered(page);
  const seen = await server(page);
  await openAt(page);
  await expect(firstRun(page)).toBeVisible();
  await firstRun(page).getByRole("button", { name: "Not now" }).click();
  await page.clock.runFor(GUARD);

  await tap(page, "Start Focus");
  await expect(focusLine(page, "No alert on this device · Check-in at 15:00")).toBeVisible();
  await alertWorkDone(page);
  expect(posted(seen, "/api/alerts/check-in")).toEqual([]);
});

// --- Alert health and onboarding (#40) ----------------------------------------

/** Settings, behind the gear in History. History loads on first open; Suspense retries run on timers. */
async function openSettings(page: Page) {
  await page.getByRole("button", { name: "History", exact: true }).click();
  const history = page.getByRole("dialog", { name: "History" });
  await expect
    .poll(async () => {
      await page.clock.runFor(100);
      return history.isVisible();
    })
    .toBe(true);
  await page.clock.runFor(GUARD);
  await history.getByRole("button", { name: "Settings" }).click();
  await page.clock.runFor(GUARD);
}

const notice = (page: Page, text: string | RegExp) => page.locator(".alert-notice").filter({ hasText: text });
const help = (page: Page) => page.getByRole("dialog", { name: "Turn on notifications" });
const homeScreen = (page: Page) => page.getByRole("dialog", { name: "Add Flowtime to your Home Screen" });

/** Alerts already on, answered in an earlier visit: the app opens on the start screen. */
async function alertsOnBefore(page: Page, seen?: () => Promise<Server>) {
  await browser(page, { permission: "granted", installed: true });
  await loginItemOffered(page);
  const server = await (seen ?? (() => serverFor(page)))();
  await openAt(page);
  await turnOn(page);
  return server;
}
const serverFor = (page: Page) => server(page);

for (const scheme of ["light", "dark"] as const) {
  test(`after Turn on alerts, the Focus-mode step, once, ${scheme}`, async ({ page, isMobile }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await browser(page, { permission: "granted", installed: true });
    await loginItemOffered(page);
    await server(page);
    await openAt(page);
    await firstRun(page).getByRole("button", { name: "Turn on alerts" }).click();
    await expect(focusStep(page)).toBeVisible();
    await expect(focusStep(page).getByRole("heading", { name: "Allow Flowtime in your Focus modes" })).toBeFocused();
    await expect(focusStep(page).getByRole("listitem")).toHaveText(
      isMobile
        ? ["Open Settings, then Focus.", "Choose a Focus, then Apps.", "Add Flowtime. Do the same for each Focus you use."]
        : [
            "Open System Settings, then Focus.",
            "Choose a Focus, then Allowed Notifications.",
            "Add Flowtime. Do the same for each Focus you use.",
          ],
    );
    await expectNoAxeViolations(page, "Focus-mode step");
    await focusStepDone(page);
    // A tap landing under where Done was is ignored, then Start Focus works.
    await expect(primary(page)).toHaveText("Start Focus");

    await page.reload();
    await expect(primary(page)).toBeVisible();
    await page.clock.runFor(GUARD);
    await expect(focusStep(page)).toBeHidden();
  });
}

for (const scheme of ["light", "dark"] as const) {
  test(`after Not now, the start screen says "Alerts off · Turn on", and one tap turns them on, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await browser(page, { permission: "granted", installed: true });
    await loginItemOffered(page);
    const seen = await server(page);
    await openAt(page);
    await firstRun(page).getByRole("button", { name: "Not now" }).click();
    await page.clock.runFor(GUARD);

    await expect(notice(page, "Alerts off · Turn on")).toBeVisible();
    await expectNoAxeViolations(page, "start screen, alerts off");
    await notice(page, "Alerts off").getByRole("button", { name: "Turn on" }).click();
    await focusStepDone(page);
    await expect(notice(page, /Alerts/)).toHaveCount(0);
    expect(posted(seen, "/api/alerts/subscription")).toHaveLength(1);

    // On: the running Break's line is "Until", not the no-alert line.
    await tap(page, "Start Focus");
    await expect(focusLine(page, "Since 13:00")).toBeVisible();
  });
}

test("without a working Alert the running Break's line names its end", async ({ page }) => {
  await browser(page, { permission: "granted", installed: true });
  await loginItemOffered(page);
  await server(page);
  await openAt(page);
  await firstRun(page).getByRole("button", { name: "Not now" }).click();
  await page.clock.runFor(GUARD);
  await tap(page, "Start Focus");
  await page.clock.runFor(50 * MINUTE);
  await tap(page, "Take a break");
  await tap(page, "Start break");
  await expect(page.locator(".timer-main").getByText(/^No alert on this device · Break ends 14:0\d$/)).toBeVisible();
  // Not a link: notifications weren't denied.
  await expect(page.locator(".timer-main").getByRole("button", { name: "No alert on this device" })).toHaveCount(0);
});

for (const scheme of ["light", "dark"] as const) {
  test(`after a denial, "No alert on this device" links to the steps in Settings, ${scheme}`, async ({ page, isMobile }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await browser(page, { permission: "denied", installed: true });
    await loginItemOffered(page);
    await server(page);
    await openAt(page);
    await firstRun(page).getByRole("button", { name: "Turn on alerts" }).click();
    await page.clock.runFor(GUARD);
    await expect(focusStep(page)).toBeHidden();

    // The start screen's Turn on can't ask again: it opens the steps.
    await notice(page, "Alerts off").getByRole("button", { name: "Turn on" }).click();
    await expect(help(page)).toBeVisible();
    await expect(help(page).getByRole("listitem")).toHaveText(
      isMobile
        ? [
            "Open Settings, then Notifications.",
            "Choose Flowtime.",
            "Turn on Allow Notifications.",
            "Come back to Flowtime and turn alerts on.",
          ]
        : [
            "Open System Settings, then Notifications.",
            "Choose Flowtime.",
            "Turn on Allow notifications.",
            "Come back to Flowtime and turn alerts on.",
          ],
    );
    await expectNoAxeViolations(page, "Turn on notifications");
    await help(page).getByRole("button", { name: "Done" }).click();
    await page.clock.runFor(GUARD);
    await expect(help(page)).toBeHidden();
    // Start Focus waits out the tap guard the closed sheet left.
    await page.clock.runFor(GUARD);

    await tap(page, "Start Focus");
    const link = page.locator(".timer-main").getByRole("button", { name: "No alert on this device" });
    await expect(page.locator(".timer-main").getByText("No alert on this device · Check-in at 15:00")).toBeVisible();
    await expectNoAxeViolations(page, "Focus, notifications denied");
    await link.click();
    await expect(help(page)).toBeVisible();
  });
}

for (const scheme of ["light", "dark"] as const) {
  test(`the launch check finds a dead subscription: "Alerts stopped working · Turn back on" subscribes anew, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    let subscription: HealthAnswer["subscription"] = "live";
    const seen = await alertsOnBefore(page, () => server(page, { health: () => ({ subscription, failed: null }) }));
    await expect(notice(page, /Alerts/)).toHaveCount(0);

    // The push service dropped this device's subscription (a send got 410).
    subscription = "dead";
    await page.reload();
    await expect(notice(page, "Alerts stopped working · Turn back on")).toBeVisible();
    const [check] = posted(seen, "/api/alerts/health").slice(-1);
    expect(check.postDataJSON()).toEqual({ endpoint: "https://web.push.apple.com/device", since: expect.any(String) });
    expect(await check.headerValue("authorization")).toBe("Bearer access-1");
    await expectNoAxeViolations(page, "start screen, alerts stopped");
    // Not working: the running Focus warns.
    await tap(page, "Start Focus");
    await expect(focusLine(page, "No alert on this device · Check-in at 15:00")).toBeVisible();
    await tap(page, "Take a break");
    await page.locator(".timer-quiet").click();
    await page.clock.runFor(GUARD);

    subscription = "live";
    const calls = (await alertCalls(page)).length;
    await notice(page, "Alerts stopped working").getByRole("button", { name: "Turn back on" }).click();
    await expect(notice(page, /Alerts/)).toHaveCount(0);
    // The old subscription goes, a new one is registered.
    expect((await alertCalls(page)).slice(calls)).toEqual(["permission", "unsubscribe", "subscribe 65"]);
    expect(posted(seen, "/api/alerts/subscription").at(-1)!.postDataJSON()).toMatchObject({
      endpoint: "https://web.push.apple.com/device2",
    });
  });
}

test("the launch check finds permission withdrawn or the subscription gone", async ({ page }) => {
  await alertsOnBefore(page);
  await page.evaluate(() => localStorage.removeItem("e2e.subscription"));
  await page.reload();
  await expect(notice(page, "Alerts stopped working · Turn back on")).toBeVisible();

  await notice(page, "Alerts stopped working").getByRole("button", { name: "Turn back on" }).click();
  await expect(notice(page, /Alerts/)).toHaveCount(0);

  // Turned off in the iPhone's Settings: the browser won't ask again.
  await page.evaluate(() => localStorage.setItem("e2e.permission", "denied"));
  await page.reload();
  await expect(notice(page, "Alerts stopped working · Turn back on")).toBeVisible();
  await notice(page, "Alerts stopped working").getByRole("button", { name: "Turn back on" }).click();
  await expect(help(page)).toBeVisible();
});

test("with the subscription gone, a send that failed before is still said", async ({ page }) => {
  const failedAt = new Date("2026-12-05T13:32:00.000Z").toISOString();
  const sentAt = new Date("2026-12-05T13:32:05.000Z").toISOString();
  const seen = await alertsOnBefore(page, () =>
    server(page, {
      health: () => {
        const since = posted(seen, "/api/alerts/health").at(-1)?.postDataJSON().since;
        return { subscription: "dead", failed: since && since < sentAt ? { kind: "breakEnd", at: failedAt, sentAt } : null };
      },
    }),
  );
  const { endpoint } = posted(seen, "/api/alerts/subscription")[0].postDataJSON();
  // The browser has lost it too.
  await page.evaluate(() => localStorage.removeItem("e2e.subscription"));
  await page.reload();
  await expect(notice(page, "Alerts stopped working · Turn back on")).toBeVisible();
  await expect(notice(page, "Your Break alert at 13:32 couldn’t be delivered.")).toBeVisible();
  // Asked about the endpoint this device registered.
  expect(posted(seen, "/api/alerts/health").at(-1)!.postDataJSON().endpoint).toBe(endpoint);
});

test("a failed send found in the Mac glance waits for a larger window", async ({ page, isMobile }) => {
  test.skip(isMobile, "The glance is a Mac window size");
  const failedAt = new Date("2026-12-05T13:32:00.000Z").toISOString();
  const sentAt = new Date("2026-12-05T13:32:05.000Z").toISOString();
  const seen = await alertsOnBefore(page, () =>
    server(page, {
      health: () => {
        const since = posted(seen, "/api/alerts/health").at(-1)?.postDataJSON().since;
        return { subscription: "live", failed: since && since < sentAt ? { kind: "breakEnd", at: failedAt, sentAt } : null };
      },
    }),
  );
  await page.setViewportSize({ width: 336, height: 186 });
  await page.reload();
  await expect(primary(page)).toHaveText("Start Focus");
  await expect.poll(() => posted(seen, "/api/alerts/health").length).toBe(1);
  await alertWorkDone(page);
  // Hidden in the glance: kept, not said, however long the glance stays.
  for (let look = 0; look < 5; look++) {
    expect((await storedDevice(page))?.missed).toEqual({ kind: "breakEnd", at: failedAt });
    await page.clock.runFor(GUARD);
  }
  // Opened again in the glance, then made larger: said there.
  await page.reload();
  await expect.poll(() => posted(seen, "/api/alerts/health").length).toBe(2);
  await alertWorkDone(page);
  await page.setViewportSize({ width: 1060, height: 640 });
  await expect(notice(page, "Your Break alert at 13:32 couldn’t be delivered.")).toBeVisible();
  await expect.poll(async () => (await storedDevice(page))?.missed).toBeNull();
});

/** The day the server names, as the browser's locale writes it: "1 January" or "January 1". */
const PAUSED = /^Alerts are paused until (1 January|January 1)$/;
const PAUSED_SENTENCE = /^Alerts are paused until (1 January|January 1)\.$/;

for (const scheme of ["light", "dark"] as const) {
  test(`past the month's ceiling, Break ended says until when Alerts are paused; a schedule that lands clears it, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    const seen = await alertsOnBefore(page, () =>
      server(page, { scheduleStatus: 429, scheduleJson: { error: "paused", until: "2027-01-01" }, failedSchedules: 1 }),
    );
    await tap(page, "Start Focus");
    await page.clock.runFor(50 * MINUTE);
    await tap(page, "Take a break");
    await tap(page, "Start break");
    await expect.poll(() => posted(seen, "/api/alerts/break-end").length).toBe(1);
    await alertWorkDone(page);
    await page.clock.runFor(UNHELD);
    await expect(page.locator(".timer-main").getByText(/^No alert on this device · Break ends /)).toBeVisible();
    // Break ended says until when, with nothing to tap.
    await page.clock.runFor(11 * MINUTE);
    await expect(primary(page)).toHaveText("Start Focus");
    await expect(notice(page, PAUSED)).toBeVisible();
    await expect(notice(page, PAUSED).getByRole("button")).toHaveCount(0);
    await expectNoAxeViolations(page, `Break ended, Alerts paused, ${scheme}`);

    // The next Break's Alert is scheduled: they aren't paused any more.
    await tap(page, "Start Focus");
    await page.clock.runFor(50 * MINUTE);
    await tap(page, "Take a break");
    await tap(page, "Start break");
    await expect.poll(() => posted(seen, "/api/alerts/break-end").length).toBe(2);
    await expect.poll(async () => ((await storedDevice(page)) as { paused?: unknown } | undefined)?.paused).toBeNull();
    await page.clock.runFor(11 * MINUTE);
    await expect(primary(page)).toHaveText("Start Focus");
    await expect(notice(page, PAUSED)).toHaveCount(0);
  });
}

test("a schedule refused for want of a subscription says Alerts stopped working", async ({ page }) => {
  const seen = await alertsOnBefore(page, () => server(page, { scheduleStatus: 409 }));
  await tap(page, "Start Focus");
  await page.clock.runFor(50 * MINUTE);
  await tap(page, "Take a break");
  await tap(page, "Start break");
  await expect.poll(() => posted(seen, "/api/alerts/break-end").length).toBe(1);
  await expect(page.locator(".timer-main").getByText(/^No alert on this device · Break ends /)).toBeVisible();
  // Break ended says so, with the one-tap fix.
  await page.clock.runFor(11 * MINUTE);
  await expect(primary(page)).toHaveText("Start Focus");
  await expect(notice(page, "Alerts stopped working · Turn back on")).toBeVisible();
});

for (const scheme of ["light", "dark"] as const) {
  test(`after a failed send, the next launch says which Alert couldn't be delivered, once, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    const failedAt = new Date("2026-12-05T13:32:00.000Z").toISOString();
    const sentAt = new Date("2026-12-05T13:32:05.000Z").toISOString();
    const seen = await alertsOnBefore(page, () =>
      server(page, {
        // As the server answers: only a failure after the time the device sends.
        health: () => {
          const since = posted(seen, "/api/alerts/health").at(-1)?.postDataJSON().since;
          return { subscription: "live", failed: since && since < sentAt ? { kind: "breakEnd", at: failedAt, sentAt } : null };
        },
      }),
    );
    await page.reload();
    await expect(notice(page, "Your Break alert at 13:32 couldn’t be delivered.")).toBeVisible();
    await expectNoAxeViolations(page, "start screen, failed send");

    // Told once.
    await page.reload();
    await expect(primary(page)).toHaveText("Start Focus");
    await alertWorkDone(page);
    await expect.poll(() => posted(seen, "/api/alerts/health").at(-1)?.postDataJSON().since).toBe(sentAt);
    await expect(notice(page, /couldn’t be delivered/)).toHaveCount(0);
  });
}

test("a failed send found on a launch into a running Focus waits for Break ended, then is said once", async ({ page }) => {
  const failedAt = new Date("2026-12-05T13:32:00.000Z").toISOString();
  const sentAt = new Date("2026-12-05T13:32:05.000Z").toISOString();
  const seen = await alertsOnBefore(page, () =>
    server(page, {
      health: () => {
        const since = posted(seen, "/api/alerts/health").at(-1)?.postDataJSON().since;
        return { subscription: "live", failed: since && since < sentAt ? { kind: "checkIn", at: failedAt, sentAt } : null };
      },
    }),
  );
  await tap(page, "Start Focus");
  // Launched into the running Focus: found, kept, not said yet.
  await page.reload();
  await expect.poll(() => posted(seen, "/api/alerts/health").length).toBe(1);
  await alertWorkDone(page);
  await expect(primary(page)).toHaveText("Take a break");
  expect((await storedDevice(page))?.missed).toEqual({ kind: "checkIn", at: failedAt });
  // Killed and opened again, still in the Focus.
  await page.reload();
  await expect(primary(page)).toHaveText("Take a break");
  await expect.poll(() => posted(seen, "/api/alerts/health").length).toBe(2);
  await alertWorkDone(page);

  await page.clock.runFor(50 * MINUTE);
  await tap(page, "Take a break");
  await tap(page, "Start break");
  await page.clock.runFor(11 * MINUTE);
  await expect(primary(page)).toHaveText("Start Focus");
  await expect(notice(page, "Your Check-in alert at 13:32 couldn’t be delivered.")).toBeVisible();
  await expect.poll(async () => (await storedDevice(page))?.missed).toBeNull();

  // Said once: the next launch checks again and says nothing.
  await page.reload();
  await expect(primary(page)).toHaveText("Start Focus");
  await expect.poll(() => posted(seen, "/api/alerts/health").length).toBe(3);
  await alertWorkDone(page);
  await expect(notice(page, /couldn’t be delivered/)).toHaveCount(0);
});

for (const scheme of ["light", "dark"] as const) {
  test(`Settings turns alerts on and off and sends a test alert, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await browser(page, { permission: "granted", installed: true });
    await loginItemOffered(page);
    let testAnswer = { status: 200, json: { at: "" } as object };
    const seen = await server(page, { testAnswer: () => testAnswer });
    await openAt(page);
    await firstRun(page).getByRole("button", { name: "Not now" }).click();
    await page.clock.runFor(GUARD);

    await openSettings(page);
    const alerts = page.getByRole("switch", { name: /Alerts/ });
    const test = page.getByRole("button", { name: "Send test alert" });
    await expect(alerts).not.toBeChecked();
    await expect(test).toBeDisabled();
    await alerts.click();
    // Turned on here too, the Focus-mode step follows.
    await focusStepDone(page);
    await expect(alerts).toBeChecked();
    await expect(test).toBeEnabled();
    expect(posted(seen, "/api/alerts/subscription")).toHaveLength(1);

    await test.click();
    await expect(page.getByRole("status").filter({ hasText: "test alert" })).toHaveText(
      "A test alert arrives in about 10 seconds.",
    );
    expect(await posted(seen, "/api/alerts/test")[0].headerValue("authorization")).toBe("Bearer access-1");
    await expectNoAxeViolations(page, "Settings, test alert sent");

    testAnswer = { status: 429, json: { error: "limited" } };
    await test.click();
    await expect(page.getByText("One test alert a minute. Try again shortly.")).toBeVisible();
    testAnswer = { status: 429, json: { error: "limitedToday" } };
    await test.click();
    await expect(page.getByText("That’s 10 test alerts in 24 hours. Try again later.")).toBeVisible();
    // Past the month's ceiling (#48).
    testAnswer = { status: 429, json: { error: "paused", until: "2027-01-01" } };
    await test.click();
    await expect(page.getByText(PAUSED_SENTENCE)).toBeVisible();

    await alerts.click();
    await expect(alerts).not.toBeChecked();
    await expect(test).toBeDisabled();
  });
}

test("turned off in Settings without an account, the anonymous identity is deleted, and the running Break's Alert with it", async ({ page }) => {
  const seen = await alertsOnBefore(page);
  await tap(page, "Start Focus");
  await page.clock.runFor(50 * MINUTE);
  await tap(page, "Take a break");
  await tap(page, "Start break");
  await expect.poll(() => posted(seen, "/api/alerts/break-end").length).toBe(1);

  await openSettings(page);
  await page.getByRole("switch", { name: /Alerts/ }).click();
  // One request, as the anonymous identity: the server deletes it, its subscription and its Alerts.
  await expect.poll(() => posted(seen, "/api/account").length).toBe(1);
  const [deletion] = posted(seen, "/api/account");
  expect(deletion.method()).toBe("DELETE");
  expect(await deletion.headerValue("authorization")).toBe("Bearer access-1");
  expect(cancels(seen, "breakEnd")).toEqual([]);
  // The device forgets it: turning Alerts on again starts a new one.
  await expect.poll(async () => (await storedDevice(page))?.identity).toBeNull();
  expect(await storedDevice(page)).toMatchObject({ pending: null, endpoint: null });

  // Turned off is a choice: Break ended doesn't offer Alerts back. The
  // setting was read when Alerts were on, so the notices are rendering.
  await page.clock.runFor(11 * MINUTE);
  await expect(primary(page)).toHaveText("Start Focus");
  await expect(page.locator(".alert-slot")).toBeAttached();
  await expect(notice(page, /Alerts/)).toHaveCount(0);
});

test("a deletion that can't reach the server is tried again, and the device keeps the identity until it goes", async ({ page }) => {
  const seen = await alertsOnBefore(page, () => server(page, { failedDeletions: 1 }));
  await openSettings(page);
  await page.getByRole("switch", { name: /Alerts/ }).click();
  await expect.poll(() => posted(seen, "/api/account").length).toBe(1);
  expect((await storedDevice(page))?.identity).not.toBeNull();
  await page.clock.runFor(16 * SECOND);
  await expect.poll(() => posted(seen, "/api/account").length).toBe(2);
  await expect.poll(async () => (await storedDevice(page))?.identity).toBeNull();
});

test("in a Safari tab, Settings says alerts are only in the installed app", async ({ page }) => {
  await browser(page, { permission: "granted", installed: false });
  await server(page);
  await openAt(page);
  await openSettings(page);
  await expect(page.getByRole("switch", { name: /Alerts/ })).toBeDisabled();
  await expect(page.getByText("Only in the installed app")).toBeVisible();
});

for (const scheme of ["light", "dark"] as const) {
  test(`a Safari tab on an iPhone shows the Add to Home Screen steps once, and the timer still works, ${scheme}`, async ({ page, isMobile }) => {
    test.skip(!isMobile, "An iPhone's Safari");
    await page.emulateMedia({ colorScheme: scheme });
    await browser(page, { permission: "granted", installed: false, safariTab: true });
    await server(page);
    await openAt(page);
    await expect(homeScreen(page)).toBeVisible();
    await expect(homeScreen(page).getByRole("listitem")).toHaveText([
      "Tap Share in Safari.",
      "Choose Add to Home Screen.",
      "Open Flowtime from your Home Screen.",
    ]);
    await expectNoAxeViolations(page, "Add to Home Screen");
    await homeScreen(page).getByRole("button", { name: "Continue in Safari" }).click();
    await page.clock.runFor(GUARD);
    await expect(homeScreen(page)).toBeHidden();
    await tap(page, "Start Focus");
    await expect(focusLine(page, "No alert on this device · Check-in at 15:00")).toBeVisible();

    await page.reload();
    await expect(primary(page)).toBeVisible();
    await page.clock.runFor(GUARD);
    await expect(homeScreen(page)).toBeHidden();
  });
}

test("the glance names the missing Alert beside the phase", async ({ page, isMobile }) => {
  test.skip(isMobile, "Mac window sizes");
  await browser(page, { permission: "granted", installed: true });
  await loginItemOffered(page);
  await server(page);
  await page.setViewportSize({ width: 336, height: 186 });
  await openAt(page);
  await firstRun(page).getByRole("button", { name: "Not now" }).click();
  await page.clock.runFor(GUARD);
  await tap(page, "Start Focus");
  await expect(page.getByText("No alert · Check-in at 15:00", { exact: true })).toBeVisible();
  await expectUnclipped(page, "glance, Focus without an alert");
  await page.clock.runFor(50 * MINUTE);
  await tap(page, "Take a break");
  await tap(page, "Start break");
  await expect(page.getByText(/^No alert · Break ends 14:0\d$/)).toBeVisible();
  await expectUnclipped(page, "glance, Break without an alert");
});

// --- An Alert that was never scheduled (#79) -----------------------------------

/** Records whether "No alert" ever showed in the running timer's line, from now on. */
async function watchForNoAlert(page: Page) {
  await page.evaluate(() => {
    const seen = { noAlert: false };
    Object.assign(window, { noAlertSeen: seen });
    const look = () => {
      if (document.querySelector(".timer-main")?.textContent?.includes("No alert")) seen.noAlert = true;
    };
    new MutationObserver(look).observe(document.body, { subtree: true, childList: true, characterData: true });
    look();
  });
}
const noAlertSeen = (page: Page) => page.evaluate(() => (window as unknown as { noAlertSeen: { noAlert: boolean } }).noAlertSeen.noAlert);

/** Unscheduled, the line waits this long for the server's answer (UNHELD_MS), then says so. */
const UNHELD = 5 * SECOND;

/** Schedules of `kind` don't reach the server while `offline.on`: the connection is gone. */
async function offlineFor(page: Page, kind: "break-end" | "check-in", offline: { on: boolean }) {
  await page.route(`**/api/alerts/${kind}`, (route) => (offline.on ? route.abort("internetdisconnected") : route.fallback()));
}

for (const scheme of ["light", "dark"] as const) {
  test(`a Focus started offline says no Check-in will come, until it is scheduled, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await browser(page, { permission: "granted", installed: true });
    await loginItemOffered(page);
    const seen = await server(page);
    // The connection goes: the request fails as fetch fails offline. (A context
    // set offline still answers routed requests, so it can't stand in here.)
    const offline = { on: true };
    await offlineFor(page, "check-in", offline);
    await openAt(page);
    await turnOn(page);

    await tap(page, "Start Focus");
    await alertWorkDone(page);
    await page.clock.runFor(UNHELD);
    await expect(focusLine(page, "No alert on this device · Check-in at 15:00")).toBeVisible();
    // Not a link: notifications aren't denied.
    await expect(page.locator(".timer-main").getByRole("button", { name: "No alert on this device" })).toHaveCount(0);
    await expectNoAxeViolations(page, `Focus started offline, ${scheme}`);

    // Back online, the retry schedules it, and the line returns.
    offline.on = false;
    await page.clock.runFor(16 * SECOND);
    await expect.poll(() => posted(seen, "/api/alerts/check-in").length).toBe(1);
    await expect(focusLine(page, "Since 13:00")).toBeVisible();
    await expect(page.getByText(/No alert on this device/)).toBeHidden();
  });

  test(`a Break whose Alert the server refused says no Alert will come, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await browser(page, { permission: "granted", installed: true });
    await loginItemOffered(page);
    // 429: too many Alerts this hour. Not asked again until the Sessions change.
    const seen = await server(page, { scheduleStatus: 429 });
    await openAt(page);
    await turnOn(page);
    await tap(page, "Start Focus");
    await page.clock.runFor(50 * MINUTE);
    await tap(page, "Take a break");
    await tap(page, "Start break");
    await expect.poll(() => posted(seen, "/api/alerts/break-end").length).toBe(1);
    await alertWorkDone(page);
    await page.clock.runFor(UNHELD);
    await expect(page.locator(".timer-main").getByText(/^No alert on this device · Break ends 14:0\d$/)).toBeVisible();
    await expectNoAxeViolations(page, `Break refused, ${scheme}`);
  });
}

for (const scheme of ["light", "dark"] as const) {
  test(`a Break whose schedule fails says no Alert will come, until a retry schedules it, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await browser(page, { permission: "granted", installed: true });
    await loginItemOffered(page);
    const seen = await server(page, { scheduleStatus: 503, failedSchedules: 1 });
    await openAt(page);
    await turnOn(page);
    await tap(page, "Start Focus");
    await page.clock.runFor(50 * MINUTE);
    await tap(page, "Take a break");
    await tap(page, "Start break");
    await expect.poll(() => posted(seen, "/api/alerts/break-end").length).toBe(1);
    await alertWorkDone(page);
    // Still waiting for an answer it might yet get: no change.
    await page.clock.runFor(UNHELD - SECOND);
    await expect(page.locator(".timer-main").getByText(/^Until 14:0\d$/)).toBeVisible();
    await page.clock.runFor(SECOND);
    await expect(page.locator(".timer-main").getByText(/^No alert on this device · Break ends 14:0\d$/)).toBeVisible();
    await expectNoAxeViolations(page, `Break schedule failing, ${scheme}`);

    // The retry, 15 s after the failure.
    await page.clock.runFor(10 * SECOND);
    await expect.poll(() => posted(seen, "/api/alerts/break-end").length).toBe(2);
    await expect(page.locator(".timer-main").getByText(/^Until 14:0\d$/)).toBeVisible();
    await expect(page.getByText(/No alert on this device/)).toBeHidden();
  });
}

test("a schedule answered on a normal connection never shows the no-alert line", async ({ page }) => {
  await browser(page, { permission: "granted", installed: true });
  await loginItemOffered(page);
  const seen = await server(page);
  await openAt(page);
  await turnOn(page);
  await watchForNoAlert(page);
  await tap(page, "Start Focus");
  await expect.poll(() => posted(seen, "/api/alerts/check-in").length).toBe(1);
  await page.clock.runFor(50 * MINUTE);
  await tap(page, "Take a break");
  await tap(page, "Start break");
  await expect.poll(() => posted(seen, "/api/alerts/break-end").length).toBe(1);
  await alertWorkDone(page);
  await page.clock.runFor(2 * UNHELD);
  await expect(page.locator(".timer-main").getByText(/^Until 14:0\d$/)).toBeVisible();
  expect(await noAlertSeen(page)).toBe(false);
});

for (const scheme of ["light", "dark"] as const) {
  test(`the glance says no Alert will come when the Break's wasn't scheduled, ${scheme}`, async ({ page, isMobile }) => {
    test.skip(isMobile, "Mac window sizes");
    await page.emulateMedia({ colorScheme: scheme });
    await browser(page, { permission: "granted", installed: true });
    await loginItemOffered(page);
    const seen = await server(page);
    const offline = { on: true };
    await offlineFor(page, "break-end", offline);
    await openAt(page);
    await turnOn(page);
    await page.setViewportSize({ width: 336, height: 186 });
    await tap(page, "Start Focus");
    await expect(page.locator(".glance-only").getByText("Since 13:00", { exact: true })).toBeVisible();
    await page.clock.runFor(50 * MINUTE);
    await tap(page, "Take a break");
    await tap(page, "Start break");
    await alertWorkDone(page);
    await page.clock.runFor(UNHELD);
    await expect(page.getByText(/^No alert · Break ends 14:0\d$/)).toBeVisible();
    await expectUnclipped(page, "glance, Break not scheduled");
    await expectNoAxeViolations(page, `glance, Break not scheduled, ${scheme}`);

    offline.on = false;
    await page.clock.runFor(16 * SECOND);
    await expect.poll(() => posted(seen, "/api/alerts/break-end").length).toBe(1);
    await expect(page.locator(".glance-only").getByText(/^Until 14:0\d$/)).toBeVisible();
  });
}

test("a Focus whose Check-in was never scheduled still says so once the Check-in time has passed", async ({ page }) => {
  await browser(page, { permission: "granted", installed: true });
  await loginItemOffered(page);
  await server(page);
  await offlineFor(page, "check-in", { on: true });
  await openAt(page);
  await turnOn(page);
  await tap(page, "Start Focus");
  await alertWorkDone(page);
  await page.clock.runFor(UNHELD);
  await expect(focusLine(page, "No alert on this device · Check-in at 15:00")).toBeVisible();
  await page.clock.runFor(2 * HOUR);
  await expect(focusLine(page, "No alert on this device · Check-in at 15:00")).toBeVisible();
});

test("a Check-in confirmed only after its time brings the line back", async ({ page }) => {
  await browser(page, { permission: "granted", installed: true });
  await loginItemOffered(page);
  let answer!: (status: number) => void;
  await server(page, { firstCheckIn: new Promise<number>((resolve) => (answer = resolve)) });
  await openAt(page);
  await turnOn(page);
  await tap(page, "Start Focus");
  await page.clock.runFor(UNHELD);
  await expect(focusLine(page, "No alert on this device · Check-in at 15:00")).toBeVisible();
  await page.clock.runFor(2 * HOUR);
  await expect(focusLine(page, "No alert on this device · Check-in at 15:00")).toBeVisible();

  // The server had it all along: its answer was slow.
  answer(200);
  await alertWorkDone(page);
  await expect(focusLine(page, "Since 13:00")).toBeVisible();
});

test("a new mark never shows the last mark's no-alert answer", async ({ page }) => {
  await browser(page, { permission: "granted", installed: true });
  await loginItemOffered(page);
  const seen = await server(page);
  const offline = { on: true };
  await offlineFor(page, "check-in", offline);
  await openAt(page);
  await turnOn(page);
  await tap(page, "Start Focus");
  await alertWorkDone(page);
  await page.clock.runFor(UNHELD);
  await expect(focusLine(page, "No alert on this device · Check-in at 15:00")).toBeVisible();

  // Every line the timer showed, even for one render: a line replaced at once
  // is still caught as it leaves.
  await page.evaluate(() => {
    const lines: string[] = [];
    Object.assign(window, { shownLines: lines });
    new MutationObserver((records) => {
      for (const record of records) {
        for (const node of [...record.addedNodes, ...record.removedNodes]) lines.push(node.textContent ?? "");
        lines.push(record.target.textContent ?? "");
      }
    }).observe(document.querySelector(".timer-main")!, { subtree: true, childList: true, characterData: true });
  });
  offline.on = false;
  await chooseMark(page, "3 h");
  await expect.poll(() => posted(seen, "/api/alerts/check-in").length).toBe(1);
  await alertWorkDone(page);
  await expect(focusLine(page, "Since 13:00")).toBeVisible();
  const shown = await page.evaluate(() => (window as unknown as { shownLines: string[] }).shownLines);
  expect(shown.filter((line) => line.includes("No alert") && line.includes("16:00"))).toEqual([]);
});
