// Alerts on the timer (DESIGN.md, First-run alerts and Alert health): the
// installed app's first open offers them before the first Focus, then the
// step for Focus modes; every launch checks they still reach this device, and
// the start screen says when they don't, with a one-tap repair, or when one
// didn't arrive. While they are on, the server's pending Break-end Alert and
// Check-in follow the running Session. A Safari tab on an iPhone gets the
// steps for adding Flowtime to the Home Screen, once. Loaded with the timer's sheets.
import { type ReactNode, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { alertsConfigured, alertsPaused, alertsPermission, alertsSupported, checkAlerts, createAlerts, installedApp, type MissedAlert, offerAlerts, pausedLine, safariTab, skipAlerts, TURN_ON_FAILED, turnOnAlerts } from "@/lib/alerts/client";
import { ALERTS_CHANGED, type AlertsChange, type AlertsDevice, type DeviceStore, readDevice, updateDevice } from "@/lib/alerts/device";
import { heldAlert, type PendingAlert } from "@/lib/alerts/plan";
import type { CheckInMinutes, Session, TimerState } from "@/lib/session/engine";
import { clockTime } from "@/lib/session/format";
import type { LocalStore } from "@/lib/store/local-store";
import { InfoSheet } from "./mac-sheets";
import { isMac } from "./shortcut-setting";
import type { AlertLine } from "./stage";

/** Back in the app after this long away, the launch check runs again. */
const RECHECK_MS = 5 * 60_000;

interface AlertsProps {
  store: LocalStore;
  sessions: readonly Session[];
  /** Resolves once this window's changes so far have reached the local store. */
  flushed: () => Promise<void>;
  /** The timer's state: the first-run offer and the Focus-mode step wait for the start screen. */
  phase: TimerState["kind"];
  checkInMinutes: CheckInMinutes;
  /**
   * Whether the first-run offer or the Focus-mode step is due (on screen, or
   * waiting for the start screen), so nothing else opens before it: null
   * until this device's answer has been read.
   */
  onOffer: (open: boolean | null) => void;
  /** The offer or the step closed: the button under it ignores taps for a moment. */
  onClose: () => void;
  /** Whether an Alert can reach this device, as last read: not until then. */
  onAlerts: (alerts: AlertLine) => void;
  /** Where the start screen and Break ended show the notices. */
  slot: HTMLElement | null;
  /** The steps for turning notifications on are open. */
  help: boolean;
  onHelp: (open: boolean) => void;
}

export function Alerts({
  store,
  sessions,
  flushed,
  phase,
  checkInMinutes,
  onOffer,
  onClose,
  onAlerts,
  slot,
  help,
  onHelp,
}: AlertsProps) {
  // Each read and write opens the store afresh: iOS closes a suspended app's database.
  const open = useMemo<DeviceStore | null>(() => (store.database ? () => store.database!() : null), [store]);
  // null until this device's answer has been read.
  const [offer, setOffer] = useState<boolean | null>(null);
  const [device, setDevice] = useState<AlertsDevice | null>(null);
  const [denied, setDenied] = useState(false);
  const [alerts, setAlerts] = useState<ReturnType<typeof createAlerts> | null>(null);
  const [homeScreen, setHomeScreen] = useState(offerHomeScreen);
  const reportAlerts = useEffectEvent(onAlerts);
  const checked = useRef(0);

  /** Reads this device's Alerts again: another window, Settings or the launch check changed them. */
  const reread = useEffectEvent(async (resync: boolean) => {
    if (!open) return;
    const next = await readDevice(open);
    // Turned on or off, signed in or out, or the pending Alerts forgotten: they
    // follow, as the identity that holds them now. Not before the first read:
    // the launch's own sync covers that.
    const moved = next.on !== device?.on || next.identity?.email !== device?.identity?.email;
    if (device && (resync || moved)) void alerts?.sync();
    setDevice(next);
    setDenied(alertsPermission() === "denied");
  });

  /** The launch check, at most once in RECHECK_MS. */
  const check = useEffectEvent(() => {
    if (!open || Date.now() - checked.current < RECHECK_MS) return;
    checked.current = Date.now();
    checkAlerts(open).catch((error: unknown) => console.error("Couldn't check Alerts", error));
  });

  useEffect(() => {
    let live = true;
    let made: ReturnType<typeof createAlerts> | null = null;
    void (async () => {
      try {
        if (!open) return setOffer(false);
        // Before the read: Alerts already on keep following the Sessions even
        // when this device's setting can't be read.
        made = createAlerts(open, flushed);
        setAlerts(made);
        const read = await readDevice(open);
        if (!live) return;
        setOffer(offerAlerts(read));
        setDevice(read);
        setDenied(alertsPermission() === "denied");
        if (read.on) check();
      } catch (error) {
        console.error("Couldn't read the Alerts setting", error);
        if (live) setOffer(false);
      }
    })();
    return () => {
      live = false;
      made?.stop();
    };
  }, [open, flushed]);

  // Settings and the launch check announce their changes; a return to the app checks again.
  useEffect(() => {
    const changed = (event: Event) =>
      void reread((event as CustomEvent<AlertsChange | null>).detail?.resync === true).catch((error: unknown) =>
        console.error("Couldn't read the Alerts setting", error),
      );
    const visible = () => {
      if (document.visibilityState === "visible") check();
    };
    window.addEventListener(ALERTS_CHANGED, changed);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.removeEventListener(ALERTS_CHANGED, changed);
      document.removeEventListener("visibilitychange", visible);
    };
  }, []);

  // The Sessions and the mark are only the cue: the Alerts go by what is
  // stored. Each look also reads this device's Alerts, which another window
  // may have changed.
  useEffect(() => {
    if (!alerts || !open) return;
    let live = true;
    void alerts
      .sync()
      .then(() => readDevice(open))
      .then((read) => {
        if (live) setDevice(read);
      })
      .catch((error: unknown) => console.error("Couldn't read the Alerts setting", error));
    return () => {
      live = false;
    };
  }, [alerts, open, sessions, checkInMinutes]);

  // Unknown until this device's setting is read (or can't be): no "No alert"
  // flash on every launch meanwhile.
  const reachable = offer === null ? null : !!device?.on && !device.broken;
  // On and reachable, the running Session's own Alert may still not be
  // scheduled (started offline, refused, failing): the line says so too.
  // Named by its Session and time, so the line never pairs one Alert's answer
  // with another's time while the report catches up.
  const unheld = useUnheld(reachable ? device : null, sessions, checkInMinutes);
  const unheldSession = unheld?.sessionId ?? null;
  const unheldAt = unheld ? Date.parse(unheld.at) : null;
  useEffect(
    () =>
      reportAlerts({
        working: reachable,
        denied,
        unheld: unheldSession !== null && unheldAt !== null ? { sessionId: unheldSession, at: unheldAt } : null,
      }),
    [reachable, denied, unheldSession, unheldAt],
  );

  // The newest Alert that didn't reach this device, kept on the device until
  // said: on the start screen or Break ended, where it stays until the next
  // Focus starts. A launch into a running Focus keeps it for those screens.
  const [said, setSaid] = useState<MissedAlert | null>(null);
  const [lastPhase, setLastPhase] = useState(phase);
  if (phase !== lastPhase) {
    setLastPhase(phase);
    if (phase === "focus" && (lastPhase === "start" || lastPhase === "breakEnded")) setSaid(null);
  }
  const stored = device?.missed ?? null;
  // On screen, not just in the page: the Mac glance hides the notices until
  // the window is larger, and a notice nobody saw isn't said.
  const slotShown = useSyncExternalStore(
    useCallback(
      (changed: () => void) => {
        const view = slot?.ownerDocument.defaultView;
        view?.addEventListener("resize", changed);
        return () => view?.removeEventListener("resize", changed);
      },
      [slot],
    ),
    () => !!slot && slot.getClientRects().length > 0,
    () => false,
  );
  const saying = !!(slotShown && (phase === "start" || phase === "breakEnded") && open && device);
  if (saying && stored && !sameAlert(stored, said)) setSaid(stored);
  useEffect(() => {
    if (!said || !open) return;
    // Said: off the device, but only that one; a newer failure the launch
    // check just stored waits its turn.
    updateDevice(open, (now) => (sameAlert(now.missed, said) ? { missed: null } : {})).then(setDevice, (error: unknown) =>
      console.error("Couldn't mark the missed Alert said", error),
    );
  }, [said, open]);
  const missed = said;

  const onStart = phase === "start";
  // Turned on, here or in Settings: the Focus-mode step follows, once.
  const focusStep = !!device && !!reachable && !device.focusStep;
  // Reported whatever the screen: while the offer waits for the start screen,
  // the login-item step waits behind it.
  const pendingOffer = offer === null ? null : (offer && open !== null) || focusStep;
  const reportOffer = useEffectEvent(onOffer);
  useEffect(() => reportOffer(pendingOffer), [pendingOffer]);

  const notices = slot && (onStart || phase === "breakEnded") && open && device && (
    <Notices open={open} device={device} missed={missed} onHelp={() => onHelp(true)} />
  );
  return (
    <>
      {notices && createPortal(notices, slot)}
      {offer && onStart && open && (
        <FirstRunAlerts
          open={open}
          checkInMinutes={checkInMinutes}
          onDone={() => {
            setOffer(false);
            onClose();
          }}
        />
      )}
      {!offer && focusStep && onStart && open && (
        <FocusModeStep
          onDone={() => {
            onClose();
            void updateDevice(open, () => ({ focusStep: true })).then(setDevice, (error: unknown) =>
              console.error("Couldn't save the step", error),
            );
          }}
        />
      )}
      {help && <TurnOnNotifications onClose={() => onHelp(false)} />}
      {homeScreen && onStart && <AddToHomeScreen onClose={() => setHomeScreen(false)} />}
    </>
  );
}

