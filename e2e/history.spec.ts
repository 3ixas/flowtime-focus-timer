import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
// 13:00 in London.
const T0 = new Date("2026-12-05T13:00:00.000Z");
/** Longer than the 450 ms tap guard. */
const GUARD = 500;
/** Longer than the sheet's 200 ms close. */
const SHEET_CLOSE = 250;

const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

test.use({ timezoneId: "Europe/London" });

const primary = (page: Page) => page.locator(".timer-primary");
const quiet = (page: Page) => page.locator(".timer-quiet");
const onScreen = (page: Page) => page.locator(".timer-stage");
const history = (page: Page) => page.getByRole("dialog", { name: /^(History|Settings|Edit Session|Add a Session)$/ });
const rows = (page: Page) => history(page).locator(".history-row");
const bar = (page: Page) => history(page).locator(".history-bar");

async function openAt(page: Page, time: Date | number) {
  await page.clock.install({ time: new Date(time).getTime() - HOUR });
  await page.clock.pauseAt(time);
  await page.goto("/");
  await expect(primary(page)).toBeVisible();
}

async function tap(page: Page, label: string, slot: "primary" | "quiet" = "primary") {
  const button = slot === "primary" ? primary(page) : quiet(page);
  await expect(button).toHaveText(label);
  await button.click();
  await page.clock.runFor(GUARD);
}

/** Taps a button in History by its name, then waits out the tap guard. */
async function choose(page: Page, name: string | RegExp) {
  await history(page).getByRole("button", { name, exact: typeof name === "string" }).click();
  await page.clock.runFor(GUARD);
}

/** Its chevron in the phone layout; the Timer tab in the desktop layout (DESIGN.md, Mac). */
async function closeHistory(page: Page) {
  const chevron = history(page).getByRole("button", { name: "Close History", exact: true });
  await choose(page, (await chevron.isVisible()) ? "Close History" : "Timer");
}

async function openHistory(page: Page) {
  await page.getByRole("button", { name: "History", exact: true }).click();
  // The sheet loads on first open; React's Suspense retries run on timers.
  await expect
    .poll(async () => {
      await page.clock.runFor(100);
      return history(page).isVisible();
    })
    .toBe(true);
  await page.clock.runFor(GUARD);
  // The slide in is a CSS animation, on real time.
  await page.waitForFunction(() => document.getAnimations().length === 0);
}

/** A touch pull down on `top`, as on the Break length sheet. */
async function pullDown(page: Page, top: Locator) {
  await top.evaluate((element) => {
    const at = (type: string, y: number) =>
      element.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: "touch", clientY: y }));
    at("pointerdown", 100);
    at("pointermove", 250);
    at("pointermove", 400);
    at("pointerup", 400);
  });
  await page.clock.runFor(SHEET_CLOSE);
}

/** Ends a Focus of `focus` and starts its Break; returns once the Break runs. */
async function focusThenBreak(page: Page, focus: number) {
  await tap(page, "Start Focus");
  await page.clock.runFor(focus - GUARD);
  await tap(page, "Take a break");
  await tap(page, "Start break");
}

