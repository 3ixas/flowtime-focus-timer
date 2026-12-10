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
  /** The Check-in mark: how long into a Focus the Check-in asks. */
  checkInMinutes: CheckInMinutes;
  /** The chime when a Break ends with the timer on screen. */
  chime: boolean;
}

export type CheckInMinutes = 60 | 90 | 120 | 180;

export const DEFAULT_SETTINGS: Settings = { breakRatio: 5, checkInMinutes: 120, chime: true };

/** The kind of device a Focus started on, named when asking which of two to keep. */
export type DeviceKind = "iPhone" | "iPad" | "Mac";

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
  /** Where its Focus started (#45): absent on Sessions from before, null on an unknown device. */
  startedOn?: DeviceKind | null;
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

/**
 * An answer to the Check-in ("Yes, keep going", or "When did you stop?" and
 * Save), or a Correction of a Forgotten Focus (keep it all, trim it to a
 * chosen end, discard it). Times are epoch milliseconds.
 */
export type Answer =
  | { kind: "keepGoing" }
  | { kind: "stoppedAt"; at: number }
  | { kind: "keep" }
  | { kind: "trim"; at: number }
  | { kind: "discard" };

/**
 * Where a running Focus stands with its one Check-in: before its mark, due
 * (answerable for 30 minutes), answered, or left unanswered past that window,
 * which makes it a Forgotten Focus.
 */
export type CheckIn = "ahead" | "due" | "answered" | "forgotten";

/**
 * The least a caller has already seen of the current Focus's Check-in. It
 * only ever moves the Check-in on (ahead → due → forgotten), so a wall clock
 * set back can't take back a Check-in or a Forgotten Focus once shown.
 */
export type CheckInFloor = "due" | "forgotten" | null;

export const BREAK_RATIOS: readonly BreakRatio[] = [3, 4, 5, 6];

const MINUTE = 60_000;
/** How long the Break offer offers Undo after the Focus ends. */
export const UNDO_MS = 5000;
/** A Focus shorter than this is offered for discard: most likely a mis-tap. */
export const DISCARD_UNDER_MS = MINUTE;
/** The longest Intention or Note kept. */
export const INTENTION_MAX = 200;
/** How long a Check-in stays answerable after its mark: the Alert's 30-minute TTL. */
export const CHECK_IN_WINDOW_MS = 30 * MINUTE;
/** The ± step of "When did you stop?" and of Trim. */
export const END_STEP_MS = 5 * MINUTE;

/** What the timer shows. Times are epoch milliseconds. */
export type TimerState =
  | {
      kind: "start";
      /** Today's Focus, or null when there has been none today. */
      todayMs: number | null;
      breakRatio: BreakRatio;
    }
  | {
      kind: "focus";
      session: Session;
      focusStart: number;
      elapsedMs: number;
      /** The Check-in mark. */
      checkInAt: number;
      checkIn: CheckIn;
    }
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
  /** The action slot: none while a Check-in or Correction waits for its answer. */
  primary: Action | null;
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
      // Only an answer moves a Focus on from its Check-in: Take a break
      // would end a Forgotten Focus now, counting time nobody saw.
      return state.checkIn === "due" || state.checkIn === "forgotten"
        ? { primary: null, quiet: null, other: [] }
        : { primary: "takeBreak", quiet: null, other: [] };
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
  "checkInAnsweredAt",
  "deletedAt",
]);