/**
 * How long the running Session's Alert may wait for the server's answer
 * before the line says none is coming. A schedule on a normal connection
 * answers well within it, so the line doesn't flicker while it is asked.
 */
export const UNHELD_MS = 5_000;

/**
 * The running Session's Alert (its Break-end Alert, or its Check-in) if it
 * has gone UNHELD_MS without the server confirming it holds it. Looked at
 * again when that time is up and when the Alert's own time comes, after which
 * the answer stands for the rest of that Focus. A schedule that succeeds
 * later (back online, a retry) is read from the device, and the line returns.
 */
function useUnheld(device: AlertsDevice | null, sessions: readonly Session[], checkInMinutes: number): PendingAlert | null {
  // The answer, with the Alert it is about: a new Alert (a new Session, a new
  // mark) never shows the last one's answer, even for one render.
  const [unheld, setUnheld] = useState<{ key: string; value: boolean } | null>(null);
  // When this window first wanted the current Alert: a new Alert is given its
  // own time to be confirmed.
  const since = useRef<{ key: string; at: number } | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = () => {
      const now = Date.now();
      const alert = device && heldAlert(sessions, checkInMinutes, device, now);
      if (!alert) {
        // Its time has come, with the Focus still running (a Check-in passed
        // unanswered): the line stays as it was, so a Check-in never
        // scheduled still says none came, unless the server's confirmation
        // arrived after all.
        const passed = device && heldAlert(sessions, checkInMinutes, device, -Infinity);
        if (passed && since.current?.key === keyOf(passed.wanted)) {
          if (passed.held) setUnheld({ key: since.current.key, value: false });
          return;
        }
        since.current = null;
        return setUnheld(null);
      }
      const key = keyOf(alert.wanted);
      if (since.current?.key !== key) since.current = { key, at: now };
      const due = since.current.at + UNHELD_MS;
      setUnheld({ key, value: !alert.held && now >= due });
      const next = Math.min(!alert.held && now < due ? due : Infinity, Date.parse(alert.wanted.at));
      timer = setTimeout(look, next - now);
    };
    look();
    return () => clearTimeout(timer);
  }, [device, sessions, checkInMinutes]);
  // The Alert the running Session wants, whatever the time: no clock in render.
  const current = device && heldAlert(sessions, checkInMinutes, device, -Infinity);
  return unheld?.value && current && unheld.key === keyOf(current.wanted) ? current.wanted : null;
}

