// The launch check (Alert health): whether this device's push subscription is
// still live on the server, and the newest Alert since the device last looked
// that didn't reach it.
import { type AlertKind, failed, personOf, type Result } from "./schedule";
import { allowedPushEndpoint } from "./push-endpoint";
import { asService } from "./supabase";

export interface HealthRequest {
  /** This device's push endpoint. */
  endpoint: string;
  /** Sends after this time are looked at, ISO; none without it. */
  since?: string;
}

export interface Health {
  /** The device's subscription as the server holds it: gone or dead means Alerts stopped working. */
  subscription: "live" | "dead" | "missing";
  /** The newest Alert since `since` that didn't reach this device: its kind, its time and when it was tried. */
  failed: { kind: AlertKind | "test"; at: string; sentAt: string } | null;
}

/** Alerts looked at per check: the newest are the ones worth telling. */
const LOOKED_AT = 20;

export function parseHealth(body: unknown): HealthRequest | null {
  const { endpoint, since } = (body ?? {}) as { endpoint?: unknown; since?: unknown };
  if (!allowedPushEndpoint(endpoint)) return null;
  if (since === undefined) return { endpoint };
  if (typeof since !== "string" || Number.isNaN(Date.parse(since))) return null;
  return { endpoint, since: new Date(since).toISOString() };
}

const delivered = (status: unknown) => typeof status === "number" && status >= 200 && status < 300;

export async function alertHealth(token: string, { endpoint, since }: HealthRequest): Promise<Result<Health>> {
  const person = await personOf(token);
  if ("failure" in person) return person;
  const db = asService();
  const { data: subscription, error } = await db
    .from("push_subscriptions")
    .select("id, dead_at")
    .eq("user_id", person.id)
    .eq("endpoint", endpoint)
    .maybeSingle();
  if (error) return failed(error, "Couldn't read the subscription");
  const health: Health = {
    subscription: !subscription ? "missing" : subscription.dead_at ? "dead" : "live",
    failed: null,
  };
  if (!since) return health;

  const { data: sends, error: unread } = await db
    .from("alerts")
    .select("kind, target_at, sent_at, status, results")
    .eq("user_id", person.id)
    .in("status", ["sent", "failed"])
    .gt("sent_at", since)
    .order("sent_at", { ascending: false })
    .limit(LOOKED_AT);
  if (unread) return failed(unread, "Couldn't read the sent Alerts");
  // Didn't reach this device: no push service took it, or this device's one refused it.
  const missed = sends.find(
    ({ status, results }) =>
      status === "failed" ||
      (subscription !== null &&
        ((results ?? []) as { subscription?: unknown; status?: unknown }[]).some(
          (result) => result.subscription === subscription.id && !delivered(result.status),
        )),
  );
  if (missed?.sent_at) health.failed = { kind: missed.kind as AlertKind | "test", at: missed.target_at, sentAt: missed.sent_at };
  return health;
}
