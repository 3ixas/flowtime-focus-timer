// Two Focuses started offline on two devices (#45): the device that synced
// second asks once which to keep. The earlier start is the default. Like the
// Check-in, it can't be dismissed: a dismissal would be a silent answer.
import { useEffect, useState } from "react";
import type { DeviceKind } from "@/lib/session/engine";
import { clockTime } from "@/lib/session/format";
import { HISTORY_CHANGED, settleConflict } from "@/lib/sync/client";
import { type Conflict, readConflict } from "@/lib/sync/sync";
import { button, LockedSheet, primary } from "./check-in-sheets";
import type { TimerController } from "./timer-controller";

const where = (device: DeviceKind | null | undefined) => (device ? `your ${device}` : "another device");

/** The question, while this device holds a Focus the server refused for another already running. */
export function ConflictSheet({ controller }: { controller: TimerController }) {
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [choosing, setChoosing] = useState(false);
  useEffect(() => {
    const database = controller.store.database;
    if (!database) return;
    let current = true;
    let asked: string | null = null;
    const read = () =>
      void readConflict(database).then(
        (found) => {
          if (!current) return;
          const question = found && `${found.that.id} ${found.mine.id}`;
          // A question that appears takes no tap meant for what was there.
          if (question && question !== asked) controller.holdTaps();
          asked = question;
          setConflict(found);
        },
        (error: unknown) => console.error("Couldn't read the running Sessions", error),
      );
    read();
    window.addEventListener(HISTORY_CHANGED, read);
    return () => {
      current = false;
      window.removeEventListener(HISTORY_CHANGED, read);
    };
  }, [controller]);
  if (!conflict) return null;
  const { that, mine } = conflict;
  const keep = (which: "that" | "this") => {
    if (choosing || !controller.tapsOpen()) return;
    setChoosing(true);
    controller.holdTaps();
    void settleConflict(controller.store.database!, which).finally(() => setChoosing(false));
  };
  const thatFirst = Date.parse(that.focusStart) <= Date.parse(mine.focusStart);
  const keepThat = (
    <button key="that" type="button" className={thatFirst ? primary : `${button} sheet-option`} onClick={() => keep("that")}>
      Keep that one
    </button>
  );
  const keepThis = (
    <button key="this" type="button" className={thatFirst ? `${button} sheet-option` : primary} onClick={() => keep("this")}>
      Keep this one
    </button>
  );
  return (
    <LockedSheet
      titleId="conflict-sheet-title"
      step={`${that.id} ${mine.id}`}
      title={`A Focus was already running on ${where(that.startedOn)} from ${clockTime(Date.parse(that.focusStart))}`}
    >
      <p className="mt-1 text-base text-muted">This one started at {clockTime(Date.parse(mine.focusStart))}.</p>
      <div className="sheet-answers mt-[22px] flex flex-col gap-2.5">{thatFirst ? [keepThat, keepThis] : [keepThis, keepThat]}</div>
    </LockedSheet>
  );
}
