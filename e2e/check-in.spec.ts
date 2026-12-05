import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
// 13:00 in London: the Check-in is at 15:00 and answerable until 15:30.
const T0 = new Date("2026-12-05T13:00:00.000Z");
/** Longer than the 450 ms tap guard. */
const GUARD = 500;

const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

test.use({ timezoneId: "Europe/London" });

const primary = (page: Page) => page.locator(".timer-primary");
const onScreen = (page: Page) => page.locator(".timer-stage");
const checkIn = (page: Page) => page.getByRole("dialog", { name: "Still focusing?" });
const whenStopped = (page: Page) => page.getByRole("dialog", { name: "When did you stop?" });
const correction = (page: Page) => page.getByRole("dialog", { name: /^Focus ran / });
const todayTotal = (page: Page) => onScreen(page).getByText(/ of Focus today$|^No Focus yet today$/);

async function openAt(page: Page, time: Date | number) {
  await page.clock.install({ time: new Date(time).getTime() - HOUR });
  await page.clock.pauseAt(time);
  await page.goto("/");
  await expect(primary(page)).toBeVisible();
}

/** Starts a Focus at T0 and lets it run `ms` with the app open. */
async function focusFor(page: Page, ms: number) {
  await openAt(page, T0);
  await primary(page).click();
  await page.clock.runFor(ms);
}

/** Taps a control in a sheet, then waits out the tap guard. */
async function choose(page: Page, name: string) {
  await page.getByRole("button", { name, exact: true }).click();
  await page.clock.runFor(GUARD);
}

/**
 * Tries Escape twice, a tap on the scrim, and a touch pull down on the
 * sheet's top: the touch pointers the Break length sheet closes on.
 */
async function tryToDismiss(page: Page, sheet: ReturnType<Page["getByRole"]>) {
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.mouse.click(10, 10); // the scrim, above the sheet
  for (const top of [sheet, sheet.getByRole("heading")]) {
    await top.evaluate((element) => {
      const at = (type: string, y: number) =>
        element.dispatchEvent(
          new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: "touch", clientY: y }),
        );
      at("pointerdown", 600);
      at("pointermove", 750);
      at("pointermove", 900);
      at("pointerup", 900);
    });
  }
  await page.clock.runFor(SECOND);
}

/** Starts a Focus at T0, closes the app, and opens it again `after` later. */
async function returnAfter(page: Page, after: number) {
  await openAt(page, T0);
  await primary(page).click();
  await page.clock.runFor(GUARD);
  await page.clock.pauseAt(T0.getTime() + after);
  await page.reload();
  await expect(primary(page)).toBeVisible();
  await page.clock.runFor(GUARD);
}

test("names the Check-in time in the no-alert line, and asks at it", async ({ page }) => {
  await focusFor(page, 2 * HOUR - MINUTE);
  await expect(onScreen(page).getByText("No alert on this device · Check-in at 15:00")).toBeVisible();
  await expect(checkIn(page)).toBeHidden();

  await page.clock.runFor(MINUTE);
  await expect(checkIn(page)).toBeVisible();
  await expect(checkIn(page).getByText("This Focus started at 13:00.")).toBeVisible();
  await page.clock.runFor(GUARD);
  await choose(page, "Yes, keep going");
  await expect(checkIn(page)).toBeHidden();
  await expect(onScreen(page).getByText("No alert on this device · Check-in at 15:00")).toBeVisible();
  await expect(primary(page)).toHaveText("Take a break");
});

test("can't be dismissed by Escape, a scrim tap or a pull down, and has no grab handle", async ({ page }) => {
  await focusFor(page, 2 * HOUR + GUARD);
  const sheet = checkIn(page);
  await expect(sheet).toBeVisible();
  await expect(sheet.locator(".sheet-pull")).toHaveCount(0);
  await expect(sheet.locator(".bg-line")).toHaveCount(0);
  await tryToDismiss(page, sheet);
  await expect(sheet).toBeVisible();

  await choose(page, "I stopped at…");
  await tryToDismiss(page, whenStopped(page));
  await expect(whenStopped(page)).toBeVisible();
});

