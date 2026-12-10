import { describe, expect, it } from "vitest";
import { type AlertRow, LISTED, logged, NOT_SENT_AFTER_MS, parsePeriod, percentile, summarise } from "./alert-log";

const NOW = Date.parse("2026-12-10T18:00:00.000Z");
const at = (offsetMs: number) => new Date(NOW + offsetMs).toISOString();

const row = (fields: Partial<AlertRow>): AlertRow => ({
  kind: "breakEnd",
  target_at: at(-60_000),
  sent_at: null,
  status: "scheduled",
  results: null,
  ...fields,
});

describe("parsePeriod", () => {
  it("takes the offered periods, 7 days by default, and refuses anything else", () => {
    expect(parsePeriod(null)).toBe(7);
    expect(parsePeriod("1")).toBe(1);
    expect(parsePeriod("30")).toBe(30);
    for (const value of ["", "2", "7.0", "07", "-7", "abc", "365"]) expect(parsePeriod(value)).toBeNull();
  });
});

describe("logged", () => {
  it("gives a sent Alert's send time and lateness", () => {
    expect(logged(row({ status: "sent", target_at: at(-10_000), sent_at: at(-8_800), results: [{ subscription: "s", status: 201 }] }), NOW)).toEqual({
      kind: "breakEnd",
      scheduledAt: at(-10_000),
      sentAt: at(-8_800),
      latenessMs: 1_200,
      result: "sent",
      statuses: [],
    });
  });

  it("gives an early send as negative lateness", () => {
    expect(logged(row({ status: "sent", target_at: at(-10_000), sent_at: at(-10_300) }), NOW)?.latenessMs).toBe(-300);
  });

  it("gives a failed send the push services' statuses and the attempt's lateness", () => {
    const failed = logged(
      row({ kind: "checkIn", status: "failed", target_at: at(-10_000), sent_at: at(-9_000), results: [{ status: 410 }, { status: 0 }, { status: -1 }, { nope: 1 }] }),
      NOW,
    );
    expect(failed).toMatchObject({ kind: "checkIn", result: "failed", latenessMs: 1_000, statuses: [410, 0, -1] });
    expect(logged(row({ status: "failed", sent_at: at(0), results: [] }), NOW)?.statuses).toEqual([]);
  });

  it("gives a cancelled Alert no send", () => {
    expect(logged(row({ status: "cancelled" }), NOW)).toMatchObject({ result: "cancelled", sentAt: null, latenessMs: null });
  });

  it("calls a scheduled Alert not sent once it is well past its time", () => {
    expect(logged(row({ target_at: at(60_000) }), NOW)?.result).toBe("scheduled");
    expect(logged(row({ target_at: at(-NOT_SENT_AFTER_MS) }), NOW)?.result).toBe("scheduled");
    expect(logged(row({ target_at: at(-NOT_SENT_AFTER_MS - 1) }), NOW)?.result).toBe("notSent");
  });

  it("keeps the test kind and drops rows it doesn't know", () => {
    expect(logged(row({ kind: "test" }), NOW)?.kind).toBe("test");
    expect(logged(row({ kind: "other" }), NOW)).toBeNull();
    expect(logged(row({ status: "other" }), NOW)).toBeNull();
  });
});

describe("percentile", () => {
  it("is the nearest rank", () => {
    expect(percentile([], 95)).toBeNull();
    expect(percentile([5], 95)).toBe(5);
    const hundred = Array.from({ length: 100 }, (_, i) => 100 - i);
    expect(percentile(hundred, 95)).toBe(95);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 1000], 95)).toBe(19);
    expect(percentile([3, 1, 2], 95)).toBe(3);
  });
});

describe("summarise", () => {
  it("counts every Alert, lists the newest first and takes the 95th percentile over sent Alerts only", () => {
    const rows = [
      row({ status: "sent", target_at: at(-50_000), sent_at: at(-49_000) }),
      row({ status: "sent", target_at: at(-30_000), sent_at: at(-28_000) }),
      row({ status: "failed", target_at: at(-20_000), sent_at: at(+40_000), results: [{ status: 410 }] }),
      row({ status: "cancelled", target_at: at(-40_000) }),
      row({ status: "scheduled", target_at: at(120_000) }),
      row({ status: "scheduled", target_at: at(-NOT_SENT_AFTER_MS - 60_000) }),
      row({ kind: "unknown" }),
    ];
    const log = summarise(rows, 7, NOW);
    expect(log.days).toBe(7);
    expect(log.complete).toBe(true);
    expect(summarise(rows, 7, NOW, { complete: false }).complete).toBe(false);
    expect(log.count).toBe(6);
    expect(log.counts).toEqual({ sent: 2, cancelled: 1, failed: 1, scheduled: 1, notSent: 1 });
    expect(log.p95Ms).toBe(2_000);
    expect(log.alerts.map((alert) => alert.scheduledAt)).toEqual(
      [at(120_000), at(-20_000), at(-30_000), at(-40_000), at(-50_000), at(-NOT_SENT_AFTER_MS - 60_000)],
    );
  });

  it("lists at most LISTED, newest first, and counts them all", () => {
    const rows = Array.from({ length: LISTED + 20 }, (_, i) => row({ status: "sent", target_at: at(-i * 1000 - 10_000), sent_at: at(-i * 1000 - 9_000) }));
    const log = summarise(rows.reverse(), 30, NOW);
    expect(log.count).toBe(LISTED + 20);
    expect(log.alerts).toHaveLength(LISTED);
    expect(log.alerts[0].scheduledAt).toBe(at(-10_000));
    expect(log.p95Ms).toBe(1_000);
  });

  it("holds only delivery fields", () => {
    const log = summarise([row({ status: "sent", sent_at: at(0) })], 1, NOW);
    expect(Object.keys(log.alerts[0]).sort()).toEqual(["kind", "latenessMs", "result", "scheduledAt", "sentAt", "statuses"]);
  });
});

describe("times", () => {
  it("are given as ISO times, whatever offset the database wrote", () => {
    const alert = logged(row({ status: "sent", target_at: "2026-12-10T18:23:56.872+00:00", sent_at: "2026-12-10T18:23:58.072+00:00" }), NOW);
    expect(alert).toMatchObject({ scheduledAt: "2026-12-10T18:23:56.872Z", sentAt: "2026-12-10T18:23:58.072Z", latenessMs: 1200 });
    expect(logged(row({ target_at: "not a time" }), NOW)).toBeNull();
  });
});
