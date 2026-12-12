// The timer's stage (DESIGN.md, Screens and states): what sits above the action
// slot in each state, and the glance's text. Shown only once the timer is
// ready, which waits for the sheets, so it loads with them: the timer route's
// first load stays within its budget.
import { type ReactNode, useEffect, useRef, useState } from "react";
import { INTENTION_MAX, type TimerState } from "@/lib/session/engine";
import {
  clockTime,
  countdownText,
  durationText,
  timerText,
} from "@/lib/session/format";

/** Whether an Alert can reach this device, and why not. */
export interface AlertLine {
  /** Alerts are on and working here; null until this device's setting is read. */
  working: boolean | null;
  /** Notifications were denied: "No alert on this device" links to the steps for turning them on. */
  denied: boolean;
  /** The running Session's Alert the server hasn't confirmed: its Session and time, ms. */
  unheld: { sessionId: string; at: number } | null;
}

/**
 * No Alert is coming for what is on screen: none can reach this device, or
 * this Focus's Check-in or this Break's end was never scheduled. Matched by
 * Session and time, so a new mark never shows the last one's answer.
 */
function noAlert(state: TimerState, { working, unheld }: AlertLine): boolean {
  if (working === false) return true;
  if (!unheld || (state.kind !== "focus" && state.kind !== "break")) return false;
  const at = state.kind === "focus" ? state.checkInAt : state.breakPlannedEnd;
  return unheld.sessionId === state.session.id && unheld.at === at;
}

/**
 * The glance (DESIGN.md, Mac), shown when the window is at most 320 px tall:
 * an absolute time beside the phase, a line, and the live number beside the
 * primary action.
 */
export function glanceOf(
  state: TimerState,
  alerts: AlertLine,
): { aside?: string; line?: string; number?: string; size?: string } {
  switch (state.kind) {
    case "start":
      return { aside: todayText(state.todayMs) };
    case "focus": {
      const number = timerText(state.elapsedMs);
      const at = clockTime(state.checkInAt);
      return {
        aside: !noAlert(state, alerts)
          ? `Since ${clockTime(state.focusStart)}`
          : `No alert · Check-in at ${at}`,
        number,
        size: GLANCE_SIZES[number.length] ?? "glance-longest",
      };
    }
    case "break": {
      const number = countdownText(state.remainingMs);
      const end = clockTime(state.breakPlannedEnd);
      return {
        aside: !noAlert(state, alerts) ? `Until ${end}` : `No alert · Break ends ${end}`,
        number,
        size: GLANCE_SIZES[number.length] ?? "glance-longest",
      };
    }
    case "breakOffer":
      return {
        aside: `${durationText(state.focusMs)} of Focus`,
        line: `Break until ${clockTime(state.breakUntil)}`,
      };
    case "breakEnded":
      return {
        aside: `${durationText(state.focusMs)} of Focus`,
        line: `Break ended at ${clockTime(state.breakEndedAt)}`,
      };
  }
}

/** The glance number's size by its length: m:ss and mm:ss, then h:mm:ss, hh:mm:ss, and longer. */
const GLANCE_SIZES: Record<number, string> = {
  4: "",
  5: "",
  7: "glance-long",
  8: "glance-longer",
};

export const todayText = (todayMs: number | null) =>
  todayMs === null
    ? "No Focus yet today"
    : `${durationText(todayMs)} of Focus today`;

export function Phase({ state }: { state: TimerState }) {
  // Break ended keeps the Break's phase, in the glance only (DESIGN.md, Mac).
  const ended = state.kind === "breakEnded";
  if (state.kind !== "focus" && state.kind !== "break" && !ended) return null;
  const isFocus = state.kind === "focus";
  return (
    <p
      className={`flex items-center gap-2 text-[15px] font-medium ${ended ? "glance-only" : ""}`}
    >
      <span
        aria-hidden="true"
        className={`size-2 rounded-full ${isFocus ? "bg-focus" : "bg-break"}`}
      />
      {isFocus ? "Focus" : "Break"}
    </p>
  );
}

