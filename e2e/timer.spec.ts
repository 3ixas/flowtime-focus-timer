import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
// 13:00 in London.
const T0 = new Date("2026-12-05T13:00:00.000Z");
/** Longer than the 450 ms tap guard. */
const GUARD = 500;

const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

test.use({ timezoneId: "Europe/London" });

const primary = (page: Page) => page.locator(".timer-primary");
const quiet = (page: Page) => page.locator(".timer-quiet");
const liveNumber = (page: Page) => page.getByRole("timer");
/** What the screen shows, leaving out the screen-reader announcement. */
const onScreen = (page: Page) => page.locator(".timer-stage");

/** Opens the app on a paused fake clock, so taps and time move only when told. */
async function openAt(page: Page, time: Date | number) {
  // Installed earlier than `time`: the clock runs between the two calls, and
  // pausing needs a time still ahead of it.
  await page.clock.install({ time: new Date(time).getTime() - HOUR });
  await page.clock.pauseAt(time);
  await page.goto("/");
  await expect(primary(page)).toBeVisible();
}

async function tap(page: Page, label: string, slot: "primary" | "quiet" = "primary") {
  const button = slot === "primary" ? primary(page) : quiet(page);
  await expect(button).toHaveText(label);
  await button.click();
  // Waits out the tap guard and the cross-fade on the fake clock.
  await page.clock.runFor(GUARD);
}

/** Records the chime instead of playing it: a stand-in for Web Audio. */
async function recordChime(page: Page) {
  await page.addInitScript(() => {
    const log: string[] = [];
    Object.assign(window, { chimeLog: log });
    const param = { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} };
    const node = () => ({ connect: (next: unknown) => next });
    class FakeAudioContext {
      sampleRate = 44100;
      currentTime = 0;
      destination = {};
      resume() {
        log.push("resume");
        return Promise.resolve();
      }
      createBuffer() {
        return {};
      }
      createBufferSource() {
        return { ...node(), buffer: null, start: () => log.push("unlock") };
      }
      createGain() {
        return { ...node(), gain: { ...param } };
      }
      createOscillator() {
        return { ...node(), type: "", frequency: { ...param }, start: () => log.push("tone"), stop() {} };
      }
    }
    Object.assign(window, { AudioContext: FakeAudioContext });
  });
}

const chimeLog = (page: Page) =>
  page.evaluate(() => (window as unknown as { chimeLog: string[] }).chimeLog);

test("runs the core loop: Focus, Break offer, Break, Break ended, End session", async ({ page }) => {
  await openAt(page, T0);
  await expect(quiet(page)).toBeHidden();

  await tap(page, "Start Focus");
  await expect(onScreen(page).getByText("Focus", { exact: true })).toBeVisible();
  await expect(onScreen(page).getByText("No alert on this device · Check-in at 15:00")).toBeVisible();
  await page.clock.runFor(47 * MINUTE + 12 * SECOND - GUARD);
  await expect(liveNumber(page)).toHaveText("47:12");

  await tap(page, "Take a break");
  await expect(onScreen(page).getByText("47 min of Focus")).toBeVisible();
  await expect(onScreen(page).getByText("10 min", { exact: true })).toBeVisible();
  await expect(onScreen(page).getByText("Break until 13:57")).toBeVisible();
  await expect(quiet(page)).toHaveText("End session");

  await tap(page, "Start break");
  await expect(onScreen(page).getByText("Break", { exact: true })).toBeVisible();
  await expect(liveNumber(page)).toHaveText("10:00");
  await expect(onScreen(page).getByText("No alert on this device · Break ends 13:57")).toBeVisible();
  await expect(quiet(page)).toBeHidden();
  await page.clock.runFor(4 * MINUTE);
  await expect(liveNumber(page)).toHaveText("6:00");

  await page.clock.runFor(6 * MINUTE);
  await expect(onScreen(page).getByText("Break ended at 13:57")).toBeVisible();
  await expect(onScreen(page).getByText("47 min of Focus before it")).toBeVisible();
  await expect(primary(page)).toHaveText("Start Focus");

  await tap(page, "End session", "quiet");
  await expect(primary(page)).toHaveText("Start Focus");
  await expect(quiet(page)).toBeHidden();
  await expect(liveNumber(page)).toHaveCount(0);
});

