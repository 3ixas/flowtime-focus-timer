// CSV export: every Session on this device as a spreadsheet, oldest first, so
// the data is the person's own. Times are local ("2026-12-06 14:05"), as the
// app shows them. Loaded with the History sheet, not with the timer.
//
// Fields aren't prefixed against spreadsheet formulas: every field is the
// person's own text about their own time, and a prefix would change it.

import { sessionDay, type Session } from "./engine";
import { clockTime } from "./format";
import { historyOf } from "./history";

const HEADER = ["Date", "Focus start", "Focus end", "Focus minutes", "Break start", "Break end", "Break minutes", "Intention", "Note", "Tags"];

const ms = (iso: string) => Date.parse(iso);

/** "2026-12-06 14:05", in local time. */
const localTime = (time: number) => `${new Date(time).toLocaleDateString("en-CA")} ${clockTime(time)}`;

const minutes = (from: number, to: number) => String(Math.round(Math.max(0, to - from) / 6_000) / 10);

/** Quoted when it holds a comma, a quote or a line break, with any quote doubled. */
export function csvField(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

/**
 * Every Session whose Focus has ended, oldest first. A Break has its times
 * once it has ended; one still running has its start only. Tags are named
 * through `tagName`, in name order: a tag it can't name is written as its
 * id, and one it names null (deleted) is left out.
 */
export function sessionsCsv(
  sessions: readonly Session[],
  now: number,
  tagName?: (id: string) => string | null | undefined,
): string {
  const rows = historyOf(sessions)
    .reverse()
    .map((session) => {
      const focusStart = ms(session.focusStart);
      const focusEnd = ms(session.focusEnd!);
      const breakStart = session.breakStart === null ? null : ms(session.breakStart);
      const planned = session.breakPlannedEnd === null ? null : ms(session.breakPlannedEnd);
      let breakEnd = session.breakEnd === null ? null : ms(session.breakEnd);
      if (breakEnd === null && planned !== null && planned <= now) breakEnd = planned;
      return [
        sessionDay(session),
        localTime(focusStart),
        localTime(focusEnd),
        minutes(focusStart, focusEnd),
        breakStart === null ? "" : localTime(breakStart),
        breakStart === null || breakEnd === null ? "" : localTime(breakEnd),
        breakStart === null || breakEnd === null ? "" : minutes(breakStart, breakEnd),
        session.intention ?? "",
        session.note ?? "",
        session.tagIds
          .flatMap((id) => {
            const name = tagName?.(id);
            return name === null ? [] : [name ?? id];
          })
          .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }))
          .join("; "),
      ];
    });
  // CRLF line ends (RFC 4180); the byte-order mark keeps non-ASCII text intact in Excel.
  return `\uFEFF${[HEADER, ...rows].map((row) => row.map(csvField).join(",")).join("\r\n")}\r\n`;
}

/** "flowtime-2026-12-06.csv", named for the local day of the export. */
export const csvFileName = (now: number) => `flowtime-${new Date(now).toLocaleDateString("en-CA")}.csv`;
