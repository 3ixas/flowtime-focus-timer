"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Action, TimerKind, TimerState } from "@/lib/session/engine";
import { INTENTION_MAX } from "@/lib/session/engine";
import { clockTime, countdownText, durationText, timerText } from "@/lib/session/format";
import { openLocalStore } from "@/lib/store/local-store";
import { BreakLengthSheet } from "./break-length-sheet";
import { CheckInSheet, CorrectionSheet } from "./check-in-sheets";
import { createChime } from "./chime";
import { TimerController } from "./timer-controller";

const PRIMARY: Record<TimerKind, string> = {
  start: "Start Focus",
  focus: "Take a break",
  breakOffer: "Start break",
  break: "Back to Focus",
  breakEnded: "Start Focus",
};

const QUIET: Partial<Record<Action, string>> = {
  endSession: "End session",
  discard: "Discard",
};

/** The timer screen: one stage, one action slot, one quiet slot. */
export function Timer() {
  const [controller] = useState(
    () => new TimerController({ store: openLocalStore(), chime: createChime() }),
  );
  useEffect(() => controller.start(), [controller]);
  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );
  const { ready, failed, unsaved, state, shown, stage, label, quiet, labelOut, announcement } =
    snapshot;
  const quietText = quiet ? QUIET[quiet] : undefined;
  const [intention, setIntention] = useState("");
  const [sheetOpen, setSheetOpen] = useState(false);
  const screen = useFollowVisualViewport();
  // The Check-in, or the Correction of a Forgotten Focus: over the running timer until answered.
  const checkIn = state.kind === "focus" ? state.checkIn : null;
  const LockedSheet =
    checkIn === "due" ? CheckInSheet : checkIn === "forgotten" ? CorrectionSheet : null;
  // The sheet belongs to the start screen: leaving it (another window started
  // a Focus) closes the sheet rather than leaving it to reappear later.
  if (sheetOpen && ready && state.kind !== "start") setSheetOpen(false);

  const pressPrimary = () => {
    const started = controller.press("primary", label === "start" ? { intention } : {});
    if (started && label === "start") setIntention("");
  };

  return (
    // Any first tap unlocks audio, so the chime can play even after a reload mid-Break.
    <main
      ref={screen}
      className="timer-screen flex flex-col"
      onPointerDown={() => controller.unlockAudio()}
    >
      <h1 className="sr-only">Flowtime</h1>
      <div className="timer-top flex h-11 items-center pr-3.5 pl-6">
        <div className="timer-stage" data-stage={stage}>
          {ready && <Phase state={shown} />}
        </div>
        <p role="status" className="ml-auto text-[15px] text-muted">
          {unsaved ? "Couldn’t save. Trying again." : ""}
        </p>
      </div>
      <div className="timer-stage flex min-h-0 flex-1 flex-col px-6" data-stage={stage}>
        {ready && (
          <Stage
            state={shown}
            intention={intention}
            onIntention={setIntention}
            onStart={pressPrimary}
            onBreakLength={() => {
              controller.holdTaps();
              setSheetOpen(true);
            }}
            onEditIntention={(text) => controller.setIntention(text)}
            onUndo={() => controller.undo()}
          />
        )}
        {!ready && failed && (
          <p role="alert" className="m-auto text-center text-[17px] text-muted">
            Couldn&rsquo;t open your saved Sessions. Trying again.
          </p>
        )}
      </div>
      <div className="timer-dock px-6">
        {ready ? (
          <button
            type="button"
            className="timer-primary flex h-14 w-full items-center justify-center rounded-button bg-ink text-[17px] font-semibold text-on-ink"
            onClick={pressPrimary}
          >
            <span className="timer-label" data-out={labelOut || undefined}>
              {PRIMARY[label]}
            </span>
          </button>
        ) : (
          <div className="h-14" />
        )}
        <button
          type="button"
          // Empty, the quiet slot keeps its space so the button never moves.
          className={`timer-quiet block h-[46px] w-full text-center text-base font-medium text-muted ${ready && quietText ? "" : "invisible"}`}
          data-out={labelOut || undefined}
          onClick={() => controller.press("quiet")}
        >
          {quietText}
        </button>
      </div>
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
      {ready && LockedSheet && state.kind === "focus" && (
        <LockedSheet
          key={`${state.checkIn} ${state.session.id}`}
          focusStart={state.focusStart}
          checkInAt={state.checkInAt}
          now={state.focusStart + state.elapsedMs}
          onAnswer={(answer) => controller.answer(answer)}
          tapsOpen={() => controller.tapsOpen()}
          holdTaps={() => controller.holdTaps()}
        />
      )}
      {sheetOpen && state.kind === "start" && (
        <BreakLengthSheet
          ratio={state.breakRatio}
          onChoose={(ratio) => controller.setBreakRatio(ratio)}
          onClose={() => {
            controller.holdTaps();
            setSheetOpen(false);
          }}
        />
      )}
    </main>
  );
}

