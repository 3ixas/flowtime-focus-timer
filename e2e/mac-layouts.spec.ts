import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

// The Mac layouts by window size (DESIGN.md, Mac): glance when the content is
// at most 320 px tall, phone layout under 640 px wide, desktop otherwise.

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
// 13:00 in London.
const T0 = new Date("2026-12-05T13:00:00.000Z");
/** Longer than the 450 ms tap guard. */
const GUARD = 500;

const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

test.use({ timezoneId: "Europe/London" });
test.skip(({ isMobile }) => isMobile, "Window sizes are a Mac concern");

const primary = (page: Page) => page.locator(".timer-primary");
const quiet = (page: Page) => page.locator(".timer-quiet");
const live = (page: Page) => page.getByRole("timer");
const timerTab = (page: Page) => page.locator(".timer-tab");
const history = (page: Page) => page.getByRole("dialog", { name: "History" });
/** Text on screen: each layout keeps the others' copies hidden, and announcements are for screen readers. */
const seen = (page: Page, text: string | RegExp) =>
  page.getByText(text, { exact: true }).filter({ visible: true }).and(page.locator(":not(.sr-only)"));

async function openAt(page: Page, size: { width: number; height: number }, time: Date | number = T0) {
  await page.setViewportSize(size);
  await page.clock.install({ time: new Date(time).getTime() - HOUR });
  await page.clock.pauseAt(time);
  await page.goto("/");
  await expect(primary(page)).toBeVisible();
}

/** Lets the in-place cross-fade settle: it runs on real time. */
async function settle(page: Page) {
  await page.clock.runFor(400);
  await page.waitForFunction(() => document.getAnimations().length === 0);
}

async function tap(page: Page, label: string, slot: "primary" | "quiet" = "primary") {
  const button = slot === "primary" ? primary(page) : quiet(page);
  await expect(button).toHaveText(label);
  await button.click();
  await page.clock.runFor(GUARD);
  await settle(page);
}

/**
 * Nothing on screen is cut off or covered: every visible piece of text and
 * every control lies inside the window, none overlaps another, and nothing
 * scrolls.
 */
async function expectUnclipped(page: Page, state: string) {
  const problems = await page.evaluate(() => {
    const found: string[] = [];
    const clipped = (element: Element | null): boolean =>
      element !== null &&
      (element.matches(".sr-only") || getComputedStyle(element).clipPath !== "none" || clipped(element.parentElement));
    const name = (element: Element) =>
      `${element.tagName.toLowerCase()} "${(element.textContent ?? "").trim().slice(0, 30)}"`;
    // A modal sheet covers the timer: only what is on it counts.
    const root = document.querySelector("dialog[open]") ?? document.body;
    const shown = [...root.querySelectorAll("*")].filter(
      (element) =>
        element.checkVisibility({ visibilityProperty: true }) &&
        // Text for screen readers only is clipped on purpose.
        !clipped(element) &&
        element.getClientRects().length > 0 &&
        (element.matches("button, input, [role=timer]") ||
          (element.children.length === 0 && (element.textContent ?? "").trim() !== "")),
    );
    const rects = shown.map((element) => [element, element.getBoundingClientRect()] as const);
    for (const [element, rect] of rects) {
      if (rect.left < -0.5 || rect.top < -0.5 || rect.right > innerWidth + 0.5 || rect.bottom > innerHeight + 0.5) {
        found.push(`${name(element)} outside the window`);
      }
      if (element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).overflowX !== "visible") {
        found.push(`${name(element)} cut off`);
      }
    }
    for (const [a, ra] of rects) {
      for (const [b, rb] of rects) {
        if (a === b || a.contains(b) || b.contains(a)) continue;
        const overlap = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left) > 0.5 &&
          Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top) > 0.5;
        if (overlap && a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) {
          found.push(`${name(a)} overlaps ${name(b)}`);
        }
      }
    }
    const scroller = document.scrollingElement!;
    if (scroller.scrollHeight > innerHeight || scroller.scrollWidth > innerWidth) found.push("the page scrolls");
    return found;
  });
  expect(problems, state).toEqual([]);
}

/** In a sheet taller than the glance, every control scrolls into view and nothing is cut off sideways. */
async function expectReachable(sheet: Locator) {
  expect(await sheet.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  for (const control of await sheet.locator("button, input").all()) {
    await control.scrollIntoViewIfNeeded();
    await expect(control).toBeInViewport({ ratio: 1 });
  }
}

async function expectNoAxeViolations(page: Page, state: string) {
  // axe schedules its own work on timers, so let the clock run.
  await page.clock.resume();
  const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  expect(results.violations, state).toEqual([]);
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + SECOND);
}