test("opens from the timer as a full sheet on the flat ground, and closes by its chevron or a pull down", async ({ page }) => {
  await openAt(page, T0);
  await openHistory(page);
  await expect(history(page).getByRole("heading", { name: "History" })).toBeVisible();
  await expect(history(page).getByText("Sessions appear here when a Focus ends.")).toBeVisible();
  // Full height bar the top safe area, on bg rather than the day light.
  const box = await history(page).boundingBox();
  const viewport = page.viewportSize()!;
  expect(box!.y).toBeLessThanOrEqual(10);
  expect(box!.y + box!.height).toBeCloseTo(viewport.height, 0);
  const ground = await history(page).evaluate((element) => {
    const probe = document.createElement("div");
    probe.style.color = "var(--bg)";
    document.body.append(probe);
    const bg = getComputedStyle(probe).color;
    probe.remove();
    return [getComputedStyle(element).backgroundColor, getComputedStyle(element).backgroundImage, bg];
  });
  expect(ground[0]).toBe(ground[2]);
  expect(ground[1]).toBe("none");
  // No bar with no Session running.
  await expect(bar(page)).toHaveCount(0);

  await closeHistory(page);
  await page.clock.runFor(SHEET_CLOSE);
  await expect(history(page)).toBeHidden();

  await openHistory(page);
  await pullDown(page, history(page).getByRole("heading", { name: "History" }));
  await expect(history(page)).toBeHidden();

  // The gear leads to Settings, and back.
  await openHistory(page);
  await choose(page, "Settings");
  await expect(history(page).getByRole("heading", { name: "Settings" })).toBeVisible();
  // The single-key shortcuts' switch is a Mac's alone.
  await expect(history(page).getByRole("switch", { name: /^Single-key shortcuts/ })).toHaveCount(
    test.info().project.use.isMobile ? 0 : 1,
  );
  await choose(page, "Back");
  await expect(history(page).getByRole("heading", { name: "History" })).toBeVisible();
});

test("lists Sessions newest first, each Focus followed by its Break, told apart by label", async ({ page }) => {
  await openAt(page, T0);
  await page.getByRole("textbox", { name: "Intention (optional)" }).fill("Write");
  await focusThenBreak(page, 45 * MINUTE); // 13:00–13:45, Break 13:45–13:54
  await page.clock.runFor(9 * MINUTE);
  await tap(page, "Start Focus");
  await page.clock.runFor(20 * MINUTE - GUARD);
  await tap(page, "Take a break");
  await tap(page, "End session", "quiet");

  await openHistory(page);
  await expect(history(page).getByRole("heading", { name: "Today" })).toBeVisible();
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).nth(0)).toHaveText(/^Focus13:54 – 14:1[45]20 min$/);
  await expect(rows(page).nth(1)).toHaveText("WriteFocus · 13:00 – 13:4545 min");
  // Only the first Session took its Break: it sits under its Focus, labelled.
  const items = history(page).getByRole("listitem");
  await expect(items.nth(0).getByText(/^Break/)).toHaveCount(0);
  await expect(items.nth(1)).toContainText("Break · 9 min13:45 – 13:54");
  const focusRow = await rows(page).nth(1).boundingBox();
  const breakRow = await items.nth(1).getByText("Break · 9 min").boundingBox();
  expect(breakRow!.y).toBeGreaterThan(focusRow!.y + focusRow!.height - 1);
});

test("pins the running Session's phase, time and action, and its phase returns to the timer", async ({ page }) => {
  await openAt(page, T0);
  await tap(page, "Start Focus");
  await page.clock.runFor(10 * MINUTE - GUARD);
  await openHistory(page);
  await expect(bar(page)).toContainText(/Focus\s*10:0\d/);
  await choose(page, "Take a break");
  await expect(bar(page)).toContainText(/^Break \d+ min/);
  await expect(bar(page).getByRole("button", { name: "Start break" })).toBeVisible();
  await choose(page, "Start break");
  await expect(bar(page)).toContainText(/Break\s*\d:\d\d/);
  await choose(page, /show the timer$/);
  await page.clock.runFor(SHEET_CLOSE);
  await expect(history(page)).toBeHidden();
  await expect(primary(page)).toHaveText("Back to Focus");
});

