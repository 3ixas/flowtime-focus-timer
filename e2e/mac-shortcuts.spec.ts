import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Frame, type Page } from "@playwright/test";
import { expectReachable, expectUnclipped } from "./layout-checks";

// The Mac's keyboard, menus and Float (DESIGN.md, Mac): single-key shortcuts,
// the manifest's menu commands, the login-item step and the Float window.

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
// 13:00 in London.
const T0 = new Date("2026-12-05T13:00:00.000Z");
/** Longer than the 450 ms tap guard. */
const GUARD = 500;

const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

test.use({ timezoneId: "Europe/London" });
test.skip(({ isMobile }) => isMobile, "Keyboard, menus and windows are a Mac concern");

const primary = (page: Page | Frame) => page.locator(".timer-primary");
const history = (page: Page) => page.getByRole("dialog", { name: "History" });
const shortcuts = (page: Page) => page.getByRole("dialog", { name: "Keyboard shortcuts" });
const loginItem = (page: Page) => page.getByRole("dialog", { name: "Open Flowtime at login" });
const field = (page: Page) => page.getByRole("textbox", { name: "Intention (optional)" });

async function openAt(page: Page, path = "/", size = { width: 1060, height: 640 }) {
  await page.setViewportSize(size);
  await page.clock.install({ time: T0.getTime() - HOUR });
  await page.clock.pauseAt(T0);
  await go(page, path);
}

/** Opens a page of the app and lets anything it starts settle. */
async function go(page: Page, path: string) {
  await page.goto(path);
  await expect(primary(page)).toBeVisible();
  await page.clock.runFor(GUARD);
  await settle(page);
}

/** Lets the in-place cross-fade settle, in every frame: it runs on real time. */
async function settle(page: Page) {
  await page.clock.runFor(400);
  for (const frame of page.frames()) {
    await frame.waitForFunction(() => document.getAnimations().length === 0);
  }
}

/** Presses a key with nothing focused, past the tap guard. */
async function key(page: Page, name: string) {
  await page.keyboard.press(name);
  await page.clock.runFor(GUARD);
  await settle(page);
}

/** Waits for a sheet that loads on first open: React's Suspense retries run on timers. */
async function expectOpen(page: Page, sheet: ReturnType<Page["getByRole"]>) {
  await expect
    .poll(async () => {
      await page.clock.runFor(100);
      return sheet.isVisible();
    })
    .toBe(true);
  await settle(page);
}

/**
 * Waits for a menu command to start a Focus. It starts once IndexedDB has
 * answered, in real time, which can be after the clock last ran; the label
 * then changes on a timer, so the clock runs while this waits.
 */
async function expectFocusStarted(page: Page) {
  await expect
    .poll(async () => {
      await page.clock.runFor(100);
      return primary(page).textContent();
    })
    .toBe("Take a break");
  await settle(page);
}

async function expectNoAxeViolations(page: Page, state: string, scope = (axe: AxeBuilder) => axe) {
  // axe schedules its own work on timers, so let the clock run.
  await page.clock.resume();
  const results = await scope(new AxeBuilder({ page }).withTags(AXE_TAGS)).analyze();
  expect(results.violations, state).toEqual([]);
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + SECOND);
}

