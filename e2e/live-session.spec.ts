import AxeBuilder from "@axe-core/playwright";
import { type Browser, type BrowserContext, expect, type Page, test, type WebSocketRoute } from "@playwright/test";

// Live Session on every device (#45): two windows signed in to one account,
// each its own device (its own store). A Focus started or ended on one shows
// on the other within 2 seconds, through Realtime; a second device about to
// start a Focus finds the running one instead; two Focuses started offline
// end in one, the device that syncs second asking which to keep.
//
// Supabase is answered here: the records under the one-running rule (its SQL
// has its own tests against a local Supabase) and Realtime's socket, which
// announces each push on the account's topic as the database does.
//
// Needs a build made with the stand-in configuration in e2e/alerts.env (CI
// builds with it): without it the build has no Supabase to sync with.

const SUPABASE = "https://supabase.test";
const EMAIL = "owner@example.com";
const ACCOUNT_ID = "6f0c3d2e-0000-4000-8000-000000000001";
const TOPIC = `realtime:records:${ACCOUNT_ID}`;
/** Longer than the 450 ms tap guard. */
const GUARD = 500;
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

test.use({ timezoneId: "Europe/London", serviceWorkers: "block" });
test.skip(!process.env.E2E_ALERTS, "Build with e2e/alerts.env and set E2E_ALERTS=1");

/** An access token as Supabase Auth issues them: a JWT naming the account. */
const jwt = (claims: object) =>
  ["{\"alg\":\"HS256\"}", JSON.stringify(claims), "signature"].map((part) => Buffer.from(part).toString("base64url")).join(".");
const ACCOUNT_TOKEN = jwt({ sub: ACCOUNT_ID, is_anonymous: false });

const primary = (page: Page) => page.locator(".timer-primary");
const quiet = (page: Page) => page.locator(".timer-quiet");
const conflict = (page: Page) => page.getByRole("dialog", { name: /^A Focus was already running on/ });

interface Held {
  kind: string;
  id: string;
  fields: Record<string, unknown>;
  stamps: Record<string, string>;
  seq: number;
}

const runs = (record: Pick<Held, "kind" | "fields">) =>
  record.kind === "session" && record.fields.endedAt == null && record.fields.deletedAt == null;

/** The account on the server: its records, one Session running at most, and the windows listening. */
class Account {
  records: Held[] = [];
  private listening = new Map<WebSocketRoute, string>();
  /** Windows whose Realtime hears nothing (the socket stays up). */
  deaf = new Set<string>();
  /** Deleted (#46): Supabase Auth no longer knows it. */
  deleted = false;

  /** Deletes the account, as DELETE /api/account does: its records go, and its topic hears 'deleted'. */
  delete() {
    this.deleted = true;
    this.records = [];
    this.announce("deleted");
  }

  /** Takes a push as push_records does: a Session that would run beside another is refused, by id. */
  push(changes: Held[]): string[] {
    const take = (change: Held) => {
      const index = this.records.findIndex((held) => held.kind === change.kind && held.id === change.id);
      if (runs(change) && this.records.some((held) => held.id !== change.id && runs(held))) return false;
      const next = { ...change, seq: Math.max(0, ...this.records.map((held) => held.seq)) + 1 };
      if (index === -1) this.records.push(next);
      else this.records[index] = next;
      return true;
    };
    const waiting = changes.filter((change) => !take(change));
    const refused = waiting.filter((change) => !take(change)).map((change) => change.id);
    if (refused.length < changes.length) this.announce();
    return refused;
  }

  running() {
    return this.records.filter(runs);
  }

  /** Realtime's socket for one window: joins, heartbeats, and the account's topic. */
  listen(socket: WebSocketRoute, window: string) {
    socket.onMessage((message) => {
      const [joinRef, ref, topic, event] = JSON.parse(String(message)) as [string | null, string | null, string, string, unknown];
      const reply = (response: object = {}) => socket.send(JSON.stringify([joinRef, ref, topic, "phx_reply", { status: "ok", response }]));
      if (event === "heartbeat") return reply();
      if (event === "phx_join") {
        if (topic === TOPIC) this.listening.set(socket, window);
        return reply();
      }
      if (event === "phx_leave") {
        this.listening.delete(socket);
        return reply();
      }
    });
    socket.onClose(() => this.listening.delete(socket));
  }

  private announce(event = "changed") {
    for (const [socket, window] of this.listening) {
      if (this.deaf.has(window)) continue;
      socket.send(JSON.stringify([null, null, TOPIC, "broadcast", { type: "broadcast", event, payload: {} }]));
    }
  }
}

