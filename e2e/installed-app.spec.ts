import { expect, test, type Page } from "@playwright/test";

const BG_LIGHT = "#ece9e4";

async function expectAppShell(page: Page) {
  // The timer works offline: the local store is on the device.
  await expect(page.getByRole("button", { name: "Start Focus" })).toBeVisible();
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(236, 233, 228)");
  // The self-hosted fonts come from the precache too.
  const loaded = await page.evaluate(async () => {
    const family = getComputedStyle(document.documentElement)
      .getPropertyValue("--font-figtree")
      .trim();
    const faces = await document.fonts.load(`500 17px ${family}`, "Flowtime");
    return faces.map((face) => face.family);
  });
  expect(loaded).toContainEqual(expect.stringMatching(/Figtree/));
}

// Records the app's calls to the storage manager. WebKit ignores assignments to
// navigator.storage itself, so the stubs go on the prototype.
async function stubStorage(page: Page, alreadyPersisted: boolean) {
  await page.addInitScript((persisted) => {
    const calls: string[] = [];
    Object.assign(window, { storageCalls: calls });
    Object.defineProperties(StorageManager.prototype, {
      persisted: {
        value: async () => {
          calls.push("persisted");
          return persisted;
        },
      },
      persist: {
        value: async () => {
          calls.push("persist");
          return true;
        },
      },
    });
  }, alreadyPersisted);
}

function storageCalls(page: Page) {
  return page.evaluate(() => (window as unknown as { storageCalls: string[] }).storageCalls);
}

test.describe("installed app", () => {
  test.use({ colorScheme: "light" });

  test("loads offline after one online visit", async ({ playwright, browserName }, testInfo) => {
    // A persistent profile, so a cold launch can quit the browser entirely and
    // start it again with the service worker and its cache still on disk.
    const profile = testInfo.outputPath("profile");
    const { baseURL, viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } =
      testInfo.project.use;
    const launch = (offline: boolean) =>
      playwright[browserName].launchPersistentContext(profile, {
        baseURL,
        viewport,
        userAgent,
        deviceScaleFactor,
        isMobile,
        hasTouch,
        colorScheme: "light",
        offline,
      });

    const online = await launch(false);
    try {
      const page = online.pages()[0] ?? (await online.newPage());
      await page.goto("/");
      // `ready` resolves once the worker is active, which is after it has
      // precached the app shell.
      await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));

      await online.setOffline(true);
      const reload = await page.reload();
      expect(reload?.fromServiceWorker()).toBe(true);
      await expectAppShell(page);
      // On Vercel, asset URLs carry ?dpl=<deployment id>; the precache must still match.
      const deployed = await page.evaluate(async () => {
        const css = document.querySelector<HTMLLinkElement>('link[rel="stylesheet"]')!.href;
        const response = await fetch(`${css}?dpl=test-deployment`);
        return response.ok;
      });
      expect(deployed).toBe(true);
    } finally {
      await online.close();
    }

    // Cold launch: the browser starts again with no network.
    const offline = await launch(true);
    try {
      const relaunched = offline.pages()[0] ?? (await offline.newPage());
      const response = await relaunched.goto("/");
      expect(response?.fromServiceWorker()).toBe(true);
      await expectAppShell(relaunched);
      // A menu command opens the same precached timer, and acts.
      const command = await relaunched.goto("/?action=start-focus");
      expect(command?.fromServiceWorker()).toBe(true);
      await expect(relaunched.locator(".timer-primary")).toHaveText("Take a break");
    } finally {
      await offline.close();
    }
  });

  test("serves the service worker uncached", async ({ request }) => {
    const response = await request.get("/serwist/sw.js");
    expect(response.headers()["cache-control"]).toBe("no-cache, no-store, must-revalidate");
    expect(response.headers()["service-worker-allowed"]).toBe("/");
  });

  test("asks the browser to keep its storage on first launch", async ({ page }) => {
    await stubStorage(page, false);
    await page.goto("/");
    await expect
      .poll(() => storageCalls(page))
      .toEqual(["persisted", "persist"]);
  });

  test("leaves storage alone once it is already persisted", async ({ page }) => {
    await stubStorage(page, true);
    await page.goto("/");
    await expect
      .poll(() => storageCalls(page))
      .toEqual(["persisted"]);
  });

  test("has a standalone manifest with the bg colours and icons", async ({ page, request }) => {
    await page.goto("/");
    const href = await page.locator('link[rel="manifest"]').getAttribute("href");
    expect(href).toBeTruthy();

    const manifest = await (await request.get(href!)).json();
    expect(manifest).toMatchObject({
      name: "Flowtime",
      short_name: "Flowtime",
      start_url: "/",
      display: "standalone",
      background_color: BG_LIGHT,
      theme_color: BG_LIGHT,
    });

    // The Dock app's File and Dock menus.
    expect(manifest.shortcuts).toEqual([
      { name: "Start Focus", url: "/?action=start-focus" },
      { name: "End Focus", url: "/?action=end-focus" },
    ]);

    expect(manifest.icons).toHaveLength(3);
    for (const icon of manifest.icons as { src: string; sizes: string; type: string }[]) {
      const response = await request.get(icon.src);
      expect(response.ok()).toBe(true);
      expect(response.headers()["content-type"]).toBe(icon.type);
      const png = await response.body();
      const [width, height] = icon.sizes.split("x").map(Number);
      // PNG IHDR: width and height as big-endian 32-bit integers at bytes 16 and 20.
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([width, height]);
    }
  });

  test("gives iPhone and Mac a Home Screen icon and name", async ({ page, request }) => {
    await page.goto("/");
    const touchIcon = page.locator('link[rel="apple-touch-icon"]');
    await expect(touchIcon).toHaveAttribute("sizes", "180x180");
    const response = await request.get((await touchIcon.getAttribute("href"))!);
    expect(response.headers()["content-type"]).toBe("image/png");
    await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute(
      "content",
      "Flowtime",
    );
  });
});