test("Back to Focus ends the Break early and starts a new Focus", async ({ page }) => {
  await openAt(page, T0);
  await tap(page, "Start Focus");
  await page.clock.runFor(30 * MINUTE);
  await tap(page, "Take a break");
  await tap(page, "Start break");
  await page.clock.runFor(2 * MINUTE);
  await tap(page, "Back to Focus");
  await expect(onScreen(page).getByText("No alert on this device · Check-in at 15:32")).toBeVisible();
  await expect(liveNumber(page)).toHaveText("0:00");
});

test("ignores the second of two taps 80 ms apart on Take a break", async ({ page }) => {
  await openAt(page, T0);
  await tap(page, "Start Focus");
  await page.clock.runFor(20 * MINUTE);
  await primary(page).click();
  await page.clock.runFor(80);
  await primary(page).click();
  await page.clock.runFor(GUARD);
  await expect(onScreen(page).getByText("Break until", { exact: false })).toBeVisible();
  await expect(primary(page)).toHaveText("Start break");
});

test("keeps the action slot still and the quiet slot's space in every state", async ({ page }) => {
  await openAt(page, T0);
  const boxes = async () =>
    page.evaluate(() =>
      [".timer-primary", ".timer-quiet"].map((selector) => {
        const { x, y, width, height } = document.querySelector(selector)!.getBoundingClientRect();
        return { x, y, width, height };
      }),
    );
  const seen = [await boxes()];
  await tap(page, "Start Focus");
  seen.push(await boxes());
  await page.clock.runFor(5 * MINUTE - GUARD); // a 1 min Break
  await tap(page, "Take a break");
  seen.push(await boxes());
  await tap(page, "Start break");
  seen.push(await boxes());
  await page.clock.runFor(MINUTE);
  await expect(primary(page)).toHaveText("Start Focus");
  seen.push(await boxes());
  for (const state of seen) expect(state).toEqual(seen[0]);
  expect(seen[0][0].height).toBe(56);
  expect(seen[0][1].height).toBe(46);
});

test("sets the live number in Newsreader and everything else in Figtree", async ({ page }) => {
  await openAt(page, T0);
  await tap(page, "Start Focus");
  await expect(liveNumber(page)).toHaveCSS("font-family", /Newsreader/);
  // 150 px in the desktop layout (DESIGN.md, Mac), from 640 px wide.
  const size = page.viewportSize()!.width >= 640 ? "150px" : "108px";
  await expect(liveNumber(page)).toHaveCSS("font-size", size);
  await page.clock.runFor(5 * MINUTE - GUARD); // a 1 min Break
  await tap(page, "Take a break");
  await expect(onScreen(page).getByText("1 min", { exact: true })).toHaveCSS("font-family", /Figtree/);
  await tap(page, "Start break");
  await expect(liveNumber(page)).toHaveCSS("font-family", /Newsreader/);
  await page.clock.runFor(MINUTE);
  await expect(onScreen(page).getByText("Break ended at 13:06")).toHaveCSS("font-family", /Figtree/);
});

