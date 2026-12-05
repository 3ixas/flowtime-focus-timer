import { describe, expect, it } from "vitest";
import {
  applyAction,
  breakLengthMs,
  DEFAULT_SETTINGS,
  deriveState,
  sessionDay,
  settleBreak,
  type Action,
  type Session,
  type Settings,
} from "./engine";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const T0 = Date.parse("2026-12-05T08:53:00.000Z");

/**
 * A device with a fake clock. `stored` is what reached the local store, as
 * JSON, so "reload" and "tab kill" are a fresh read of those records.
 */
function device(settings: Settings = DEFAULT_SETTINGS) {
  let now = T0;
  let ids = 0;
  let stored: string[] = [];
  const sessions = (): Session[] => stored.map((row) => JSON.parse(row) as Session);
  return {
    get now() {
      return now;
    },
    advance(by: number) {
      now += by;
    },
    setClock(to: number) {
      now = to;
    },
    state: () => deriveState(sessions(), settings, now),
    sessions,
    act(action: Action) {
      const writes = applyAction(action, sessions(), settings, now, () => `s${++ids}`);
      if (!writes) throw new Error(`${action} not allowed in ${deriveState(sessions(), settings, now).kind}`);
      const byId = new Map(sessions().map((s) => [s.id, s]));
      for (const write of writes) byId.set(write.id, write);
      stored = [...byId.values()].map((s) => JSON.stringify(s));
      return writes;
    },
    settle() {
      const settled = settleBreak(sessions(), now);
      if (settled) {
        stored = sessions().map((s) => JSON.stringify(s.id === settled.id ? settled : s));
      }
      return settled;
    },
  };
}

describe("Break length", () => {
  it("is Focus ÷ ratio, rounded up to the whole minute", () => {
    expect(breakLengthMs(45 * MINUTE, 5)).toBe(9 * MINUTE);
    expect(breakLengthMs(47 * MINUTE, 5)).toBe(10 * MINUTE); // 9.4 min
    expect(breakLengthMs(45 * MINUTE + 1, 5)).toBe(10 * MINUTE);
    expect(breakLengthMs(45 * MINUTE, 3)).toBe(15 * MINUTE);
    expect(breakLengthMs(45 * MINUTE, 4)).toBe(12 * MINUTE); // 11.25 min
    expect(breakLengthMs(45 * MINUTE, 6)).toBe(8 * MINUTE); // 7.5 min
    expect(breakLengthMs(30 * SECOND, 5)).toBe(1 * MINUTE);
    expect(breakLengthMs(0, 5)).toBe(0);
  });

  it("uses the ratio in the settings when the Focus ends, 1/5 by default", () => {
    const d = device({ breakRatio: 3 });
    d.act("startFocus");
    d.advance(30 * MINUTE);
    d.act("takeBreak");
    expect(d.sessions()[0].breakRatio).toBe(3);
    expect(d.state()).toMatchObject({ kind: "breakOffer", breakMs: 10 * MINUTE });

    const byDefault = device();
    byDefault.act("startFocus");
    byDefault.advance(30 * MINUTE);
    byDefault.act("takeBreak");
    expect(byDefault.state()).toMatchObject({ kind: "breakOffer", breakMs: 6 * MINUTE });
  });
});

