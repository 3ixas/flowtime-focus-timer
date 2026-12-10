// Alerts on the timer (DESIGN.md, First-run alerts): the installed app's
// first open offers them before the first Focus, and while they are on, the
// server's pending Break-end Alert and Check-in follow the running Session.
// Loaded with the timer's sheets.
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { createAlerts, offerAlerts, skipAlerts, turnOnAlerts } from "@/lib/alerts/client";
import { type DeviceStore, readDevice } from "@/lib/alerts/device";
import type { CheckInMinutes, Session } from "@/lib/session/engine";
import type { LocalStore } from "@/lib/store/local-store";

interface AlertsProps {
  store: LocalStore;
  sessions: readonly Session[];
  /** Resolves once this window's changes so far have reached the local store. */
  flushed: () => Promise<void>;
  /** The start screen shows: the first-run offer waits for it. */
  onStart: boolean;
  checkInMinutes: CheckInMinutes;
  /**
   * Whether the first-run offer is due (on screen, or waiting for the start
   * screen), so nothing else opens before it: null until this device's
   * answer has been read.
   */
  onOffer: (open: boolean | null) => void;
  /** The offer closed: the button under it ignores taps for a moment. */
  onClose: () => void;
  /** Whether Alerts are on for this device, as last read: false until then. */
  onAlertsOn: (on: boolean) => void;
}

export function Alerts({ store, sessions, flushed, onStart, checkInMinutes, onOffer, onClose, onAlertsOn }: AlertsProps) {
  // Each read and write opens the store afresh: iOS closes a suspended app's database.
  const open = useMemo<DeviceStore | null>(() => (store.database ? () => store.database!() : null), [store]);
  // null until this device's answer has been read.
  const [offer, setOffer] = useState<boolean | null>(null);
  const [alerts, setAlerts] = useState<ReturnType<typeof createAlerts> | null>(null);
  const reportOn = useEffectEvent(onAlertsOn);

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
        const device = await readDevice(open);
        if (!live) return;
        setOffer(offerAlerts(device));
        reportOn(device.on);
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

  // The Sessions and the mark are only the cue: the Alerts go by what is
  // stored. Each look also tells the timer whether Alerts are on, which
  // another window may have changed.
  useEffect(() => {
    if (!alerts || !open) return;
    let live = true;
    void alerts
      .sync()
      .then(() => readDevice(open))
      .then(({ on }) => {
        if (live) reportOn(on);
      })
      .catch((error: unknown) => console.error("Couldn't read the Alerts setting", error));
    return () => {
      live = false;
    };
  }, [alerts, open, sessions, checkInMinutes]);

  // Reported whatever the screen: while the offer waits for the start screen,
  // the login-item step waits behind it.
  const pendingOffer = offer === null ? null : offer && open !== null;
  const reportOffer = useEffectEvent(onOffer);
  useEffect(() => reportOffer(pendingOffer), [pendingOffer]);

  if (!pendingOffer || !onStart || !open) return null;
  return (
    <FirstRunAlerts
      open={open}
      checkInMinutes={checkInMinutes}
      onDone={(on) => {
        setOffer(false);
        onClose();
        onAlertsOn(on);
        void alerts?.sync();
      }}
    />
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
  const dialog = useRef<HTMLDialogElement>(null);
  // Where Turnstile shows a challenge, if Cloudflare asks for a tap: inside the
  // dialog, since a modal dialog leaves the rest of the page inert.
  const challenge = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (dialog.current?.open) return;
    dialog.current?.showModal();
    // The title takes focus, as on the sheets: the screen is read from its top.
    dialog.current?.querySelector("h2")?.focus();
  }, []);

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
        <div className="first-run-bell mb-[22px] flex size-14 items-center justify-center rounded-[18px] bg-focus-tint text-focus-ink">
          <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
            <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
          </svg>
        </div>
        <h2 id="first-run-title" tabIndex={-1} className="text-[30px] outline-none leading-[1.15] font-semibold tracking-[-0.02em]">
          Know when time is up
        </h2>
        <p id="first-run-text" className="mt-3 max-w-[300px] text-[17px] text-muted">
          Flowtime sends two alerts: when a Break ends, and a Check-in if Focus runs past {MARK[checkInMinutes]}.
          Nothing else.
        </p>
        <p role="status" className="mt-3 min-h-6 text-[15px]">
          {failed ? "Couldn’t turn on alerts. Try again." : ""}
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
