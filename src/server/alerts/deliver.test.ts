import { describe, expect, it } from "vitest";
import { sessionWants } from "./deliver";

const TARGET = "2026-12-11T09:40:00.000Z";
/** The Break started at 09:35 and its Alert was asked for at once. */
const breakEnd = { kind: "breakEnd", target_at: TARGET, created_at: "2026-12-11T09:35:01.000Z" };
/** The Focus started at 09:00 and its Check-in was asked for at once. */
const checkIn = { kind: "checkIn", target_at: "2026-12-11T11:00:00.000Z", created_at: "2026-12-11T09:00:01.000Z" };

/** A Session's synced record, every field last edited at `at` unless `stamps` says otherwise. */
const record = (fields: Record<string, unknown>, at: string, stamps: Record<string, string> = {}) => ({
  fields,
  stamps: { ...Object.fromEntries(Object.keys(fields).map((field) => [field, at])), ...stamps },
});

const onBreak = (overrides: Record<string, unknown> = {}, stamps: Record<string, string> = {}) =>
  record(
    {
      focusStart: "2026-12-11T09:00:00.000Z",
      focusEnd: "2026-12-11T09:35:00.000Z",
      breakStart: "2026-12-11T09:35:00.000Z",
      breakPlannedEnd: TARGET,
      breakEnd: null,
      endedAt: null,
      checkInAnsweredAt: null,
      deletedAt: null,
      ...overrides,
    },
    "2026-12-11T09:35:00.000Z",
    stamps,
  );

const focusing = (overrides: Record<string, unknown> = {}, stamps: Record<string, string> = {}) =>
  record(
    {
      focusStart: "2026-12-11T09:00:00.000Z",
      focusEnd: null,
      breakStart: null,
      breakPlannedEnd: null,
      breakEnd: null,
      endedAt: null,
      checkInAnsweredAt: null,
      deletedAt: null,
      ...overrides,
    },
    "2026-12-11T09:00:00.000Z",
    stamps,
  );

const LATER = "2026-12-11T09:38:00.000Z";

describe("sessionWants: the account's current state wins over an Alert's target (#45)", () => {
  it("goes by the row alone when the account holds no record of the Session", () => {
    expect(sessionWants(breakEnd, null)).toBe(true);
    expect(sessionWants(checkIn, null)).toBe(true);
  });

  it("wants the Break-end Alert while that Break runs to the end it was scheduled for", () => {
    expect(sessionWants(breakEnd, onBreak())).toBe(true);
    // The Break ended on time (or the record caught up after the Alert's time).
    expect(sessionWants(breakEnd, onBreak({ breakEnd: TARGET }, { breakEnd: TARGET }))).toBe(true);
    expect(sessionWants(breakEnd, onBreak({ breakEnd: "2026-12-11T09:41:00.000Z" }, { breakEnd: "2026-12-11T09:41:00.000Z" }))).toBe(true);
  });

  it("drops it once another device ends the Break early, plans a different end, or deletes the Session", () => {
    expect(sessionWants(breakEnd, onBreak({ breakEnd: LATER }, { breakEnd: LATER }))).toBe(false);
    expect(sessionWants(breakEnd, onBreak({ breakPlannedEnd: "2026-12-11T09:45:00.000Z" }, { breakPlannedEnd: LATER }))).toBe(false);
    expect(sessionWants(breakEnd, onBreak({ deletedAt: LATER }, { deletedAt: LATER }))).toBe(false);
  });

  it("sends anyway when the record hasn't caught up with the Break the Alert was asked for", () => {
    // The Break's start never reached the server: the record is still in its Focus.
    expect(sessionWants(breakEnd, focusing())).toBe(true);
    // A device clock a few seconds behind the server's still counts as after.
    expect(sessionWants(breakEnd, onBreak({ breakEnd: "2026-12-11T09:35:00.000Z" }, { breakEnd: "2026-12-11T09:34:58.000Z" }))).toBe(false);
  });

  it("wants the Check-in while its Focus runs unanswered, and drops it once answered, ended or deleted elsewhere", () => {
    expect(sessionWants(checkIn, focusing())).toBe(true);
    expect(sessionWants(checkIn, focusing({ checkInAnsweredAt: LATER }, { checkInAnsweredAt: LATER }))).toBe(false);
    expect(sessionWants(checkIn, onBreak())).toBe(false);
    expect(sessionWants(checkIn, focusing({ endedAt: LATER }, { endedAt: LATER }))).toBe(false);
    expect(sessionWants(checkIn, focusing({ deletedAt: LATER }, { deletedAt: LATER }))).toBe(false);
  });

  it("sends the Check-in asked for after an Undo, though the record still shows the Focus ended", () => {
    const asked = { ...checkIn, created_at: "2026-12-11T09:36:00.000Z" };
    expect(sessionWants(asked, onBreak())).toBe(true);
  });
});
