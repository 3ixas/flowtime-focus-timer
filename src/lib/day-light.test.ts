import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { dayLight, mixColours, subscribeMinutes, TOPS } from "./day-light";

const at = (h: number, m = 0) => dayLight(new Date(2026, 11, 6, h, m, 30));

describe("dayLight", () => {
  it("holds each stop in full at its time", () => {
    expect(at(8)).toBe("morning afternoon 0");
    expect(at(14)).toBe("afternoon evening 0");
    expect(at(19)).toBe("evening night 0");
  });

  it("holds the night stop from 21:00 to 05:00", () => {
    for (const [h, m] of [[21, 0], [23, 59], [0, 0], [3, 30], [4, 59]]) {
      expect(at(h, m)).toMatch(/^night night /);
    }
  });

  it("moves between stops by local time", () => {
    expect(at(5)).toBe("night morning 0");
    expect(at(6, 30)).toBe("night morning 50");
    expect(at(11)).toBe("morning afternoon 50");
    expect(at(16, 30)).toBe("afternoon evening 50");
    expect(at(20)).toBe("evening night 50");
    expect(at(7, 59)).toBe("night morning 99");
  });

  it("is the same all through one minute", () => {
    const start = new Date(2026, 11, 6, 10, 17, 0);
    const end = new Date(2026, 11, 6, 10, 17, 59, 999);
    expect(dayLight(start)).toBe(dayLight(end));
  });
});

describe("subscribeMinutes", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("wakes at each new minute, not between", () => {
    vi.stubGlobal("document", new EventTarget());
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 6, 10, 17, 20));
    const wake = vi.fn();
    const stop = subscribeMinutes(wake);
    vi.advanceTimersByTime(39_999);
    expect(wake).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(wake).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60_000);
    expect(wake).toHaveBeenCalledTimes(2);
    stop();
    vi.advanceTimersByTime(120_000);
    expect(wake).toHaveBeenCalledTimes(2);
  });

  it("wakes on coming back to the page, whose timers may have slept", () => {
    vi.stubGlobal("document", new EventTarget());
    const wake = vi.fn();
    const stop = subscribeMinutes(wake);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(wake).toHaveBeenCalledTimes(1);
    stop();
    document.dispatchEvent(new Event("visibilitychange"));
    expect(wake).toHaveBeenCalledTimes(1);
  });
});

describe("mixColours", () => {
  it("mixes as color-mix in srgb does, rounding each channel", () => {
    expect(mixColours("#000000", "#ffffff", 0)).toBe("#000000");
    expect(mixColours("#000000", "#ffffff", 1)).toBe("#ffffff");
    expect(mixColours("#111218", "#2a211b", 0.5)).toBe("#1e1a1a");
    expect(mixColours("#f4e6d6", "#e3e3ea", 0.25)).toBe("#f0e5db");
  });
});

describe("TOPS", () => {
  it("holds the top tokens from globals.css, light then dark", () => {
    const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
    for (const [stop, colours] of Object.entries(TOPS)) {
      const declared = [...css.matchAll(new RegExp(`--daylight-${stop}-top:\\s*(#[0-9a-f]{6})`, "gi"))].map((m) =>
        m[1].toLowerCase(),
      );
      expect(declared, stop).toEqual([...colours]);
    }
  });
});
