import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

// Tags (DESIGN.md, Tags; #36): managed in Settings, attached in Edit and Add,
// shown on History's rows and written to the CSV.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
// 13:00 in London.
const T0 = new Date("2026-12-05T13:00:00.000Z");
/** Longer than the 450 ms tap guard. */
const GUARD = 500;
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

test.use({ timezoneId: "Europe/London" });

const primary = (page: Page) => page.locator(".timer-primary");
const sheet = (page: Page) => page.getByRole("dialog", { name: /^(History|Settings|Tags|Edit Session|Add a Session)$/ });
const titled = (page: Page, name: string) => page.getByRole("dialog", { name });

async function openAt(page: Page) {
  await page.clock.install({ time: T0.getTime() - HOUR });
  await page.clock.pauseAt(T0);
  await page.goto("/");
  await expect(primary(page)).toBeVisible();
}

async function openHistory(page: Page) {
  await page.getByRole("button", { name: "History", exact: true }).click();
  await expect
    .poll(async () => {
      await page.clock.runFor(100);
      return sheet(page).isVisible();
    })
    .toBe(true);
  await page.clock.runFor(GUARD);
  await page.waitForFunction(() => document.getAnimations().length === 0);
}

async function openTags(page: Page) {
  await openHistory(page);
  await sheet(page).getByRole("button", { name: "Settings" }).click();
  await page.clock.runFor(GUARD);
  await titled(page, "Settings").getByRole("button", { name: "Tags" }).click();
  await expect(titled(page, "Tags").getByRole("heading", { name: "Tags" })).toBeVisible();
}

async function back(page: Page) {
  await sheet(page).getByRole("button", { name: "Back" }).click();
  await page.clock.runFor(GUARD);
}

async function addTag(page: Page, name: string) {
  const tags = titled(page, "Tags");
  await tags.getByRole("textbox", { name: "New tag" }).fill(name);
  await tags.getByRole("button", { name: "Add" }).click();
}

/** A 45 min Focus ended with End session, no Break. */
async function session(page: Page, intention: string) {
  await page.getByRole("textbox", { name: "Intention (optional)" }).fill(intention);
  await primary(page).click(); // Start Focus
  await page.clock.runFor(45 * MINUTE);
  await primary(page).click(); // Take a break
  await page.clock.runFor(GUARD);
  await page.locator(".timer-quiet").click(); // End session
  await page.clock.runFor(GUARD);
}

/** A tag's pill in Edit or Add: tapped as a person would, on the visible label. */
const pill = (scope: Locator, name: string) =>
  scope.locator("label.settings-choice").filter({ hasText: new RegExp(`^${name}$`) });

const tagList = (page: Page) => titled(page, "Tags").getByRole("list", { name: "Tags" }).getByRole("listitem");

test("creates, renames and deletes tags in Settings, refusing empty and repeated names", async ({ page }) => {
  await openAt(page);
  await openTags(page);
  const tags = titled(page, "Tags");
  await expect(tags.getByText("No tags yet.")).toBeVisible();

  await addTag(page, "Writing");
  await addTag(page, "Admin");
  await expect(tagList(page)).toHaveText(["Admin", "Writing"]);
  await addTag(page, " writing ");
  await expect(tags.getByRole("alert")).toHaveText("There’s already a tag with that name.");
  await addTag(page, "   ");
  await expect(tags.getByRole("alert")).toHaveText("A tag needs a name.");

  await tags.getByRole("button", { name: "Rename Writing" }).click();
  const field = tags.getByRole("textbox", { name: "Rename Writing" });
  await expect(field).toBeFocused();
  await field.fill("Deep work");
  await field.press("Enter");
  await expect(tagList(page)).toHaveText(["Admin", "Deep work"]);
  await expect(tags.getByRole("alert")).toHaveText("");

  // Escape cancels a rename without closing History.
  await tags.getByRole("button", { name: "Rename Admin" }).click();
  await tags.getByRole("textbox", { name: "Rename Admin" }).fill("Email");
  await page.keyboard.press("Escape");
  await expect(tagList(page)).toHaveText(["Admin", "Deep work"]);
  await expect(tags).toBeVisible();

  await tags.getByRole("button", { name: "Delete Admin" }).click();
  await expect(tags.getByText("Delete “Admin”?")).toBeVisible();
  await tags.getByRole("button", { name: "Cancel" }).click();
  await tags.getByRole("button", { name: "Delete Admin" }).click();
  await tags.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(tagList(page)).toHaveText(["Deep work"]);

  // Kept across a reload; back goes to Settings.
  await page.reload();
  await expect(primary(page)).toBeVisible();
  await openTags(page);
  await expect(tagList(page)).toHaveText(["Deep work"]);
  await back(page);
  await expect(titled(page, "Settings").getByRole("heading", { name: "Settings" })).toBeVisible();
});

