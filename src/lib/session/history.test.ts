import { describe, expect, it } from "vitest";
import {
  answerCheckIn,
  applyAction,
  DEFAULT_SETTINGS,
  deriveState,
  landEdit,
  setNote,
  type Action,
  type Session,
} from "./engine";
import {
  addSession,
  breakOf,
  changeFocusEnd,
  deleteSession,
  focusEndRange,
  historyByDay,
  historyOf,
  spanOf,
} from "./history";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const T0 = Date.parse("2026-12-05T08:53:00.000Z");
const at = (time: number) => new Date(time).toISOString();

/** A device's stored Sessions with a fake clock, as in engine.test.ts. */
function device() {
  let now = T0;
  let ids = 0;
  let sessions: Session[] = [];
  const store = (writes: readonly Session[]) => {
    const byId = new Map(sessions.map((s) => [s.id, s]));
    for (const write of writes) byId.set(write.id, write);
    sessions = [...byId.values()];
  };
  return {
    get now() {
      return now;
    },
    get sessions() {
      return sessions;
    },
    advance(by: number) {
      now += by;
    },
    act(action: Action) {
      const writes = applyAction(action, sessions, DEFAULT_SETTINGS, now, () => `s${++ids}`);
      if (!writes) throw new Error(`${action} not allowed`);
      store(writes);
    },
    write(write: Session | null) {
      if (!write) throw new Error("no write");
      store([write]);
      return write;
    },
    state: () => deriveState(sessions, DEFAULT_SETTINGS, now),
  };
}

/** Focus 45 min, then a 9 min Break (1/5), then Back to Focus 5 min in. */
function twoSessions() {
  const d = device();
  d.act("startFocus");
  d.advance(45 * MINUTE);
  d.act("takeBreak");
  d.act("startBreak");
  d.advance(5 * MINUTE);
  d.act("backToFocus");
  d.advance(20 * MINUTE);
  d.act("takeBreak");
  return d;
}

describe("History's list", () => {
  it("lists ended Focuses newest first, leaving out the running Focus and deleted Sessions", () => {
    const d = twoSessions();
    expect(historyOf(d.sessions).map((s) => s.id)).toEqual(["s2", "s1"]);
    d.act("startBreak");
    d.advance(4 * MINUTE + 1);
    d.act("startFocus");
    expect(historyOf(d.sessions).map((s) => s.id)).toEqual(["s2", "s1"]);
    d.write(deleteSession(d.sessions, "s1", d.now));
    expect(historyOf(d.sessions).map((s) => s.id)).toEqual(["s2"]);
  });

  it("groups by the local day the Focus started", () => {
    const d = twoSessions();
    const added = addSession(d.sessions, DEFAULT_SETTINGS, "a1", T0 - 24 * HOUR, T0 - 23 * HOUR, d.now);
    if (!("session" in added)) throw new Error("not added");
    d.write(added.session);
    const days = historyByDay(d.sessions);
    expect(days.map((day) => day.sessions.map((s) => s.id))).toEqual([["s2", "s1"], ["a1"]]);
  });

  it("gives a Break its times once started: the early end, or the plan while it runs", () => {
    const d = twoSessions();
    const [first, second] = [d.sessions[0], d.sessions[1]];
    expect(breakOf(first)).toEqual({ start: T0 + 45 * MINUTE, end: T0 + 50 * MINUTE });
    expect(breakOf(second)).toBeNull();
    d.act("startBreak");
    expect(breakOf(d.sessions[1])).toEqual({ start: d.now, end: d.now + 4 * MINUTE });
  });
});

