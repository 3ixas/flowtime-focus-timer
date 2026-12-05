// The Session engine: the only place that computes time.
//
// Pure and clock-injected. Given the stored Session records, the settings and
// `now`, it derives the timer's current state and the actions allowed in it,
// and turns an action into the Session records to write. Every duration is end
// minus start, computed from stored timestamps at the moment it is needed; there
// is no stored counter, so reload, tab kill, offline, sleep and clock changes
// can't make a time drift.

export type BreakRatio = 3 | 4 | 5 | 6;

export interface Settings {
  /** Break = Focus ÷ ratio. Fixed into the Session when its Focus ends. */
  breakRatio: BreakRatio;
}

export const DEFAULT_SETTINGS: Settings = { breakRatio: 5 };

/** A stored Session: timestamps only (the spec's Session shape). */
export interface Session {
  /** Client-generated UUID. */
  id: string;
  /** ISO instant. */
  focusStart: string;
  /** Null while the Focus runs. */
  focusEnd: string | null;
  breakRatio: BreakRatio;
  breakStart: string | null;
  breakPlannedEnd: string | null;
  /** The actual end: an early end, or the planned end once it has run out. */
  breakEnd: string | null;
  /** When the Session was closed: End session, Back to Focus or Start Focus. */
  endedAt: string | null;
  checkInAnsweredAt: string | null;
  intention: string | null;
  note: string | null;
  tagIds: string[];
  origin: "timer" | "added";
  /** Per-field edit time, for last-write-wins sync. */
  updatedAt: Partial<Record<SessionField, string>>;
  /** Tombstone. */
  deletedAt: string | null;
  /** When this device last observed the Session running. */
  lastSeenAt: string;
}

export type SessionField = Exclude<keyof Session, "id" | "updatedAt">;

export type Action = "startFocus" | "takeBreak" | "startBreak" | "backToFocus" | "endSession";

const MINUTE = 60_000;

/** What the timer shows. Times are epoch milliseconds. */
export type TimerState =
  | { kind: "start" }
  | { kind: "focus"; session: Session; focusStart: number; elapsedMs: number }
  | {
      kind: "breakOffer";
      session: Session;
      focusMs: number;
      breakMs: number;
      /** When the Break would end if it started now. */
      breakUntil: number;
    }
  | {
      kind: "break";
      session: Session;
      focusMs: number;
      breakPlannedEnd: number;
      remainingMs: number;
    }
  | { kind: "breakEnded"; session: Session; focusMs: number; breakEndedAt: number };

export type TimerKind = TimerState["kind"];

/** The one primary action and the optional quiet action of each state. */
export const ACTIONS: Record<TimerKind, { primary: Action; quiet: Action | null }> = {
  start: { primary: "startFocus", quiet: null },
  focus: { primary: "takeBreak", quiet: null },
  breakOffer: { primary: "startBreak", quiet: "endSession" },
  break: { primary: "backToFocus", quiet: null },
  breakEnded: { primary: "startFocus", quiet: "endSession" },
};

const ms = (iso: string) => Date.parse(iso);
const iso = (time: number) => new Date(time).toISOString();

/** Break length for a Focus: Focus ÷ ratio, rounded up to the whole minute. */
export function breakLengthMs(focusMs: number, ratio: BreakRatio): number {
  return Math.ceil(Math.max(0, focusMs) / ratio / MINUTE) * MINUTE;
}

/** The Focus length: end minus start, never negative. */
export function focusLengthMs(session: Session): number | null {
  if (session.focusEnd === null) return null;
  return Math.max(0, ms(session.focusEnd) - ms(session.focusStart));
}

/** The local date (YYYY-MM-DD) a Session belongs to: the day its Focus started. */
export function sessionDay(session: Session): string {
  return new Date(session.focusStart).toLocaleDateString("en-CA");
}

/** The open Session: not ended and not deleted. The latest start wins. */
export function currentSession(sessions: readonly Session[]): Session | null {
  let current: Session | null = null;
  for (const session of sessions) {
    if (session.endedAt !== null || session.deletedAt !== null) continue;
    if (!current || ms(session.focusStart) > ms(current.focusStart)) current = session;
  }
  return current;
}