export function mergeSession(
  stored: Session,
  incoming: Session,
  basis: Session | null = null,
  /** Order the phase fields by edit too: an edit in History, not a tap on the timer. */
  everyField = false,
): Session {
  const merged: Session = { ...incoming, updatedAt: { ...incoming.updatedAt } };
  const from = basis?.id === incoming.id ? basis : null;
  for (const field of Object.keys(stored.updatedAt) as SessionField[]) {
    if (!everyField && PHASE_FIELDS.has(field)) continue;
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

/**
 * Whether two copies of a Session are in the same phase. An answered
 * Check-in is a phase too: a Correction made on a copy that hadn't seen
 * "Yes, keep going" mustn't end the Focus.
 */
export function samePhase(a: Session | null, b: Session | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.id === b.id &&
    a.focusEnd === b.focusEnd &&
    a.breakStart === b.breakStart &&
    a.breakPlannedEnd === b.breakPlannedEnd &&
    a.breakEnd === b.breakEnd &&
    a.checkInAnsweredAt === b.checkInAnsweredAt
  );
}

/** The times a Session takes: its Focus (open while it runs), then its Break once started. */
function spans(session: Session): [number, number][] {
  const taken: [number, number][] = [
    [ms(session.focusStart), session.focusEnd === null ? Infinity : ms(session.focusEnd)],
  ];
  const breakEnd = session.breakEnd ?? session.breakPlannedEnd;
  if (session.breakStart !== null && breakEnd !== null) taken.push([ms(session.breakStart), ms(breakEnd)]);
  return taken;
}

/** The first other Session whose Focus or Break overlaps this one's, if any. */
export function overlapping(session: Session, sessions: readonly Session[]): Session | null {
  const own = spans(session);
  return (
    sessions.find(
      (other) =>
        other.id !== session.id &&
        other.deletedAt === null &&
        spans(other).some(([start, end]) => own.some(([ownStart, ownEnd]) => start < ownEnd && ownStart < end)),
    ) ?? null
  );
}

/** How an edit landed: as written, merged with newer stored changes, or not at all. */
export type Landed = "written" | "merged" | "refused";

/**
 * Lands an edit to one Session (a Note, a Focus's end, a delete, an added
 * Session) on what is stored. `basis` is the copy the edit was made from:
 * null for an added Session. `stored` is every stored Session, read in the
 * same transaction, so a new end or an added Session is checked against what
 * other windows have written since. Returns the record to store (null:
 * nothing) and how it landed.
 *
 * A delete always lands, and nothing lands on a deleted Session. An edit
 * made on a copy in the phase stored lands field by field: a field the edit
 * changed is the latest, every other field keeps whichever side edited it
 * last, so an End session made meanwhile stays (closed no earlier than the
 * new end). On a copy whose phase has moved on since (a Break started in
 * another window), only a Note or Intention edit lands: an end chosen before
 * the Break started could fall after it. A Focus end or an added Session
 * that would overlap another Session is refused.
 */
export function landEdit(
  stored: readonly Session[],
  basis: Session | null,
  write: Session,
): { record: Session | null; landed: Landed } {
  const refused = { record: null, landed: "refused" as const };
  const previous = stored.find((session) => session.id === write.id);
  if (!previous) {
    return basis || overlapping(write, stored) ? refused : { record: write, landed: "written" };
  }
  if (previous.deletedAt !== null) return refused;
  if (write.deletedAt !== null) {
    const at = write.updatedAt.deletedAt ?? write.deletedAt;
    const updatedAt = { ...previous.updatedAt, deletedAt: at };
    if (previous.endedAt === null) updatedAt.endedAt = at;
    return {
      record: { ...previous, deletedAt: write.deletedAt, endedAt: previous.endedAt ?? write.deletedAt, updatedAt },
      landed: "written",
    };
  }
  if (!basis || basis.id !== write.id || !samePhase(previous, basis)) {
    const record = rebaseEdit(previous, write, basis);
    return record ? { record, landed: "merged" } : refused;
  }
  let record = mergeSession(previous, write, basis, true);
  if (record.focusEnd !== previous.focusEnd && overlapping(record, stored)) return refused;
  if (record.endedAt !== null && record.focusEnd !== null && record.endedAt < record.focusEnd) {
    // Closed meanwhile, before the new end: closed at the end instead.
    record = { ...record, endedAt: record.focusEnd, updatedAt: { ...record.updatedAt, endedAt: record.updatedAt.focusEnd } };
  }
  return { record, landed: keptStored(record, write) ? "merged" : "written" };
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

/** When a Focus's Check-in asks: its start plus the mark. The sheet and the Alert both go by it. */
export function checkInTime(focusStart: number, checkInMinutes: number): number {
  return focusStart + checkInMinutes * MINUTE;
}

function checkInOf(session: Session, checkInAt: number, now: number, floor: CheckInFloor): CheckIn {
  if (session.checkInAnsweredAt !== null) return "answered";
  if (floor === "forgotten" || now >= checkInAt + CHECK_IN_WINDOW_MS) return "forgotten";
  return floor === "due" || now >= checkInAt ? "due" : "ahead";
}

export function deriveState(
  sessions: readonly Session[],
  settings: Settings,
  now: number,
  /** What the caller has already seen of the running Focus's Check-in. */
  checkInFloor: CheckInFloor = null,
): TimerState {
  const session = currentSession(sessions);
  if (!session) {
    return { kind: "start", todayMs: focusTodayMs(sessions, now), breakRatio: settings.breakRatio };
  }

  const focusStart = ms(session.focusStart);
  const focusMs = focusLengthMs(session);
  if (focusMs === null) {
    const checkInAt = checkInTime(focusStart, settings.checkInMinutes);
    return {
      kind: "focus",
      session,
      focusStart,
      elapsedMs: Math.max(0, now - focusStart),
      checkInAt,
      checkIn: checkInOf(session, checkInAt, now, checkInFloor),
    };
  }

  if (session.breakStart === null || session.breakPlannedEnd === null) {
    const breakMs = breakLengthMs(focusMs, session.breakRatio);
    const focusEnd = ms(session.focusEnd!);
    // Undo runs from the moment Take a break was tapped: the edit time, which
    // a clock set back before the start doesn't clamp the way the end is.
    // An edit made after a later one (a clock behind) is stamped after it,
    // so the tap's own time is the moment this device last edited it.
    const ended = Math.min(ms(session.updatedAt.focusEnd ?? session.focusEnd!), ms(session.lastSeenAt));
    const undoUntil = ended + UNDO_MS;
    // A tap that ends the Focus (Take a break, "I stopped at…") fixes its
    // Break ratio in the same moment. An end moved in History doesn't: no
    // tap to undo.
    const tapped = session.updatedAt.breakRatio === session.updatedAt.focusEnd;
    // Undo reopens the Focus up to now: not across a Session added since.
    const crossed = sessions.some(
      (other) => other !== session && other.deletedAt === null && ms(other.focusStart) > focusStart,
    );
    return {
      kind: "breakOffer",
      session,
      focusEnd,
      focusMs,
      breakMs,
      breakUntil: now + breakMs,
      // A clock set back before the tap hides Undo rather than stretching it.
      undoable: tapped && !crossed && now >= ended && now < undoUntil,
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

/** A change to a Session made at `now`, each changed field stamped for last-write-wins. */
export function edit(session: Session, changes: Partial<Pick<Session, SessionField>>, now: number): Session {
  const fields = Object.keys(changes) as SessionField[];
  // An edit is always later than what it replaces, even when this device's
  // clock is behind the one that made it (set back, or another device's: a
  // Session started elsewhere carries that device's clock, #45): merging
  // and sync keep whichever side edited last, and must not keep the older
  // value. One moment for the whole edit, so fields changed together stay
  // together. `lastSeenAt` keeps the tap's own time.
  const after = Math.max(...fields.map((field) => ms(session.updatedAt[field] ?? "") + 1).filter(Number.isFinite));
  const at = iso(Math.max(now, after));
  const updatedAt = { ...session.updatedAt };
  for (const field of fields) updatedAt[field] = at;
  return { ...session, ...changes, updatedAt, lastSeenAt: iso(now) };
}

/** An Intention or a Note as stored: one line, trimmed and capped, or null when empty. */
export function cleanIntention(text: string | null | undefined): string | null {
  const trimmed = (text ?? "").trim().slice(0, INTENTION_MAX).trim();
  return trimmed === "" ? null : trimmed;
}

function newSession(
  id: string,
  settings: Settings,
  now: number,
  intention: string | null = null,
  startedOn: DeviceKind | null = null,
): Session {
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
    startedOn,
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
  options: {
    /** The Intention typed on the start screen, for Start Focus there. */
    intention?: string | null;
    checkInFloor?: CheckInFloor;
    /** This device, for a Focus that starts. */
    startedOn?: DeviceKind | null;
  } = {},
): Session[] | null {
  const state = deriveState(sessions, settings, now, options.checkInFloor);
  const allowed = actionsFor(state);
  if (action !== allowed.primary && action !== allowed.quiet && !allowed.other.includes(action)) {
    return null;
  }

  switch (state.kind) {
    case "start":
      return [newSession(newId(), settings, now, cleanIntention(options.intention), options.startedOn)];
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
      return [ended, newSession(newId(), settings, now, null, options.startedOn)];
    }
    case "breakEnded": {
      const ended = close(state.session, now);
      return action === "endSession" ? [ended] : [ended, newSession(newId(), settings, now, null, options.startedOn)];
    }
  }
}

/**
 * The range an end chosen in "When did you stop?" or Trim can take, in
 * `END_STEP_MS` steps: from a minute into the Focus (anything shorter would be
 * a mis-tap) up to now. Never past now: a clock set back to within a minute
 * of the start shortens the minimum instead.
 */
export function endRange(focusStart: number, now: number): { min: number; max: number } {
  const max = Math.max(focusStart, now);
  return { min: Math.min(focusStart + DISCARD_UNDER_MS, max), max };
}

/**
 * Answers the Check-in while it is due, or corrects a Forgotten Focus, at
 * `now`. Returns the Session to write, or null when the answer doesn't fit
 * where the Check-in stands. An end is kept within `endRange`. "I stopped
 * at…" ends the Focus there and offers its Break; a Correction closes the
 * Session.
 */
export function answerCheckIn(
  sessions: readonly Session[],
  settings: Settings,
  now: number,
  answer: Answer,
  checkInFloor: CheckInFloor = null,
): Session[] | null {
  const state = deriveState(sessions, settings, now, checkInFloor);
  if (state.kind !== "focus") return null;
  const { session, focusStart } = state;
  const due = answer.kind === "keepGoing" || answer.kind === "stoppedAt";
  if (state.checkIn !== (due ? "due" : "forgotten")) return null;

  const at = iso(now);
  // A clock set back before the start can't make a negative Focus.
  const end = iso(Math.max(now, focusStart));
  const range = endRange(focusStart, now);
  const chosen = (time: number) => iso(Math.min(range.max, Math.max(range.min, time)));
  const ratio = settings.breakRatio;
  switch (answer.kind) {
    case "keepGoing":
      return [edit(session, { checkInAnsweredAt: at }, now)];
    case "stoppedAt":
      return [
        edit(session, { focusEnd: chosen(answer.at), breakRatio: ratio, checkInAnsweredAt: at }, now),
      ];
    case "keep":
      return [edit(session, { focusEnd: end, breakRatio: ratio, endedAt: end }, now)];
    case "trim":
      return [edit(session, { focusEnd: chosen(answer.at), breakRatio: ratio, endedAt: end }, now)];
    case "discard":
      return [edit(session, { deletedAt: at, endedAt: at }, now)];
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

/**
 * Sets the Note of a Session whose Focus has ended: from the Break offer, or
 * later from History. Returns the Session to write, or null when there is no
 * such Session or nothing changes.
 */
export function setNote(
  sessions: readonly Session[],
  id: string,
  text: string,
  now: number,
): Session | null {
  const session = sessions.find((candidate) => candidate.id === id);
  if (!session || session.deletedAt !== null || session.focusEnd === null) return null;
  const note = cleanIntention(text);
  if (note === session.note) return null;
  return edit(session, { note }, now);
}