async function openHistory(page: Page) {
  await page.getByRole("button", { name: "History", exact: true }).click();
  // The sheet loads on first open; React's Suspense retries run on timers.
  await expect
    .poll(async () => {
      await page.clock.runFor(100);
      return history(page).isVisible();
    })
    .toBe(true);
  await settle(page);
}

/** Writes fail (a full disk, say), as in the timer spec. */
async function failWrites(page: Page) {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
      if (document.readyState === "complete") throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
      return put.apply(this, args);
    };
  });
}

const fontSize = (locator: Locator) => locator.evaluate((element) => getComputedStyle(element).fontSize);

for (const scheme of ["light", "dark"] as const) {
  test(`glance at 336 × 186 shows the phase, the time and one action in every state, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await openAt(page, { width: 336, height: 186 });
    await settle(page);
    // The primary action keeps one place and size in every state.
    const action = await primary(page).boundingBox();
    const check = async (state: string) => {
      expect(await primary(page).boundingBox(), state).toEqual(action);
      await expectUnclipped(page, state);
      await expectNoAxeViolations(page, state);
    };

    // Start: today's total and Start Focus; the Intention waits for a larger window.
    await expect(seen(page, "No Focus yet today")).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Intention (optional)" })).toBeHidden();
    await expect(page.getByRole("button", { name: "History", exact: true })).toBeHidden();
    await check("start");

    await tap(page, "Start Focus");
    await page.clock.runFor(47 * MINUTE);
    await expect(seen(page, "Focus")).toBeVisible();
    await expect(seen(page, "Since 13:00")).toBeVisible();
    await expect(live(page)).toHaveText("47:00");
    expect(await fontSize(live(page))).toBe("58px");
    await expect(primary(page)).toHaveText("Take a break");
    expect(await primary(page).evaluate((element) => element.getBoundingClientRect().height)).toBe(40);
    await check("focus");

    await page.clock.runFor(18 * MINUTE);
    await expect(live(page)).toHaveText(/^1:05:0\d$/);
    expect(await fontSize(live(page))).toBe("44px");
    await check("focus over an hour");

    await tap(page, "Take a break");
    await expect(seen(page, "1 h 05 min of Focus")).toBeVisible();
    await expect(seen(page, /^Break until 14:1\d$/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
    await expect(quiet(page)).toHaveText("End session");
    await check("break offer");
    await page.clock.runFor(6 * SECOND);
    await settle(page);
    await expect(page.getByRole("button", { name: "Undo" })).toBeHidden();
    await check("break offer once Undo has gone");

    await tap(page, "Start break");
    await page.clock.runFor(3 * MINUTE);
    await expect(seen(page, "Break")).toBeVisible();
    await expect(seen(page, /^Until 14:1\d$/)).toBeVisible();
    await expect(live(page)).toHaveText(/^1\d:\d\d$/);
    await expect(primary(page)).toHaveText("Back to Focus");
    await check("break");

    await page.clock.runFor(15 * MINUTE);
    await settle(page);
    await expect(seen(page, /^Break ended at 14:1\d$/)).toBeVisible();
    await expect(seen(page, "Break")).toBeVisible();
    await expect(quiet(page)).toHaveText("End session");
    await expect(primary(page)).toHaveText("Start Focus");
    // The quiet action sits left of the primary one.
    const [quietBox, primaryBox] = [await quiet(page).boundingBox(), await primary(page).boundingBox()];
    expect(quietBox!.x + quietBox!.width).toBeLessThanOrEqual(primaryBox!.x);
    await check("break ended");

    // The Check-in fills the glance with both answers side by side.
    await tap(page, "Start Focus");
    await page.clock.runFor(2 * HOUR + 5 * SECOND);
    const checkIn = page.getByRole("dialog", { name: "Still focusing?" });
    await expect(checkIn).toBeVisible();
    await settle(page);
    // The phase and the time stay on top.
    await expect(checkIn.getByText("Focus", { exact: true })).toBeVisible();
    await expect(checkIn.getByText(/^2:00:\d\d · since 1\d:\d\d$/)).toBeVisible();
    const [yes, stopped] = [
      await checkIn.getByRole("button", { name: "Yes, keep going" }).boundingBox(),
      await checkIn.getByRole("button", { name: "I stopped at…" }).boundingBox(),
    ];
    expect(yes!.y).toBe(stopped!.y);
    expect(await checkIn.evaluate((element) => element.scrollHeight <= element.clientHeight)).toBe(true);
    await expectUnclipped(page, "Check-in");
    await expectNoAxeViolations(page, "Check-in");

    // Kept going past ten hours, the number still fits beside the action.
    await checkIn.getByRole("button", { name: "Yes, keep going" }).click();
    await page.clock.runFor(8 * HOUR);
    await settle(page);
    await expect(live(page)).toHaveText(/^10:00:\d\d$/);
    await check("focus past ten hours");
    await page.clock.fastForward(90 * HOUR);
    await settle(page);
    await expect(live(page)).toHaveText(/^100:00:\d\d$/);
    await check("focus past a hundred hours");

    // A new Focus, to its Check-in again.
    await tap(page, "Take a break");
    await tap(page, "Start break");
    await tap(page, "Back to Focus");
    await page.clock.runFor(2 * HOUR + 5 * SECOND);
    await expect(checkIn).toBeVisible();
    await settle(page);
    await checkIn.getByRole("button", { name: "I stopped at…" }).click();
    await page.clock.runFor(GUARD);
    const when = page.getByRole("dialog", { name: "When did you stop?" });
    await expectReachable(when);
    await expectNoAxeViolations(page, "When did you stop?");
  });
}

for (const scheme of ["light", "dark"] as const) {
  test(`glance keeps the Forgotten Focus Correction within reach, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await openAt(page, { width: 336, height: 186 });
    await tap(page, "Start Focus");
    await page.clock.pauseAt(T0.getTime() + 3 * HOUR + 25 * MINUTE);
    await page.reload();
    const correction = page.getByRole("dialog", { name: "Focus ran 3 h 25 min" });
    await expect(correction).toBeVisible();
    await expectReachable(correction);
    await expectNoAxeViolations(page, "Correction");
  });

  test(`glance offers Discard after a Focus under a minute, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await openAt(page, { width: 336, height: 186 });
    await settle(page);
    const action = await primary(page).boundingBox();
    await tap(page, "Start Focus");
    await page.clock.runFor(30 * SECOND);
    await tap(page, "Take a break");
    await expect(quiet(page)).toHaveText("Discard");
    expect(await primary(page).boundingBox()).toEqual(action);
    await expectUnclipped(page, "Break offer with Discard");
    await expectNoAxeViolations(page, "Break offer with Discard");
  });

  test(`glance keeps the phase and the time when a change hasn't saved, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await failWrites(page);
    await openAt(page, { width: 336, height: 186 });
    await tap(page, "Start Focus");
    await expect(page.getByRole("status")).toHaveText("Couldn’t save. Trying again.");
    await expect(seen(page, "Focus")).toBeVisible();
    await expect(seen(page, "Since 13:00")).toBeVisible();
    await expectUnclipped(page, "save problem");
    await expectNoAxeViolations(page, "save problem");
  });

  test(`glance says so when saved Sessions can't be opened, ${scheme}`, async ({ page }) => {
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
    await page.setViewportSize({ width: 336, height: 186 });
    await page.goto("/");
    await expect(page.getByRole("alert").filter({ hasText: "Couldn’t open" })).toHaveText(
      "Couldn’t open your saved Sessions. Trying again.",
    );
    await page.waitForFunction(() => document.getAnimations().length === 0);
    await expectUnclipped(page, "saved Sessions can't be opened");
    const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
    expect(results.violations).toEqual([]);
  });
}

