import { expect, type Frame, type Locator, type Page } from "@playwright/test";

// Layout checks shared by the Mac specs.

/**
 * Nothing on screen is cut off or covered: every visible piece of text and
 * every control lies inside the window, none overlaps another, and nothing
 * scrolls.
 */
export async function expectUnclipped(page: Page | Frame, state: string) {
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
export async function expectReachable(sheet: Locator) {
  expect(await sheet.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  for (const control of await sheet.locator("button, input").all()) {
    await control.scrollIntoViewIfNeeded();
    await expect(control).toBeInViewport({ ratio: 1 });
  }
}
