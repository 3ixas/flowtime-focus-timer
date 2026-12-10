"use client";

import { type CSSProperties, lazy, Suspense, useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import { dayLight, subscribeMinutes } from "@/lib/day-light";
import type { TimerState } from "@/lib/session/engine";
import { INTENTION_MAX, setNote } from "@/lib/session/engine";
import { clockTime, countdownText, durationText, timerText } from "@/lib/session/format";
import { openLocalStore } from "@/lib/store/local-store";
import type { Shortcut } from "./mac-sheets";
import { isMac } from "./shortcut-setting";
import { PRIMARY, QUIET } from "./labels";
import { type Chime, TimerController } from "./timer-controller";

// Loaded on first open: the timer route's first load stays within its budget.
const HistorySheet = lazy(() => import("@/components/history/history-sheet"));

/** The timer screen: one stage, one action slot, one quiet slot. */
export function Timer() {
  // The chime comes with the sheets, which load before the timer takes a tap.
  const [{ controller, audio }] = useState(() => {
    const audio: { chime?: Chime } = {};
    const chime = { unlock: () => audio.chime?.unlock(), play: () => audio.chime?.play() };
    return { audio, controller: new TimerController({ store: openLocalStore(), chime }) };
  });
  useEffect(() => controller.start(), [controller]);
  // The sheets load beside the saved Sessions, and the timer is ready only
  // once both have: a due Check-in always has its sheet, and nothing behind
  // it can be tapped first. A failed load tries again, as a failed read does.
  const [sheets, setSheets] = useState<typeof import("./sheets") | null>(null);
  const [sheetsFailed, setSheetsFailed] = useState(false);
  // The login-item step, offered on the start screen of the Mac's first open.
  const [loginItem, setLoginItem] = useState(false);
  // The first-run Alerts offer is due, or not yet known (null): the
  // login-item step waits for it.
  const [offering, setOffering] = useState<boolean | null>(null);
  // Alerts are on for this device: the running Focus's line no longer warns.
  const [alertsOn, setAlertsOn] = useState(false);
  useEffect(() => {
    let retry: ReturnType<typeof setTimeout> | undefined;
    const load = () =>
      import("./sheets").then((loaded) => {
        audio.chime ??= loaded.createChime();
        setSheets(loaded);
        setLoginItem(loaded.offerLoginItem());
      }, () => {
        setSheetsFailed(true);
        retry = setTimeout(load, 2000);
      });
    load();
    return () => clearTimeout(retry);
  }, [audio]);
  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );
  const { failed, unsaved, state, shown, stage, label, quiet, labelOut, announcement, sessions } = snapshot;
  const ready = snapshot.ready && sheets !== null;
  const [historyOpen, setHistoryOpen] = useState(false);
  const quietText = quiet ? QUIET[quiet] : undefined;
  const [intention, setIntention] = useState("");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  // The Float window, while open: the timer renders into it, in the glance layout.
  const [float, setFloat] = useState<Window | null>(null);
  useEffect(() => {
    controller.setFloat(float);
    return () => controller.setFloat(null);
  }, [controller, float]);
  const screen = useFollowVisualViewport(!float);
  // Day light: none before hydration, so the first paint is the flat ground.
  const [from, to, mix] =
    useSyncExternalStore(subscribeMinutes, () => dayLight(new Date()), () => null)?.split(" ") ?? [];
  // The Check-in, or the Correction of a Forgotten Focus: over the running timer until answered.
  const checkIn = state.kind === "focus" ? state.checkIn : null;
  const LockedSheet =
    checkIn === "due" ? sheets?.CheckInSheet : checkIn === "forgotten" ? sheets?.CorrectionSheet : null;
  // The sheet belongs to the start screen: leaving it (another window started
  // a Focus) closes the sheet rather than leaving it to reappear later.
  if (sheetOpen && ready && state.kind !== "start") setSheetOpen(false);

  const glance = ready ? glanceOf(shown) : {};

  const pressPrimary = () => {
    const started = controller.press("primary", label === "start" ? { intention } : {});
    if (started && label === "start") setIntention("");
  };
  const openHistory = () => {
    controller.holdTaps();
    setHistoryOpen(true);
  };
  const openShortcuts = (open: boolean) => {
    controller.holdTaps();
    setShortcutsOpen(open);
  };

  // Single-key shortcuts (DESIGN.md, Mac), in the window showing the timer:
  // the Float window while it is open, so a sheet there holds its keys.
  const onKey = useEffectEvent((key: Shortcut) => {
    if (!ready) return;
    if (key === "primary") pressPrimary();
    else if (key === "history") openHistory();
    else openShortcuts(true);
  });
  useEffect(
    () => sheets?.listenForShortcuts(float ?? window, (key) => onKey(key)),
    [sheets, float],
  );

  // A menu command (the manifest's shortcuts) runs once the timer is ready.
  useEffect(() => {
    const command = ready && sheets?.takeCommand();
    if (command) controller.command(command);
  }, [ready, sheets, controller]);

  const timer = (
    // Any first tap unlocks audio, so the chime can play even after a reload mid-Break.
    <main
      ref={screen}
      className="timer-screen flex flex-col"
      data-from={from}
      data-to={to}
      data-mac={from && isMac() ? "" : undefined}
      style={mix ? ({ "--t": +mix / 100, "--mix": `${mix}%` } as CSSProperties) : undefined}
      onPointerDown={() => controller.unlockAudio()}
    >
      <h1 className="sr-only">Flowtime</h1>
      <div className="timer-top flex h-11 items-center pr-3.5 pl-6">
        <div className="timer-stage timer-phase" data-stage={stage}>
          {ready && <Phase state={shown} />}
          {shown.kind === "breakOffer" && shown.undoable && (
            <button type="button" className="glance-only -my-2 py-2 text-sm font-semibold" onClick={() => controller.undo()}>
              Undo
            </button>
          )}
        </div>
        <p role="status" className="timer-status ml-auto text-[15px] text-muted">
          {unsaved ? "Couldn’t save. Trying again." : ""}
        </p>
        <p className="glance-only glance-fade text-sm text-muted" data-stage={stage}>
          {glance.aside}
        </p>
        {ready && (
          // On the desktop, Timer and History are tabs; History opens over the timer.
          <span className="timer-tab" aria-current="page">
            Timer
          </span>
        )}
        {ready && !float && sheets && <sheets.FloatButton onOpen={setFloat} />}
        {ready && (
          <button
            type="button"
            className="timer-history ml-1 flex h-11 items-center gap-1.5 rounded-[14px] px-2.5 text-[15px] font-medium"
            aria-haspopup="dialog"
            onClick={openHistory}
          >
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
              <path d="M3 3v5h5" />
              <path d="M12 7v5l3 2" />
            </svg>
            History
          </button>
        )}
      </div>
      <p className="glance-only glance-fade glance-line" data-stage={stage}>
        {glance.line}
      </p>
      <div className="timer-stage timer-main flex min-h-0 flex-1 flex-col px-6" data-stage={stage}>
        {ready && (
          <Stage
            state={shown}
            alertsOn={alertsOn}
            intention={intention}
            onIntention={setIntention}
            onStart={pressPrimary}
            onBreakLength={() => {
              controller.holdTaps();
              setSheetOpen(true);
            }}
            onEditIntention={(text) => controller.setIntention(text)}
            onNote={(id, text) => controller.editSession((all, now) => setNote(all, id, text, now))}
            onUndo={() => controller.undo()}
          />
        )}
        {!ready && (failed || sheetsFailed) && (
          <p role="alert" className="m-auto text-center text-[17px] text-muted">
            {failed ? "Couldn’t open your saved Sessions." : "Couldn’t load the timer."} Trying again.
          </p>
        )}
      </div>
      <div className="timer-dock px-6">
        {glance.number && (
          <p role="timer" className={`glance-only glance-fade glance-number font-timer ${GLANCE_SIZES[glance.number.length] ?? "glance-longest"}`} data-stage={stage}>
            {glance.number}
          </p>
        )}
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
      {historyOpen && (
        <Suspense fallback={null}>
          <HistorySheet
            controller={controller}
            sessions={sessions}
            state={state}
            onClose={() => {
              controller.holdTaps();
              setHistoryOpen(false);
            }}
          />
        </Suspense>
      )}
      {sheetOpen && ready && state.kind === "start" && sheets && (
        <sheets.BreakLengthSheet
          ratio={state.breakRatio}
          onChoose={(ratio) => controller.setSettings({ breakRatio: ratio })}
          onClose={() => {
            controller.holdTaps();
            setSheetOpen(false);
          }}
        />
      )}
      {shortcutsOpen && sheets && <sheets.ShortcutsSheet onClose={() => openShortcuts(false)} />}
      {ready && sheets && (
        <sheets.Alerts
          store={controller.store}
          sessions={sessions}
          flushed={controller.flushed}
          onStart={state.kind === "start"}
          checkInMinutes={controller.getSettings().checkInMinutes}
          onOffer={setOffering}
          onClose={() => controller.holdTaps()}
          onAlertsOn={setAlertsOn}
        />
      )}
      {loginItem && ready && state.kind === "start" && offering === false && !sheetOpen && !historyOpen && !shortcutsOpen && sheets && (
        <sheets.LoginItemSheet
          onClose={() => {
            controller.holdTaps();
            setLoginItem(false);
          }}
        />
      )}
    </main>
  );

  return float && sheets ? (
    <sheets.Floating float={float} onClosed={setFloat}>
      {timer}
    </sheets.Floating>
  ) : (
    timer
  );
}

