import { describe, expect, it } from "vitest";
import type { Session } from "@/lib/session/engine";
import { alertChange, checkInChange, heldAlert, SENDING_MS, wantedAlert, wantedCheckIn } from "./plan";

const T0 = Date.parse("2026-12-06T14:00:00Z");
const iso = (time: number) => new Date(time).toISOString();
const MIN = 60_000;

function session(extra: Partial<Session> = {}): Session {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    focusStart: iso(T0 - 50 * MIN),
    focusEnd: iso(T0),
    breakRatio: 5,
    breakStart: iso(T0),
    breakPlannedEnd: iso(T0 + 10 * MIN),
    breakEnd: null,
    endedAt: null,
    checkInAnsweredAt: null,
    intention: null,
    note: null,
    tagIds: [],
    origin: "timer",
    updatedAt: {},
    deletedAt: null,
    lastSeenAt: iso(T0),
    ...extra,
  };
}

const running = session();
const pending = { sessionId: running.id, at: running.breakPlannedEnd! };

describe("wantedAlert", () => {
  it("is the running Break's planned end", () => {
    expect(wantedAlert([running], T0 + MIN)).toEqual(pending);
  });

  it("is none during Focus, on the Break offer, or once the Break has ended", () => {
    expect(wantedAlert([session({ focusEnd: null, breakStart: null, breakPlannedEnd: null })], T0)).toBeNull();
    expect(wantedAlert([session({ breakStart: null, breakPlannedEnd: null })], T0)).toBeNull();
    expect(wantedAlert([running], T0 + 10 * MIN)).toBeNull();
    expect(wantedAlert([session({ breakEnd: iso(T0 + 2 * MIN) })], T0 + 3 * MIN)).toBeNull();
  });
});

