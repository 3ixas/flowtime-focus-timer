// A sheet that can be dismissed (DESIGN.md, Sheets): History and Break length.
import { useEffect, useRef } from "react";

/** The sheet slides away over this long (fades, with Reduce Motion). */
const CLOSE_MS = 200;
/** Pulled down this far, the sheet closes. */
const PULL_CLOSE_PX = 80;

/**
 * Opens a `<dialog>` as a modal sheet and closes it by its own control, a tap
 * on the scrim, Escape or a pull down. Spread `dialogProps` on the dialog and
 * `pullProps` on the top of the sheet: only the top takes the pull, so the
 * rest still scrolls and zooms. The pull follows the finger (not with Reduce
 * Motion) and springs back if let go early. `onOpen` runs once it is shown.
 */
export function useDismissableSheet(onClose: () => void, onOpen?: (dialog: HTMLDialogElement) => void) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeTimer = useRef<number | null>(null);

  useEffect(() => {
    const element = dialog.current;
    if (!element || element.open) return;
    element.showModal();
    onOpen?.(element);
    return () => {
      if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => {
    const element = dialog.current;
    if (!element || closeTimer.current !== null) return;
    element.dataset.closing = "";
    closeTimer.current = window.setTimeout(() => {
      element.close();
      onClose();
    }, CLOSE_MS);
  };

  const pull = useRef<{ id: number; y: number } | null>(null);
  const follow = (dy: number) => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (dialog.current) dialog.current.style.transform = dy > 0 && !still ? `translateY(${dy}px)` : "";
  };
  const end = (event: React.PointerEvent) => {
    if (pull.current?.id !== event.pointerId) return;
    const dy = event.clientY - pull.current.y;
    pull.current = null;
    follow(0);
    if (event.type === "pointerup" && dy > PULL_CLOSE_PX) close();
  };

  return {
    dialog,
    close,
    dialogProps: {
      ref: dialog,
      onCancel: (event: React.SyntheticEvent) => {
        event.preventDefault();
        close();
      },
      // A click on the dialog itself, outside its content, is a tap on the scrim.
      onClick: (event: React.MouseEvent) => {
        if (event.target === event.currentTarget) close();
      },
    },
    pullProps: {
      onPointerDown: (event: React.PointerEvent) => {
        if (event.pointerType === "mouse") return;
        pull.current = { id: event.pointerId, y: event.clientY };
      },
      onPointerMove: (event: React.PointerEvent) => {
        if (pull.current?.id !== event.pointerId) return;
        follow(Math.max(0, event.clientY - pull.current.y));
      },
      onPointerUp: end,
      onPointerCancel: end,
    },
  };
}