test.describe("single-key shortcuts", () => {
  test("Space presses the primary button in every state with one", async ({ page }) => {
    await openAt(page);
    await key(page, "Space");
    await expect(primary(page)).toHaveText("Take a break");
    await page.clock.runFor(20 * MINUTE);
    await key(page, "Space");
    await expect(primary(page)).toHaveText("Start break");
    await key(page, "Space");
    await expect(primary(page)).toHaveText("Back to Focus");
    await key(page, "Space");
    await expect(primary(page)).toHaveText("Take a break");
    // Break ended: a short Break after 5 min of Focus, run out.
    await page.clock.runFor(5 * MINUTE);
    await key(page, "Space");
    await key(page, "Space");
    await expect(primary(page)).toHaveText("Back to Focus");
    await page.clock.runFor(10 * MINUTE);
    await settle(page);
    await expect(page.getByText(/^Break ended at /).filter({ visible: true }).first()).toBeVisible();
    await expect(primary(page)).toHaveText("Start Focus");
    await key(page, "Space");
    await expect(primary(page)).toHaveText("Take a break");
  });

  test("Space starts Focus with the Intention typed, and typing never triggers a shortcut", async ({ page }) => {
    await openAt(page);
    await field(page).fill("");
    await field(page).pressSequentially("Hello? World");
    await page.clock.runFor(GUARD);
    await expect(field(page)).toHaveValue("Hello? World");
    await expect(primary(page)).toHaveText("Start Focus");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await field(page).blur();
    await key(page, "Space");
    await expect(primary(page)).toHaveText("Take a break");
    await expect(page.getByRole("button", { name: "Hello? World" })).toBeVisible();
  });

  test("Space on a focused button presses that button instead", async ({ page }) => {
    await openAt(page);
    await page.getByRole("button", { name: /^Break 1\/\d of Focus$/ }).focus();
    await key(page, "Space");
    await expectOpen(page, page.getByRole("dialog", { name: "Break length" }));
    await expect(primary(page)).toHaveText("Start Focus");
  });

  test("H opens History and Escape closes it; keys wait while a sheet is open", async ({ page }) => {
    await openAt(page);
    await key(page, "h");
    await expectOpen(page, history(page));
    // H and ? belong to the sheet now: nothing opens over it.
    await key(page, "h");
    await key(page, "Shift+Slash");
    await expect(shortcuts(page)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.clock.runFor(GUARD);
    await expect(history(page)).toBeHidden();
    await expect(primary(page)).toHaveText("Start Focus");

    await key(page, "Shift+H");
    await expectOpen(page, history(page));
  });

  test("keys with ⌘, Control or Option are left to the system", async ({ page }) => {
    await openAt(page);
    for (const combo of ["Meta+h", "Control+h", "Alt+h", "Control+Space", "Meta+Space"]) {
      await key(page, combo);
    }
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(primary(page)).toHaveText("Start Focus");
  });

  test("Escape can't close the Check-in", async ({ page }) => {
    await openAt(page);
    await key(page, "Space");
    await page.clock.runFor(2 * HOUR);
    const checkIn = page.getByRole("dialog", { name: "Still focusing?" });
    await expect(checkIn).toBeVisible();
    await key(page, "Escape");
    await key(page, "h");
    await expect(checkIn).toBeVisible();
    await expect(history(page)).toHaveCount(0);
  });

  test("Settings turns them off on this Mac and back on; Escape still closes a sheet", async ({ page }) => {
    const settings = page.getByRole("dialog", { name: "Settings" });
    const toggle = settings.getByRole("switch", { name: /^Single-key shortcuts/ });
    const openSettings = async () => {
      await page.getByRole("button", { name: "History" }).click();
      await expectOpen(page, history(page));
      await history(page).getByRole("button", { name: "Settings" }).click();
      await page.clock.runFor(GUARD);
      await expect(toggle).toBeVisible();
    };
    const closeSettings = async () => {
      await page.keyboard.press("Escape");
      await page.clock.runFor(GUARD);
      await expect(settings).toBeHidden();
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    };

    await openAt(page);
    await openSettings();
    await expect(toggle).toBeChecked();
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await closeSettings();
    for (const name of ["h", "Shift+Slash", "Space"]) await key(page, name);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(primary(page)).toHaveText("Start Focus");

    // The choice stays with this device.
    await go(page, "/");
    await key(page, "h");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await openSettings();
    await expect(toggle).not.toBeChecked();
    await toggle.click();
    await expect(toggle).toBeChecked();
    await closeSettings();
    await key(page, "h");
    await expectOpen(page, history(page));
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`? lists the shortcuts, and Escape closes the list, ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await openAt(page);
      await key(page, "Shift+Slash");
      await expectOpen(page, shortcuts(page));
      for (const [does, keyName] of [
        ["The main button", "Space"],
        ["History", "H"],
        ["Close a sheet", "Esc"],
        ["These shortcuts", "?"],
      ]) {
        await expect(shortcuts(page).getByRole("term").filter({ hasText: does })).toBeVisible();
        await expect(shortcuts(page).locator("kbd", { hasText: keyName })).toBeVisible();
      }
      await expectNoAxeViolations(page, "shortcut list");

      await page.keyboard.press("Escape");
      await page.clock.runFor(GUARD);
      await expect(shortcuts(page)).toBeHidden();
    });

    test(`the shortcut list fills the glance and stays within reach, ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await openAt(page, "/", { width: 336, height: 186 });
      await key(page, "Shift+Slash");
      await expectOpen(page, shortcuts(page));
      expect(await shortcuts(page).boundingBox()).toEqual({ x: 0, y: 0, width: 336, height: 186 });
      // It opens at its top, title first, before any scrolling.
      await expect(shortcuts(page).getByRole("heading", { name: "Keyboard shortcuts" })).toBeInViewport({ ratio: 1 });
      await expect(shortcuts(page).getByRole("term").first()).toBeInViewport({ ratio: 1 });
      await expectReachable(shortcuts(page));
      await expectNoAxeViolations(page, "shortcut list in the glance");
    });
  }
});

