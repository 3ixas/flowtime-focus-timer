// History: the Sessions as a list, and the edits that make it match what
// really happened. Pure and clock-injected like the engine; these are edits,
// not Corrections, and each returns the one Session to write (or null when
// nothing changes). Loaded with the History sheet, not with the timer.

import {
  breakLengthMs,
  cleanIntention,
  DISCARD_UNDER_MS,
  edit,
  endRange,
  overlapping,
  sessionDay,
  type Session,
  type SessionField,
  type Settings,
} from "./engine";

const ms = (iso: string) => Date.parse(iso);
const iso = (time: number) => new Date(time).toISOString();

/** Sessions whose Focus has ended, newest first. */
export function historyOf(sessions: readonly Session[]): Session[] {
  return sessions
    .filter((session) => session.deletedAt === null && session.focusEnd !== null)
    .sort((a, b) => ms(b.focusStart) - ms(a.focusStart));
}

/** Sessions grouped by the local day their Focus started, newest day first. */
export function historyByDay(sessions: readonly Session[]): { day: string; sessions: Session[] }[] {
  const days: { day: string; sessions: Session[] }[] = [];
  for (const session of historyOf(sessions)) {
    const day = sessionDay(session);
    if (days.at(-1)?.day !== day) days.push({ day, sessions: [] });
    days.at(-1)!.sessions.push(session);
  }
  return days;
}

/** A Session's Break, once started: from its start to its end, or its planned end while it runs. */
export function breakOf(session: Session): { start: number; end: number } | null {
  if (session.breakStart === null || session.breakPlannedEnd === null) return null;
  return { start: ms(session.breakStart), end: ms(session.breakEnd ?? session.breakPlannedEnd) };
}

/**
 * The range a past Focus's end can be moved within: from a minute into the
 * Focus up to the earliest of now, its Break's start and the next Session's
 * start, so it never overlaps what came after.
 */
export function focusEndRange(
  sessions: readonly Session[],
  session: Session,
  now: number,
): { min: number; max: number } {
  const start = ms(session.focusStart);
  let cap = now;
  if (session.breakStart !== null) cap = Math.min(cap, ms(session.breakStart));
  for (const other of sessions) {
    if (other.id === session.id || other.deletedAt !== null) continue;
    const otherStart = ms(other.focusStart);
    if (otherStart > start) cap = Math.min(cap, otherStart);
  }
  return endRange(start, cap);
}

/** The Break a Focus of this length earns, in the Session's own ratio. */
export function earnedBreakMs(session: Session, focusMs: number): number {
  return breakLengthMs(focusMs, session.breakRatio);
}

/** A Session in History, found by id: not deleted, its Focus ended. */
function find(sessions: readonly Session[], id: string): Session | null {
  const session = sessions.find((candidate) => candidate.id === id);
  return session && session.deletedAt === null && session.focusEnd !== null ? session : null;
}

/**
 * Moves a past Focus's end, kept within `focusEndRange`. A Break not yet
 * started is derived from the Focus, so it follows the new length; a Break
 * that has started keeps its times.
 */
export function changeFocusEnd(
  sessions: readonly Session[],
  id: string,
  at: number,
  now: number,
): Session | null {
  const session = find(sessions, id);
  if (!session) return null;
  const { min, max } = focusEndRange(sessions, session, now);
  const end = Math.min(max, Math.max(min, at));
  if (end === ms(session.focusEnd!)) return null;
  const changes: Partial<Pick<Session, SessionField>> = { focusEnd: iso(end) };
  // A Session closed before its new end is closed at it instead.
  if (session.endedAt !== null && ms(session.endedAt) < end) changes.endedAt = iso(end);
  return edit(session, changes, now);
}

/** Deletes a Session. A running one is closed too, so the timer returns to the start screen. */
export function deleteSession(sessions: readonly Session[], id: string, now: number): Session | null {
  const session = sessions.find((candidate) => candidate.id === id);
  if (!session || session.deletedAt !== null) return null;
  const at = iso(now);
  return edit(session, session.endedAt === null ? { deletedAt: at, endedAt: at } : { deletedAt: at }, now);
}

export type AddProblem = "order" | "short" | "future" | "overlap";

/**
 * A Session never started on the timer, added in History: a Focus from
 * `start` to `end`, with no Break taken. It must end by now, last at least a
 * minute and not overlap another Session.
 */
export function addSession(
  sessions: readonly Session[],
  settings: Settings,
  id: string,
  start: number,
  end: number,
  now: number,
  note = "",
): { session: Session } | { problem: AddProblem; with?: Session } {
  if (end <= start) return { problem: "order" };
  if (end - start < DISCARD_UNDER_MS) return { problem: "short" };
  if (end > now) return { problem: "future" };
  const at = iso(now);
  const fields: Pick<Session, SessionField> = {
    focusStart: iso(start),
    focusEnd: iso(end),
    breakRatio: settings.breakRatio,
    breakStart: null,
    breakPlannedEnd: null,
    breakEnd: null,
    endedAt: iso(end),
    checkInAnsweredAt: null,
    intention: null,
    note: cleanIntention(note),
    tagIds: [],
    origin: "added",
    deletedAt: null,
    lastSeenAt: at,
  };
  const updatedAt: Session["updatedAt"] = {};
  for (const field of Object.keys(fields) as SessionField[]) updatedAt[field] = at;
  const session = { id, ...fields, updatedAt };
  const other = overlapping(session, sessions);
  return other ? { problem: "overlap", with: other } : { session };
}

/**
 * The times typed into Add a Session, on the local `date`: an end at or
 * before the start is on the next day. The end's day is chosen first, then
 * its time read on that day, so a clock change overnight doesn't shift it.
 */
export function spanOf(
  date: string,
  startText: string,
  endText: string,
): { start: number; end: number; nextDay: boolean } | null {
  if (!date || !startText || !endText) return null;
  const nextDay = endText <= startText;
  const endDay = new Date(`${date}T12:00`);
  if (nextDay) endDay.setDate(endDay.getDate() + 1);
  const start = Date.parse(`${date}T${startText}`);
  const end = Date.parse(`${endDay.toLocaleDateString("en-CA")}T${endText}`);
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  return { start, end, nextDay };
}
