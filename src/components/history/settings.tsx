// Settings, behind the gear in History's header (DESIGN.md, Settings). Every
// option is here, so none crowds the timer.
import { useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import { alertsSupported, installedApp, pausedLine, sendTestAlert, type TestResult, TURN_ON_FAILED, turnOffAlerts, turnOnAlerts } from "@/lib/alerts/client";
import { ALERTS_CHANGED, type AlertsDevice, type DeviceStore, readDevice } from "@/lib/alerts/device";
import { accountOf, accountsConfigured } from "@/lib/account/client";
import {
  BREAK_RATIOS,
  breakLengthMs,
  type CheckInMinutes,
  type Session,
  type Settings as Options,
  type TimerState,
} from "@/lib/session/engine";
import { csvFileName, sessionsCsv } from "@/lib/session/csv";
import { tagNamer, type Tag } from "@/lib/session/tags";
import { durationText } from "@/lib/session/format";
import { isMac, setShortcutsOn, shortcutsOn } from "@/components/timer/shortcut-setting";
import type { TimerController } from "@/components/timer/timer-controller";

const CHECK_INS: readonly [CheckInMinutes, string][] = [
  [60, "1 h"],
  [90, "1 h 30"],
  [120, "2 h"],
  [180, "3 h"],
];

const group = "settings-group mt-4 rounded-2xl bg-surface px-4 first:mt-1";
const row = "flex min-h-14 w-full items-center justify-between gap-4 py-2.5 text-left";

export function Settings({
  controller,
  sessions,
  state,
  tags,
  notice,
  onTags,
  onAccount,
  onPrivacy,
}: {
  controller: TimerController;
  sessions: readonly Session[];
  state: TimerState;
  tags: readonly Tag[];
  /** Said under the Account row: what signing in added to the account. */
  notice: string | null;
  onTags: () => void;
  onAccount: () => void;
  onPrivacy: () => void;
}) {
  // Read live, so a re-read after another window's change shows here too.
  const options = controller.getSettings();
  const [, changed] = useReducer((n: number) => n + 1, 0);
  const change = (next: Partial<Options>) => {
    const current = controller.getSettings();
    if (Object.entries(next).every(([key, value]) => current[key as keyof Options] === value)) return;
    controller.setSettings(next);
    changed();
  };
  // A mark the running Focus has passed would make it a Forgotten Focus at
  // once, though it is still being worked: it waits for the next Focus.
  const passed = (minutes: CheckInMinutes) =>
    state.kind === "focus" && state.checkIn !== "answered" && state.focusStart + minutes * 60_000 <= controller.time();
  const example = durationText(breakLengthMs(45 * 60_000, options.breakRatio));
  const open = useDeviceStore(controller);
  const device = useDevice(open);
  const email = accountOf(device);

  return (
    <>
      <div className={group}>
        {/* A build without Supabase's and Turnstile's keys (a preview) can't sign in. */}
        <button type="button" className={`settings-row ${row}`} disabled={!accountsConfigured()} onClick={onAccount}>
          <span className="text-base">Account</span>
          {/* Read first, so a signed-in device never flashes "Sign in". */}
          <span className="flex min-w-0 items-center gap-1 text-base text-muted">
            {device && <span className="truncate">{email ?? "Sign in"}</span>}
            {accountsConfigured() && <RowChevron />}
          </span>
        </button>
        <p role="status" className="-mt-1 pb-3 text-[14.5px] text-muted empty:hidden">
          {notice}
        </p>
      </div>

      <div className={group}>
        <Choices legend="Break ratio" value={`${example} after 45 min`}>
          {BREAK_RATIOS.map((ratio) => (
            <Choice key={ratio} name="settings-ratio" checked={ratio === options.breakRatio} onChoose={() => change({ breakRatio: ratio })}>
              1/{ratio}
            </Choice>
          ))}
        </Choices>
        <Choices legend="Check-in">
          {CHECK_INS.map(([minutes, label]) => (
            <Choice
              key={minutes}
              name="settings-check-in"
              checked={minutes === options.checkInMinutes}
              disabled={passed(minutes)}
              onChoose={() => {
                if (!passed(minutes)) change({ checkInMinutes: minutes });
              }}
            >
              {label}
            </Choice>
          ))}
        </Choices>
        <Switch label="Chime" detail="When a Break ends" checked={options.chime} onChange={(chime) => change({ chime })} />
        {isMac() && <ShortcutsRow />}
      </div>

      <AlertsGroup open={open} device={device} />

      <div className={group}>
        <button type="button" className={row} onClick={onTags}>
          <span className="text-base">Tags</span>
          <RowChevron />
        </button>
      </div>

      <div className={group}>
        <button type="button" className={row} onClick={() => void exportCsv(sessions, tags, controller.time())}>
          <span className="text-base">Export CSV</span>
        </button>
        <button type="button" className={row} onClick={onPrivacy}>
          <span className="text-base">Privacy</span>
          <RowChevron />
        </button>
      </div>
    </>
  );
}

/**
 * Every Session as a CSV file: shared on an iPhone (Save to Files), downloaded
 * on a Mac. False when the person closed the share sheet without saving it.
 */
export async function exportCsv(sessions: readonly Session[], tags: readonly Tag[], now: number): Promise<boolean> {
  const file = new File([sessionsCsv(sessions, now, tagNamer(tags))], csvFileName(now), { type: "text/csv" });
  // An installed iPhone app can't save a download; the share sheet can.
  if (!isMac() && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return false;
    }
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

function Choices({ legend, value, children }: { legend: string; value?: string; children: ReactNode }) {
  return (
    <fieldset className="py-3">
      <legend className="float-left text-base">{legend}</legend>
      {value && <span className="float-right pt-px text-[14.5px] text-muted">{value}</span>}
      <div className="clear-both flex gap-2 pt-2.5">{children}</div>
    </fieldset>
  );
}

function Choice({
  name,
  checked,
  disabled = false,
  onChoose,
  children,
}: {
  name: string;
  checked: boolean;
  disabled?: boolean;
  onChoose: () => void;
  children: ReactNode;
}) {
  return (
    <label className="settings-choice relative flex h-11 flex-1 cursor-pointer items-center justify-center rounded-xl text-[15px] font-medium has-[:disabled]:cursor-default has-[:disabled]:opacity-55">
      <input type="radio" name={name} className="sr-only" checked={checked} disabled={disabled} onChange={onChoose} />
      {children}
    </label>
  );
}

function Switch({
  label,
  detail,
  checked,
  disabled = false,
  onChange,
}: {
  label: string;
  detail: string;
  checked: boolean;
  disabled?: boolean;
  onChange?: (on: boolean) => void;
}) {
  return (
    <label className={`${row} ${disabled ? "opacity-55" : ""}`}>
      <span className="flex flex-col">
        <span className="text-base">{label}</span>
        <span className="text-sm text-muted">{detail}</span>
      </span>
      <input
        type="checkbox"
        role="switch"
        className="settings-switch"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange?.(event.target.checked)}
      />
    </label>
  );
}

const TESTED: Record<Exclude<TestResult, object>, string> = {
  sent: "A test alert arrives in about 10 seconds.",
  minute: "One test alert a minute. Try again shortly.",
  day: "That’s 10 test alerts in 24 hours. Try again later.",
  broken: "Alerts stopped working. Turn them off and on again.",
  failed: "Couldn’t send a test alert. Try again.",
};

const tested = (result: TestResult) => (typeof result === "object" ? `${pausedLine(result.paused)}.` : TESTED[result]);

/** Each read and write opens the store afresh: iOS closes a suspended app's database. */
export function useDeviceStore(controller: TimerController): DeviceStore | null {
  const store = controller.store;
  return useMemo<DeviceStore | null>(() => (store.database ? () => store.database!() : null), [store]);
}

/** What this device keeps about Alerts and the account, read again whenever either changes; null until read. */
export function useDevice(open: DeviceStore | null): AlertsDevice | null {
  const [device, setDevice] = useState<AlertsDevice | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    const read = () =>
      readDevice(open).then(
        (next) => live && setDevice(next),
        (error: unknown) => console.error("Couldn't read this device's settings", error),
      );
    void read();
    window.addEventListener(ALERTS_CHANGED, read);
    return () => {
      live = false;
      window.removeEventListener(ALERTS_CHANGED, read);
    };
  }, [open]);
  return device;
}