test.describe("at 375 px wide", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("fits a Focus over an hour, h:mm:ss, without clipping", async ({ page }) => {
    await openAt(page, T0);
    await tap(page, "Start Focus");
    // Past the Check-in, which appears on a tick at 2 h, and its tap guard.
    await page.clock.runFor(2 * HOUR + GUARD);
    const checkIn = page.getByRole("dialog", { name: "Still focusing?" });
    await checkIn.getByRole("button", { name: "Yes, keep going" }).click();
    await expect(checkIn).toBeHidden();
    await page.clock.runFor(7 * HOUR + 59 * MINUTE + 58 * SECOND - 2 * GUARD);
    await expect(liveNumber(page)).toHaveText("9:59:58");
    await expect(liveNumber(page)).toHaveCSS("font-size", "82px");
    const box = (await liveNumber(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(24);
    expect(box.x + box.width).toBeLessThanOrEqual(375 - 24);
  });
});

test("switches to Break ended in place and plays the chime unlocked by Start break", async ({ page }) => {
  await recordChime(page);
  await openAt(page, T0);
  // From the keyboard, so no pointer tap unlocks audio before Start break does.
  const press = async (label: string) => {
    await expect(primary(page)).toHaveText(label);
    await primary(page).press("Enter");
    await page.clock.runFor(GUARD);
  };
  await primary(page).focus();
  await press("Start Focus");
  await page.clock.runFor(10 * MINUTE - GUARD);
  await press("Take a break");
  expect(await chimeLog(page)).toEqual([]);
  await press("Start break"); // a 2 min Break
  expect(await chimeLog(page)).toContain("unlock");
  expect(await chimeLog(page)).not.toContain("tone");

  await page.clock.runFor(2 * MINUTE);
  await expect(onScreen(page).getByText("Break ended at 13:12")).toBeVisible();
  await expect.poll(() => chimeLog(page)).toEqual(expect.arrayContaining(["tone"]));
  expect((await chimeLog(page)).filter((entry) => entry === "tone")).toHaveLength(2); // two tones, once
});

test("cross-fades in place, and Reduce Motion gives fades only", async ({ page }) => {
  await openAt(page, T0);
  const stage = page.locator(".timer-stage").last();

  await primary(page).click(); // the fake clock is paused, so the fade-out holds
  await expect(stage).toHaveAttribute("data-stage", "out");
  await expect(stage).toHaveCSS("opacity", "0");
  await expect(stage).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, -8)");
  await page.clock.runFor(GUARD);
  await expect(stage).toHaveAttribute("data-stage", "in");
  await expect(stage).toHaveCSS("transform", "none");

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.runFor(5 * MINUTE);
  await primary(page).click();
  await expect(stage).toHaveAttribute("data-stage", "out");
  await expect(stage).toHaveCSS("opacity", "0");
  await expect(stage).toHaveCSS("transform", "none");
});

test("opens on the current state after a reload in every state", async ({ page }) => {
  await openAt(page, T0);
  await tap(page, "Start Focus");
  await page.clock.runFor(30 * MINUTE - GUARD); // a 6 min Break
  await page.reload();
  await expect(liveNumber(page)).toHaveText("30:00");

  await tap(page, "Take a break");
  await page.reload();
  await expect(onScreen(page).getByText("30 min of Focus")).toBeVisible();
  await expect(primary(page)).toHaveText("Start break");

  await tap(page, "Start break");
  await page.clock.runFor(2 * MINUTE);
  await page.reload();
  await expect(liveNumber(page)).toHaveText(/^(4:00|3:5\d)$/);
  await expect(primary(page)).toHaveText("Back to Focus");

  await page.clock.runFor(10 * MINUTE);
  await page.reload();
  await expect(onScreen(page).getByText(/^Break ended at 13:3\d$/)).toBeVisible();
  await expect(primary(page)).toHaveText("Start Focus");
});

test("reopens with the clock advanced hours and shows the right time, as a Forgotten Focus", async ({
  playwright,
  browserName,
}, testInfo) => {
  // A persistent profile, so closing quits the browser and reopening starts it
  // again with the local store still on disk.
  const profile = testInfo.outputPath("profile");
  const { baseURL, viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } =
    testInfo.project.use;
  const launch = () =>
    playwright[browserName].launchPersistentContext(profile, {
      baseURL,
      viewport,
      userAgent,
      deviceScaleFactor,
      isMobile,
      hasTouch,
      timezoneId: "Europe/London",
    });

  const first = await launch();
  try {
    await first.clock.install({ time: T0 });
    const page = first.pages()[0] ?? (await first.newPage());
    await page.goto("/");
    await primary(page).click();
    await expect(onScreen(page).getByText("No alert on this device · Check-in at 15:00")).toBeVisible();
    // The Session is in the local store before the browser quits.
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            new Promise<number>((resolve) => {
              const request = indexedDB.open("flowtime");
              request.onsuccess = () => {
                const count = request.result.transaction("sessions").objectStore("sessions").count();
                count.onsuccess = () => resolve(count.result);
              };
            }),
        ),
      )
      .toBe(1);
  } finally {
    await first.close();
  }

  const second = await launch();
  try {
    await second.clock.install({ time: T0.getTime() + 3 * HOUR + 25 * MINUTE });
    const page = second.pages()[0] ?? (await second.newPage());
    await page.goto("/");
    // Past its Check-in window: a Forgotten Focus, with the time it ran.
    await expect(page.getByRole("dialog", { name: "Focus ran 3 h 25 min" })).toBeVisible();
    await expect(page.getByRole("timer")).toHaveText(/^3:25:0\d$/);
  } finally {
    await second.close();
  }
});

