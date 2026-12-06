import { createClient } from "@supabase/supabase-js";
import { publishableKey, secretKey, supabaseUrl } from "./config";

/** Every Supabase request gives up after this long: an Alert never waits on a stalled project. */
const TIMEOUT_MS = 5000;

const timedFetch: typeof fetch = (input, init) =>
  fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(TIMEOUT_MS) });

const options = { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: timedFetch } };

/** Supabase as the person whose access token this is: row-level security applies. */
export function asPerson(accessToken: string) {
  return createClient(supabaseUrl(), publishableKey(), {
    ...options,
    global: { ...options.global, headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

/** Supabase as the Alert service, past row-level security: the workflow only. */
export function asService() {
  return createClient(supabaseUrl(), secretKey(), options);
}

export type Db = ReturnType<typeof asPerson>;
