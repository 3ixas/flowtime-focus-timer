// One run per Break-end Alert: sleep until the planned Break end, check the
// Alert is still current by its version token (the `alerts` row it was
// started for), then send it and record the result. Cancelling the run, or the
// row no longer being 'scheduled', means nothing is sent.
import { sleep } from "workflow";
import type { DeclarativePush } from "@/lib/alerts/push";
import { currentRecipients, deliver, type Outcome, type Subscription } from "@/server/alerts/deliver";

export interface BreakEndRun {
  /** The `alerts` row: the version token. */
  alertId: string;
  /** The planned Break end, ISO. */
  at: string;
  push: DeclarativePush;
  /** The person's subscriptions when it was scheduled: used if Supabase can't be read at the time. */
  subscriptions: Subscription[];
}

export async function breakEndAlert(run: BreakEndRun): Promise<Outcome> {
  "use workflow";
  await sleep(new Date(run.at));
  return checkAndSend(run);
}

/**
 * The check and the send are one step: each step costs Workflow events against
 * the monthly allowance, and a retried step checks again before it sends.
 */
async function checkAndSend({ alertId, push, subscriptions }: BreakEndRun): Promise<Outcome> {
  "use step";
  const recipients = await currentRecipients(alertId, subscriptions);
  if (!recipients) return "cancelled";
  const { outcome } = await deliver(alertId, push, recipients);
  return outcome;
}
