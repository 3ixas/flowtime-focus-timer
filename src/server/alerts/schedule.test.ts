import { describe, expect, it } from "vitest";
import { createECDH, randomBytes } from "node:crypto";
import { parseBreakEnd, parseCancel, parseSubscription } from "./schedule";

const NOW = Date.parse("2026-12-06T14:00:00Z");
const ID = "11111111-1111-4111-8111-111111111111";
const ALERT = "abcdef12-3456-4789-8abc-def012345678";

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

  it("takes the device's Alert id when it is a uuid, and nothing else in its place", () => {
    const request = { sessionId: ID, at: "2026-12-06T14:32:00.000Z", endsAt: "14:32" };
    expect(parseBreakEnd({ ...request, alertId: ALERT }, NOW)).toEqual({ ...request, alertId: ALERT });
    expect(parseBreakEnd({ ...request, alertId: ALERT.toUpperCase() }, NOW)?.alertId).toBe(ALERT);
    expect(parseBreakEnd({ ...request, sessionId: ALERT.toUpperCase() }, NOW)?.sessionId).toBe(ALERT);
    expect(parseBreakEnd({ ...request, alertId: "nope" }, NOW)).toBeNull();
    expect(parseBreakEnd({ ...request, alertId: null }, NOW)).toBeNull();
    // It goes into a query filter: no filter syntax gets through.
    expect(parseBreakEnd({ ...request, alertId: `${ALERT},status.eq.sent` }, NOW)).toBeNull();
    expect(parseBreakEnd({ ...request, alertId: `${ALERT})` }, NOW)).toBeNull();
  });
});

describe("parseSubscription", () => {
  const keys = {
    p256dh: createECDH("prime256v1").generateKeys().toString("base64url"),
    auth: randomBytes(16).toString("base64url"),
  };

  it("takes a push subscription's JSON", () => {
    expect(parseSubscription({ endpoint: "https://web.push.apple.com/abc", keys, expirationTime: null })).toEqual({
      endpoint: "https://web.push.apple.com/abc",
      keys,
    });
    // Padded base64url decodes the same.
    const padded = { p256dh: `${keys.p256dh}=`, auth: `${keys.auth}==` };
    expect(parseSubscription({ endpoint: "https://web.push.apple.com/abc", keys: padded })).toEqual({
      endpoint: "https://web.push.apple.com/abc",
      keys: padded,
    });
  });

  it("refuses one that isn't https or lacks keys", () => {
    expect(parseSubscription({ endpoint: "http://example.com/x", keys })).toBeNull();
    expect(parseSubscription({ endpoint: "https://example.com/x", keys })).toBeNull();
    expect(parseSubscription({ endpoint: "https://web.push.apple.com/abc" })).toBeNull();
    expect(parseSubscription({ endpoint: "https://web.push.apple.com/abc", keys: { p256dh: 1, auth: "x" } })).toBeNull();
  });

  it("refuses keys the send couldn't encrypt with", () => {
    const endpoint = "https://web.push.apple.com/abc";
    // 65 bytes, but not a point on the curve.
    expect(parseSubscription({ endpoint, keys: { ...keys, p256dh: "B".repeat(87) } })).toBeNull();
    expect(parseSubscription({ endpoint, keys: { ...keys, p256dh: keys.p256dh.slice(0, 40) } })).toBeNull();
    // The same point in hybrid form (0x06 or 0x07): on the curve, but no browser decrypts with it.
    const point = Buffer.from(keys.p256dh, "base64url");
    const hybrid = Buffer.concat([Buffer.from([0x06 | (point[64] & 1)]), point.subarray(1)]).toString("base64url");
    expect(parseSubscription({ endpoint, keys: { ...keys, p256dh: hybrid } })).toBeNull();
    expect(parseSubscription({ endpoint, keys: { ...keys, auth: "a".repeat(30) } })).toBeNull();
    expect(parseSubscription({ endpoint, keys: { ...keys, auth: keys.auth.slice(0, 10) } })).toBeNull();
    // These decode to valid keys, which pass every other check: Buffer
    // skips what isn't base64url, and reads standard base64's "+/" too.
    expect(parseSubscription({ endpoint, keys: { ...keys, p256dh: `${keys.p256dh}!` } })).toBeNull();
    expect(parseSubscription({ endpoint, keys: { ...keys, auth: `${keys.auth}!` } })).toBeNull();
    expect(parseSubscription({ endpoint, keys: { ...keys, auth: `${keys.auth.slice(0, 20)}+/` } })).toBeNull();
  });
});

describe("parseCancel", () => {
  it("takes a Session id", () => {
    expect(parseCancel({ sessionId: ID })).toEqual({ sessionId: ID });
    expect(parseCancel({ sessionId: "x" })).toBeNull();
  });

  it("takes the device's Alert id when it is a uuid", () => {
    expect(parseCancel({ sessionId: ID, alertId: ALERT })).toEqual({ sessionId: ID, alertId: ALERT });
    expect(parseCancel({ sessionId: ID, alertId: ALERT.toUpperCase() })).toEqual({ sessionId: ID, alertId: ALERT });
    expect(parseCancel({ sessionId: ALERT.toUpperCase() })).toEqual({ sessionId: ALERT });
    expect(parseCancel({ sessionId: ALERT.toUpperCase(), alertId: ALERT.toUpperCase() })).toEqual({ sessionId: ALERT, alertId: ALERT });
    expect(parseCancel({ sessionId: ID, alertId: "x" })).toBeNull();
    expect(parseCancel({ sessionId: ID, alertId: null })).toBeNull();
  });
});