describe("alertChange", () => {
  it("schedules the Alert when a Break starts", () => {
    expect(alertChange([running], null, T0)).toEqual({ schedule: pending });
  });

  it("does nothing while the scheduled Break runs", () => {
    expect(alertChange([running], pending, T0 + MIN)).toBeNull();
  });

  it("asks again for an Alert whose answer never came, while its Break runs", () => {
    expect(alertChange([running], { ...pending, unconfirmed: true }, T0 + MIN)).toEqual({ schedule: pending });
  });

  it("cancels an Alert whose answer never came once its Break ends early: the server may have it", () => {
    const early = session({ breakEnd: iso(T0 + 3 * MIN), endedAt: iso(T0 + 3 * MIN) });
    const asked = { ...pending, unconfirmed: true };
    expect(alertChange([early], asked, T0 + 3 * MIN)).toEqual({ cancel: asked });
  });

  it("schedules again when the planned end changes", () => {
    const later = session({ breakPlannedEnd: iso(T0 + 12 * MIN) });
    expect(alertChange([later], pending, T0)).toEqual({ schedule: { sessionId: running.id, at: later.breakPlannedEnd } });
  });

  it("schedules a new Break's Alert over an earlier Session's", () => {
    const next = session({ id: "22222222-2222-4222-8222-222222222222", focusStart: iso(T0 + 20 * MIN), focusEnd: iso(T0 + 70 * MIN), breakStart: iso(T0 + 70 * MIN), breakPlannedEnd: iso(T0 + 80 * MIN) });
    const done = session({ breakEnd: iso(T0 + 10 * MIN), endedAt: iso(T0 + 20 * MIN) });
    expect(alertChange([done, next], pending, T0 + 71 * MIN)).toEqual({ forget: pending });
    expect(alertChange([done, next], null, T0 + 71 * MIN)).toEqual({ schedule: { sessionId: next.id, at: next.breakPlannedEnd } });
  });

  it("cancels an earlier Break that ended early before scheduling the next, even when that cancel never got through", () => {
    const early = session({ breakEnd: iso(T0 + 3 * MIN), endedAt: iso(T0 + 3 * MIN) });
    const next = session({ id: "22222222-2222-4222-8222-222222222222", focusStart: iso(T0 + 3 * MIN), focusEnd: iso(T0 + 8 * MIN), breakStart: iso(T0 + 8 * MIN), breakPlannedEnd: iso(T0 + 10 * MIN) });
    expect(alertChange([early, next], pending, T0 + 8 * MIN)).toEqual({ cancel: pending });
  });

  it("cancels an unended earlier Break's Alert still ahead when a newer Session runs", () => {
    const next = session({ id: "22222222-2222-4222-8222-222222222222", focusStart: iso(T0 + 5 * MIN), focusEnd: iso(T0 + 6 * MIN), breakStart: iso(T0 + 6 * MIN), breakPlannedEnd: iso(T0 + 8 * MIN) });
    expect(alertChange([running, next], pending, T0 + 6 * MIN)).toEqual({ cancel: pending });
  });

  it("cancels when the Break ends early (Back to Focus)", () => {
    const early = session({ breakEnd: iso(T0 + 3 * MIN), endedAt: iso(T0 + 3 * MIN) });
    const focus = session({ id: "33333333-3333-4333-8333-333333333333", focusStart: iso(T0 + 3 * MIN), focusEnd: null, breakStart: null, breakPlannedEnd: null });
    expect(alertChange([early, focus], pending, T0 + 3 * MIN)).toEqual({ cancel: pending });
  });

  it("cancels when the Session is deleted", () => {
    const deleted = session({ deletedAt: iso(T0 + MIN), endedAt: iso(T0 + MIN) });
    expect(alertChange([deleted], pending, T0 + MIN)).toEqual({ cancel: pending });
    expect(alertChange([], pending, T0 + MIN)).toEqual({ cancel: pending });
  });

  it("cancels when an edit in History ends the Break before its planned end", () => {
    const edited = session({ breakEnd: iso(T0 + 4 * MIN), endedAt: iso(T0 + 4 * MIN) });
    expect(alertChange([edited], pending, T0 + 6 * MIN)).toEqual({ cancel: pending });
  });

  it("keeps a ran-out Break's Alert, uncancelled, until it can no longer be sent", () => {
    const at = Date.parse(pending.at);
    const ranOut = session({ breakEnd: running.breakPlannedEnd });
    const closed = session({ breakEnd: running.breakPlannedEnd, endedAt: iso(T0 + 11 * MIN) });
    for (const ended of [ranOut, running, closed]) {
      expect(alertChange([ended], pending, at)).toBeNull();
      expect(alertChange([ended], pending, at + SENDING_MS - 1)).toBeNull();
      expect(alertChange([ended], pending, at + SENDING_MS)).toEqual({ forget: pending });
    }
  });

  it("cancels a ran-out Break's Alert when its Session is deleted or edited while it can still be sent", () => {
    const at = Date.parse(pending.at);
    const deleted = session({ breakEnd: running.breakPlannedEnd, endedAt: iso(at + MIN), deletedAt: iso(at + 2 * MIN) });
    expect(alertChange([deleted], pending, at + 2 * MIN)).toEqual({ cancel: pending });
    const edited = session({ breakPlannedEnd: iso(at - MIN), breakEnd: iso(at - MIN), endedAt: iso(at + MIN) });
    expect(alertChange([edited], pending, at + 2 * MIN)).toEqual({ cancel: pending });
  });

  it("forgets a ran-out Break's Alert at once when a new Break's Alert replaces it", () => {
    const at = Date.parse(pending.at);
    const ranOut = session({ breakEnd: running.breakPlannedEnd, endedAt: iso(at) });
    const next = session({ id: "22222222-2222-4222-8222-222222222222", focusStart: iso(at), focusEnd: iso(at + MIN), breakStart: iso(at + MIN), breakPlannedEnd: iso(at + 3 * MIN) });
    expect(alertChange([ranOut, next], pending, at + 2 * MIN)).toEqual({ forget: pending });
  });

  it("cancels an unconfirmed ran-out Alert before a new Break's, since its schedule may still be on its way", () => {
    const at = Date.parse(pending.at);
    const asked = { ...pending, unconfirmed: true };
    const ranOut = session({ breakEnd: running.breakPlannedEnd, endedAt: iso(at) });
    const next = session({ id: "22222222-2222-4222-8222-222222222222", focusStart: iso(at), focusEnd: iso(at + MIN), breakStart: iso(at + MIN), breakPlannedEnd: iso(at + SENDING_MS + 3 * MIN) });
    expect(alertChange([ranOut, next], asked, at + 2 * MIN)).toEqual({ cancel: asked });
    // Even once it can no longer be sent: the Alert it was to replace may still be pending.
    expect(alertChange([ranOut, next], asked, at + SENDING_MS)).toEqual({ cancel: asked });
  });

  it("still cancels while a send can be tried again after the Alert's time, then lets it go", () => {
    const at = Date.parse(pending.at);
    const deleted = session({ deletedAt: iso(T0 + 11 * MIN), endedAt: iso(T0 + 11 * MIN) });
    // Deleted while a failed send waits to be tried again: the cancel stops it.
    expect(alertChange([deleted], pending, at + MIN)).toEqual({ cancel: pending });
    // Past every retry, a cancel changes nothing: it is let go, and the next Break goes ahead.
    const early = session({ breakEnd: iso(T0 + 3 * MIN), endedAt: iso(T0 + 3 * MIN) });
    const next = session({ id: "22222222-2222-4222-8222-222222222222", focusStart: iso(T0 + 3 * MIN), focusEnd: iso(at + SENDING_MS), breakStart: iso(at + SENDING_MS), breakPlannedEnd: iso(at + SENDING_MS + 2 * MIN) });
    expect(alertChange([early, next], pending, at + SENDING_MS - 1)).toEqual({ cancel: pending });
    expect(alertChange([early, next], pending, at + SENDING_MS)).toEqual({ forget: pending });
  });

  it("compares instants, not their spelling", () => {
    const spelled = { sessionId: running.id, at: "2026-12-06T14:10:00Z" };
    expect(alertChange([running], spelled, T0)).toBeNull();
  });
});

