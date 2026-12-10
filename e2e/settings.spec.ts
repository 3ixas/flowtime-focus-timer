import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// Settings behind History's gear (DESIGN.md, Settings; #33).

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
// 13:00 in London.
const T0 = new Date("2026-12-05T13:00:00.000Z");
/** Longer than the 450 ms tap guard. */
const GUARD = 500;
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

test.use({ timezoneId: "Europe/London" });

const primary = (page: Page) => page.locator(".timer-primary");
const sheet = (page: Page) => page.getByRole("dialog", { name: /^(History|Settings)$/ });
const settings = (page: Page) => page.getByRole("dialog", { name: "Settings" });
const ratioLine = (page: Page) => page.getByRole("button", { name: /^Break 1\/\d of Focus$/ });

async function openAt(page: Page) {
  await page.clock.install({ time: T0.getTime() - HOUR });
  await page.clock.pauseAt(T0);
  await page.goto("/");
  await expect(primary(page)).toBeVisible();
}

async function openSettings(page: Page) {
  await page.getByRole("button", { name: "History", exact: true }).click();
  await expect
    .poll(async () => {
      await page.clock.runFor(100);
      return sheet(page).isVisible();
    })
    .toBe(true);
  await page.clock.runFor(GUARD);
  await page.waitForFunction(() => document.getAnimations().length === 0);
  await sheet(page).getByRole("button", { name: "Settings" }).click();
  await page.clock.runFor(GUARD);
  await expect(settings(page).getByRole("heading", { name: "Settings" })).toBeVisible();
}

async function closeSheet(page: Page) {
  await page.keyboard.press("Escape");
  await page.clock.runFor(GUARD);
  await expect(sheet(page)).toBeHidden();
}

/** A Focus of `focus`, then a 5 min Break ended by Back to Focus, whose short Focus is discarded. */
async function session(page: Page, focus: number, intention = "") {
  if (intention) await page.getByRole("textbox", { name: "Intention (optional)" }).fill(intention);
  await primary(page).click(); // Start Focus
  await page.clock.runFor(focus);
  await primary(page).click(); // Take a break
  await page.clock.runFor(GUARD);
  await primary(page).click(); // Start break
  await page.clock.runFor(GUARD + 5 * MINUTE);
  await primary(page).click(); // Back to Focus ends the Break
  await page.clock.runFor(GUARD);
  await primary(page).click(); // Take a break
  await page.clock.runFor(GUARD);
  await page.locator(".timer-quiet").click(); // Discard the second, short Focus
  await page.clock.runFor(GUARD);
}

test("returns to History by its back chevron", async ({ page }) => {
  await openAt(page);
  await openSettings(page);
  await settings(page).getByRole("button", { name: "Back" }).click();
  await page.clock.runFor(GUARD);
  await expect(sheet(page).getByRole("heading", { name: "History" })).toBeVisible();
});

test("sets the Break ratio shared with the Break length sheet, and keeps it", async ({ page }) => {
  await openAt(page);
  await expect(ratioLine(page)).toHaveText("Break 1/5 of Focus");
  await openSettings(page);
  const ratios = settings(page).getByRole("group", { name: "Break ratio" });
  await expect(ratios.getByRole("radio")).toHaveCount(4);
  await expect(ratios.getByRole("radio", { name: "1/5" })).toBeChecked();
  await expect(ratios).toContainText("9 min after 45 min");
  await ratios.getByText("1/3").click();
  await expect(ratios.getByRole("radio", { name: "1/3" })).toBeChecked();
  await expect(ratios).toContainText("15 min after 45 min");
  await closeSheet(page);
  await expect(ratioLine(page)).toHaveText("Break 1/3 of Focus");

  // The Break length sheet shows the same choice, and a choice there shows here.
  await ratioLine(page).click();
  await page.clock.runFor(GUARD);
  const lengthSheet = page.getByRole("dialog", { name: "Break length" });
  await expect(lengthSheet.getByRole("radio", { name: /^1\/3/ })).toBeChecked();
  await lengthSheet.getByText("1/6").click();
  await lengthSheet.getByRole("button", { name: "Done" }).click();
  await page.clock.runFor(GUARD);
  await page.reload();
  await expect(ratioLine(page)).toHaveText("Break 1/6 of Focus");
  await openSettings(page);
  await expect(settings(page).getByRole("radio", { name: "1/6" })).toBeChecked();
});

test("sets the Check-in mark from four presets, 2 h by default, and the Check-in follows it", async ({ page }) => {
  await openAt(page);
  await openSettings(page);
  const marks = settings(page).getByRole("group", { name: "Check-in" });
  await expect(marks.locator("label")).toHaveText(["1 h", "1 h 30", "2 h", "3 h"]);
  await expect(marks.getByRole("radio", { name: "2 h" })).toBeChecked();
  await marks.getByText("1 h", { exact: true }).click();
  await expect(marks.getByRole("radio", { name: "1 h", exact: true })).toBeChecked();
  await closeSheet(page);

  await page.reload();
  await expect(primary(page)).toHaveText("Start Focus");
  await primary(page).click();
  await page.clock.runFor(HOUR);
  await expect(page.getByRole("dialog", { name: "Still focusing?" })).toBeVisible();
});