/** The live number: Newsreader, smaller once it reads h:mm:ss so it fits 375 px. */
function LiveNumber({ text }: { text: string }) {
  return (
    <p
      role="timer"
      className={`font-timer leading-none tracking-[-0.02em] ${text.length > 5 ? "text-[82px]" : "text-[108px]"}`}
    >
      {text}
    </p>
  );
}

interface StageProps {
  state: TimerState;
  alerts: AlertLine;
  /** The steps for turning notifications on, after a denial. */
  onAlertHelp: () => void;
  /** Where the start screen and Break ended show the Alerts' notices. */
  alertSlot: (element: HTMLDivElement | null) => void;
  intention: string;
  onIntention: (text: string) => void;
  onStart: () => void;
  onBreakLength: () => void;
  onEditIntention: (text: string) => void;
  onNote: (id: string, text: string) => void;
  onUndo: () => void;
}

export function Stage({
  state,
  alerts,
  onAlertHelp,
  alertSlot,
  intention,
  onIntention,
  onStart,
  onBreakLength,
  onEditIntention,
  onNote,
  onUndo,
}: StageProps) {
  switch (state.kind) {
    case "start":
      return (
        <>
          <div ref={alertSlot} className="alert-slot" />
          <div className="flex flex-1 items-center justify-center text-center">
            <p className="text-[17px] text-muted">{todayText(state.todayMs)}</p>
          </div>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              onStart();
            }}
          >
            <input
              className="timer-field mb-2.5 h-12 w-full rounded-[14px] bg-surface px-4 text-base placeholder:text-muted"
              aria-label="Intention (optional)"
              placeholder="Intention (optional)"
              autoComplete="off"
              enterKeyHint="go"
              maxLength={INTENTION_MAX}
              value={intention}
              onChange={(event) => onIntention(event.target.value)}
            />
          </form>
          <button
            type="button"
            className="mx-auto mb-1 block h-11 px-2.5 text-[14.5px] text-muted"
            aria-haspopup="dialog"
            onClick={onBreakLength}
          >
            Break{" "}
            <span className="font-semibold text-ink">1/{state.breakRatio}</span>{" "}
            of Focus
          </button>
        </>
      );
    case "focus":
      return (
        <div className="flex flex-1 flex-col items-center justify-center gap-2.5 text-center">
          <IntentionLine
            key={state.session.id}
            intention={state.session.intention}
            onSave={onEditIntention}
          />
          <LiveNumber text={timerText(state.elapsedMs)} />
          {/* Without a working Alert, no Check-in reaches this device but the one on screen. */}
          {!noAlert(state, alerts) ? (
            <p className="text-[17px] text-muted">
              Since {clockTime(state.focusStart)}
            </p>
          ) : (
            <NoAlert alerts={alerts} onHelp={onAlertHelp}>
              Check-in at {clockTime(state.checkInAt)}
            </NoAlert>
          )}
        </div>
      );
    case "breakOffer": {
      const breakText = durationText(state.breakMs);
      return (
        <>
          <div className="flex flex-1 flex-col justify-center gap-7">
            <p className="text-[17px]">
              <span className="font-semibold">
                {durationText(state.focusMs)}
              </span>{" "}
              <span className="text-muted">of Focus</span>
            </p>
            <div>
              <p
                className={`leading-none font-medium tracking-[-0.03em] ${breakText.length > 6 ? "text-[56px]" : "text-[76px]"}`}
              >
                {breakText}
              </p>
              <p className="mt-2.5 text-[19px]">
                Break until {clockTime(state.breakUntil)}
              </p>
            </div>
          </div>
          {/* Keeps its height when Undo has gone, so nothing moves. */}
          <p className="mb-2.5 flex min-h-7 items-center justify-center gap-1 text-[14.5px] text-muted">
            {state.undoable && (
              <>
                Focus ended at {clockTime(state.focusEnd)} ·
                <button
                  type="button"
                  className="-my-2 px-0.5 py-2 font-semibold text-ink"
                  onClick={onUndo}
                >
                  Undo
                </button>
              </>
            )}
          </p>
          <NoteField
            key={state.session.id}
            note={state.session.note}
            onSave={(text) => onNote(state.session.id, text)}
          />
        </>
      );
    }
    case "break":
      return (
        <div className="flex flex-1 flex-col items-center justify-center gap-2.5 text-center">
          <LiveNumber text={countdownText(state.remainingMs)} />
          {!noAlert(state, alerts) ? (
            <p className="text-[17px] text-muted">
              Until {clockTime(state.breakPlannedEnd)}
            </p>
          ) : (
            <NoAlert alerts={alerts} onHelp={onAlertHelp}>
              Break ends {clockTime(state.breakPlannedEnd)}
            </NoAlert>
          )}
        </div>
      );
    case "breakEnded":
      return (
        <>
          <div ref={alertSlot} className="alert-slot" />
          <div className="flex flex-1 flex-col items-center justify-center gap-2.5 text-center">
            <p className="text-[32px] font-medium tracking-[-0.02em]">
              Break ended at {clockTime(state.breakEndedAt)}
            </p>
            <p className="text-[17px] text-muted">
              {durationText(state.focusMs)} of Focus before it
            </p>
          </div>
        </>
      );
  }
}

