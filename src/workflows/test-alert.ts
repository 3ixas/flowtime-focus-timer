// One run per test Alert (Settings → Send test alert), as for the Break end:
// sleep the few seconds until its time, check its row is still 'scheduled',
// then send it to every subscription and record the result.
import { sleep } from "workflow";
import type { Outcome } from "@/server/alerts/deliver";
import { type BreakEndRun, checkAndSend } from "./break-end-alert";

/** The same run as the Break end's, with `at` a few seconds after the tap. */
export type TestRun = BreakEndRun;

export async function testAlert(run: TestRun): Promise<Outcome> {
  "use workflow";
  await sleep(new Date(run.at));
  return checkAndSend(run);
}
