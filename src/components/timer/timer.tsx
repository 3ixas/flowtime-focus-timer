"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { TimerKind, TimerState } from "@/lib/session/engine";
import { clockTime, countdownText, durationText, timerText } from "@/lib/session/format";
import { openLocalStore } from "@/lib/store/local-store";
import { createChime } from "./chime";
import { TimerController } from "./timer-controller";

const PRIMARY: Record<TimerKind, string> = {
  start: "Start Focus",
  focus: "Take a break",
  breakOffer: "Start break",
  break: "Back to Focus",
  breakEnded: "Start Focus",
};

const QUIET: Partial<Record<TimerKind, string>> = {
  breakOffer: "End session",
  breakEnded: "End session",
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
  const { ready, failed, unsaved, shown, stage, label, labelOut, announcement } = snapshot;
  const quiet = QUIET[label];

  return (
    // Any first tap unlocks audio, so the chime can play even after a reload mid-Break.
    <main className="flex flex-1 flex-col" onPointerDown={() => controller.unlockAudio()}>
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
        {ready && <Stage state={shown} />}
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
            onClick={() => controller.press("primary")}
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
          className={`timer-quiet block h-[46px] w-full text-center text-base font-medium text-muted ${ready && quiet ? "" : "invisible"}`}
          data-out={labelOut || undefined}
          onClick={() => controller.press("quiet")}
        >
          {quiet}
        </button>
      </div>
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </main>
  );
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

function Stage({ state }: { state: TimerState }) {
  switch (state.kind) {
    case "start":
      return null;
    case "focus":
      return (
        <div className="flex flex-1 flex-col items-center justify-center gap-2.5 text-center">
          <LiveNumber text={timerText(state.elapsedMs)} />
          <p className="text-[17px] text-muted">Since {clockTime(state.focusStart)}</p>
        </div>
      );
    case "breakOffer": {
      const breakText = durationText(state.breakMs);
      return (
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
