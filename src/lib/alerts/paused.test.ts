import { describe, expect, it } from "vitest";
import { alertsPaused, pausedLine } from "./client";
import { NO_ALERTS } from "./device";

describe("Alerts paused past the month's ceiling", () => {
  it("names the day the server gives, not shifted to this time zone", () => {
    // Europe/London in the tests; a zone behind UTC would show 31 December if shifted.
    expect(pausedLine("2027-01-01")).toMatch(/^Alerts are paused until (1 January|January 1)$/);
  });

  it("holds until that day begins (UTC), then lapses", () => {
    const device = { ...NO_ALERTS, paused: "2027-01-01" };
    expect(alertsPaused(device, Date.parse("2026-12-31T23:59:59Z"))).toBe(true);
    expect(alertsPaused(device, Date.parse("2027-01-01T00:00:00Z"))).toBe(false);
    expect(alertsPaused(NO_ALERTS, 0)).toBe(false);
  });
});