describe("the Check-in", () => {
  // A Focus started at T0, with the 2 h mark: its Check-in at 16:00.
  const MARK = 120;
  const focus = session({ focusStart: iso(T0), focusEnd: null, breakStart: null, breakPlannedEnd: null });
  const at = T0 + 2 * 60 * MIN;
  const checkIn = { sessionId: focus.id, at: iso(at) };

  it("is wanted at the mark while the Focus runs unanswered", () => {
    expect(wantedCheckIn([focus], MARK, T0)).toEqual(checkIn);
    expect(wantedCheckIn([focus], 60, T0 + MIN)).toEqual({ sessionId: focus.id, at: iso(T0 + 60 * MIN) });
    expect(checkInChange([focus], MARK, null, T0)).toEqual({ schedule: checkIn });
    expect(checkInChange([focus], MARK, checkIn, T0 + MIN)).toBeNull();
  });

  it("isn't wanted during a Break, once answered, or once its time has come", () => {
    expect(wantedCheckIn([running], MARK, T0)).toBeNull();
    expect(wantedCheckIn([session({ ...focus, checkInAnsweredAt: iso(T0 + MIN) })], MARK, T0 + MIN)).toBeNull();
    expect(wantedCheckIn([focus], MARK, at)).toBeNull();
    expect(checkInChange([focus], MARK, null, at)).toBeNull();
  });

  it("asks again for a Check-in whose answer never came, while its Focus runs", () => {
    expect(checkInChange([focus], MARK, { ...checkIn, unconfirmed: true }, T0 + MIN)).toEqual({ schedule: checkIn });
  });

  it("cancels a Check-in whose answer never came before asking for a new time, so the late request can't win", () => {
    const asked = { ...checkIn, id: "a", unconfirmed: true };
    expect(checkInChange([focus], 180, asked, T0 + MIN)).toEqual({ cancel: asked });
    expect(checkInChange([focus], 180, null, T0 + MIN)).toEqual({ schedule: { sessionId: focus.id, at: iso(T0 + 180 * MIN) } });
    const breakAsked = { ...pending, id: "b", unconfirmed: true };
    expect(alertChange([session({ breakPlannedEnd: iso(T0 + 12 * MIN) })], breakAsked, T0)).toEqual({ cancel: breakAsked });
  });

  it("moves with the mark: a new mark schedules it again", () => {
    expect(checkInChange([focus], 180, checkIn, T0 + MIN)).toEqual({ schedule: { sessionId: focus.id, at: iso(T0 + 180 * MIN) } });
  });

  it("moves with the Focus start when an edit changes it", () => {
    const edited = session({ ...focus, focusStart: iso(T0 - 10 * MIN) });
    expect(checkInChange([edited], MARK, checkIn, T0 + MIN)).toEqual({ schedule: { sessionId: focus.id, at: iso(at - 10 * MIN) } });
  });

  it("cancels it when the Focus ends before the mark", () => {
    const ended = session({ ...focus, focusEnd: iso(T0 + 50 * MIN) });
    const onBreak = session({ ...ended, breakStart: iso(T0 + 50 * MIN), breakPlannedEnd: iso(T0 + 60 * MIN) });
    for (const sessions of [[ended], [onBreak]]) {
      expect(checkInChange(sessions, MARK, checkIn, T0 + 50 * MIN)).toEqual({ cancel: checkIn });
    }
  });

  it("cancels it when the Session is deleted or discarded", () => {
    const deleted = session({ ...focus, deletedAt: iso(T0 + MIN), endedAt: iso(T0 + MIN) });
    expect(checkInChange([deleted], MARK, checkIn, T0 + MIN)).toEqual({ cancel: checkIn });
    expect(checkInChange([], MARK, checkIn, T0 + MIN)).toEqual({ cancel: checkIn });
  });

  it("keeps it once its time has come while the Focus runs unanswered, until it can no longer be sent", () => {
    expect(checkInChange([focus], MARK, checkIn, at)).toBeNull();
    expect(checkInChange([focus], MARK, checkIn, at + SENDING_MS - 1)).toBeNull();
    expect(checkInChange([focus], MARK, checkIn, at + SENDING_MS)).toEqual({ forget: checkIn });
  });

  it("cancels it when answered or ended while a send can still be tried, so a retry doesn't ask again", () => {
    const kept = session({ ...focus, checkInAnsweredAt: iso(at + MIN) });
    const stopped = session({ ...focus, focusEnd: iso(at - 5 * MIN), checkInAnsweredAt: iso(at + MIN) });
    for (const sessions of [[kept], [stopped]]) {
      expect(checkInChange(sessions, MARK, checkIn, at + MIN)).toEqual({ cancel: checkIn });
      expect(checkInChange(sessions, MARK, checkIn, at + SENDING_MS)).toEqual({ forget: checkIn });
    }
  });

  it("cancels an earlier mark's Check-in whose move never got an answer, even once the new time has passed", () => {
    // The 2 h Check-in was confirmed; the move to 1 h was asked for but never answered, so the
    // server may still hold the 2 h one. Ended at 1 h 6 min, the Focus wants neither.
    const moved = { sessionId: focus.id, id: "33333333-3333-4333-8333-333333333333", at: iso(T0 + 60 * MIN), unconfirmed: true };
    const ended = session({ ...focus, focusEnd: iso(T0 + 66 * MIN) });
    expect(checkInChange([ended], 60, moved, T0 + 66 * MIN)).toEqual({ cancel: moved });
    expect(checkInChange([focus], 60, moved, T0 + 66 * MIN)).toEqual({ cancel: moved });
  });

  it("cancels an earlier Focus's Check-in before scheduling the next one", () => {
    const ended = session({ ...focus, focusEnd: iso(T0 + 20 * MIN), breakStart: iso(T0 + 20 * MIN), breakPlannedEnd: iso(T0 + 24 * MIN), breakEnd: iso(T0 + 24 * MIN), endedAt: iso(T0 + 24 * MIN) });
    const next = session({ id: "22222222-2222-4222-8222-222222222222", focusStart: iso(T0 + 24 * MIN), focusEnd: null, breakStart: null, breakPlannedEnd: null });
    expect(checkInChange([ended, next], MARK, checkIn, T0 + 24 * MIN)).toEqual({ cancel: checkIn });
    expect(checkInChange([ended, next], MARK, null, T0 + 24 * MIN)).toEqual({ schedule: { sessionId: next.id, at: iso(T0 + 144 * MIN) } });
  });
});

