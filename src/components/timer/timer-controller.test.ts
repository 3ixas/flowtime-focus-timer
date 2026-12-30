import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openLocalStore, type LocalStore } from "@/lib/store/local-store";
import { setNote, type Session } from "@/lib/session/engine";
import { addSession, changeFocusEnd } from "@/lib/session/history";
import {
  LABEL_FADE_MS,
  STAGE_OUT_MS,
  TAP_GUARD_MS,
  RETRY_MS,
  TICK_MS,
  TimerController,
} from "./timer-controller";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const T0 = Date.parse("2026-12-05T13:00:00.000Z");

let visible = true;
const running: TimerController[] = [];

function open(store: LocalStore = openLocalStore(), { browserFrames = false } = {}) {
  const chime = { unlock: vi.fn(), play: vi.fn() };
  let ids = 0;
  const controller = new TimerController({
    store,
    chime,
    newId: () => `s${Date.now()}-${++ids}`,
    // With browserFrames, the controller's own: the frames of `window` or the Float window.
    afterPaint: browserFrames ? undefined : (callback) => setTimeout(callback, 16),
    isVisible: () => visible,
  });
  controller.start();
  running.push(controller);
  return { controller, chime, state: () => controller.getSnapshot().state };
}

/** A stand-in for the Float window: visible, with its own events and, optionally, frames. */
function floatWindow(frames?: (callback: FrameRequestCallback) => unknown): Window {
  return Object.assign(new EventTarget(), {
    closed: false,
    document: Object.assign(new EventTarget(), { visibilityState: "visible" }),
    requestAnimationFrame: frames,
  }) as unknown as Window;
}

/** Lets the local store's promises settle without moving the fake clock. */
async function settle(controller: TimerController) {
  for (let i = 0; i < 20; i++) {
    await vi.advanceTimersByTimeAsync(0);
    await controller.flushed();
  }
}

async function ready() {
  const opened = open();
  await settle(opened.controller);
  expect(opened.controller.getSnapshot().ready).toBe(true);
  return opened;
}

/** Lets pending promises run without waiting on slow writes. */
async function drain() {
  for (let i = 0; i < 20; i++) await vi.advanceTimersByTimeAsync(0);
}

/** Waits out the tap guard and the cross-fade. */
async function pause(controller: TimerController) {
  await vi.advanceTimersByTimeAsync(TAP_GUARD_MS);
  await settle(controller);
}

/** Runs a Focus of exactly `focusMs`, then taps Start break. */
async function focusThenBreak(controller: TimerController, focusMs: number) {
  controller.press("primary"); // Start Focus
  await vi.advanceTimersByTimeAsync(focusMs);
  controller.press("primary"); // Take a break
  await pause(controller);
  controller.press("primary"); // Start break
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  vi.useFakeTimers({
    now: T0,
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date", "performance"],
  });
  visible = true;
});

afterEach(() => {
  for (const controller of running.splice(0)) controller.stop();
  vi.useRealTimers();
});

describe("tap guard", () => {
  it("never starts a Break from two taps 80 ms apart on Take a break", async () => {
    const { controller, state } = await ready();
    controller.press("primary");
    await pause(controller);
    await vi.advanceTimersByTimeAsync(20 * MINUTE);

    controller.press("primary"); // Take a break
    await vi.advanceTimersByTimeAsync(80);
    controller.press("primary"); // the second tap lands on Start break
    expect(state().kind).toBe("breakOffer");

    await vi.advanceTimersByTimeAsync(TAP_GUARD_MS - 80 - 1);
    controller.press("primary");
    expect(state().kind).toBe("breakOffer");

    await vi.advanceTimersByTimeAsync(1);
    controller.press("primary");
    expect(state().kind).toBe("break");
  });

  it("guards the quiet slot too, and restarts after a state change made by the clock", async () => {
    const { controller, state } = await ready();
    await focusThenBreak(controller, 5 * MINUTE); // a 1 min Break
    await vi.advanceTimersByTimeAsync(MINUTE + TICK_MS);
    expect(state().kind).toBe("breakEnded");
    controller.press("quiet"); // End session, right as the Break ended
    expect(state().kind).toBe("breakEnded");
    await pause(controller);
    controller.press("quiet");
    expect(state().kind).toBe("start");
  });
});

describe("cross-fade", () => {
  it("fades the stage out, swaps it, then fades it in; the label follows in 150 ms", async () => {
    const { controller } = await ready();
    const snap = () => controller.getSnapshot();
    controller.press("primary");
    expect(snap()).toMatchObject({ stage: "out", labelOut: true, label: "start" });
    expect(snap().shown.kind).toBe("start");
    expect(snap().state.kind).toBe("focus");

    await vi.advanceTimersByTimeAsync(LABEL_FADE_MS);
    expect(snap()).toMatchObject({ stage: "out", labelOut: false, label: "focus" });

    await vi.advanceTimersByTimeAsync(STAGE_OUT_MS - LABEL_FADE_MS);
    expect(snap()).toMatchObject({ stage: "enter" });
    expect(snap().shown.kind).toBe("focus");

    await vi.advanceTimersByTimeAsync(16);
    expect(snap()).toMatchObject({ stage: "in", announcement: "Focus since 13:00" });
  });
});

describe("persistence", () => {
  it("writes every phase, so a reopened app lands on the current state with the right time", async () => {
    const first = await ready();
    first.controller.press("primary"); // Start Focus
    await settle(first.controller);
    first.controller.stop(); // the tab is killed

    // Short of the 2 h Check-in.
    await vi.advanceTimersByTimeAsync(HOUR + 50 * MINUTE + 7 * SECOND);
    const second = await ready();
    expect(second.state()).toMatchObject({
      kind: "focus",
      focusStart: T0,
      elapsedMs: HOUR + 50 * MINUTE + 7 * SECOND,
    });

    await pause(second.controller);
    second.controller.press("primary"); // Take a break: written at once
    await settle(second.controller);
    second.controller.stop();

    const third = await ready();
    expect(third.state()).toMatchObject({ kind: "breakOffer", breakMs: 23 * MINUTE });
    await pause(third.controller);
    third.controller.press("primary"); // Start break
    await settle(third.controller);
    third.controller.stop();

    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    const fourth = await ready();
    expect(fourth.state()).toMatchObject({ kind: "break", remainingMs: 13 * MINUTE });
  });

  it("records a Break that ran out while the app was closed, without a chime", async () => {
    const first = await ready();
    await focusThenBreak(first.controller, 10 * MINUTE); // a 2 min Break
    await settle(first.controller);
    first.controller.stop();

    await vi.advanceTimersByTimeAsync(HOUR);
    const second = await ready();
    expect(second.state().kind).toBe("breakEnded");
    expect(second.chime.play).not.toHaveBeenCalled();
    const [session] = await openLocalStore().loadSessions();
    expect(session.breakEnd).toBe(session.breakPlannedEnd);
  });
});