/**
 * Sizes the screen to the visual viewport, so with the keyboard open Start
 * Focus sits just above it. Left alone while zoomed, so zoom still enlarges.
 */
function useFollowVisualViewport() {
  const screen = useRef<HTMLElement>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    const element = screen.current;
    if (!viewport || !element) return;
    const update = () => {
      if (Math.abs(viewport.scale - 1) > 0.01) {
        element.style.removeProperty("--vv-height");
        element.style.removeProperty("--vv-top");
        return;
      }
      element.style.setProperty("--vv-height", `${viewport.height}px`);
      element.style.setProperty("--vv-top", `${viewport.offsetTop}px`);
    };
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
    };
  }, []);
  return screen;
}

function Phase({ state }: { state: TimerState }) {
  if (state.kind !== "focus" && state.kind !== "break") return null;
  const isFocus = state.kind === "focus";
  return (
    <p className="flex items-center gap-2 text-[15px] font-medium">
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
  intention: string;
  onIntention: (text: string) => void;
  onStart: () => void;
  onBreakLength: () => void;
  onEditIntention: (text: string) => void;
  onUndo: () => void;
}

function Stage({ state, intention, onIntention, onStart, onBreakLength, onEditIntention, onUndo }: StageProps) {
  switch (state.kind) {
    case "start":
      return (
        <>
          <div className="flex flex-1 items-center justify-center text-center">
            <p className="text-[17px] text-muted">
              {state.todayMs === null
                ? "No Focus yet today"
                : `${durationText(state.todayMs)} of Focus today`}
            </p>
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
            Break <span className="font-semibold text-ink">1/{state.breakRatio}</span> of Focus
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
          {/* Until Alerts exist, no Check-in reaches this device but the one on screen. */}
          <p className="text-[17px] text-muted">
            No alert on this device · Check-in at {clockTime(state.checkInAt)}
          </p>
        </div>
      );
    case "breakOffer": {
      const breakText = durationText(state.breakMs);
      return (
        <>
          <div className="flex flex-1 flex-col justify-center gap-7">
            <p className="text-[17px]">
              <span className="font-semibold">{durationText(state.focusMs)}</span>{" "}
              <span className="text-muted">of Focus</span>
            </p>
            <div>
              <p
                className={`leading-none font-medium tracking-[-0.03em] ${breakText.length > 6 ? "text-[56px]" : "text-[76px]"}`}
              >
                {breakText}
              </p>
              <p className="mt-2.5 text-[19px]">Break until {clockTime(state.breakUntil)}</p>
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
        </>
      );
    }
    case "break":
      return (
        <div className="flex flex-1 flex-col items-center justify-center gap-2.5 text-center">
          <LiveNumber text={countdownText(state.remainingMs)} />
          <p className="text-[17px] text-muted">Until {clockTime(state.breakPlannedEnd)}</p>
        </div>
      );
    case "breakEnded":
      return (
        <div className="flex flex-1 flex-col items-center justify-center gap-2.5 text-center">
          <p className="text-[32px] font-medium tracking-[-0.02em]">
            Break ended at {clockTime(state.breakEndedAt)}
          </p>
          <p className="text-[17px] text-muted">
            {durationText(state.focusMs)} of Focus before it
          </p>
        </div>
      );
  }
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