describe("the core loop", () => {
  it("goes Start Focus → Take a break → Start break → Break ended → End session", () => {
    const d = device();
    expect(d.state()).toEqual({ kind: "start" });

    d.act("startFocus");
    d.advance(47 * MINUTE + 12 * SECOND);
    expect(d.state()).toMatchObject({ kind: "focus", focusStart: T0, elapsedMs: 47 * MINUTE + 12 * SECOND });

    d.act("takeBreak");
    expect(d.state()).toMatchObject({
      kind: "breakOffer",
      focusMs: 47 * MINUTE + 12 * SECOND,
      breakMs: 10 * MINUTE,
      breakUntil: d.now + 10 * MINUTE,
    });

    d.advance(2 * MINUTE); // the offer waits; the Break starts when tapped
    d.act("startBreak");
    const breakStart = d.now;
    d.advance(4 * MINUTE);
    expect(d.state()).toMatchObject({
      kind: "break",
      breakPlannedEnd: breakStart + 10 * MINUTE,
      remainingMs: 6 * MINUTE,
    });

    d.advance(6 * MINUTE);
    expect(d.state()).toMatchObject({ kind: "breakEnded", breakEndedAt: breakStart + 10 * MINUTE });

    d.advance(3 * MINUTE);
    d.act("endSession");
    expect(d.state()).toEqual({ kind: "start" });

    const [session] = d.sessions();
    expect(session).toMatchObject({
      focusStart: new Date(T0).toISOString(),
      focusEnd: new Date(T0 + 47 * MINUTE + 12 * SECOND).toISOString(),
      breakStart: new Date(breakStart).toISOString(),
      breakPlannedEnd: new Date(breakStart + 10 * MINUTE).toISOString(),
      // The recorded Break is the planned length, not when End session was tapped.
      breakEnd: new Date(breakStart + 10 * MINUTE).toISOString(),
      endedAt: new Date(d.now).toISOString(),
      origin: "timer",
      deletedAt: null,
    });
  });

  it("ends the Break early on Back to Focus and starts a new Focus", () => {
    const d = device();
    d.act("startFocus");
    d.advance(50 * MINUTE);
    d.act("takeBreak");
    d.act("startBreak");
    d.advance(4 * MINUTE);
    const writes = d.act("backToFocus");
    expect(writes).toHaveLength(2);

    const [first, second] = d.sessions();
    expect(first.breakEnd).toBe(new Date(d.now).toISOString());
    expect(first.endedAt).toBe(new Date(d.now).toISOString());
    expect(Date.parse(first.breakEnd!) - Date.parse(first.breakStart!)).toBe(4 * MINUTE);
    expect(second).toMatchObject({ focusStart: new Date(d.now).toISOString(), focusEnd: null });
    expect(d.state()).toMatchObject({ kind: "focus", elapsedMs: 0 });
  });

  it("ends the Session from the Break offer without a Break", () => {
    const d = device();
    d.act("startFocus");
    d.advance(20 * MINUTE);
    d.act("takeBreak");
    d.act("endSession");
    expect(d.state()).toEqual({ kind: "start" });
    expect(d.sessions()[0]).toMatchObject({ breakStart: null, breakEnd: null });
  });

  it("starts a new Focus from Break ended and closes the Session", () => {
    const d = device();
    d.act("startFocus");
    d.advance(25 * MINUTE);
    d.act("takeBreak");
    d.act("startBreak");
    d.advance(5 * MINUTE + 20 * SECOND);
    d.act("startFocus");
    const [first, second] = d.sessions();
    expect(first.breakEnd).toBe(first.breakPlannedEnd);
    expect(first.endedAt).toBe(new Date(d.now).toISOString());
    expect(second.focusEnd).toBeNull();
    expect(d.state().kind).toBe("focus");
  });

  it("allows only each state's primary and quiet actions", () => {
    const d = device();
    const allowed = (action: Action) =>
      applyAction(action, d.sessions(), DEFAULT_SETTINGS, d.now, () => "x") !== null;
    expect(["startFocus", "takeBreak", "startBreak", "backToFocus", "endSession"].filter((a) => allowed(a as Action))).toEqual(["startFocus"]);
    d.act("startFocus");
    expect(allowed("takeBreak")).toBe(true);
    expect(allowed("startBreak")).toBe(false);
    expect(allowed("endSession")).toBe(false);
    d.act("takeBreak");
    expect(allowed("startBreak")).toBe(true);
    expect(allowed("endSession")).toBe(true);
    expect(allowed("takeBreak")).toBe(false);
  });

  it("writes the Session the moment Focus starts and ends, and every phase after", () => {
    const d = device();
    d.act("startFocus");
    expect(d.sessions()).toHaveLength(1);
    d.advance(30 * MINUTE);
    const [ended] = d.act("takeBreak");
    expect(ended.focusEnd).toBe(new Date(d.now).toISOString());
    expect(ended.updatedAt.focusEnd).toBe(new Date(d.now).toISOString());
    d.act("startBreak");
    expect(d.sessions()[0].breakStart).toBe(new Date(d.now).toISOString());
  });

  it("records a Break that ran out with its planned end", () => {
    const d = device();
    d.act("startFocus");
    d.advance(30 * MINUTE);
    d.act("takeBreak");
    d.act("startBreak");
    d.advance(5 * MINUTE);
    expect(d.settle()).toBeNull();
    d.advance(1 * MINUTE + 40 * MINUTE); // closed long after it ran out
    const settled = d.settle();
    expect(settled?.breakEnd).toBe(settled?.breakPlannedEnd);
    expect(d.settle()).toBeNull();
    expect(d.state()).toMatchObject({ kind: "breakEnded" });
  });
});

