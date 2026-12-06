import { describe, expect, it } from "vitest";
import type { Session } from "./engine";
import { hoursText, insightsOf, shareText, usedTagIds } from "./insights";

// Vitest runs in Europe/London (vitest.config.ts), so local times below are London times.
const MINUTE = 60_000;
const local = (text: string) => new Date(text).getTime();
const iso = (time: number) => new Date(time).toISOString();

let ids = 0;
/** A Session in History: a Focus from `start` lasting `focus` minutes, then a Break of `rest` minutes if given. */
function session(start: string, focus: number, rest?: number, extra: Partial<Session> = {}): Session {
  const s = local(start);
  const end = s + focus * MINUTE;
  const breakEnd = rest === undefined ? null : iso(end + rest * MINUTE);
  return {
    id: `s${++ids}`,
    focusStart: iso(s),
    focusEnd: iso(end),
    breakRatio: 5,
    breakStart: rest === undefined ? null : iso(end),
    breakPlannedEnd: breakEnd,
    breakEnd,
    endedAt: breakEnd ?? iso(end),
    checkInAnsweredAt: null,
    intention: null,
    note: null,
    tagIds: [],
    origin: "timer",
    updatedAt: {},
    deletedAt: null,
    lastSeenAt: breakEnd ?? iso(end),
    ...extra,
  };
}

/** One Session a day at `time` on `count` days running back from 3 December 2026, less `skip` days. */
function daily(
  count: number,
  time: string,
  focus: number,
  rest?: number,
  extra: Partial<Session> = {},
  skip = 0,
): Session[] {
  return Array.from({ length: count }, (_, i) => {
    const day = new Date(2026, 11, 3 - skip - i).toLocaleDateString("en-CA");
    return session(`${day}T${time}`, focus, rest, extra);
  });
}

