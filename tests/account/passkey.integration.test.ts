// Passkey sign-in (#43) against the local Supabase: the owner adds a passkey
// once signed in with an email code, then signs in with it to the same
// account, with no email. The options Supabase sends are read and the
// credentials sent back are written by the app's own WebAuthn encoding; a
// software authenticator stands in for iCloud Keychain.
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import {
  type CreationOptionsJSON,
  creationOptions,
  credentialJSON,
  type RequestOptionsJSON,
  requestOptions,
} from "@/lib/account/webauthn";
import { anonymousPerson, localSupabase } from "../alerts/local-supabase";
import { softwareAuthenticator } from "./authenticator";
import { auth, setOwner, signIn } from "./local-auth";

const OWNER = `owner-${randomUUID().slice(0, 8)}@example.test`;
/** The local relying party (supabase/config.toml): WebAuthn allows plain http only on localhost. */
const ORIGIN = "http://localhost:3000";

let account: Awaited<ReturnType<typeof signIn>>;

beforeAll(async () => {
  localSupabase();
  await setOwner(OWNER);
  account = await signIn(OWNER);
});

interface Options<Json> {
  challenge_id: string;
  options: Json;
  expires_at: number;
}

async function registrationOptions(token: string) {
  const response = await auth("passkeys/registration/options", {}, token);
  expect(response.status, await response.clone().text()).toBe(200);
  return (await response.json()) as Options<CreationOptionsJSON>;
}

async function authenticationOptions() {
  const response = await auth("passkeys/authentication/options", { gotrue_meta_security: {} });
  expect(response.status, await response.clone().text()).toBe(200);
  return (await response.json()) as Options<RequestOptionsJSON>;
}

/** Adds a passkey to the account, as Account → Add passkey does. */
async function addPasskey(authenticator: ReturnType<typeof softwareAuthenticator>, token: string) {
  const { challenge_id, options } = await registrationOptions(token);
  const credential = authenticator.create(creationOptions(options));
  return auth("passkeys/registration/verify", { challenge_id, credential: credentialJSON(credential) }, token);
}

describe("passkeys", () => {
  const authenticator = softwareAuthenticator(ORIGIN);

  it("are on, for the local relying party", async () => {
    const { options, expires_at } = await authenticationOptions();
    expect(options.rpId).toBe("localhost");
    // The prompt's timeout, which the app also takes as the challenge's life: Supabase's 5 minutes.
    expect(options.timeout).toBe(300000);
    // Discoverable: the passkey names the account, so nothing is asked first.
    expect(options.allowCredentials ?? []).toEqual([]);
    expect(expires_at * 1000).toBeGreaterThan(Date.now());
  });

  it("can't be added by an anonymous identity, only by an account", async () => {
    const visitor = await anonymousPerson();
    const response = await auth("passkeys/registration/options", {}, visitor.token);
    expect(response.status).toBe(403);
    // No session at all: refused the same way.
    expect((await auth("passkeys/registration/options", {})).status).toBe(403);
  });

  it("is added to the owner's account once signed in with an email code", async () => {
    const { options } = await registrationOptions(account.token);
    expect(options.rp).toEqual({ id: "localhost", name: "Flowtime" });
    expect(options.user.name).toBe(OWNER);

    const added = await addPasskey(authenticator, account.token);
    expect(added.status, await added.clone().text()).toBe(200);
    const listed = await auth("passkeys", null, account.token, "GET");
    expect(listed.status).toBe(200);
    const [passkey] = (await listed.json()) as { id: string; friendly_name?: string; created_at: string }[];
    expect(passkey.id).toBeTruthy();
    expect(passkey.created_at).toBeTruthy();
    // Named from the authenticator's AAGUID (iCloud Keychain's names it so); this one has none, so Supabase's default.
    expect(passkey.friendly_name).toBe("Passkey");
  });

  it("signs the owner in to the same account, with no email", async () => {
    const { challenge_id, options } = await authenticationOptions();
    const credential = authenticator.get(requestOptions(options));
    const response = await auth("passkeys/authentication/verify", { challenge_id, credential: credentialJSON(credential) });
    expect(response.status, await response.clone().text()).toBe(200);
    const session = (await response.json()) as { access_token: string; user: { id: string; email: string; is_anonymous: boolean } };
    expect(session.access_token).toBeTruthy();
    expect(session.user).toMatchObject({ id: account.id, email: OWNER, is_anonymous: false });
  });

  it("refuses a challenge used twice", async () => {
    const { challenge_id, options } = await authenticationOptions();
    const first = auth("passkeys/authentication/verify", {
      challenge_id,
      credential: credentialJSON(authenticator.get(requestOptions(options))),
    });
    expect((await first).status).toBe(200);
    const again = await auth("passkeys/authentication/verify", {
      challenge_id,
      credential: credentialJSON(authenticator.get(requestOptions(options))),
    });
    expect(again.status).toBe(400);
    expect(((await again.json()) as { error_code: string }).error_code).toBe("webauthn_challenge_not_found");
  });

  it("refuses a passkey the account doesn't hold: the email code is the way back in", async () => {
    const stranger = softwareAuthenticator(ORIGIN);
    // A passkey made for some other account on this relying party, never registered here.
    stranger.create(creationOptions((await registrationOptions(account.token)).options));
    const { challenge_id, options } = await authenticationOptions();
    const response = await auth("passkeys/authentication/verify", {
      challenge_id,
      credential: credentialJSON(stranger.get(requestOptions(options))),
    });
    // Reported as a failed verification: Supabase doesn't say whether the passkey exists.
    expect(response.status).toBe(400);
    expect(((await response.json()) as { error_code: string }).error_code).toBe("webauthn_verification_failed");
  });

  it("refuses a passkey made for another site", async () => {
    const elsewhere = softwareAuthenticator("http://localhost:3999");
    const response = await addPasskey(elsewhere, account.token);
    expect(response.status).toBe(400);
    expect(((await response.json()) as { error_code: string }).error_code).toBe("webauthn_verification_failed");
  });
});
