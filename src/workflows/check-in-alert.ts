// One run per Check-in Alert, as for the Break end: sleep until the Check-in,
// check the Alert is still current by its version token (the `alerts` row it
// was started for), then send it and record the result. Cancelling the run, or
// the row no longer being 'scheduled' (the Focus ended or was answered, the
// Session was deleted or edited, the mark changed), means nothing is sent.
import { sleep } from "workflow";
import type { Outcome } from "@/server/alerts/deliver";
import { type BreakEndRun, checkAndSend } from "./break-end-alert";

/** The same run as the Break end's, with `at` the Check-in. */
export type CheckInRun = BreakEndRun;

export async function checkInAlert(run: CheckInRun): Promise<Outcome> {
  "use workflow";
  await sleep(new Date(run.at));
  return checkAndSend(run);
}