describe("insightsOf", () => {
  it("isn't ready until there is Focus on 7 days, counting days rather than Sessions", () => {
    expect(insightsOf([], 120)).toEqual({ ready: false, days: 0 });
    const sixDays = [...daily(6, "09:00", 40), ...daily(6, "14:00", 40)];
    expect(insightsOf(sixDays, 120)).toEqual({ ready: false, days: 6 });
    expect(insightsOf(daily(7, "09:00", 40), 120)).toMatchObject({ ready: true, days: 7 });
  });

  it("counts only History's Sessions: a deleted one or a running Focus is not a day", () => {
    const sessions = [
      ...daily(6, "09:00", 40),
      session("2026-11-20T09:00", 30, undefined, { deletedAt: iso(local("2026-11-21T09:00")) }),
      session("2026-11-19T09:00", 30, undefined, { focusEnd: null }),
    ];
    expect(insightsOf(sessions, 120)).toEqual({ ready: false, days: 6 });
  });

  it("gives the typical Focus as the median length", () => {
    const sessions = [...daily(7, "09:00", 40), session("2026-12-03T11:00", 200), session("2026-12-02T11:00", 10)];
    // Nine lengths: 10, 40 ×7, 200.
    expect(insightsOf(sessions, 120)).toMatchObject({ typicalMs: 40 * MINUTE });
    // An even count takes the middle two.
    expect(insightsOf([...daily(7, "09:00", 40), session("2026-12-03T11:00", 50)], 120)).toMatchObject({
      typicalMs: 40 * MINUTE,
    });
    expect(insightsOf([...daily(4, "09:00", 40), ...daily(4, "11:00", 60, undefined, {}, 4)], 120)).toMatchObject({
      typicalMs: 50 * MINUTE,
    });
  });

  it("gives the typical Focus by part of the day, each once it has Focus on 7 days", () => {
    const sessions = [
      ...daily(7, "09:00", 50), // morning
      ...daily(7, "14:00", 30), // afternoon
      ...daily(3, "19:00", 20), // evening: 3 days only
      ...daily(7, "23:30", 25), // night, across midnight
    ];
    const insights = insightsOf(sessions, 120);
    expect(insights).toMatchObject({
      byPartOfDay: [
        { part: "Morning", typicalMs: 50 * MINUTE },
        { part: "Afternoon", typicalMs: 30 * MINUTE },
        { part: "Night", typicalMs: 25 * MINUTE },
      ],
    });
  });

  it("puts a Focus in the part of the day it started in: 05:00 is morning, 04:59 night", () => {
    const morning = insightsOf(daily(7, "05:00", 30), 120);
    const night = insightsOf(daily(7, "04:59", 30), 120);
    expect(morning).toMatchObject({ byPartOfDay: [{ part: "Morning" }] });
    expect(night).toMatchObject({ byPartOfDay: [{ part: "Night" }] });
  });

  it("compares the Break earned, in each Session's ratio, with the Break taken", () => {
    const sessions = [
      ...daily(4, "09:00", 50, 10), // earns 10, takes 10
      ...daily(3, "14:00", 50, 4, {}, 4), // earns 10, takes 4
      ...daily(2, "16:00", 60, undefined, { breakRatio: 3 }, 7), // earns 20, takes none
    ];
    expect(insightsOf(sessions, 120)).toMatchObject({ earnedMs: 110 * MINUTE, takenMs: 52 * MINUTE });
  });

  it("leaves out a Break not yet settled: a Break offer or a running Break", () => {
    const running = session("2026-12-03T16:00", 50, 10, { breakEnd: null, endedAt: null });
    const offer = session("2026-12-03T17:00", 50, undefined, { endedAt: null });
    expect(insightsOf([...daily(7, "09:00", 50, 10), running, offer], 120)).toMatchObject({
      earnedMs: 70 * MINUTE,
      takenMs: 70 * MINUTE,
    });
  });

  it("counts how often Focus ran to the Check-in mark", () => {
    const sessions = [...daily(5, "09:00", 40), ...daily(2, "13:00", 120, undefined, {}, 5), session("2026-12-03T17:00", 119)];
    expect(insightsOf(sessions, 120)).toMatchObject({ pastCheckIn: 2, focusCount: 8 });
    expect(insightsOf(sessions, 60)).toMatchObject({ pastCheckIn: 3, focusCount: 8 });
  });

  it("finds the best hours, splitting a Focus across the hours it covers", () => {
    // 09:45–11:45 each day: 15 min at 9, 60 at 10, 45 at 11; and a short 14:00 Focus.
    const sessions = [...daily(7, "09:45", 120), ...daily(7, "14:00", 20)];
    expect(insightsOf(sessions, 180)).toMatchObject({ bestHours: { from: 10, to: 12 } });
    // A neighbour with under half the best hour's Focus stays out.
    expect(insightsOf(daily(7, "09:00", 50), 180)).toMatchObject({ bestHours: { from: 9, to: 10 } });
    expect(insightsOf(daily(7, "08:35", 50), 180)).toMatchObject({ bestHours: { from: 8, to: 10 } });
    // The hour before can be the one that joins: 30 min at 8, 50 at 9.
    expect(insightsOf(daily(7, "08:30", 80), 180)).toMatchObject({ bestHours: { from: 8, to: 10 } });
    expect(insightsOf(daily(7, "08:40", 70), 180)).toMatchObject({ bestHours: { from: 9, to: 10 } });
    // A Focus past midnight counts its hours after midnight too, and 23:00 sits beside 00:00.
    expect(insightsOf(daily(7, "23:30", 150), 180)).toMatchObject({ bestHours: { from: 0, to: 2 } });
    expect(insightsOf(daily(7, "23:00", 100), 180)).toMatchObject({ bestHours: { from: 23, to: 25 } });
    // 40 min at 23 and 40 at 0: 00:00 wins the tie, and 23:00 joins it.
    expect(insightsOf(daily(7, "23:20", 80), 180)).toMatchObject({ bestHours: { from: 23, to: 25 } });
  });

  it("looks back over the last 28 days with Focus", () => {
    const recent = daily(28, "09:00", 40);
    const older = [session("2026-01-05T09:00", 300), session("2026-01-06T09:00", 300)];
    const insights = insightsOf([...recent, ...older], 120);
    expect(insights).toMatchObject({ days: 30, focusCount: 28, typicalMs: 40 * MINUTE, pastCheckIn: 0 });
  });

  it("splits by tag: only that tag's Sessions, with its own 7 days", () => {
    const deep = daily(7, "09:00", 60, undefined, { tagIds: ["deep"] });
    const admin = daily(3, "15:00", 15, undefined, { tagIds: ["admin"] });
    const sessions = [...deep, ...admin];
    expect(insightsOf(sessions, 120)).toMatchObject({ ready: true, focusCount: 10 });
    expect(insightsOf(sessions, 120, "deep")).toMatchObject({ ready: true, focusCount: 7, typicalMs: 60 * MINUTE });
    expect(insightsOf(sessions, 120, "admin")).toEqual({ ready: false, days: 3 });
    expect(insightsOf(sessions, 120, "gone")).toEqual({ ready: false, days: 0 });
  });
});

describe("usedTagIds", () => {
  it("collects the tags held by Sessions in History", () => {
    const sessions = [
      session("2026-12-03T09:00", 30, undefined, { tagIds: ["a", "b"] }),
      session("2026-12-02T09:00", 30, undefined, { tagIds: ["c"], deletedAt: iso(local("2026-12-02T10:00")) }),
    ];
    expect(usedTagIds(sessions)).toEqual(new Set(["a", "b"]));
  });
});

describe("text", () => {
  it("writes the best hours and the Break share", () => {
    expect(hoursText({ from: 9, to: 11 })).toBe("09:00 – 11:00");
    expect(hoursText({ from: 23, to: 24 })).toBe("23:00 – 00:00");
    expect(hoursText({ from: 23, to: 25 })).toBe("23:00 – 01:00");
    expect(shareText(52, 110)).toBe("47%");
    expect(shareText(0, 0)).toBe("0%");
  });
});