describe("heldAlert", () => {
  const focus = session({ focusStart: iso(T0), focusEnd: null, breakStart: null, breakPlannedEnd: null });
  const checkIn = { sessionId: focus.id, at: iso(T0 + 90 * MIN) };
  const none = { pending: null, checkIn: null };

  it("is held once the server confirmed the running Break's Alert", () => {
    expect(heldAlert([running], 90, { pending, checkIn: null }, T0 + MIN)).toEqual({ wanted: pending, held: true });
  });

  it("isn't held while the answer hasn't come, after a refusal, or for another time or Session", () => {
    for (const stored of [{ ...pending, unconfirmed: true }, null, { ...pending, at: iso(T0 + 12 * MIN) }, { ...pending, sessionId: "other" }]) {
      expect(heldAlert([running], 90, { pending: stored, checkIn: null }, T0 + MIN)).toEqual({ wanted: pending, held: false });
    }
  });

  it("goes by the running Focus's Check-in, not the Break-end Alert", () => {
    expect(heldAlert([focus], 90, { pending: null, checkIn }, T0 + MIN)).toEqual({ wanted: checkIn, held: true });
    expect(heldAlert([focus], 90, { pending: checkIn, checkIn: null }, T0 + MIN)).toEqual({ wanted: checkIn, held: false });
    expect(heldAlert([focus], 90, { pending: null, checkIn: { ...checkIn, unconfirmed: true } }, T0 + MIN)?.held).toBe(false);
  });

  it("is none when nothing is wanted: no Session running, the Check-in answered or its time come", () => {
    expect(heldAlert([], 90, none, T0)).toBeNull();
    expect(heldAlert([session({ focusStart: iso(T0), focusEnd: null, breakStart: null, breakPlannedEnd: null, checkInAnsweredAt: iso(T0 + MIN) })], 90, none, T0 + 2 * MIN)).toBeNull();
    expect(heldAlert([focus], 90, none, T0 + 90 * MIN)).toBeNull();
    expect(heldAlert([running], 90, none, T0 + 10 * MIN)).toBeNull();
  });
});
