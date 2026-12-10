import { describe, expect, it } from "vitest";
import {
  actionsFor,
  answerCheckIn,
  applyAction,
  CHECK_IN_WINDOW_MS,
  focusTodayMs,
  keptStored,
  mergeSession,
  rebaseEdit,
  setIntention,
  UNDO_MS,
  breakLengthMs,
  DEFAULT_SETTINGS,
  deriveState,
  sessionDay,
  settleBreak,
  type Action,
  type Answer,
  type CheckInFloor,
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
    act(action: Action, options?: { intention?: string }) {
      const writes = applyAction(action, sessions(), settings, now, () => `s${++ids}`, options);
      if (!writes) throw new Error(`${action} not allowed in ${deriveState(sessions(), settings, now).kind}`);
      const byId = new Map(sessions().map((s) => [s.id, s]));
      for (const write of writes) byId.set(write.id, write);
      stored = [...byId.values()].map((s) => JSON.stringify(s));
      return writes;
    },
    /** Answers the Check-in or corrects a Forgotten Focus; null when refused. */
    answer(answer: Answer, floor: CheckInFloor = null) {
      const writes = answerCheckIn(sessions(), settings, now, answer, floor);
      if (!writes) return null;
      const byId = new Map(sessions().map((s) => [s.id, s]));
      for (const write of writes) byId.set(write.id, write);
      stored = [...byId.values()].map((s) => JSON.stringify(s));
      return writes;
    },
    write(session: Session) {
      stored = sessions().map((s) => JSON.stringify(s.id === session.id ? session : s));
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
    const d = device({ ...DEFAULT_SETTINGS, breakRatio: 3 });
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
    expect(d.state()).toMatchObject({ kind: "start" });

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
    expect(d.state()).toMatchObject({ kind: "start" });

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
    expect(d.state()).toMatchObject({ kind: "start" });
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
    d.advance(10 * MINUTE);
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
    expect(deriveState([ended, deleted], DEFAULT_SETTINGS, d.now)).toMatchObject({ kind: "start" });
  });
});

describe("Undo", () => {
  it("returns to the same Focus with its start unchanged for 5 seconds after it ends", () => {
    const d = device();
    d.act("startFocus");
    const start = d.sessions()[0].focusStart;
    d.advance(40 * MINUTE);
    d.act("takeBreak");
    expect(d.state()).toMatchObject({ kind: "breakOffer", undoable: true });
    d.advance(UNDO_MS - 1);
    d.act("undo");
    const [session] = d.sessions();
    expect(session).toMatchObject({ focusStart: start, focusEnd: null, endedAt: null });
    expect(d.sessions()).toHaveLength(1);
    d.advance(5 * MINUTE);
    // The time between ending and Undo is part of the Focus: it never stopped.
    expect(d.state()).toMatchObject({ kind: "focus", elapsedMs: 45 * MINUTE + UNDO_MS - 1 });
  });

  it("is gone after 5 seconds, and when the clock is set back before the end", () => {
    const d = device();
    d.act("startFocus");
    d.advance(40 * MINUTE);
    d.act("takeBreak");
    d.advance(UNDO_MS);
    expect(d.state()).toMatchObject({ kind: "breakOffer", undoable: false });
    expect(() => d.act("undo")).toThrow();

    d.setClock(T0 + 30 * MINUTE);
    expect(d.state()).toMatchObject({ kind: "breakOffer", undoable: false });
  });

  it("is only offered on the Break offer", () => {
    const d = device();
    expect(actionsFor(d.state()).other).toEqual([]);
    d.act("startFocus");
    expect(() => d.act("undo")).toThrow();
    d.advance(10 * MINUTE);
    d.act("takeBreak");
    d.act("startBreak");
    expect(() => d.act("undo")).toThrow();
  });
});

describe("Undo after the clock is set back before the Focus started", () => {
  it("is still offered for 5 seconds from the tap", () => {
    const d = device();
    d.act("startFocus");
    d.advance(10 * MINUTE);
    d.setClock(T0 - 50 * MINUTE); // before the start
    d.act("takeBreak");
    const [session] = d.sessions();
    expect(session.focusEnd).toBe(session.focusStart); // clamped: no negative Focus
    expect(d.state()).toMatchObject({ kind: "breakOffer", undoable: true });
    d.advance(UNDO_MS);
    expect(d.state()).toMatchObject({ kind: "breakOffer", undoable: false });
  });
});

