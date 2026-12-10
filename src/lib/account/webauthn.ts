// WebAuthn's options and credentials as JSON (#43): Supabase Auth sends the
// options with their bytes as base64url and takes the credential back the
// same way. Written out rather than left to the browser's own JSON methods,
// which older Safari lacks.
import { fromBase64Url, toBase64Url } from "@/lib/base64url";

interface CredentialJSON {
  id: string;
  type?: string;
  transports?: string[];
}

export interface RequestOptionsJSON {
  challenge: string;
  allowCredentials?: CredentialJSON[];
  [option: string]: unknown;
}

export interface CreationOptionsJSON {
  challenge: string;
  user: { id: string; name: string; displayName: string };
  excludeCredentials?: CredentialJSON[];
  [option: string]: unknown;
}

const descriptors = (credentials: CredentialJSON[] | undefined) =>
  credentials?.map((credential) => ({
    ...credential,
    id: fromBase64Url(credential.id),
    type: "public-key" as const,
    transports: credential.transports as AuthenticatorTransport[] | undefined,
  }));

/** Options for `navigator.credentials.get()`. */
export function requestOptions(json: RequestOptionsJSON): PublicKeyCredentialRequestOptions {
  const { challenge, allowCredentials, ...rest } = json;
  return {
    ...rest,
    challenge: fromBase64Url(challenge),
    ...(allowCredentials?.length && { allowCredentials: descriptors(allowCredentials) }),
  };
}

/** Options for `navigator.credentials.create()`. */
export function creationOptions(json: CreationOptionsJSON): PublicKeyCredentialCreationOptions {
  const { challenge, user, excludeCredentials, ...rest } = json;
  return {
    ...(rest as Omit<PublicKeyCredentialCreationOptions, "challenge" | "user">),
    challenge: fromBase64Url(challenge),
    user: { ...user, id: fromBase64Url(user.id) },
    ...(excludeCredentials?.length && { excludeCredentials: descriptors(excludeCredentials) }),
  };
}

/** A new passkey or a sign-in, as Supabase Auth takes it back. */
export function credentialJSON(credential: PublicKeyCredential) {
  const response = credential.response;
  const bytes: Record<string, unknown> = { clientDataJSON: toBase64Url(response.clientDataJSON) };
  if ("attestationObject" in response) {
    const attestation = response as AuthenticatorAttestationResponse;
    bytes.attestationObject = toBase64Url(attestation.attestationObject);
    const transports = attestation.getTransports?.();
    if (transports) bytes.transports = transports;
  } else {
    const assertion = response as AuthenticatorAssertionResponse;
    bytes.authenticatorData = toBase64Url(assertion.authenticatorData);
    bytes.signature = toBase64Url(assertion.signature);
    if (assertion.userHandle) bytes.userHandle = toBase64Url(assertion.userHandle);
  }
  return {
    id: credential.id,
    rawId: toBase64Url(credential.rawId),
    type: credential.type,
    response: bytes,
    clientExtensionResults: credential.getClientExtensionResults(),
    ...(credential.authenticatorAttachment && { authenticatorAttachment: credential.authenticatorAttachment }),
  };
}

/** This browser can make and use passkeys. */
export const passkeysSupported = () =>
  typeof window !== "undefined" &&
  typeof window.PublicKeyCredential === "function" &&
  typeof navigator.credentials?.get === "function" &&
  typeof navigator.credentials?.create === "function";

/**
 * Why a ceremony ended without a credential: the person cancelled it or let
 * it time out (Safari gives both as NotAllowedError, as it does a ceremony
 * with no user gesture), or anything else went wrong.
 */
export const cancelled = (error: unknown) =>
  error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "AbortError");