test("adds a Note on the Break offer, and edits it later from History", async ({ page }) => {
  await openAt(page, T0);
  await tap(page, "Start Focus");
  await page.clock.runFor(30 * MINUTE);
  await tap(page, "Take a break");
  const note = onScreen(page).getByRole("textbox", { name: "Note" });
  await expect(note).toHaveAttribute("placeholder", "Add a note");
  await note.fill("Good flow");
  await note.press("Enter");
  await tap(page, "Start break");

  await openHistory(page);
  await expect(rows(page).first()).toContainText("Good flow");
  await rows(page).first().click();
  await page.clock.runFor(GUARD);
  const field = history(page).getByRole("textbox", { name: "Note" });
  await expect(field).toHaveValue("Good flow");
  await field.fill("Slow start");
  await choose(page, "Save");
  await expect(rows(page).first()).toContainText("Slow start");

  await page.reload();
  await expect(primary(page)).toBeVisible();
  await openHistory(page);
  await expect(rows(page).first()).toContainText("Slow start");
});

test("saves a Note typed when Start break is tapped", async ({ page }) => {
  await openAt(page, T0);
  await tap(page, "Start Focus");
  await page.clock.runFor(30 * MINUTE);
  await tap(page, "Take a break");
  await onScreen(page).getByRole("textbox", { name: "Note" }).fill("Mid-typing");
  await tap(page, "Start break");
  await openHistory(page);
  await expect(rows(page).first()).toContainText("Mid-typing");
});

test("changes a past Focus's end, recalculating its Break only while the Break hasn't started", async ({ page }) => {
  await openAt(page, T0);
  await tap(page, "Start Focus");
  await page.clock.runFor(50 * MINUTE - GUARD);
  await tap(page, "Take a break"); // 50 min, a 10 min Break offered
  await expect(onScreen(page).getByText("10 min", { exact: true })).toBeVisible();

  await openHistory(page);
  await rows(page).first().click();
  await page.clock.runFor(GUARD);
  await choose(page, "5 minutes earlier");
  await choose(page, "5 minutes earlier");
  await expect(history(page).getByText("13:40")).toBeVisible();
  await expect(history(page).getByText("Break 8 min")).toBeVisible();
  await choose(page, "Save");
  await expect(rows(page).first()).toContainText("13:00 – 13:4040 min");
  await closeHistory(page);
  await page.clock.runFor(SHEET_CLOSE);
  await expect(onScreen(page).getByText("40 min", { exact: true })).toBeVisible();
  await expect(onScreen(page).getByText("8 min", { exact: true })).toBeVisible();
  // An end chosen in History is no tap to undo.
  await expect(onScreen(page).getByRole("button", { name: "Undo" })).toHaveCount(0);

  await tap(page, "Start break"); // 8 min, until 13:58 or so
  const until = await onScreen(page).getByText(/Break ends /).textContent();
  await openHistory(page);
  const breakRow = history(page).getByRole("listitem").first().getByText(/^Break ·/);
  const breakBefore = await breakRow.textContent();
  await rows(page).first().click();
  await page.clock.runFor(GUARD);
  await choose(page, "5 minutes earlier");
  await expect(history(page).getByText("Its Break has started, so it stays 8 min.")).toBeVisible();
  await choose(page, "Save");
  await expect(rows(page).first()).toContainText("13:00 – 13:3535 min");
  await expect(breakRow).toHaveText(breakBefore!);
  await closeHistory(page);
  await page.clock.runFor(SHEET_CLOSE);
  await expect(onScreen(page).getByText(until!)).toBeVisible();
});

test("deletes a Session, and deleting the running one returns to the start screen", async ({ page }) => {
  await openAt(page, T0);
  await page.getByRole("textbox", { name: "Intention (optional)" }).fill("Keep");
  await tap(page, "Start Focus");
  await page.clock.runFor(30 * MINUTE);
  await tap(page, "Take a break");
  await tap(page, "End session", "quiet");
  await tap(page, "Start Focus");
  await page.clock.runFor(20 * MINUTE);
  await tap(page, "Take a break");

  await openHistory(page);
  await expect(rows(page)).toHaveCount(2);
  await rows(page).first().click();
  await page.clock.runFor(GUARD);
  await choose(page, "Delete Session");
  await expect(history(page).getByText("Delete this Session?")).toBeVisible();
  await choose(page, "Delete");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText("Keep");
  await expect(bar(page)).toHaveCount(0);
  await closeHistory(page);
  await page.clock.runFor(SHEET_CLOSE);
  await expect(primary(page)).toHaveText("Start Focus");

  await page.reload();
  await expect(primary(page)).toBeVisible();
  await openHistory(page);
  await expect(rows(page)).toHaveCount(1);
});

