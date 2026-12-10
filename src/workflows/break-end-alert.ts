// One run per Break-end Alert: sleep until the planned Break end, check the
// Alert is still current by its version token (the `alerts` row it was
// started for), then send it and record the result. Cancelling the run, or the
// row no longer being 'scheduled', means nothing is sent.
import { getStepMetadata, RetryableError, sleep } from "workflow";
import type { DeclarativePush } from "@/lib/alerts/push";
import { currentRecipients, deliver, type Outcome, type Subscription } from "@/server/alerts/deliver";

export interface BreakEndRun {
  /** The `alerts` row: the version token. */
  alertId: string;
  /**
   * Whose Alert it is: the row is only read and recorded as theirs. Absent on runs started
   * before it was added.
   */
  personId?: string;
  /** The Alert's time, ISO: the planned Break end, or the Check-in. */
  at: string;
  push: DeclarativePush;
  /** The person's subscriptions when it was scheduled: used if Supabase can't be read at the time. */
  subscriptions: Subscription[];
}

/**
 * The wait before each retry of a send no push service took grows by this:
 * 20 s, 40 s, 60 s. The device keeps cancelling an ended Break's Alert for
 * SENDING_MS after its time (lib/alerts/plan.ts), so the retries stay well inside it.
 */
const RETRY_STEP_MS = 20_000;

export async function breakEndAlert(run: BreakEndRun): Promise<Outcome> {
  "use workflow";
  await sleep(new Date(run.at));
  return checkAndSend(run);
}

/**
 * The check and the send are one step, shared with the Check-in's run
 * (workflows/check-in-alert.ts): each step costs Workflow events against
 * the monthly allowance, and a retried step checks again before it sends.
 */
export async function checkAndSend({ alertId, personId, push, subscriptions }: BreakEndRun): Promise<Outcome> {
  "use step";
  const { attempt, maxAttempts } = getStepMetadata();
  const recipients = await currentRecipients(alertId, personId, subscriptions);
  if (!recipients) return "cancelled";
  const { outcome, retry } = await deliver(alertId, push, recipients, { lastAttempt: attempt >= maxAttempts, personId });
  // No push service took it, and one may yet: well inside the Alert's 30 minutes.
  if (retry) throw new RetryableError("No push service took the Alert", { retryAfter: attempt * RETRY_STEP_MS });
  return outcome;
}
