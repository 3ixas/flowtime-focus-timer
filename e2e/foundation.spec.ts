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
      await expect(page.getByRole("button", { name: "Start Focus" })).toBeVisible();
    });

    test("has no axe violations", async ({ page }) => {
      const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
      expect(results.violations).toEqual([]);
    });

    test("draws the DESIGN.md ground and ink", async ({ page }) => {
      const body = page.locator("body");
      await expect(body).toHaveCSS("background-color", GROUND[scheme].bg);
      await expect(body).toHaveCSS("color", GROUND[scheme].ink);
      // The page is served with bg as the theme colour, which the Mac's Dock app captures; on
      // iPhone the timer then repaints it to the day light (day-light.spec.ts, status bar).
      const html = await (await page.request.get("/")).text();
      const meta = html.match(new RegExp(`<meta[^>]*media="\\(prefers-color-scheme: ${scheme}\\)"[^>]*>`))?.[0];
      expect(meta).toContain(`content="${scheme === "light" ? "#ece9e4" : "#161514"}"`);
    });
  });
}

test("sets interface text in Figtree with tabular lining figures", async ({ page }) => {
  await page.goto("/");
  const start = page.getByRole("button", { name: "Start Focus" });
  await expect(start).toHaveCSS("font-family", /Figtree/);
  await expect(start).toHaveCSS("font-variant-numeric", /lining-nums tabular-nums/);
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