/** A window signed in to the account, on its own device. */
async function device(browser: Browser, account: Account, name: string): Promise<{ page: Page; context: BrowserContext }> {
  const { use } = test.info().project;
  const context = await browser.newContext({
    baseURL: use.baseURL,
    storageState: use.storageState,
    viewport: use.viewport,
    userAgent: use.userAgent,
    deviceScaleFactor: use.deviceScaleFactor,
    isMobile: use.isMobile,
    hasTouch: use.hasTouch,
    timezoneId: "Europe/London",
    serviceWorkers: "block",
  });
  await context.addInitScript(() => localStorage.setItem("flowtime.loginItemOffered", "1"));
  await context.route(`${SUPABASE}/**`, async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.headers().authorization !== `Bearer ${ACCOUNT_TOKEN}`) return route.fulfill({ status: 401, json: {} });
    if (path === "/auth/v1/user") {
      if (account.deleted) return route.fulfill({ status: 403, json: { code: 403, error_code: "user_not_found" } });
      return route.fulfill({ json: { id: ACCOUNT_ID, email: EMAIL, is_anonymous: false } });
    }
    if (path === "/rest/v1/rpc/push_records") return route.fulfill({ json: account.push(request.postDataJSON().changes as Held[]) });
    if (path === "/rest/v1/records") {
      const after = Number(/^gt\.(\d+)$/.exec(new URL(request.url()).searchParams.get("seq") ?? "")?.[1] ?? 0);
      return route.fulfill({ json: account.records.filter((held) => held.seq > after).sort((a, b) => a.seq - b.seq) });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  await context.route("**/api/**", (route) => route.fulfill({ json: { ok: true } }));
  await context.routeWebSocket(/\/realtime\/v1\/websocket/, (socket) => account.listen(socket, name));

  const page = await context.newPage();
  // Real time, which a test can run forward.
  await page.clock.install();
  await page.goto("/");
  await expect(primary(page)).toBeVisible();
  // Signed in, Alerts off and their offer answered.
  await page.evaluate(
    ({ identity }) =>
      new Promise<void>((resolve, reject) => {
        const opening = indexedDB.open("flowtime");
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const db = opening.result;
          const put = db
            .transaction("device", "readwrite")
            .objectStore("device")
            .put({ offered: true, on: false, turnedOff: true, identity, focusStep: true }, "alerts");
          put.onsuccess = () => {
            db.close();
            resolve();
          };
          put.onerror = () => reject(put.error);
        };
      }),
    { identity: { accessToken: ACCOUNT_TOKEN, refreshToken: "account-refresh", expiresAt: Date.now() + 24 * 3_600_000, email: EMAIL } },
  );
  await page.reload();
  await expect(primary(page)).toHaveText("Start Focus");
  return { page, context };
}

async function tap(page: Page, label: string, slot: "primary" | "quiet" = "primary") {
  const button = slot === "primary" ? primary(page) : quiet(page);
  await expect(button).toHaveText(label);
  await button.click();
  await page.waitForTimeout(GUARD);
}

/** Two windows on one account, each listening, neither running anything. */
async function twoDevices(browser: Browser) {
  const account = new Account();
  const first = await device(browser, account, "first");
  const second = await device(browser, account, "second");
  return { account, first, second };
}

test("a Focus started on one window shows on the other within 2 seconds, and so does its end", async ({ browser }) => {
  const { account, first, second } = await twoDevices(browser);
  try {
    // Timed from the tap on the first window to the second showing it.
    let tapped = Date.now();
    await primary(first.page).click();
    await expect(primary(second.page)).toHaveText("Take a break", { timeout: 2000 });
    expect(Date.now() - tapped).toBeLessThan(2000);
    await first.page.waitForTimeout(GUARD);
    expect(account.running()).toHaveLength(1);

    // A Focus this short would be discarded; this one ran half an hour.
    await first.page.clock.fastForward("30:00");
    await tap(first.page, "Take a break");
    await expect(quiet(first.page)).toHaveText("End session");
    tapped = Date.now();
    await quiet(first.page).click();
    await expect(primary(second.page)).toHaveText("Start Focus", { timeout: 2000 });
    expect(Date.now() - tapped).toBeLessThan(2000);
    expect(account.running()).toHaveLength(0);
  } finally {
    await Promise.all([first.context.close(), second.context.close()]);
  }
});

test("a window about to start a Focus finds the one already running, and shows it instead", async ({ browser }) => {
  const { account, first, second } = await twoDevices(browser);
  try {
    // The second window hears nothing live: only the check before starting finds the Focus.
    account.deaf.add("second");
    await tap(first.page, "Start Focus");
    await expect.poll(() => account.running().length).toBe(1);
    await expect(primary(second.page)).toHaveText("Start Focus");

    await tap(second.page, "Start Focus");

    await expect(primary(second.page)).toHaveText("Take a break");
    expect(account.running()).toHaveLength(1);
    await second.page.waitForTimeout(1500);
    expect(account.running()).toHaveLength(1);
    await expect(conflict(second.page)).toHaveCount(0);
  } finally {
    await Promise.all([first.context.close(), second.context.close()]);
  }
});

