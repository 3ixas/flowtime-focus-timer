import { describe, expect, it } from "vitest";
import { clockTime, countdownText, durationText, timerText } from "./format";

describe("format", () => {
  it("shows the live timer as m:ss, then h:mm:ss from an hour", () => {
    expect(timerText(0)).toBe("0:00");
    expect(timerText(46 * 60_000 + 55_999)).toBe("46:55");
    expect(timerText(3_600_000)).toBe("1:00:00");
    expect(timerText(3 * 3_600_000 + 5 * 60_000 + 9_000)).toBe("3:05:09");
    expect(timerText(-5_000)).toBe("0:00");
  });

  it("counts a Break down in whole seconds left", () => {
    expect(countdownText(6 * 60_000 + 35_001)).toBe("6:36");
    expect(countdownText(1)).toBe("0:01");
    expect(countdownText(0)).toBe("0:00");
  });

  it("writes lengths in words", () => {
    expect(durationText(47 * 60_000)).toBe("47 min");
    expect(durationText(65 * 60_000)).toBe("1 h 05 min");
    expect(durationText(20_000)).toBe("Under 1 min");
    expect(durationText(0)).toBe("0 min");
  });

  it("writes local clock times on the 24-hour clock", () => {
    expect(clockTime(new Date(2026, 11, 5, 8, 53).getTime())).toBe("08:53");
    expect(clockTime(new Date(2026, 11, 5, 15, 1).getTime())).toBe("15:01");
  });
});
