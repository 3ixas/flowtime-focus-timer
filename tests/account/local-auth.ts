// Accounts against the local Supabase: the email code as the app asks for
// it, read back from the local mail catcher (Mailpit), and the owner setting.
import { execFileSync } from "node:child_process";
import { expect } from "vitest";
import { asAdmin, localSupabase } from "../alerts/local-supabase";

function mailpit(): string {
  if (!process.env.MAILPIT_URL) {
    const status = JSON.parse(execFileSync("supabase", ["status", "-o", "json"], { encoding: "utf8" }));
    process.env.MAILPIT_URL = status.MAILPIT_URL ?? status.INBUCKET_URL;
  }
  return process.env.MAILPIT_URL!;
}

/** Names the owner, as production's one row does. */
export async function setOwner(email: string | null) {
  const db = asAdmin();
  const { error } = email
    ? await db.from("owner").upsert({ only_row: true, email })
    : await db.from("owner").delete().eq("only_row", true);
  expect(error).toBeNull();
}

/** Supabase Auth, as the app calls it: the publishable key only. */
export async function auth(path: string, body: object | null, token?: string, method = "POST") {
  const { url, publishableKey } = localSupabase();
  return fetch(`${url}/auth/v1/${path}`, {
    method,
    headers: {
      apikey: publishableKey,
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body && { body: JSON.stringify(body) }),
  });
}

/** Supabase Auth sends one code per address a second (`max_frequency`), counted in whole seconds. */
const lastSent = new Map<string, number>();

/** Asks for an email code, as Sign in does. */
export async function sendCode(email: string) {
  const key = email.trim().toLowerCase();
  const wait = (lastSent.get(key) ?? 0) + 2100 - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastSent.set(key, Date.now());
  return auth("otp", { email, create_user: true, data: {}, gotrue_meta_security: {} });
}

interface Message {
  ID: string;
  Created: string;
  To: { Address: string }[];
  Subject: string;
}

/** The emails sent to this address since `since`, newest first. */
export async function mailTo(address: string, since: number): Promise<Message[]> {
  const response = await fetch(`${mailpit()}/api/v1/search?query=${encodeURIComponent(`to:"${address}"`)}`);
  expect(response.ok).toBe(true);
  const { messages } = (await response.json()) as { messages: Message[] };
  return messages.filter((message) => Date.parse(message.Created) >= since - 1000);
}

/** The code in the newest email to this address since `since`. */
export async function codeFor(address: string, since: number): Promise<string> {
  for (let tries = 0; tries < 20; tries++) {
    const [message] = await mailTo(address, since);
    if (message) {
      const body = (await (await fetch(`${mailpit()}/api/v1/message/${message.ID}`)).json()) as { Text: string };
      const code = /\b(\d{6})\b/.exec(body.Text)?.[1];
      expect(message.Subject).toBe("Your Flowtime code");
      expect(code).toBeDefined();
      return code!;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`No code reached ${address}`);
}

/** Signs in with an email code: the account's access token and id. */
export async function signIn(email: string) {
  const since = Date.now();
  const sent = await sendCode(email);
  expect(sent.status, await sent.clone().text()).toBe(200);
  const code = await codeFor(email, since);
  const verified = await auth("verify", { type: "email", email, token: code });
  expect(verified.status).toBe(200);
  const body = (await verified.json()) as { access_token: string; user: { id: string; email: string; is_anonymous: boolean } };
  return { token: body.access_token, id: body.user.id, user: body.user };
}
