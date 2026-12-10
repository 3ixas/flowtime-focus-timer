// History sync while the timer is open (#44): started once the sheets have
// loaded, so it stays off the timer route's first load. What another device
// changed is read again here, as a change from another window is.
import { HISTORY_CHANGED, startSync } from "@/lib/sync/client";
import type { TimerController } from "./timer-controller";

export function keepInSync(controller: TimerController): () => void {
  const { store } = controller;
  if (!store.database) return () => {};
  const reload = () => void controller.reload();
  window.addEventListener(HISTORY_CHANGED, reload);
  const stop = startSync(() => store.database!());
  return () => {
    stop();
    window.removeEventListener(HISTORY_CHANGED, reload);
  };
}
