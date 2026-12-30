import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
// 13:00 in London.
const T0 = new Date("2026-12-05T13:00:00.000Z");
/** Longer than the 450 ms tap guard. */
const GUARD = 500;
/** Longer than the sheet's 200 ms close. */
const SHEET_CLOSE = 250;

const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

test.use({ timezoneId: "Europe/London" });

const primary = (page: Page) => page.locator(".timer-primary");
const quiet = (page: Page) => page.locator(".timer-quiet");
const liveNumber = (page: Page) => page.getByRole("timer");
const onScreen = (page: Page) => page.locator(".timer-stage");
const intentionField = (page: Page) => page.getByRole("textbox", { name: "Intention (optional)" });
const ratioLine = (page: Page) => page.getByRole("button", { name: /^Break 1\/\d of Focus$/ });
const sheet = (page: Page) => page.getByRole("dialog", { name: "Break length" });

async function openAt(page: Page, time: Date | number) {
  await page.clock.install({ time: new Date(time).getTime() - HOUR });
  await page.clock.pauseAt(time);
  await page.goto("/");
  await expect(primary(page)).toBeVisible();
}

async function tap(page: Page, label: string, slot: "primary" | "quiet" = "primary") {
  const button = slot === "primary" ? primary(page) : quiet(page);
  await expect(button).toHaveText(label);
  await button.click();
  await page.clock.runFor(GUARD);
}

async function openSheet(page: Page) {
  await ratioLine(page).click();
  await expect(sheet(page)).toBeVisible();
  await page.clock.runFor(GUARD);
}

test("shows today's total, the Intention field and the Break ratio above Start Focus", async ({ page }) => {
  await openAt(page, T0);
  await expect(onScreen(page).getByText("No Focus yet today")).toBeVisible();
  await expect(intentionField(page)).toHaveAttribute("placeholder", "Intention (optional)");
  await expect(ratioLine(page)).toHaveText("Break 1/5 of Focus");
  const field = await intentionField(page).boundingBox();
  const ratio = await ratioLine(page).boundingBox();
  const start = await primary(page).boundingBox();
  expect(field!.y).toBeLessThan(ratio!.y);
  expect(ratio!.y + ratio!.height).toBeLessThanOrEqual(start!.y);

  await tap(page, "Start Focus");
  await page.clock.runFor(1 * HOUR + 47 * MINUTE - GUARD);
  await tap(page, "Take a break");
  await tap(page, "End session", "quiet");
  await expect(onScreen(page).getByText("1 h 47 min of Focus today")).toBeVisible();
});

test("starts Focus with Return in the Intention field, and with one tap when it's empty", async ({ page }) => {
  await openAt(page, T0);
  await intentionField(page).fill("Draft the quarterly review");
  await intentionField(page).press("Enter");
  await page.clock.runFor(GUARD);
  await expect(primary(page)).toHaveText("Take a break");
  await expect(onScreen(page).getByRole("button", { name: "Draft the quarterly review" })).toBeVisible();

  await page.clock.runFor(10 * MINUTE);
  await tap(page, "Take a break");
  await tap(page, "End session", "quiet");
  await expect(intentionField(page)).toHaveValue("");
  await tap(page, "Start Focus");
  await expect(onScreen(page).getByRole("button", { name: "Add an intention" })).toBeVisible();
});

test("adds and edits the Intention during Focus without touching its start", async ({ page }) => {
  await openAt(page, T0);
  await tap(page, "Start Focus");
  await page.clock.runFor(5 * MINUTE);
  await onScreen(page).getByRole("button", { name: "Add an intention" }).click();
  const field = onScreen(page).getByRole("textbox", { name: "Intention" });
  await expect(field).toBeFocused();
  await field.fill("Read the spec");
  await field.press("Enter");
  await expect(onScreen(page).getByRole("button", { name: "Read the spec" })).toBeVisible();

  await onScreen(page).getByRole("button", { name: "Read the spec" }).click();
  await field.fill("Read the spec twice");
  await field.press("Escape");
  await expect(onScreen(page).getByRole("button", { name: "Read the spec" })).toBeVisible();

  await page.reload();
  await expect(onScreen(page).getByRole("button", { name: "Read the spec" })).toBeVisible();
  await expect(onScreen(page).getByText("No alert on this device · Check-in at 15:00")).toBeVisible();
});