describe("changing a past Focus's end", () => {
  it("recalculates a Break not yet started", () => {
    const d = twoSessions();
    expect(d.state()).toMatchObject({ kind: "breakOffer", focusMs: 20 * MINUTE, breakMs: 4 * MINUTE });
    d.advance(MINUTE);
    d.write(changeFocusEnd(d.sessions, "s2", T0 + 50 * MINUTE + 10 * MINUTE, d.now));
    expect(d.state()).toMatchObject({ kind: "breakOffer", focusMs: 10 * MINUTE, breakMs: 2 * MINUTE });
  });

  it("keeps a started Break as it was", () => {
    const d = twoSessions();
    const before = d.sessions[0];
    const changed = d.write(changeFocusEnd(d.sessions, "s1", T0 + 30 * MINUTE, d.now));
    expect(changed.focusEnd).toBe(at(T0 + 30 * MINUTE));
    expect(breakOf(changed)).toEqual(breakOf(before));
    expect([changed.breakStart, changed.breakPlannedEnd, changed.breakEnd]).toEqual([
      before.breakStart,
      before.breakPlannedEnd,
      before.breakEnd,
    ]);
  });

  it("keeps the end between a minute in and the first of now, its Break and the next Session", () => {
    const d = twoSessions();
    const [first, second] = d.sessions;
    expect(focusEndRange(d.sessions, first, d.now)).toEqual({ min: T0 + MINUTE, max: T0 + 45 * MINUTE });
    expect(focusEndRange(d.sessions, second, d.now)).toEqual({
      min: T0 + 51 * MINUTE,
      max: d.now,
    });
    expect(d.write(changeFocusEnd(d.sessions, "s1", T0, d.now)).focusEnd).toBe(at(T0 + MINUTE));
    expect(d.write(changeFocusEnd(d.sessions, "s1", T0 + 2 * HOUR, d.now)).focusEnd).toBe(at(T0 + 45 * MINUTE));
    // A Session closed without a Break can't run into the next Session either.
    const lone = device();
    lone.act("startFocus");
    lone.advance(30 * MINUTE);
    lone.act("takeBreak");
    lone.act("endSession");
    lone.advance(10 * MINUTE);
    lone.act("startFocus");
    const [ended] = lone.sessions;
    expect(focusEndRange(lone.sessions, ended, lone.now).max).toBe(T0 + 40 * MINUTE);
  });

  it("moves the close of a Session ended before its new end, and does nothing when unchanged", () => {
    const d = device();
    d.act("startFocus");
    d.advance(30 * MINUTE);
    d.act("takeBreak");
    d.act("endSession");
    d.advance(HOUR);
    const changed = d.write(changeFocusEnd(d.sessions, "s1", T0 + 50 * MINUTE, d.now));
    expect(changed).toMatchObject({ focusEnd: at(T0 + 50 * MINUTE), endedAt: at(T0 + 50 * MINUTE) });
    expect(changeFocusEnd(d.sessions, "s1", T0 + 50 * MINUTE, d.now)).toBeNull();
    expect(changeFocusEnd(d.sessions, "missing", T0, d.now)).toBeNull();
  });

  it("offers no Undo for an end chosen in History", () => {
    const d = device();
    d.act("startFocus");
    d.advance(30 * MINUTE);
    d.act("takeBreak");
    expect(d.state()).toMatchObject({ kind: "breakOffer", undoable: true });
    d.advance(1000);
    d.write(changeFocusEnd(d.sessions, "s1", T0 + 20 * MINUTE, d.now));
    expect(d.state()).toMatchObject({ kind: "breakOffer", undoable: false, focusMs: 20 * MINUTE });
  });
});

describe("Notes", () => {
  it("are one trimmed line on a Session whose Focus has ended, cleared when empty", () => {
    const d = device();
    d.act("startFocus");
    expect(setNote(d.sessions, "s1", "too soon", d.now)).toBeNull();
    d.advance(30 * MINUTE);
    d.act("takeBreak");
    expect(d.write(setNote(d.sessions, "s1", "  Went well  ", d.now)).note).toBe("Went well");
    expect(setNote(d.sessions, "s1", "Went well", d.now)).toBeNull();
    expect(d.write(setNote(d.sessions, "s1", " ", d.now)).note).toBeNull();
  });
});

describe("deleting a Session", () => {
  it("leaves a tombstone, and closes a running Session so the timer starts afresh", () => {
    const d = twoSessions();
    const deleted = d.write(deleteSession(d.sessions, "s2", d.now));
    expect(deleted).toMatchObject({ deletedAt: at(d.now), endedAt: at(d.now) });
    expect(d.state().kind).toBe("start");
    expect(deleteSession(d.sessions, "s2", d.now)).toBeNull();
    const closed = d.write(deleteSession(d.sessions, "s1", d.now));
    expect(closed).toMatchObject({ deletedAt: at(d.now), endedAt: at(T0 + 50 * MINUTE) });
  });
});