const keyOf = ({ sessionId, at }: PendingAlert) => `${sessionId} ${at}`;

const NOTICE = "alert-notice mt-1.5 flex flex-wrap items-center justify-center gap-x-1.5 rounded-[14px] px-3.5 py-3 text-center text-[14.5px] text-muted";

const MISSED: Record<MissedAlert["kind"], string> = {
  breakEnd: "Break alert",
  checkIn: "Check-in alert",
  test: "test alert",
};

const sameAlert = (a: MissedAlert | null, b: MissedAlert | null) => !!a && !!b && a.at === b.at && a.kind === b.kind;

/**
 * The start screen's notices (DESIGN.md, Start screen): "Alerts off · Turn on"
 * after the offer was skipped, "Alerts stopped working · Turn back on" when
 * the launch check found them broken, each fixed with one tap; and an Alert
 * that didn't arrive.
 */
function Notices({
  open,
  device,
  missed,
  onHelp,
}: {
  open: DeviceStore;
  device: AlertsDevice;
  missed: MissedAlert | null;
  onHelp: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const line: [string, string] | null =
    device.on && device.broken
      ? ["Alerts stopped working", "Turn back on"]
      : !device.on && device.offered && !device.turnedOff && alertsSupported() && installedApp()
        ? ["Alerts off", "Turn on"]
        : null;
  // Past the month's ceiling: nothing to tap, the date says when they return.
  const paused = !line && device.on && alertsPaused(device) ? device.paused : null;
  const turnOn = async () => {
    if (busy) return;
    // Denied, the browser won't ask again: the steps say where to allow it.
    if (alertsPermission() === "denied") return onHelp();
    setBusy(true);
    setFailed(false);
    const result = await turnOnAlerts(open);
    setBusy(false);
    if (result === "denied") onHelp();
    setFailed(result === "failed");
  };
  return (
    <>
      {line && (
        <p className={NOTICE}>
          {line[0]} ·{" "}
          <button
            type="button"
            className="-my-2 py-2 font-semibold text-ink"
            aria-disabled={busy || undefined}
            onClick={turnOn}
          >
            {line[1]}
          </button>
        </p>
      )}
      {paused && <p className={NOTICE}>{pausedLine(paused)}</p>}
      <p role="status" className="text-center text-[14.5px] empty:hidden">
        {failed ? TURN_ON_FAILED : ""}
      </p>
      {missed && (
        <p className={NOTICE}>
          Your {MISSED[missed.kind]} at {clockTime(Date.parse(missed.at))} couldn’t be delivered.
        </p>
      )}
    </>
  );
}

const MARK: Record<CheckInMinutes, string> = { 60: "1 hour", 90: "90 minutes", 120: "2 hours", 180: "3 hours" };

/** "Know when time is up": Turn on alerts, or Not now. On the day light, before the first Focus. */
function FirstRunAlerts({
  open,
  checkInMinutes,
  onDone,
}: {
  open: DeviceStore;
  checkInMinutes: CheckInMinutes;
  /** Answered: whether Alerts are now on. */
  onDone: (on: boolean) => void;
}) {
  const dialog = useFullScreen();
  // Where Turnstile shows a challenge, if Cloudflare asks for a tap: inside the
  // dialog, since a modal dialog leaves the rest of the page inert.
  const challenge = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const turnOn = async () => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    const result = await turnOnAlerts(open, challenge.current ?? undefined);
    setBusy(false);
    // Denied: the browser won't ask again; the start screen carries on without Alerts.
    if (result === "failed") setFailed(true);
    else onDone(result === "on");
  };
  const notNow = async () => {
    if (busy) return;
    await skipAlerts(open).catch((error: unknown) => console.error("Couldn't save the choice", error));
    onDone(false);
  };

  return (
    <dialog
      ref={dialog}
      className="first-run"
      aria-labelledby="first-run-title"
      aria-describedby="first-run-text"
      // Escape answers nothing: the two buttons are the answers.
      onCancel={(event) => event.preventDefault()}
    >
      <div className="first-run-content flex flex-1 flex-col justify-end px-6 pb-10">
        <Bell />
        <h2 id="first-run-title" tabIndex={-1} className="text-[30px] outline-none leading-[1.15] font-semibold tracking-[-0.02em]">
          Know when time is up
        </h2>
        <p id="first-run-text" className="mt-3 max-w-[300px] text-[17px] text-muted">
          Flowtime sends two alerts: when a Break ends, and a Check-in if Focus runs past {MARK[checkInMinutes]}.
          Nothing else.
        </p>
        <p role="status" className="mt-3 min-h-6 text-[15px]">
          {failed ? TURN_ON_FAILED : ""}
        </p>
        <div ref={challenge} className="first-run-challenge" />
      </div>
      <div className="first-run-content first-run-dock px-6">
        <button
          type="button"
          className="flex h-14 w-full items-center justify-center rounded-button bg-ink text-[17px] font-semibold text-on-ink"
          aria-disabled={busy || undefined}
          onClick={turnOn}
        >
          Turn on alerts
        </button>
        <button type="button" className="block h-[46px] w-full text-center text-base font-medium text-muted" onClick={notNow}>
          Not now
        </button>
      </div>
    </dialog>
  );
}