/**
 * "No alert on this device", replacing "Since" or "Until" (DESIGN.md, Alert
 * states): after a denial it links to the steps for turning notifications on.
 */
function NoAlert({
  alerts,
  onHelp,
  children,
}: {
  alerts: AlertLine;
  onHelp: () => void;
  children: ReactNode;
}) {
  return (
    <p className="text-[17px] text-muted">
      {alerts.denied ? (
        <button
          type="button"
          className="-my-2 py-2 font-semibold text-ink"
          aria-haspopup="dialog"
          onClick={onHelp}
        >
          No alert on this device
        </button>
      ) : (
        "No alert on this device"
      )}{" "}
      · {children}
    </p>
  );
}

/** The line above the running number: tap to add or edit the Intention. */
function IntentionLine({
  intention,
  onSave,
}: {
  intention: string | null;
  onSave: (text: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  // Leaving the field saves it, unless Escape left it.
  const done = useRef(false);
  useEffect(() => {
    if (draft !== null) field.current?.focus();
  }, [draft !== null]); // eslint-disable-line react-hooks/exhaustive-deps

  if (draft === null) {
    return (
      <button
        type="button"
        className="timer-intention line-clamp-2 min-h-11 max-w-[300px] rounded-[10px] px-2 text-[17px] break-words text-muted"
        onClick={() => {
          done.current = false;
          setDraft(intention ?? "");
        }}
      >
        {intention ?? "Add an intention"}
      </button>
    );
  }
  const save = () => {
    if (done.current) return;
    done.current = true;
    onSave(draft);
    setDraft(null);
  };
  return (
    <form
      className="flex min-h-11 items-center"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <input
        ref={field}
        className="w-[260px] border-b-[1.5px] border-control bg-transparent py-0.5 text-center text-[17px] outline-none placeholder:text-muted focus:border-ink"
        aria-label="Intention"
        placeholder="Intention"
        autoComplete="off"
        enterKeyHint="done"
        maxLength={INTENTION_MAX}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          done.current = true;
          setDraft(null);
        }}
      />
    </form>
  );
}

/**
 * "Add a note" on the Break offer: one line, saved when the field is left,
 * on Return, or when the Break offer goes (Start break while typing).
 */
function NoteField({
  note,
  onSave,
}: {
  note: string | null;
  onSave: (text: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const pending = useRef<{ text: string; save: (text: string) => void } | null>(
    null,
  );
  useEffect(() => {
    pending.current = draft === null ? null : { text: draft, save: onSave };
  });
  useEffect(
    () => () => {
      if (pending.current) pending.current.save(pending.current.text);
    },
    [],
  );
  const save = () => {
    if (draft !== null) onSave(draft);
    setDraft(null);
  };
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        event.currentTarget.querySelector("input")?.blur();
      }}
    >
      <input
        className="timer-field mb-2.5 h-12 w-full rounded-[14px] bg-surface px-4 text-base placeholder:text-muted"
        aria-label="Note"
        placeholder="Add a note"
        autoComplete="off"
        enterKeyHint="done"
        maxLength={INTENTION_MAX}
        value={draft ?? note ?? ""}
        onFocus={() => setDraft(note ?? "")}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={save}
      />
    </form>
  );
}
