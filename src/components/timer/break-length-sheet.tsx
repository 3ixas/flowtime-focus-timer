// Rendered inside the timer, a client component.
import { useEffect, useRef } from "react";
import { BREAK_RATIOS, breakLengthMs, type BreakRatio } from "@/lib/session/engine";
import { durationText } from "@/lib/session/format";

/** The sheet slides away over this long (fades, with Reduce Motion). */
const CLOSE_MS = 200;
/** Pulled down this far, the sheet closes. */
const PULL_CLOSE_PX = 80;
const EXAMPLE_FOCUS_MS = 45 * 60_000;

/**
 * The Break length sheet: four presets, each with an example. A choice applies
 * at once. Done, a tap on the scrim, Escape or a pull down closes it.
 */
export function BreakLengthSheet({
  ratio,
  onChoose,
  onClose,
}: {
  ratio: BreakRatio;
  onChoose: (ratio: BreakRatio) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeTimer = useRef<number | null>(null);

  useEffect(() => {
    const element = dialog.current;
    if (!element || element.open) return;
    element.showModal();
    // The chosen preset takes focus, not Done.
    element.querySelector<HTMLInputElement>("input:checked")?.focus();
    return () => {
      if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    };
  }, []);

  const close = () => {
    const element = dialog.current;
    if (!element || closeTimer.current !== null) return;
    element.dataset.closing = "";
    closeTimer.current = window.setTimeout(() => {
      element.close();
      onClose();
    }, CLOSE_MS);
  };

  // Pull down on the top of the sheet to close it. It follows the finger (not
  // with Reduce Motion) and springs back if let go early. Only the top takes
  // the gesture, so the rest of the sheet still scrolls and zooms.
  const pull = useRef<{ id: number; y: number } | null>(null);
  const follow = (dy: number) => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (dialog.current) dialog.current.style.transform = dy > 0 && !still ? `translateY(${dy}px)` : "";
  };
  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse") return;
    pull.current = { id: event.pointerId, y: event.clientY };
  };
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (pull.current?.id !== event.pointerId) return;
    follow(Math.max(0, event.clientY - pull.current.y));
  };
  const onPointerEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    if (pull.current?.id !== event.pointerId) return;
    const dy = event.clientY - pull.current.y;
    pull.current = null;
    follow(0);
    if (event.type === "pointerup" && dy > PULL_CLOSE_PX) close();
  };

  return (
    <dialog
      ref={dialog}
      className="sheet"
      aria-labelledby="break-length-title"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      // A click on the dialog itself, outside its content, is a tap on the scrim.
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div className="sheet-body">
        <div
          className="sheet-pull -mx-6 -mt-2.5 px-6 pt-2.5"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
        >
          <div aria-hidden="true" className="mx-auto mb-[18px] h-[5px] w-[38px] rounded-full bg-line" />
          <h2 id="break-length-title" className="text-[22px] font-semibold tracking-[-0.01em]">
            Break length
          </h2>
        </div>
        <fieldset className="my-5 flex flex-col gap-2">
          <legend className="sr-only">Break length</legend>
          {BREAK_RATIOS.map((option) => (
            <label
              key={option}
              className="sheet-option flex min-h-[52px] cursor-pointer items-center gap-3.5 rounded-2xl px-4 py-3.5 text-base"
            >
              <input
                type="radio"
                name="break-ratio"
                className="sheet-radio"
                checked={option === ratio}
                onChange={() => onChoose(option)}
              />
              <span className="flex-1 font-medium">1/{option}</span>
              <span className="text-muted">
                {durationText(breakLengthMs(EXAMPLE_FOCUS_MS, option))} after 45 min
              </span>
            </label>
          ))}
        </fieldset>
        <button
          type="button"
          className="flex h-14 w-full items-center justify-center rounded-button bg-ink text-[17px] font-semibold text-on-ink"
          onClick={close}
        >
          Done
        </button>
      </div>
    </dialog>
  );
}