test.describe("menu commands", () => {
  test("Start Focus and End Focus act once and leave the address", async ({ page }) => {
    await openAt(page, "/?action=start-focus");
    await expectFocusStarted(page);
    expect(new URL(page.url()).search).toBe("");
    await page.clock.runFor(20 * MINUTE);

    await go(page, "/?action=end-focus");
    await expect(primary(page)).toHaveText("Start break");
    expect(new URL(page.url()).search).toBe("");
    await expect(page.getByText("20 min", { exact: true }).filter({ visible: true })).toBeVisible();

    // A reload repeats nothing, and a command the state doesn't have does nothing.
    await page.reload();
    await page.clock.runFor(GUARD);
    await expect(primary(page)).toHaveText("Start break");
    await go(page, "/?action=start-focus");
    await expect(primary(page)).toHaveText("Start break");
    await go(page, "/?action=end-everything");
    await expect(primary(page)).toHaveText("Start break");
    expect(new URL(page.url()).search).toBe("");
  });

  test("Start Focus during a Break goes back to Focus", async ({ page }) => {
    await openAt(page);
    await key(page, "Space");
    await page.clock.runFor(20 * MINUTE);
    await key(page, "Space");
    await key(page, "Space");
    await expect(primary(page)).toHaveText("Back to Focus");
    await go(page, "/?action=start-focus");
    await expectFocusStarted(page);
  });
});

test.describe("login item", () => {
  /**
   * The Dock app: Safari reports the standalone display mode. Without push,
   * so the first-run Alerts offer (alerts.spec.ts) stays out of the way.
   */
  async function asDockApp(page: Page) {
    await page.addInitScript(() => {
      delete (window as Partial<Window & typeof globalThis>).PushManager;
      const matchMedia = window.matchMedia.bind(window);
      window.matchMedia = (query: string) =>
        query === "(display-mode: standalone)"
          ? ({ ...matchMedia(query), matches: true, media: query } as MediaQueryList)
          : matchMedia(query);
    });
  }

  for (const scheme of ["light", "dark"] as const) {
    test(`the Dock app's first open suggests a login item with the steps, once, ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await asDockApp(page);
      await openAt(page);
      await expectOpen(page, loginItem(page));
      await expect(loginItem(page).getByRole("listitem")).toHaveText([
        "Control-click Flowtime in the Dock.",
        "Choose Options, then Open at Login.",
      ]);
      await expectNoAxeViolations(page, "login item");

      await loginItem(page).getByRole("button", { name: "Done" }).click();
      await page.clock.runFor(GUARD);
      await expect(loginItem(page)).toBeHidden();

      await page.reload();
      await expect(primary(page)).toBeVisible();
      await page.clock.runFor(GUARD);
      await expect(loginItem(page)).toHaveCount(0);
    });
  }

  for (const scheme of ["light", "dark"] as const) {
  test(`waits for the start screen, and fits the glance, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await asDockApp(page);
    await openAt(page, "/?action=start-focus", { width: 336, height: 186 });
    await page.clock.runFor(GUARD);
    await expect(loginItem(page)).toHaveCount(0);
    await page.clock.runFor(MINUTE);
    await key(page, "Space"); // Take a break
    await page.locator(".timer-quiet").click(); // End session
    await page.clock.runFor(GUARD);
    await expectOpen(page, loginItem(page));
    expect(await loginItem(page).boundingBox()).toEqual({ x: 0, y: 0, width: 336, height: 186 });
    await expect(loginItem(page).getByRole("heading", { name: "Open Flowtime at login" })).toBeInViewport({ ratio: 1 });
    await expectReachable(loginItem(page));
    await expectNoAxeViolations(page, "login item in the glance");
  });
  }

  test("isn't offered in a Safari tab", async ({ page }) => {
    await openAt(page);
    await page.clock.runFor(GUARD);
    await expect(loginItem(page)).toHaveCount(0);
  });
});

