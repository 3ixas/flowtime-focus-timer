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
  const recipients = await checkCurrent(run.alertId, run.subscriptions);
  if (!recipients) return "cancelled";
  const { outcome } = await send(run.alertId, run.push, recipients);
  return outcome;
}

async function checkCurrent(alertId: string, subscriptions: Subscription[]) {
  "use step";
  return currentRecipients(alertId, subscriptions);
}

async function send(alertId: string, push: DeclarativePush, recipients: Subscription[]) {
  "use step";
  return deliver(alertId, push, recipients);
}
