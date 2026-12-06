// History's overview: today as a total, a timeline and two headline numbers,
// and the year as a grid of Focus by day. Pure and clock-injected like the
// engine, and derived only from the Sessions History lists (Focus ended,
// not deleted), so the timeline repeats the rows below it. Loaded with the
// History sheet, not with the timer.

import { durationText } from "./format";
import { breakOf, historyOf } from "./history";
import { sessionDay, type Session } from "./engine";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const ms = (iso: string) => Date.parse(iso);
const dayOf = (time: number) => new Date(time).toLocaleDateString("en-CA");
const pad = (n: number) => String(n).padStart(2, "0");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The local midnight starting `day` (YYYY-MM-DD), and the date `days` later. */
function midnight(day: string, days = 0): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d + days);
}

/** A headline length: "3h 12m", "47m", "0m". */
export function shortDuration(durationMs: number): string {
  const minutes = Math.max(0, Math.round(durationMs / MINUTE));
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${pad(minutes % 60)}m`;
}

export type Segment = { kind: "focus" | "break"; start: number; end: number };

export type Today = {
  totalMs: number;
  sessions: number;
  longestMs: number | null;
  /** The timeline's span: 08:00 to 18:00, widened to whole hours around the day's Sessions. */
  from: number;
  to: number;
  /** Each Focus and each Break started, as fractions of the span. */
  segments: { kind: Segment["kind"]; left: number; width: number }[];
  /** The start, a whole hour near the middle and the end, each with its place on the span. */
  ticks: { time: number; at: number }[];
};

/** Today in History: the same Sessions as today's rows. */
export function todayOf(sessions: readonly Session[], now: number): Today {
  const day = dayOf(now);
  const ofDay = historyOf(sessions).filter((session) => sessionDay(session) === day);
  const dayStart = midnight(day).getTime();

  const spans: Segment[] = [];
  let totalMs = 0;
  let longestMs: number | null = null;
  for (const session of ofDay) {
    const start = ms(session.focusStart);
    const end = ms(session.focusEnd!);
    totalMs += end - start;
    longestMs = Math.max(longestMs ?? 0, end - start);
    spans.push({ kind: "focus", start, end });
    const taken = breakOf(session);
    if (taken) spans.push({ kind: "break", ...taken });
  }

  // From the day's start; past midnight when a Session that started today runs on, as its rows do.
  const hourOf = (time: number, round: (n: number) => number) =>
    Math.max(dayStart, dayStart + round((time - dayStart) / HOUR) * HOUR);
  const atHour = (h: number) => midnight(day).setHours(h);
  let from = atHour(8);
  let to = atHour(18);
  for (const span of spans) {
    from = Math.min(from, hourOf(span.start, Math.floor));
    to = Math.max(to, hourOf(span.end, Math.ceil));
  }
  const width = to - from;
  const segments = spans
    .filter((span) => span.end > span.start)
    .sort((a, b) => a.start - b.start)
    .map((span) => ({ kind: span.kind, left: (span.start - from) / width, width: (span.end - span.start) / width }));
  const middle = from + Math.round(width / 2 / HOUR) * HOUR;
  const ticks = [from, middle, to].map((time) => ({ time, at: (time - from) / width }));
  return { totalMs, sessions: ofDay.length, longestMs, from, to, segments, ticks };
}

/** Days looked back on for the usual start. */
export const USUAL_START_DAYS = 28;

/**
 * The usual start: the median time of day of each day's first Focus, over
 * the last 28 days with Focus. Null with no Focus yet. As minutes after
 * midnight, so a day with a clock change reads its local time.
 */
export function usualStartOf(sessions: readonly Session[]): number | null {
  const firsts = new Map<string, number>();
  for (const session of historyOf(sessions)) {
    // Newest first, so the last one seen for a day is its first Focus.
    const start = new Date(session.focusStart);
    firsts.set(sessionDay(session), start.getHours() * 60 + start.getMinutes());
  }
  const recent = [...firsts.values()].slice(0, USUAL_START_DAYS).sort((a, b) => a - b);
  if (recent.length === 0) return null;
  const half = Math.floor(recent.length / 2);
  return recent.length % 2 ? recent[half] : Math.round((recent[half - 1] + recent[half]) / 2);
}

/** Minutes after midnight as a clock time: "09:58". */
export function minuteText(minutes: number): string {
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

/** The grid's intensity step for a day's Focus: none, under 30 min, under 1 h 30, under 3 h, then more. */
export function levelOf(focusMs: number): 0 | 1 | 2 | 3 | 4 {
  if (focusMs <= 0) return 0;
  if (focusMs < 30 * MINUTE) return 1;
  if (focusMs < 90 * MINUTE) return 2;
  if (focusMs < 180 * MINUTE) return 3;
  return 4;
}

export type YearDay = { day: string; focusMs: number; level: 0 | 1 | 2 | 3 | 4 };

export type Year = {
  year: number;
  /** Every day of the year, 1 January first. */
  days: YearDay[];
  /** Blank cells before 1 January, so each column is a week from Monday. */
  offset: number;
  weeks: number;
  /** The index of today: later days are still to come. */
  today: number;
  daysWithFocus: number;
  totalMs: number;
  /** The first column of each month. */
  months: { name: string; week: number }[];
};

/** This calendar year's Focus by local day, the day its Focus started, as in History. */
export function yearOf(sessions: readonly Session[], now: number): Year {
  const year = new Date(now).getFullYear();
  const byDay = new Map<string, number>();
  for (const session of historyOf(sessions)) {
    const day = sessionDay(session);
    if (!day.startsWith(`${year}-`)) continue;
    byDay.set(day, (byDay.get(day) ?? 0) + ms(session.focusEnd!) - ms(session.focusStart));
  }
  const jan1 = `${year}-01-01`;
  const offset = (midnight(jan1).getDay() + 6) % 7;
  const days: YearDay[] = [];
  const months: Year["months"] = [];
  const todayText = dayOf(now);
  let today = 0;
  for (let i = 0; ; i++) {
    const date = midnight(jan1, i);
    if (date.getFullYear() !== year) break;
    const day = date.toLocaleDateString("en-CA");
    if (date.getDate() === 1) {
      months.push({ name: MONTHS[date.getMonth()], week: Math.floor((offset + i) / 7) });
    }
    if (day === todayText) today = i;
    const focusMs = byDay.get(day) ?? 0;
    days.push({ day, focusMs, level: levelOf(focusMs) });
  }
  const counted = days.filter((day) => day.focusMs > 0);
  return {
    year,
    days,
    offset,
    weeks: Math.ceil((offset + days.length) / 7),
    today,
    daysWithFocus: counted.length,
    totalMs: counted.reduce((sum, day) => sum + day.focusMs, 0),
    months,
  };
}

/** A day as History names it in the grid: "Thu 3 Dec". */
export function dateText(day: string): string {
  return midnight(day).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

/** What inspecting a day shows: "Thu 3 Dec · 47 min of Focus". */
export function dayReadout(day: YearDay): string {
  return `${dateText(day.day)} · ${day.focusMs > 0 ? `${durationText(day.focusMs)} of Focus` : "No Focus"}`;
}

/** "173 days of Focus", "1 day of Focus". */
export function daysText(count: number): string {
  return `${count} ${count === 1 ? "day" : "days"} of Focus`;
}

/** The grid in words, for screen readers. */
export function yearSummary(year: Year): string {
  if (year.daysWithFocus === 0) return `No Focus yet in ${year.year}.`;
  const byMonth = new Map<number, number>();
  let longest = year.days[0];
  for (const day of year.days) {
    const month = Number(day.day.slice(5, 7));
    byMonth.set(month, (byMonth.get(month) ?? 0) + day.focusMs);
    if (day.focusMs > longest.focusMs) longest = day;
  }
  const [month, monthMs] = [...byMonth].reduce((best, entry) => (entry[1] > best[1] ? entry : best));
  const monthName = new Date(year.year, month - 1, 1).toLocaleDateString("en-GB", { month: "long" });
  return [
    `${daysText(year.daysWithFocus)} in ${year.year}, ${durationText(year.totalMs)} in all.`,
    `Most in ${monthName}: ${durationText(monthMs)}.`,
    `Longest day: ${dateText(longest.day)}, ${durationText(longest.focusMs)}.`,
  ].join(" ");
}
