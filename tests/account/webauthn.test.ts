// WebAuthn's JSON (#43): Supabase's options become what the browser takes,
// and the browser's credentials become what Supabase takes back.
import { describe, expect, it } from "vitest";
import {
  cancelled,
  creationOptions,
  credentialJSON,
  requestOptions,
} from "@/lib/account/webauthn";
import { fromBase64Url, toBase64Url } from "@/lib/base64url";
import { ceremonyFrom, fresh } from "@/lib/account/client";
import { softwareAuthenticator } from "./authenticator";

const bytes = (...values: number[]) => Uint8Array.from(values);

describe("base64url", () => {
  it("round-trips every length, unpadded, with the URL-safe alphabet", () => {
    for (let length = 0; length < 40; length++) {
      const data = Uint8Array.from({ length }, (_, index) => (index * 97 + 251) % 256);
      const text = toBase64Url(data);
      expect(text).not.toMatch(/[+/=]/);
      expect([...fromBase64Url(text)]).toEqual([...data]);
    }
    expect(toBase64Url(bytes(0xfb, 0xff, 0xbf))).toBe("-_-_");
    // Padded input reads the same.
    expect([...fromBase64Url("AQ==")]).toEqual([1]);
  });

  it("reads only the view's own bytes", () => {
    const whole = bytes(9, 1, 2, 3, 9);
    expect(toBase64Url(whole.subarray(1, 4))).toBe(toBase64Url(bytes(1, 2, 3)));
  });
});

describe("options from Supabase", () => {
  it("sign-in: the challenge as bytes, the rest as sent", () => {
    const options = requestOptions({ challenge: "AQID", timeout: 300000, rpId: "flowtime.eliasb.dev", userVerification: "preferred" });
    expect([...new Uint8Array(options.challenge as ArrayBuffer)]).toEqual([1, 2, 3]);
    expect(options).toMatchObject({ timeout: 300000, rpId: "flowtime.eliasb.dev", userVerification: "preferred" });
    // Discoverable: no list of passkeys to pick from.
    expect(options).not.toHaveProperty("allowCredentials");
  });

  it("adding a passkey: the challenge, the user id and the passkeys to leave out as bytes", () => {
    const options = creationOptions({
      challenge: "BAUG",
      rp: { id: "flowtime.eliasb.dev", name: "Flowtime" },
      user: { id: "BwgJ", name: "owner@example.com", displayName: "owner@example.com" },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }],
      excludeCredentials: [{ id: "CgsM", type: "public-key", transports: ["internal"] }],
      authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
    });
    expect([...new Uint8Array(options.challenge as ArrayBuffer)]).toEqual([4, 5, 6]);
    expect([...new Uint8Array(options.user.id as ArrayBuffer)]).toEqual([7, 8, 9]);
    expect(options.user.name).toBe("owner@example.com");
    expect(options.excludeCredentials).toHaveLength(1);
    expect([...new Uint8Array(options.excludeCredentials![0].id as ArrayBuffer)]).toEqual([10, 11, 12]);
    expect(options.excludeCredentials![0]).toMatchObject({ type: "public-key", transports: ["internal"] });
    expect(options).toMatchObject({ rp: { id: "flowtime.eliasb.dev" }, pubKeyCredParams: [{ alg: -7 }] });
  });
});

describe("credentials back to Supabase", () => {
  const authenticator = softwareAuthenticator("https://flowtime.eliasb.dev");
  const made = authenticator.create(
    creationOptions({
      challenge: "AQID",
      rp: { id: "flowtime.eliasb.dev", name: "Flowtime" },
      user: { id: "BwgJ", name: "owner@example.com", displayName: "owner@example.com" },
    }),
  );

  it("a new passkey: its attestation, client data and transports", () => {
    const json = credentialJSON(made);
    expect(json.id).toBe(made.id);
    expect(json.rawId).toBe(made.id);
    expect(json.type).toBe("public-key");
    expect(json.authenticatorAttachment).toBe("platform");
    expect(json.response.transports).toEqual(["internal", "hybrid"]);
    const clientData = JSON.parse(new TextDecoder().decode(fromBase64Url(json.response.clientDataJSON as string)));
    expect(clientData).toMatchObject({ type: "webauthn.create", challenge: "AQID", origin: "https://flowtime.eliasb.dev" });
    expect(json.response).toHaveProperty("attestationObject");
    expect(json.response).not.toHaveProperty("signature");
  });

  it("a sign-in: its signature, authenticator data and the account's user handle", () => {
    const json = credentialJSON(authenticator.get(requestOptions({ challenge: "BAUG", rpId: "flowtime.eliasb.dev" })));
    expect(json.rawId).toBe(made.id);
    expect(json.response.userHandle).toBe("BwgJ");
    expect(json.response).toHaveProperty("signature");
    expect(json.response).toHaveProperty("authenticatorData");
    expect(json.response).not.toHaveProperty("attestationObject");
    const clientData = JSON.parse(new TextDecoder().decode(fromBase64Url(json.response.clientDataJSON as string)));
    expect(clientData).toMatchObject({ type: "webauthn.get", challenge: "BAUG" });
  });
});

describe("ceremonies", () => {
  it("a cancelled or timed-out ceremony is told from other failures", () => {
    expect(cancelled(new DOMException("The operation either timed out or was not allowed.", "NotAllowedError"))).toBe(true);
    expect(cancelled(new DOMException("Aborted", "AbortError"))).toBe(true);
    expect(cancelled(new DOMException("Already registered", "InvalidStateError"))).toBe(false);
    expect(cancelled(new Error("Network"))).toBe(false);
  });

  it("a challenge is timed from when it arrived, by this device's clock, not the server's", () => {
    const options = { challenge: "AQID", timeout: 300000 };
    // The server's expires_at is ignored: a device clock running ahead would find it already past.
    const ceremony = ceremonyFrom({ challenge_id: "c", options, expires_at: 0 } as never, requestOptions, 1_000_000);
    expect(ceremony.expiresAt).toBe(1_300_000);
    expect(fresh(ceremony, 1_000_000)).toBe(true);
    // No timeout, or a longer one: Supabase's 5 minutes.
    expect(ceremonyFrom({ challenge_id: "c", options: { challenge: "AQID", timeout: 900000 } }, requestOptions, 0).expiresAt).toBe(300_000);
    expect(ceremonyFrom({ challenge_id: "c", options: { challenge: "AQID" } }, requestOptions, 0).expiresAt).toBe(300_000);
  });

  it("a challenge is used only while more than 30 seconds of it are left", () => {
    const now = 1_000_000;
    expect(fresh(null, now)).toBe(false);
    expect(fresh({ challengeId: "c", options: {}, expiresAt: now + 31_000 }, now)).toBe(true);
    expect(fresh({ challengeId: "c", options: {}, expiresAt: now + 30_000 }, now)).toBe(false);
  });
});