test.describe("Float", () => {
  test("is absent in WebKit, which has no Document Picture-in-Picture", async ({ page }) => {
    await openAt(page);
    expect(await page.evaluate(() => "documentPictureInPicture" in window)).toBe(false);
    await expect(page.getByRole("button", { name: "Float" })).toHaveCount(0);
  });

  /**
   * Document Picture-in-Picture, as Chromium has it, with an iframe at the
   * requested size standing in for the always-on-top window.
   */
  async function withPictureInPicture(page: Page) {
    await page.addInitScript(() => {
      Object.assign(window, {
        documentPictureInPicture: {
          async requestWindow({ width, height }: { width: number; height: number }) {
            const frame = document.createElement("iframe");
            frame.id = "float";
            frame.title = "Float";
            frame.style.cssText = `position:fixed;right:0;bottom:0;width:${width}px;height:${height}px;border:0`;
            document.body.append(frame);
            const float = frame.contentWindow!;
            float.close = () => {
              float.dispatchEvent(new Event("pagehide"));
              frame.remove();
            };
            return float;
          },
        },
      });
    });
  }

  for (const scheme of ["light", "dark"] as const) {
    test(`opens the timer in the glance layout where the API exists, and brings it back, ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await withPictureInPicture(page);
      await openAt(page);
      await page.getByRole("button", { name: "Float" }).click();
      await expect(page.locator("#float")).toBeVisible();
      const float = (await (await page.locator("#float").elementHandle())!.contentFrame())!;

      // The glance: the primary button at its 148 × 40, the Intention waiting for a larger window.
      await expect(primary(float)).toHaveText("Start Focus");
      const box = await primary(float).boundingBox();
      expect([box?.width, box?.height]).toEqual([148, 40]);
      await expect(float.getByRole("textbox")).toBeHidden();
      await expect(page.getByText("Flowtime is floating")).toBeVisible();
      await expectUnclipped(float, "Float start");

      // Taps and keys reach the timer in the Float window.
      await primary(float).click();
      await page.clock.runFor(GUARD);
      await settle(page);
      await expect(primary(float)).toHaveText("Take a break");
      await expect(float.getByRole("timer")).toHaveText("0:00");
      await page.clock.runFor(5 * MINUTE);
      await float.locator("body").press("Space");
      await page.clock.runFor(GUARD);
      await settle(page);
      await expect(primary(float)).toHaveText("Start break");
      await expectUnclipped(float, "Float Break offer");
      // The iframe standing in for the Float window shares the page's landmarks; the real window doesn't.
      await expectNoAxeViolations(page, "Float window", (axe) => axe.include("#float"));
      await expectNoAxeViolations(page, "Flowtime is floating", (axe) => axe.exclude("#float"));

      await page.getByRole("button", { name: "Bring back" }).click();
      await expect(page.locator("#float")).toHaveCount(0);
      await expect(primary(page)).toHaveText("Start break");
      await expect(page.getByRole("button", { name: "Float" })).toBeVisible();
    });
  }

  test("Float is hidden in the glance", async ({ page }) => {
    await withPictureInPicture(page);
    await openAt(page, "/", { width: 336, height: 186 });
    await expect(page.getByRole("button", { name: "Float" })).toBeHidden();
    await expectUnclipped(page, "glance");
  });
});
