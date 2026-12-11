import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// The day light (DESIGN.md, Tokens): timer screens take their ground from
// local time; History and sheets stay flat.

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
/** Longer than the 450 ms tap guard. */
const GUARD = 500;
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

test.use({ timezoneId: "Europe/London" });

/** A December day in London, where local time is UTC. */
const at = (time: string) => new Date(`2026-12-06T${time}Z`);

const screen = (page: Page) => page.locator("main.timer-screen");

async function openAt(page: Page, time: Date) {
  await page.clock.install({ time: time.getTime() - HOUR });
  await page.clock.pauseAt(time);
  await page.goto("/");
  await expect(page.locator(".timer-primary")).toBeVisible();
}

/** The ground's colour stops as hex, from the computed background. */
function stops(page: Page): Promise<string[]> {
  return screen(page).evaluate((main) => {
    const hex = (n: number) => Math.round(n).toString(16).padStart(2, "0");
    const image = getComputedStyle(main).backgroundImage;
    return [...image.matchAll(/rgb\((\d+), (\d+), (\d+)\)|color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)\)/g)].map((m) =>
      m[1] !== undefined
        ? `#${hex(+m[1])}${hex(+m[2])}${hex(+m[3])}`
        : `#${hex(+m[4] * 255)}${hex(+m[5] * 255)}${hex(+m[6] * 255)}`,
    );
  });
}

/** The middle stop's position on a three-stop ground. */
const middleAt = (page: Page) =>
  screen(page).evaluate((main) => getComputedStyle(main).backgroundImage.match(/[\d.]+%/g)?.[1]);

/** The ground's colours within one step per channel (color-mix may round either way), and its middle. */
async function expectGround(page: Page, expected: string[], middle: string) {
  const actual = await stops(page);
  expect(actual).toHaveLength(expected.length);
  actual.forEach((colour, i) => {
    for (const c of [1, 3, 5]) {
      const step = Math.abs(parseInt(colour.slice(c, c + 2), 16) - parseInt(expected[i].slice(c, c + 2), 16));
      expect(step, `${colour} against ${expected[i]}`).toBeLessThanOrEqual(1);
    }
  });
  if (expected.length === 3) expect(await middleAt(page)).toBe(middle);
}

const isMac = (page: Page) => page.evaluate(() => navigator.userAgent.includes("Macintosh"));

test.describe("light scheme", () => {
  test.use({ colorScheme: "light" });

  test("takes the stop for the local time", async ({ page }) => {
    await openAt(page, at("22:00:00"));
    const mac = await isMac(page);
    // Night: the three-stop gradient on iPhone; on the Mac, from bg to the tint.
    expect(await stops(page)).toEqual(mac ? ["#ece9e4", "#e3e3ea"] : ["#e3e3ea", "#e8e7e9", "#ece9e6"]);
  });

  test("mixes the two stops it sits between", async ({ page }) => {
    // 11:00 is halfway from morning (08:00) to afternoon (14:00).
    await openAt(page, at("11:00:00"));
    await expect(screen(page)).toHaveAttribute("data-from", "morning");
    await expect(screen(page)).toHaveAttribute("data-to", "afternoon");
    // Morning #f4e6d6 · #efe9e0 45% · #ece9e4 and afternoon #eae5dc · #ece8e2 50% · #f0e2d3, half and half.
    await expectGround(page, (await isMac(page)) ? ["#ece9e4", "#f2e4d5"] : ["#efe6d9", "#eee9e1", "#eee6dc"], "47.5%");
  });

  test("changes at most once a minute, with no animation", async ({ page }) => {
    // From 05:00 night moves to morning, one hundredth every 1.8 minutes.
    await openAt(page, at("05:00:20"));
    await expect(screen(page)).toHaveAttribute("data-from", "night");
    await expect(screen(page)).toHaveAttribute("data-to", "morning");
    const ground = () => screen(page).evaluate((main) => getComputedStyle(main).backgroundImage);
    const first = await ground();
    expect(await screen(page).evaluate((main) => getComputedStyle(main).transitionDuration)).toBe("0s");
    await page.clock.runFor(39 * SECOND);
    expect(await ground()).toBe(first);
    // 05:01:05: a new minute, and the ground has moved toward morning.
    await page.clock.runFor(6 * SECOND);
    await expect.poll(ground).not.toBe(first);
  });

  test("History stays on the flat ground", async ({ page }) => {
    await openAt(page, at("20:00:00"));
    await page.getByRole("button", { name: "History", exact: true }).click();
    const history = page.getByRole("dialog", { name: "History" });
    await expect
      .poll(async () => {
        await page.clock.runFor(100);
        return history.isVisible();
      })
      .toBe(true);
    const ground = await history.evaluate((dialog) => {
      const style = getComputedStyle(dialog);
      return [style.backgroundImage, style.backgroundColor];
    });
    expect(ground).toEqual(["none", "rgb(236, 233, 228)"]);
  });

  test("sheets stay on the flat surface", async ({ page }) => {
    await openAt(page, at("20:00:00"));
    await page.getByRole("button", { name: /^Break 1\/\d of Focus$/ }).click();
    const sheet = page.getByRole("dialog", { name: "Break length" });
    await expect(sheet).toBeVisible();
    const ground = await sheet.evaluate((dialog) => {
      const style = getComputedStyle(dialog);
      return [style.backgroundImage, style.backgroundColor];
    });
    expect(ground).toEqual(["none", "rgb(246, 244, 240)"]);
  });
});