test("turns the chime off and on, and keeps the choice", async ({ page }) => {
  await openAt(page);
  await openSettings(page);
  const chime = settings(page).getByRole("switch", { name: /^Chime/ });
  await expect(chime).toBeChecked();
  await chime.click();
  await expect(chime).not.toBeChecked();
  await closeSheet(page);
  await page.reload();
  await expect(primary(page)).toBeVisible();
  await openSettings(page);
  await expect(chime).not.toBeChecked();
  await chime.click();
  await expect(chime).toBeChecked();
  await closeSheet(page);
  await page.reload();
  await expect(primary(page)).toBeVisible();
  await openSettings(page);
  await expect(chime).toBeChecked();
});

test("keeps a running Focus from passing its Check-in by a lowered mark", async ({ page }) => {
  await openAt(page);
  await primary(page).click(); // Start Focus
  await page.clock.runFor(70 * MINUTE);
  await openSettings(page);
  const marks = settings(page).getByRole("group", { name: "Check-in" });
  // 1 h has passed: choosing it would make this Focus a Forgotten Focus at once.
  await expect(marks.getByRole("radio", { name: "1 h", exact: true })).toBeDisabled();
  await marks.getByText("1 h", { exact: true }).click({ force: true });
  await expect(marks.getByRole("radio", { name: "2 h" })).toBeChecked();
  await marks.getByText("1 h 30").click();
  await expect(marks.getByRole("radio", { name: "1 h 30" })).toBeChecked();
  await closeSheet(page);
  await expect(page.getByRole("dialog", { name: "Still focusing?" })).toHaveCount(0);
  await page.clock.runFor(20 * MINUTE);
  await expect(page.getByRole("dialog", { name: "Still focusing?" })).toBeVisible();
});

test("shows Alerts disabled outside the installed app, and the Account only where this build can sign in", async ({ page }) => {
  await openAt(page);
  await openSettings(page);
  await expect(settings(page).getByRole("button", { name: "Send test alert" })).toBeDisabled();
  await expect(settings(page).getByRole("switch", { name: /^Alerts/ })).toBeDisabled();
  await expect(settings(page).getByRole("button", { name: "Privacy" })).toBeEnabled();
  // A build without Supabase's and Turnstile's keys (a preview) can't sign in.
  const account = settings(page).getByRole("button", { name: /^Account/ });
  await (process.env.E2E_ALERTS ? expect(account).toBeEnabled() : expect(account).toBeDisabled());
  // The single-key shortcuts' switch is a Mac's alone.
  const isMac = !test.info().project.use.isMobile;
  await expect(settings(page).getByRole("switch", { name: /^Single-key shortcuts/ })).toHaveCount(isMac ? 1 : 0);
});

test("exports every Session as CSV, with fields escaped", async ({ page }) => {
  const isMac = !test.info().project.use.isMobile;
  if (!isMac) {
    // The share sheet is the iPhone's way to save a file: catch what it's given.
    await page.addInitScript(() => {
      const shared: { name: string; type: string; text: string }[] = [];
      Object.assign(window, { shared });
      Object.assign(navigator, {
        canShare: (data: ShareData) => Boolean(data.files?.length),
        share: async (data: ShareData) => {
          for (const file of data.files ?? []) shared.push({ name: file.name, type: file.type, text: await file.text() });
        },
      });
    });
  }
  await openAt(page);
  await session(page, 45 * MINUTE, 'Review, then "send"');
  await openSettings(page);

  const exportButton = settings(page).getByRole("button", { name: "Export CSV" });
  let name: string;
  let text: string;
  if (isMac) {
    const [download] = await Promise.all([page.waitForEvent("download"), exportButton.click()]);
    name = download.suggestedFilename();
    const chunks: Buffer[] = [];
    for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
    text = Buffer.concat(chunks).toString("utf8");
  } else {
    await exportButton.click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { shared: unknown[] }).shared.length)).toBe(1);
    const [file] = await page.evaluate(() => (window as unknown as { shared: { name: string; type: string; text: string }[] }).shared);
    expect(file.type).toBe("text/csv");
    name = file.name;
    text = file.text;
  }
  expect(name).toBe("flowtime-2026-12-05.csv");
  expect(text.replace(/^\uFEFF/, "").split("\r\n")).toEqual([
    "Date,Focus start,Focus end,Focus minutes,Break start,Break end,Break minutes,Intention,Note,Tags",
    '2026-12-05,2026-12-05 13:00,2026-12-05 13:45,45,2026-12-05 13:45,2026-12-05 13:50,5,"Review, then ""send""",,',
    "",
  ]);
});

for (const scheme of ["light", "dark"] as const) {
  test(`has no axe violations in Settings, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await openAt(page);
    await openSettings(page);
    await page.clock.resume();
    const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
    expect(results.violations).toEqual([]);
  });
}
