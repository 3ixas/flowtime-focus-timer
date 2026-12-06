import { describe, expect, it } from "vitest";
import { ALERT_TTL_SECONDS, breakEndPush, notificationOf } from "./push";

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