describe("a Session started on a device whose clock is ahead (#45)", () => {
  it("takes this device's tap anyway: its edit is stamped after the start, and Undo runs from the tap", () => {
    const d = device();
    d.act("startFocus"); // on the other device, its clock 20 seconds ahead
    d.setClock(T0 - 20 * SECOND + 3 * SECOND); // this device: 3 seconds later, by its clock
    d.act("takeBreak");
    const [session] = d.sessions();
    expect(session.updatedAt.focusEnd! > session.updatedAt.focusStart!).toBe(true);
    expect(session.updatedAt.breakRatio).toBe(session.updatedAt.focusEnd);
    expect(d.state()).toMatchObject({ kind: "breakOffer", undoable: true });
    d.advance(UNDO_MS);
    expect(d.state()).toMatchObject({ kind: "breakOffer", undoable: false });
  });
});

describe("a Focus under one minute", () => {
  it("is offered for discard in the quiet slot instead of End session", () => {
    const d = device();
    d.act("startFocus");
    d.advance(59 * SECOND);
    d.act("takeBreak");
    expect(d.state()).toMatchObject({ kind: "breakOffer", discardable: true });
    expect(actionsFor(d.state()).quiet).toBe("discard");
    expect(() => d.act("endSession")).toThrow();

    d.act("discard");
    const [session] = d.sessions();
    expect(session.deletedAt).toBe(new Date(d.now).toISOString());
    expect(session.updatedAt.deletedAt).toBe(session.deletedAt);
    expect(d.state()).toMatchObject({ kind: "start", todayMs: null });
  });

  it("isn't offered from a minute on", () => {
    const d = device();
    d.act("startFocus");
    d.advance(MINUTE);
    d.act("takeBreak");
    expect(d.state()).toMatchObject({ kind: "breakOffer", discardable: false });
    expect(actionsFor(d.state()).quiet).toBe("endSession");
    expect(() => d.act("discard")).toThrow();
  });
});

describe("the Intention", () => {
  it("is kept from the start screen, trimmed, and left out when empty", () => {
    const d = device();
    d.act("startFocus", { intention: "  Draft the quarterly review  " });
    expect(d.sessions()[0].intention).toBe("Draft the quarterly review");

    const empty = device();
    empty.act("startFocus", { intention: "   " });
    expect(empty.sessions()[0].intention).toBeNull();
  });

  it("can be added or edited during Focus, and cleared", () => {
    const d = device();
    d.act("startFocus");
    d.advance(5 * MINUTE);
    const added = setIntention(d.sessions(), "Read the spec", d.now);
    expect(added).toMatchObject({ intention: "Read the spec", focusEnd: null });
    expect(added!.updatedAt.intention).toBe(new Date(d.now).toISOString());
    d.write(added!);
    expect(setIntention(d.sessions(), " Read the spec ", d.now)).toBeNull();
    expect(setIntention(d.sessions(), "", d.now)).toMatchObject({ intention: null });
    expect(d.sessions()[0].focusStart).toBe(new Date(T0).toISOString());
  });

  it("keeps an edit made after the clock is set back before its last one", () => {
    const d = device();
    d.act("startFocus", { intention: "Read the spec" });
    d.advance(5 * MINUTE);
    const stored = d.sessions()[0];
    const edited = setIntention(d.sessions(), "Write the summary", T0 - HOUR)!;
    expect(mergeSession(stored, edited).intention).toBe("Write the summary");
    const cleared = setIntention([mergeSession(stored, edited)], "", T0 - 2 * HOUR)!;
    expect(mergeSession(mergeSession(stored, edited), cleared).intention).toBeNull();
  });

  it("can't be set outside a running Focus", () => {
    const d = device();
    expect(setIntention(d.sessions(), "x", d.now)).toBeNull();
    d.act("startFocus");
    d.advance(MINUTE);
    d.act("takeBreak");
    expect(setIntention(d.sessions(), "x", d.now)).toBeNull();
  });

  it("is capped at 200 characters", () => {
    const d = device();
    d.act("startFocus", { intention: "a".repeat(300) });
    expect(d.sessions()[0].intention).toHaveLength(200);
  });
});

