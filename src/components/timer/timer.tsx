"use client";

import { type CSSProperties, lazy, Suspense, useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import { dayLight, paintStatusBar, subscribeMinutes } from "@/lib/day-light";
import { setNote } from "@/lib/session/engine";
import { openLocalStore } from "@/lib/store/local-store";
import type { Shortcut } from "./mac-sheets";
import { isMac } from "./shortcut-setting";
import { PRIMARY, QUIET } from "./labels";
import type { AlertLine } from "./stage";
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
  // Whether an Alert can reach this device: the running Focus's and Break's
  // line warns until one can.
  const [alerts, setAlerts] = useState<AlertLine>({ working: null, denied: false });
  // The steps for turning notifications on, after a denial.
  const [alertHelp, setAlertHelp] = useState(false);
  // Where the start screen and Break ended show the Alerts' notices.
  const [alertSlot, setAlertSlot] = useState<HTMLDivElement | null>(null);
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
  // History sync, signed in, from when the sheets have loaded.
  useEffect(() => sheets?.keepInSync(controller), [sheets, controller]);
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
  // The status bar follows the day light; the Mac's title bar keeps bg, as its ground does.
  useEffect(() => {
    if (!from || isMac()) return;
    const paint = () => {
      const main = document.querySelector<HTMLElement>(".timer-screen[data-from]");
      if (main) paintStatusBar(main, +mix);
    };
    paint();
    const dark = matchMedia("(prefers-color-scheme: dark)");
    dark.addEventListener("change", paint);
    return () => dark.removeEventListener("change", paint);
  }, [from, to, mix]);
  // The Check-in, or the Correction of a Forgotten Focus: over the running timer until answered.
  const checkIn = state.kind === "focus" ? state.checkIn : null;
  const LockedSheet =
    checkIn === "due" ? sheets?.CheckInSheet : checkIn === "forgotten" ? sheets?.CorrectionSheet : null;
  // The sheet belongs to the start screen: leaving it (another window started
  // a Focus) closes the sheet rather than leaving it to reappear later.
  if (sheetOpen && ready && state.kind !== "start") setSheetOpen(false);

  const glance = ready && sheets ? sheets.glanceOf(shown, alerts) : {};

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
          {ready && sheets && <sheets.Phase state={shown} />}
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
        {ready && sheets && (
          <sheets.Stage
            state={shown}
            alerts={alerts}
            onAlertHelp={() => {
              controller.holdTaps();
              setAlertHelp(true);
            }}
            alertSlot={setAlertSlot}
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
          <p role="timer" className={`glance-only glance-fade glance-number font-timer ${glance.size}`} data-stage={stage}>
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
      {ready && sheets && <sheets.ConflictSheet controller={controller} />}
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
          phase={state.kind}
          checkInMinutes={controller.getSettings().checkInMinutes}
          onOffer={setOffering}
          onClose={() => controller.holdTaps()}
          onAlerts={setAlerts}
          slot={alertSlot}
          help={alertHelp}
          onHelp={(open) => {
            controller.holdTaps();
            setAlertHelp(open);
          }}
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

