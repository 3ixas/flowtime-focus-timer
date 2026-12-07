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
  /** The pending Alert can no longer be sent, or its Break ran out as planned and a new Break's Alert replaces it. */
  | { forget: PendingAlert }
  | null;

const ms = (iso: string) => Date.parse(iso);

/**
 * How long after its time an Alert can still be sent: a send no push service
 * took is tried again for about 2 minutes (20, 40, 60 s; see
 * workflows/break-end-alert.ts). Until then a cancel can still stop it.
 */
export const SENDING_MS = 5 * 60_000;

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
  if (!wanted || pending.sessionId !== wanted.sessionId) return settle(sessions, pending, now, wanted !== null);
  const same = ms(pending.at) === ms(wanted.at);
  return same && !pending.unconfirmed ? null : { schedule: wanted };
}

/**
 * The pending Alert's Break isn't running. If it ended other than as planned
 * (Back to Focus, a delete, an edit in History) the Alert is cancelled. If it
 * ran out as planned the Alert is kept until it can no longer be sent, so a
 * delete or edit meanwhile still cancels it. A new Break's Alert replaces it on
 * the server, so it is forgotten at once when one is wanted (cancelled, if the
 * server may not have it yet). Once it can no longer be sent it is forgotten
 * either way: a cancel can't change anything then and would only hold up the
 * next Alert.
 */
function settle(
  sessions: readonly Session[],
  pending: PendingAlert,
  now: number,
  replaced: boolean,
): AlertChange {
  if (ms(pending.at) + SENDING_MS <= now) return { forget: pending };
  const session = sessions.find(({ id }) => id === pending.sessionId);
  const stillPlanned =
    session &&
    session.deletedAt === null &&
    session.breakPlannedEnd !== null &&
    ms(session.breakPlannedEnd) === ms(pending.at) &&
    // Ran out (ended at its planned end), or still running with the end passed.
    (session.breakEnd === null ? ms(pending.at) <= now : ms(session.breakEnd) >= ms(pending.at));
  if (!stillPlanned) return { cancel: pending };
  if (!replaced) return null;
  // An unconfirmed Alert's schedule may still be on its way, behind the new
  // one, which would then have nothing to replace: cancel it so its id is spent.
  return pending.unconfirmed ? { cancel: pending } : { forget: pending };
}