test("switches to the glance at 320 px tall and back at 321, at any width", async ({ page }) => {
  await openAt(page, { width: 800, height: 320 });
  await tap(page, "Start Focus");
  await expect(seen(page, "Since 13:00")).toBeVisible();
  await expect(timerTab(page)).toBeHidden();
  await expectUnclipped(page, "800 × 320");

  await page.setViewportSize({ width: 800, height: 321 });
  await expect(seen(page, "Since 13:00")).toBeHidden();
  await expect(timerTab(page)).toBeVisible();
  // A desktop window too short for the whole timer scrolls rather than overlaps.
  await primary(page).scrollIntoViewIfNeeded();
  await expect(primary(page)).toBeInViewport({ ratio: 1 });
  await expect(live(page)).toBeVisible();
});

test("uses the phone layout under 640 px wide and the desktop layout from 640", async ({ page }) => {
  await openAt(page, { width: 639, height: 700 });
  await tap(page, "Start Focus");
  const historyButton = page.getByRole("button", { name: "History", exact: true });
  await expect(timerTab(page)).toBeHidden();
  await expect(historyButton.locator("svg")).toBeVisible();
  expect(await fontSize(live(page))).toBe("108px");
  // The button stays at the bottom of the window.
  expect((await primary(page).boundingBox())!.y).toBeGreaterThan(560);

  await page.setViewportSize({ width: 640, height: 700 });
  await expect(timerTab(page)).toHaveText("Timer");
  await expect(timerTab(page)).toHaveAttribute("aria-current", "page");
  await expect(historyButton.locator("svg")).toBeHidden();
  expect(await fontSize(live(page))).toBe("150px");
  await expectUnclipped(page, "desktop at 640 × 700");
});

