// A fake push service for the Alert pipeline tests: an HTTPS server (web-push
// only speaks HTTPS) that answers by path: /ok/… with 201, /gone/… with 410,
// /down/… with 503, and /busy/… with 503 the first time, then 201. It keeps
// every request, and decrypts each payload (RFC 8291, aes128gcm)
// with the subscription's own keys, so a test reads what the device would.
import { createECDH, createDecipheriv, createHmac, randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type PushKind = "ok" | "gone" | "down" | "busy";

export interface PushRequest {
  path: string;
  headers: Record<string, string | string[] | undefined>;
  /** The decrypted message, parsed. */
  message: unknown;
}

interface Device {
  ecdh: ReturnType<typeof createECDH>;
  auth: Buffer;
}

/** A throwaway certificate for 127.0.0.1, made per run: no key is committed. */
function certificate() {
  const dir = mkdtempSync(join(tmpdir(), "fake-push-"));
  execFileSync("openssl", [
    "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes",
    "-keyout", join(dir, "key.pem"), "-out", join(dir, "cert.pem"), "-days", "1",
    "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1",
  ], { stdio: "ignore" });
  return { key: readFileSync(join(dir, "key.pem")), cert: readFileSync(join(dir, "cert.pem")) };
}

const hmac = (key: Buffer, data: Buffer) => createHmac("sha256", key).update(data).digest();

function decrypt(device: Device, body: Buffer): unknown {
  const salt = body.subarray(0, 16);
  const idLength = body[20];
  const serverKey = body.subarray(21, 21 + idLength);
  const cipherText = body.subarray(21 + idLength);
  const shared = device.ecdh.computeSecret(serverKey);
  const info = Buffer.concat([Buffer.from("WebPush: info\0"), device.ecdh.getPublicKey(), serverKey]);
  const ikm = hmac(hmac(device.auth, shared), Buffer.concat([info, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01")).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from("Content-Encoding: nonce\0\x01")).subarray(0, 12);
  const decipher = createDecipheriv("aes-128-gcm", cek, nonce);
  decipher.setAuthTag(cipherText.subarray(-16));
  const padded = Buffer.concat([decipher.update(cipherText.subarray(0, -16)), decipher.final()]);
  // The last record ends with 0x02, then any zero padding.
  const end = padded.lastIndexOf(2);
  return JSON.parse(padded.subarray(0, end).toString("utf8"));
}

export async function startFakePush() {
  const devices = new Map<string, Device>();
  const requests: PushRequest[] = [];
  const server: Server = createServer(certificate(), (request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const path = request.url ?? "";
      const device = devices.get(path);
      const before = requests.filter((earlier) => earlier.path === path).length;
      requests.push({ path, headers: request.headers, message: device ? decrypt(device, Buffer.concat(chunks)) : null });
      response.statusCode = path.startsWith("/gone/")
        ? 410
        : path.startsWith("/down/") || (path.startsWith("/busy/") && before === 0)
          ? 503
          : 201;
      response.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  // The server sends only to the browsers' push services, and to this one in tests.
  process.env.ALERT_TEST_PUSH_ORIGIN = `https://127.0.0.1:${port}`;

  return {
    requests,
    /** A browser's push subscription on this service, answering as its kind says. */
    subscription(kind: PushKind = "ok") {
      const ecdh = createECDH("prime256v1");
      ecdh.generateKeys();
      const auth = randomBytes(16);
      const path = `/${kind}/${randomUUID()}`;
      devices.set(path, { ecdh, auth });
      return {
        endpoint: `https://127.0.0.1:${port}${path}`,
        keys: { p256dh: ecdh.getPublicKey().toString("base64url"), auth: auth.toString("base64url") },
      };
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