describe("today's Focus", () => {
  it("adds up every ended Focus that started today, local time", () => {
    const d = device();
    expect(d.state()).toMatchObject({ kind: "start", todayMs: null, breakRatio: 5 });
    d.act("startFocus");
    d.advance(47 * MINUTE);
    d.act("takeBreak");
    d.act("endSession");
    d.act("startFocus");
    d.advance(HOUR);
    d.act("takeBreak");
    d.act("endSession");
    expect(d.state()).toMatchObject({ kind: "start", todayMs: HOUR + 47 * MINUTE });
  });

  it("leaves out yesterday, a running Focus and discarded Sessions", () => {
    const d = device();
    d.setClock(new Date(2026, 11, 4, 23, 30).getTime());
    d.act("startFocus");
    d.advance(50 * MINUTE); // into the 5th, but it belongs to the 4th
    d.act("takeBreak");
    d.act("endSession");
    expect(focusTodayMs(d.sessions(), d.now)).toBeNull();
    d.act("startFocus");
    expect(focusTodayMs(d.sessions(), d.now + HOUR)).toBeNull();
    d.advance(30 * SECOND);
    d.act("takeBreak");
    d.act("discard");
    expect(focusTodayMs(d.sessions(), d.now)).toBeNull();
  });
});

describe("merging a write with the stored Session", () => {
  it("keeps each field from whichever side edited it last", () => {
    const d = device();
    d.act("startFocus");
    const [older] = d.sessions();
    d.advance(MINUTE);
    const named = setIntention(d.sessions(), "Read the spec", d.now)!;
    d.advance(MINUTE);
    // A stale copy ends the Focus without having seen the Intention.
    const ended = applyAction("takeBreak", [older], DEFAULT_SETTINGS, d.now, () => "x")![0];
    const merged = mergeSession(named, ended);
    expect(merged).toMatchObject({ intention: "Read the spec", focusEnd: ended.focusEnd });
    expect(merged.updatedAt.intention).toBe(named.updatedAt.intention);

    // A later clear wins over the older Intention.
    d.advance(MINUTE);
    const cleared = setIntention([named], "", d.now)!;
    expect(mergeSession(named, cleared).intention).toBeNull();
  });

  it("keeps the write's phase even when a clock set back makes it look older", () => {
    const d = device();
    d.act("startFocus");
    d.advance(10 * MINUTE);
    const [stored] = d.sessions();
    const named = setIntention([stored], "Read the spec", d.now)!;
    d.setClock(d.now - HOUR); // the clock is set back
    d.advance(30 * MINUTE);
    const ended = applyAction("takeBreak", [named], DEFAULT_SETTINGS, d.now, () => "x")![0];
    const merged = mergeSession(named, ended);
    expect(merged.focusEnd).toBe(ended.focusEnd);
    expect(merged.focusEnd).not.toBeNull();
    expect(merged.intention).toBe("Read the spec");
  });

  it("lets the edit committed last win, even when a clock set back stamps it earlier", () => {
    const d = device();
    d.act("startFocus");
    d.advance(10 * MINUTE);
    const [basis] = d.sessions(); // a stale window's copy
    // Another window, with the clock set back, edits twice and its stamps
    // move just past the Intention's stamp at the start.
    const first = setIntention([basis], "Read the spec", T0 - HOUR)!;
    const stored = setIntention([first], "Read it again", T0 - HOUR)!;
    // The stale window edits from its copy, stamped one edit behind.
    const edited = setIntention([basis], "Write the summary", T0 - HOUR + SECOND)!;
    expect(edited.updatedAt.intention! < stored.updatedAt.intention!).toBe(true);
    const merged = mergeSession(stored, edited, basis);
    expect(merged.intention).toBe("Write the summary");
    expect(merged.updatedAt.intention! > stored.updatedAt.intention!).toBe(true);
    // Without its copy to go by, the older stamp loses.
    expect(mergeSession(stored, edited).intention).toBe("Read it again");
  });

  it("keeps a newer stored Intention that the write only carries along, and says so", () => {
    const d = device();
    d.act("startFocus");
    d.advance(MINUTE);
    const [basis] = d.sessions();
    const named = setIntention([basis], "Read the spec", T0 - HOUR)!; // clock set back
    const ended = applyAction("takeBreak", [basis], DEFAULT_SETTINGS, T0 - HOUR, () => "x")![0];
    const merged = mergeSession(named, ended, basis);
    expect(merged.intention).toBe("Read the spec");
    expect(keptStored(merged, ended)).toBe(true);
    const renamed = setIntention([named], "Read it again", T0)!;
    expect(keptStored(mergeSession(named, renamed, named), renamed)).toBe(false);
  });
});

