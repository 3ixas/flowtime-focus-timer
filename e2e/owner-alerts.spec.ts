import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, type Request, test } from "@playwright/test";
import type { AlertLog, LoggedAlert } from "../src/lib/alert-log";

// The owner Alert page (#47): /alerts asks the owner-only route with the
// device's signed-in account and lists what it answers; anyone else sees not
// found. The route itself (who is the owner, what it reads) is tested against
// a local Supabase; here it is answered by the test.

const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
const TOKEN = "owner-access-token";

test.use({ timezoneId: "Europe/London", serviceWorkers: "block" });

const alert = (fields: Partial<LoggedAlert>): LoggedAlert => ({
  kind: "breakEnd",
  scheduledAt: "2026-12-10T14:32:00.000Z",
  sentAt: null,
  latenessMs: null,
  result: "sent",
  statuses: [],
  ...fields,
});

const LOG: AlertLog = {
  days: 7,
  count: 5,
  counts: { sent: 2, cancelled: 1, failed: 1, scheduled: 0, notSent: 1 },
  p95Ms: 1240,
  alerts: [
    alert({ kind: "checkIn", scheduledAt: "2026-12-10T16:05:00.000Z", sentAt: "2026-12-10T16:05:01.240Z", latenessMs: 1240 }),
    alert({ scheduledAt: "2026-12-10T14:32:00.000Z", sentAt: "2026-12-10T14:32:00.800Z", latenessMs: 800 }),
    alert({ scheduledAt: "2026-12-09T11:10:00.000Z", result: "cancelled" }),
    alert({
      kind: "test",
      scheduledAt: "2026-12-08T09:00:10.000Z",
      sentAt: "2026-12-08T09:00:12.100Z",
      latenessMs: 2100,
      result: "failed",
      statuses: [410],
    }),
    alert({ scheduledAt: "2026-12-07T20:45:00.000Z", result: "notSent" }),
  ],
  complete: true,
};

const EMPTY: AlertLog = {
  days: 1,
  count: 0,
  counts: { sent: 0, cancelled: 0, failed: 0, scheduled: 0, notSent: 0 },
  p95Ms: null,
  alerts: [],
  complete: true,
};

