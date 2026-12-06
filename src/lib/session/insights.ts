// Rhythm insights: what Elias's own rhythm looks like, shown only once there
// is enough of it. Pure, like the engine, and derived only from the Sessions
// History lists (Focus ended, not deleted). Each insight looks back over the
// last 28 days with Focus and appears after 7 days with Focus; a split by tag
// counts only that tag's Sessions. Loaded with the History sheet.

import { breakLengthMs, focusLengthMs, sessionDay, type CheckInMinutes, type Session } from "./engine";
import { historyOf } from "./history";
import { USUAL_START_DAYS } from "./overview";

const MINUTE = 60_000;
const ms = (iso: string) => Date.parse(iso);

/** Days with Focus before an insight appears. */
export const INSIGHT_DAYS = 7;

/** A part of the day, by the hour a Focus starts in: [from, to) local hours. */
export const PARTS_OF_DAY = [
  { name: "Morning", from: 5, to: 12 },
  { name: "Afternoon", from: 12, to: 17 },
  { name: "Evening", from: 17, to: 21 },
  { name: "Night", from: 21, to: 5 },
] as const;

export type PartOfDay = (typeof PARTS_OF_DAY)[number]["name"];

export type Insights =
  | { ready: false; days: number }
  | {
      ready: true;
      days: number;
      /** The median Focus length. */
      typicalMs: number;
      /** The median Focus length in each part of the day with Focus on 7 days, in day order. */
      byPartOfDay: { part: PartOfDay; typicalMs: number }[];
      /** The Break the Focus earned, and the Break taken: Breaks that ended, to their end. */
      earnedMs: number;
      takenMs: number;
      /** How many Focus ran to the Check-in mark, of how many. */
      pastCheckIn: number;
      focusCount: number;
      /**
       * The clock hours with the most Focus: the best hour, with the hour beside
       * it that has more Focus when that is at least half as much. Local hours,
       * `to` exclusive and read modulo 24 (23 to 25 is 23:00 – 01:00).
       */
      bestHours: { from: number; to: number };
    };

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}

function partOf(hour: number): PartOfDay {
  return PARTS_OF_DAY.find(({ from, to }) => (from < to ? hour >= from && hour < to : hour >= from || hour < to))!
    .name;
}

/** How many local days the Sessions' Focus started on. */
function daysOf(sessions: readonly Session[]): number {
  return new Set(sessions.map(sessionDay)).size;
}

/**
 * The insights, from every Session or only those holding `tagId`. Not ready
 * until there is Focus on 7 days; then each looks back over the last 28 days
 * with Focus. The Check-in mark is the current setting.
 */
export function insightsOf(
  sessions: readonly Session[],
  checkInMinutes: CheckInMinutes,
  tagId: string | null = null,
): Insights {
  const all = historyOf(sessions).filter((session) => tagId === null || session.tagIds.includes(tagId));
  const days = daysOf(all);
  if (days < INSIGHT_DAYS) return { ready: false, days };

  // Newest first, so the first 28 days seen are the most recent.
  const recentDays = new Set<string>();
  const recent = all.filter((session) => {
    const day = sessionDay(session);
    if (recentDays.size < USUAL_START_DAYS) recentDays.add(day);
    return recentDays.has(day);
  });

  const lengths: number[] = [];
  const byPart = new Map<PartOfDay, { lengths: number[]; days: Set<string> }>();
  const byHour = new Array<number>(24).fill(0);
  let earnedMs = 0;
  let takenMs = 0;
  let pastCheckIn = 0;
  for (const session of recent) {
    const start = ms(session.focusStart);
    const end = ms(session.focusEnd!);
    const length = focusLengthMs(session)!;
    lengths.push(length);

    const part = partOf(new Date(start).getHours());
    const entry = byPart.get(part) ?? { lengths: [], days: new Set<string>() };
    entry.lengths.push(length);
    entry.days.add(sessionDay(session));
    byPart.set(part, entry);

    // Focus in each clock hour it covers, by local time.
    for (let at = start; at < end; ) {
      const hourEnd = new Date(at).setMinutes(60, 0, 0);
      const until = Math.min(end, hourEnd);
      byHour[new Date(at).getHours()] += until - at;
      at = until;
    }

    // Only a settled Break: one that ended, or a Session closed without it.
    // A Break offer or a running Break isn't decided yet.
    if (session.breakEnd !== null || session.endedAt !== null) {
      earnedMs += breakLengthMs(length, session.breakRatio);
      if (session.breakStart !== null && session.breakEnd !== null) {
        takenMs += Math.max(0, ms(session.breakEnd) - ms(session.breakStart));
      }
    }
    if (length >= checkInMinutes * MINUTE) pastCheckIn++;
  }

  // The earliest hour wins a tie. Hours wrap at midnight: 23:00 sits beside 00:00.
  const best = byHour.indexOf(Math.max(...byHour));
  const before = byHour[(best + 23) % 24];
  const after = byHour[(best + 1) % 24];
  let bestHours = { from: best, to: best + 1 };
  if (byHour[best] > 0 && Math.max(before, after) * 2 >= byHour[best]) {
    bestHours = after >= before ? { from: best, to: best + 2 } : { from: (best + 23) % 24, to: ((best + 23) % 24) + 2 };
  }

  return {
    ready: true,
    days,
    typicalMs: median(lengths),
    byPartOfDay: PARTS_OF_DAY.flatMap(({ name }) => {
      const entry = byPart.get(name);
      return entry && entry.days.size >= INSIGHT_DAYS ? [{ part: name, typicalMs: median(entry.lengths) }] : [];
    }),
    earnedMs,
    takenMs,
    pastCheckIn,
    focusCount: recent.length,
    bestHours,
  };
}

/** The tags worth splitting by: those on any Session in History. */
export function usedTagIds(sessions: readonly Session[]): Set<string> {
  return new Set(historyOf(sessions).flatMap((session) => session.tagIds));
}

/** The best hours as clock times: "09:00 – 11:00". */
export function hoursText({ from, to }: { from: number; to: number }): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(from % 24)}:00 – ${pad(to % 24)}:00`;
}

/** The Break taken as a share of the Break earned: "65%". */
export function shareText(part: number, whole: number): string {
  return `${whole <= 0 ? 0 : Math.round((part / whole) * 100)}%`;
}
