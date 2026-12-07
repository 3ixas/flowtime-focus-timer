// Which Break-end Alert this device should have pending, from the stored
// Sessions: the one for the running Break. Pure, so every way a Break stops
// ending at its planned time (Back to Focus, a delete or a change in History,
// another window) comes down to one comparison with what was asked for.
import { currentSession, type Session } from "@/lib/session/engine";

/** The Break-end Alert this device asked the server for. */
export interface PendingAlert {
  /** The device's id for it, sent with the schedule and the cancel. */
  id?: string;
  sessionId: string;
  /** The planned Break end, ISO, as stored on the Session. */
  at: string;
  /**
   * Asked for, with no answer yet: the server may or may not have it. Asked
   * again while its Break runs; cancelled like any other once it doesn't.
   */
  unconfirmed?: boolean;
}

export type AlertChange =
  /** A Break is running: schedule its Alert (replacing any other), or confirm it. */
  | { schedule: PendingAlert }
  /** The pending Alert's Break no longer ends then: cancel it. */
  | { cancel: PendingAlert }
  /** The pending Alert's Break ran out as planned: it is the server's now. */
  | { forget: PendingAlert }
  | null;

const ms = (iso: string) => Date.parse(iso);

/** The running Break's Alert, if one is still ahead. */
export function wantedAlert(sessions: readonly Session[], now: number): PendingAlert | null {
  const session = currentSession(sessions);
  if (!session?.breakStart || !session.breakPlannedEnd || session.breakEnd !== null) return null;
  if (ms(session.breakPlannedEnd) <= now) return null;
  return { sessionId: session.id, at: session.breakPlannedEnd };
}

/** The change that brings the pending Alert in step with the Sessions. */
export function alertChange(
  sessions: readonly Session[],
  pending: PendingAlert | null,
  now: number,
): AlertChange {
  const wanted = wantedAlert(sessions, now);
  if (!pending) return wanted ? { schedule: wanted } : null;
  // Another Session's Alert is settled before the new one is asked for: the
  // server cancels by Session, so a record replaced first could never be.
  if (!wanted || pending.sessionId !== wanted.sessionId) return settle(sessions, pending, now);
  const same = ms(pending.at) === ms(wanted.at);
  return same && !pending.unconfirmed ? null : { schedule: wanted };
}

/**
 * The pending Alert's Break isn't running: forget it if it ran out as planned,
 * cancel it otherwise. Once its time has passed it is forgotten either way: it
 * was sent or never will be, and the server takes no schedule for a past time,
 * so a cancel can't change anything and would only hold up the next Alert.
 */
function settle(sessions: readonly Session[], pending: PendingAlert, now: number): AlertChange {
  if (ms(pending.at) <= now) return { forget: pending };
  const session = sessions.find(({ id }) => id === pending.sessionId);
  const stillPlanned =
    session &&
    session.deletedAt === null &&
    session.breakPlannedEnd !== null &&
    ms(session.breakPlannedEnd) === ms(pending.at) &&
    // Ran out: ended at its planned end.
    session.breakEnd !== null &&
    ms(session.breakEnd) >= ms(pending.at);
  return stillPlanned ? { forget: pending } : { cancel: pending };
}
