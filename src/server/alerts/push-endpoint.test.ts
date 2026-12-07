import { afterEach, describe, expect, it } from "vitest";
import { allowedPushEndpoint } from "./push-endpoint";

describe("allowedPushEndpoint", () => {
  afterEach(() => {
    delete process.env.ALERT_TEST_PUSH_ORIGIN;
  });

  it("accepts the browsers' push services", () => {
    for (const endpoint of [
      "https://web.push.apple.com/QGx1",
      "https://fcm.googleapis.com/fcm/send/abc",
      "https://updates.push.services.mozilla.com/wpush/v2/abc",
      "https://wns2-par02p.notify.windows.com/w/?token=abc",
      "https://WEB.PUSH.APPLE.COM./x",
    ]) {
      expect(allowedPushEndpoint(endpoint), endpoint).toBe(true);
    }
  });

  it("refuses every other host, scheme, port, credential and shape", () => {
    for (const endpoint of [
      "https://example.com/x",
      "https://169.254.169.254/latest/meta-data",
      "https://127.0.0.1:8443/ok/1",
      "https://localhost/x",
      "https://push.apple.com.evil.test/x",
      "https://evilpush.apple.com/x",
      "https://evil-fcm.googleapis.com/x",
      "https://fcm.googleapis.com:8443/x",
      "https://user:pass@web.push.apple.com/x",
      "http://web.push.apple.com/x",
      "not a url",
      `https://web.push.apple.com/${"a".repeat(1024)}`,
      42,
      undefined,
    ]) {
      expect(allowedPushEndpoint(endpoint), String(endpoint)).toBe(false);
    }
  });

  it("accepts the test push service only at its exact origin", () => {
    process.env.ALERT_TEST_PUSH_ORIGIN = "https://127.0.0.1:8443";
    expect(allowedPushEndpoint("https://127.0.0.1:8443/ok/1")).toBe(true);
    expect(allowedPushEndpoint("https://127.0.0.1:8444/ok/1")).toBe(false);
  });
});