test("adds a Session never started, refusing one over another Session", async ({ page }) => {
  await openAt(page, T0);
  await openHistory(page);
  await choose(page, "Add a Session");
  const form = history(page);
  await expect(form.getByLabel("Date")).toHaveValue("2026-12-05");
  await form.getByLabel("Start").fill("09:00");
  await form.getByLabel("End").fill("09:45");
  await form.getByRole("textbox", { name: "Note" }).fill("Reading");
  await choose(page, "Save");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toHaveText("Focus09:00 – 09:45Reading45 min");

  await choose(page, "Add a Session");
  await form.getByLabel("Start").fill("09:30");
  await form.getByLabel("End").fill("10:00");
  await choose(page, "Save");
  await expect(form.getByRole("alert")).toHaveText("It overlaps the Session at 09:00.");
  await form.getByLabel("End").fill("14:00");
  await form.getByLabel("Start").fill("13:30");
  await choose(page, "Save");
  await expect(form.getByRole("alert")).toHaveText("The end can’t be later than now.");
  await choose(page, "Back");

  await closeHistory(page);
  await page.clock.runFor(SHEET_CLOSE);
  await expect(onScreen(page).getByText("45 min of Focus today")).toBeVisible();
});

test("keeps the bar pinned while the rows scroll", async ({ page }) => {
  await openAt(page, T0);
  // Twelve earlier Sessions, written straight to this device's store.
  await page.evaluate(async (t0) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("flowtime");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction("sessions", "readwrite");
    for (let i = 1; i <= 12; i++) {
      const start = new Date(t0 - i * 3_600_000).toISOString();
      const end = new Date(t0 - i * 3_600_000 + 1_800_000).toISOString();
      tx.objectStore("sessions").put({
        id: `seed${i}`, focusStart: start, focusEnd: end, breakRatio: 5, breakStart: null,
        breakPlannedEnd: null, breakEnd: null, endedAt: end, checkInAnsweredAt: null, intention: null,
        note: null, tagIds: [], origin: "added", updatedAt: {}, deletedAt: null, lastSeenAt: end,
      });
    }
    await new Promise((resolve) => (tx.oncomplete = resolve));
  }, T0.getTime());
  await page.reload();
  await expect(primary(page)).toBeVisible();
  await tap(page, "Start Focus");
  await openHistory(page);
  await expect(rows(page)).toHaveCount(12);
  const before = await bar(page).boundingBox();
  const scroller = history(page).locator(".history-scroll");
  expect(await scroller.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  await scroller.evaluate((element) => element.scrollTo(0, element.scrollHeight));
  await expect(rows(page).last()).toBeInViewport();
  expect(await bar(page).boundingBox()).toEqual(before);
  expect(before!.y + before!.height).toBeGreaterThan(page.viewportSize()!.height - 60);
  await expect(bar(page).getByRole("button", { name: "Take a break" })).toBeInViewport();
});