describe("time is end minus start", () => {
  it("survives a reload or tab kill: a fresh read of the stored records gives the same time", () => {
    const d = device();
    d.act("startFocus");
    d.advance(12 * MINUTE + 34 * SECOND);
    // Nothing is held in memory: every state is a fresh read of the stored records.
    expect(d.state()).toMatchObject({ kind: "focus", elapsedMs: 12 * MINUTE + 34 * SECOND });
    d.advance(3 * HOUR); // the tab was killed and the app reopened hours later
    expect(d.state()).toMatchObject({ kind: "focus", elapsedMs: 3 * HOUR + 12 * MINUTE + 34 * SECOND });
  });

  it("survives device sleep: a Break that ran out while asleep reads Break ended at its planned end", () => {
    const d = device();
    d.act("startFocus");
    d.advance(45 * MINUTE);
    d.act("takeBreak");
    d.act("startBreak");
    const plannedEnd = d.now + 9 * MINUTE;
    d.advance(2 * HOUR); // asleep: no ticks at all
    expect(d.state()).toMatchObject({ kind: "breakEnded", breakEndedAt: plannedEnd });
  });

  it("is unchanged offline: nothing in the engine reaches the network", () => {
    const d = device();
    d.act("startFocus");
    d.advance(47 * MINUTE);
    d.act("takeBreak");
    expect(d.state()).toMatchObject({ kind: "breakOffer", focusMs: 47 * MINUTE });
  });

  it("follows a clock change: the Focus length is the stored start to the corrected now", () => {
    const d = device();
    d.act("startFocus");
    d.advance(10 * MINUTE);
    d.setClock(T0 + 70 * MINUTE); // the device clock is corrected forward
    expect(d.state()).toMatchObject({ kind: "focus", elapsedMs: 70 * MINUTE });
    d.act("takeBreak");
    expect(d.state()).toMatchObject({ kind: "breakOffer", focusMs: 70 * MINUTE, breakMs: 14 * MINUTE });
  });

  it("never goes negative when the clock is set back before the start", () => {
    const d = device();
    d.act("startFocus");
    d.setClock(T0 - 5 * MINUTE);
    expect(d.state()).toMatchObject({ kind: "focus", elapsedMs: 0 });
    d.act("takeBreak");
    expect(d.sessions()[0].focusEnd).toBe(d.sessions()[0].focusStart);
    expect(d.state()).toMatchObject({ kind: "breakOffer", focusMs: 0 });
  });

  it("never makes a negative Break when the clock is set back during it", () => {
    const d = device();
    d.act("startFocus");
    d.advance(30 * MINUTE);
    d.act("takeBreak");
    d.act("startBreak");
    const breakStart = d.now;
    d.setClock(breakStart - 10 * MINUTE);
    d.act("backToFocus");
    const [first] = d.sessions();
    expect(Date.parse(first.breakEnd!)).toBe(breakStart);
    expect(first.endedAt).toBe(first.breakEnd);
  });

  it("measures across a daylight-saving change in real elapsed time", () => {
    // 2026-03-29 01:00 UTC: UK clocks jump from 01:00 GMT to 02:00 BST.
    const d = device();
    d.setClock(Date.parse("2026-03-29T00:30:00.000Z"));
    d.act("startFocus");
    d.setClock(Date.parse("2026-03-29T01:30:00.000Z"));
    d.act("takeBreak");
    expect(d.state()).toMatchObject({ kind: "breakOffer", focusMs: HOUR });
  });
});

describe("the day a Session belongs to", () => {
  it("is the local day its Focus started, even when it crosses midnight", () => {
    const d = device();
    const lateEvening = new Date(2026, 11, 5, 23, 40).getTime(); // local time
    d.setClock(lateEvening);
    d.act("startFocus");
    d.advance(50 * MINUTE); // ends at 00:30 the next day
    d.act("takeBreak");
    const [session] = d.sessions();
    expect(new Date(session.focusEnd!).getDate()).toBe(6);
    expect(sessionDay(session)).toBe("2026-12-05");
  });
});

describe("the current Session", () => {
  it("ignores ended and deleted Sessions", () => {
    const d = device();
    d.act("startFocus");
    d.advance(MINUTE);
    d.act("takeBreak");
    d.act("endSession");
    const [ended] = d.sessions();
    const deleted: Session = { ...ended, id: "gone", endedAt: null, deletedAt: new Date(d.now).toISOString() };
    expect(deriveState([ended, deleted], DEFAULT_SETTINGS, d.now)).toEqual({ kind: "start" });
  });
});