test.describe("dark scheme", () => {
  test.use({ colorScheme: "dark" });

  test("takes the dark stop for the local time", async ({ page }) => {
    await openAt(page, at("22:00:00"));
    const mac = await isMac(page);
    expect(await stops(page)).toEqual(mac ? ["#161514", "#111218"] : ["#111218", "#141414", "#191614"]);
  });

  test("mixes the dark stops, with their own middles", async ({ page }) => {
    // Dark morning #2a211b · #1a1816 50% · #161514 and afternoon #1b1a18 · #171615 55% · #241b15, half and half.
    await openAt(page, at("11:00:00"));
    await expectGround(page, (await isMac(page)) ? ["#161514", "#271e18"] : ["#221d19", "#191715", "#1d1814"], "52.5%");
  });
});

for (const scheme of ["light", "dark"] as const) {
  test(`has no axe violations at night, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await openAt(page, at("23:30:00"));
    await page.clock.resume();
    const start = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
    expect(start.violations, "start screen").toEqual([]);
    await page.locator(".timer-primary").click();
    await page.waitForTimeout(GUARD);
    await expect(page.locator(".timer-primary")).toHaveText("Take a break");
    const running = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
    expect(running.violations, "running Focus").toEqual([]);
  });
}

test.describe("status bar", () => {
  const themeColours = (page: Page) =>
    page.locator('meta[name="theme-color"]').evaluateAll((metas) => metas.map((m) => (m as HTMLMetaElement).content));

  test("each scheme's colour is that scheme's top of the ground", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await openAt(page, at("11:00:00"));
    if (await isMac(page)) {
      // The Mac's title bar keeps bg, as its ground does.
      expect(new Set(await themeColours(page))).toEqual(new Set(["#ece9e4", "#161514"]));
      return;
    }
    // Each scheme's meta carries that scheme's top colour, within the one step color-mix may round,
    // whichever scheme is showing: iOS renders the app in the other appearance too.
    const near = (colour: string, top: string) => {
      for (const c of [1, 3, 5]) {
        const step = Math.abs(parseInt(colour.slice(c, c + 2), 16) - parseInt(top.slice(c, c + 2), 16));
        expect(step, `${colour} against ${top}`).toBeLessThanOrEqual(1);
      }
    };
    await expect.poll(async () => (await themeColours(page))[0]).not.toBe("#ece9e4");
    const [light, dark] = await themeColours(page);
    near(light, (await stops(page))[0]);
    await page.emulateMedia({ colorScheme: "dark" });
    await expect.poll(async () => (await stops(page))[0]).toMatch(/^#[0-3]/);
    near(dark, (await stops(page))[0]);
    expect(await themeColours(page)).toEqual([light, dark]);
    // Ten minutes on, the ground has moved toward afternoon, and both metas with it.
    await page.clock.runFor(10 * MINUTE);
    await expect.poll(async () => (await themeColours(page))[1]).not.toBe(dark);
    near((await themeColours(page))[1], (await stops(page))[0]);
    expect((await themeColours(page))[0]).not.toBe(light);
  });
});