test("says so, and keeps the edit, when another window started the Break first", async ({ page }) => {
  await openAt(page, T0);
  await tap(page, "Start Focus");
  await page.clock.runFor(30 * MINUTE);
  await tap(page, "Take a break");
  await openHistory(page);
  await rows(page).first().click();
  await page.clock.runFor(GUARD);

  const other = await page.context().newPage();
  await other.goto("/");
  await expect(other.locator(".timer-primary")).toHaveText("Start break");
  await page.clock.runFor(GUARD);
  await other.locator(".timer-primary").click();
  await page.clock.runFor(GUARD); // one clock for both windows
  await expect(other.locator(".timer-primary")).toHaveText("Back to Focus");

  await choose(page, "5 minutes earlier");
  await history(page).getByLabel("Note").fill("Tired");
  await choose(page, "Save");
  await expect(history(page).getByRole("alert")).toHaveText(
    "This Session changed in another window. Check it and save again.",
  );
  await expect(history(page).getByRole("heading", { name: "Edit Session" })).toBeVisible();
  await expect(history(page).getByText(/^Its Break has started, so it stays \d+ min\.$/)).toBeVisible();
  // The end and the Note were one edit, refused together. Saved again from
  // what is stored, both land: the end is still before the Break's start.
  await choose(page, "Save");
  await expect(rows(page).first()).toContainText("13:00 – 13:25");
  await expect(rows(page).first()).toContainText("Tired");
});

test("saves only what was changed: a Note leaves a short Focus's end alone", async ({ page }) => {
  await openAt(page, T0);
  await tap(page, "Start Focus");
  await page.clock.runFor(10 * SECOND);
  await tap(page, "Take a break");
  await expect(quiet(page)).toHaveText("Discard");
  await openHistory(page);
  await rows(page).first().click();
  await page.clock.runFor(GUARD);
  await history(page).getByRole("textbox", { name: "Note" }).fill("Mis-tap");
  await choose(page, "Save");
  await expect(rows(page).first()).toContainText("Under 1 min");
  await closeHistory(page);
  await page.clock.runFor(SHEET_CLOSE);
  await expect(quiet(page)).toHaveText("Discard");
});

test("proposes the half hour before now, on its own day, just after midnight", async ({ page }) => {
  await openAt(page, new Date("2026-12-06T00:15:00.000Z")); // 00:15 in London
  await openHistory(page);
  await choose(page, "Add a Session");
  await expect(history(page).getByLabel("Date")).toHaveValue("2026-12-05");
  await expect(history(page).getByLabel("Start")).toHaveValue("23:45");
  await choose(page, "Save");
  await expect(history(page).getByRole("heading", { name: "Yesterday" })).toBeVisible();
  await expect(rows(page).first()).toContainText("30 min");
});

test("adds a Session across midnight to its start day", async ({ page }) => {
  await openAt(page, T0);
  await openHistory(page);
  await choose(page, "Add a Session");
  await history(page).getByLabel("Date").fill("2026-12-04");
  await history(page).getByLabel("Start").fill("23:45");
  await history(page).getByLabel("End").fill("00:15");
  await expect(history(page).getByText("30 min of Focus, ending the next day")).toBeVisible();
  await choose(page, "Save");
  await expect(history(page).getByRole("heading", { name: "Yesterday" })).toBeVisible();
  await expect(rows(page).first()).toHaveText("Focus23:45 – 00:1530 min");
});

type Span = [start: string, end: string, breakEnd?: string, tagIds?: string[]];

/**
 * Sessions written straight to this device's store: [focus start, focus end,
 * break end?, tag ids?] in local ISO times, with any tags as [id, name].
 */
async function seed(page: Page, spans: Span[], tags: [id: string, name: string, deleted?: boolean][] = []) {
  await page.evaluate(
    async ({ spans, tags }) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open("flowtime");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const tx = db.transaction(["sessions", "tags"], "readwrite");
      spans.forEach(([start, end, rest, tagIds], i) => {
        const [s, e, r] = [start, end, rest].map((t) => (t ? new Date(t).toISOString() : null));
        tx.objectStore("sessions").put({
          id: `day${i}`, focusStart: s, focusEnd: e, breakRatio: 5, breakStart: r && e, breakPlannedEnd: r,
          breakEnd: r, endedAt: r ?? e, checkInAnsweredAt: null, intention: null, note: null, tagIds: tagIds ?? [],
          origin: "added", updatedAt: {}, deletedAt: null, lastSeenAt: r ?? e,
        });
      });
      for (const [id, name, deleted] of tags) {
        const deletedAt = deleted ? new Date().toISOString() : null;
        tx.objectStore("tags").put({ id, name, updatedAt: {}, deletedAt });
      }
      await new Promise((resolve) => (tx.oncomplete = resolve));
    },
    { spans, tags },
  );
  await page.reload();
  await expect(primary(page)).toBeVisible();
}