describe("Break end with the app open", () => {
  it("switches in place to Break ended and plays the chime once, unlocked by Start break", async () => {
    const { controller, chime, state } = await ready();
    await focusThenBreak(controller, 10 * MINUTE); // a 2 min Break
    expect(chime.unlock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(2 * MINUTE - SECOND);
    expect(state().kind).toBe("break");
    expect(chime.play).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(SECOND + TICK_MS);
    expect(state().kind).toBe("breakEnded");
    expect(chime.play).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(STAGE_OUT_MS + 16);
    expect(controller.getSnapshot()).toMatchObject({ stage: "in", label: "breakEnded" });
    expect(controller.getSnapshot().shown.kind).toBe("breakEnded");
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    expect(chime.play).toHaveBeenCalledTimes(1);
  });

  it("stays quiet with the chime turned off in Settings, and keeps that after a reopen", async () => {
    const first = await ready();
    first.controller.setSettings({ chime: false });
    await settle(first.controller);
    first.controller.stop();
    const { controller, chime, state } = await ready();
    expect(controller.getSettings().chime).toBe(false);
    await focusThenBreak(controller, 5 * MINUTE); // a 1 min Break
    await vi.advanceTimersByTimeAsync(MINUTE + TICK_MS);
    expect(state().kind).toBe("breakEnded");
    expect(chime.play).not.toHaveBeenCalled();
  });

  it("moves the running Focus's Check-in when the Check-in mark changes", async () => {
    const { controller, state } = await ready();
    controller.press("primary");
    await pause(controller);
    expect(state()).toMatchObject({ kind: "focus", checkIn: "ahead" });
    const start = (state() as { focusStart: number }).focusStart;
    controller.setSettings({ checkInMinutes: 60 });
    expect(state()).toMatchObject({ checkInAt: start + 60 * MINUTE });
    await settle(controller);
    expect((await openLocalStore().loadSettings()).checkInMinutes).toBe(60);
  });

  it("stays quiet for a Break that ends while the app is hidden", async () => {
    const { controller, chime, state } = await ready();
    await focusThenBreak(controller, 5 * MINUTE); // a 1 min Break
    visible = false;
    await vi.advanceTimersByTimeAsync(MINUTE + TICK_MS);
    expect(state().kind).toBe("breakEnded");
    expect(chime.play).not.toHaveBeenCalled();
  });

  it("chimes for a Break that ends in the Float window while the page is hidden", async () => {
    const { controller, chime, state } = await ready();
    await focusThenBreak(controller, 5 * MINUTE); // a 1 min Break
    controller.setFloat(floatWindow());
    visible = false;
    await vi.advanceTimersByTimeAsync(MINUTE + TICK_MS);
    expect(state().kind).toBe("breakEnded");
    expect(chime.play).toHaveBeenCalledTimes(1);
  });

  it("finishes the switch to Break ended in the Float window while the page is hidden", async () => {
    // A hidden page's frames never come; the Float window's do.
    const pageFrames = vi.fn();
    vi.stubGlobal("window", { requestAnimationFrame: pageFrames });
    try {
      const { controller, chime, state } = open(openLocalStore(), { browserFrames: true });
      await settle(controller);
      controller.setFloat(floatWindow((callback) => setTimeout(callback, 16)));
      await focusThenBreak(controller, 5 * MINUTE); // a 1 min Break
      visible = false;
      pageFrames.mockClear();
      await vi.advanceTimersByTimeAsync(MINUTE + TICK_MS + STAGE_OUT_MS + 100);
      expect(state().kind).toBe("breakEnded");
      expect(chime.play).toHaveBeenCalledTimes(1);
      expect(controller.getSnapshot()).toMatchObject({ stage: "in", label: "breakEnded" });
      expect(pageFrames).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("ends a switch caught waiting when the timer moves windows", async () => {
    const pageFrames = vi.fn();
    vi.stubGlobal("window", { requestAnimationFrame: pageFrames });
    try {
      const { controller } = open(openLocalStore(), { browserFrames: true });
      await settle(controller);
      controller.press("primary"); // Start Focus
      await vi.advanceTimersByTimeAsync(STAGE_OUT_MS);
      // The hidden page's frames never come: the switch waits faded in.
      expect(controller.getSnapshot().stage).toBe("enter");
      controller.setFloat(floatWindow());
      expect(controller.getSnapshot().stage).toBe("in");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("stays quiet once the Float window is closed and the page is hidden", async () => {
    const { controller, chime, state } = await ready();
    await focusThenBreak(controller, 5 * MINUTE);
    controller.setFloat(floatWindow());
    controller.setFloat(null);
    visible = false;
    await vi.advanceTimersByTimeAsync(MINUTE + TICK_MS);
    expect(state().kind).toBe("breakEnded");
    expect(chime.play).not.toHaveBeenCalled();
  });
});

/**
 * The local store with scripted timing: each read takes the next entry of
 * `reads` (delivered `delay` ms late, or failing), and every write takes `write` ms.
 */
function scriptedStore(script: {
  reads?: { delay?: number; fail?: boolean }[];
  write?: number;
  /** How many writes fail before writes succeed. */
  failWrites?: number;
}): LocalStore & { readCount: () => number } {
  const store = openLocalStore();
  const wait = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
  const reads = [...(script.reads ?? [])];
  let readCount = 0;
  let failWrites = script.failWrites ?? 0;
  return {
    readCount: () => readCount,
    // A slow read returns what was stored when it began.
    async loadSessions() {
      readCount += 1;
      const { delay, fail } = reads.shift() ?? {};
      const sessions = await store.loadSessions();
      await wait(delay);
      if (fail) throw new Error("read failed");
      return sessions;
    },
    loadSettings: () => store.loadSettings(),
    async commit(basis, sessions) {
      await wait(script.write);
      if (failWrites > 0) {
        failWrites -= 1;
        throw new Error("write failed");
      }
      return store.commit(basis, sessions);
    },
    async edit(basis, write) {
      await wait(script.write);
      if (failWrites > 0) {
        failWrites -= 1;
        throw new Error("write failed");
      }
      return store.edit(basis, write);
    },
    async saveSettings(change, now) {
      await wait(script.write);
      if (failWrites > 0) {
        failWrites -= 1;
        throw new Error("write failed");
      }
      return store.saveSettings(change, now);
    },
  };
}

describe("loading", () => {
  it("shows nothing and ignores taps until the local store has been read", async () => {
    const first = await ready();
    first.controller.press("primary"); // a Focus is running
    await settle(first.controller);
    first.controller.stop();

    const { controller, state } = open(scriptedStore({ reads: [{ delay: 2 * SECOND }] }));
    await vi.advanceTimersByTimeAsync(SECOND); // four ticks during a slow cold read
    expect(controller.getSnapshot().ready).toBe(false);
    controller.press("primary");
    await vi.advanceTimersByTimeAsync(3 * SECOND);
    await settle(controller);
    expect(controller.getSnapshot().ready).toBe(true);
    expect(state()).toMatchObject({ kind: "focus", focusStart: T0 });
    expect(await openLocalStore().loadSessions()).toHaveLength(1);
  });

  it("never reads back older than a tap whose write hasn't landed", async () => {
    const { controller, state } = open(scriptedStore({ write: SECOND }));
    await settle(controller);
    controller.press("primary"); // Start Focus; the write takes a second
    // Remounting (or returning to the app) reads the store again mid-write.
    controller.stop();
    controller.start();
    await vi.advanceTimersByTimeAsync(TICK_MS);
    expect(state().kind).toBe("focus");
    await vi.advanceTimersByTimeAsync(SECOND);
    await settle(controller);
    expect(state().kind).toBe("focus");
    expect(await openLocalStore().loadSessions()).toHaveLength(1);
  });
});

describe("reading the local store", () => {
  it("keeps taps off after a failed first read and retries until a read succeeds", async () => {
    const first = await ready();
    first.controller.press("primary"); // a Focus is running
    await settle(first.controller);
    first.controller.stop();

    const { controller, state } = open(scriptedStore({ reads: [{ fail: true }, { fail: true }] }));
    await settle(controller);
    expect(controller.getSnapshot()).toMatchObject({ ready: false, failed: true });
    controller.press("primary"); // no Start Focus over an unread store
    await vi.advanceTimersByTimeAsync(RETRY_MS + 10);
    await settle(controller);
    expect(controller.getSnapshot().ready).toBe(false);
    await vi.advanceTimersByTimeAsync(RETRY_MS + 10);
    await settle(controller);
    expect(controller.getSnapshot()).toMatchObject({ ready: true, failed: false });
    expect(state()).toMatchObject({ kind: "focus", focusStart: T0 });
    expect(await openLocalStore().loadSessions()).toHaveLength(1);
  });

  it("reads again when a tap lands while the read waits for earlier writes", async () => {
    const store = scriptedStore({ write: SECOND });
    const { controller, state } = open(store);
    await drain();
    expect(store.readCount()).toBe(1);
    controller.press("primary"); // Start Focus: its write takes a second
    await vi.advanceTimersByTimeAsync(TAP_GUARD_MS);
    controller.stop();
    controller.start(); // the read waits for that write to land
    await vi.advanceTimersByTimeAsync(10);
    controller.press("primary"); // Take a break while the read waits
    expect(state().kind).toBe("breakOffer");
    await vi.advanceTimersByTimeAsync(SECOND); // the first write lands; the second hasn't
    await drain();
    expect(state().kind).toBe("breakOffer");
    await vi.advanceTimersByTimeAsync(2 * SECOND);
    await drain();
    // Read 2 ran once the first write landed; read 3, after the second.
    expect(store.readCount()).toBe(3);
    expect(state().kind).toBe("breakOffer");
    const [stored] = await openLocalStore().loadSessions();
    expect(stored.focusEnd).not.toBeNull();
  });

  it("retries a failed re-read, so a change made in another window still shows", async () => {
    const { controller, state } = open(scriptedStore({ reads: [{}, { fail: true }] }));
    await settle(controller);
    expect(state().kind).toBe("start");
    const other = await ready(); // another window starts a Focus
    other.controller.press("primary");
    await settle(other.controller);
    controller.stop();
    controller.start(); // returning to the app: this read fails
    await settle(controller);
    expect(state().kind).toBe("start");
    await vi.advanceTimersByTimeAsync(RETRY_MS + 10);
    await settle(controller);
    expect(state()).toMatchObject({ kind: "focus", focusStart: T0 });
  });

  it("keeps what's in memory when a second read in the same reload fails", async () => {
    const { controller, state } = open(
      scriptedStore({ reads: [{}, { delay: 100 }, { fail: true }] }),
    );
    await settle(controller);
    controller.press("primary"); // Start Focus
    await settle(controller);
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    controller.stop();
    controller.start(); // read 2 takes 100 ms
    await vi.advanceTimersByTimeAsync(10);
    expect(controller.getSnapshot().ready).toBe(true);
    controller.press("primary"); // Take a break during read 2, so read 3 runs and fails
    await vi.advanceTimersByTimeAsync(TAP_GUARD_MS);
    await settle(controller);
    expect(state().kind).toBe("breakOffer");
  });

  it("never opens a second Session from a window showing a stale screen", async () => {
    const here = await ready();
    const other = await ready();
    other.controller.press("primary"); // the other window starts a Focus
    await settle(other.controller);
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    // This window still shows Start Focus, and is tapped before it re-reads.
    expect(here.state().kind).toBe("start");
    here.controller.press("primary");
    await settle(here.controller);
    await settle(here.controller);
    const stored = await openLocalStore().loadSessions();
    expect(stored).toHaveLength(1);
    expect(here.state()).toMatchObject({ kind: "focus", focusStart: T0 });
  });

  it("corrects the screen in place when another window ended the Focus first", async () => {
    const here = await ready();
    here.controller.press("primary"); // Start Focus
    await settle(here.controller);
    const other = await ready(); // another window, on the same Focus
    expect(other.state().kind).toBe("focus");
    await vi.advanceTimersByTimeAsync(6 * MINUTE);
    other.controller.press("primary"); // Take a break there: 6 min of Focus
    await settle(other.controller);
    await vi.advanceTimersByTimeAsync(4 * MINUTE);
    // Here, still showing the Focus, Take a break at 10 min. Both earn a
    // 2 min Break ending the same minute, so only the Focus length differs.
    here.controller.press("primary");
    await pause(here.controller);
    const snapshot = here.controller.getSnapshot();
    expect(snapshot.shown).toMatchObject({ kind: "breakOffer", focusMs: 6 * MINUTE });
    expect(snapshot.announcement).toMatch(/^6 min of Focus/);
    expect(await openLocalStore().loadSessions()).toHaveLength(1);
  });

  it("never re-announces a correction that looked the same once time passes", async () => {
    const here = await ready();
    here.controller.press("primary"); // Start Focus
    await settle(here.controller);
    const other = await ready();
    await vi.advanceTimersByTimeAsync(6 * MINUTE);
    other.controller.press("primary"); // Take a break there at 6:00
    await settle(other.controller);
    await vi.advanceTimersByTimeAsync(10 * SECOND);
    here.controller.press("primary"); // and here at 6:10: the same screen
    await pause(here.controller);
    const announced = here.controller.getSnapshot().announcement;
    expect(announced).toMatch(/^6 min of Focus/);
    await vi.advanceTimersByTimeAsync(MINUTE); // "Break until" moves on a minute
    expect(here.controller.getSnapshot().announcement).toBe(announced);
  });

  it("retries a failed write, keeps later taps behind it, and says it hasn't saved", async () => {
    const { controller, state } = open(scriptedStore({ failWrites: 2 }));
    await settle(controller);
    controller.press("primary"); // Start Focus: its write fails twice
    await drain();
    expect(controller.getSnapshot()).toMatchObject({ unsaved: true });
    expect(state().kind).toBe("focus");
    await vi.advanceTimersByTimeAsync(TAP_GUARD_MS + 50);
    controller.press("primary"); // Take a break, queued behind the failing write
    await drain();
    expect(await openLocalStore().loadSessions()).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(3 * RETRY_MS);
    await settle(controller);
    expect(controller.getSnapshot().unsaved).toBe(false);
    expect(state()).toMatchObject({ kind: "breakOffer", focusMs: TAP_GUARD_MS + 50 });
    const stored = await openLocalStore().loadSessions();
    expect(stored).toHaveLength(1);
    expect(stored[0].focusEnd).not.toBeNull();
  });

  it("keeps saying it hasn't saved until every queued change has", async () => {
    // Each write takes 500 ms; the first fails once.
    const { controller } = open(scriptedStore({ write: 500, failWrites: 1 }));
    await settle(controller);
    controller.press("primary"); // Start Focus: fails at 500 ms, saves at 2 s
    await vi.advanceTimersByTimeAsync(TAP_GUARD_MS + 100);
    expect(controller.getSnapshot().unsaved).toBe(true);
    controller.press("primary"); // Take a break: queued, saves at 2.5 s
    await vi.advanceTimersByTimeAsync(1550); // 2.1 s: Start Focus saved, Take a break not yet
    expect((await openLocalStore().loadSessions())[0]?.focusEnd).toBeNull();
    expect(controller.getSnapshot().unsaved).toBe(true);
    await vi.advanceTimersByTimeAsync(500);
    await drain();
    expect(controller.getSnapshot().unsaved).toBe(false);
    expect((await openLocalStore().loadSessions())[0]?.focusEnd).not.toBeNull();
  });

  it("keeps saying it hasn't saved until a refused change is replaced by what's stored", async () => {
    // The first write fails; the re-read after the refusal takes 300 ms.
    const here = open(scriptedStore({ failWrites: 1, reads: [{}, { delay: 300 }] }));
    await settle(here.controller);
    const other = await ready();
    here.controller.press("primary"); // Start Focus here: the write fails
    await drain();
    expect(here.controller.getSnapshot().unsaved).toBe(true);
    await vi.advanceTimersByTimeAsync(10);
    other.controller.press("primary"); // another window starts a Focus first
    await settle(other.controller);
    await vi.advanceTimersByTimeAsync(RETRY_MS); // the retry is refused; the re-read is slow
    await drain();
    expect(here.controller.getSnapshot().unsaved).toBe(true);
    await vi.advanceTimersByTimeAsync(400);
    await drain();
    expect(here.controller.getSnapshot().unsaved).toBe(false);
    expect(here.state()).toMatchObject({ kind: "focus", focusStart: T0 + 10 });
    expect(await openLocalStore().loadSessions()).toHaveLength(1);
  });

  it("keeps saying it hasn't saved while a refused phase is still fading out", async () => {
    const here = open(scriptedStore({ failWrites: 1 }));
    await settle(here.controller);
    const other = await ready();
    here.controller.press("primary"); // Start Focus here: the write fails
    await drain();
    await vi.advanceTimersByTimeAsync(TAP_GUARD_MS + 10);
    here.controller.press("primary"); // Take a break, queued behind it
    await vi.advanceTimersByTimeAsync(STAGE_OUT_MS + 50); // the Break offer is on the stage
    other.controller.press("primary"); // another window starts a Focus first
    await settle(other.controller);
    // Both writes are refused; the re-read brings back the Focus, which swaps in.
    await vi.advanceTimersByTimeAsync(RETRY_MS - STAGE_OUT_MS - 50);
    await drain();
    const fading = here.controller.getSnapshot();
    expect(fading.stage).toBe("out");
    expect(fading.shown.kind).toBe("breakOffer");
    expect(fading.unsaved).toBe(true);
    await vi.advanceTimersByTimeAsync(STAGE_OUT_MS);
    await drain();
    expect(here.controller.getSnapshot()).toMatchObject({ unsaved: false });
    expect(here.controller.getSnapshot().shown.kind).toBe("focus");
  });

  it("stops retrying once a later read succeeds", async () => {
    const store = scriptedStore({ reads: [{}, { fail: true }] });
    const here = open(store);
    await settle(here.controller);
    here.controller.stop();
    here.controller.start(); // this read fails; a retry is due in a second
    await settle(here.controller);
    const other = await ready();
    other.controller.press("primary"); // another window starts a Focus
    await settle(other.controller);
    here.controller.press("primary"); // a stale Start Focus: rejected, then re-read
    await settle(here.controller);
    expect(here.state()).toMatchObject({ kind: "focus", focusStart: T0 });
    expect(store.readCount()).toBe(3);
    await vi.advanceTimersByTimeAsync(2 * RETRY_MS);
    await settle(here.controller);
    expect(store.readCount()).toBe(3);
  });

  it("never leaves the stage faded out when stopped mid-cross-fade", async () => {
    const { controller } = await ready();
    controller.press("primary");
    await vi.advanceTimersByTimeAsync(STAGE_OUT_MS); // stage: enter
    expect(controller.getSnapshot().stage).toBe("enter");
    controller.stop();
    controller.start();
    await settle(controller);
    await vi.advanceTimersByTimeAsync(TICK_MS);
    expect(controller.getSnapshot()).toMatchObject({ stage: "in", label: "focus", labelOut: false });
    expect(controller.getSnapshot().shown.kind).toBe("focus");
  });
});

describe("start screen", () => {
  it("starts Focus with the typed Intention, and shows today's total after", async () => {
    const { controller, state } = await ready();
    expect(state()).toMatchObject({ kind: "start", todayMs: null, breakRatio: 5 });
    expect(controller.press("primary", { intention: " Draft the review " })).toBe(true);
    expect(state()).toMatchObject({ kind: "focus" });
    await pause(controller);
    await vi.advanceTimersByTimeAsync(47 * MINUTE);
    controller.press("primary"); // Take a break
    await pause(controller);
    controller.press("quiet"); // End session
    await settle(controller);
    expect(state()).toMatchObject({ kind: "start", todayMs: 47 * MINUTE + TAP_GUARD_MS });
    const [session] = await openLocalStore().loadSessions();
    expect(session.intention).toBe("Draft the review");
  });

  it("saves the Break ratio, uses it for the next Focus, and keeps it after a reopen", async () => {
    const first = await ready();
    first.controller.setSettings({ breakRatio: 3 });
    expect(first.state()).toMatchObject({ kind: "start", breakRatio: 3 });
    await settle(first.controller);
    first.controller.stop();

    const second = await ready();
    expect(second.state()).toMatchObject({ kind: "start", breakRatio: 3 });
    second.controller.press("primary");
    await pause(second.controller);
    await vi.advanceTimersByTimeAsync(30 * MINUTE);
    second.controller.press("primary");
    expect(second.state()).toMatchObject({ kind: "breakOffer", breakMs: 11 * MINUTE });
  });

  it("retries a Break ratio that failed to save, and says so meanwhile", async () => {
    const { controller, state } = open(scriptedStore({ write: 100, failWrites: 1 }));
    await settle(controller);
    controller.setSettings({ breakRatio: 6 });
    await vi.advanceTimersByTimeAsync(100);
    await drain();
    expect(controller.getSnapshot().unsaved).toBe(true);
    expect(state()).toMatchObject({ breakRatio: 6 });
    await vi.advanceTimersByTimeAsync(RETRY_MS + 100);
    await drain();
    expect(controller.getSnapshot().unsaved).toBe(false);
    expect((await openLocalStore().loadSettings()).breakRatio).toBe(6);
  });

  it("shows a Break ratio chosen in another window once this one is back in view", async () => {
    const here = await ready();
    const other = await ready();
    other.controller.setSettings({ breakRatio: 4 });
    await settle(other.controller);
    // Coming back to this window reads the store again.
    here.controller.stop();
    here.controller.start();
    await settle(here.controller);
    expect(here.state()).toMatchObject({ kind: "start", breakRatio: 4 });
  });

  it("shows a change made in another window once the Float window is back in view", async () => {
    const here = await ready();
    const float = floatWindow();
    here.controller.setFloat(float);
    const other = await ready();
    other.controller.press("primary"); // another window starts a Focus
    await settle(other.controller);
    expect(here.state().kind).toBe("start");
    float.dispatchEvent(new Event("focus"));
    await settle(here.controller);
    expect(here.state().kind).toBe("focus");

    // Once the timer is back in the page, the Float window no longer reads for it.
    here.controller.setFloat(null);
    await vi.advanceTimersByTimeAsync(TAP_GUARD_MS);
    other.controller.press("primary"); // Take a break
    await settle(other.controller);
    float.document.dispatchEvent(new Event("visibilitychange"));
    await settle(here.controller);
    expect(here.state().kind).toBe("focus");
  });

  it("holds taps on both slots after a sheet appears or goes", async () => {
    const { controller, state } = await ready();
    controller.holdTaps();
    controller.press("primary");
    expect(state().kind).toBe("start");
    await vi.advanceTimersByTimeAsync(TAP_GUARD_MS);
    controller.press("primary");
    expect(state().kind).toBe("focus");
  });
});

describe("Undo", () => {
  it("returns to the same Focus within 5 seconds, then is gone", async () => {
    const { controller, state } = await ready();
    controller.press("primary");
    await pause(controller);
    await vi.advanceTimersByTimeAsync(20 * MINUTE);
    controller.press("primary"); // Take a break
    expect(state()).toMatchObject({ kind: "breakOffer", undoable: true });
    await vi.advanceTimersByTimeAsync(LABEL_FADE_MS);
    expect(controller.getSnapshot().quiet).toBe("endSession");
    await vi.advanceTimersByTimeAsync(4 * SECOND - LABEL_FADE_MS);
    expect(controller.undo()).toBe(true);
    expect(state()).toMatchObject({ kind: "focus", focusStart: T0 });
    await settle(controller);
    const [session] = await openLocalStore().loadSessions();
    expect(session).toMatchObject({ focusEnd: null, focusStart: new Date(T0).toISOString() });

    await pause(controller);
    controller.press("primary"); // Take a break again
    await vi.advanceTimersByTimeAsync(5 * SECOND + TICK_MS);
    expect(state()).toMatchObject({ kind: "breakOffer", undoable: false });
    expect(controller.undo()).toBe(false);
  });

  it("hides the Undo line on screen when its 5 seconds run out", async () => {
    const { controller } = await ready();
    controller.press("primary");
    await pause(controller);
    await vi.advanceTimersByTimeAsync(20 * MINUTE);
    controller.press("primary");
    await pause(controller);
    expect(controller.getSnapshot().shown).toMatchObject({ kind: "breakOffer", undoable: true });
    await vi.advanceTimersByTimeAsync(5 * SECOND - TAP_GUARD_MS + TICK_MS);
    expect(controller.getSnapshot().shown).toMatchObject({ kind: "breakOffer", undoable: false });
  });

  it("can't bring back a Focus another window has already moved on from", async () => {
    const here = await ready();
    here.controller.press("primary");
    await pause(here.controller);
    await vi.advanceTimersByTimeAsync(20 * MINUTE);
    here.controller.press("primary"); // Take a break
    await settle(here.controller);
    const other = await ready();
    other.controller.press("primary"); // Start break there
    await settle(other.controller);
    here.controller.undo(); // stale: refused, then the Break is read back
    await settle(here.controller);
    expect(here.state().kind).toBe("break");
    const [session] = await openLocalStore().loadSessions();
    expect(session.focusEnd).not.toBeNull();
  });
});

describe("a Focus under one minute", () => {
  it("offers Discard in the quiet slot, which removes it", async () => {
    const { controller, state } = await ready();
    controller.press("primary");
    await pause(controller);
    controller.press("primary"); // Take a break under a minute in
    await pause(controller);
    expect(controller.getSnapshot()).toMatchObject({ quiet: "discard", label: "breakOffer" });
    controller.press("quiet");
    await settle(controller);
    expect(state()).toMatchObject({ kind: "start", todayMs: null });
    const [session] = await openLocalStore().loadSessions();
    expect(session.deletedAt).not.toBeNull();
  });
});

describe("Intention during Focus", () => {
  it("adds and edits it in place, without moving the Focus", async () => {
    const { controller, state } = await ready();
    controller.press("primary");
    await pause(controller);
    controller.setIntention("Read the spec");
    expect(controller.getSnapshot().shown).toMatchObject({
      kind: "focus",
      session: { intention: "Read the spec" },
    });
    await settle(controller);
    controller.setIntention("Read the spec again");
    await settle(controller);
    expect(state()).toMatchObject({ kind: "focus", focusStart: T0 });
    const [session] = await openLocalStore().loadSessions();
    expect(session).toMatchObject({ intention: "Read the spec again", focusEnd: null });
  });

  it("is saved when the clock is set back before the Focus started", async () => {
    const { controller } = await ready();
    controller.press("primary");
    await pause(controller);
    await settle(controller);
    vi.setSystemTime(T0 - HOUR);
    controller.setIntention("Read the spec");
    await settle(controller);
    const [session] = await openLocalStore().loadSessions();
    expect(session.intention).toBe("Read the spec");
  });

  it("isn't lost when its save fails once", async () => {
    const { controller } = open(scriptedStore({ failWrites: 0 }));
    await settle(controller);
    controller.press("primary");
    await settle(controller);
    await pause(controller);
    const failing = scriptedStore({ write: 100, failWrites: 1 });
    controller.stop();
    const reopened = open(failing);
    await settle(reopened.controller);
    reopened.controller.setIntention("Plan the week");
    await vi.advanceTimersByTimeAsync(100);
    await drain();
    expect(reopened.controller.getSnapshot().unsaved).toBe(true);
    await vi.advanceTimersByTimeAsync(RETRY_MS + 100);
    await drain();
    expect(reopened.controller.getSnapshot().unsaved).toBe(false);
    expect((await openLocalStore().loadSessions())[0].intention).toBe("Plan the week");
  });
});

describe("two windows on one Session", () => {
  it("keeps an Intention set in one window when a stale one ends the Focus", async () => {
    const here = await ready();
    here.controller.press("primary"); // Start Focus
    await settle(here.controller);
    const other = await ready(); // reads the Focus before it has an Intention
    await pause(here.controller);
    here.controller.setIntention("Read the spec");
    await settle(here.controller);
    await pause(other.controller);
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    other.controller.press("primary"); // Take a break from its older copy
    await settle(other.controller);
    const [session] = await openLocalStore().loadSessions();
    expect(session.focusEnd).not.toBeNull();
    expect(session.intention).toBe("Read the spec");
  });

  it("saves the Intention edited last, with the clock set back, from a stale window", async () => {
    const here = await ready();
    here.controller.press("primary"); // Start Focus
    await settle(here.controller);
    const other = await ready(); // reads the Focus before any Intention
    await pause(here.controller);
    await pause(other.controller);
    vi.setSystemTime(T0 - HOUR);
    here.controller.setIntention("Read the spec");
    await settle(here.controller);
    here.controller.setIntention("Read it again");
    await settle(here.controller);
    other.controller.setIntention("Write the summary"); // from its older copy
    await settle(other.controller);
    const [session] = await openLocalStore().loadSessions();
    expect(session.intention).toBe("Write the summary");
  });
});

describe("edits from History", () => {
  it("shows a closed Session's edit in the snapshot and stores it", async () => {
    const { controller } = await ready();
    controller.press("primary"); // Start Focus
    await pause(controller);
    await vi.advanceTimersByTimeAsync(30 * MINUTE);
    controller.press("primary"); // Take a break
    await pause(controller);
    controller.press("quiet"); // End session
    await pause(controller);
    const before = controller.getSnapshot();
    const id = before.sessions[0].id;
    const landed = controller.editSession((all, now) => setNote(all, id, "Went well", now));
    expect(controller.getSnapshot().sessions).not.toBe(before.sessions);
    expect(controller.getSnapshot().sessions[0].note).toBe("Went well");
    await settle(controller);
    expect(await landed).toBe(true);
    expect((await openLocalStore().loadSessions())[0].note).toBe("Went well");
    expect(controller.editSession(() => null)).toBeNull();
  });

  it("refuses an end moved from a Break offer another window has since started, and re-reads", async () => {
    const here = await ready();
    here.controller.press("primary"); // Start Focus
    await pause(here.controller);
    await vi.advanceTimersByTimeAsync(30 * MINUTE);
    here.controller.press("primary"); // Take a break
    await settle(here.controller);
    const other = await ready(); // sees the Break offer
    await pause(here.controller);
    here.controller.press("primary"); // Start break
    await settle(here.controller);
    expect(other.state().kind).toBe("breakOffer");
    const [{ id, focusEnd }] = other.controller.getSnapshot().sessions;
    const landed = other.controller.editSession((all, now) => changeFocusEnd(all, id, T0 + 20 * MINUTE, now));
    expect(await landed).toBe(false);
    await settle(other.controller);
    expect(other.controller.getSnapshot().sessions[0]).toMatchObject({ focusEnd });
    expect(other.controller.getSnapshot().sessions[0].breakStart).not.toBeNull();
    const [session] = await openLocalStore().loadSessions();
    expect(session.focusEnd).toBe(focusEnd);
    expect(session.breakStart).not.toBeNull();
    expect(other.state().kind).toBe("break");
  });
});

describe("a refused edit whose re-read fails", () => {
  it("keeps the Session as before the edit, so a retry writes again", async () => {
    const here = await ready();
    here.controller.press("primary"); // Start Focus
    await pause(here.controller);
    await vi.advanceTimersByTimeAsync(30 * MINUTE);
    here.controller.press("primary"); // Take a break
    await settle(here.controller);
    const other = open(scriptedStore({ reads: [{}, { fail: true }, { fail: true }, { fail: true }] }));
    await settle(other.controller);
    await pause(here.controller);
    here.controller.press("primary"); // Start break
    await settle(here.controller);
    const [{ id }] = other.controller.getSnapshot().sessions;
    const move = (all: readonly Session[], now: number) => changeFocusEnd(all, id, T0 + 20 * MINUTE, now);
    const first = other.controller.editSession(move);
    await drain();
    expect(await first).toBe(false);
    const retry = other.controller.editSession(move);
    expect(retry).not.toBeNull();
    await drain();
    expect(await retry).toBe(false);
  });
});

describe("an Intention saved in a stale window after another took a break", () => {
  it("is kept on the Break offer, which both windows then show", async () => {
    const here = await ready();
    here.controller.press("primary"); // Start Focus
    await settle(here.controller);
    const other = await ready();
    await pause(here.controller);
    await pause(other.controller);
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    here.controller.press("primary"); // Take a break
    await settle(here.controller);
    other.controller.setIntention("Read the spec"); // still showing the Focus
    await settle(other.controller);
    const [session] = await openLocalStore().loadSessions();
    expect(session.focusEnd).not.toBeNull();
    expect(session.intention).toBe("Read the spec");
    expect(other.state()).toMatchObject({
      kind: "breakOffer",
      session: { intention: "Read the spec" },
    });
    // The window that took the break hasn't re-read: Undo brings the Intention back.
    expect(here.controller.undo()).toBe(true);
    await settle(here.controller);
    expect(here.state()).toMatchObject({ kind: "focus", session: { intention: "Read the spec" } });
  });
});

describe("Undo and the wall clock", () => {
  it("doesn't come back when the clock is set back into its 5 seconds", async () => {
    const { controller, state } = await ready();
    controller.press("primary");
    await pause(controller);
    await vi.advanceTimersByTimeAsync(20 * MINUTE);
    controller.press("primary"); // Take a break
    const focusEnd = Date.now();
    await vi.advanceTimersByTimeAsync(6 * SECOND);
    expect(state()).toMatchObject({ kind: "breakOffer", undoable: false });
    vi.setSystemTime(focusEnd + 2 * SECOND); // the wall clock only
    await vi.advanceTimersByTimeAsync(TICK_MS);
    expect(state()).toMatchObject({ kind: "breakOffer", undoable: false });
    expect(controller.undo()).toBe(false);
  });
});

describe("Undo at the moment of the tap", () => {
  it("is refused once its 5 seconds have run out, even before a repaint", async () => {
    const { controller, state } = await ready();
    controller.press("primary");
    await pause(controller);
    await vi.advanceTimersByTimeAsync(20 * MINUTE);
    controller.press("primary"); // Take a break
    const focusEnd = Date.now();
    await vi.advanceTimersByTimeAsync(TICK_MS); // seen, with Undo offered
    expect(state()).toMatchObject({ kind: "breakOffer", undoable: true });
    // Six seconds pass on the monotonic clock with no repaint, and the wall
    // clock is set back to two seconds after the end.
    controller.stop();
    vi.advanceTimersByTime(6 * SECOND);
    vi.setSystemTime(focusEnd + 2 * SECOND);
    expect(controller.undo()).toBe(false);
  });
});

describe("a clock set back between phases", () => {
  it("still ends the Focus, and keeps the Intention", async () => {
    const { controller, state } = await ready();
    controller.press("primary");
    await pause(controller);
    controller.setIntention("Read the spec");
    await settle(controller);
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    vi.setSystemTime(Date.now() - HOUR);
    controller.press("primary"); // Take a break, stamped an hour earlier
    await settle(controller);
    expect(state().kind).toBe("breakOffer");
    const [session] = await openLocalStore().loadSessions();
    expect(session.focusEnd).not.toBeNull();
    expect(session.intention).toBe("Read the spec");
  });
});

describe("Undo after the clock is set back before the start", () => {
  it("is offered on the new Break offer and takes the tap", async () => {
    const { controller, state } = await ready();
    controller.press("primary");
    await pause(controller);
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    vi.setSystemTime(T0 - 50 * MINUTE);
    controller.press("primary"); // Take a break
    await vi.advanceTimersByTimeAsync(TICK_MS);
    expect(state()).toMatchObject({ kind: "breakOffer", undoable: true });
    expect(controller.undo()).toBe(true);
    expect(state()).toMatchObject({ kind: "focus", focusStart: T0 });
  });
});

describe("a second Take a break after Undo, with the clock still set back", () => {
  it("offers Undo again for its own 5 seconds", async () => {
    const { controller, state } = await ready();
    controller.press("primary");
    await pause(controller);
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    vi.setSystemTime(T0 - 50 * MINUTE); // before the start
    controller.press("primary"); // Take a break
    await vi.advanceTimersByTimeAsync(TICK_MS);
    expect(controller.undo()).toBe(true);
    await vi.advanceTimersByTimeAsync(10 * SECOND); // still before the start
    controller.press("primary"); // Take a break again: same clamped end
    await vi.advanceTimersByTimeAsync(TICK_MS);
    expect(state()).toMatchObject({ kind: "breakOffer", undoable: true });
    expect(controller.undo()).toBe(true);
  });

  it("offers Undo again when the clock is set back to the first tap exactly", async () => {
    const { controller, state } = await ready();
    controller.press("primary");
    await pause(controller);
    await vi.advanceTimersByTimeAsync(20 * MINUTE);
    controller.press("primary"); // Take a break
    const firstTap = Date.now();
    await vi.advanceTimersByTimeAsync(TICK_MS);
    expect(controller.undo()).toBe(true);
    await vi.advanceTimersByTimeAsync(10 * SECOND);
    vi.setSystemTime(firstTap); // both offers now end at the same moment
    controller.press("primary"); // Take a break again
    await vi.advanceTimersByTimeAsync(TICK_MS);
    expect(state()).toMatchObject({ kind: "breakOffer", undoable: true });
    expect(controller.undo()).toBe(true);
  });
});

describe("the Check-in", () => {
  const MARK = 2 * HOUR;
  const WINDOW = 30 * MINUTE;

  async function focusFor(ms: number) {
    const opened = await ready();
    opened.controller.press("primary"); // Start Focus
    await settle(opened.controller);
    await vi.advanceTimersByTimeAsync(ms);
    return opened;
  }

  it("appears at the mark with the app open, and takes no answer for 450 ms", async () => {
    const { controller, state } = await focusFor(MARK - TICK_MS);
    expect(state()).toMatchObject({ kind: "focus", checkIn: "ahead" });
    await vi.advanceTimersByTimeAsync(TICK_MS);
    expect(state()).toMatchObject({ kind: "focus", checkIn: "due" });
    expect(controller.press("primary")).toBe(false); // no Take a break under the sheet
    expect(controller.answer({ kind: "keepGoing" })).toBe(false);
    await vi.advanceTimersByTimeAsync(TAP_GUARD_MS);
    expect(controller.answer({ kind: "keepGoing" })).toBe(true);
    await settle(controller);
    expect(state()).toMatchObject({ kind: "focus", checkIn: "answered" });
    expect((await openLocalStore().loadSessions())[0].checkInAnsweredAt).not.toBeNull();
  });

  it("ends the Focus at “I stopped at…” and offers its Break", async () => {
    const { controller, state } = await focusFor(MARK + 5 * MINUTE);
    await pause(controller);
    expect(controller.answer({ kind: "stoppedAt", at: T0 + MARK - 20 * MINUTE })).toBe(true);
    await settle(controller);
    expect(state()).toMatchObject({ kind: "breakOffer", focusMs: 100 * MINUTE, breakMs: 20 * MINUTE });
  });

  it("refuses an Undo that would reopen the Focus across a Session another window added", async () => {
    const here = await focusFor(MARK + 5 * MINUTE);
    await pause(here.controller);
    expect(here.controller.answer({ kind: "stoppedAt", at: T0 + MARK - 20 * MINUTE })).toBe(true);
    await settle(here.controller);
    const other = await ready();
    const landed = other.controller.editSession((all, now, newId, settings) => {
      const added = addSession(all, settings, newId(), T0 + MARK - 10 * MINUTE, T0 + MARK, now);
      return "session" in added ? added.session : null;
    });
    await settle(other.controller);
    expect(await landed).toBe(true);
    // This window hasn't re-read: it still offers Undo, and the store refuses it.
    expect(here.state()).toMatchObject({ kind: "breakOffer", undoable: true });
    expect(here.controller.undo()).toBe(true);
    await settle(here.controller);
    const stored = await openLocalStore().loadSessions();
    expect(stored.find((session) => session.origin !== "added")!.focusEnd).toBe(
      new Date(T0 + MARK - 20 * MINUTE).toISOString(),
    );
    expect(here.state()).toMatchObject({ kind: "breakOffer", undoable: false });
  });

  it("turns into the Correction when its window runs out with the app open", async () => {
    const { controller, state } = await focusFor(MARK + WINDOW - TICK_MS);
    expect(state()).toMatchObject({ checkIn: "due" });
    await pause(controller);
    expect(state()).toMatchObject({ checkIn: "forgotten" });
    // The new sheet holds taps too: no answer lands on it from the old one.
    expect(controller.answer({ kind: "keep" })).toBe(false);
    await pause(controller);
    expect(controller.answer({ kind: "keepGoing" })).toBe(false);
    expect(controller.answer({ kind: "keep" })).toBe(true);
    await settle(controller);
    await pause(controller);
    expect(state()).toMatchObject({ kind: "start" });
  });

  it("shows the Check-in on return within its window, and the Correction after it", async () => {
    const first = await focusFor(0);
    first.controller.stop(); // the app is closed

    await vi.advanceTimersByTimeAsync(MARK + WINDOW - MINUTE);
    const second = await ready();
    expect(second.state()).toMatchObject({ kind: "focus", checkIn: "due" });
    second.controller.stop();

    await vi.advanceTimersByTimeAsync(MINUTE);
    const third = await ready();
    expect(third.state()).toMatchObject({ kind: "focus", checkIn: "forgotten" });
    await pause(third.controller);
    expect(third.controller.answer({ kind: "trim", at: T0 + MARK })).toBe(true);
    await settle(third.controller);
    await pause(third.controller);
    expect(third.state()).toMatchObject({ kind: "start", todayMs: MARK });
  });

  it("isn't taken back by a wall clock set back before its mark", async () => {
    const { controller, state } = await focusFor(MARK + MINUTE);
    expect(state()).toMatchObject({ checkIn: "due" });
    vi.setSystemTime(T0 + MARK - HOUR); // the wall clock only
    await vi.advanceTimersByTimeAsync(TICK_MS);
    expect(state()).toMatchObject({ checkIn: "due" });
    await pause(controller);
    expect(controller.answer({ kind: "keepGoing" })).toBe(true);
    await settle(controller);
    expect(state()).toMatchObject({ checkIn: "answered" });
  });

  it("stays a Forgotten Focus when the wall clock goes back into the window", async () => {
    const { controller, state } = await focusFor(MARK + WINDOW + MINUTE);
    expect(state()).toMatchObject({ checkIn: "forgotten" });
    vi.setSystemTime(T0 + MARK + MINUTE);
    await vi.advanceTimersByTimeAsync(TICK_MS);
    expect(state()).toMatchObject({ checkIn: "forgotten" });
    await pause(controller);
    expect(controller.answer({ kind: "keepGoing" })).toBe(false);
    expect(controller.answer({ kind: "discard" })).toBe(true);
    await settle(controller);
    expect((await openLocalStore().loadSessions())[0].deletedAt).not.toBeNull();
  });

  it("is forgotten after a device sleep that the monotonic clock didn't count", async () => {
    const { state } = await focusFor(MARK + MINUTE);
    expect(state()).toMatchObject({ checkIn: "due" });
    // Asleep: the wall clock moves on hours, the monotonic clock doesn't.
    vi.setSystemTime(Date.now() + 5 * HOUR);
    await vi.advanceTimersByTimeAsync(TICK_MS);
    expect(state()).toMatchObject({ checkIn: "forgotten" });
  });

  it("refuses a Correction from a window that hadn't seen “Yes, keep going”", async () => {
    const here = await focusFor(0);
    const other = await ready(); // reads the running Focus
    await vi.advanceTimersByTimeAsync(MARK + MINUTE);
    expect(here.controller.answer({ kind: "keepGoing" })).toBe(true);
    await settle(here.controller);

    await vi.advanceTimersByTimeAsync(WINDOW);
    expect(other.state()).toMatchObject({ checkIn: "forgotten" }); // its copy is stale
    await pause(other.controller);
    expect(other.controller.answer({ kind: "discard" })).toBe(true);
    await settle(other.controller);
    expect(other.state()).toMatchObject({ kind: "focus", checkIn: "answered" });
    const [session] = await openLocalStore().loadSessions();
    expect(session).toMatchObject({ deletedAt: null, endedAt: null, focusEnd: null });
  });
});

describe("menu commands", () => {
  it("Start Focus starts one from the start screen, inside the tap guard, and does nothing twice", async () => {
    const { controller, state } = await ready();
    controller.holdTaps();
    expect(controller.command("endFocus")).toBe(false);
    expect(controller.command("startFocus")).toBe(true);
    expect(state().kind).toBe("focus");
    expect(controller.command("startFocus")).toBe(false);
    expect(state().kind).toBe("focus");
  });

  it("End Focus takes the running Focus to its Break offer, with Undo", async () => {
    const { controller, state } = await ready();
    controller.command("startFocus");
    await vi.advanceTimersByTimeAsync(20 * MINUTE);
    expect(controller.command("endFocus")).toBe(true);
    expect(state()).toMatchObject({ kind: "breakOffer", focusMs: 20 * MINUTE, undoable: true });
    expect(controller.command("endFocus")).toBe(false);
    expect(controller.command("startFocus")).toBe(false); // the Break offer waits for a choice
    expect(state().kind).toBe("breakOffer");
  });

  it("Start Focus during a Break goes back to Focus", async () => {
    const { controller, state } = await ready();
    await focusThenBreak(controller, 10 * MINUTE); // a 2 min Break at 1/5
    expect(state().kind).toBe("break");
    expect(controller.command("startFocus")).toBe(true);
    expect(state().kind).toBe("focus");
  });

  it("Start Focus after a Break has ended starts the next Focus", async () => {
    const { controller, state } = await ready();
    await focusThenBreak(controller, 5 * MINUTE); // a 1 min Break
    await vi.advanceTimersByTimeAsync(MINUTE + TICK_MS);
    expect(state().kind).toBe("breakEnded");
    expect(controller.command("startFocus")).toBe(true);
    expect(state().kind).toBe("focus");
  });

  it("End Focus leaves a due Check-in to its answer", async () => {
    const { controller, state } = await ready();
    controller.command("startFocus");
    await vi.advanceTimersByTimeAsync(2 * HOUR);
    expect(state()).toMatchObject({ kind: "focus", checkIn: "due" });
    expect(controller.command("endFocus")).toBe(false);
    expect(state()).toMatchObject({ kind: "focus", checkIn: "due" });
  });
});

describe("a Focus already running on another device (#45)", () => {
  /** Another device's Focus, as sync writes it to the local store. */
  async function arrives(store: LocalStore, start: number) {
    const db = await store.database!();
    const at = new Date(start).toISOString();
    const session: Session = {
      id: "from-the-mac",
      focusStart: at,
      focusEnd: null,
      breakRatio: 5,
      breakStart: null,
      breakPlannedEnd: null,
      breakEnd: null,
      endedAt: null,
      checkInAnsweredAt: null,
      intention: null,
      note: null,
      tagIds: [],
      origin: "timer",
      deletedAt: null,
      lastSeenAt: at,
      startedOn: "Mac",
      updatedAt: { focusStart: at },
    };
    await db.put("sessions", session);
  }

  it("asks first, then starts at the tap's time, recording this device", async () => {
    const store = openLocalStore();
    const chime = { unlock: vi.fn(), play: vi.fn() };
    const controller = new TimerController({ store, chime, isVisible: () => true, device: "iPhone", afterPaint: (callback) => setTimeout(callback, 16) });
    controller.start();
    running.push(controller);
    await settle(controller);
    let answer!: () => void;
    const check = vi.fn(() => new Promise<void>((resolve) => (answer = resolve)));
    controller.setBeforeFocus(check);

    const onStarted = vi.fn();
    expect(controller.press("primary", { onStarted })).toBe(true);
    expect(check).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(800);
    // Waiting on the server: nothing starts, and no tap is taken.
    expect(controller.getSnapshot().state.kind).toBe("start");
    expect(controller.tapsOpen()).toBe(false);
    expect(controller.press("primary")).toBe(false);
    expect(onStarted).not.toHaveBeenCalled();
    answer();
    await settle(controller);
    expect(onStarted).toHaveBeenCalledTimes(1);
    const { state } = controller.getSnapshot();
    expect(state.kind).toBe("focus");
    if (state.kind !== "focus") return;
    expect(state.focusStart).toBe(T0);
    expect(state.session.startedOn).toBe("iPhone");
    expect(check).toHaveBeenCalledTimes(1);
  });

  it("shows the Focus the check found instead of starting another", async () => {
    const store = openLocalStore();
    const { controller, state } = open(store);
    await settle(controller);
    controller.setBeforeFocus(() => arrives(store, T0 - 20 * MINUTE));
    const onStarted = vi.fn();
    controller.press("primary", { intention: "Draft", onStarted });
    await settle(controller);
    // The Intention went nowhere, so its field keeps it.
    expect(onStarted).not.toHaveBeenCalled();
    const now = state();
    expect(now.kind).toBe("focus");
    if (now.kind === "focus") expect(now.session.id).toBe("from-the-mac");
    expect((await store.loadSessions()).map((session) => session.id)).toEqual(["from-the-mac"]);
  });

  it("starts anyway when the check fails, and Back to Focus asks too", async () => {
    const store = openLocalStore();
    const { controller, state } = open(store);
    await settle(controller);
    const check = vi.fn(async () => {
      throw new Error("offline");
    });
    controller.setBeforeFocus(check);
    controller.press("primary");
    await settle(controller);
    expect(state().kind).toBe("focus");
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    controller.press("primary"); // Take a break: no check
    await pause(controller);
    controller.press("primary"); // Start break
    await pause(controller);
    expect(check).toHaveBeenCalledTimes(1);
    controller.press("primary"); // Back to Focus
    await settle(controller);
    expect(check).toHaveBeenCalledTimes(2);
    expect(state().kind).toBe("focus");
  });
});