test("attaches tags to a Session, shows them on its row, and removes them", async ({ page }) => {
  await openAt(page);
  await session(page, "Draft the review");
  await openTags(page);
  await addTag(page, "Writing");
  await addTag(page, "Admin");
  await back(page);
  await back(page);

  const row = sheet(page).locator(".history-row").first();
  await expect(row).toContainText("Draft the review");
  await expect(row.locator(".history-tag")).toHaveCount(0);
  await row.click();
  const edit = titled(page, "Edit Session");
  const picker = edit.getByRole("group", { name: "Tags" });
  await pill(picker, "Writing").click();
  await expect(picker.getByRole("checkbox", { name: "Writing" })).toBeChecked();
  // "New tag" closes again by Cancel or Escape, leaving History open.
  await picker.getByRole("button", { name: "New tag" }).click();
  await picker.getByRole("button", { name: "Cancel" }).click();
  await picker.getByRole("button", { name: "New tag" }).click();
  await page.keyboard.press("Escape");
  await expect(picker.getByRole("textbox", { name: "New tag" })).toBeHidden();
  await expect(edit).toBeVisible();
  // A tag made on the spot is chosen at once.
  await picker.getByRole("button", { name: "New tag" }).click();
  await expect(picker.getByRole("textbox", { name: "New tag" })).toBeFocused();
  await picker.getByRole("textbox", { name: "New tag" }).fill("Client");
  await picker.getByRole("textbox", { name: "New tag" }).press("Enter");
  await expect(picker.getByRole("checkbox", { name: "Client" })).toBeChecked();
  await edit.getByRole("button", { name: "Save" }).click();
  await page.clock.runFor(GUARD);
  await expect(row.locator(".history-tag")).toHaveText(["Client", "Writing"]);

  // Kept across a reload; then taken off again.
  await page.reload();
  await expect(primary(page)).toBeVisible();
  await openHistory(page);
  await expect(row.locator(".history-tag")).toHaveText(["Client", "Writing"]);
  await row.click();
  await pill(titled(page, "Edit Session"), "Writing").click();
  await expect(titled(page, "Edit Session").getByRole("checkbox", { name: "Writing" })).not.toBeChecked();
  await titled(page, "Edit Session").getByRole("button", { name: "Save" }).click();
  await page.clock.runFor(GUARD);
  await expect(row.locator(".history-tag")).toHaveText(["Client"]);
});

test("adds a Session with a tag", async ({ page }) => {
  await openAt(page);
  await openTags(page);
  await addTag(page, "Reading");
  await back(page);
  await back(page);
  await sheet(page).getByRole("button", { name: "Add a Session" }).click();
  const add = titled(page, "Add a Session");
  await pill(add, "Reading").click();
  await add.getByRole("button", { name: "Save" }).click();
  await page.clock.runFor(GUARD);
  await expect(sheet(page).locator(".history-row").first().locator(".history-tag")).toHaveText(["Reading"]);
});

