// The owner Alert page's data (#47): every person's Alert rows for the
// period, read past row-level security. Only delivery fields leave the
// server: no person, Session or subscription.
import { type AlertLog, type AlertRow, type Period, summarise } from "@/lib/alert-log";
import type { Db } from "@/server/alerts/supabase";

const DAY_MS = 24 * 60 * 60 * 1000;
const PAGE = 1000;
/** A month at the Alert ceiling is about 5,000 sent Alerts (#48); past this many, the log says it stopped counting. */
export const MOST_ROWS = 50_000;

type Row = AlertRow & { id: string };

/**
 * The Alerts due from `days` ago on (including those still to come),
 * summarised. Read newest first a page at a time, each page below the last
 * row of the one before, so an Alert scheduled meanwhile can't shift a page
 * and be counted twice.
 */
export async function alertLog(
  db: Db,
  days: Period,
  { now = Date.now(), page = PAGE, most = MOST_ROWS }: { now?: number; page?: number; most?: number } = {},
): Promise<AlertLog> {
  const from = new Date(now - days * DAY_MS).toISOString();
  const rows: Row[] = [];
  let complete = false;
  // One row past the cap, to tell a period of exactly `most` from a larger one.
  while (!complete && rows.length <= most) {
    const limit = Math.min(page, most + 1 - rows.length);
    let query = db
      .from("alerts")
      .select("id, kind, target_at, sent_at, status, results")
      .gte("target_at", from)
      .order("target_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(limit);
    const last = rows.at(-1);
    // The time as the database wrote it, quoted: its offset holds a "+".
    if (last) query = query.or(`target_at.lt."${last.target_at}",and(target_at.eq."${last.target_at}",id.lt.${last.id})`);
    const { data, error } = await query;
    if (error) throw error;
    rows.push(...(data as Row[]));
    complete = data.length < limit;
  }
  return summarise(rows.slice(0, most), days, now, { complete });
}