/** A full screen on the day light, over everything until it is answered: shown at once, its title focused. */
function useFullScreen() {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (dialog.current?.open) return;
    dialog.current?.showModal();
    // The title takes focus, as on the sheets: the screen is read from its top.
    dialog.current?.querySelector("h2")?.focus();
  }, []);
  return dialog;
}

/** The alert screens' bell (DESIGN.md, Icons). */
function Bell() {
  return (
    <div className="first-run-bell mb-[22px] flex size-14 items-center justify-center rounded-[18px] bg-focus-tint text-focus-ink">
      <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
        <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
      </svg>
    </div>
  );
}

const STEPS = "mt-4 flex list-decimal flex-col gap-1.5 pl-5 text-[17px]";

/**
 * "Allow Flowtime in your Focus modes", once Alerts are on (DESIGN.md,
 * Alert health): a Focus mode that doesn't allow Flowtime holds its Alerts.
 * Done sits where Turn on alerts did.
 */
function FocusModeStep({ onDone }: { onDone: () => void }) {
  const dialog = useFullScreen();
  const mac = isMac();
  return (
    <dialog
      ref={dialog}
      className="first-run"
      aria-labelledby="focus-step-title"
      aria-describedby="focus-step-text"
      onCancel={(event) => event.preventDefault()}
    >
      <div className="first-run-content flex flex-1 flex-col justify-end px-6 pb-10">
        <Bell />
        <h2 id="focus-step-title" tabIndex={-1} className="text-[30px] leading-[1.15] font-semibold tracking-[-0.02em] outline-none">
          Allow Flowtime in your Focus modes
        </h2>
        <p id="focus-step-text" className="mt-3 max-w-[320px] text-[17px] text-muted">
          A Focus mode holds back alerts from apps it doesn’t allow.
        </p>
        <ol className={STEPS}>
          <li>Open {mac ? "System Settings" : "Settings"}, then Focus.</li>
          <li>Choose a Focus, then {mac ? "Allowed Notifications" : "Apps"}.</li>
          <li>Add Flowtime. Do the same for each Focus you use.</li>
        </ol>
      </div>
      <div className="first-run-content first-run-dock px-6">
        <button
          type="button"
          className="flex h-14 w-full items-center justify-center rounded-button bg-ink text-[17px] font-semibold text-on-ink"
          onClick={onDone}
        >
          Done
        </button>
        {/* The quiet slot's space, so Done sits where Turn on alerts was. */}
        <div aria-hidden="true" className="h-[46px]" />
      </div>
    </dialog>
  );
}