test("opens History as a sheet in one column under 640 px wide, and as a tab in two columns from 640", async ({ page }) => {
  await openAt(page, { width: 639, height: 700 });
  const add = () => history(page).getByRole("button", { name: "Add a Session" });
  const year = () => history(page).getByRole("slider", { name: "Focus by day" });
  await openHistory(page);
  await expect(history(page).getByRole("button", { name: "Close History" })).toBeVisible();
  await expect(history(page).locator(".history-tabs")).toBeHidden();
  expect((await add().boundingBox())!.y).toBeGreaterThan((await year().boundingBox())!.y);
  await history(page).getByRole("button", { name: "Close History" }).click();
  await page.clock.runFor(GUARD);
  await expect(history(page)).toBeHidden();

  await page.setViewportSize({ width: 640, height: 700 });
  await openHistory(page);
  await expect(history(page).getByRole("button", { name: "Close History" })).toBeHidden();
  await expect(history(page).getByRole("button", { name: "Timer", exact: true })).toBeVisible();
  const [addBox, yearBox] = [(await add().boundingBox())!, (await year().boundingBox())!];
  expect(addBox.x).toBeGreaterThan(yearBox.x + yearBox.width);
  expect(addBox.y).toBeLessThan(yearBox.y);
  await expectUnclipped(page, "History at 640 × 700");
});

test("desktop centres the timer at 150 px with the button directly below it, in every state", async ({ page }) => {
  await openAt(page, { width: 1060, height: 640 });
  const box = async () => (await primary(page).boundingBox())!;
  const start = await box();
  // Centred across the window, 300 px wide.
  expect(start.width).toBe(300);
  expect(Math.abs(start.x + start.width / 2 - 530)).toBeLessThan(1);

  await tap(page, "Start Focus");
  await page.clock.runFor(47 * MINUTE);
  const number = (await live(page).boundingBox())!;
  expect(Math.abs(number.x + number.width / 2 - 530)).toBeLessThan(1);
  expect((await box()).y).toBeGreaterThan(number.y + number.height);
  expect((await box()).y - (number.y + number.height)).toBeLessThan(120);
  // The button never moves between states.
  expect(await box()).toEqual(start);
  await tap(page, "Take a break");
  expect(await box()).toEqual(start);
  await tap(page, "Start break");
  expect(await box()).toEqual(start);
  await page.clock.runFor(15 * MINUTE);
  await settle(page);
  await expect(primary(page)).toHaveText("Start Focus");
  expect(await box()).toEqual(start);
});

for (const scheme of ["light", "dark"] as const) {
  test(`desktop has Timer and History tabs and History in two columns, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await openAt(page, { width: 1060, height: 640 });
    await tap(page, "Start Focus");
    await page.clock.runFor(47 * MINUTE);
    await tap(page, "Take a break");
    await expectNoAxeViolations(page, "desktop timer");

    const tabs = await page.locator(".timer-top").evaluate((top) =>
      [...top.querySelectorAll(".timer-tab, .timer-history")].map((tab) => tab.getBoundingClientRect().x),
    );
    await page.getByRole("button", { name: "History", exact: true }).click();
    await expect
      .poll(async () => {
        await page.clock.runFor(100);
        return history(page).isVisible();
      })
      .toBe(true);
    await settle(page);

    // The tabs stay where they were, History now the current one.
    const timer = history(page).getByRole("button", { name: "Timer", exact: true });
    const current = history(page).getByRole("button", { name: "History", exact: true });
    await expect(current).toHaveAttribute("aria-current", "page");
    expect((await timer.boundingBox())!.x).toBeCloseTo(tabs[0], 0);
    expect((await current.boundingBox())!.x).toBeCloseTo(tabs[1], 0);
    // Full window, flat ground.
    expect(await history(page).boundingBox()).toEqual({ x: 0, y: 0, width: 1060, height: 640 });

    // The day and the year on the left, the Sessions on the right.
    const total = (await history(page).getByText(/^of Focus today/).boundingBox())!;
    const add = (await history(page).getByRole("button", { name: "Add a Session" }).boundingBox())!;
    const year = (await history(page).getByRole("slider", { name: "Focus by day" }).boundingBox())!;
    expect(add.x).toBeGreaterThan(year.x + year.width);
    expect(add.y).toBeLessThan(total.y + total.height);
    await expectNoAxeViolations(page, "desktop History");

    await timer.click();
    await page.clock.runFor(GUARD);
    await expect(history(page)).toBeHidden();
    await expect(timerTab(page)).toBeVisible();
  });
}