test("an Intention typed for a Focus that gives way to the one already running is kept for the next", async ({ browser }) => {
  const { account, first, second } = await twoDevices(browser);
  try {
    const field = second.page.getByRole("textbox", { name: "Intention (optional)" });
    account.deaf.add("second");
    await tap(first.page, "Start Focus");
    await expect.poll(() => account.running().length).toBe(1);
    await field.fill("Draft the quarterly review");
    await tap(second.page, "Start Focus");

    // The other device's Focus shows, without the Intention: it wasn't typed for that one.
    await expect(primary(second.page)).toHaveText("Take a break");
    await expect(second.page.getByRole("button", { name: "Add an intention" })).toBeVisible();

    await second.page.clock.fastForward("10:00");
    await tap(second.page, "Take a break");
    await tap(second.page, "End session", "quiet");
    await expect(field).toHaveValue("Draft the quarterly review");

    // Now it starts a Focus, and the field is empty after it.
    await expect.poll(() => account.running().length).toBe(0);
    await tap(second.page, "Start Focus");
    await expect(second.page.getByRole("button", { name: "Draft the quarterly review" })).toBeVisible();
    await second.page.clock.fastForward("10:00");
    await tap(second.page, "Take a break");
    await tap(second.page, "End session", "quiet");
    await expect(field).toHaveValue("");
  } finally {
    await Promise.all([first.context.close(), second.context.close()]);
  }
});

for (const keep of ["that", "this"] as const) {
  test(`two Focuses started offline end in one: the window that syncs second asks once, keep ${keep} one`, async ({ browser }) => {
    const { account, first, second } = await twoDevices(browser);
    try {
      await first.context.setOffline(true);
      await second.context.setOffline(true);
      await tap(first.page, "Start Focus");
      // A minute apart is too slow for a test; a second apart orders them the same way.
      await first.page.waitForTimeout(1000);
      await tap(second.page, "Start Focus");

      await first.context.setOffline(false);
      await expect.poll(() => account.running().length).toBe(1);
      const [earlier] = account.running();
      await second.context.setOffline(false);

      const sheet = conflict(second.page);
      await expect(sheet).toBeVisible();
      // A question that appears takes no tap for the 450 ms guard.
      await second.page.waitForTimeout(GUARD);
      const since = new Date(earlier.fields.focusStart as string).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
      await expect(sheet.getByRole("heading")).toHaveText(new RegExp(`^A Focus was already running on your (iPhone|Mac) from ${since}$`));
      // The earlier start is the one to keep by default: its button comes first.
      await expect(sheet.getByRole("button")).toHaveText(["Keep that one", "Keep this one"]);
      expect(account.running().map((held) => held.id)).toEqual([earlier.id]);

      if (keep === "that") {
        for (const scheme of ["light", "dark"] as const) {
          await second.page.emulateMedia({ colorScheme: scheme });
          const results = await new AxeBuilder({ page: second.page }).withTags(AXE_TAGS).analyze();
          expect(results.violations, `axe violations: the conflict sheet, ${scheme}`).toEqual([]);
        }
      }

      await sheet.getByRole("button", { name: keep === "that" ? "Keep that one" : "Keep this one" }).click();
      await expect(sheet).toBeHidden();

      // One Session runs, on both windows and on the server; the other is discarded.
      const settled = () => {
        const running = account.running();
        return running.length === 1 && (running[0].id === earlier.id) === (keep === "that");
      };
      await expect.poll(settled).toBe(true);
      const [kept] = account.running();
      await expect(primary(first.page)).toHaveText("Take a break");
      await expect(primary(second.page)).toHaveText("Take a break");
      const discarded = account.records.filter((held) => held.kind === "session" && held.id !== kept.id);
      expect(discarded.map((held) => held.fields.deletedAt)).not.toContain(null);
      // Asked once: nothing reopens it.
      await second.page.waitForTimeout(1500);
      await expect(sheet).toHaveCount(0);
      await expect(conflict(first.page)).toHaveCount(0);
    } finally {
      await Promise.all([first.context.close(), second.context.close()]);
    }
  });
}

/** The identity this window's device holds, if any. */
const identityOf = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<unknown>((resolve, reject) => {
        const opening = indexedDB.open("flowtime");
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const db = opening.result;
          const get = db.transaction("device").objectStore("device").get("alerts");
          get.onsuccess = () => {
            db.close();
            resolve((get.result as { identity?: unknown } | undefined)?.identity ?? null);
          };
          get.onerror = () => reject(get.error);
        };
      }),
  );

test("an account deleted elsewhere signs out every open window within 2 seconds; a running Focus stays on the device", async ({ browser }) => {
  const { account, first, second } = await twoDevices(browser);
  try {
    await tap(first.page, "Start Focus");
    await expect(primary(second.page)).toHaveText("Take a break", { timeout: 2000 });

    const deleted = Date.now();
    account.delete();
    for (const { page } of [first, second]) await expect.poll(() => identityOf(page), { timeout: 2000 }).toBeNull();
    expect(Date.now() - deleted).toBeLessThan(2000);
    // Signed out as a sign-out leaves a device: the Session still running stays with it.
    await expect(primary(first.page)).toHaveText("Take a break");
  } finally {
    await Promise.all([first.context.close(), second.context.close()]);
  }
});