describe("adding a Session never started", () => {
  it("is a Focus with no Break, marked as added", () => {
    const d = device();
    d.advance(3 * HOUR);
    const result = addSession(d.sessions, DEFAULT_SETTINGS, "a1", T0, T0 + 40 * MINUTE, d.now, " Read ");
    expect(result).toEqual({
      session: expect.objectContaining({
        id: "a1",
        focusStart: at(T0),
        focusEnd: at(T0 + 40 * MINUTE),
        endedAt: at(T0 + 40 * MINUTE),
        breakStart: null,
        origin: "added",
        note: "Read",
        breakRatio: DEFAULT_SETTINGS.breakRatio,
      }),
    });
    if (!("session" in result)) return;
    d.write(result.session);
    expect(d.state().kind).toBe("start");
  });

  it("refuses an end before the start, under a minute, in the future, or over another Session", () => {
    const d = twoSessions();
    const add = (start: number, end: number) => addSession(d.sessions, DEFAULT_SETTINGS, "a", start, end, d.now);
    expect(add(T0 - HOUR, T0 - 2 * HOUR)).toEqual({ problem: "order" });
    expect(add(T0 - HOUR, T0 - HOUR + 59_000)).toEqual({ problem: "short" });
    expect(add(d.now - MINUTE, d.now + MINUTE)).toEqual({ problem: "future" });
    // Over the first Session's Break, and right after it: refused, then fine.
    expect(add(T0 + 48 * MINUTE, T0 + 49 * MINUTE)).toMatchObject({ problem: "overlap", with: { id: "s1" } });
    expect(add(T0 - HOUR, T0)).toHaveProperty("session");
  });
});

describe("landing an edit on what is stored", () => {
  const others = (sessions: readonly Session[], record: Session) =>
    sessions.map((s) => (s.id === record.id ? record : s));

  it("lands a field the edit changed, keeps what another window changed, and closes no earlier than the new end", () => {
    const d = twoSessions();
    const basis = d.sessions[1];
    // Another window ends the Session at 13:31-ish; this one, still on the Break offer, moves its end.
    d.advance(MINUTE);
    d.act("endSession");
    const stored = d.sessions[1];
    const earlier = changeFocusEnd([d.sessions[0], basis], "s2", T0 + 60 * MINUTE, d.now)!;
    expect(landEdit(d.sessions, basis, earlier)).toMatchObject({
      record: { focusEnd: at(T0 + 60 * MINUTE), endedAt: stored.endedAt },
      landed: "merged",
    });
    // Moved later than the close made meanwhile: closed at the new end instead.
    const later = changeFocusEnd([d.sessions[0], basis], "s2", d.now, d.now)!;
    expect(landEdit(d.sessions, basis, later).record).toMatchObject({ focusEnd: at(d.now), endedAt: at(d.now) });
  });

  it("refuses an end chosen before a Break that has started since, but lands a Note", () => {
    const d = twoSessions();
    const basis = d.sessions[1];
    d.act("startBreak");
    const stored = d.sessions[1];
    const moved = changeFocusEnd([d.sessions[0], basis], "s2", T0 + 60 * MINUTE, d.now)!;
    expect(landEdit(d.sessions, basis, moved)).toEqual({ record: null, landed: "refused" });
    // The end and a Note as one edit are refused together.
    const both = setNote([moved], "s2", "Good", d.now)!;
    expect(landEdit(d.sessions, basis, both)).toEqual({ record: null, landed: "refused" });
    const noted = setNote([basis], "s2", "Good", d.now)!;
    expect(landEdit(d.sessions, basis, noted)).toMatchObject({
      record: { note: "Good", breakStart: stored.breakStart },
      landed: "merged",
    });
  });

  it("refuses an end or an added Session over a Session another window saved since", () => {
    const d = device();
    d.act("startFocus");
    d.advance(30 * MINUTE);
    d.act("takeBreak");
    d.act("endSession");
    d.advance(HOUR);
    const seen = d.sessions;
    // Another window adds 09:33–09:50 (T0+40..T0+57 min).
    const added = addSession(seen, DEFAULT_SETTINGS, "a1", T0 + 40 * MINUTE, T0 + 57 * MINUTE, d.now);
    if (!("session" in added)) throw new Error("not added");
    const stored = [...seen, added.session];
    // This window, not having seen it, moves the first end past its start, and adds over it.
    const moved = changeFocusEnd(seen, "s1", T0 + 50 * MINUTE, d.now)!;
    expect(landEdit(stored, seen[0], moved).landed).toBe("refused");
    const over = addSession(seen, DEFAULT_SETTINGS, "a2", T0 + 45 * MINUTE, T0 + 55 * MINUTE, d.now);
    if (!("session" in over)) throw new Error("not added");
    expect(landEdit(stored, null, over.session).landed).toBe("refused");
    expect(landEdit(others(stored, added.session), null, added.session)).toEqual({ record: null, landed: "refused" });
  });

  it("lands an end moved into the gap before a Break started late, with another Session in that gap", () => {
    const d = device();
    d.act("startFocus");
    d.advance(30 * MINUTE);
    d.act("takeBreak"); // Focus 08:53–09:23, Break offered
    d.advance(20 * MINUTE);
    // Added while the offer waits: 09:28–09:33, in the gap before the Break.
    d.write(
      (addSession(d.sessions, DEFAULT_SETTINGS, "a1", T0 + 35 * MINUTE, T0 + 40 * MINUTE, d.now) as { session: Session })
        .session,
    );
    d.act("startBreak"); // 09:43
    const basis = d.sessions.find((s) => s.id === "s1")!;
    const shorter = changeFocusEnd(d.sessions, "s1", T0 + 25 * MINUTE, d.now)!;
    expect(landEdit(d.sessions, basis, shorter)).toMatchObject({
      record: { focusEnd: at(T0 + 25 * MINUTE), breakStart: basis.breakStart },
      landed: "written",
    });
  });

  it("lets a delete win, and lands nothing on a deleted Session", () => {
    const d = twoSessions();
    const basis = d.sessions[0];
    const noted = d.write(setNote(d.sessions, "s1", "Before", d.now));
    const deleted = deleteSession([basis], "s1", d.now)!;
    const landed = landEdit(d.sessions, basis, deleted);
    expect(landed).toMatchObject({ record: { deletedAt: at(d.now), note: "Before" }, landed: "written" });
    expect(landEdit(others(d.sessions, landed.record!), noted, setNote([noted], "s1", "After", d.now)!)).toEqual({
      record: null,
      landed: "refused",
    });
  });

  it("stores an added Session, and nothing for an edit to one that isn't stored", () => {
    const added = addSession([], DEFAULT_SETTINGS, "a1", T0, T0 + HOUR, T0 + 2 * HOUR);
    if (!("session" in added)) throw new Error("not added");
    expect(landEdit([], null, added.session)).toEqual({ record: added.session, landed: "written" });
    expect(landEdit([], added.session, added.session)).toEqual({ record: null, landed: "refused" });
  });
});