/** Signs this browser's device in as an account, as Settings → Account leaves it. */
async function signedIn(page: Page) {
  await page.evaluate(
    (token) =>
      new Promise<void>((resolve, reject) => {
        const opening = indexedDB.open("flowtime");
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const db = opening.result;
          const tx = db.transaction("device", "readwrite");
          tx.objectStore("device").put(
            {
              offered: true,
              on: false,
              identity: { accessToken: token, refreshToken: "refresh", expiresAt: Date.now() + 3_600_000, email: "owner@example.com" },
            },
            "alerts",
          );
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    TOKEN,
  );
}

/** Answers the owner route: `answer` gives the status and body for each request. */
async function ownerRoute(page: Page, answer: (request: Request) => { status: number; body: object }) {
  const requests: Request[] = [];
  await page.route("**/api/owner/alerts**", async (route) => {
    requests.push(route.request());
    const { status, body } = answer(route.request());
    await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  });
  return requests;
}

async function expectNoAxeViolations(page: Page, state: string) {
  const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  expect(results.violations, `axe violations: ${state}`).toEqual([]);
}

const notFoundText = (page: Page) => page.getByRole("heading", { name: "Page not found", level: 1 });

for (const scheme of ["light", "dark"] as const) {
  test.describe(`${scheme}`, () => {
    test.use({ colorScheme: scheme });

    test(`without an account, the page isn't there and nothing is asked, ${scheme}`, async ({ page }) => {
      const requests = await ownerRoute(page, () => ({ status: 200, body: LOG }));
      await page.goto("/alerts");
      await expect(notFoundText(page)).toBeVisible();
      await expect(page).toHaveTitle("Flowtime");
      await expect(page.getByRole("heading", { name: "Alerts" })).toHaveCount(0);
      expect(requests).toEqual([]);
      await expectNoAxeViolations(page, "not found");
    });

    test(`an address Flowtime doesn't have looks the same, ${scheme}`, async ({ page }) => {
      const response = await page.goto("/nowhere");
      expect(response?.status()).toBe(404);
      await expect(notFoundText(page)).toBeVisible();
      await expect(page).toHaveTitle("Flowtime");
      await expectNoAxeViolations(page, "unknown address");
    });

    test(`an account that isn't the owner's sees not found, ${scheme}`, async ({ page }) => {
      await page.goto("/alerts");
      await expect(notFoundText(page)).toBeVisible();
      await signedIn(page);
      const requests = await ownerRoute(page, () => ({ status: 404, body: { error: "notFound" } }));
      await page.reload();
      await expect(notFoundText(page)).toBeVisible();
      expect(requests.map((request) => request.headers().authorization)).toEqual([`Bearer ${TOKEN}`]);
      await expect(page.getByText("Late at the 95th percentile")).toHaveCount(0);
    });

    test(`the owner sees each Alert newest first, with the 95th percentile and the count, ${scheme}`, async ({ page }) => {
      await page.goto("/alerts");
      await expect(notFoundText(page)).toBeVisible();
      await signedIn(page);
      const requests = await ownerRoute(page, (request) => {
        const days = new URL(request.url()).searchParams.get("days");
        return { status: 200, body: days === "1" ? EMPTY : LOG };
      });
      await page.reload();

      await expect(page.getByRole("heading", { name: "Alerts", level: 1 })).toBeVisible();
      await expect(page).toHaveTitle("Alerts · Flowtime");
      expect(new URL(requests[0].url()).searchParams.get("days")).toBe("7");
      expect(requests[0].headers().authorization).toBe(`Bearer ${TOKEN}`);
      await expect(page.getByRole("radio", { name: "7 days" })).toBeChecked();

      const stats = page.locator("dl");
      await expect(stats.getByRole("definition").first()).toHaveText("1.2 s");
      await expect(stats.getByText("Late at the 95th percentile")).toBeVisible();
      await expect(stats.getByRole("definition").nth(1)).toHaveText("5");
      await expect(page.getByText("2 sent · 1 cancelled · 1 failed · 1 not sent")).toBeVisible();

      const rows = page.getByRole("listitem");
      await expect(rows).toHaveText([
        "Check-inSentDue 10 Dec 16:05:00 · Sent 16:05:01 · 1.2 s late",
        "Break endSentDue 10 Dec 14:32:00 · Sent 14:32:00 · 0.8 s late",
        "Break endCancelledDue 9 Dec 11:10:00",
        "TestFailed · 410Due 8 Dec 09:00:10 · Tried 09:00:12 · 2.1 s late",
        "Break endNot sentDue 7 Dec 20:45:00",
      ]);
      await expectNoAxeViolations(page, "the owner's Alerts");

      await page.getByText("24 hours").click();
      await expect(page.getByText("No Alerts in the last 24 hours.")).toBeVisible();
      await expect(stats.getByRole("definition").first()).toHaveText("None sent");
      expect(new URL(requests.at(-1)!.url()).searchParams.get("days")).toBe("1");
      await expectNoAxeViolations(page, "no Alerts in the period");
    });

    test(`past 500 Alerts the newest are listed, with the total only when the numbers are complete, ${scheme}`, async ({ page }) => {
      await page.goto("/alerts");
      await expect(notFoundText(page)).toBeVisible();
      await signedIn(page);
      await ownerRoute(page, (request) => {
        const capped = new URL(request.url()).searchParams.get("days") === "30";
        return { status: 200, body: { ...LOG, days: capped ? 30 : 7, count: capped ? 50_000 : 1234, complete: !capped } };
      });
      await page.reload();
      await expect(page.getByText("Showing the newest 500 of 1,234.")).toBeVisible();
      await expect(page.getByText("The numbers leave out the oldest Alerts in the period.")).toHaveCount(0);
      await page.getByText("30 days").click();
      await expect(page.getByText("Showing the newest 500.", { exact: true })).toBeVisible();
      await expect(page.getByText("The numbers leave out the oldest Alerts in the period.")).toBeVisible();
      await expectNoAxeViolations(page, "capped");
    });

    test(`a failed load says so, and Try again asks again, ${scheme}`, async ({ page }) => {
      await page.goto("/alerts");
      await expect(notFoundText(page)).toBeVisible();
      await signedIn(page);
      let answers = 0;
      await ownerRoute(page, () =>
        answers++ === 0 ? { status: 503, body: { error: "unavailable" } } : { status: 200, body: { ...LOG, complete: false } },
      );
      await page.reload();
      await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toHaveText("Couldn’t load Alerts.");
      await expectNoAxeViolations(page, "load failed");
      await page.getByRole("button", { name: "Try again" }).click();
      await expect(page.getByRole("listitem")).toHaveCount(5);
      // A period past what the server reads says what the numbers cover.
      await expect(page.getByText("The numbers leave out the oldest Alerts in the period.")).toBeVisible();
    });
  });
}
