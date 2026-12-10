import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Request } from "@playwright/test";
import { expectUnclipped } from "./layout-checks";

// Alerts on the timer (#38, #39): the installed app's first open offers them
// before the first Focus, a running Break's Alert is scheduled and cancelled
// with it, and so is a running Focus's Check-in. The browser's push, permission and Turnstile are stand-ins, and the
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
}

/**
 * The browser's side: the installed app (or a Safari tab), notification
 * permission answered with `permission`, a push manager that subscribes, and
 * Turnstile passing. Calls are recorded on `window.alertCalls`.
 */
async function browser(page: Page, { permission, installed }: Browser) {
  await page.addInitScript(
    ({ permission, installed }) => {
      const calls: string[] = [];
      Object.assign(window, { alertCalls: calls });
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
      Object.defineProperty(Notification, "requestPermission", {
        value: async () => {
          calls.push("permission");
          return permission;
        },
      });
      let subscription: object | null = null;
      const pushManager = {
        getSubscription: async () => subscription,
        subscribe: async ({ applicationServerKey }: { applicationServerKey: Uint8Array }) => {
          calls.push(`subscribe ${applicationServerKey.byteLength}`);
          const json = { endpoint: "https://web.push.apple.com/device", keys: { p256dh: "p".repeat(87), auth: "a".repeat(22) } };
          subscription = { ...json, toJSON: () => json };
          return subscription;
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
    { permission, installed },
  );
}

interface Server {
  requests: Request[];
  signups: number;
}

/** Supabase Auth and the Alert routes, answering as they would. */
async function server(
  page: Page,
  {
    signup = 200,
    scheduleAnswer = true,
    scheduleStatus = 200,
    failedSchedules = Infinity,
    failedCancels = 0,
    heldId = undefined as string | undefined,
    firstCheckIn = undefined as Promise<number> | undefined,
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
  await page.route("**/api/alerts/**", async (route) => {
    seen.requests.push(route.request());
    const path = new URL(route.request().url()).pathname;
    // The request reached the server, but its answer was lost on the way back.
    if (path.endsWith("break-end") && !scheduleAnswer) return route.abort("failed");
    // The first `failedSchedules` answer `scheduleStatus`; the rest work.
    if (path.endsWith("break-end") && scheduleStatus !== 200 && schedules++ < failedSchedules) {
      return route.fulfill({ status: scheduleStatus, json: {} });
    }
    // The first Check-in schedule is answered, with this status, only once `firstCheckIn` settles.
    if (path.endsWith("check-in") && firstCheckIn && checkIns++ === 0) {
      const status = await firstCheckIn;
      if (status !== 200) return route.fulfill({ status, json: {} });
    }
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

/** The Mac's login-item step, already offered: it follows the first-run offer otherwise. */
async function loginItemOffered(page: Page) {
  await page.addInitScript(() => localStorage.setItem("flowtime.loginItemOffered", "1"));
}

/** Turns Alerts on from the first-run offer. */
async function turnOn(page: Page) {
  await expect(firstRun(page)).toBeVisible();
  await firstRun(page).getByRole("button", { name: "Turn on alerts" }).click();
  await expect(firstRun(page)).toBeHidden();
  // Start Focus sits where Turn on alerts was: it waits out the tap guard.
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
  const seen = await server(page);
  await openAt(page);
  await turnOn(page);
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