describe("Undo", () => {
  it("is still offered after “I stopped at…”: that end comes from a tap", () => {
    const d = device();
    d.act("startFocus");
    d.advance(2 * HOUR + MINUTE);
    const writes = answerCheckIn(d.sessions, DEFAULT_SETTINGS, d.now, { kind: "stoppedAt", at: T0 + HOUR });
    d.write(writes![0]);
    expect(d.state()).toMatchObject({ kind: "breakOffer", undoable: true, focusMs: HOUR });
  });

  it("isn't offered once a Session is added after the Focus: reopening it would cross that one", () => {
    const d = device();
    d.act("startFocus");
    d.advance(2 * HOUR + MINUTE);
    d.write(answerCheckIn(d.sessions, DEFAULT_SETTINGS, d.now, { kind: "stoppedAt", at: T0 + HOUR })![0]);
    const added = addSession(d.sessions, DEFAULT_SETTINGS, "a1", T0 + 90 * MINUTE, T0 + 100 * MINUTE, d.now);
    d.write((added as { session: Session }).session);
    expect(d.state()).toMatchObject({ kind: "breakOffer", undoable: false });
    expect(applyAction("undo", d.sessions, DEFAULT_SETTINGS, d.now, () => "x")).toBeNull();
  });
});

describe("the times typed to add a Session", () => {
  it("ends the next day when the end is at or before the start, across a clock change", () => {
    const zone = process.env.TZ;
    process.env.TZ = "Europe/London";
    try {
      // The clocks go forward at 01:00 on 29 March 2026; 01:15 on the 30th is an ordinary time.
      const night = spanOf("2026-03-29", "23:45", "01:15")!;
      expect(night.nextDay).toBe(true);
      expect(night.end - night.start).toBe(90 * MINUTE);
      expect(new Date(night.end).toLocaleString("en-GB")).toBe("30/03/2026, 01:15:00");
      expect(spanOf("2026-12-05", "09:00", "09:45")).toMatchObject({ nextDay: false });
      expect(spanOf("2026-12-05", "", "09:45")).toBeNull();
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  });
});