describe("an Intention edit after another window changed the phase", () => {
  it("lands on the stored Session and keeps its phase", () => {
    const d = device();
    d.act("startFocus");
    d.advance(10 * MINUTE);
    const [basis] = d.sessions(); // the stale window's Focus
    const ended = applyAction("takeBreak", [basis], DEFAULT_SETTINGS, d.now, () => "x")![0];
    d.advance(SECOND);
    const named = setIntention([basis], "Read the spec", d.now)!;
    const rebased = rebaseEdit(ended, named, basis)!;
    expect(rebased).toMatchObject({ intention: "Read the spec", focusEnd: ended.focusEnd });
    expect(rebased.updatedAt.focusEnd).toBe(ended.updatedAt.focusEnd);
    expect(rebased.lastSeenAt).toBe(ended.lastSeenAt);
  });

  it("isn't made for a write that changes the phase", () => {
    const d = device();
    d.act("startFocus");
    d.advance(10 * MINUTE);
    const [basis] = d.sessions();
    const ended = applyAction("takeBreak", [basis], DEFAULT_SETTINGS, d.now, () => "x")![0];
    const endedAgain = applyAction("takeBreak", [basis], DEFAULT_SETTINGS, d.now + SECOND, () => "x")![0];
    expect(rebaseEdit(ended, endedAgain, basis)).toBeNull();
    expect(rebaseEdit(ended, setIntention([basis], "x", d.now)!, null)).toBeNull();
  });
});