/** After a denial (DESIGN.md, Permission denied): where to allow notifications again. */
function TurnOnNotifications({ onClose }: { onClose: () => void }) {
  const mac = isMac();
  return (
    <InfoSheet id="alert-help-title" title="Turn on notifications" onClose={onClose}>
      <ol className="my-5 flex list-decimal flex-col gap-2 pl-5 text-base">
        <li>Open {mac ? "System Settings" : "Settings"}, then Notifications.</li>
        <li>Choose Flowtime.</li>
        <li>Turn on {mac ? "Allow notifications" : "Allow Notifications"}.</li>
        <li>Come back to Flowtime and turn alerts on.</li>
      </ol>
    </InfoSheet>
  );
}

const HOME_SCREEN_OFFERED = "flowtime.homeScreenOffered";

/** A Safari tab on an iPhone, in a build with Alerts, until the steps have been shown once. */
function offerHomeScreen(): boolean {
  if (!safariTab() || !alertsConfigured()) return false;
  try {
    return localStorage.getItem(HOME_SCREEN_OFFERED) === null;
  } catch {
    // Without storage they would be offered on every visit.
    return false;
  }
}

/**
 * The Safari tab's first visit (DESIGN.md, Alert health): how to add Flowtime
 * to the Home Screen, where Alerts reach it. Skipped, the timer works here.
 */
function AddToHomeScreen({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    try {
      localStorage.setItem(HOME_SCREEN_OFFERED, "1");
    } catch {
      // Not offered again this visit anyway.
    }
  }, []);
  return (
    <InfoSheet id="home-screen-title" title="Add Flowtime to your Home Screen" done="Continue in Safari" onClose={onClose}>
      <p className="mt-3 text-base text-muted">Alerts reach Flowtime only when it opens from your Home Screen.</p>
      <ol className="my-5 flex list-decimal flex-col gap-2 pl-5 text-base">
        <li>
          Tap <ShareIcon /> Share in Safari.
        </li>
        <li>Choose Add to Home Screen.</li>
        <li>Open Flowtime from your Home Screen.</li>
      </ol>
    </InfoSheet>
  );
}

/** Safari's Share icon, as the step names it (Lucide share). */
function ShareIcon(): ReactNode {
  return (
    <svg aria-hidden="true" className="inline-block align-[-3px]" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
      <path d="m16 6-4-4-4 4" />
      <path d="M12 2v13" />
    </svg>
  );
}
