// The local Supabase the integration tests run against (`supabase start`):
// its URL and keys come from the environment, or from the CLI.
import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { generateVAPIDKeys } from "web-push";

export function localSupabase() {
  if (!process.env.SUPABASE_URL) {
    const status = JSON.parse(execFileSync("supabase", ["status", "-o", "json"], { encoding: "utf8" }));
    process.env.SUPABASE_URL = status.API_URL;
    process.env.SUPABASE_PUBLISHABLE_KEY = status.PUBLISHABLE_KEY;
    process.env.SUPABASE_SECRET_KEY = status.SECRET_KEY;
  }
  if (!process.env.VAPID_PRIVATE_KEY) {
    const keys = generateVAPIDKeys();
    process.env.VAPID_PUBLIC_KEY = keys.publicKey;
    process.env.VAPID_PRIVATE_KEY = keys.privateKey;
  }
  return {
    url: process.env.SUPABASE_URL!,
    publishableKey: process.env.SUPABASE_PUBLISHABLE_KEY!,
    secretKey: process.env.SUPABASE_SECRET_KEY!,
  };
}

/** A new anonymous identity, as "Turn on alerts" makes one: its access token and id. */
export async function anonymousPerson() {
  const { url, publishableKey } = localSupabase();
  const response = await fetch(`${url}/auth/v1/signup`, {
    method: "POST",
    headers: { apikey: publishableKey, "Content-Type": "application/json" },
    body: JSON.stringify({ data: {}, gotrue_meta_security: {} }),
  });
  if (!response.ok) throw new Error(`Anonymous sign-in failed: ${response.status} ${await response.text()}`);
  const body = (await response.json()) as { access_token: string; user: { id: string } };
  return { token: body.access_token, id: body.user.id };
}

/** Supabase as that person: row-level security applies. */
export function asPersonClient(token: string) {
  const { url, publishableKey } = localSupabase();
  return createClient(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
}

/** Supabase past row-level security, to look at what was recorded. */
export function asAdmin() {
  const { url, secretKey } = localSupabase();
  return createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
}