test("“I stopped at…” steps in 5 minutes from the Check-in time, then offers the Break", async ({ page }) => {
  await focusFor(page, 2 * HOUR + 12 * MINUTE);
  await choose(page, "I stopped at…");
  const sheet = whenStopped(page);
  await expect(sheet.getByText("15:00")).toBeVisible();
  await expect(sheet.getByText("Ended at · 2 h 00 min")).toBeVisible();
  await choose(page, "5 minutes earlier");
  await choose(page, "5 minutes earlier");
  await expect(sheet.getByText("14:50")).toBeVisible();
  await expect(sheet.getByText("Ended at · 1 h 50 min")).toBeVisible();
  for (let i = 0; i < 5; i++) await choose(page, "5 minutes later");
  await expect(sheet.getByText("15:12")).toBeVisible(); // no later than now
  await choose(page, "5 minutes earlier");
  await choose(page, "5 minutes earlier");
  await choose(page, "5 minutes earlier");

  await choose(page, "Save");
  await expect(sheet).toBeHidden();
  await expect(onScreen(page).getByText("1 h 57 min of Focus")).toBeVisible();
  await expect(onScreen(page).getByText("24 min", { exact: true })).toBeVisible();
  await expect(primary(page)).toHaveText("Start break");
});

test("shows the running timer with the Check-in on a return within its window", async ({ page }) => {
  await returnAfter(page, 2 * HOUR + 29 * MINUTE);
  await expect(checkIn(page)).toBeVisible();
  await expect(page.locator('[role="timer"]')).toHaveText(/^2:29:0\d$/);
});

test("turns the Check-in into the Correction when its window runs out on screen", async ({ page }) => {
  await focusFor(page, 2 * HOUR + 29 * MINUTE);
  await expect(checkIn(page)).toBeVisible();
  await page.clock.runFor(MINUTE);
  await expect(checkIn(page)).toBeHidden();
  await expect(correction(page)).toBeVisible();
});

test.describe("a Forgotten Focus", () => {
  test("is kept all: the Session ends and the start screen shows", async ({ page }) => {
    await returnAfter(page, 5 * HOUR + 32 * MINUTE);
    const sheet = page.getByRole("dialog", { name: "Focus ran 5 h 32 min" });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByText("Started at 13:00. Did you stop earlier?")).toBeVisible();
    await sheet.getByRole("radio", { name: "Keep" }).check();
    await choose(page, "Save");
    await expect(sheet).toBeHidden();
    await expect(todayTotal(page)).toHaveText("5 h 32 min of Focus today");
    await expect(primary(page)).toHaveText("Start Focus");
  });

  test("is trimmed to a chosen end, with the trimmed length shown", async ({ page }) => {
    await returnAfter(page, 5 * HOUR + 32 * MINUTE);
    const sheet = correction(page);
    await expect(sheet.getByRole("radio", { name: "Trim" })).toBeChecked();
    await expect(sheet.getByText("15:00")).toBeVisible();
    await expect(sheet.getByText("2 h 00 min")).toBeVisible();
    await choose(page, "5 minutes earlier");
    await choose(page, "5 minutes earlier");
    await choose(page, "5 minutes earlier");
    await expect(sheet.getByText("14:45")).toBeVisible();
    await expect(sheet.getByText("1 h 45 min")).toBeVisible();
    await choose(page, "Save");
    await expect(sheet).toBeHidden();
    await expect(todayTotal(page)).toHaveText("1 h 45 min of Focus today");
  });

  test("is discarded, and counts for nothing", async ({ page }) => {
    await returnAfter(page, 5 * HOUR + 32 * MINUTE);
    const sheet = correction(page);
    await sheet.getByRole("radio", { name: "Discard" }).check();
    await expect(sheet.getByRole("button", { name: "5 minutes earlier" })).toHaveCount(0);
    await choose(page, "Save");
    await expect(sheet).toBeHidden();
    await expect(todayTotal(page)).toHaveText("No Focus yet today");
  });

  test("has no grab handle, can't be dismissed, and comes back after a reload", async ({ page }) => {
    await returnAfter(page, 3 * HOUR);
    await expect(correction(page).locator(".sheet-pull")).toHaveCount(0);
    await expect(correction(page).locator(".bg-line")).toHaveCount(0);
    await tryToDismiss(page, correction(page));
    await expect(correction(page)).toBeVisible();
    await page.reload();
    await expect(correction(page)).toBeVisible();
  });
});

for (const scheme of ["light", "dark"] as const) {
  /** Checked on a settled frame, with the clock running for axe's own timers. */
  async function axe(page: Page, state: string) {
    await page.clock.resume();
    await page.waitForFunction(() => document.getAnimations().length === 0);
    const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
    expect(results.violations, state).toEqual([]);
  }

  test(`has no axe violations on the Check-in and “When did you stop?”, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await returnAfter(page, 2 * HOUR + 5 * MINUTE);
    await expect(checkIn(page)).toBeVisible();
    await axe(page, "Check-in");
    await page.getByRole("button", { name: "I stopped at…" }).click();
    await expect(whenStopped(page)).toBeVisible();
    await axe(page, "When did you stop?");
  });

  test(`has no axe violations on the Correction, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await returnAfter(page, 6 * HOUR);
    await expect(correction(page)).toBeVisible();
    await axe(page, "Correction");
  });
}