describe("the Check-in", () => {
  const MARK = 2 * HOUR;
  const at = (time: number) => new Date(time).toISOString();

  it("is due at the mark, 2 h by default, and answerable for 30 minutes", () => {
    const d = device();
    d.act("startFocus");
    d.advance(MARK - 1);
    expect(d.state()).toMatchObject({ kind: "focus", checkIn: "ahead", checkInAt: T0 + MARK });
    d.advance(1);
    expect(d.state()).toMatchObject({ kind: "focus", checkIn: "due" });
    d.advance(CHECK_IN_WINDOW_MS - 1);
    expect(d.state()).toMatchObject({ kind: "focus", checkIn: "due" });
    d.advance(1);
    expect(d.state()).toMatchObject({ kind: "focus", checkIn: "forgotten" });
  });

  it("asks at the mark in the settings", () => {
    const d = device({ ...DEFAULT_SETTINGS, checkInMinutes: 90 });
    d.act("startFocus");
    d.advance(90 * MINUTE);
    expect(d.state()).toMatchObject({ kind: "focus", checkIn: "due", checkInAt: T0 + 90 * MINUTE });
  });

  it("takes no Take a break until it is answered, and asks only once", () => {
    const d = device();
    d.act("startFocus");
    d.advance(MARK + MINUTE);
    expect(actionsFor(d.state())).toEqual({ primary: null, quiet: null, other: [] });
    expect(applyAction("takeBreak", d.sessions(), DEFAULT_SETTINGS, d.now, () => "x")).toBeNull();

    d.answer({ kind: "keepGoing" });
    expect(d.sessions()[0].checkInAnsweredAt).toBe(at(d.now));
    expect(d.state()).toMatchObject({ kind: "focus", checkIn: "answered" });
    d.advance(10 * HOUR); // never a second Check-in, never forgotten
    expect(d.state()).toMatchObject({ kind: "focus", checkIn: "answered" });
    d.act("takeBreak");
    expect(d.state()).toMatchObject({ kind: "breakOffer", focusMs: 12 * HOUR + MINUTE });
  });

  it("ends the Focus at the time chosen in “When did you stop?” and offers its Break", () => {
    const d = device();
    d.act("startFocus");
    d.advance(MARK + 12 * MINUTE);
    d.answer({ kind: "stoppedAt", at: T0 + MARK - 25 * MINUTE });
    expect(d.state()).toMatchObject({
      kind: "breakOffer",
      focusEnd: T0 + 95 * MINUTE,
      focusMs: 95 * MINUTE,
      breakMs: 19 * MINUTE,
      breakUntil: d.now + 19 * MINUTE,
    });
    expect(d.sessions()[0]).toMatchObject({ checkInAnsweredAt: at(d.now), endedAt: null });
  });

  it("keeps a chosen end between a minute into the Focus and now", () => {
    const d = device();
    d.act("startFocus");
    d.advance(MARK + 5 * MINUTE);
    d.answer({ kind: "stoppedAt", at: T0 - HOUR });
    expect(d.state()).toMatchObject({ kind: "breakOffer", focusMs: MINUTE });

    const later = device();
    later.act("startFocus");
    later.advance(MARK + 5 * MINUTE);
    later.answer({ kind: "stoppedAt", at: later.now + HOUR });
    expect(later.state()).toMatchObject({ kind: "breakOffer", focusMs: MARK + 5 * MINUTE });
  });

  it("isn't answered before its mark, nor once its window has run out", () => {
    const d = device();
    d.act("startFocus");
    d.advance(MARK - MINUTE);
    expect(d.answer({ kind: "keepGoing" })).toBeNull();
    expect(d.answer({ kind: "keep" })).toBeNull();
    d.advance(MINUTE + CHECK_IN_WINDOW_MS);
    expect(d.answer({ kind: "keepGoing" })).toBeNull();
    expect(d.answer({ kind: "stoppedAt", at: T0 + MARK })).toBeNull();
    expect(d.state()).toMatchObject({ kind: "focus", checkIn: "forgotten" });
  });

  it("never ends the Focus after now when the clock is set back to its first minute", () => {
    for (const answer of [
      { kind: "stoppedAt", at: T0 + 2 * HOUR },
      { kind: "trim", at: T0 + 2 * HOUR },
    ] as const) {
      const d = device();
      d.act("startFocus");
      d.setClock(T0 + 30 * SECOND);
      const floor = answer.kind === "trim" ? "forgotten" : "due";
      const [session] = d.answer(answer, floor)!;
      expect(session.focusEnd).toBe(at(T0 + 30 * SECOND));
      if (session.endedAt) expect(Date.parse(session.endedAt)).toBeGreaterThanOrEqual(T0 + 30 * SECOND);
    }
  });

  it("is held at what the caller has seen when the clock is set back", () => {
    const d = device();
    d.act("startFocus");
    d.advance(MARK + 40 * MINUTE); // forgotten, then the clock goes back an hour
    d.setClock(d.now - HOUR);
    expect(d.state()).toMatchObject({ checkIn: "ahead" });
    expect(deriveState(d.sessions(), DEFAULT_SETTINGS, d.now, "due")).toMatchObject({ checkIn: "due" });
    expect(deriveState(d.sessions(), DEFAULT_SETTINGS, d.now, "forgotten")).toMatchObject({ checkIn: "forgotten" });
    expect(d.answer({ kind: "keepGoing" }, "forgotten")).toBeNull();
    expect(d.answer({ kind: "discard" }, "forgotten")).not.toBeNull();
  });

  it("never holds a Forgotten Focus back: the wall clock moves it on past the window", () => {
    const d = device();
    d.act("startFocus");
    d.advance(MARK + CHECK_IN_WINDOW_MS);
    expect(deriveState(d.sessions(), DEFAULT_SETTINGS, d.now, "due")).toMatchObject({ checkIn: "forgotten" });
  });

  it("doesn't touch a Focus that has ended or a Break", () => {
    const d = device();
    d.act("startFocus");
    d.advance(30 * MINUTE);
    d.act("takeBreak");
    d.act("startBreak");
    d.advance(3 * HOUR);
    expect(d.answer({ kind: "keepGoing" }, "due")).toBeNull();
    expect(d.answer({ kind: "keep" }, "forgotten")).toBeNull();
    expect(d.state()).toMatchObject({ kind: "breakEnded" });
  });
});