test("chooses the Break length from four presets with examples, and keeps the choice", async ({ page }) => {
  await openAt(page, T0);
  await openSheet(page);
  const options = sheet(page).getByRole("radio");
  await expect(options).toHaveCount(4);
  for (const [ratio, example] of [
    ["1/3", "15 min after 45 min"],
    ["1/4", "12 min after 45 min"],
    ["1/5", "9 min after 45 min"],
    ["1/6", "8 min after 45 min"],
  ]) {
    await expect(sheet(page).locator("label", { hasText: ratio })).toContainText(example);
  }
  await expect(sheet(page).getByRole("radio", { name: /1\/5/ })).toBeChecked();
  await sheet(page).getByText("1/3").click();
  await sheet(page).getByRole("button", { name: "Done" }).click();
  await page.clock.runFor(SHEET_CLOSE);
  await expect(sheet(page)).toBeHidden();
  await expect(ratioLine(page)).toHaveText("Break 1/3 of Focus");

  await page.reload();
  await expect(ratioLine(page)).toHaveText("Break 1/3 of Focus");
  await tap(page, "Start Focus");
  await page.clock.runFor(30 * MINUTE - GUARD);
  await tap(page, "Take a break");
  await expect(onScreen(page).getByText("10 min", { exact: true })).toBeVisible();
});

test("shows the Break length sheet's grab handle on the iPhone, and not on the Mac", async ({ page, isMobile }) => {
  await openAt(page, T0);
  await openSheet(page);
  await expect(sheet(page).locator(".sheet-pull > [aria-hidden]")).toBeVisible({ visible: isMobile });
});

test("closes the Break length sheet with a tap on the scrim or Escape", async ({ page }) => {
  await openAt(page, T0);
  await openSheet(page);
  await page.mouse.click(10, 10); // the scrim, above the sheet
  await page.clock.runFor(SHEET_CLOSE);
  await expect(sheet(page)).toBeHidden();

  await page.clock.runFor(GUARD);
  await openSheet(page);
  await page.keyboard.press("Escape");
  await page.clock.runFor(SHEET_CLOSE);
  await expect(sheet(page)).toBeHidden();
  await expect(ratioLine(page)).toHaveText("Break 1/5 of Focus");
});

test("closes the Break length sheet on a pull down, and springs back from a short one", async ({ page }) => {
  await openAt(page, T0);
  await openSheet(page);
  const pull = (distance: number) =>
    sheet(page).locator(".sheet-pull").evaluate((element, dy) => {
      const at = (type: string, y: number) =>
        element.dispatchEvent(
          new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: "touch", clientY: y }),
        );
      at("pointerdown", 600);
      at("pointermove", 600 + dy / 2);
      at("pointermove", 600 + dy);
      at("pointerup", 600 + dy);
    }, distance);
  await pull(40);
  await page.clock.runFor(SHEET_CLOSE);
  await expect(sheet(page)).toBeVisible();
  await pull(120);
  await page.clock.runFor(SHEET_CLOSE);
  await expect(sheet(page)).toBeHidden();
});

test("pulls the sheet without moving it under Reduce Motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openAt(page, T0);
  await openSheet(page);
  const transform = await sheet(page).evaluate((dialog) => {
    const handle = dialog.querySelector(".sheet-pull")!;
    const at = (type: string, y: number) =>
      handle.dispatchEvent(
        new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: "touch", clientY: y }),
      );
    at("pointerdown", 600);
    at("pointermove", 650);
    const during = (dialog as HTMLElement).style.transform;
    at("pointerup", 650);
    return during;
  });
  expect(transform).toBe("");
});

