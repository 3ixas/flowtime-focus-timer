import { describe, expect, it } from "vitest";
import { createECDH, randomBytes } from "node:crypto";
import { parseBreakEnd, parseCancel, parseCheckIn, parseSubscription } from "./schedule";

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

describe("parseCheckIn", () => {
  const request = { sessionId: ID, at: "2026-12-06T16:00:00.000Z", mark: 120, since: "14:00" };

  it("takes a Check-in ahead, with its mark and the Focus start as the app shows it", () => {
    expect(parseCheckIn(request, NOW)).toEqual(request);
    expect(parseCheckIn({ ...request, alertId: ALERT.toUpperCase() }, NOW)).toEqual({ ...request, alertId: ALERT });
    expect(parseCheckIn({ ...request, since: "2:00 PM" }, NOW)?.since).toBe("2:00 PM");
    for (const mark of [60, 90, 180]) expect(parseCheckIn({ ...request, mark }, NOW)?.mark).toBe(mark);
  });

  it("refuses a Check-in already past, one further off than the longest mark, or a malformed request", () => {
    expect(parseCheckIn({ ...request, at: "2026-12-06T14:00:00Z" }, NOW)).toBeNull();
    // Three hours, with ten minutes for a device clock a little ahead.
    expect(parseCheckIn({ ...request, at: "2026-12-06T17:10:00Z" }, NOW)).not.toBeNull();
    expect(parseCheckIn({ ...request, at: "2026-12-06T17:10:01Z" }, NOW)).toBeNull();
    expect(parseCheckIn({ ...request, mark: 45 }, NOW)).toBeNull();
    expect(parseCheckIn({ ...request, mark: "120" }, NOW)).toBeNull();
    expect(parseCheckIn({ ...request, mark: undefined }, NOW)).toBeNull();
    expect(parseCheckIn({ ...request, since: "<b>early</b>" }, NOW)).toBeNull();
    expect(parseCheckIn({ ...request, since: undefined }, NOW)).toBeNull();
    expect(parseCheckIn({ ...request, sessionId: "nope" }, NOW)).toBeNull();
    expect(parseCheckIn({ ...request, alertId: `${ALERT},status.eq.sent` }, NOW)).toBeNull();
    expect(parseCheckIn(null, NOW)).toBeNull();
  });
});

describe("parseCancel", () => {
  it("takes a Session id", () => {
    expect(parseCancel({ sessionId: ID })).toEqual({ kind: "breakEnd", sessionId: ID });
    expect(parseCancel({ sessionId: "x" })).toBeNull();
  });

  it("takes the device's Alert id when it is a uuid", () => {
    expect(parseCancel({ sessionId: ID, alertId: ALERT })).toEqual({ kind: "breakEnd", sessionId: ID, alertId: ALERT });
    expect(parseCancel({ sessionId: ID, alertId: ALERT.toUpperCase() })).toEqual({ kind: "breakEnd", sessionId: ID, alertId: ALERT });
    expect(parseCancel({ sessionId: ALERT.toUpperCase() })).toEqual({ kind: "breakEnd", sessionId: ALERT });
    expect(parseCancel({ sessionId: ALERT.toUpperCase(), alertId: ALERT.toUpperCase() })).toEqual({ kind: "breakEnd", sessionId: ALERT, alertId: ALERT });
    expect(parseCancel({ sessionId: ID, alertId: "x" })).toBeNull();
    expect(parseCancel({ sessionId: ID, alertId: null })).toBeNull();
  });

  it("takes either kind, the Break-end Alert unless named, and nothing else", () => {
    expect(parseCancel({ kind: "checkIn", sessionId: ID, alertId: ALERT })).toEqual({ kind: "checkIn", sessionId: ID, alertId: ALERT });
    expect(parseCancel({ kind: "breakEnd", sessionId: ID })).toEqual({ kind: "breakEnd", sessionId: ID });
    expect(parseCancel({ kind: "test", sessionId: ID })).toBeNull();
    expect(parseCancel({ kind: null, sessionId: ID })).toBeNull();
    expect(parseCancel({ kind: "toString", sessionId: ID })).toBeNull();
  });
});