test("deleting a tag takes it off every Session and out of the CSV", async ({ page }) => {
  const isMac = !test.info().project.use.isMobile;
  if (!isMac) {
    await page.addInitScript(() => {
      const shared: string[] = [];
      Object.assign(window, { shared });
      Object.assign(navigator, {
        canShare: (data: ShareData) => Boolean(data.files?.length),
        share: async (data: ShareData) => {
          for (const file of data.files ?? []) shared.push(await file.text());
        },
      });
    });
  }
  const exportCsv = async () => {
    const button = titled(page, "Settings").getByRole("button", { name: "Export CSV" });
    if (isMac) {
      const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
      const chunks: Buffer[] = [];
      for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
      return Buffer.concat(chunks).toString("utf8");
    }
    const before = await page.evaluate(() => (window as unknown as { shared: string[] }).shared.length);
    await button.click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { shared: string[] }).shared.length)).toBe(before + 1);
    return page.evaluate(() => (window as unknown as { shared: string[] }).shared.at(-1)!);
  };
  const tagsColumn = (csv: string) => csv.replace(/^﻿/, "").split("\r\n")[1].split(",").at(-1);

  await openAt(page);
  await session(page, "Draft");
  await openTags(page);
  await addTag(page, "Writing");
  await addTag(page, "Deep");
  await back(page);
  await back(page);
  const row = sheet(page).locator(".history-row").first();
  await row.click();
  const edit = titled(page, "Edit Session");
  await pill(edit, "Writing").click();
  await pill(edit, "Deep").click();
  await edit.getByRole("button", { name: "Save" }).click();
  await page.clock.runFor(GUARD);
  await expect(row.locator(".history-tag")).toHaveText(["Deep", "Writing"]);

  await sheet(page).getByRole("button", { name: "Settings" }).click();
  await page.clock.runFor(GUARD);
  expect(tagsColumn(await exportCsv())).toBe("Deep; Writing");

  // A rename keeps the CSV in name order.
  await titled(page, "Settings").getByRole("button", { name: "Tags" }).click();
  await titled(page, "Tags").getByRole("button", { name: "Rename Writing" }).click();
  await titled(page, "Tags").getByRole("textbox", { name: "Rename Writing" }).fill("Admin");
  await titled(page, "Tags").getByRole("button", { name: "Save" }).click();
  await back(page);
  expect(tagsColumn(await exportCsv())).toBe("Admin; Deep");
  await titled(page, "Settings").getByRole("button", { name: "Tags" }).click();
  await titled(page, "Tags").getByRole("button", { name: "Rename Admin" }).click();
  await titled(page, "Tags").getByRole("textbox", { name: "Rename Admin" }).fill("Writing");
  await titled(page, "Tags").getByRole("button", { name: "Save" }).click();

  await titled(page, "Tags").getByRole("button", { name: "Delete Deep" }).click();
  await titled(page, "Tags").getByRole("button", { name: "Delete", exact: true }).click();
  await back(page);
  expect(tagsColumn(await exportCsv())).toBe("Writing");
  await back(page);
  await expect(row.locator(".history-tag")).toHaveText(["Writing"]);

  // Stored that way, not only shown: the Session holds the tag no more.
  await page.reload();
  await expect(primary(page)).toBeVisible();
  await openHistory(page);
  await row.click();
  await expect(titled(page, "Edit Session").getByRole("checkbox")).toHaveCount(1);
  await expect(titled(page, "Edit Session").getByRole("checkbox", { name: "Writing" })).toBeChecked();
});

