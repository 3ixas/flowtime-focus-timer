"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { NotFoundView } from "@/components/not-found-view";
import { accountToken } from "@/lib/account/client";
import {
  type AlertKind,
  type AlertLog,
  type AlertResult,
  DEFAULT_PERIOD,
  LISTED,
  type LoggedAlert,
  type Period,
  PERIODS,
} from "@/lib/alert-log";
import { openLocalStore } from "@/lib/store/local-store";

type Loaded = AlertLog | "notFound" | "failed" | null;

/** The local store, opened once for the page. */
let store: ReturnType<typeof openLocalStore> | null = null;

/** The signed-in account's Alert log, or why there is none. */
async function load(days: Period): Promise<Exclude<Loaded, null>> {
  store ??= openLocalStore();
  const local = store;
  const token = await accountToken(() => local.database!()).catch(() => null);
  if (!token) return "notFound";
  try {
    const response = await fetch(`/api/owner/alerts?days=${days}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (response.status === 404) return "notFound";
    if (!response.ok) return "failed";
    return (await response.json()) as AlertLog;
  } catch {
    return "failed";
  }
}

const PERIOD_LABEL: Record<Period, string> = { 1: "24 hours", 7: "7 days", 30: "30 days" };
const KIND_LABEL: Record<AlertKind, string> = { breakEnd: "Break end", checkIn: "Check-in", test: "Test" };
const RESULT_LABEL: Record<AlertResult, string> = {
  sent: "Sent",
  cancelled: "Cancelled",
  failed: "Failed",
  scheduled: "Scheduled",
  notSent: "Not sent",
};

const pad = (n: number) => String(n).padStart(2, "0");
const timeText = (iso: string) => {
  const date = new Date(iso);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
};
const dateText = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** "1.2 s", "3 min 4 s". */
function lateText(ms: number): string {
  const size = Math.abs(ms);
  if (size < 60_000) return `${(size / 1000).toFixed(1)} s`;
  const seconds = Math.round(size / 1000);
  return `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

/** What each push service answered a failed send: its status, "unreachable" or "refused"; "no device" when none was tried. */
function failureText(statuses: number[]): string {
  if (statuses.length === 0) return "no device";
  const named = statuses.map((status) => (status === 0 ? "unreachable" : status === -1 ? "refused" : String(status)));
  return [...new Set(named)].join(", ");
}

function resultText(alert: LoggedAlert): string {
  return alert.result === "failed" ? `${RESULT_LABEL.failed} · ${failureText(alert.statuses)}` : RESULT_LABEL[alert.result];
}

function sendText(alert: LoggedAlert): string | null {
  if (alert.sentAt === null || alert.latenessMs === null) return null;
  const late = `${lateText(alert.latenessMs)} ${alert.latenessMs < 0 ? "early" : "late"}`;
  return `${alert.result === "failed" ? "Tried" : "Sent"} ${timeText(alert.sentAt)} · ${late}`;
}

/** "38 sent · 3 cancelled · 1 failed": every result that happened, sent first. */
function countsText(log: AlertLog): string {
  const order: AlertResult[] = ["sent", "cancelled", "failed", "notSent", "scheduled"];
  return order
    .filter((result) => result === "sent" || log.counts[result] > 0)
    .map((result) => `${log.counts[result]} ${RESULT_LABEL[result].toLowerCase()}`)
    .join(" · ");
}

export function AlertLogPage() {
  const [days, setDays] = useState<Period>(DEFAULT_PERIOD);
  const [log, setLog] = useState<Loaded>(null);
  const [loading, setLoading] = useState(true);

  // Only the latest request's answer is shown.
  const latest = useRef(0);
  const fetchLog = useCallback((period: Period) => {
    const request = ++latest.current;
    void load(period).then((loaded) => {
      if (request !== latest.current) return;
      setLog(loaded);
      setLoading(false);
    });
  }, []);

  useEffect(() => fetchLog(days), [fetchLog, days]);

  const choose = (period: Period) => {
    setLoading(true);
    setDays(period);
  };
  const retry = () => {
    setLoading(true);
    fetchLog(days);
  };

  // Rendered here rather than by `notFound()`: importing next/navigation would
  // regroup the framework's chunks and add to the timer route's JavaScript.
  if (log === "notFound") return <NotFoundView />;
  // Nothing until the server has said whose page it is.
  if (log === null) return null;

  return (
    <main className="mx-auto w-full max-w-[640px] px-4 pt-[max(24px,env(safe-area-inset-top))] pb-[max(24px,env(safe-area-inset-bottom))]">
      <title>Alerts · Flowtime</title>
      <h1 className="text-[22px] font-semibold tracking-[-0.01em]">Alerts</h1>

      <fieldset className="mt-4">
        <legend className="sr-only">Period</legend>
        <div className="flex flex-wrap gap-2">
          {PERIODS.map((period) => (
            <label
              key={period}
              className="settings-choice relative flex h-11 cursor-pointer items-center rounded-full px-3.5 text-[15px] font-medium"
            >
              <input
                type="radio"
                name="period"
                className="sr-only"
                checked={days === period}
                onChange={() => choose(period)}
              />
              {PERIOD_LABEL[period]}
            </label>
          ))}
        </div>
      </fieldset>

      {log === "failed" ? (
        <div className="mt-6 flex flex-col items-start gap-3" aria-busy={loading}>
          <p role="alert" className="text-[15px] text-focus-ink">
            Couldn’t load Alerts.
          </p>
          <button
            type="button"
            disabled={loading}
            onClick={retry}
            className="settings-choice h-11 rounded-full px-4 text-[15px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-60"
          >
            Try again
          </button>
        </div>
      ) : (
        <div aria-busy={loading}>
          <dl className="mt-5 flex gap-7 text-sm text-muted">
            <div className="flex flex-col-reverse">
              <dt>Late at the 95th percentile</dt>
              <dd className="text-[22px] font-medium tracking-[-0.01em] text-ink">
                {log.p95Ms === null ? "None sent" : lateText(log.p95Ms)}
              </dd>
            </div>
            <div className="flex flex-col-reverse">
              <dt>{log.count === 1 ? "Alert" : "Alerts"}</dt>
              <dd className="text-[22px] font-medium tracking-[-0.01em] text-ink">{log.count.toLocaleString("en-GB")}</dd>
            </div>
          </dl>
          {log.count > 0 && <p className="mt-2 text-sm text-muted">{countsText(log)}</p>}

          {log.count === 0 ? (
            <p className="mt-6 text-[15px] text-muted">No Alerts in the last {PERIOD_LABEL[log.days]}.</p>
          ) : (
            <>
              <ol className="mt-5 overflow-hidden rounded-2xl bg-surface shadow-[inset_0_0_0_1px_var(--line)]">
                {log.alerts.map((alert, index) => (
                  <AlertItem key={index} alert={alert} />
                ))}
              </ol>
              {!log.complete && (
                <p className="mt-3 text-sm text-muted">The numbers leave out the oldest Alerts in the period.</p>
              )}
              {log.count > LISTED && (
                <p className="mt-3 text-sm text-muted">
                  Showing the newest {LISTED}
                  {log.complete && ` of ${log.count.toLocaleString("en-GB")}`}.
                </p>
              )}
            </>
          )}
        </div>
      )}
    </main>
  );
}

function AlertItem({ alert }: { alert: LoggedAlert }) {
  const send = sendText(alert);
  const trouble = alert.result === "failed" || alert.result === "notSent";
  return (
    <li className="border-line px-4 py-3 [&:not(:first-child)]:border-t">
      <div className="flex items-baseline justify-between gap-3 text-[15px]">
        <span className="font-medium">{KIND_LABEL[alert.kind]}</span>
        <span className={trouble ? "font-medium text-focus-ink" : "text-muted"}>{resultText(alert)}</span>
      </div>
      <p className="mt-0.5 text-sm text-muted">
        Due {dateText(alert.scheduledAt)} {timeText(alert.scheduledAt)}
        {send && ` · ${send}`}
      </p>
    </li>
  );
}