/**
 * Sizes the screen to the visual viewport, so with the keyboard open Start
 * Focus sits just above it. Left alone while zoomed, so zoom still enlarges.
 */
function useFollowVisualViewport(active: boolean) {
  const screen = useRef<HTMLElement>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    const element = screen.current;
    // In the Float window the screen fills its own window.
    if (!active || !viewport || !element) return;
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
  }, [active]);
  return screen;
}

/**
 * The glance (DESIGN.md, Mac), shown when the window is at most 320 px tall:
 * an absolute time beside the phase, a line, and the live number beside the
 * primary action.
 */
function glanceOf(state: TimerState): { aside?: string; line?: string; number?: string } {
  switch (state.kind) {
    case "start":
      return { aside: todayText(state.todayMs) };
    case "focus":
      return { aside: `Since ${clockTime(state.focusStart)}`, number: timerText(state.elapsedMs) };
    case "break":
      return { aside: `Until ${clockTime(state.breakPlannedEnd)}`, number: countdownText(state.remainingMs) };
    case "breakOffer":
      return { aside: `${durationText(state.focusMs)} of Focus`, line: `Break until ${clockTime(state.breakUntil)}` };
    case "breakEnded":
      return { aside: `${durationText(state.focusMs)} of Focus`, line: `Break ended at ${clockTime(state.breakEndedAt)}` };
  }
}

