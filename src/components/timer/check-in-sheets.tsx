// Rendered inside the timer, a client component.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { END_STEP_MS, endRange, type Answer } from "@/lib/session/engine";
import { clockTime, durationText, timerText } from "@/lib/session/format";

interface SheetProps {
  focusStart: number;
  /** The Check-in mark: where a chosen end starts. */
  checkInAt: number;
  now: number;
  /** Returns whether the answer was taken (not during the tap guard). */
  onAnswer: (answer: Answer) => boolean;
  /** Whether a tap would be taken now. */
  tapsOpen: () => boolean;
  holdTaps: () => void;
}

export const button = "flex h-14 w-full items-center justify-center rounded-button text-[17px] font-semibold";
export const primary = `${button} bg-ink text-on-ink`;

/**
 * A sheet that waits for its answer (DESIGN.md, Sheets): no grab handle, and
 * no pull down, scrim tap or Escape closes it. A dismissal would be a silent
 * answer.
 */
export function LockedSheet({
  title,
  titleId = "locked-sheet-title",
  step,
  top,
  children,
}: {
  title: string;
  /** Unique on the page: two can be open at once (the question of which Focus to keep, over a Check-in). */
  titleId?: string;
  step?: string;
  /** Above the title. */
  top?: ReactNode;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (!element.open) element.showModal();
    // The chosen option, or the first control, takes focus at each step.
    (element.querySelector<HTMLElement>("input:checked") ?? element.querySelector("button"))?.focus();
  }, [step]);
  return (
    <dialog
      ref={dialog}
      className="sheet"
      aria-labelledby={titleId}
      onCancel={(event) => event.preventDefault()}
      // A browser that closes it anyway (a repeated Escape) gets it back.
      onClose={(event) => {
        if (event.currentTarget.isConnected) event.currentTarget.showModal();
      }}
    >
      <div className="sheet-body pt-[23px]">
        {top}
        <h2 id={titleId} className="text-[22px] font-semibold tracking-[-0.01em]">
          {title}
        </h2>
        {children}
      </div>
    </dialog>
  );
}

/** An end time in 5-minute steps, kept within the Focus's range. */
function useEnd(focusStart: number, checkInAt: number, now: number) {
  const { min, max } = endRange(focusStart, now);
  const [chosen, setChosen] = useState(checkInAt);
  const end = Math.min(max, Math.max(min, chosen));
  const step = (by: number) => setChosen(Math.min(max, Math.max(min, end + by)));
  return [end, step] as const;
}

/** An end time with ± 5-minute steps and a note under it. */
export function Stepper({ end, step, note }: { end: number; step: (by: number) => void; note: string }) {
  const round = "sheet-step flex size-11 items-center justify-center rounded-full text-[22px]";
  return (
    <div className="flex w-full items-center justify-between px-0.5">
      <button type="button" className={round} aria-label="5 minutes earlier" onClick={() => step(-END_STEP_MS)}>
        −
      </button>
      <p className="text-center" aria-live="polite">
        <span className="block text-[30px] font-medium tracking-[-0.02em]">{clockTime(end)}</span>
        <span className="text-sm text-muted">{note}</span>
      </p>
      <button type="button" className={round} aria-label="5 minutes later" onClick={() => step(END_STEP_MS)}>
        +
      </button>
    </div>
  );
}

/** "Still focusing?", then, after "I stopped at…", "When did you stop?". */
export function CheckInSheet({ focusStart, checkInAt, now, onAnswer, tapsOpen, holdTaps }: SheetProps) {
  const [asking, setAsking] = useState(true);
  const [end, step] = useEnd(focusStart, checkInAt, now);
  const started = <p className="mt-1 text-base text-muted">This Focus started at {clockTime(focusStart)}.</p>;
  if (asking) {
    // In the glance, the phase and the time stay on top (DESIGN.md, Mac).
    const phase = (
      <p className="glance-only mb-2 flex items-center gap-2 text-sm">
        <span aria-hidden="true" className="size-2 rounded-full bg-focus" />
        <span className="font-medium">Focus</span>
        <span className="ml-auto text-muted">
          {timerText(now - focusStart)} · since {clockTime(focusStart)}
        </span>
      </p>
    );
    return (
      <LockedSheet title="Still focusing?" step="ask" top={phase}>
        <div className="glance-hidden">{started}</div>
        <div className="sheet-answers mt-[22px] flex flex-col gap-2.5">
          <button type="button" className={primary} onClick={() => onAnswer({ kind: "keepGoing" })}>
            Yes, keep going
          </button>
          <button
            type="button"
            className={`${button} sheet-option`}
            onClick={() => {
              if (!tapsOpen()) return;
              holdTaps();
              setAsking(false);
            }}
          >
            I stopped at…
          </button>
        </div>
      </LockedSheet>
    );
  }
  return (
    <LockedSheet title="When did you stop?" step="when">
      {started}
      <div className="sheet-option mt-5 mb-[18px] rounded-2xl px-4 py-3.5">
        <Stepper end={end} step={step} note={`Ended at · ${durationText(end - focusStart)}`} />
      </div>
      <button type="button" className={primary} onClick={() => onAnswer({ kind: "stoppedAt", at: end })}>
        Save
      </button>
    </LockedSheet>
  );
}

type Choice = "keep" | "trim" | "discard";

/** The Correction of a Forgotten Focus: keep it all, trim it, or discard it. */
export function CorrectionSheet({ focusStart, checkInAt, now, onAnswer }: SheetProps) {
  const [choice, setChoice] = useState<Choice>("trim");
  const [end, step] = useEnd(focusStart, checkInAt, now);
  const ran = durationText(now - focusStart);
  const option = (value: Choice, label: string, detail?: ReactNode) => (
    <label className="flex min-h-6 cursor-pointer items-center gap-3.5 text-base">
      <input
        type="radio"
        name="correction"
        className="sheet-radio"
        checked={choice === value}
        onChange={() => setChoice(value)}
      />
      <span className="flex-1 font-medium">{label}</span>
      {detail}
    </label>
  );
  const box = "sheet-option rounded-2xl px-4 py-3.5";
  return (
    <LockedSheet title={`Focus ran ${ran}`}>
      <p className="mt-1 text-base text-muted">
        Started at {clockTime(focusStart)}. Did you stop earlier?
      </p>
      <fieldset className="mt-5 mb-[18px] flex flex-col gap-2">
        <legend className="sr-only">Correction</legend>
        <div className={box}>{option("keep", "Keep", <span className="text-muted">{ran}</span>)}</div>
        <div className={box}>
          {option("trim", "Trim", <span className="font-medium">{durationText(end - focusStart)}</span>)}
          {choice === "trim" && (
            <div className="mt-3">
              <Stepper end={end} step={step} note="Ended at" />
            </div>
          )}
        </div>
        <div className={box}>{option("discard", "Discard")}</div>
      </fieldset>
      <button
        type="button"
        className={primary}
        onClick={() => onAnswer(choice === "trim" ? { kind: "trim", at: end } : { kind: choice })}
      >
        Save
      </button>
    </LockedSheet>
  );
}