const SPANS: Span[] = [
  ["2026-12-05T09:00", "2026-12-05T09:47", "2026-12-05T09:56"],
  ["2026-12-05T10:20", "2026-12-05T11:25"],
  ["2026-12-03T08:30", "2026-12-03T09:10"],
  ["2026-03-10T10:00", "2026-03-10T14:00"],
];
const grid = (page: Page) => history(page).getByRole("slider", { name: "Focus by day" });
const readout = (page: Page) => grid(page).locator("xpath=preceding-sibling::p[1]");
/** The centre of the dot for day `index` of 2026 (from 0, 1 January); its weeks start on Monday. */
async function dotCentre(page: Page, index: number) {
  const box = await grid(page).locator(".year-cells > i").nth(3 + index).boundingBox();
  return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
}

test("shows today's total and a timeline repeating the rows; Longest and Usual start wait for 7 days", async ({ page }) => {
  await openAt(page, T0);
  await seed(page, SPANS);
  await openHistory(page);
  await expect(history(page).getByText("of Focus today across 2 Sessions")).toBeVisible();
  await expect(history(page).getByText("1 h 52 min", { exact: true })).toBeAttached();
  // Focus on 3 days: the rhythm says what will appear, with a visible count.
  await expect(history(page).getByRole("heading", { name: "Your rhythm" })).toBeVisible();
  await expect(
    history(page).getByText("Usual start time and longest stretch appear after 7 days of Focus."),
  ).toBeVisible();
  await expect(history(page).getByText("3 of 7 days", { exact: true })).toBeVisible();
  await expect(history(page).locator(".insight-pip.bg-focus")).toHaveCount(3);
  await expect(history(page).locator("dl")).toHaveCount(0);
  // The timeline repeats today's rows: two Focus and one Break.
  const segments = history(page).locator(".bg-focus.absolute, .bg-break.absolute");
  await expect(segments).toHaveCount(3);
  const today = history(page).locator("section", { has: page.getByRole("heading", { name: "Today" }) });
  await expect(today.locator(".history-row")).toHaveCount(2);
  await expect(today.getByText(/^Break · /)).toHaveCount(1);
});

/** Focus on 8 days before T0 and on T0, tagged Deep work, and one long afternoon tagged Admin. */
const RHYTHM: Span[] = [
  ...Array.from({ length: 9 }, (_, i): Span => {
    const day = new Date(2026, 10, 27 + i).toLocaleDateString("en-CA");
    return [`${day}T09:00`, `${day}T09:50`, `${day}T10:00`, ["deep"]];
  }),
  ["2026-12-01T14:00", "2026-12-01T16:10", undefined, ["admin", "gone"]],
];
const RHYTHM_TAGS: [string, string, boolean?][] = [
  ["deep", "Deep work"],
  ["admin", "Admin"],
  ["unused", "Reading"],
  ["gone", "Errands", true],
];

