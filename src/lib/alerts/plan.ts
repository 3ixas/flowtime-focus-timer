// Which Alerts this device should have pending, from the stored Sessions: the
// running Break's Break-end Alert and the running Focus's Check-in. Pure, so
// every way an Alert stops being due at its time (Back to Focus, ending or
// answering the Focus, a delete or a change in History, a new Check-in mark,
// another window) comes down to one comparison with what was asked for.
import { checkInTime, currentSession, type Session } from "@/lib/session/engine";

/** An Alert this device asked the server for. */
export interface PendingAlert {
  /** The device's id for it, sent with the schedule and the cancel. */
  id?: string;
  sessionId: string;
  /** The Alert's time, ISO: the planned Break end, or the Check-in. */
  at: string;
  /**
   * Asked for, with no answer yet: the server may or may not have it. Asked
   * again while it is still wanted; cancelled like any other once it isn't.
   */
  unconfirmed?: boolean;
}

export type AlertChange =
  /** The Alert is wanted: schedule it (replacing any other of its kind), or confirm it. */
  | { schedule: PendingAlert }
  /** The pending Alert is no longer due at its time: cancel it. */
  | { cancel: PendingAlert }
  /** The pending Alert can no longer be sent, or it came due as planned and a newer one replaces it. */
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

/** The change that brings the pending Break-end Alert in step with the Sessions. */
export function alertChange(
  sessions: readonly Session[],
  pending: PendingAlert | null,
  now: number,
): AlertChange {
  return changeFor(wantedAlert(sessions, now), pending, now, (alert) => {
    const session = sessions.find(({ id }) => id === alert.sessionId);
    return (
      !!session &&
      session.deletedAt === null &&
      session.breakPlannedEnd !== null &&
      ms(session.breakPlannedEnd) === ms(alert.at) &&
      // Ran out (ended at its planned end), or still running with the end passed.
      (session.breakEnd === null ? ms(alert.at) <= now : ms(session.breakEnd) >= ms(alert.at))
    );
  });
}

/** A Focus still running, its Check-in unanswered: it still wants its Check-in. */
function unanswered(session: Session | null | undefined): session is Session {
  return !!session && session.deletedAt === null && session.focusEnd === null && session.checkInAnsweredAt === null;
}

/** The running Focus's Check-in, if it is still ahead. */
export function wantedCheckIn(sessions: readonly Session[], checkInMinutes: number, now: number): PendingAlert | null {
  const session = currentSession(sessions);
  if (!unanswered(session)) return null;
  const at = checkInTime(ms(session.focusStart), checkInMinutes);
  if (at <= now) return null;
  return { sessionId: session.id, at: new Date(at).toISOString() };
}

/**
 * The change that brings the pending Check-in in step with the Sessions and
 * the mark. It is kept once its time has come only while its Focus still
 * runs unanswered with that Check-in: ending the Focus, answering it, a
 * delete, an edit or a new mark cancels it, so a send still being tried
 * stops.
 */
export function checkInChange(
  sessions: readonly Session[],
  checkInMinutes: number,
  pending: PendingAlert | null,
  now: number,
): AlertChange {
  return changeFor(wantedCheckIn(sessions, checkInMinutes, now), pending, now, (alert) => {
    const session = sessions.find(({ id }) => id === alert.sessionId);
    return unanswered(session) && checkInTime(ms(session.focusStart), checkInMinutes) === ms(alert.at) && ms(alert.at) <= now;
  });
}

function changeFor(
  wanted: PendingAlert | null,
  pending: PendingAlert | null,
  now: number,
  cameDue: (pending: PendingAlert) => boolean,
): AlertChange {
  if (!pending) return wanted ? { schedule: wanted } : null;
  // Another Session's Alert is settled before the new one is asked for: the
  // server cancels by Session, so a record replaced first could never be.
  if (!wanted || pending.sessionId !== wanted.sessionId) return settle(pending, now, wanted !== null, cameDue);
  const same = ms(pending.at) === ms(wanted.at);
  if (same) return pending.unconfirmed ? { schedule: wanted } : null;
  // A new time (a new mark, an edit) while the server's answer for the old one
  // never came: that request may still be on its way, and would replace the
  // new one if it got there after it. Cancelled first, its id is spent.
  return pending.unconfirmed ? { cancel: pending } : { schedule: wanted };
}

/**
 * The pending Alert isn't wanted any more. If it is no longer due at its time
 * (Back to Focus, a delete, an edit in History) it is cancelled. If it came
 * due as planned it is kept until it can no longer be sent, so a delete or
 * edit meanwhile still cancels it. A newer Alert of its kind replaces it on
 * the server, so it is forgotten at once when one is wanted (cancelled, if
 * the server may not have it yet). Once it can no longer be sent a confirmed
 * one is forgotten: a cancel can't change anything then and would only hold
 * up the next Alert. An unconfirmed one is still cancelled: if its schedule
 * never got there, the Alert it was to replace (the time before a new mark)
 * is still pending, and a cancel naming an id the server never had stops it.
 */
function settle(
  pending: PendingAlert,
  now: number,
  replaced: boolean,
  cameDue: (pending: PendingAlert) => boolean,
): AlertChange {
  if (ms(pending.at) + SENDING_MS <= now) return pending.unconfirmed ? { cancel: pending } : { forget: pending };
  if (!cameDue(pending)) return { cancel: pending };
  if (!replaced) return null;
  // An unconfirmed Alert's schedule may still be on its way, behind the new
  // one, which would then have nothing to replace: cancel it so its id is spent.
  return pending.unconfirmed ? { cancel: pending } : { forget: pending };
}

/**
 * The Alert the running Session wants now (its Break-end Alert during a
 * Break, its Check-in during a Focus) and whether the server confirmed it
 * holds that Alert. Null when none is wanted: no Session running, the Check-in
 * answered, or the Alert's time already come.
 */
export function heldAlert(
  sessions: readonly Session[],
  checkInMinutes: number,
  { pending, checkIn }: { pending: PendingAlert | null; checkIn: PendingAlert | null },
  now: number,
): { wanted: PendingAlert; held: boolean } | null {
  const breakEnd = wantedAlert(sessions, now);
  const wanted = breakEnd ?? wantedCheckIn(sessions, checkInMinutes, now);
  if (!wanted) return null;
  const stored = breakEnd ? pending : checkIn;
  const held =
    !!stored && !stored.unconfirmed && stored.sessionId === wanted.sessionId && ms(stored.at) === ms(wanted.at);
  return { wanted, held };
}