export function deriveState(
  sessions: readonly Session[],
  settings: Settings,
  now: number,
): TimerState {
  const session = currentSession(sessions);
  if (!session) return { kind: "start" };

  const focusStart = ms(session.focusStart);
  const focusMs = focusLengthMs(session);
  if (focusMs === null) {
    return { kind: "focus", session, focusStart, elapsedMs: Math.max(0, now - focusStart) };
  }

  if (session.breakStart === null || session.breakPlannedEnd === null) {
    const breakMs = breakLengthMs(focusMs, session.breakRatio);
    return { kind: "breakOffer", session, focusMs, breakMs, breakUntil: now + breakMs };
  }

  const breakPlannedEnd = ms(session.breakPlannedEnd);
  if (session.breakEnd === null && now < breakPlannedEnd) {
    return { kind: "break", session, focusMs, breakPlannedEnd, remainingMs: breakPlannedEnd - now };
  }
  const breakEndedAt = session.breakEnd === null ? breakPlannedEnd : ms(session.breakEnd);
  return { kind: "breakEnded", session, focusMs, breakEndedAt };
}

function edit(session: Session, changes: Partial<Pick<Session, SessionField>>, now: number): Session {
  const at = iso(now);
  const updatedAt = { ...session.updatedAt };
  for (const field of Object.keys(changes) as SessionField[]) updatedAt[field] = at;
  return { ...session, ...changes, updatedAt, lastSeenAt: at };
}

function newSession(id: string, settings: Settings, now: number): Session {
  const at = iso(now);
  const fields: Pick<Session, SessionField> = {
    focusStart: at,
    focusEnd: null,
    breakRatio: settings.breakRatio,
    breakStart: null,
    breakPlannedEnd: null,
    breakEnd: null,
    endedAt: null,
    checkInAnsweredAt: null,
    intention: null,
    note: null,
    tagIds: [],
    origin: "timer",
    deletedAt: null,
    lastSeenAt: at,
  };
  const updatedAt: Session["updatedAt"] = {};
  for (const field of Object.keys(fields) as SessionField[]) updatedAt[field] = at;
  return { id, ...fields, updatedAt };
}

/** Closes a Session whose Break has run out or was never taken. */
function close(session: Session, now: number): Session {
  const changes: Partial<Pick<Session, SessionField>> = { endedAt: iso(Math.max(now, ms(session.focusStart))) };
  if (session.breakPlannedEnd !== null && session.breakEnd === null) {
    changes.breakEnd = session.breakPlannedEnd;
  }
  return edit(session, changes, now);
}

/**
 * Applies an action at `now` and returns the Session records to write, or null
 * when the action isn't allowed in the current state.
 */
export function applyAction(
  action: Action,
  sessions: readonly Session[],
  settings: Settings,
  now: number,
  newId: () => string,
): Session[] | null {
  const state = deriveState(sessions, settings, now);
  const allowed = ACTIONS[state.kind];
  if (action !== allowed.primary && action !== allowed.quiet) return null;

  switch (state.kind) {
    case "start":
      return [newSession(newId(), settings, now)];
    case "focus":
      // A clock set back before the start can't make a negative Focus.
      return [
        edit(
          state.session,
          { focusEnd: iso(Math.max(now, state.focusStart)), breakRatio: settings.breakRatio },
          now,
        ),
      ];
    case "breakOffer":
      if (action === "endSession") return [close(state.session, now)];
      return [
        edit(
          state.session,
          { breakStart: iso(now), breakPlannedEnd: iso(now + state.breakMs) },
          now,
        ),
      ];
    case "break": {
      // Back to Focus: the Break ends early, and a new Focus starts. A clock set
      // back before the Break started can't make a negative Break.
      const end = iso(Math.max(now, ms(state.session.breakStart!)));
      const ended = edit(state.session, { breakEnd: end, endedAt: end }, now);
      return [ended, newSession(newId(), settings, now)];
    }
    case "breakEnded": {
      const ended = close(state.session, now);
      return action === "endSession" ? [ended] : [ended, newSession(newId(), settings, now)];
    }
  }
}

/**
 * Records a Break that has run out: its end becomes the planned end. Returns
 * the Session to write, or null when there is nothing to record.
 */
export function settleBreak(sessions: readonly Session[], now: number): Session | null {
  const session = currentSession(sessions);
  if (!session?.breakPlannedEnd || session.breakEnd !== null) return null;
  if (now < ms(session.breakPlannedEnd)) return null;
  return edit(session, { breakEnd: session.breakPlannedEnd }, now);
}
