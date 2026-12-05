import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openLocalStore, type LocalStore } from "@/lib/store/local-store";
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

function open(store: LocalStore = openLocalStore()) {
  const chime = { unlock: vi.fn(), play: vi.fn() };
  let ids = 0;
  const controller = new TimerController({
    store,
    chime,
    newId: () => `s${Date.now()}-${++ids}`,
    afterPaint: (callback) => setTimeout(callback, 16),
    isVisible: () => visible,
  });
  controller.start();
  running.push(controller);
  return { controller, chime, state: () => controller.getSnapshot().state };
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

    await vi.advanceTimersByTimeAsync(3 * HOUR + 7 * SECOND);
    const second = await ready();
    expect(second.state()).toMatchObject({ kind: "focus", focusStart: T0, elapsedMs: 3 * HOUR + 7 * SECOND });

    await pause(second.controller);
    second.controller.press("primary"); // Take a break: written at once
    await settle(second.controller);
    second.controller.stop();

    const third = await ready();
    expect(third.state()).toMatchObject({ kind: "breakOffer", breakMs: 37 * MINUTE });
    await pause(third.controller);
    third.controller.press("primary"); // Start break
    await settle(third.controller);
    third.controller.stop();

    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    const fourth = await ready();
    expect(fourth.state()).toMatchObject({ kind: "break", remainingMs: 27 * MINUTE });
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

  it("stays quiet for a Break that ends while the app is hidden", async () => {
    const { controller, chime, state } = await ready();
    await focusThenBreak(controller, 5 * MINUTE); // a 1 min Break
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
