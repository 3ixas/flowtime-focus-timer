// A software passkey authenticator for the tests (#43): it answers
// `navigator.credentials.create()` and `get()` as a platform authenticator
// would (an ES256 key, no attestation), producing the same objects the
// browser hands the app, so the app's own encoding is what reaches Supabase.
import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from "node:crypto";

const sha256 = (data: Uint8Array) => new Uint8Array(createHash("sha256").update(data).digest());
const concat = (...parts: Uint8Array[]) => Uint8Array.from(parts.flatMap((part) => [...part]));
const buffer = (bytes: Uint8Array): ArrayBuffer => bytes.slice().buffer;
const utf8 = (text: string) => new TextEncoder().encode(text);
const base64Url = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");

// --- A little CBOR: enough for an attestation object and a COSE key. -------------

type Cbor = number | string | Uint8Array | Map<Cbor, Cbor>;

function head(major: number, length: number): Uint8Array {
  if (length < 24) return Uint8Array.of((major << 5) | length);
  if (length < 0x100) return Uint8Array.of((major << 5) | 24, length);
  return Uint8Array.of((major << 5) | 25, length >> 8, length & 0xff);
}

function cbor(value: Cbor): Uint8Array {
  if (typeof value === "number") return value >= 0 ? head(0, value) : head(1, -1 - value);
  if (typeof value === "string") return concat(head(3, utf8(value).length), utf8(value));
  if (value instanceof Uint8Array) return concat(head(2, value.length), value);
  return concat(head(5, value.size), ...[...value].flatMap(([key, entry]) => [cbor(key), cbor(entry)]));
}

// --- The authenticator ---------------------------------------------------------------

interface Stored {
  id: Uint8Array;
  key: KeyObject;
  rpId: string;
  userHandle: Uint8Array;
  signCount: number;
}

/** The credential the browser would return, as far as the app reads it. */
function credential(id: Uint8Array, response: object) {
  return {
    id: base64Url(id),
    rawId: buffer(id),
    type: "public-key",
    authenticatorAttachment: "platform",
    response,
    getClientExtensionResults: () => ({}),
  } as unknown as PublicKeyCredential;
}

export function softwareAuthenticator(origin: string) {
  const stored: Stored[] = [];

  const clientData = (type: string, challenge: BufferSource) =>
    utf8(
      JSON.stringify({
        type,
        challenge: base64Url(new Uint8Array(challenge as ArrayBuffer)),
        origin,
        crossOrigin: false,
      }),
    );

  return {
    stored,
    /** `navigator.credentials.create({ publicKey })`. */
    create(options: PublicKeyCredentialCreationOptions): PublicKeyCredential {
      const rpId = options.rp.id ?? new URL(origin).hostname;
      const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
      const jwk = publicKey.export({ format: "jwk" });
      const coseKey = new Map<Cbor, Cbor>([
        [1, 2], // EC2
        [3, -7], // ES256
        [-1, 1], // P-256
        [-2, new Uint8Array(Buffer.from(jwk.x!, "base64url"))],
        [-3, new Uint8Array(Buffer.from(jwk.y!, "base64url"))],
      ]);
      const id = new Uint8Array(randomBytes(32));
      const authData = concat(
        sha256(utf8(rpId)),
        Uint8Array.of(0x45), // user present, user verified, credential data included
        Uint8Array.of(0, 0, 0, 0),
        new Uint8Array(16), // AAGUID: none
        Uint8Array.of(id.length >> 8, id.length & 0xff),
        id,
        cbor(coseKey),
      );
      stored.push({ id, key: privateKey, rpId, userHandle: new Uint8Array(options.user.id as ArrayBuffer), signCount: 0 });
      const attestationObject = cbor(new Map<Cbor, Cbor>([["fmt", "none"], ["attStmt", new Map()], ["authData", authData]]));
      return credential(
        id,
        {
          clientDataJSON: buffer(clientData("webauthn.create", options.challenge)),
          attestationObject: buffer(attestationObject),
          getTransports: () => ["internal", "hybrid"],
        }
      );
    },
    /** `navigator.credentials.get({ publicKey })`, picking the passkey stored last. */
    get(options: PublicKeyCredentialRequestOptions, pick: Stored | undefined = stored.at(-1)): PublicKeyCredential {
      if (!pick) throw new DOMException("No passkey", "NotAllowedError");
      pick.signCount += 1;
      const count = pick.signCount;
      const authData = concat(
        sha256(utf8(options.rpId ?? pick.rpId)),
        Uint8Array.of(0x05), // user present, user verified
        Uint8Array.of(count >>> 24, (count >> 16) & 0xff, (count >> 8) & 0xff, count & 0xff),
      );
      const clientDataJSON = clientData("webauthn.get", options.challenge);
      const signature = new Uint8Array(sign("sha256", concat(authData, sha256(clientDataJSON)), pick.key));
      return credential(
        pick.id,
        {
          clientDataJSON: buffer(clientDataJSON),
          authenticatorData: buffer(authData),
          signature: buffer(signature),
          userHandle: buffer(pick.userHandle),
        }
      );
    },
  };
}