/** Alerts on or off for this device, and a test Alert (DESIGN.md, Settings). */
function AlertsGroup({ open, device }: { open: DeviceStore | null; device: AlertsDevice | null }) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  // Where Turnstile shows a challenge, if Cloudflare asks for a tap: inside
  // History, since a modal sheet leaves the rest of the page inert.
  const challenge = useRef<HTMLDivElement>(null);

  const installed = installedApp();
  const usable = !!open && !!device && installed && alertsSupported();
  const on = !!device?.on;
  const run = async (work: (open: DeviceStore) => Promise<string>) => {
    if (!open || busy) return;
    setBusy(true);
    setStatus("");
    try {
      setStatus(await work(open));
    } catch (error) {
      console.error("Couldn't change Alerts", error);
      setStatus("Couldn’t change alerts. Try again.");
    } finally {
      setBusy(false);
    }
  };
  const toggle = (next: boolean) =>
    run(async (open) => {
      if (!next) {
        await turnOffAlerts(open);
        return "";
      }
      const result = await turnOnAlerts(open, challenge.current ?? undefined);
      if (result === "denied") {
        return isMac()
          ? "Notifications are off for Flowtime. Allow them in System Settings → Notifications → Flowtime, then try again."
          : "Notifications are off for Flowtime. Allow them in Settings → Notifications → Flowtime, then try again.";
      }
      return result === "failed" ? TURN_ON_FAILED : "";
    });

  return (
    <div className={group}>
      <Switch
        label="Alerts"
        detail={!installed ? "Only in the installed app" : usable || !device ? "Break end and Check-in" : "Not available here"}
        checked={on}
        disabled={!usable}
        onChange={(next) => void toggle(next)}
      />
      <button
        type="button"
        className={`settings-row ${row}`}
        disabled={!usable || !on}
        aria-disabled={busy || undefined}
        onClick={() => void run(async (open) => tested(await sendTestAlert(open)))}
      >
        <span className="text-base">Send test alert</span>
      </button>
      <p role="status" className="pb-3 text-[14.5px] text-muted empty:hidden">
        {status}
      </p>
      {/* Empty until Cloudflare asks for a tap: no hairline for nothing. */}
      <div ref={challenge} className="empty:hidden" />
    </div>
  );
}

/** Single-key shortcuts on or off, on this Mac (WCAG 2.2, 2.1.4). */
function ShortcutsRow() {
  const [on, setOn] = useState(shortcutsOn);
  return (
    <Switch
      label="Single-key shortcuts"
      detail="Space, H and ?"
      checked={on}
      onChange={(next) => {
        if (setShortcutsOn(next)) setOn(next);
      }}
    />
  );
}

function RowChevron() {
  return (
    <svg aria-hidden="true" className="text-muted" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}
