// History sync while the timer is open (#44): started once the sheets have
// loaded, so it stays off the timer route's first load. What another device
// changed is read again here, as a change from another window is. A Focus
// start asks the server first whether one is running already (#45).
import { checkBeforeFocus, HISTORY_CHANGED, startSync } from "@/lib/sync/client";
import type { TimerController } from "./timer-controller";

export function keepInSync(controller: TimerController): () => void {
  const { store } = controller;
  if (!store.database) return () => {};
  const reload = () => void controller.reload();
  window.addEventListener(HISTORY_CHANGED, reload);
  const open = () => store.database!();
  const stop = startSync(open);
  controller.setBeforeFocus(() => checkBeforeFocus(open));
  return () => {
    controller.setBeforeFocus(null);
    stop();
    window.removeEventListener(HISTORY_CHANGED, reload);
  };
}
