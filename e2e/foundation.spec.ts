import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

// The DESIGN.md `bg` and `ink` tokens as the browser reports them.
const GROUND = {
  light: { bg: "rgb(236, 233, 228)", ink: "rgb(30, 28, 26)" },
  dark: { bg: "rgb(22, 21, 20)", ink: "rgb(237, 234, 228)" },
} as const;

// WCAG 2.2 A and AA, plus axe's best practices.
const AXE_TAGS = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22aa",
  "best-practice",
];

for (const scheme of ["light", "dark"] as const) {
  test.describe(`${scheme} scheme`, () => {
    test.use({ colorScheme: scheme });

    test.beforeEach(async ({ page }) => {
      await page.goto("/");
      await expect(page.getByRole("heading", { level: 1, name: "Flowtime" })).toBeVisible();
    });

    test("has no axe violations", async ({ page }) => {
      const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
      expect(results.violations).toEqual([]);
    });

    test("draws the DESIGN.md ground and ink", async ({ page }) => {
      const body = page.locator("body");
      await expect(body).toHaveCSS("background-color", GROUND[scheme].bg);
      await expect(body).toHaveCSS("color", GROUND[scheme].ink);
      const themeColor = page.locator(
        `meta[name="theme-color"][media="(prefers-color-scheme: ${scheme})"]`,
      );
      await expect(themeColor).toHaveAttribute(
        "content",
        scheme === "light" ? "#ece9e4" : "#161514",
      );
    });
  });
}

test("sets interface text in Figtree with tabular lining figures", async ({ page }) => {
  await page.goto("/");
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveCSS("font-family", /Figtree/);
  await expect(heading).toHaveCSS("font-variant-numeric", /lining-nums tabular-nums/);
  const loaded = await page.evaluate(async () => {
    const family = getComputedStyle(document.documentElement)
      .getPropertyValue("--font-figtree")
      .trim();
    const faces = await document.fonts.load(`500 17px ${family}`, "Flowtime 0123456789");
    return faces.map((face) => face.family);
  });
  expect(loaded).toContainEqual(expect.stringMatching(/Figtree/));
});

test("loads Newsreader for the timer number", async ({ page }) => {
  await page.goto("/");
  const loaded = await page.evaluate(async () => {
    const family = getComputedStyle(document.documentElement)
      .getPropertyValue("--font-newsreader")
      .trim();
    const faces = await document.fonts.load(`400 108px ${family}`, "0123456789:");
    return faces.map((face) => `${face.family} ${face.style}`);
  });
  expect(loaded).toContainEqual(expect.stringMatching(/Newsreader.* normal$/));
});