test("shows the rhythm after 7 days of Focus, split by tag", async ({ page }) => {
  await openAt(page, T0);
  await seed(page, RHYTHM, RHYTHM_TAGS);
  await openHistory(page);
  // Longest and Usual start are back.
  await expect(history(page).locator("dl").first()).toHaveText("Longest50m" + "Usual start09:00");
  const rhythm = history(page).getByRole("region", { name: "Your rhythm" });
  const stats = rhythm.locator("dl").first();
  // All: 10 Focus, median 50 min, mostly at 09:00; 90 min of the 116 earned taken; one past the 2 h Check-in.
  await expect(stats).toHaveText(
    "Typical Focus50m" + "Best hours09:00 – 10:00" + "of earned Break taken78%" + "Focus past the Check-in1 of 10",
  );
  await expect(rhythm.getByRole("heading", { name: "Typical Focus by time of day" })).toBeVisible();
  await expect(rhythm.locator("dl").nth(1)).toHaveText("Morning50m");

  // Only live tags on a Session are offered: not Reading (on none), nor Errands (deleted).
  const split = rhythm.getByRole("group", { name: "Split by tag" });
  await expect(split.getByRole("radio")).toHaveCount(3);
  await expect(split.getByRole("radio", { name: "All" })).toBeChecked();
  await expect(split.getByRole("radio", { name: "Reading" })).toHaveCount(0);
  await expect(split.getByRole("radio", { name: "Errands" })).toHaveCount(0);

  await split.getByText("Deep work").click();
  await expect(split.getByRole("radio", { name: "Deep work" })).toBeChecked();
  await expect(stats).toHaveText(
    "Typical Focus50m" + "Best hours09:00 – 10:00" + "of earned Break taken100%" + "Focus past the Check-in0 of 9",
  );

  await split.getByText("Admin").click();
  await expect(rhythm.getByText("Insights for this tag appear after 7 days of Focus with it.")).toBeVisible();
  await expect(rhythm.getByText("1 of 7 days", { exact: true })).toBeVisible();
  await expect(rhythm.locator("dl")).toHaveCount(0);
});

test("shows the year as a dot grid with a visible total, inspectable by keyboard, hover and touch", async ({ page }) => {
  await openAt(page, T0);
  await seed(page, SPANS);
  await openHistory(page);
  await expect(history(page).getByRole("heading", { name: "This year · 3 days of Focus" })).toBeVisible();
  await expect(grid(page)).toHaveAccessibleDescription(
    "3 days of Focus in 2026, 6 h 32 min in all. Most in March: 4 h 00 min. Longest day: Tue 10 Mar, 4 h 00 min.",
  );
  await expect(grid(page).locator(".year-cells > i")).toHaveCount(3 + 365);
  // It fits the sheet: no sideways scroll.
  const scroller = history(page).locator(".history-scroll");
  expect(await scroller.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);

  // Keyboard: today first, then by day and by week, never past today.
  await grid(page).focus();
  await expect(readout(page)).toHaveText("Sat 5 Dec · 1 h 52 min of Focus");
  await expect(grid(page)).toHaveAttribute("aria-valuetext", "Sat 5 Dec · 1 h 52 min of Focus");
  await page.keyboard.press("ArrowUp");
  await expect(readout(page)).toHaveText("Fri 4 Dec · No Focus");
  await page.keyboard.press("ArrowUp");
  await expect(readout(page)).toHaveText("Thu 3 Dec · 40 min of Focus");
  await page.keyboard.press("ArrowRight");
  await expect(readout(page)).toHaveText("Sat 5 Dec · 1 h 52 min of Focus");
  await page.keyboard.press("ArrowLeft");
  await expect(readout(page)).toHaveText("Sat 28 Nov · No Focus");
  await page.keyboard.press("Home");
  await expect(readout(page)).toHaveText("Thu 1 Jan · No Focus");
  // The day inspected has an ink outline.
  const outline = grid(page).locator(".year-active > i");
  const ink = await page.evaluate(() => getComputedStyle(document.body).color);
  await expect(outline).toHaveCSS("outline-color", ink);
  await expect(outline).toHaveCSS("outline-style", "solid");
  await grid(page).blur();
  await expect(readout(page)).toHaveText("");
  await expect(outline).toHaveCount(0);

  // Hover, as on the Mac.
  const march10 = await dotCentre(page, 68);
  await page.mouse.move(march10.x, march10.y);
  await expect(readout(page)).toHaveText("Tue 10 Mar · 4 h 00 min of Focus");
  await page.mouse.move(5, 5);
  await expect(readout(page)).toHaveText("");

  // Press and drag, as on iPhone: the readout follows the finger and stays after it lifts.
  const december3 = await dotCentre(page, 336);
  await grid(page).evaluate(
    (element, points) => {
      const at = (type: string, { x, y }: { x: number; y: number }) =>
        element.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 9, pointerType: "touch", clientX: x, clientY: y }));
      at("pointerdown", points[0]);
      at("pointermove", points[1]);
      at("pointerup", points[1]);
    },
    [march10, december3],
  );
  await expect(readout(page)).toHaveText("Thu 3 Dec · 40 min of Focus");
  await expect(outline).toHaveCount(1);
  // A touch that isn't pressed doesn't scrub.
  await grid(page).evaluate((element, { x, y }) => {
    element.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 9, pointerType: "touch", clientX: x, clientY: y }));
  }, march10);
  await expect(readout(page)).toHaveText("Thu 3 Dec · 40 min of Focus");
});