test("offers Undo for 5 seconds after the Focus ends, back to the same Focus", async ({ page }) => {
  await openAt(page, T0);
  await tap(page, "Start Focus");
  await page.clock.runFor(52 * MINUTE - GUARD);
  await tap(page, "Take a break");
  const undoLine = onScreen(page).getByText("Focus ended at 13:52 ·");
  await expect(undoLine).toBeVisible();
  await onScreen(page).getByRole("button", { name: "Undo" }).click();
  await page.clock.runFor(GUARD);
  await expect(primary(page)).toHaveText("Take a break");
  await expect(onScreen(page).getByText("No alert on this device · Check-in at 15:00")).toBeVisible();
  await expect(liveNumber(page)).toHaveText(/^52:0\d$/);

  await tap(page, "Take a break");
  await expect(onScreen(page).getByRole("button", { name: "Undo" })).toBeVisible();
  await page.clock.runFor(5 * SECOND);
  await expect(onScreen(page).getByRole("button", { name: "Undo" })).toHaveCount(0);
  await expect(primary(page)).toHaveText("Start break");
});

test("offers a Focus under one minute for discard", async ({ page }) => {
  await openAt(page, T0);
  await tap(page, "Start Focus");
  await page.clock.runFor(20 * SECOND);
  await tap(page, "Take a break");
  await expect(onScreen(page).getByText("Under 1 min", { exact: true })).toBeVisible();
  await tap(page, "Discard", "quiet");
  await expect(primary(page)).toHaveText("Start Focus");
  await expect(onScreen(page).getByText("No Focus yet today")).toBeVisible();
});

test.describe("with the keyboard open", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("keeps Start Focus visible above it, following the visual viewport", async ({ page }) => {
    // A stand-in for the iPhone keyboard: the visual viewport shrinks to the
    // space above it while the layout viewport stays the same.
    await page.addInitScript(() => {
      const fake = Object.assign(new EventTarget(), {
        width: 390,
        height: 844,
        offsetTop: 0,
        offsetLeft: 0,
        pageTop: 0,
        pageLeft: 0,
        scale: 1,
      });
      Object.defineProperty(window, "visualViewport", { value: fake, configurable: true });
      Object.assign(window, {
        openKeyboard(height: number, offsetTop: number) {
          fake.height = height;
          fake.offsetTop = offsetTop;
          fake.dispatchEvent(new Event("resize"));
        },
      });
    });
    await openAt(page, T0);
    await intentionField(page).focus();
    await page.evaluate(() =>
      (window as unknown as { openKeyboard: (h: number, t: number) => void }).openKeyboard(508, 0),
    );
    const start = await primary(page).boundingBox();
    expect(start!.y + start!.height).toBeLessThanOrEqual(508);
    const field = await intentionField(page).boundingBox();
    expect(field!.y).toBeGreaterThanOrEqual(0);
    expect(field!.y + field!.height).toBeLessThanOrEqual(start!.y);

    // Safari pans the visual viewport down: the screen follows it.
    await page.evaluate(() =>
      (window as unknown as { openKeyboard: (h: number, t: number) => void }).openKeyboard(508, 120),
    );
    const panned = await primary(page).boundingBox();
    expect(panned!.y).toBeGreaterThanOrEqual(120);
    expect(panned!.y + panned!.height).toBeLessThanOrEqual(120 + 508);
  });
});

for (const scheme of ["light", "dark"] as const) {
  test(`has no axe violations on the start screen, its sheet, Intention and Undo, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await openAt(page, T0);
    const check = async (state: string) => {
      await page.clock.resume();
      await expect(page.locator(".timer-stage").last()).toHaveAttribute("data-stage", "in");
      await page.waitForFunction(() => document.getAnimations().length === 0);
      const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
      expect(results.violations, state).toEqual([]);
    };
    await intentionField(page).fill("Draft the quarterly review");
    await check("start with an Intention typed");
    await ratioLine(page).click();
    await expect(sheet(page)).toBeVisible();
    await check("Break length sheet");
    await page.keyboard.press("Escape");
    await page.clock.runFor(SHEET_CLOSE + GUARD);
    await expect(sheet(page)).toBeHidden();
    await tap(page, "Start Focus");
    await check("focus with an Intention");
    await onScreen(page).getByRole("button", { name: "Draft the quarterly review" }).click();
    await check("editing the Intention");
    await page.keyboard.press("Escape");
    await tap(page, "Take a break");
    await expect(onScreen(page).getByRole("button", { name: "Undo" })).toBeVisible();
    await check("break offer with Undo, under a minute");
  });
}
