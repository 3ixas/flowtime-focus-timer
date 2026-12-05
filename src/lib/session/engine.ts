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

export type Action =
  | "startFocus"
  | "takeBreak"
  | "startBreak"
  | "backToFocus"
  | "endSession"
  | "undo"
  | "discard";

export const BREAK_RATIOS: readonly BreakRatio[] = [3, 4, 5, 6];

const MINUTE = 60_000;
/** How long the Break offer offers Undo after the Focus ends. */
export const UNDO_MS = 5000;
/** A Focus shorter than this is offered for discard: most likely a mis-tap. */
export const DISCARD_UNDER_MS = MINUTE;
/** The longest Intention kept. */
export const INTENTION_MAX = 200;

/** What the timer shows. Times are epoch milliseconds. */
export type TimerState =
  | {
      kind: "start";
      /** Today's Focus, or null when there has been none today. */
      todayMs: number | null;
      breakRatio: BreakRatio;
    }
  | { kind: "focus"; session: Session; focusStart: number; elapsedMs: number }
  | {
      kind: "breakOffer";
      session: Session;
      focusEnd: number;
      focusMs: number;
      breakMs: number;
      /** When the Break would end if it started now. */
      breakUntil: number;
      /** Undo is offered for a few seconds after the Focus ends. */
      undoable: boolean;
      /** When Undo stops being offered. */
      undoUntil: number;
      /** A Focus under a minute is offered for discard instead of End session. */
      discardable: boolean;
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

export interface StateActions {
  /** The action slot. */
  primary: Action;
  /** The quiet slot, under the button. */
  quiet: Action | null;
  /** Actions offered elsewhere on the screen, such as Undo. */
  other: Action[];
}

/** The one primary action, the optional quiet action and any others of a state. */
export function actionsFor(state: TimerState): StateActions {
  switch (state.kind) {
    case "start":
      return { primary: "startFocus", quiet: null, other: [] };
    case "focus":
      return { primary: "takeBreak", quiet: null, other: [] };
    case "breakOffer":
      return {
        primary: "startBreak",
        quiet: state.discardable ? "discard" : "endSession",
        other: state.undoable ? ["undo"] : [],
      };
    case "break":
      return { primary: "backToFocus", quiet: null, other: [] };
    case "breakEnded":
      return { primary: "startFocus", quiet: "endSession", other: [] };
  }
}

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

/**
 * Combines a write with the stored record of the same Session. The phase
 * fields always come from the write: the store has already checked that the
 * write starts from the stored phase, so its transition stands even if a
 * clock set back makes it look older.
 *
 * Every other field (the Intention, the Note) is ordered by `basis`, the copy
 * the write was made from. A field the write changed since `basis` is the
 * latest edit: commits on one device run one at a time, in the order they
 * were made, so it wins even when a clock set back stamps it earlier, and
 * its stamp moves past the stored one. A field the write only carries along
 * keeps whichever side edited it last, so a window acting on an older copy
 * (Take a break after another window set the Intention) can't undo changes
 * it never saw. Without a `basis` for this Session, every field goes by its
 * stamp.
 */
const PHASE_FIELDS: ReadonlySet<SessionField> = new Set<SessionField>([
  "focusStart",
  "focusEnd",
  "breakRatio",
  "breakStart",
  "breakPlannedEnd",
  "breakEnd",
  "endedAt",
  "deletedAt",
]);

export function mergeSession(
  stored: Session,
  incoming: Session,
  basis: Session | null = null,
): Session {
  const merged: Session = { ...incoming, updatedAt: { ...incoming.updatedAt } };
  const from = basis?.id === incoming.id ? basis : null;
  for (const field of Object.keys(stored.updatedAt) as SessionField[]) {
    if (PHASE_FIELDS.has(field)) continue;
    const storedAt = stored.updatedAt[field];
    const incomingAt = incoming.updatedAt[field];
    if (storedAt === undefined || (incomingAt !== undefined && incomingAt > storedAt)) continue;
    if (from && incomingAt !== undefined && incomingAt !== from.updatedAt[field]) {
      merged.updatedAt[field] = iso(ms(storedAt) + 1); // edited here, after what's stored
      continue;
    }
    if (incomingAt === storedAt) continue;
    (merged as unknown as Record<SessionField, unknown>)[field] = stored[field];
    merged.updatedAt[field] = storedAt;
  }
  return merged;
}

/**
 * An edit to the Intention or the Note, made on a copy whose phase another
 * window has since moved on (Take a break there, the Intention here): the
 * same edit, merged onto the stored record with its phase kept. Null when
 * the write changes the phase, which only stands on the phase it was made
 * from.
 */
export function rebaseEdit(stored: Session, write: Session, basis: Session | null): Session | null {
  if (!basis || basis.id !== write.id || stored.id !== write.id) return null;
  const rebased: Session = { ...write, updatedAt: { ...write.updatedAt } };
  const fields = rebased as unknown as Record<SessionField, unknown>;
  for (const field of PHASE_FIELDS) {
    if (write[field] !== basis[field] || write.updatedAt[field] !== basis.updatedAt[field]) {
      return null;
    }
    fields[field] = stored[field];
    const storedAt = stored.updatedAt[field];
    if (storedAt === undefined) delete rebased.updatedAt[field];
    else rebased.updatedAt[field] = storedAt;
  }
  // The stale window never saw this Session running in its stored phase.
  return { ...mergeSession(stored, rebased, basis), lastSeenAt: stored.lastSeenAt };
}

/**
 * Whether a merge kept a stored value the write didn't carry: another
 * window's newer edit, which the writing window hasn't seen yet.
 */
export function keptStored(merged: Session, write: Session): boolean {
  const fields = Object.keys(merged.updatedAt) as SessionField[];
  return fields.some((field) => merged[field] !== write[field]);
}

// Today's total is read on every repaint; it changes only with the Sessions or the day.
const todayCache = new WeakMap<readonly Session[], { day: string; total: number | null }>();

/**
 * Focus on the local day of `now`: every Focus that started that day and has
 * ended, discarded ones left out. Null when there is none.
 */
export function focusTodayMs(sessions: readonly Session[], now: number): number | null {
  const today = new Date(now).toLocaleDateString("en-CA");
  const cached = todayCache.get(sessions);
  if (cached?.day === today) return cached.total;
  let total: number | null = null;
  for (const session of sessions) {
    if (session.deletedAt !== null || sessionDay(session) !== today) continue;
    const length = focusLengthMs(session);
    if (length !== null) total = (total ?? 0) + length;
  }
  todayCache.set(sessions, { day: today, total });
  return total;
}

export function deriveState(
  sessions: readonly Session[],
  settings: Settings,
  now: number,
): TimerState {
  const session = currentSession(sessions);
  if (!session) {
    return { kind: "start", todayMs: focusTodayMs(sessions, now), breakRatio: settings.breakRatio };
  }

  const focusStart = ms(session.focusStart);
  const focusMs = focusLengthMs(session);
  if (focusMs === null) {
    return { kind: "focus", session, focusStart, elapsedMs: Math.max(0, now - focusStart) };
  }

  if (session.breakStart === null || session.breakPlannedEnd === null) {
    const breakMs = breakLengthMs(focusMs, session.breakRatio);
    const focusEnd = ms(session.focusEnd!);
    // Undo runs from the moment Take a break was tapped: the edit time, which
    // a clock set back before the start doesn't clamp the way the end is.
    const ended = ms(session.updatedAt.focusEnd ?? session.focusEnd!);
    const undoUntil = ended + UNDO_MS;
    return {
      kind: "breakOffer",
      session,
      focusEnd,
      focusMs,
      breakMs,
      breakUntil: now + breakMs,
      // A clock set back before the tap hides Undo rather than stretching it.
      undoable: now >= ended && now < undoUntil,
      undoUntil,
      discardable: focusMs < DISCARD_UNDER_MS,
    };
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
  for (const field of Object.keys(changes) as SessionField[]) {
    // An edit to the Intention or the Note is always later than the one it
    // replaces, even when a clock set back says otherwise: `mergeSession`
    // keeps whichever side edited last, and must not keep the older text.
    // Phase fields keep the tap's own time; the store checks their order.
    const previous = updatedAt[field];
    updatedAt[field] =
      PHASE_FIELDS.has(field) || previous === undefined || now > ms(previous)
        ? at
        : iso(ms(previous) + 1);
  }
  return { ...session, ...changes, updatedAt, lastSeenAt: at };
}

/** An Intention as stored: trimmed and capped, or null when empty. */
export function cleanIntention(text: string | null | undefined): string | null {
  const trimmed = (text ?? "").trim().slice(0, INTENTION_MAX).trim();
  return trimmed === "" ? null : trimmed;
}

function newSession(id: string, settings: Settings, now: number, intention: string | null = null): Session {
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
    intention,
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
  /** The Intention typed on the start screen, for Start Focus there. */
  options: { intention?: string | null } = {},
): Session[] | null {
  const state = deriveState(sessions, settings, now);
  const allowed = actionsFor(state);
  if (action !== allowed.primary && action !== allowed.quiet && !allowed.other.includes(action)) {
    return null;
  }

  switch (state.kind) {
    case "start":
      return [newSession(newId(), settings, now, cleanIntention(options.intention))];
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
      // Back to the same Focus: its start is untouched, so it reads on as if
      // it never stopped.
      if (action === "undo") return [edit(state.session, { focusEnd: null }, now)];
      if (action === "discard") {
        const at = iso(now);
        return [edit(state.session, { deletedAt: at, endedAt: at }, now)];
      }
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

/**
 * Sets the Intention of the running Focus. Returns the Session to write, or
 * null when no Focus is running or nothing changes.
 */
export function setIntention(
  sessions: readonly Session[],
  text: string,
  now: number,
): Session | null {
  const session = currentSession(sessions);
  if (!session || session.focusEnd !== null) return null;
  const intention = cleanIntention(text);
  if (intention === session.intention) return null;
  return edit(session, { intention }, now);
}
