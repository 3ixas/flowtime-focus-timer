import { describe, expect, it } from "vitest";
import type { Session } from "./engine";
import {
  dayReadout,
  daysText,
  levelOf,
  minuteText,
  shortDuration,
  todayOf,
  usualStartOf,
  yearOf,
  yearSummary,
} from "./overview";

// Vitest runs in Europe/London (vitest.config.ts), so local times below are London times.
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const local = (text: string) => new Date(text).getTime();
const iso = (time: number) => new Date(time).toISOString();

let ids = 0;
/** A Session in History: a Focus from `start` lasting `focus`, then a Break of `rest` if given. */
function session(start: string, focus: number, rest?: number, extra: Partial<Session> = {}): Session {
  const s = local(start);
  const end = s + focus;
  return {
    id: `s${++ids}`,
    focusStart: iso(s),
    focusEnd: iso(end),
    breakRatio: 5,
    breakStart: rest === undefined ? null : iso(end),
    breakPlannedEnd: rest === undefined ? null : iso(end + rest),
    breakEnd: rest === undefined ? null : iso(end + rest),
    endedAt: iso(end + (rest ?? 0)),
    checkInAnsweredAt: null,
    intention: null,
    note: null,
    tagIds: [],
    origin: "timer",
    updatedAt: {},
    deletedAt: null,
    lastSeenAt: iso(end),
    ...extra,
  };
}

const NOW = local("2026-12-05T17:40");

describe("todayOf", () => {
  it("totals today's Focus, counts its Sessions and finds the longest", () => {
    const today = todayOf(
      [
        session("2026-12-05T10:20", 42 * MINUTE, 8 * MINUTE),
        session("2026-12-05T13:10", 38 * MINUTE, 8 * MINUTE),
        session("2026-12-05T14:05", 47 * MINUTE, 9 * MINUTE),
        session("2026-12-04T09:00", 3 * HOUR),
      ],
      NOW,
    );
    expect(today.totalMs).toBe(127 * MINUTE);
    expect(today.sessions).toBe(3);
    expect(today.longestMs).toBe(47 * MINUTE);
  });

  it("spans 08:00 to 18:00 with a tick in the middle, and places each Focus and Break on it", () => {
    const today = todayOf([session("2026-12-05T13:00", HOUR, 10 * MINUTE)], NOW);
    expect([today.from, today.to]).toEqual([local("2026-12-05T08:00"), local("2026-12-05T18:00")]);
    expect(today.ticks).toEqual([
      { time: local("2026-12-05T08:00"), at: 0 },
      { time: local("2026-12-05T13:00"), at: 0.5 },
      { time: local("2026-12-05T18:00"), at: 1 },
    ]);
    expect(today.segments).toEqual([
      { kind: "focus", left: 0.5, width: 0.1 },
      { kind: "break", left: 0.6, width: 10 / 600 },
    ]);
  });

  it("widens to whole hours around an early Session, placing the middle tick on its own hour", () => {
    const today = todayOf([session("2026-12-05T06:40", 20 * MINUTE)], NOW);
    expect([today.from, today.to]).toEqual([local("2026-12-05T06:00"), local("2026-12-05T18:00")]);
    expect(today.ticks[1]).toEqual({ time: local("2026-12-05T12:00"), at: 0.5 });
    const odd = todayOf([session("2026-12-05T07:10", 20 * MINUTE)], NOW);
    // 07:00 to 18:00: the middle hour, 13:00, sits at 6/11 of the span, not at its centre.
    expect(odd.ticks[1]).toEqual({ time: local("2026-12-05T13:00"), at: 6 / 11 });
  });

  it("runs past midnight for a Session that started today, with its Break, as its rows do", () => {
    const late = [session("2026-12-05T23:50", 20 * MINUTE, 5 * MINUTE)];
    const today = todayOf(late, local("2026-12-06T00:20"));
    expect(today.sessions).toBe(0);
    const yesterday = todayOf(late, local("2026-12-05T23:59"));
    expect([yesterday.from, yesterday.to]).toEqual([local("2026-12-05T08:00"), local("2026-12-06T01:00")]);
    expect(yesterday.segments.map((s) => s.kind)).toEqual(["focus", "break"]);
    const taken = yesterday.segments[1];
    expect(taken.left + taken.width).toBeCloseTo((16 * 60 + 15) / (17 * 60));
    expect(yesterday.totalMs).toBe(20 * MINUTE);
  });

  it("leaves out deleted Sessions and a Focus still running", () => {
    const today = todayOf(
      [
        session("2026-12-05T09:00", HOUR, undefined, { deletedAt: iso(NOW) }),
        session("2026-12-05T17:00", 0, undefined, { focusEnd: null, endedAt: null }),
      ],
      NOW,
    );
    expect(today).toMatchObject({ totalMs: 0, sessions: 0, longestMs: null, segments: [] });
  });
});