test("a tag another window made meanwhile under the same name is the one chosen, never a second", async ({ page, context }) => {
  await openAt(page);
  await session(page, "Draft");
  await openHistory(page);
  await sheet(page).locator(".history-row").first().click();
  const edit = titled(page, "Edit Session");
  await expect(edit.getByRole("group", { name: "Tags" })).toBeVisible();

  // Another window stores "Writing" after this one read the tags.
  const other = await context.newPage();
  await openAt(other);
  await openTags(other);
  await addTag(other, "Writing");
  // Stored, not only shown, before this window acts.
  await other.reload();
  await expect(primary(other)).toBeVisible();
  await openTags(other);
  await expect(tagList(other)).toHaveText(["Writing"]);
  await other.close();

  // This window, unaware, makes "writing" in place and saves straight away.
  await edit.getByRole("button", { name: "New tag" }).click();
  await edit.getByRole("textbox", { name: "New tag" }).fill("writing");
  await edit.getByRole("textbox", { name: "New tag" }).press("Enter");
  // Refused in the store, the choice holds as the tag stored under the name.
  await expect(edit.getByRole("checkbox", { name: "Writing", exact: true })).toBeChecked();
  await expect(edit.getByRole("checkbox")).toHaveCount(1);
  await edit.getByRole("button", { name: "Save" }).click();
  await page.clock.runFor(GUARD);
  const row = sheet(page).locator(".history-row").first();
  await expect(row.locator(".history-tag")).toHaveText(["Writing"]);

  // Stored that way: one tag, and the Session holds it.
  await page.reload();
  await expect(primary(page)).toBeVisible();
  await openTags(page);
  await expect(tagList(page)).toHaveText(["Writing"]);
  await back(page);
  await back(page);
  await row.click();
  await expect(titled(page, "Edit Session").getByRole("checkbox")).toHaveCount(1);
  await expect(titled(page, "Edit Session").getByRole("checkbox", { name: "Writing" })).toBeChecked();
});

test("a rename to a name another window took meanwhile keeps the old name and says why", async ({ page, context }) => {
  await openAt(page);
  await openTags(page);
  await addTag(page, "Admin");
  await expect(tagList(page)).toHaveText(["Admin"]);

  // Another window stores "Writing" after this one read the tags.
  const other = await context.newPage();
  await openAt(other);
  await openTags(other);
  await expect(tagList(other)).toHaveText(["Admin"]);
  await addTag(other, "Writing");
  await other.reload();
  await expect(primary(other)).toBeVisible();
  await openTags(other);
  await expect(tagList(other)).toHaveText(["Admin", "Writing"]);
  await other.close();

  // This window, unaware, renames "Admin" to "writing".
  const tags = titled(page, "Tags");
  await tags.getByRole("button", { name: "Rename Admin" }).click();
  await tags.getByRole("textbox", { name: "Rename Admin" }).fill("writing");
  await tags.getByRole("button", { name: "Save" }).click();
  // Refused in the store: the old name stays, and the reason shows.
  await expect(tags.getByRole("alert")).toHaveText("There’s already a tag with that name.");
  await expect(tagList(page)).toHaveText(["Admin", "Writing"]);
});

for (const scheme of ["light", "dark"] as const) {
  test(`has no axe violations in Tags and Edit with tags, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await openAt(page);
    await session(page, "Draft");
    await openTags(page);
    await addTag(page, "Writing");
    await addTag(page, "Admin");
    await titled(page, "Tags").getByRole("button", { name: "Delete Admin" }).click();
    await page.clock.resume();
    expect((await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze()).violations).toEqual([]);
    await titled(page, "Tags").getByRole("button", { name: "Cancel" }).click();
    await titled(page, "Tags").getByRole("button", { name: "Rename Writing" }).click();
    expect((await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze()).violations).toEqual([]);
    await page.keyboard.press("Escape");
    await back(page);
    await back(page);
    const row = sheet(page).locator(".history-row").first();
    await row.click();
    await pill(titled(page, "Edit Session"), "Writing").click();
    await titled(page, "Edit Session").getByRole("button", { name: "New tag" }).click();
    expect((await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze()).violations).toEqual([]);
    await titled(page, "Edit Session").getByRole("button", { name: "Save" }).click();
    await expect(row.locator(".history-tag")).toHaveText(["Writing"]);
    expect((await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze()).violations).toEqual([]);
  });
}