describe("a Forgotten Focus", () => {
  const MARK = 2 * HOUR;
  const at = (time: number) => new Date(time).toISOString();

  function forgotten(after = 5 * HOUR + 32 * MINUTE) {
    const d = device();
    d.act("startFocus", { intention: "Draft the spec" });
    d.advance(after);
    expect(d.state()).toMatchObject({ kind: "focus", checkIn: "forgotten" });
    return d;
  }

  it("is kept all: the Focus ends now and the Session closes", () => {
    const d = forgotten();
    d.answer({ kind: "keep" });
    expect(d.state()).toMatchObject({ kind: "start", todayMs: 5 * HOUR + 32 * MINUTE });
    expect(d.sessions()[0]).toMatchObject({
      focusEnd: at(d.now),
      endedAt: at(d.now),
      breakStart: null,
      checkInAnsweredAt: null,
      deletedAt: null,
      intention: "Draft the spec",
    });
  });

  it("is trimmed to a chosen end, and the Session closes now", () => {
    const d = forgotten();
    d.answer({ kind: "trim", at: T0 + MARK - 10 * MINUTE });
    expect(d.state()).toMatchObject({ kind: "start", todayMs: 110 * MINUTE });
    expect(d.sessions()[0]).toMatchObject({
      focusEnd: at(T0 + 110 * MINUTE),
      endedAt: at(d.now),
      breakStart: null,
      deletedAt: null,
    });
  });

  it("is trimmed no shorter than a minute and no later than now", () => {
    const short = forgotten();
    short.answer({ kind: "trim", at: T0 });
    expect(short.sessions()[0].focusEnd).toBe(at(T0 + MINUTE));
    const long = forgotten();
    long.answer({ kind: "trim", at: long.now + HOUR });
    expect(long.sessions()[0].focusEnd).toBe(at(long.now));
  });

  it("is discarded: left out of today's Focus, and the Session closes", () => {
    const d = forgotten();
    d.answer({ kind: "discard" });
    expect(d.state()).toMatchObject({ kind: "start", todayMs: null });
    expect(d.sessions()[0]).toMatchObject({ deletedAt: at(d.now), endedAt: at(d.now) });
  });

  it("is settled only by a Correction", () => {
    const d = forgotten();
    expect(actionsFor(d.state())).toEqual({ primary: null, quiet: null, other: [] });
    expect(applyAction("takeBreak", d.sessions(), DEFAULT_SETTINGS, d.now, () => "x")).toBeNull();
    expect(d.answer({ kind: "keepGoing" })).toBeNull();
    expect(d.answer({ kind: "stoppedAt", at: T0 + MARK })).toBeNull();
  });

  it("comes back the same after a reload: it is derived from the stored times", () => {
    const d = forgotten(MARK + CHECK_IN_WINDOW_MS);
    const reread = deriveState(d.sessions(), DEFAULT_SETTINGS, d.now);
    expect(reread).toMatchObject({ kind: "focus", checkIn: "forgotten", elapsedMs: MARK + CHECK_IN_WINDOW_MS });
  });
});

describe("an answered Check-in", () => {
  it("is a phase: the write carries it, and a write that hadn't seen it doesn't remove it", () => {
    const d = device();
    d.act("startFocus");
    d.advance(2 * HOUR + MINUTE);
    const [basis] = d.sessions();
    const [answered] = d.answer({ kind: "keepGoing" })!;
    // A stale window corrects the same Focus later: the rebase refuses it.
    d.advance(40 * MINUTE);
    const [discarded] = answerCheckIn([basis], DEFAULT_SETTINGS, d.now, { kind: "discard" })!;
    expect(rebaseEdit(answered, discarded, basis)).toBeNull();
    // An Intention edit from that window lands, keeping the answer.
    const named = setIntention([basis], "Read", d.now)!;
    expect(rebaseEdit(answered, named, basis)).toMatchObject({
      intention: "Read",
      checkInAnsweredAt: answered.checkInAnsweredAt,
    });
  });
});