describe("usualStartOf", () => {
  it("is the median of each day's first Focus", () => {
    expect(
      usualStartOf([
        session("2026-12-01T09:30", HOUR),
        session("2026-12-01T08:00", 30 * MINUTE),
        session("2026-12-02T10:00", HOUR),
        session("2026-12-03T09:00", HOUR),
      ]),
    ).toBe(9 * 60);
    expect(usualStartOf([session("2026-12-02T10:00", HOUR), session("2026-12-03T09:01", HOUR)])).toBe(9 * 60 + 31);
  });

  it("looks back over the last 28 days with Focus", () => {
    const old = Array.from({ length: 40 }, (_, i) => session(`2026-10-${pad(i % 30 + 1)}T06:00`, HOUR));
    const recent = Array.from({ length: 28 }, (_, i) => session(`2026-11-${pad(i + 1)}T10:15`, HOUR));
    expect(usualStartOf([...old, ...recent])).toBe(10 * 60 + 15);
  });

  it("is null with no Focus, and reads local time across a clock change", () => {
    expect(usualStartOf([])).toBeNull();
    expect(usualStartOf([session("2026-07-01T09:00", HOUR), session("2026-12-01T09:00", HOUR)])).toBe(9 * 60);
  });
});

const pad = (n: number) => String(n).padStart(2, "0");

describe("yearOf", () => {
  const sessions = [
    session("2026-01-01T09:00", 20 * MINUTE),
    session("2026-03-10T09:00", HOUR),
    session("2026-03-10T14:00", 3 * HOUR),
    session("2026-12-05T09:00", 47 * MINUTE),
    session("2025-12-31T23:30", HOUR),
  ];
  const year = yearOf(sessions, NOW);

  it("lays out every day of the year in weeks from Monday", () => {
    expect(year.days).toHaveLength(365);
    expect(year.days[0].day).toBe("2026-01-01");
    // 1 January 2026 is a Thursday.
    expect(year.offset).toBe(3);
    expect(year.weeks).toBe(53);
    expect(year.days[year.today].day).toBe("2026-12-05");
    expect(year.months.map((m) => m.name)).toEqual(["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]);
    expect(year.months[0].week).toBe(0);
    expect(year.months[11].week).toBe(Math.floor((3 + 334) / 7));
  });

  it("totals each day's Focus on the day it started, and counts the days with Focus", () => {
    const of = (day: string) => year.days.find((d) => d.day === day)!;
    expect(of("2026-03-10")).toEqual({ day: "2026-03-10", focusMs: 4 * HOUR, level: 4 });
    expect(of("2026-01-01").level).toBe(1);
    expect(year.daysWithFocus).toBe(3);
    expect(year.totalMs).toBe(20 * MINUTE + 4 * HOUR + 47 * MINUTE);
  });

  it("starts a leap year on its own weekday", () => {
    // 1 January 2028 is a Saturday, and the year has 366 days.
    const leap = yearOf([], local("2028-06-01T12:00"));
    expect([leap.offset, leap.days.length, leap.weeks]).toEqual([5, 366, 53]);
  });
});

describe("text", () => {
  it("steps intensity at 30 min, 1 h 30 and 3 h", () => {
    expect([0, 1, 29, 30, 89, 90, 179, 180, 600].map((m) => levelOf(m * MINUTE))).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4]);
  });

  it("writes the headline numbers, the readout and the summary", () => {
    expect([shortDuration(0), shortDuration(47 * MINUTE), shortDuration(192 * MINUTE)]).toEqual(["0m", "47m", "3h 12m"]);
    expect(minuteText(9 * 60 + 58)).toBe("09:58");
    expect(daysText(1)).toBe("1 day of Focus");
    expect(daysText(173)).toBe("173 days of Focus");
    expect(dayReadout({ day: "2026-12-03", focusMs: 47 * MINUTE, level: 2 })).toBe("Thu 3 Dec · 47 min of Focus");
    expect(dayReadout({ day: "2026-12-04", focusMs: 0, level: 0 })).toBe("Fri 4 Dec · No Focus");
    expect(
      yearSummary(yearOf([session("2026-03-10T09:00", 4 * HOUR), session("2026-12-05T09:00", 47 * MINUTE)], NOW)),
    ).toBe("2 days of Focus in 2026, 4 h 47 min in all. Most in March: 4 h 00 min. Longest day: Tue 10 Mar, 4 h 00 min.");
    expect(yearSummary(yearOf([], NOW))).toBe("No Focus yet in 2026.");
  });
});
