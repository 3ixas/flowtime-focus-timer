import { describe, expect, it } from "vitest";
import { parseBreakEnd, parseCancel, parseSubscription } from "./schedule";

const NOW = Date.parse("2026-12-06T14:00:00Z");
const ID = "11111111-1111-4111-8111-111111111111";

describe("parseBreakEnd", () => {
  it("takes a Break ending ahead, with its time as the app shows it", () => {
    expect(parseBreakEnd({ sessionId: ID, at: "2026-12-06T14:32:00.000Z", endsAt: "14:32" }, NOW)).toEqual({
      sessionId: ID,
      at: "2026-12-06T14:32:00.000Z",
      endsAt: "14:32",
    });
    expect(parseBreakEnd({ sessionId: ID, at: "2026-12-06T14:32:00Z", endsAt: "2:32 PM" }, NOW)?.endsAt).toBe("2:32 PM");
  });

  it("refuses a Break already over, one too far off, or a malformed request", () => {
    expect(parseBreakEnd({ sessionId: ID, at: "2026-12-06T13:59:59Z", endsAt: "13:59" }, NOW)).toBeNull();
    expect(parseBreakEnd({ sessionId: ID, at: "2026-12-07T14:00:01Z", endsAt: "14:00" }, NOW)).toBeNull();
    expect(parseBreakEnd({ sessionId: "nope", at: "2026-12-06T14:32:00Z", endsAt: "14:32" }, NOW)).toBeNull();
    expect(parseBreakEnd({ sessionId: ID, at: "2026-12-06T14:32:00Z", endsAt: "<b>soon</b>" }, NOW)).toBeNull();
    expect(parseBreakEnd({ sessionId: ID, at: "soon", endsAt: "14:32" }, NOW)).toBeNull();
    expect(parseBreakEnd(null, NOW)).toBeNull();
  });
});

describe("parseSubscription", () => {
  const keys = { p256dh: "B".repeat(87), auth: "a".repeat(22) };

  it("takes a push subscription's JSON", () => {
    expect(parseSubscription({ endpoint: "https://web.push.apple.com/abc", keys, expirationTime: null })).toEqual({
      endpoint: "https://web.push.apple.com/abc",
      keys,
    });
  });

  it("refuses one that isn't https or lacks keys", () => {
    expect(parseSubscription({ endpoint: "http://example.com/x", keys })).toBeNull();
    expect(parseSubscription({ endpoint: "https://example.com/x", keys })).toBeNull();
    expect(parseSubscription({ endpoint: "https://web.push.apple.com/abc" })).toBeNull();
    expect(parseSubscription({ endpoint: "https://web.push.apple.com/abc", keys: { p256dh: 1, auth: "x" } })).toBeNull();
  });
});

describe("parseCancel", () => {
  it("takes a Session id", () => {
    expect(parseCancel({ sessionId: ID })).toEqual({ sessionId: ID });
    expect(parseCancel({ sessionId: "x" })).toBeNull();
  });
});
