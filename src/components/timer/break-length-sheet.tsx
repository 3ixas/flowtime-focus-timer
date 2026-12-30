// Rendered inside the timer, a client component.
import { BREAK_RATIOS, breakLengthMs, type BreakRatio } from "@/lib/session/engine";
import { durationText } from "@/lib/session/format";
import { useDismissableSheet } from "./dismissable-sheet";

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
  const { dialogProps, pullProps, close } = useDismissableSheet(onClose, (element) => {
    // The chosen preset takes focus, not Done.
    element.querySelector<HTMLInputElement>("input:checked")?.focus();
  });

  return (
    <dialog {...dialogProps} className="sheet" aria-labelledby="break-length-title">
      <div className="sheet-body">
        <div
          className="sheet-pull -mx-6 -mt-2.5 px-6 pt-2.5"
          {...pullProps}
        >
          <div aria-hidden="true" className="sheet-grab mx-auto mb-[18px] h-[5px] w-[38px] rounded-full bg-line" />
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