for (const scheme of ["light", "dark"] as const) {
  test(`has no axe violations in any timer state, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await openAt(page, T0);
    const check = async (state: string) => {
      // axe schedules its own work on timers, so let the clock run.
      await page.clock.resume();
      // Checked once the cross-fade has settled, not on a half-faded frame.
      await expect(page.locator(".timer-stage").last()).toHaveAttribute("data-stage", "in");
      await page.waitForFunction(() => document.getAnimations().length === 0);
      const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
      expect(results.violations, state).toEqual([]);
    };
    await check("start");
    await tap(page, "Start Focus");
    await page.clock.runFor(1 * HOUR + 5 * MINUTE);
    await check("focus");
    await tap(page, "Take a break");
    await check("break offer");
    await tap(page, "Start break");
    await check("break");
    await page.clock.runFor(15 * MINUTE);
    await expect(primary(page)).toHaveText("Start Focus");
    await page.clock.runFor(GUARD);
    await check("break ended");
  });
}

for (const scheme of ["light", "dark"] as const) {
  test(`says so when saved Sessions can't be opened, and offers no action, ${scheme}`, async ({ page }) => {
    // A newer version of the database (a rolled-back release) can't be opened.
    await page.addInitScript(() => {
      Object.defineProperty(window, "indexedDB", {
        get: () => ({
          open() {
            throw new DOMException("The requested version is less than the existing version", "VersionError");
          },
        }),
      });
    });
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto("/");
    await expect(onScreen(page).getByRole("alert")).toHaveText("Couldn’t open your saved Sessions. Trying again.");
    await expect(primary(page)).toHaveCount(0);
    await expect(quiet(page)).toBeHidden();
    await page.waitForFunction(() => document.getAnimations().length === 0);
    const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
    expect(results.violations).toEqual([]);
  });
}

for (const scheme of ["light", "dark"] as const) {
  test(`says when a change hasn't saved, then saves it, ${scheme}`, async ({ page }) => {
    // Writes fail (a full disk, say) until the test lets them through.
    await page.addInitScript(() => {
      Object.assign(window, { failWrites: true });
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
        if ((window as unknown as { failWrites: boolean }).failWrites) {
          throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
        }
        return put.apply(this, args);
      };
    });
    await page.emulateMedia({ colorScheme: scheme });
    await openAt(page, T0);
    await tap(page, "Start Focus");
    const status = page.getByRole("status");
    await expect(status).toHaveText("Couldn’t save. Trying again.");
    await page.clock.resume();
    await expect(page.locator(".timer-stage").last()).toHaveAttribute("data-stage", "in");
    await page.waitForFunction(() => document.getAnimations().length === 0);
    const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
    expect(results.violations).toEqual([]);

    await page.evaluate(() => Object.assign(window, { failWrites: false }));
    await expect(status).toHaveText("");
    await page.reload();
    await expect(primary(page)).toHaveText("Take a break");
  });
}

test.describe("before the service worker has the sheets", () => {
  // Otherwise the service worker answers the retry, out of the test's reach.
  test.use({ serviceWorkers: "block" });

  test("waits for its sheets before any tap, and loads them again after a failed load", async ({ page }) => {
    let failed = 0;
    await page.route("**/_next/static/chunks/*.js", async (route) => {
      const response = await route.fetch();
      const body = await response.text();
      // The sheets' chunk, twice (the chunk loader retries once itself): as if
      // the network dropped just then.
      if (failed < 2 && body.includes("Did you stop earlier?")) {
        failed += 1;
        return route.abort();
      }
      return route.fulfill({ response, body });
    });
    await page.goto("/");
    const alert = page.getByRole("alert").filter({ hasText: "Couldn’t load the timer. Trying again." });
    await expect(alert).toBeVisible();
    await expect(page.locator(".timer-primary")).toHaveCount(0);
    await expect(page.locator(".timer-primary")).toHaveText("Start Focus", { timeout: 10_000 });
    await expect(alert).toHaveCount(0);
    expect(failed).toBe(2);
  });
});
