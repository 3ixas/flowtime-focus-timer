// The owner Alert page (#47): every Alert's scheduled time, send time,
// lateness and result over a chosen period, with the 95th percentile send
// lateness. Alert delivery records only: no identity, Session or device.

/** The periods the page offers, in days. */
export const PERIODS = [1, 7, 30] as const;
export type Period = (typeof PERIODS)[number];
export const DEFAULT_PERIOD: Period = 7;

/** At most this many Alerts are listed; the numbers count every one in the period. */
export const LISTED = 500;

/** A scheduled Alert this far past its time with no send recorded was never sent. */
export const NOT_SENT_AFTER_MS = 5 * 60_000;

export type AlertKind = "breakEnd" | "checkIn" | "test";

/** What became of an Alert: `scheduled` is still to come, `notSent` passed its time with no send. */
export type AlertResult = "sent" | "cancelled" | "failed" | "scheduled" | "notSent";

/** An Alert's row, as the server reads it. */
export interface AlertRow {
  kind: string;
  target_at: string;
  sent_at: string | null;
  status: string;
  results: unknown;
}

export interface LoggedAlert {
  kind: AlertKind;
  /** ISO time the Alert was for. */
  scheduledAt: string;
  /** ISO time of the send (or of the failed attempt); null before one. */
  sentAt: string | null;
  /** Send time minus scheduled time, in ms; null before a send. */
  latenessMs: number | null;
  result: AlertResult;
  /** Each push service's status for a failed send (0 unreachable, -1 refused); empty when none was tried. */
  statuses: number[];
}

export interface AlertLog {
  days: Period;
  /** Every Alert in the period. */
  count: number;
  counts: Record<AlertResult, number>;
  /** The 95th percentile lateness of the sent Alerts, in ms; null when none was sent. */
  p95Ms: number | null;
  /** The newest first, at most `LISTED`. */
  alerts: LoggedAlert[];
  /** False when the period held more Alerts than the server reads: the numbers cover the newest it read. */
  complete: boolean;
}

export const parsePeriod = (value: string | null): Period | null => {
  if (value === null) return DEFAULT_PERIOD;
  const days = Number(value);
  return (PERIODS as readonly number[]).includes(days) && String(days) === value ? (days as Period) : null;
};

const KINDS: readonly string[] = ["breakEnd", "checkIn", "test"];

function statusesOf(results: unknown): number[] {
  if (!Array.isArray(results)) return [];
  return results
    .map((result) => (result as { status?: unknown } | null)?.status)
    .filter((status): status is number => typeof status === "number");
}

export function logged(row: AlertRow, now: number): LoggedAlert | null {
  if (!KINDS.includes(row.kind)) return null;
  const target = Date.parse(row.target_at);
  if (!Number.isFinite(target)) return null;
  const sent = row.sent_at ? Date.parse(row.sent_at) : NaN;
  let result: AlertResult;
  switch (row.status) {
    case "sent":
    case "cancelled":
    case "failed":
      result = row.status;
      break;
    case "scheduled":
      result = now - target > NOT_SENT_AFTER_MS ? "notSent" : "scheduled";
      break;
    default:
      return null;
  }
  const hasSend = (result === "sent" || result === "failed") && Number.isFinite(sent);
  return {
    kind: row.kind as AlertKind,
    scheduledAt: new Date(target).toISOString(),
    sentAt: hasSend ? new Date(sent).toISOString() : null,
    latenessMs: hasSend ? sent - target : null,
    result,
    statuses: result === "failed" ? statusesOf(row.results) : [],
  };
}

/** Nearest-rank percentile of the values; null when there are none. */
export function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[rank - 1];
}

/** The page's numbers and list from the period's rows. */
export function summarise(rows: readonly AlertRow[], days: Period, now: number, { complete = true } = {}): AlertLog {
  const alerts = rows.map((row) => logged(row, now)).filter((alert) => alert !== null);
  const counts: Record<AlertResult, number> = { sent: 0, cancelled: 0, failed: 0, scheduled: 0, notSent: 0 };
  for (const alert of alerts) counts[alert.result]++;
  const lateness = alerts.filter((alert) => alert.result === "sent" && alert.latenessMs !== null).map((alert) => alert.latenessMs!);
  return {
    days,
    count: alerts.length,
    counts,
    p95Ms: percentile(lateness, 95),
    alerts: alerts
      .map((alert) => ({ alert, at: Date.parse(alert.scheduledAt) }))
      .sort((a, b) => b.at - a.at)
      .slice(0, LISTED)
      .map(({ alert }) => alert),
    complete,
  };
}