for (const scheme of ["light", "dark"] as const) {
  test(`has no axe violations in the rhythm, ready and split by a tag not yet ready, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await openAt(page, T0);
    await seed(page, RHYTHM, RHYTHM_TAGS);
    await openHistory(page);
    const check = async (state: string) => {
      await page.clock.resume();
      const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
      expect(results.violations, state).toEqual([]);
      await page.clock.pauseAt((await page.evaluate(() => Date.now())) + SECOND);
    };
    await check("the rhythm, all Sessions");
    await history(page).getByRole("group", { name: "Split by tag" }).getByText("Admin").click();
    await expect(history(page).getByText("1 of 7 days", { exact: true })).toBeVisible();
    await check("the rhythm, split by a tag on 1 day");
  });

  test(`has no axe violations in History, its views and the Break offer's Note, ${scheme}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ colorScheme: scheme });
    await openAt(page, T0);
    const check = async (state: string) => {
      await page.clock.runFor(GUARD);
      await page.waitForFunction(() => document.getAnimations().length === 0);
      // axe runs on timers: let the clock run for it, then pause it again.
      await page.clock.resume();
      const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
      expect(results.violations, state).toEqual([]);
      await page.clock.pauseAt((await page.evaluate(() => Date.now())) + SECOND);
    };
    await openHistory(page);
    await check("History with no Sessions yet");
    await closeHistory(page);
    await page.clock.runFor(SHEET_CLOSE);
    await page.getByRole("textbox", { name: "Intention (optional)" }).fill("Draft the review");
    await focusThenBreak(page, 45 * MINUTE);
    await page.clock.runFor(9 * MINUTE);
    await tap(page, "Start Focus");
    await page.clock.runFor(20 * MINUTE);
    await tap(page, "Take a break");
    await onScreen(page).getByRole("textbox", { name: "Note" }).fill("Tired by the end");
    await expect(onScreen(page).last()).toHaveAttribute("data-stage", "in");
    await check("break offer with a Note");

    await openHistory(page);
    await check("History with rows and the running bar");
    await history(page).getByRole("slider", { name: "Focus by day" }).focus();
    await check("inspecting a day of the year");
    await rows(page).last().click();
    await check("editing a Session");
    await choose(page, "Delete Session");
    await check("confirming a delete");
    await choose(page, "Back");
    await choose(page, "Add a Session");
    await history(page).getByLabel("Start").fill("13:10");
    await history(page).getByLabel("End").fill("13:20");
    await choose(page, "Save");
    await expect(history(page).getByRole("alert")).not.toBeEmpty();
    await check("adding a Session, refused");
    await choose(page, "Back");
    await choose(page, "Settings");
    await check("Settings");
  });
}