/** The glance number's size by its length: m:ss and mm:ss, then h:mm:ss, hh:mm:ss, and longer. */
const GLANCE_SIZES: Record<number, string> = { 4: "", 5: "", 7: "glance-long", 8: "glance-longer" };

const todayText = (todayMs: number | null) =>
  todayMs === null ? "No Focus yet today" : `${durationText(todayMs)} of Focus today`;

function Phase({ state }: { state: TimerState }) {
  // Break ended keeps the Break's phase, in the glance only (DESIGN.md, Mac).
  const ended = state.kind === "breakEnded";
  if (state.kind !== "focus" && state.kind !== "break" && !ended) return null;
  const isFocus = state.kind === "focus";
  return (
    <p className={`flex items-center gap-2 text-[15px] font-medium ${ended ? "glance-only" : ""}`}>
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
  alertsOn: boolean;
  intention: string;
  onIntention: (text: string) => void;
  onStart: () => void;
  onBreakLength: () => void;
  onEditIntention: (text: string) => void;
  onNote: (id: string, text: string) => void;
  onUndo: () => void;
}

function Stage({ state, alertsOn, intention, onIntention, onStart, onBreakLength, onEditIntention, onNote, onUndo }: StageProps) {
  switch (state.kind) {
    case "start":
      return (
        <>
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
          {/* Without Alerts, no Check-in reaches this device but the one on screen. */}
          <p className="text-[17px] text-muted">
            {alertsOn
              ? `Since ${clockTime(state.focusStart)}`
              : `No alert on this device · Check-in at ${clockTime(state.checkInAt)}`}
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
          <NoteField key={state.session.id} note={state.session.note} onSave={(text) => onNote(state.session.id, text)} />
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

/**
 * "Add a note" on the Break offer: one line, saved when the field is left,
 * on Return, or when the Break offer goes (Start break while typing).
 */
function NoteField({ note, onSave }: { note: string | null; onSave: (text: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const pending = useRef<{ text: string; save: (text: string) => void } | null>(null);
  useEffect(() => {
    pending.current = draft === null ? null : { text: draft, save: onSave };
  });
  useEffect(() => () => {
    if (pending.current) pending.current.save(pending.current.text);
  }, []);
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
