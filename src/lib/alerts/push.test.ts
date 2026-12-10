import { describe, expect, it } from "vitest";
import { ALERT_TTL_SECONDS, breakEndPush, checkInPush, notificationOf } from "./push";

describe("breakEndPush", () => {
  it("is a Declarative Web Push message that opens the app", () => {
    expect(breakEndPush("14:32", "https://flowtime.eliasb.dev/")).toEqual({
      web_push: 8030,
      notification: {
        title: "Break’s over",
        body: "Ended at 14:32",
        navigate: "https://flowtime.eliasb.dev/",
        silent: false,
      },
      mutable: true,
    });
    expect(ALERT_TTL_SECONDS).toBe(1800);
  });
});

describe("checkInPush", () => {
  it("is \"Still focusing?\" with the mark and the Focus start, opening the app", () => {
    expect(checkInPush(120, "09:14", "https://flowtime.eliasb.dev/")).toEqual({
      web_push: 8030,
      notification: {
        title: "Still focusing?",
        body: "2 h since 09:14",
        navigate: "https://flowtime.eliasb.dev/",
        silent: false,
      },
      mutable: true,
    });
  });

  it("names each mark as Settings does", () => {
    expect([60, 90, 120, 180].map((mark) => checkInPush(mark, "08:00", "/").notification.body)).toEqual([
      "1 h since 08:00",
      "1 h 30 since 08:00",
      "2 h since 08:00",
      "3 h since 08:00",
    ]);
  });
});

describe("notificationOf", () => {
  it("reads the notification the service worker shows", () => {
    const push = breakEndPush("14:32", "https://flowtime.eliasb.dev/");
    expect(notificationOf(JSON.parse(JSON.stringify(push)))).toEqual(push.notification);
  });

  it("ignores anything that isn't one", () => {
    expect(notificationOf(null)).toBeNull();
    expect(notificationOf({ title: "x" })).toBeNull();
    expect(notificationOf({ notification: { body: "no title" } })).toBeNull();
  });
});
